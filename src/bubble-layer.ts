import {
  AdditiveBlending, BufferGeometry, Color, DoubleSide, DynamicDrawUsage, Float32BufferAttribute, Mesh, Raycaster, ShaderMaterial,
  IcosahedronGeometry, Uint32BufferAttribute, Vector3, type Ray,
} from 'three'
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import type { BubbleDetails, BubbleKompaneetsShape, Star } from './catalog-model'
import type { StarColorMode } from './astronomy'
import { bubbleBandWeight, bubbleFilledInBand, wavelengthBandColor, type WavelengthBandId } from './wavelength-vision'

// Smooth model shells read well on an evenly tessellated 980-triangle icosphere.
const MODEL_SURFACE_DETAIL = 6
// The published grid is far denser and noisier than the shell needs to read well.
// An evenly tessellated icosphere avoids pole slivers, and neighbor smoothing turns
// single-cell radius jumps into continuous lobes. Smoothing a high power of the
// radius favors the outer wall, so narrow extensions such as the chimney survive.
const GRID_SURFACE_DETAIL = 15
const GRID_SMOOTHING_PASSES = 4
const GRID_SMOOTHING_POWER = 8
// Shells glow like a wall this fraction of their radius thick, seen in projection.
const SHELL_THICKNESS = 0.12
// Squared depth below the limb (in radii) where the line of sight first touches the inner wall; 1 fills the bubble.
const SHELL_LIMB_DEPTH = 2 * SHELL_THICKNESS - SHELL_THICKNESS ** 2
const SHELL_GLOW_GAIN = 1.6
/** GLSL for the light of a thin shell, from how squarely it faces the camera. */
export const SHELL_GLOW = `
      // Path through a shell wall at this point of the limb: faint face-on, brightest just inside the outline;
      // through a filled bubble, brightest at its center. Squaring the outermost part fades it out instead of cutting it off.
      float shellGlow(float facing, float shellDepth) {
        float limb = sqrt(shellDepth);
        float path = (facing - sqrt(max(0.0, facing * facing - shellDepth))) / limb;
        return path * min(1.0, facing / limb);
      }`

function smoothGridRadii(radii: Float32Array, indices: ArrayLike<number>): void {
  const neighbors = Array.from({ length: radii.length }, () => new Set<number>())
  for (let index = 0; index < indices.length; index += 3) {
    const a = indices[index]!, b = indices[index + 1]!, c = indices[index + 2]!
    neighbors[a]!.add(b).add(c)
    neighbors[b]!.add(a).add(c)
    neighbors[c]!.add(a).add(b)
  }
  for (let vertex = 0; vertex < radii.length; vertex++) radii[vertex] = radii[vertex]! ** GRID_SMOOTHING_POWER
  const next = new Float32Array(radii.length)
  for (let pass = 0; pass < GRID_SMOOTHING_PASSES; pass++) {
    for (let vertex = 0; vertex < radii.length; vertex++) {
      let total = radii[vertex]!
      for (const neighbor of neighbors[vertex]!) total += radii[neighbor]!
      next[vertex] = total / (neighbors[vertex]!.size + 1)
    }
    radii.set(next)
  }
  for (let vertex = 0; vertex < radii.length; vertex++) radii[vertex] = radii[vertex]! ** (1 / GRID_SMOOTHING_POWER)
}

function galacticDirection(longitudeDeg: number, latitudeDeg: number): Vector3 {
  const longitude = longitudeDeg * Math.PI / 180
  const latitude = latitudeDeg * Math.PI / 180
  const cosLatitude = Math.cos(latitude)
  return new Vector3(cosLatitude * Math.cos(longitude), cosLatitude * Math.sin(longitude), Math.sin(latitude))
}

function smoothRoughness(direction: Vector3, seed: number): number {
  const phase = seed * 0.017453292519943295
  return (
    Math.sin(3.1 * direction.x + 4.7 * direction.y - 2.3 * direction.z + phase)
    + 0.5 * Math.sin(-5.3 * direction.x + 3.7 * direction.y + 6.1 * direction.z + phase * 1.7)
    + 0.25 * Math.sin(8.9 * direction.x - 7.1 * direction.y + 4.3 * direction.z - phase * 0.8)
  ) / 1.75
}

function directionalGridRadius(details: BubbleDetails, direction: Vector3): number {
  if (details.shape.kind !== 'directional_grid') throw new Error('Expected a directional-grid bubble shape.')
  const { longitude_segments: longitudeSegments, latitude_segments: latitudeSegments, radii_pc: radii } = details.shape.surface_grid
  const longitude = (Math.atan2(direction.y, direction.x) + Math.PI * 2) % (Math.PI * 2)
  const latitude = Math.asin(Math.max(-1, Math.min(1, direction.z)))
  const longitudePosition = longitude / (Math.PI * 2) * longitudeSegments
  const latitudePosition = (latitude + Math.PI / 2) / Math.PI * latitudeSegments
  const longitude0 = Math.floor(longitudePosition) % longitudeSegments
  const longitude1 = (longitude0 + 1) % longitudeSegments
  const latitude0 = Math.min(latitudeSegments, Math.floor(latitudePosition))
  const latitude1 = Math.min(latitudeSegments, latitude0 + 1)
  const longitudeMix = longitudePosition - Math.floor(longitudePosition)
  const latitudeMix = latitudePosition - Math.floor(latitudePosition)
  const row0 = latitude0 * longitudeSegments
  const row1 = latitude1 * longitudeSegments
  const lower = radii[row0 + longitude0]! * (1 - longitudeMix) + radii[row0 + longitude1]! * longitudeMix
  const upper = radii[row1 + longitude0]! * (1 - longitudeMix) + radii[row1 + longitude1]! * longitudeMix
  return lower * (1 - latitudeMix) + upper * latitudeMix
}

// Distance from the driving source to the Kompaneets shell along a direction. The shell's
// cylindrical radius at height z along the axis is
// 2H arccos[e^(z/2H) (1 - y²/4 + e^(-z/H)) / 2] (Kompaneets 1960); the surface is star-shaped
// around the source, so bisection finds the single crossing.
function kompaneetsRadius(shape: BubbleKompaneetsShape, direction: Vector3): number {
  const { scale_height_pc: height, dimensionless_age: age } = shape
  const cosine = direction.dot(galacticDirection(shape.axis_longitude_deg, shape.axis_latitude_deg))
  const sine = Math.sqrt(Math.max(0, 1 - cosine * cosine))
  const inside = (distance: number) => {
    const z = distance * cosine
    const argument = 0.5 * Math.exp(z / (2 * height)) * (1 - age * age / 4 + Math.exp(-z / height))
    return argument < 1 && distance * sine < 2 * height * Math.acos(argument)
  }
  // The top lies at -2H ln(1 - y/2), and the cylindrical radius never exceeds 2πH.
  let low = 0
  let high = -2 * height * Math.log(1 - age / 2) + 2 * Math.PI * height
  for (let step = 0; step < 32; step++) {
    const middle = (low + high) / 2
    if (inside(middle)) low = middle
    else high = middle
  }
  return low
}

export function bubbleRadiusPc(details: BubbleDetails, galacticUnitDirection: Vector3): number {
  const direction = galacticUnitDirection.clone().normalize()
  if (details.shape.kind === 'directional_grid') return directionalGridRadius(details, direction)
  if (details.shape.kind === 'kompaneets') return kompaneetsRadius(details.shape, direction)
  const shape = details.shape
  const [scaleX, scaleY, scaleZ] = shape.axis_scale
  let radius = shape.base_radius_pc / Math.sqrt(
    (direction.x / scaleX) ** 2 + (direction.y / scaleY) ** 2 + (direction.z / scaleZ) ** 2,
  )
  for (const feature of shape.features) {
    const center = galacticDirection(feature.longitude_deg, feature.latitude_deg)
    const angle = Math.acos(Math.max(-1, Math.min(1, direction.dot(center))))
    const width = feature.width_deg * Math.PI / 180
    radius += feature.amplitude_pc * Math.exp(-0.5 * (angle / width) ** 2)
  }
  radius += shape.roughness_pc * smoothRoughness(direction, shape.seed)
  const [minimum, reportedMaximum] = details.surface_distance_range_pc
  const maximum = reportedMaximum * (details.surface_distance_max_open ? 1.08 : 1)
  return Math.max(minimum, Math.min(maximum, radius))
}

/** Whether a world point lies inside the bubble's modelled surface. */
export function bubbleContains(details: BubbleDetails, point: Vector3): boolean {
  const [x, y, z] = details.shape.origin_pc
  // World axes are Galactic (x, z, −y).
  const offset = new Vector3(point.x - x, -(point.z + y), point.y - z)
  const distance = offset.length()
  return distance === 0 || distance < bubbleRadiusPc(details, offset)
}

export interface BubbleSurface {
  positions: Float32Array
  normals: Float32Array
  indices: Uint32Array
  bounds: { min: Vector3; max: Vector3 }
}

export function generateBubbleSurface(bubble: Star): BubbleSurface {
  if (!bubble.bubble) throw new Error(`Not a bubble: ${bubble.id}`)
  const shape = bubble.bubble.shape
  const grid = shape.kind === 'directional_grid'
  const icosphere = new IcosahedronGeometry(1, grid ? GRID_SURFACE_DETAIL : MODEL_SURFACE_DETAIL)
  icosphere.deleteAttribute('normal')
  icosphere.deleteAttribute('uv')
  const source: BufferGeometry = mergeVertices(icosphere)
  icosphere.dispose()
  const positions = source.getAttribute('position')
  const radii = new Float32Array(positions.count)
  const origin = new Vector3(
    shape.origin_pc[0],
    shape.origin_pc[2],
    -shape.origin_pc[1],
  )
  const worldDirection = new Vector3()
  const galacticDirectionScratch = new Vector3()
  const bounds = {
    min: new Vector3(Infinity, Infinity, Infinity),
    max: new Vector3(-Infinity, -Infinity, -Infinity),
  }
  for (let index = 0; index < positions.count; index++) {
    worldDirection.fromBufferAttribute(positions, index).normalize()
    galacticDirectionScratch.set(worldDirection.x, -worldDirection.z, worldDirection.y)
    radii[index] = bubbleRadiusPc(bubble.bubble, galacticDirectionScratch)
  }
  if (grid) smoothGridRadii(radii, source.getIndex()!.array)
  for (let index = 0; index < positions.count; index++) {
    worldDirection.fromBufferAttribute(positions, index).normalize().multiplyScalar(radii[index]!).add(origin)
    positions.setXYZ(index, worldDirection.x, worldDirection.y, worldDirection.z)
    bounds.min.min(worldDirection)
    bounds.max.max(worldDirection)
  }
  positions.needsUpdate = true
  source.computeVertexNormals()
  const normals = source.getAttribute('normal')
  const sourceIndices = source.getIndex()!
  const surface = {
    positions: Float32Array.from(positions.array),
    normals: Float32Array.from(normals.array),
    indices: Uint32Array.from(sourceIndices.array),
    bounds,
  }
  source.dispose()
  return surface
}

export interface BubbleLayer {
  mesh: Mesh
  setVisible(visible: readonly boolean[]): void
  setSelected(id: string | null): void
  setColorMode(mode: StarColorMode): void
  /** Tints the bubbles in the band's false color and weight; in X-rays their hot gas fills them. */
  setBand(band: WavelengthBandId): void
  /** The smallest shown bubble the ray passes through, so one seen through a larger one can be picked; never one around the ray's origin. */
  pick(ray: Ray, shown: readonly boolean[]): string | null
  triangleCount(): number
  dispose(): void
}

export function createBubbleLayer(bubbles: readonly Star[], mode: StarColorMode): BubbleLayer {
  const surfaces = bubbles.map(generateBubbleSurface)
  const vertexCount = surfaces.reduce((sum, surface) => sum + surface.positions.length / 3, 0)
  const indexCount = surfaces.reduce((sum, surface) => sum + surface.indices.length, 0)
  const positions = new Float32Array(vertexCount * 3)
  const normals = new Float32Array(vertexCount * 3)
  const realColors = new Float32Array(vertexCount * 3)
  const vividColors = new Float32Array(vertexCount * 3)
  const opacities = new Float32Array(vertexCount)
  const indices = new Uint32Array(indexCount)
  const ranges: Array<{ id: string; start: number; count: number }> = []
  let vertexOffset = 0
  let indexOffset = 0
  surfaces.forEach((surface, bubbleIndex) => {
    const bubble = bubbles[bubbleIndex]!
    const details = bubble.bubble!
    const count = surface.positions.length / 3
    positions.set(surface.positions, vertexOffset * 3)
    normals.set(surface.normals, vertexOffset * 3)
    const real = new Color(details.palette.real)
    const vivid = new Color(details.palette.exaggerated)
    for (let vertex = 0; vertex < count; vertex++) {
      realColors.set(real.toArray(), (vertexOffset + vertex) * 3)
      vividColors.set(vivid.toArray(), (vertexOffset + vertex) * 3)
      opacities[vertexOffset + vertex] = details.opacity
    }
    for (let index = 0; index < surface.indices.length; index++) indices[indexOffset + index] = surface.indices[index]! + vertexOffset
    ranges.push({ id: bubble.id, start: vertexOffset, count })
    vertexOffset += count
    indexOffset += surface.indices.length
  })

  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setAttribute('normal', new Float32BufferAttribute(normals, 3))
  geometry.setAttribute('bubbleRealColor', new Float32BufferAttribute(realColors, 3))
  geometry.setAttribute('bubbleVividColor', new Float32BufferAttribute(vividColors, 3))
  const opacityAttribute = new Float32BufferAttribute(opacities, 1)
  geometry.setAttribute('bubbleOpacity', opacityAttribute)
  const visibleAttribute = new Float32BufferAttribute(vertexCount, 1).setUsage(DynamicDrawUsage)
  const selectedAttribute = new Float32BufferAttribute(vertexCount, 1).setUsage(DynamicDrawUsage)
  geometry.setAttribute('bubbleVisible', visibleAttribute)
  geometry.setAttribute('bubbleSelected', selectedAttribute)
  geometry.setIndex(new Uint32BufferAttribute(indices, 1))
  geometry.computeBoundingSphere()

  const uniforms = {
    colorMix: { value: mode === 'exaggerated' ? 1 : 0 }, bandMix: { value: 0 }, bandColor: { value: new Color() }, shellDepth: { value: SHELL_LIMB_DEPTH },
  }
  const material = new ShaderMaterial({
    uniforms,
    side: DoubleSide,
    transparent: true,
    blending: AdditiveBlending,
    depthTest: true,
    depthWrite: false,
    toneMapped: false,
    vertexShader: `
      attribute vec3 bubbleRealColor;
      attribute vec3 bubbleVividColor;
      attribute float bubbleOpacity;
      attribute float bubbleVisible;
      attribute float bubbleSelected;
      uniform float colorMix;
      uniform float bandMix;
      uniform vec3 bandColor;
      varying vec3 vColor;
      varying vec3 vViewNormal;
      varying vec3 vViewPosition;
      varying vec3 vWorldPosition;
      varying float vOpacity;
      void main() {
        vec4 viewPosition = modelViewMatrix * vec4(position, 1.0);
        vColor = mix(mix(bubbleRealColor, bubbleVividColor, colorMix), bandColor, bandMix);
        vViewNormal = normalize(normalMatrix * normal);
        vViewPosition = viewPosition.xyz;
        vWorldPosition = (modelMatrix * vec4(position, 1.0)).xyz;
        vOpacity = bubbleOpacity * bubbleVisible * mix(1.0, 1.7, bubbleSelected);
        gl_Position = projectionMatrix * viewPosition;
      }
    `,
    fragmentShader: `
      uniform float shellDepth;
      varying vec3 vColor;
      varying vec3 vViewNormal;
      varying vec3 vViewPosition;
      varying vec3 vWorldPosition;
      varying float vOpacity;
      ${SHELL_GLOW}
      void main() {
        if (vOpacity < 0.0001) discard;
        float facing = abs(dot(normalize(vViewNormal), normalize(-vViewPosition)));
        float broadStructure = 0.78 + 0.22 * sin(
          vWorldPosition.x * 0.031 + sin(vWorldPosition.y * 0.023) + vWorldPosition.z * 0.019
        );
        float alpha = vOpacity * ${SHELL_GLOW_GAIN.toFixed(4)} * shellGlow(facing, shellDepth) * broadStructure;
        gl_FragColor = vec4(vColor, alpha);
        #include <colorspace_fragment>
      }
    `,
  })
  const mesh = new Mesh(geometry, material)
  mesh.name = 'bubble-shells'
  mesh.frustumCulled = false
  // Behind star cores and nebula light, but above the Milky Way panorama.
  mesh.renderOrder = 1.5
  mesh.visible = false
  const raycaster = new Raycaster()

  function updateAttribute(attribute: Float32BufferAttribute): void {
    attribute.clearUpdateRanges()
    attribute.addUpdateRange(0, attribute.count)
    attribute.needsUpdate = true
  }

  return {
    mesh,
    setVisible(next) {
      const visibility = visibleAttribute.array as Float32Array
      let changed = false
      ranges.forEach((range, index) => {
        const value = next[index] === true ? 1 : 0
        // Each bubble's vertices share one value; upload only when one changes.
        if (range.count === 0 || visibility[range.start] === value) return
        visibility.fill(value, range.start, range.start + range.count)
        changed = true
      })
      mesh.visible = next.some(Boolean)
      if (changed) updateAttribute(visibleAttribute)
    },
    setSelected(id) {
      const selection = selectedAttribute.array as Float32Array
      for (const range of ranges) selection.fill(range.id === id ? 1 : 0, range.start, range.start + range.count)
      updateAttribute(selectedAttribute)
    },
    setColorMode(next) {
      uniforms.colorMix.value = next === 'exaggerated' ? 1 : 0
    },
    setBand(band) {
      uniforms.bandMix.value = band === 'visible' ? 0 : 1
      uniforms.shellDepth.value = bubbleFilledInBand(band) ? 1 : SHELL_LIMB_DEPTH
      wavelengthBandColor(band, 0.5, uniforms.bandColor.value)
      // The attribute holds its own copy; the catalog opacities stay the base.
      const shown = opacityAttribute.array as Float32Array
      for (const { id, start, count } of ranges) {
        const weight = bubbleBandWeight(id, band)
        for (let vertex = start; vertex < start + count; vertex++) shown[vertex] = opacities[vertex]! * weight
      }
      updateAttribute(opacityAttribute)
    },
    pick(ray, shown) {
      raycaster.ray.copy(ray)
      const crossed = new Set(raycaster.intersectObject(mesh, false).map(({ face }) => ranges.findIndex((range) => face!.a < range.start + range.count)))
      let picked: Star | null = null
      for (const index of crossed) {
        const bubble = bubbles[index]!
        if (shown[index] && !bubbleContains(bubble.bubble!, ray.origin) && (!picked || bubble.bubble!.average_radius_pc < picked.bubble!.average_radius_pc)) picked = bubble
      }
      return picked?.id ?? null
    },
    triangleCount: () => indexCount / 3,
    dispose() {
      geometry.dispose()
      material.dispose()
    },
  }
}
