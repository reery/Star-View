import {
  BackSide, BoxGeometry, Color, CustomBlending, Data3DTexture, DataTexture, FloatType, HalfFloatType, InstancedBufferAttribute, InstancedBufferGeometry,
  LinearFilter, LinearMipmapNearestFilter, Mesh, OneFactor, OneMinusSrcAlphaFactor, RGFormat, Scene, ShaderMaterial, Vector2, Vector3, Vector4, WebGLRenderTarget,
  type Camera, type WebGLRenderer,
} from 'three'
import type { CloudSamples } from './molecular-cloud-layer'

// Clouds and dark nebulae as one coarse volume of simulated dust. Its broad shapes are the catalog's measured samples; the
// wisps are simulated and fixed in space. Each cloud is a box of cells within one shared 3D texture, and one draw call looks
// through all boxes in view, at a third of the frame's size. Nothing is random between pixels or frames, so nothing flickers.

/** Cells keep this many empty neighbors, so that neither filtering nor the coarser levels read another cloud. */
const MARGIN = 4
/** Boxes start and end on whole cells of the coarsest level used. */
const ALIGN = 4
const ATLAS = 256
/** Of the frame's width and height. The dust is soft. */
const SHARE = 1 / 3
/** How far the wisps push the dust aside, in cells. */
const SWAY = 2.1
/** The most dust in a cell, as column per pc. */
const DENSEST = 0.16
const FILL_MS = 6

const smooth = (t: number) => t * t * (3 - 2 * t)
const LATTICE = 64
const lattice = (() => {
  let state = 0x5eed
  return Float32Array.from({ length: LATTICE ** 3 }, () => {
    state = (state + 0x6d2b79f5) >>> 0
    let value = Math.imul(state ^ (state >>> 15), state | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296 - 0.5
  })
})()

/** Smooth noise between -0.5 and 0.5 that repeats after 64 units. */
function noise(x: number, y: number, z: number): number {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z)
  const u = smooth(x - ix), v = smooth(y - iy), w = smooth(z - iz)
  const x0 = ix & 63, x1 = (ix + 1) & 63, y0 = (iy & 63) << 6, y1 = ((iy + 1) & 63) << 6, z0 = (iz & 63) << 12, z1 = ((iz + 1) & 63) << 12
  const a = lattice[z0 | y0 | x0]! * (1 - u) + lattice[z0 | y0 | x1]! * u, b = lattice[z0 | y1 | x0]! * (1 - u) + lattice[z0 | y1 | x1]! * u
  const c = lattice[z1 | y0 | x0]! * (1 - u) + lattice[z1 | y0 | x1]! * u, d = lattice[z1 | y1 | x0]! * (1 - u) + lattice[z1 | y1 | x1]! * u
  return (a * (1 - v) + b * v) * (1 - w) + (c * (1 - v) + d * v) * w
}

interface Box { cell: number; low: Vector3; size: [number, number, number]; at: [number, number, number]; peak: number; /** First and last cells that hold dust. */ filled: [Vector3, Vector3] }

/** The boxes, side by side in rows and layers of the shared texture, the tallest first. */
function arrange(sources: readonly CloudSamples[]): { boxes: Box[]; depth: number } {
  const boxes = sources.map(({ centers, shapes, count }): Box => {
    const low = new Vector3(Infinity, Infinity, Infinity), high = low.clone().negate(), point = new Vector3()
    let radius = Infinity, widest = 0
    if (count === 0) return { cell: 1, low: new Vector3(), size: [ALIGN, ALIGN, ALIGN], at: [0, 0, 0], peak: 0, filled: [new Vector3(), new Vector3()] }
    for (let i = 0; i < count; i++) {
      point.fromArray(centers, 3 * i)
      low.min(point)
      high.max(point)
      radius = Math.min(radius, shapes[2 * i]!)
      widest = Math.max(widest, shapes[2 * i]!)
    }
    // Clouds near the Sun are seen largest, and the thinnest filaments need cells of their own size.
    const distance = point.copy(low).add(high).length() / 2
    const cell = Math.min(distance < 180 ? 0.65 : 1, radius / 1.65)
    const reach = widest + (MARGIN + SWAY) * cell
    low.subScalar(reach)
    high.addScalar(reach)
    const size = [high.x - low.x, high.y - low.y, high.z - low.z].map((length) => Math.ceil(length / cell / ALIGN) * ALIGN) as Box['size']
    return { cell, low, size, at: [0, 0, 0], peak: 0, filled: [new Vector3(), new Vector3()] }
  })
  let x = 0, y = 0, z = 0, row = 0, layer = 0
  for (const box of [...boxes].sort((a, b) => b.size[2] - a.size[2] || b.size[1] - a.size[1])) {
    if (x + box.size[0] > ATLAS) { x = 0; y += row; row = 0 }
    if (y + box.size[1] > ATLAS) { x = 0; y = 0; row = 0; z += layer; layer = 0 }
    box.at = [x, y, z]
    x += box.size[0]
    row = Math.max(row, box.size[1])
    layer = Math.max(layer, box.size[2])
  }
  return { boxes, depth: z + layer }
}

/** Fills one cloud's cells: the samples as soft balls, then pushed aside and thinned out into wisps. */
function bake(source: CloudSamples, box: Box, cells: Uint8Array, reflects: (index: number) => number): void {
  const [columns, rows, slices] = box.size, total = columns * rows * slices, { cell, low } = box
  const dust = new Float32Array(total), blue = new Float32Array(total)
  for (let i = 0; i < source.count; i++) {
    const radius = source.shapes[2 * i]! / cell, reach = radius
    // The ball whose column through the middle is the sample's opacity.
    const strength = 2.6 * source.shapes[2 * i + 1]! / (1.28 * source.shapes[2 * i]!), glow = reflects(i)
    const [x, y, z] = [0, 1, 2].map((axis) => (source.centers[3 * i + axis]! - low.getComponent(axis)) / cell - 0.5) as [number, number, number]
    for (let k = Math.ceil(z - reach); k <= z + reach; k++) for (let j = Math.ceil(y - reach); j <= y + reach; j++) for (let h = Math.ceil(x - reach); h <= x + reach; h++) {
      const left = 1 - ((h - x) ** 2 + (j - y) ** 2 + (k - z) ** 2) / radius ** 2
      if (left <= 0) continue
      const at = (k * rows + j) * columns + h
      dust[at]! += strength * left
      if (glow > 0) blue[at]! += strength * left * glow
    }
  }
  const held = new Float32Array(total)
  const row = columns, slice = columns * rows
  let peak = 0
  const [first, last] = box.filled, cellAt = new Vector3()
  first.setScalar(Infinity)
  last.setScalar(-Infinity)
  for (let k = 2, at = 0; k < slices - 2; k++) for (let j = 2; j < rows - 2; j++) for (let h = 2; h < columns - 2; h++) {
    at = k * slice + j * row + h
    // Only where the wisps can reach any dust.
    if (dust[at] === 0 && dust[at - 2] === 0 && dust[at + 2] === 0 && dust[at - 2 * row] === 0 && dust[at + 2 * row] === 0 && dust[at - 2 * slice] === 0 && dust[at + 2 * slice] === 0) continue
    // In cells, but anchored in space, so clouds that touch share their wisps.
    const x = low.x / cell + h, y = low.y / cell + j, z = low.z / cell + k
    const a = noise(x * 0.13, y * 0.13, z * 0.13), b = noise(y * 0.13 + 17.3, z * 0.13, x * 0.13), c = noise(z * 0.13 + 41.7, x * 0.13, y * 0.13)
    const fine = noise(x * 0.31 + 3 * b, y * 0.31 + 3 * c, z * 0.31 + 3 * a), finest = noise(x * 0.62 + 2 * c, y * 0.62 + 2 * a, z * 0.62 + 2 * b)
    const px = Math.min(columns - 2, Math.max(0, h + 2 * SWAY * (a + 0.5 * fine))), py = Math.min(rows - 2, Math.max(0, j + 2 * SWAY * (b + 0.5 * finest))), pz = Math.min(slices - 2, Math.max(0, k + 2 * SWAY * (c - 0.5 * fine)))
    const ix = Math.floor(px), iy = Math.floor(py), iz = Math.floor(pz), u = px - ix, v = py - iy, w = pz - iz
    const from = iz * slice + iy * row + ix
    const mix = (field: Float32Array) =>
      ((field[from]! * (1 - u) + field[from + 1]! * u) * (1 - v) + (field[from + row]! * (1 - u) + field[from + row + 1]! * u) * v) * (1 - w)
      + ((field[from + slice]! * (1 - u) + field[from + slice + 1]! * u) * (1 - v) + (field[from + slice + row]! * (1 - u) + field[from + slice + row + 1]! * u) * v) * w
    const pushed = mix(dust)
    if (pushed === 0) continue
    const wisps = pushed * Math.exp(3.4 * (a + b) * 0.5 + 3.2 * fine + 1.8 * finest - 0.12)
    // Denser cores look no darker, but would end in a hard edge.
    held[at] = wisps / (1 + wisps / DENSEST)
    blue[at] = Math.min(1, blue[at]! / Math.max(dust[at]!, 1e-6))
    peak = Math.max(peak, held[at]!)
    first.min(cellAt.set(h, j, k))
    last.max(cellAt)
  }
  box.peak = peak
  for (let k = 0; k < slices; k++) for (let j = 0; j < rows; j++) {
    let to = 2 * (((box.at[2] + k) * ATLAS + box.at[1] + j) * ATLAS + box.at[0]), at = k * slice + j * row
    for (let h = 0; h < columns; h++, at++, to += 2) {
      // Square roots keep thin dust smooth in 8 bits.
      cells[to] = peak > 0 ? Math.round(255 * Math.sqrt(held[at]! / peak)) : 0
      cells[to + 1] = held[at]! > 0 ? Math.round(255 * blue[at]!) : 0
    }
  }
}

const TEXELS = 7

/** GLSL: the column of dust in front of a depth (pc along the view axis), growing smoothly through each layer. */
export const columnBefore = `
  float columnBefore(vec2 uv, float depth) {
    return dot(texture2D(dustLayers, uv), clamp(vec4((log(max(depth, 1e-3)) - dustRange.x) * dustRange.y) - vec4(0., 1., 2., 3.), 0., 1.));
  }
`

/** `reflects` gives each sample's share of blue starlight that it scatters. `filled` runs once clouds that took longer than the call are filled in. */
export function createCloudGas(sources: readonly CloudSamples[], reflects: (source: CloudSamples, index: number) => number, filled: () => void) {
  const { boxes, depth } = arrange(sources)
  const cells = new Uint8Array(2 * ATLAS * ATLAS * depth)
  const map = new Data3DTexture(cells, ATLAS, ATLAS, depth)
  map.format = RGFormat
  map.minFilter = LinearMipmapNearestFilter
  map.magFilter = LinearFilter
  map.generateMipmaps = true
  const table = new Float32Array(4 * TEXELS * boxes.length)
  const tableMap = new DataTexture(table, TEXELS, boxes.length)
  tableMap.type = FloatType
  const colors = new Color()
  const half = boxes.map(({ size, cell }) => new Vector3(...size).multiplyScalar(cell / 2))
  const centers = boxes.map(({ low }, index) => low.clone().add(half[index]!))
  const radii = half.map((extent) => extent.length())

  const waiting = new Set<number>()
  let timer: ReturnType<typeof setTimeout> | undefined
  /** Fills waiting clouds for a few milliseconds at a time, so that frames get through, and shows them once all are done. */
  function fillSome(later = true): void {
    const start = performance.now()
    for (const index of waiting) {
      const source = sources[index]!, box = boxes[index]!
      bake(source, box, cells, (i) => reflects(source, i))
      table.set([...centers[index]!.toArray(), box.cell, ...box.size, box.peak, ...box.at, source.surveyed ? 1 : 0], 4 * TEXELS * index)
      // From the middle, half a cell beyond the outermost dust.
      table.set([0, 1, 2].map((axis) => box.filled[0].getComponent(axis) - 0.5 - box.size[axis]! / 2), 4 * (TEXELS * index + 5))
      table.set([0, 1, 2].map((axis) => box.filled[1].getComponent(axis) + 1.5 - box.size[axis]! / 2), 4 * (TEXELS * index + 6))
      waiting.delete(index)
      if (performance.now() - start > FILL_MS) break
    }
    timer = waiting.size > 0 ? setTimeout(fillSome) : undefined
    if (timer !== undefined) return
    tableMap.needsUpdate = map.needsUpdate = true
    if (later) filled()
  }

  const geometry = new InstancedBufferGeometry()
  const cube = new BoxGeometry(1, 1, 1)
  geometry.setIndex(cube.index)
  geometry.setAttribute('position', cube.getAttribute('position'))
  const order = new InstancedBufferAttribute(new Float32Array(boxes.length), 1)
  geometry.setAttribute('order', order)
  geometry.instanceCount = 0
  const target = new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false, count: 2 })
  const uniforms = {
    cells: { value: map }, table: { value: tableMap }, atlas: { value: new Vector3(ATLAS, ATLAS, depth) },
    eye: { value: new Vector3() }, forward: { value: new Vector3() }, pixel: { value: 0 }, dustRange: { value: new Vector2(0, 1) },
    scatter: { value: 1 }, colorMix: { value: 0 }, visibleLight: { value: true }, strength: { value: 1 }, coarser: { value: 1 },
    selectedCloud: { value: -1 }, selectedCone: { value: new Vector4(0, 0, 0, -2) }, selectedDepth: { value: new Vector2() },
    litCloud: { value: -1 }, illumination: { value: new Color() },
  }
  const material = new ShaderMaterial({
    uniforms, side: BackSide, transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
    // Light and cover, nearer over farther. The layers of depth have no alpha, so they add up in any order.
    blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
    vertexShader: `
      attribute float order;
      uniform highp sampler2D table;
      uniform vec3 eye;
      uniform float colorMix;
      varying vec3 ray;
      flat varying vec4 place, extent;
      flat varying vec4 start;
      flat varying vec3 tone, low, high;
      flat varying float cloud;
      void main() {
        int row = int(order);
        place = texelFetch(table, ivec2(0, row), 0);
        extent = texelFetch(table, ivec2(1, row), 0);
        start = texelFetch(table, ivec2(2, row), 0);
        tone = mix(texelFetch(table, ivec2(3, row), 0).rgb, texelFetch(table, ivec2(4, row), 0).rgb, colorMix);
        cloud = order;
        low = texelFetch(table, ivec2(5, row), 0).xyz;
        high = texelFetch(table, ivec2(6, row), 0).xyz;
        vec3 world = place.xyz + mix(low, high, position + .5) * place.w;
        ray = world - eye;
        gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.);
        // Never cut the far side of a box.
        gl_Position.z = 0.;
      }
    `,
    fragmentShader: `
      layout(location = 1) out vec4 layers;
      uniform highp sampler3D cells;
      uniform vec3 atlas, eye, forward, illumination;
      uniform float pixel, scatter, strength, coarser, selectedCloud, litCloud;
      uniform vec2 dustRange, selectedDepth;
      uniform vec4 selectedCone;
      uniform bool visibleLight;
      varying vec3 ray;
      flat varying vec4 place, extent;
      flat varying vec4 start;
      flat varying vec3 tone, low, high;
      flat varying float cloud;
      void main() {
        vec3 dir = normalize(ray), e = (eye - place.xyz) / place.w;
        // In cells from here on.
        vec3 a = (low - e) / dir, b = (high - e) / dir, enter = min(a, b), leave = max(a, b);
        float from = max(0., max(enter.x, max(enter.y, enter.z))), to = min(leave.x, min(leave.y, leave.z));
        if (to <= from) discard;
        float axial = dot(dir, forward) * place.w;
        float along = from, lightSum = 0., blueSum = 0., open = 1.;
        vec4 sums = vec4(0.);
        bool chosen = abs(cloud - selectedCloud) < .5;
        for (int i = 0; i < 220; i++) {
          if (along >= to) break;
          // Steps grow with the pixels' width, and the level of the cells with them.
          float width = clamp(along * pixel, 1., 4.), size = min(width * coarser, to - along), s = along + .5 * size;
          vec3 p = e + dir * s;
          vec3 at = (start.xyz + p + .5 * extent.xyz) / atlas;
          // Where even the coarsest cells around are empty, go on by whole steps, so that later ones stay where they were.
          if (textureLod(cells, at, 2.).r == 0.) { along += size * max(1., floor(3. / size)); continue; }
          vec2 cell = textureLod(cells, at, log2(width)).rg;
          along += size;
          if (cell.r < .004) continue;
          // Dust gives way right before the camera.
          float dust = cell.r * cell.r * extent.w * size * place.w * strength * smoothstep(1., 9., s * place.w);
          float layer = clamp((log(s * axial) - dustRange.x) * dustRange.y, 0., 3.999);
          sums[int(layer)] += dust;
          float shown = open * (1. - exp(-2.4 * dust));
          if (chosen) {
            vec3 world = p * place.w + place.xyz;
            float reach = length(world);
            if (selectedCone.w < -1.5 || (dot(world / reach, selectedCone.xyz) > selectedCone.w && reach > selectedDepth.x && reach < selectedDepth.y)) shown *= 2.;
          }
          // Thin dust scatters more of its light than the dense cores.
          lightSum += shown * (1.15 - cell.r);
          blueSum += shown * cell.g;
          open *= exp(-2.4 * dust);
        }
        // From afar the clouds are plain black: the light on their edges fades before single wisps become too small to resolve.
        float near = smoothstep(1.7, 9., 2.4 / (pixel * length(place.xyz - eye)));
        vec3 light = tone * lightSum * (scatter * near + start.w * (visibleLight ? .36 : 0.)) + vec3(.57, .74, .91) * blueSum * (visibleLight ? .25 : 0.);
        if (abs(cloud - litCloud) < .5) light = illumination * (lightSum + blueSum);
        layers = vec4(sums);
        gl_FragColor = vec4(light, 1. - open);
      }
    `,
  })
  const mesh = new Mesh(geometry, material)
  mesh.frustumCulled = false
  const scene = new Scene().add(mesh)
  let shown: number[] = []
  const distances = new Float32Array(boxes.length), size = new Vector2(), clearColor = new Color(), toCenter = new Vector3()
  return {
    uniforms, target,
    /** Fills the cells of these clouds, now or in the next moments. */
    fill(indices: Iterable<number>): void {
      for (const index of indices) waiting.add(index)
      if (timer === undefined && waiting.size > 0) fillSome(false)
    },
    /** Colors as displayed, natural and exaggerated, of each cloud's edges. */
    setTones(real: (index: number) => Color, vivid: (index: number) => Color): void {
      boxes.forEach((_, index) => {
        for (const [texel, tone] of [[3, real(index)], [4, vivid(index)]] as const) colors.copy(tone).convertLinearToSRGB().toArray(table, 4 * (TEXELS * index + texel))
      })
      tableMap.needsUpdate = true
    },
    setVisible(visible: readonly boolean[]): void {
      shown = boxes.flatMap((_, index) => visible[index] ? [index] : [])
    },
    /** Looks through all clouds in view at half resolution. `width` and `height` are the frame's. */
    render(renderer: WebGLRenderer, camera: Camera, width: number, height: number): void {
      size.set(width, height).multiplyScalar(SHARE).ceil()
      target.setSize(size.x, size.y)
      const eye = uniforms.eye.value.setFromMatrixPosition(camera.matrixWorld)
      camera.getWorldDirection(uniforms.forward.value)
      uniforms.pixel.value = 2 / (camera.projectionMatrix.elements[5]! * size.y)
      let near = Infinity, far = 1
      const inView = shown.filter((index) => {
        const ahead = toCenter.subVectors(centers[index]!, eye).dot(uniforms.forward.value)
        distances[index] = eye.distanceTo(centers[index]!)
        // The layers span all clouds, also those beside the view, so that they do not shift as the view turns.
        near = Math.min(near, distances[index]! - radii[index]!)
        far = Math.max(far, distances[index]! + radii[index]!)
        return ahead > -radii[index]!
      })
      near = Math.max(near, far / 60, 1)
      uniforms.dustRange.value.set(Math.log(near), 4 / Math.log(far / near))
      inView.sort((first, second) => distances[second]! - distances[first]!)
      order.array.set(inView)
      order.needsUpdate = true
      geometry.instanceCount = inView.length
      const previous = renderer.getRenderTarget(), alpha = renderer.getClearAlpha()
      renderer.getClearColor(clearColor)
      renderer.setRenderTarget(target)
      renderer.setClearColor(0x000000, 0)
      renderer.render(scene, camera)
      renderer.setClearColor(clearColor, alpha)
      renderer.setRenderTarget(previous)
    },
    dispose(): void {
      clearTimeout(timer)
      for (const item of [map, tableMap, geometry, cube, material, target]) item.dispose()
    },
  }
}
