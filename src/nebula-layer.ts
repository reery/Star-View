import {
  AddEquation, Color, CustomBlending, Data3DTexture, DataTexture, Float32BufferAttribute, Frustum, HalfFloatType, InstancedBufferAttribute, InstancedBufferGeometry,
  LinearFilter, Matrix4, Mesh, MinEquation, OneFactor, OneMinusSrcAlphaFactor, OneMinusSrcColorFactor, PlaneGeometry, RedFormat, RepeatWrapping, Scene,
  ShaderMaterial, Sphere, UnsignedByteType, Vector2, Vector3, Vector4, WebGLRenderTarget,
  type Camera, type Texture, type WebGLRenderer,
} from 'three'
import type { StarColorMode } from './astronomy'
// Types only: the nebulae's own code loads with them, while galaxies and clusters need this layer from the start.
import type { createGasKeeper, createMapVolume, VolumeMesh } from './nebula-volume'
import { seededRandom } from './math'
import { wavelengthBandColor, type WavelengthBandId } from './wavelength-vision'

// Each puff is one camera-facing quad: all nebulae share a single instanced draw call.
const NEBULA_MAX_SCREEN_FRACTION = 0.2
// Wider overlapping kernels join the emitting gas into a continuous veil.
// Compensate their larger area so smoothing alone does not add light.
export const PUFF_OVERLAP = 36
const MIN_PUFF_PIXELS = 1.5
/** GLSL: a puff's opacity toward its rim, by the squared distance from its center. */
const puffFalloff = `
      float puffFalloff(float r2) { return (0.82 * exp(-4.0 * r2) + 0.18 * exp(-1.4 * r2)) * (1.0 - smoothstep(0.55, 1.0, r2)); }
`

export function gaussian(random: () => number): number {
  return Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random())
}

interface NebulaBasis {
  lineOfSight: Vector3
  major: Vector3
  minor: Vector3
}

export function nebulaBasis(center: Vector3, observer: Vector3, positionAngleDeg: number): NebulaBasis {
  const lineOfSight = center.clone().sub(observer).normalize()
  // World axes are Galactic (x, z, -y); build local longitude/latitude directions at the target.
  const longitude = Math.atan2(-lineOfSight.z, lineOfSight.x)
  const latitude = Math.asin(Math.max(-1, Math.min(1, lineOfSight.y)))
  const east = new Vector3(-Math.sin(longitude), 0, -Math.cos(longitude))
  const north = new Vector3(-Math.sin(latitude) * Math.cos(longitude), Math.cos(latitude), Math.sin(latitude) * Math.sin(longitude))
  const angle = positionAngleDeg * Math.PI / 180
  const major = north.clone().multiplyScalar(Math.cos(angle)).addScaledVector(east, Math.sin(angle))
  const minor = north.clone().multiplyScalar(-Math.sin(angle)).addScaledVector(east, Math.cos(angle))
  return { lineOfSight, major, minor }
}

/** The instance data every puff layer draws. */
export interface PuffInstances {
  count: number
  centers: Float32Array
  // Per puff: radius pc, alpha, coherent noise scale and nebula-wide offset.
  shapes: Float32Array
  realColors: Float32Array
  vividColors: Float32Array
}

// Copies each drawn source's first `count` puffs into the front of the target buffers. A thinned
// source widens its puffs by `radiusScale`, so fewer puffs cover the same area with the same light;
// `alphaScale` applies the source's exposure.
export function packNebulaInstances(
  drawn: readonly { puffs: PuffInstances; count: number; radiusScale: number; alphaScale: number; volumeIndex?: number }[],
  target: { centers: Float32Array; shapes: Float32Array; realColors: Float32Array; vividColors: Float32Array },
): number {
  let offset = 0
  for (const { puffs, count, radiusScale, alphaScale, volumeIndex } of drawn) {
    target.centers.set(puffs.centers.subarray(0, count * 3), offset * 3)
    target.shapes.set(puffs.shapes.subarray(0, count * 4), offset * 4)
    if (radiusScale !== 1 || alphaScale !== 1 || volumeIndex !== undefined) {
      for (let index = offset; index < offset + count; index++) {
        target.shapes[index * 4]! *= radiusScale
        target.shapes[index * 4 + 1]! *= alphaScale
        // The map stores the noise seed once per nebula, freeing this slot for its row.
        if (volumeIndex !== undefined) target.shapes[index * 4 + 3] = volumeIndex
      }
    }
    target.realColors.set(puffs.realColors.subarray(0, count * 3), offset * 3)
    target.vividColors.set(puffs.vividColors.subarray(0, count * 3), offset * 3)
    offset += count
  }
  return offset
}

/** Bands in which a nebula's young stars outshine its gas. */
export const CLUSTER_BANDS: readonly WavelengthBandId[] = ['x-ray', 'near-infrared']

/**
 * Puffs one source draws. `instances(limit)` returns at least its first `limit` puffs; any prefix is
 * an unbiased level-of-detail subset. With an `extent`, the puffs drawn follow the source's size on screen.
 */
export interface PuffSource {
  count: number
  /** In a band, a source may draw a different shape with the same number of puffs. A source of simulated gas has none. */
  instances?(limit: number, band?: WavelengthBandId): PuffInstances
  /** The simulated gas that the map draws instead of puffs. */
  volume?(shared: Parameters<typeof createMapVolume>[2]): ReturnType<typeof createMapVolume>
  /** Young stars drawn inside the volume in the bands of CLUSTER_BANDS. */
  cluster?: PuffInstances
  /** Limit dense models independently of the broadest diffuse puff. */
  budget?(diameter: number, saving: boolean): number
  /** World center and the two largest semi-axes in pc. */
  extent?: { center: Vector3; semiAxes: readonly [number, number] }
  /** Opacity scale at an exposure lift in a wavelength band; 1 without one, 0 where the source is dark. */
  exposure?(lift: number, band: WavelengthBandId): number
}

export function puffSource(instances: PuffInstances): PuffSource {
  return { count: instances.count, instances: () => instances }
}

// The coarsest level of detail: a nebula only a few pixels across draws just this prefix.
const MIN_DETAIL_PUFFS = 16

/**
 * Puffs a source needs at `pixelsPerPc` (target pixels), from full detail down in steps of four.
 * Thinned puffs widen by √(full / drawn) but stay below the minimum kernel, and about
 * PUFF_OVERLAP of them still overlap per kernel, so the nebula looks the same.
 */
export function detailPuffCount(source: PuffSource, puffRadiusPc: number, pixelsPerPc: number): number {
  const [major, minor] = source.extent!.semiAxes
  const needed = Math.max(PUFF_OVERLAP * major * minor, source.count * puffRadiusPc ** 2) * (pixelsPerPc / MIN_PUFF_PIXELS) ** 2
  let level = source.count
  while (level > MIN_DETAIL_PUFFS && level / 4 >= needed) level /= 4
  return Math.max(Math.min(source.count, MIN_DETAIL_PUFFS), Math.ceil(level))
}

// Filament puffs end at this squared radius. The last fifth of their area holds about 1% of the light.
export const FILAMENT_EXTENT = 0.8

// The extent card and the map use the same seeded density field. Fine octaves read the 32 KiB volume, which
// fits the GPU's texture cache. Smooth lookups read a packed copy instead: green and blue repeat the density
// at offsets for the warp, alpha toward the key light, so one lookup serves each of them.
function nebulaVolumeTextures() {
  const random = seededRandom(0x5eed)
  const size = 32
  const density = Uint8Array.from({ length: size ** 3 }, () => random() * 256)
  const at = (x: number, y: number, z: number) => density[((z & 31) * size + (y & 31)) * size + (x & 31)]!
  const mix = (a: number, b: number, t: number) => a + (b - a) * t
  const packed = new Uint8Array(4 * size ** 3)
  for (let i = 0; i < density.length; i++) {
    const x = i % size
    const y = Math.floor(i / size) % size
    const z = Math.floor(i / size ** 2)
    // Interpolate the density at (-.011, .015, -.009), in texels.
    const row = (v: number, w: number) => mix(at(x, v, w), at(x - 1, v, w), 0.352)
    const slice = (w: number) => mix(row(y, w), row(y + 1, w), 0.48)
    packed[4 * i] = density[i]!
    packed[4 * i + 1] = at(x + 10, y + 10, z + 10)
    packed[4 * i + 2] = at(x + 19, y + 19, z + 19)
    packed[4 * i + 3] = Math.round(mix(slice(z), slice(z - 1), 0.288))
  }
  const texture = (data: Uint8Array<ArrayBuffer>) => {
    const volume = new Data3DTexture(data, size, size, size)
    volume.wrapS = volume.wrapT = volume.wrapR = RepeatWrapping
    volume.minFilter = volume.magFilter = LinearFilter
    volume.needsUpdate = true
    return volume
  }
  const volumeMap = texture(density)
  volumeMap.format = RedFormat
  return { volumeMap, packedMap: texture(packed) }
}

// Everything that samples the noise shares one pair of volumes until its last user releases it,
// including across overlapping viewer rebuilds.
let sharedVolumes: ReturnType<typeof nebulaVolumeTextures> | undefined
let volumeUsers = 0

export function acquireVolumeNoise() {
  const volumes = sharedVolumes ??= nebulaVolumeTextures()
  volumeUsers++
  return {
    ...volumes,
    release() {
      if (--volumeUsers !== 0) return
      volumes.volumeMap.dispose()
      volumes.packedMap.dispose()
      sharedVolumes = undefined
    },
  }
}

export const nebulaVolumeNoise = `
      uniform highp sampler3D volumeMap, packedMap;
      vec4 field(vec3 p) {
        return textureLod(packedMap, p, 0.) - .5;
      }
      float density(vec3 p) {
        return textureLod(volumeMap, p, 0.).r - .5;
      }
`

export const nebulaVolumeShader = `
      ${nebulaVolumeNoise}

      float nebulaLight(vec3 local, float seed, float depth, float r2, float width, float profile, out float edge) {
        // The same gas keeps its structure at every viewing angle.
        vec3 p = local * .14 + seed;
        vec3 drift;
        if (profile < 0.) {
          p = local * .59 + seed;
          drift = field(p * .61).rgb;
          p += .046 * drift;
        } else {
          drift = field(p * .61).rgb;
        }
        p += .025 * drift;
        vec4 center = field(p);
        float broad = center.r;
        // The wings of large camera-facing puffs sweep across more of the
        // volume during an orbit. Filter fine detail there before amplifying it.
        float distanceFromCenter = length(local);
        float fringe = smoothstep(.62, .99, distanceFromCenter) * smoothstep(.005, .08, r2 * width * width);
        float fine = 1. - fringe;
        float cloud = .38 * broad + .25 * density(p * 2.13) + .18 * density(p * 4.65)
                    + fine * (.12 * density(p * 9.7) + .07 * density(p * 20.3));
        // Preserve fine folds along the rim at the card’s highest zoom.
        if (profile < 0.) cloud = .84 * cloud + .16 * density(local * 6. + drift * .23);
        if (profile < 0.) cloud *= .84;
        float nearSide = smoothstep(-.85, .85, depth);
        // A soft key light picks out the sides of knots facing the light.
        float relief = broad - center.a;
        float knots = exp(13. * cloud - .39 + .85 * relief);
        knots = mix(knots, 1., .35 * fringe);
        edge = smoothstep(.34, .86, distanceFromCenter - 1.65 * cloud);
        // Distant layers recede into a softer glow. Dust absorbs most strongly on the near side.
        float transmission = mix(.24, 1.58, nearSide);
        float falloff = exp(-4. * r2) * (1. - (profile < 0. ? smoothstep(.5, ${FILAMENT_EXTENT}, r2) : smoothstep(.6, 1., r2)));
        float light = mix(.62, knots, .55 + .42 * nearSide);
        return transmission * falloff * light;
      }
`

// Every puff layer samples the same noise; it is built once and kept, as layers come and go.
let sharedNoise: DataTexture | null = null

export function noiseTexture(): DataTexture {
  if (sharedNoise) return sharedNoise
  const size = 64
  const random = seededRandom(0x5eed)
  const octaves = [{ cells: 4, weight: 0.55 }, { cells: 8, weight: 0.3 }, { cells: 16, weight: 0.15 }]
    .map((octave) => ({ ...octave, lattice: Float32Array.from({ length: octave.cells * octave.cells }, random) }))
  const smooth = (value: number) => value * value * (3 - 2 * value)
  const data = new Uint8Array(size * size)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let value = 0
      for (const { cells, weight, lattice } of octaves) {
        const fx = x / size * cells
        const fy = y / size * cells
        const x0 = Math.floor(fx)
        const y0 = Math.floor(fy)
        const sx = smooth(fx - x0)
        const sy = smooth(fy - y0)
        const at = (column: number, row: number) => lattice[(row % cells) * cells + (column % cells)]!
        const top = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * sx
        const bottom = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * sx
        value += weight * (top + (bottom - top) * sy)
      }
      data[y * size + x] = Math.round(value * 255)
    }
  }
  sharedNoise = new DataTexture(data, size, size, RedFormat, UnsignedByteType)
  sharedNoise.wrapS = sharedNoise.wrapT = RepeatWrapping
  sharedNoise.magFilter = sharedNoise.minFilter = LinearFilter
  sharedNoise.generateMipmaps = false
  sharedNoise.needsUpdate = true
  return sharedNoise
}

export interface NebulaLayer {
  mesh: Mesh
  /** Resolved gas, and in the third texture's alpha its dust lanes, for transparent stars that cannot write sprite depth. */
  readonly resolvedGas: readonly Texture[] | null
  setVisible(visible: readonly boolean[]): void
  /** Loads the detail of the selected nebula before any other. */
  setSelected(id: string | null): void
  /** Lets the nebula one is closest to take its finest cells. */
  setHd(enabled: boolean): void
  /** Whether the finest cells are loading or shown. */
  hdActive(): boolean
  setLevelOfDetail(fraction: number): void
  setColorMode(mode: StarColorMode): void
  /** Lifts fainter puffs, in steps of a longer exposure. */
  setExposureLift(lift: number): void
  /** The lowest exposure of any source shown, e.g. to make faint sources visible in a wavelength band; 0 by default. */
  setMinimumExposure(minimum: number): void
  setViewportHeight(pixels: number): void
  /** Drops the simulated gas, as the graphics context was lost. The next frame loads it again. */
  reload(): void
  /** Scales every puff's opacity, e.g. to fade the whole layer in. */
  setOpacity(opacity: number): void
  /**
   * Shows the layer in a wavelength band: each source's exposure follows the band, the whole layer's opacity scales
   * by weight, and outside visible light emitting puffs take the band's false colors.
   */
  setBand(band: WavelengthBandId, weight?: number): void
  /**
   * Draws the puffs of a half-resolution layer for the coming frame, each source with the detail
   * its size on screen needs; a no-op otherwise.
   */
  renderOffscreen(renderer: WebGLRenderer, camera: Camera): void
  /**
   * Gives each source with an extent the detail its size on screen needs, before the frame renders.
   * Half-resolution layers do this in renderOffscreen.
   */
  updateDetail(camera: Camera): void
  /** Puffs of the visible sources at full detail, after the power-saving fraction. */
  puffCount(): number
  /** Puffs drawn. */
  instanceCount(): number
  /** Whether simulated gas on screen is still on its way. */
  loading(): boolean
  dispose(): void
}

interface PuffLayerOptions {
  maxScreenFraction?: number
  /**
   * Render emitting puffs at half resolution, a quarter of the fill cost, and composite them
   * in the scene with the nearest puff depth so opaque objects and cloud absorption still sort.
   */
  halfResolution?: boolean
  /** Per-source frames for the interactive nebula map. */
  frames?: DataTexture
  /** Loads the cells of the sources' simulated gas. */
  keeper?(volumes: readonly VolumeMesh[]): ReturnType<typeof createGasKeeper>
}

/** The most pixels a half-resolution target holds. */
export const MOST_PIXELS = 1.2e6

// View depth (pc) stored as a fraction of this range in the half-resolution alpha channel.
export const OFFSCREEN_DEPTH_RANGE = 4096

// Leave headroom for overlapping knots in the half-float screen blend.
// Eight times the stored optical depth recovers the original opacity.
export const GAS_DEPTH_SCALE = 8

// Start resolving the volume when it spans this fraction of the viewport height.
const VOLUME_START = 0.06
// Pixels across a cube of simulated gas from which its young stars show.
const CLUSTER_START = 20
// Share of a volume's steps that suffices on the map, whose composite evens out the grain.
const MAP_STEPS = 0.6

// The composite is drawn in tiles, as nebulae leave much of the screen empty.
const TILE_COLUMNS = 24
const TILE_ROWS = 16
/** Pixels of the target around a nebula that its smoothing and its smallest puffs reach. */
const TILE_MARGIN = 2 + 2 * MIN_PUFF_PIXELS

/** A screen of tiles that draws only the marked ones. */
function screenTiles() {
  const geometry = new PlaneGeometry(2, 2, TILE_COLUMNS, TILE_ROWS)
  const all = geometry.index!.array.slice()
  const marked = new Uint8Array(TILE_COLUMNS * TILE_ROWS), drawn = new Uint8Array(marked.length).fill(1)
  const at = new Vector4()
  return {
    geometry,
    clear() { marked.fill(0) },
    /** Marks the tiles that a body may cover, given corners around it and the size of the target. */
    mark(corners: readonly Vector3[], viewProjection: Matrix4, { width, height }: { width: number; height: number }) {
      let left = Infinity, right = -Infinity, bottom = Infinity, top = -Infinity, behind = 0
      for (const { x, y, z } of corners) {
        at.set(x, y, z, 1).applyMatrix4(viewProjection)
        if (at.w <= 0) {
          behind++
          continue
        }
        left = Math.min(left, at.x / at.w)
        right = Math.max(right, at.x / at.w)
        bottom = Math.min(bottom, at.y / at.w)
        top = Math.max(top, at.y / at.w)
      }
      if (behind === corners.length) return
      // The camera is in or beside it.
      if (behind) {
        marked.fill(1)
        return
      }
      const column = (x: number) => Math.floor((x + 1) / 2 * TILE_COLUMNS), row = (y: number) => Math.floor((1 - y) / 2 * TILE_ROWS)
      const across = 2 * TILE_MARGIN / width, along = 2 * TILE_MARGIN / height
      const last = Math.min(TILE_COLUMNS - 1, column(right + across)), lowest = Math.min(TILE_ROWS - 1, row(bottom - along))
      for (let y = Math.max(0, row(top + along)); y <= lowest; y++) {
        for (let x = Math.max(0, column(left - across)); x <= last; x++) marked[y * TILE_COLUMNS + x] = 1
      }
    },
    /** Draws the marked tiles from now on. */
    commit() {
      if (marked.every((shown, tile) => shown === drawn[tile])) return
      drawn.set(marked)
      const index = geometry.index!
      let count = 0
      for (let tile = 0; tile < drawn.length; tile++) if (drawn[tile]) for (let i = 0; i < 6; i++) index.array[count++] = all[6 * tile + i]!
      index.needsUpdate = true
      geometry.setDrawRange(0, count)
    },
  }
}

/** Corners of a box around a center. */
const cubeCorners = (center: Vector3, half: number) => Array.from({ length: 8 }, (_, corner) =>
  new Vector3(corner & 1 ? half : -half, corner & 2 ? half : -half, corner & 4 ? half : -half).add(center))

function createHalfResolutionComposite(target: WebGLRenderTarget) {
  const lightMap = { value: target.texture }
  const materialParameters = {
    uniforms: { nebulaMap: { value: target.texture }, lightMap, orionMap: { value: target.textures[2] } },
    transparent: true,
    // The same screen compositing as full-resolution puffs; screening is order independent.
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcColorFactor,
    blendSrcAlpha: OneFactor,
    blendDstAlpha: OneMinusSrcAlphaFactor,
    depthTest: true,
    depthWrite: false,
    toneMapped: false,
    vertexShader: `
      varying vec2 vUv;
      varying vec2 vDepthProjection;
      void main() {
        vUv = uv;
        vDepthProjection = vec2(projectionMatrix[2][2], projectionMatrix[3][2]);
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D nebulaMap;
      uniform sampler2D lightMap;
      uniform sampler2D orionMap;
      varying vec2 vUv;
      varying vec2 vDepthProjection;
      // Neighboring rays start their steps at different places. Four lookups between the texels even that grain out.
      vec4 smoothed(sampler2D map) {
        vec2 aside = .5 / vec2(textureSize(map, 0));
        return .25 * (texture2D(map, vUv + aside) + texture2D(map, vUv - aside)
          + texture2D(map, vUv + vec2(aside.x, -aside.y)) + texture2D(map, vUv + vec2(-aside.x, aside.y)));
      }
      void main() {
        #ifdef DETAIL
          vec3 encoded = smoothed(nebulaMap).rgb;
          vec4 highlights = smoothed(orionMap);
          if (highlights.a > .998 && max(encoded.r, max(encoded.g, encoded.b)) < 0.0005 / ${GAS_DEPTH_SCALE}.0) discard;
          // Recover channel ratios before dense gas saturates to neutral gray.
          vec3 optical = -${GAS_DEPTH_SCALE}.0 * log(max(vec3(.0001), 1. - encoded));
          // Barnard's Loop is drawn far brighter than it is. Take its share back out where denser gas would outshine it,
          // or its red would tint every nebula seen through it. Its green is about half its blue.
          vec3 loop = min(optical, -${GAS_DEPTH_SCALE}.0 * log(max(vec3(.0001), 1. - highlights.gbb)) * vec3(1., .5, 1.));
          vec3 dense = optical - loop;
          float outshone = exp(-4. * max(dense.r, max(dense.g, dense.b)));
          optical = dense + loop * outshone;
          float peak = max(1e-6, max(optical.r, max(optical.g, optical.b)));
          vec3 color = 1. - exp(-optical);
          float coverage = max(color.r, max(color.g, color.b));
          color = mix(color, optical * (coverage / peak), .78 * smoothstep(.75, 5., peak));

          // Compress highlights independently of opacity.
          float luma = dot(color, vec3(.2126, .7152, .0722));
          color = mix(color, vec3(luma), .16) * (.9 / (1. + 1.05 * coverage));
          color *= 1. + .44 * smoothstep(1., 14., peak);
          // Simulated gas and the Loop keep their full contrast.
          float highlight = mix(1., highlights.r, min(1., max(dense.r, max(dense.g, dense.b)) / peak));
          color = mix(color, 1. - exp(-.54 * optical), highlight);
          // A dark lane hides the sky behind it as well as the gas.
          coverage = 1. - (1. - coverage) * highlights.a;
        #else
          vec3 color = smoothed(lightMap).rgb;
          float coverage = max(color.r, max(color.g, color.b));
          if (coverage < 0.0005) discard;
        #endif
        // Nearest-texel depth: filtering would blend gas depth with the empty-sky sentinel.
        ivec2 size = textureSize(nebulaMap, 0);
        float viewDepth = texelFetch(nebulaMap, min(ivec2(vUv * vec2(size)), size - 1), 0).a * ${OFFSCREEN_DEPTH_RANGE}.0;
        gl_FragDepth = clamp((vDepthProjection.y / viewDepth - vDepthProjection.x) * 0.5 + 0.5, 0.0, 1.0);
        gl_FragColor = vec4(color, coverage);
      }
    `,
  } as const
  const material = new ShaderMaterial(materialParameters)
  const tiles = screenTiles(), detailTiles = screenTiles()
  const mesh = new Mesh(tiles.geometry, material)
  mesh.frustumCulled = false
  // Screen blending ties transmission to RGB. Composite resolved gas separately
  // with premultiplied alpha so dimming it cannot reveal more of the sky.
  const detail = target.textures[1] && new Mesh(detailTiles.geometry, new ShaderMaterial({
    ...materialParameters,
    defines: { DETAIL: '' },
    blendDst: OneMinusSrcAlphaFactor,
  }))
  if (detail) {
    detail.frustumCulled = false
    detail.renderOrder = 2.4 // Between opaque star cores and transparent star sprites.
    mesh.add(detail)
  }
  return {
    mesh,
    setDetail(visible: boolean) {
      if (!detail) return
      detail.visible = visible
      lightMap.value = visible ? target.textures[1]! : target.texture
    },
    /** Limits drawing to where simulated gas and puffs, given by corners around each, may show. */
    cover(volumes: readonly (readonly Vector3[])[], puffs: readonly (readonly Vector3[])[], viewProjection: Matrix4) {
      tiles.clear()
      detailTiles.clear()
      for (const corners of puffs) {
        tiles.mark(corners, viewProjection, target)
        if (detail?.visible) detailTiles.mark(corners, viewProjection, target)
      }
      // Resolved gas is not in the light that the first screen shows then.
      for (const corners of volumes) (detail?.visible ? detailTiles : tiles).mark(corners, viewProjection, target)
      tiles.commit()
      detailTiles.commit()
    },
    dispose() {
      tiles.geometry.dispose()
      detailTiles.geometry.dispose()
      material.dispose()
      detail?.material.dispose()
    },
  }
}

/** Instanced quads with per-puff attributes; `update` uploads the first `count` puffs packed into `buffers`. */
// Growable instances start this small: a distant source draws only its coarsest puffs.
const FIRST_PUFFS = 256

/** Instanced puffs. With `grow`, room for them is made by `reserve` as the view needs it, up to the capacity. */
export function puffInstances(capacity: number | PuffInstances, grow = false) {
  const geometry = new InstancedBufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3))
  geometry.setIndex([0, 1, 2, 0, 2, 3])
  const allocate = (size: number) => ({
    centers: new Float32Array(size * 3),
    shapes: new Float32Array(size * 4),
    realColors: new Float32Array(size * 3),
    vividColors: new Float32Array(size * 3),
  })
  const most = typeof capacity === 'number' ? capacity : capacity.count
  const buffers = typeof capacity === 'number' ? allocate(grow ? Math.min(capacity, FIRST_PUFFS) : capacity) : capacity
  const attach = () => {
    const attributes = [
      ['puffCenter', new InstancedBufferAttribute(buffers.centers, 3)],
      ['puffShape', new InstancedBufferAttribute(buffers.shapes, 4)],
      ['puffRealColor', new InstancedBufferAttribute(buffers.realColors, 3)],
      ['puffVividColor', new InstancedBufferAttribute(buffers.vividColors, 3)],
    ] as const
    for (const [name, attribute] of attributes) geometry.setAttribute(name, attribute)
    return attributes
  }
  let attributes = attach()
  geometry.instanceCount = 0
  return {
    geometry,
    buffers,
    /** Makes room for `count` puffs, growing fourfold at a time. */
    reserve(count: number): void {
      const held = buffers.centers.length / 3
      if (count <= held) return
      Object.assign(buffers, allocate(Math.min(most, Math.max(count, 4 * held))))
      // Frees the smaller GPU buffers; the larger ones upload with the next drawing.
      geometry.dispose()
      attributes = attach()
    },
    update(count: number): number {
      geometry.instanceCount = count
      if (count === 0) return count
      for (const [, attribute] of attributes) {
        attribute.clearUpdateRanges()
        attribute.addUpdateRange(0, count * attribute.itemSize)
        attribute.needsUpdate = true
      }
      return count
    },
  }
}

export function createPuffLayer(
  sources: readonly PuffSource[],
  mode: StarColorMode,
  { maxScreenFraction = NEBULA_MAX_SCREEN_FRACTION, halfResolution = false, frames, keeper: createKeeper }: PuffLayerOptions = {},
): NebulaLayer {
  const simulated = (source: PuffSource) => !!frames && !!source.volume
  const gas = puffInstances(sources.reduce((sum, source) => sum + (simulated(source) ? source.cluster?.count ?? 0 : source.count), 0), true)
  const volumes = frames && acquireVolumeNoise()
  const uniforms = {
    volumeMap: { value: volumes?.volumeMap },
    packedMap: { value: volumes?.packedMap },
    frames: { value: frames },
    fullDetail: { value: true },
    resolveGas: { value: false },
    /** Whether simulated gas shows its natural colors. */
    natural: { value: false },
    noiseMap: { value: noiseTexture() },
    colorMix: { value: 0 },
    gain: { value: 0 },
    alphaScale: { value: 1 },
    viewportHeight: { value: 1 },
    maxScreenFraction: { value: maxScreenFraction },
    minPixels: { value: MIN_PUFF_PIXELS },
    bandMix: { value: 0 },
    bandShort: { value: new Color() },
    bandLong: { value: new Color() },
  }
  let band: WavelengthBandId = 'visible'
  const setColorMode = (next: StarColorMode) => {
    uniforms.colorMix.value = next === 'exaggerated' ? 1 : 0
    uniforms.natural.value = next === 'real' && band === 'visible'
    uniforms.gain.value = next === 'exaggerated' ? 2.6 : 2.3
  }
  setColorMode(mode)
  const volumeVaryings = `
      #ifdef NEBULA_VOLUME
        varying vec4 vLocal; // position in nebula radii, detail weight
        varying vec3 vLight; // seed, depth toward camera, puff radius
        flat varying float vProfile; // Interpolation can break exact profile comparisons within a quad.
        flat varying float vExtent; // squared kernel radius
      #endif
  `
  const shaders = {
    vertexShader: `
      ${volumeVaryings}
      #ifdef NEBULA_VOLUME
        uniform highp sampler2D frames;
        uniform bool fullDetail;
      #else
        const bool fullDetail = false;
      #endif
      attribute vec3 puffCenter;
      attribute vec4 puffShape;
      attribute vec3 puffRealColor;
      attribute vec3 puffVividColor;
      uniform float colorMix;
      uniform float alphaScale;
      uniform float viewportHeight;
      uniform float maxScreenFraction;
      uniform float minPixels;
      uniform float bandMix;
      uniform vec3 bandShort;
      uniform vec3 bandLong;
      varying vec2 vUv;
      varying vec3 vNoisePosition;
      varying vec3 vColor;
      varying float vAlpha;
      varying float vViewDepth;
      #ifndef HALF_RESOLUTION_TARGET
        uniform float gain;
        ${puffFalloff}
      #endif
      void main() {
        vec4 viewCenter = modelViewMatrix * vec4(puffCenter, 1.0);
        float depth = -viewCenter.z;
        vViewDepth = depth;
        float radius = puffShape.x;
        // Keep nearby volume detail until the camera enters the gas. Cap the
        // projected radius so a close fly-through still bounds overdraw.
        bool showVolume = fullDetail && bandMix == 0.;
        vec2 fadeRange = showVolume ? vec2(.55, 2.8) : vec2(1., 4.);
        float nearFade = smoothstep(fadeRange.x * radius, fadeRange.y * radius, depth);
        float screenLimit = maxScreenFraction * (showVolume ? 1.1 : 1.);
        float pixelRadius = radius * projectionMatrix[1][1] * 0.5 * viewportHeight / max(depth, 1e-6);
        float scale = min(1.0, viewportHeight * screenLimit / max(pixelRadius, 1e-6));
        // Subpixel puffs grow to a stable minimum size with energy-preserving alpha.
        float grow = max(1.0, minPixels / max(pixelRadius, 1e-6));
        vAlpha = puffShape.y * alphaScale * nearFade / (grow * grow);
        if (vAlpha < 0.001) {
          gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
          return;
        }
        vColor = mix(puffRealColor, puffVividColor, colorMix);
        // Outside visible light, the brightest gas takes the band's short-wavelength color.
        float brightness = smoothstep(0.02, 0.35, dot(vColor, vec3(0.2126, 0.7152, 0.0722)));
        vColor = mix(vColor, mix(bandLong, bandShort, brightness), bandMix);
        vUv = position.xy;
        #ifndef HALF_RESOLUTION_TARGET
          // Light below half a step of an 8-bit frame changes nothing. Leave out the rim that is that faint, at most 1.32 times the falloff.
          float reach = 1.;
          for (int i = 0; i < 15 && 1. - exp(-vAlpha * puffFalloff(reach - .0625) * 1.32 * gain) < .49 / 255.; i++) reach -= .0625;
          vUv *= sqrt(reach);
        #endif
        float seed = puffShape.w;
        #ifdef NEBULA_VOLUME
          int row = int(puffShape.w);
          vec4 axis = texelFetch(frames, ivec2(1, row), 0);
          seed = axis.w;
          vec4 origin = texelFetch(frames, ivec2(0, row), 0);
          vec3 toEye = cameraPosition - origin.xyz;
          // Projected diameter as a fraction of viewport height. No per-frame repacking.
          float eyeDistance = max(length(toEye), 1e-6);
          float diameter = origin.w * projectionMatrix[1][1] / eyeDistance;
          vec4 north = texelFetch(frames, ivec2(2, row), 0);
          float detail = fullDetail && (bandMix == 0. || north.w < 0.) ? smoothstep(${VOLUME_START}, .32, diameter) : 0.;
          // Tighter footprints bound overdraw. Keep extra spread on fine filaments.
          float fine = 1. - smoothstep(.02, .07, radius / origin.w);
          float spread = mix(1., (north.w < 0. ? .94 : .80) + .38 * fine, detail);
          scale *= spread;
          vAlpha /= spread * spread;
          // The distant shader needs the full kernel until the volume replaces it.
          vExtent = north.w < 0. && detail >= .999 ? ${FILAMENT_EXTENT} : 1.;
          vUv *= sqrt(vExtent);
        #endif
        vec2 offset = vUv * radius * scale * grow;
        // Sample one continuous field across overlapping puffs. Billboard
        // offsets use the camera's world-space right/up directions so the
        // texture stays attached to the gas as the camera turns.
        vec3 cameraRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        vec3 cameraUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
        vec3 worldPosition = (modelMatrix * vec4(puffCenter, 1.0)).xyz + cameraRight * offset.x + cameraUp * offset.y;
        vNoisePosition = worldPosition * puffShape.z + seed;
        #ifdef NEBULA_VOLUME
          vec3 local = (worldPosition - origin.xyz) / origin.w;
          mat3 basis = mat3(axis.xyz, north.xyz, cross(axis.xyz, north.xyz));
          vLocal = vec4(local * basis, detail);
          vProfile = north.w;
          vLight = vec3(seed, dot(local, toEye) / eyeDistance, radius * spread / origin.w);
        #endif
        gl_Position = projectionMatrix * (viewCenter + vec4(offset, 0.0, 0.0));
      }
    `,
    fragmentShader: `
      ${volumeVaryings}
      #ifdef NEBULA_VOLUME
        layout(location = 1) out vec4 distantLight;
        layout(location = 2) out vec4 orionLight; // highlight in red, the Loop's red and blue in green and blue, transmission of dust lanes in alpha
        uniform bool resolveGas;
        ${nebulaVolumeShader}
      #endif
      uniform sampler2D noiseMap;
      uniform float gain;
      varying vec2 vUv;
      varying vec3 vNoisePosition;
      varying vec3 vColor;
      varying float vAlpha;
      varying float vViewDepth;
      ${puffFalloff}
      void main() {
        float r2 = dot(vUv, vUv);
        if (r2 >= 1.0) discard;
        #ifdef NEBULA_VOLUME
          if (r2 >= vExtent) discard;
          vec3 volumeColor = vec3(0.);
          orionLight = vec4(0., 0., 0., 1.); // MIN blending keeps the transmission.
          if (vLocal.w > 0.) {
            float edge;
            float light = nebulaLight(vLocal.xyz, vLight.x, vLight.y, r2, vLight.z, vProfile, edge);
            float volumeGain = vProfile < 0. ? 3.2 : 1.;
            vec3 optical = vColor * vAlpha * gain * volumeGain * light;
            volumeColor = 1. - exp(-optical * (resolveGas ? vLocal.w / ${GAS_DEPTH_SCALE}.0 : 1.));
            // At full detail skip the distant shader, retaining the depth sentinel.
            if (vLocal.w >= .999) {
              float coverage = max(volumeColor.r, max(volumeColor.g, volumeColor.b));
              float cutoff = resolveGas ? .002 / ${GAS_DEPTH_SCALE}.0 : .002;
              gl_FragColor = vec4(volumeColor, coverage > cutoff ? vViewDepth / ${OFFSCREEN_DEPTH_RANGE}.0 : 1.);
              distantLight = vec4(0., 0., 0., 1.);
              return;
            }
          }
        #endif
        // A soft outer wing reveals faint gas like a stretched long exposure,
        // while the smooth cutoff avoids individual circular sprite outlines.
        float falloff = puffFalloff(r2);
        vec3 p = vNoisePosition;
        float broad = texture2D(noiseMap, p.xy * 0.55 + p.z * vec2(0.21, -0.17)).r;
        float detail = texture2D(noiseMap, p.yz + p.x * vec2(-0.31, 0.23)).r;
        float wisps = smoothstep(0.38, 0.7, detail);
        float emission = 0.72 + 0.42 * broad + 0.18 * wisps;
        float alpha = 1.0 - exp(-vAlpha * falloff * emission * gain);
        #ifdef HALF_RESOLUTION_TARGET
          // Render targets stay linear, so encode for display as the canvas would.
          gl_FragColor = vec4(sRGBTransferOETF(vec4(vColor, 1.0)).rgb * alpha,
            alpha > 0.002 ? vViewDepth / ${OFFSCREEN_DEPTH_RANGE}.0 : 1.0);
        #else
          gl_FragColor = vec4(vColor, alpha);
          #include <colorspace_fragment>
          gl_FragColor.rgb *= gl_FragColor.a;
        #endif
        #ifdef NEBULA_VOLUME
          // Keep the distant light out of the optical depth decoded for stars.
          distantLight = vec4(gl_FragColor.rgb * (1. - vLocal.w), 1.);
          gl_FragColor.rgb = resolveGas ? volumeColor : mix(gl_FragColor.rgb, volumeColor, vLocal.w);
        #endif
      }
    `,
  }
  const defines = { ...(halfResolution && { HALF_RESOLUTION_TARGET: '' }), ...(frames && { NEBULA_VOLUME: '' }) }
  const material = new ShaderMaterial({
    uniforms,
    ...shaders,
    defines,
    transparent: true,
    // Screen compositing gives overlapping emission a gentle highlight rolloff
    // instead of clipping large areas to white and overwhelming stellar marks.
    // Half-resolution targets keep the nearest puff depth in alpha instead of coverage.
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcColorFactor,
    blendSrcAlpha: OneFactor,
    blendDstAlpha: OneMinusSrcAlphaFactor,
    blendEquationAlpha: halfResolution ? MinEquation : AddEquation,
    premultipliedAlpha: true,
    depthTest: !halfResolution,
    depthWrite: false,
    toneMapped: false,
  })
  const puffs = new Mesh(gas.geometry, material)
  puffs.frustumCulled = false
  const target = halfResolution ? new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false, count: frames ? 3 : 1 }) : null
  const offscreen = target ? new Scene().add(puffs) : null
  // Drawn back to front.
  const layers: { emitter: Mesh; /** Dust of a volume that dims the nebulae behind it. */ veil?: Mesh | undefined; radius: number; center: Vector3; depth: number }[] = []
  /** Simulated gas; `lit` while its source shows in the band, `near` once its young stars can be seen. */
  const resolved = new Map<number, { volume: ReturnType<typeof createMapVolume>; /** Of its box. */ corners: Vector3[]; lit: boolean; near: boolean }>()
  if (offscreen && frames) sources.forEach((source, index) => {
    const volume = source.volume?.(uniforms)
    if (!volume) return
    volume.setBand('visible')
    volume.mesh.visible = false
    volume.mesh.geometry.computeBoundingBox()
    const corners = cubeCorners(new Vector3(), volume.mesh.geometry.boundingBox!.max.x).map((corner) => corner.applyMatrix4(volume.mesh.matrix))
    resolved.set(index, { volume, corners, lit: false, near: false })
    offscreen.add(volume.mesh)
    if (volume.dust) offscreen.add(volume.dust)
    layers.push({ emitter: volume.mesh, veil: volume.dust, center: source.extent!.center, radius: source.extent!.semiAxes[0], depth: 0 })
  })
  const keeper = resolved.size ? createKeeper?.([...resolved.values()].map(({ volume }) => volume)) : undefined
  const composite = target && createHalfResolutionComposite(target)
  const mesh = composite?.mesh ?? puffs
  // After opaque-like star cores (2), before additive stellar halos (3).
  mesh.renderOrder = 2.5
  mesh.visible = false
  const drawingSize = new Vector2()
  const clearColor = new Color()
  const cameraPosition = new Vector3()
  const viewProjection = new Matrix4()
  const frustum = new Frustum()
  const bounds = new Sphere()
  const visibility = sources.map(() => false)
  // Puffs each source needs on screen; sources without an extent always draw all of theirs.
  const screenCounts = sources.map((source) => source.extent ? Math.min(source.count, MIN_DETAIL_PUFFS) : source.count)
  // Largest radius among each source's coarsest puffs, measured once they exist.
  const puffRadii = sources.map(() => 0)
  let fraction = 1
  let opacity = 1
  let exposureLift = 0
  let minimumExposure = 0
  let bandWeight = 1
  let selected: string | null = null
  /** Corners around each nebula's packed puffs. */
  let puffCorners: Vector3[][] = []
  // Whether anything the packed instances depend on changed since they were packed.
  let dirty = true

  function updateAlphaScale(): void {
    uniforms.alphaScale.value = opacity * bandWeight / fraction
  }

  function repack(): void {
    if (!dirty) return
    dirty = false
    uniforms.fullDetail.value = fraction === 1
    let volumesShown = false
    for (const entry of resolved.values()) entry.lit = false
    const drawn = sources.flatMap((source, index) => {
      if (!visibility[index]) return []
      const exposure = source.exposure?.(exposureLift, band) ?? 1
      // Sources dark in the band cost nothing.
      if (exposure === 0) return []
      const simulation = resolved.get(index)
      if (simulation) {
        // The shared opacity makes up for thinned puffs, which a volume does not have.
        simulation.volume.setExposure(Math.max(exposure, minimumExposure) * fraction)
        volumesShown = simulation.lit = true
        const cluster = simulation.near && CLUSTER_BANDS.includes(band) ? source.cluster : undefined
        return cluster ? [{ puffs: cluster, count: Math.ceil(cluster.count * fraction), radiusScale: 1, volumeIndex: index, alphaScale: Math.max(exposure, minimumExposure), center: source.extent!.center }] : []
      }
      const screenCount = screenCounts[index]!
      const count = Math.max(1, Math.ceil(screenCount * fraction))
      const thinning = source.count / screenCount
      // Large haze kernels make full area compensation expensive and blur the
      // silhouette. Put part of the missing light into opacity instead.
      const radiusScale = source.budget ? thinning ** 0.32 : Math.sqrt(thinning)
      const compensation = source.budget ? thinning / (radiusScale * radiusScale) : 1
      const alphaScale = Math.max(exposure, minimumExposure) * compensation
      const volumeIndex = frames ? index : undefined
      const puffs = source.instances!(count, band)
      return [{ puffs, count, radiusScale, volumeIndex, alphaScale, center: source.extent?.center ?? new Vector3().fromArray(puffs.centers) }]
    })
    gas.reserve(drawn.reduce((sum, { count }) => sum + count, 0))
    const count = gas.update(packNebulaInstances(drawn, gas.buffers))
    if (offscreen) puffs.visible = count > 0
    if (composite) puffCorners = drawn.map(({ puffs: { centers, shapes }, count, radiusScale, center }) => {
      let reach = 0
      for (let puff = 0; puff < count; puff++) {
        // To the corners of its square, which the shader spreads by up to a third.
        reach = Math.max(reach, Math.hypot(centers[3 * puff]! - center.x, centers[3 * puff + 1]! - center.y, centers[3 * puff + 2]! - center.z) + 1.9 * radiusScale * shapes[4 * puff]!)
      }
      return cubeCorners(center, reach)
    })
    mesh.visible = (volumesShown || count > 0) && bandWeight > 0
    updateAlphaScale()
  }

  /** Whether two nebulae cover each other on screen, taken as spheres. */
  function overlap(a: { center: Vector3; radius: number }, b: { center: Vector3; radius: number }): boolean {
    const [toA, toB] = [a.center.clone().sub(cameraPosition), b.center.clone().sub(cameraPosition)]
    const reach = (to: Vector3, radius: number) => Math.asin(Math.min(1, radius / to.length()))
    return toA.angleTo(toB) < reach(toA, a.radius) + reach(toB, b.radius)
  }

  function updateDetail(camera: Camera, height: number, renderer?: WebGLRenderer): void {
    cameraPosition.setFromMatrixPosition(camera.matrixWorld)
    let hasDetail = false
    const seen: { volume: VolumeMesh; pixels: number }[] = []
    viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    if (resolved.size) frustum.setFromProjectionMatrix(viewProjection)
    const projection = camera.projectionMatrix.elements[5]!
    const pixelsPerPcAtUnitDistance = projection * 0.5 * height
    for (const [index, entry] of resolved) {
      const { volume, lit } = entry
      volume.mesh.visible = false
      if (!lit) continue
      const { center } = sources[index]!.extent!
      // The near part of the gas sets its detail.
      const distance = cameraPosition.distanceTo(center)
      const pixels = 2 * volume.half * pixelsPerPcAtUnitDistance / Math.max(distance - 0.3 * volume.half, 0.2 * volume.half)
      if (pixels > CLUSTER_START !== entry.near) {
        entry.near = !entry.near
        dirty = true
      }
      // The gas widens with depth, up to half again as wide as its cube.
      const shown = volume.setPixels(pixels, fraction < 1 ? 0.4 : MAP_STEPS) && frustum.intersectsSphere(bounds.set(center, 1.8 * volume.half))
      if (shown || volume.id === selected) seen.push({ volume, pixels })
      if (!shown) continue
      if (volume.ready()) hasDetail = volume.mesh.visible = true
    }
    if (renderer) keeper?.update(renderer, seen, fraction < 1, selected)
    sources.forEach((source, index) => {
      if (!source.extent || !visibility[index] || resolved.has(index)) return
      if (!source.budget && puffRadii[index] === 0) {
        const floor = Math.min(source.count, MIN_DETAIL_PUFFS)
        const { shapes } = source.instances!(floor, band)
        for (let puff = 0; puff < floor; puff++) puffRadii[index] = Math.max(puffRadii[index]!, shapes[puff * 4]!)
      }
      // The nearest point of the nebula sets its detail; from inside it, everything is drawn.
      const centerDistance = cameraPosition.distanceTo(source.extent.center)
      const radius = source.extent.semiAxes[0]
      if (radius * projection > VOLUME_START * centerDistance) hasDetail = true
      const distance = centerDistance - radius
      const screenCount = source.budget
        ? Math.min(source.count, Math.ceil(source.budget(radius * projection / centerDistance, fraction < 1) / fraction))
        : distance > 0 ? detailPuffCount(source, puffRadii[index]!, pixelsPerPcAtUnitDistance / distance) : source.count
      if (screenCount === screenCounts[index]) return
      screenCounts[index] = screenCount
      dirty = true
    })
    repack()
    // Camera +Z points toward the viewer. Draw each dusty nebula's light and then
    // its dust, back to front, so the Flame cannot absorb foreground Orion light.
    const view = camera.matrixWorldInverse.elements
    const depthOf = ({ x, y, z }: Vector3) => x * view[2]! + y * view[6]! + z * view[10]!
    for (const entry of layers) entry.depth = depthOf(entry.center)
    layers.sort((a, b) => a.depth - b.depth)
    let order = 1 // The shared emission batch draws first.
    const drawn: typeof layers = []
    for (const layer of layers) {
      const { emitter, veil } = layer
      if (veil) veil.visible = false
      if (!emitter.visible) continue
      if (veil) {
        // Only where another nebula shows behind it is its dust worth a second look.
        veil.visible = drawn.some((behind) => overlap(layer, behind))
        veil.renderOrder = order++
      }
      drawn.push(layer)
      emitter.renderOrder = order++
    }
    uniforms.resolveGas.value = !!frames && hasDetail && band === 'visible' && uniforms.fullDetail.value && uniforms.colorMix.value === 1
    composite?.setDetail(uniforms.resolveGas.value)
    composite?.cover([...resolved.values()].flatMap(({ volume, corners }) => volume.mesh.visible ? [corners] : []), puffCorners, viewProjection)
  }

  return {
    mesh,
    get resolvedGas() { return target && mesh.visible && uniforms.resolveGas.value ? target.textures : null },
    setVisible(next) {
      sources.forEach((_, index) => {
        const shown = next[index] === true
        if (visibility[index] === shown) return
        visibility[index] = shown
        dirty = true
      })
      repack()
    },
    setSelected(id) {
      selected = id
    },
    setHd: (enabled) => keeper?.setHd(enabled),
    hdActive: () => !!keeper?.hdActive(),
    setLevelOfDetail(next) {
      if (!(next > 0 && next <= 1) || next === fraction) return
      fraction = next
      dirty = true
      repack()
    },
    setExposureLift(next) {
      if (next === exposureLift) return
      exposureLift = next
      dirty = true
      repack()
    },
    setMinimumExposure(next) {
      if (next === minimumExposure) return
      minimumExposure = next
      dirty = true
      repack()
    },
    setColorMode,
    setViewportHeight(pixels) {
      if (pixels > 0) uniforms.viewportHeight.value = pixels
    },
    reload: () => keeper?.reload(),
    setOpacity(next) {
      opacity = next
      updateAlphaScale()
    },
    setBand(next, weight = 1) {
      band = next
      bandWeight = weight
      uniforms.natural.value = uniforms.colorMix.value === 0 && next === 'visible'
      for (const { volume } of resolved.values()) volume.setBand(next)
      // A band shape may change puff sizes, which set each source's detail.
      puffRadii.fill(0)
      uniforms.bandMix.value = next === 'visible' ? 0 : 1
      wavelengthBandColor(next, 0, uniforms.bandShort.value)
      wavelengthBandColor(next, 1, uniforms.bandLong.value)
      dirty = true
      repack()
    },
    renderOffscreen(renderer, camera) {
      if (!mesh.visible) keeper?.update(renderer, [], false, null)
      if (!target || !offscreen || !mesh.visible) return
      const previousTarget = renderer.getRenderTarget()
      if (previousTarget) drawingSize.set(previousTarget.width, previousTarget.height)
      else renderer.getDrawingBufferSize(drawingSize)
      // Larger displays magnify the soft light a little more instead of taking longer.
      drawingSize.multiplyScalar(Math.min(0.5, Math.sqrt(MOST_PIXELS / (drawingSize.x * drawingSize.y)))).ceil()
      target.setSize(Math.max(1, drawingSize.x), Math.max(1, drawingSize.y))
      // Puff sizes, screen caps and the minimum kernel follow the pixels actually drawn.
      uniforms.viewportHeight.value = target.height
      updateDetail(camera, target.height, renderer)
      renderer.getClearColor(clearColor)
      const clearAlpha = renderer.getClearAlpha()
      try {
        renderer.setRenderTarget(target)
        // Alpha 1 is the empty-sky depth sentinel.
        renderer.setClearColor(0x000000, 1)
        renderer.render(offscreen, camera)
      } finally {
        renderer.setClearColor(clearColor, clearAlpha)
        renderer.setRenderTarget(previousTarget)
      }
    },
    updateDetail(camera) {
      updateDetail(camera, uniforms.viewportHeight.value)
    },
    puffCount: () => sources.reduce((sum, source, index) => sum + (visibility[index] ? Math.max(1, Math.ceil(source.count * fraction)) : 0), 0),
    instanceCount: () => gas.geometry.instanceCount,
    loading: () => mesh.visible && !!keeper && !keeper.complete,
    dispose() {
      keeper?.dispose()
      frames?.dispose()
      volumes?.release()
      gas.geometry.dispose()
      for (const { volume } of resolved.values()) volume.dispose()
      material.dispose()
      target?.dispose()
      composite?.dispose()
    },
  }
}
