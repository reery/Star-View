import {
  AddEquation, Color, CustomBlending, Data3DTexture, DataTexture, Float32BufferAttribute, FloatType, Frustum, HalfFloatType, InstancedBufferAttribute, InstancedBufferGeometry,
  LinearFilter, Matrix4, Mesh, MinEquation, OneFactor, OneMinusSrcAlphaFactor, OneMinusSrcColorFactor, PlaneGeometry, RedFormat, RepeatWrapping, Scene,
  ShaderMaterial, Sphere, UnsignedByteType, Vector2, Vector3, WebGLRenderTarget, ZeroFactor,
  type Camera, type Texture, type WebGLRenderer,
} from 'three'
import type { NebulaDetails, Star } from './catalog-model'
import { galacticToWorld, type StarColorMode } from './astronomy'
import { ORION_ID, orionClusterSampler } from './orion-nebula'
import { decodeNebulaMask } from './nebula-overlay-model'
import { clusterOffset, createGasKeeper, createMapVolume, hasCluster, hasNebulaVolume, nebulaFrame, type VolumeMesh } from './nebula-volume'
import {
  nebulaBandSurfaceBrightness, remnantBandShape, wavelengthBandColor, type RemnantBandShape, type WavelengthBandId,
} from './wavelength-vision'

// Each puff is one camera-facing quad: all nebulae share a single instanced draw call.
const NEBULA_MAX_SCREEN_FRACTION = 0.2
// Wider overlapping kernels join the emitting gas into a continuous veil.
// Compensate their larger area so smoothing alone does not add light.
const PUFF_OVERLAP = 36
const PUFF_ALPHA = 0.22 * 9 / PUFF_OVERLAP
const MIN_PUFF_PIXELS = 1.5
// How far beyond a mask's lit pixels a click still counts, in mask pixels.
const MASK_HIT_PIXELS = 2
// Every nebula shares one slightly long exposure: puff opacity follows surface brightness, the Orion
// Nebula's 6-arcmin peak (20.3 R mag/arcsec²) at full weight, with a gentle stretch like a processed
// photograph. A floor keeps the faintest nebulae just visible. Each lift step stretches harder and raises
// the floor, brightening fainter nebulae while the Orion Nebula stays at full weight.
const EXPOSURE_REFERENCE_MAG = 20.3
const EXPOSURE_STRETCH = 0.7
const EXPOSURE_FLOOR = 0.05

export function nebulaExposure(surfaceBrightnessMag: number, lift = 0): number {
  const stretch = EXPOSURE_STRETCH - 0.1 * lift
  const floor = EXPOSURE_FLOOR + 0.01 * lift
  return Math.max(floor, Math.min(1, 10 ** (-0.4 * stretch * (surfaceBrightnessMag - EXPOSURE_REFERENCE_MAG))))
}

export function seededRandom(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let value = state
    value = Math.imul(value ^ (value >>> 15), value | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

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

function nebulaNoiseOffset(details: NebulaDetails): number {
  return (details.seed % 997) / 997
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

/**
 * Empty puff buffers for a nebula, and a writer that places puff `index` at line-of-sight, major and minor offsets
 * (pc) from its center. Puffs of one color, such as dust, share their real and vivid colors.
 */
function nebulaPuffWriter(star: Star, observer: Vector3, count: number, oneColor = false, positionAngle = star.nebula!.shape.position_angle_deg) {
  const center = galacticToWorld(star)
  const { lineOfSight, major, minor } = nebulaBasis(center, observer, positionAngle)
  const noiseOffset = nebulaNoiseOffset(star.nebula!)
  const realColors = new Float32Array(count * 3)
  const puffs: PuffInstances = {
    count,
    centers: new Float32Array(count * 3),
    shapes: new Float32Array(count * 4),
    realColors,
    vividColors: oneColor ? realColors : new Float32Array(count * 3),
  }
  const position = new Vector3()
  return {
    puffs,
    place(index: number, d: number, u: number, v: number, radius: number, alpha: number, noiseScale: number): void {
      position.copy(center).addScaledVector(lineOfSight, d).addScaledVector(major, u).addScaledVector(minor, v).toArray(puffs.centers, index * 3)
      puffs.shapes[index * 4] = radius
      puffs.shapes[index * 4 + 1] = alpha
      puffs.shapes[index * 4 + 2] = noiseScale
      puffs.shapes[index * 4 + 3] = noiseOffset
    },
  }
}

function paletteColor(palette: readonly string[], t: number, target: Color, scratch: Color): Color {
  const scaled = Math.max(0, Math.min(1, t)) * (palette.length - 1)
  const index = Math.min(palette.length - 2, Math.floor(scaled))
  return target.set(palette[index]!).lerp(scratch.set(palette[index + 1]!), scaled - index)
}

type Sample = { d: number; u: number; v: number; t: number; size: number; alpha: number }

// Whether puff `index` falls in the interleaved share, spread evenly so every prefix keeps it.
const inShare = (index: number, share: number) => Math.floor((index + 1) * share) > Math.floor(index * share)

/**
 * Whether a ray from the camera (unit direction) crosses the gas that a mask outlines: a lit pixel on the surface
 * of a shell or within the depth of a filled nebula. Its glow then picks a ring like Barnard's Loop, not only its center.
 */
export function nebulaMaskHitTest(star: Star, observer: Vector3): ((origin: Vector3, direction: Vector3) => boolean) | null {
  const { kind, mask, semi_axes_pc: axes, position_angle_deg } = star.nebula!.shape
  if (!mask || kind === 'filaments') return null
  const [columns, rows] = mask.size
  const center = galacticToWorld(star)
  const { lineOfSight, major, minor } = nebulaBasis(center, observer, position_angle_deg)
  const basis = [lineOfSight, major, minor]
  // Steps of this length (pc) find every lit pixel the ray passes through.
  const kernel = MASK_HIT_PIXELS * Math.max(2 * axes[1] / rows, 2 * axes[2] / columns)
  const depthTolerance = kernel / axes[0]
  const limits = [1 + depthTolerance, 1, 1]
  const start = [0, 0, 0]
  const slope = [0, 0, 0]
  const offset = new Vector3()
  let values: Uint8Array | null = null
  return (origin, direction) => {
    values ??= decodeNebulaMask(mask)
    offset.subVectors(origin, center)
    // Clip the ray to the box around the mask, in semi-axis units: depth, major, minor.
    let near = 0
    let far = Infinity
    for (let axis = 0; axis < 3; axis++) {
      start[axis] = offset.dot(basis[axis]!) / axes[axis]!
      slope[axis] = direction.dot(basis[axis]!) / axes[axis]!
      const enter = (-limits[axis]! - start[axis]!) / slope[axis]!
      const exit = (limits[axis]! - start[axis]!) / slope[axis]!
      near = Math.max(near, Math.min(enter, exit))
      far = Math.min(far, Math.max(enter, exit))
    }
    for (let t = near; t <= far; t += kernel) {
      const d = start[0]! + t * slope[0]!
      const u = start[1]! + t * slope[1]!
      const v = start[2]! + t * slope[2]!
      const row = Math.min(rows - 1, Math.max(0, Math.floor((u + 1) / 2 * rows)))
      const column = Math.min(columns - 1, Math.max(0, Math.floor((v + 1) / 2 * columns)))
      if (values[row * columns + column] === 0) continue
      const cap = Math.sqrt(Math.max(0, 1 - u * u - v * v))
      if (kind === 'shell' ? Math.abs(Math.abs(d) - cap) <= depthTolerance : Math.abs(d) <= Math.max(0.2, cap) + depthTolerance) return true
    }
    return false
  }
}

/** Draws items by weight: the first whose running total reaches a uniform pick, found by bisection. */
function weightedPicker<T>(items: readonly T[], weight: (item: T) => number, random: () => number): () => T {
  const totals = new Float64Array(items.length)
  let total = 0
  items.forEach((item, index) => { totals[index] = total += weight(item) })
  return () => {
    const pick = random() * total
    let low = 0
    let high = items.length - 1
    while (low < high) {
      const middle = (low + high) >> 1
      if (totals[middle]! < pick) low = middle + 1
      else high = middle
    }
    return items[low]!
  }
}

// Supernova-remnant shocks: thin wavy arcs on the shell surface. Arcs seen edge-on crowd into
// the limb. Each hydrogen-alpha thread (red, t ≤ 0.5) carries an [O III] sheath
// (teal, t = 1) slightly outside it, where the faster, fresher shock lies.
const FILAMENT_ARCS = 110
const FILAMENT_WIDTH = 0.3
const OXYGEN_SHARE = 0.32
// Successive puffs of a thread step along it by the golden ratio, so every prefix
// (a level of detail) spreads evenly instead of beading into random clumps and gaps.
const GOLDEN = (Math.sqrt(5) - 1) / 2

function filamentSampler(details: NebulaDetails, random: () => number): () => Sample {
  const [depth, major, minor] = details.shape.semi_axes_pc
  const unit = () => {
    const z = random() * 2 - 1
    const phi = 2 * Math.PI * random()
    const s = Math.sqrt(1 - z * z)
    return new Vector3(s * Math.cos(phi), s * Math.sin(phi), z)
  }
  const arcs = Array.from({ length: FILAMENT_ARCS }, () => {
    const pole = unit()
    const e1 = new Vector3(1, 0, 0).cross(pole)
    if (e1.lengthSq() < 0.01) e1.set(0, 1, 0).cross(pole)
    e1.normalize()
    const angle = 0.3 + 0.9 * random()
    const length = 0.25 + 0.85 * random()
    return {
      pole, e1, e2: pole.clone().cross(e1), angle, length, start: 2 * Math.PI * random(),
      wiggle: 0.015 + 0.045 * random(), frequency: 3 + 5 * random(), phase: 2 * Math.PI * random(),
      radius: 0.94 + 0.06 * random(), weight: length * Math.sin(angle), brightness: 0.35 + 0.65 * random(),
      steps: [random(), random()],
    }
  })
  const nextArc = weightedPicker(arcs, (arc) => arc.weight, random)
  const point = new Vector3()
  return () => {
    for (;;) {
      const arc = nextArc()
      const oxygen = random() < OXYGEN_SHARE
      const step = oxygen ? 1 : 0
      const along = arc.steps[step] = (arc.steps[step]! + GOLDEN) % 1
      const theta = arc.start + along * arc.length
      const angle = arc.angle + arc.wiggle * Math.sin(arc.frequency * theta + arc.phase)
      point.copy(arc.pole).multiplyScalar(Math.cos(angle))
        .addScaledVector(arc.e1, Math.sin(angle) * Math.cos(theta)).addScaledVector(arc.e2, Math.sin(angle) * Math.sin(theta))
      // Threads fade out toward their ends instead of stopping abruptly.
      const taper = Math.sin(Math.PI * along)
      const radius = arc.radius + (oxygen ? 0.02 : 0) + gaussian(random) * 0.004
      return {
        d: point.x * radius * depth, u: point.y * radius * major, v: point.z * radius * minor,
        t: oxygen ? 1 : 0.5 * random(), size: FILAMENT_WIDTH,
        alpha: (oxygen ? 3 : 2.6) * arc.brightness * taper,
      }
    }
  }
}

// Measured 3D emission: thin puffs at reconstructed positions (palette t ≤ 1/3, brighter toward
// the first stop), interleaved with a smooth body of wide, faint puffs (t ≥ 2/3) so every prefix
// keeps both. Sizes are in pc.
const POINT_ALPHA = 6
const BODY_OVERLAP = 8
const BODY_ALPHA = 0.9
const BODY_EXTENT = 0.85

function pointSampler(details: NebulaDetails, random: () => number): () => Sample {
  const { semi_axes_pc: [depth, major, minor], points } = details.shape
  const values = decodeNebulaMask(points!)
  const measured = values.length / 4
  const bodyShare = (details.puff_count - measured) / details.puff_count
  const bodyRadius = Math.sqrt(BODY_OVERLAP * major * minor / Math.max(1, details.puff_count - measured))
  const offset = (byte: number) => byte / 127.5 - 1
  let index = 0
  let next = 0
  return () => {
    if (inShare(index++, bodyShare) || next >= measured) {
      for (;;) {
        const d = random() * 2 - 1
        const u = random() * 2 - 1
        const v = random() * 2 - 1
        const radius = Math.hypot(d, u, v)
        if (radius > 1) continue
        return {
          d: d * depth * BODY_EXTENT, u: u * major * BODY_EXTENT, v: v * minor * BODY_EXTENT,
          t: 2 / 3 + radius / 3, size: bodyRadius, alpha: BODY_ALPHA * (1 - radius * radius),
        }
      }
    }
    const at = 4 * next++
    const brightness = values[at + 3]! / 255
    return {
      d: offset(values[at]!) * depth, u: offset(values[at + 1]!) * major, v: offset(values[at + 2]!) * minor,
      t: (1 - brightness) / 3, size: points!.radius_pc, alpha: POINT_ALPHA * brightness,
    }
  }
}

function shapeSampler(details: NebulaDetails, random: () => number): () => Sample {
  const { kind, semi_axes_pc: [depth, major, minor] } = details.shape
  const clumps = Array.from({ length: 7 }, () => ({ u: (random() * 2 - 1) * 0.7, v: (random() * 2 - 1) * 0.7, d: (random() * 2 - 1) * 0.5, weight: 0.5 + random() }))
  const density = (d: number, u: number, v: number) => 0.3 + clumps.reduce((sum, clump) =>
    sum + clump.weight * Math.exp(-((u - clump.u) ** 2 + (v - clump.v) ** 2 + (d - clump.d) ** 2) / 0.08), 0)
  const maxDensity = 0.3 + clumps.reduce((sum, clump) => sum + clump.weight, 0)
  const accept = (d: number, u: number, v: number) => random() * maxDensity < density(d, u, v)

  if (kind === 'shell') {
    return () => {
      for (;;) {
        const cosTheta = random() * 2 - 1
        const sinTheta = Math.sqrt(1 - cosTheta * cosTheta)
        const phi = 2 * Math.PI * random()
        const radius = 0.8 + 0.2 * random()
        const d = radius * cosTheta
        const u = radius * sinTheta * Math.cos(phi)
        const v = radius * sinTheta * Math.sin(phi)
        if (!accept(d, u, v)) continue
        return { d: d * depth, u: u * major, v: v * minor, t: (radius - 0.8) / 0.2, size: 1, alpha: 0.5 + 2.5 * (radius - 0.8) }
      }
    }
  }
  if (kind === 'filaments') return filamentSampler(details, random)
  if (kind === 'points') return pointSampler(details, random)
  return () => {
    for (;;) {
      const d = random() * 2 - 1
      const u = random() * 2 - 1
      const v = random() * 2 - 1
      const radius = Math.hypot(d, u, v)
      if (radius > 1 || !accept(d, u, v)) continue
      return { d: d * depth, u: u * major, v: v * minor, t: radius, size: 1, alpha: 1 - 0.5 * radius * radius }
    }
  }
}

const VOLUME_EXPOSURE = 0.25

/** Orion's young stars, kept inside its ellipsoid. */
function orionPuffs(star: Star, observer: Vector3): PuffInstances {
  const details = star.nebula!
  const { puffs, place } = nebulaPuffWriter(star, observer, Math.min(details.puff_count, 2048))
  const random = seededRandom(details.seed)
  const [depth, major, minor] = details.shape.semi_axes_pc
  const sample = orionClusterSampler(random, () => gaussian(random))
  for (let i = 0; i < puffs.count; i++) {
    let point = sample()
    while (Math.abs(point.position.x) > depth || Math.abs(point.position.y) > major || Math.abs(point.position.z) > minor) point = sample()
    const { position, radius, alpha } = point
    place(i, position.x, position.y, -position.z, radius, alpha, 0.52)
  }
  puffs.realColors.fill(1)
  puffs.vividColors.fill(1)
  return puffs
}

/** Bands in which a nebula's young stars outshine its gas. */
export const CLUSTER_BANDS: readonly WavelengthBandId[] = ['x-ray', 'near-infrared']

/** The young cluster inside a nebula drawn as a volume. It is statistical; Orion keeps its own. */
function clusterPuffs(star: Star, observer: Vector3): PuffInstances {
  if (star.id === ORION_ID) return orionPuffs(star, observer)
  const { puffs, place } = nebulaPuffWriter(star, observer, 768, false, 0)
  const random = seededRandom(star.nebula!.seed + 2)
  const { radius } = nebulaFrame(star)
  const [north, east] = clusterOffset(star) ?? [0, 0]
  for (let i = 0; i < puffs.count; i++) {
    const spread = radius * (0.05 + 0.4 * random() ** 2)
    place(i, spread * gaussian(random), north + spread * gaussian(random), east + spread * gaussian(random),
      radius * (0.004 + 0.008 * random()), 0.045 + 0.98 * random() ** 8, 0.52)
  }
  puffs.realColors.fill(1)
  puffs.vividColors.fill(1)
  return puffs
}

// A band shape replaces the measured points, scaled about the same center.
function withBandShape(details: NebulaDetails, { kind, scale }: RemnantBandShape): NebulaDetails {
  const { position_angle_deg, layer_offsets_pc, semi_axes_pc } = details.shape
  return { ...details, shape: { kind, position_angle_deg, layer_offsets_pc, semi_axes_pc: semi_axes_pc.map((axis) => axis * scale) as [number, number, number] } }
}

/** Generates the first `limit` puffs in a band, the same prefix every larger limit yields. */
export function generateNebulaPuffs(star: Star, observer: Vector3, limit?: number, band: WavelengthBandId = 'visible'): PuffInstances {
  if (!star.nebula) throw new Error(`Not a nebula: ${star.id}`)
  const bandShape = remnantBandShape(star.id, band)
  const details = bandShape ? withBandShape(star.nebula, bandShape) : star.nebula
  const count = details.puff_count
  const generated = Math.min(count, limit ?? count)
  const random = seededRandom(details.seed)
  const sample = shapeSampler(details, random)
  const [, major, minor] = details.shape.semi_axes_pc
  // Point samples give their puff sizes in pc.
  const baseRadius = details.shape.points ? 1 : Math.sqrt(PUFF_OVERLAP * major * minor / count)
  const noiseScale = 0.35 / Math.sqrt(major * minor)
  const { puffs, place } = nebulaPuffWriter(star, observer, generated)
  const color = new Color()
  const scratch = new Color()
  // Puffs are independent draws, so any prefix is an unbiased level-of-detail subset.
  for (let index = 0; index < generated; index++) {
    const puff = sample()
    place(index, puff.d, puff.u, puff.v, baseRadius * puff.size * (0.9 + 0.2 * random()), puff.alpha * PUFF_ALPHA * (0.45 + 0.55 * random()), noiseScale)
    paletteColor(details.palette.real, puff.t, color, scratch).toArray(puffs.realColors, index * 3)
    paletteColor(details.palette.exaggerated, puff.t, color, scratch).toArray(puffs.vividColors, index * 3)
  }
  return puffs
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

/**
 * Puffs one source draws. `instances(limit)` returns at least its first `limit` puffs; any prefix is
 * an unbiased level-of-detail subset. With an `extent`, the puffs drawn follow the source's size on screen.
 */
export interface PuffSource {
  count: number
  /** In a band, a source may draw a different shape with the same number of puffs. */
  instances(limit: number, band?: WavelengthBandId): PuffInstances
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

/** Bands with the same variant draw the same puffs. */
export function nebulaPuffVariant(star: Star, band: WavelengthBandId): string {
  const bandShape = remnantBandShape(star.id, band)
  return `${bandShape?.kind}:${bandShape?.scale}`
}

// Generates a nebula's puffs only as far as the view has needed them.
export function nebulaPuffSource(star: Star, observer: Vector3): PuffSource {
  const { shape, puff_count: count } = star.nebula!
  const volume = hasNebulaVolume(star.id)
  const [first, second] = [...shape.semi_axes_pc].sort((a, b) => b - a)
  let puffs: PuffInstances | null = null
  let puffVariant = ''
  let cluster: PuffInstances | undefined
  return {
    count,
    extent: { center: galacticToWorld(star), semiAxes: [first!, second!] },
    ...(volume && hasCluster(star) && { get cluster() { return cluster ??= clusterPuffs(star, observer) } }),
    ...(volume && {
      volume: (shared) => createMapVolume(star, { center: galacticToWorld(star), ...nebulaBasis(galacticToWorld(star), observer, 0) }, shared, OFFSCREEN_DEPTH_RANGE, GAS_DEPTH_SCALE),
    }),
    exposure: (lift, band) => {
      const surfaceBrightness = nebulaBandSurfaceBrightness(star, band)
      if (surfaceBrightness === null) return 0
      const exposure = nebulaExposure(surfaceBrightness, lift)
      // Simulated gas is already exposed for its nebula. Keep only a hint of the differences between them.
      return volume ? exposure ** VOLUME_EXPOSURE : exposure
    },
    instances(limit, band = 'visible') {
      const variant = nebulaPuffVariant(star, band)
      if (!puffs || puffs.count < limit || variant !== puffVariant) puffs = generateNebulaPuffs(star, observer, limit, band)
      puffVariant = variant
      return puffs
    },
  }
}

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
export function nebulaVolumeTextures() {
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
  dispose(): void
}

export function createNebulaLayer(nebulae: readonly Star[], observer: Vector3, mode: StarColorMode, view: 'map' | 'portrait' = 'map', onRefined?: () => void): NebulaLayer {
  const sources = nebulae.map((nebula) => nebulaPuffSource(nebula, observer))
  if (view === 'portrait') return createPuffLayer(sources, mode, { halfResolution: true })
  // Three texels per nebula, shared by every gas and dust instance. Use the same
  // local frame as the extent card, independent of the camera's orbit.
  const data = new Float32Array(12 * Math.max(1, sources.length))
  sources.forEach(({ extent }, i) => {
    const { center, semiAxes } = extent!
    const { lineOfSight, major } = nebulaBasis(center, observer, 0)
    const details = nebulae[i]!.nebula!
    center.toArray(data, i * 12)
    data[i * 12 + 3] = semiAxes[0]
    lineOfSight.toArray(data, i * 12 + 4)
    data[i * 12 + 7] = nebulaNoiseOffset(details)
    major.toArray(data, i * 12 + 8)
    // Analytic profiles are 0, traced masks 1, and Orion's thin young stars -1.
    const id = nebulae[i]!.id
    data[i * 12 + 11] = id === ORION_ID ? -1 : details.shape.mask ? 1 : 0
  })
  const frames = new DataTexture(data, 3, data.length / 12, undefined, FloatType)
  frames.needsUpdate = true
  return createPuffLayer(sources, mode, { halfResolution: true, frames, refined: () => onRefined?.() })
}

interface PuffLayerOptions {
  /** Dim what lies behind instead of emitting light; the puff color is the absorbed fraction. */
  absorb?: boolean
  maxScreenFraction?: number
  /**
   * Render emitting puffs at half resolution, a quarter of the fill cost, and composite them
   * in the scene with the nearest puff depth so opaque objects and cloud absorption still sort.
   */
  halfResolution?: boolean
  /** Per-source frames for the interactive nebula map. */
  frames?: DataTexture
  /** Asks for a frame when simulated gas has loaded. */
  refined?(): void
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
      vec3 smoothed(sampler2D map) {
        vec2 aside = .5 / vec2(textureSize(map, 0));
        return .25 * (texture2D(map, vUv + aside).rgb + texture2D(map, vUv - aside).rgb
          + texture2D(map, vUv + vec2(aside.x, -aside.y)).rgb + texture2D(map, vUv + vec2(-aside.x, aside.y)).rgb);
      }
      void main() {
        #ifdef DETAIL
          vec3 encoded = smoothed(nebulaMap);
          vec4 highlights = texture2D(orionMap, vUv);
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
          // Simulated gas and the Loop keep their full contrast, as with realistic colors.
          float highlight = mix(1., highlights.r, min(1., max(dense.r, max(dense.g, dense.b)) / peak));
          color = mix(color, 1. - exp(-.54 * optical), highlight);
          // A dark lane hides the sky behind it as well as the gas.
          coverage = 1. - (1. - coverage) * highlights.a;
        #else
          vec3 color = smoothed(lightMap);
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
  const mesh = new Mesh(new PlaneGeometry(2, 2), material)
  mesh.frustumCulled = false
  // Screen blending ties transmission to RGB. Composite resolved gas separately
  // with premultiplied alpha so dimming it cannot reveal more of the sky.
  const detail = target.textures[1] && new Mesh(mesh.geometry, new ShaderMaterial({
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
    dispose() {
      mesh.geometry.dispose()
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
  { absorb = false, maxScreenFraction = NEBULA_MAX_SCREEN_FRACTION, halfResolution = false, frames, refined }: PuffLayerOptions = {},
): NebulaLayer {
  const simulated = (source: PuffSource) => !!frames && !!source.volume
  const gas = puffInstances(sources.reduce((sum, source) => sum + (simulated(source) ? source.cluster?.count ?? 0 : source.count), 0), true)
  const volumes = frames && nebulaVolumeTextures()
  const uniforms = {
    volumeMap: { value: volumes?.volumeMap },
    packedMap: { value: volumes?.packedMap },
    frames: { value: frames },
    fullDetail: { value: true },
    resolveGas: { value: false },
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
  const setColorMode = (next: StarColorMode) => {
    uniforms.colorMix.value = next === 'exaggerated' ? 1 : 0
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
          float spread = mix(1., (north.w != 0. ? .94 : .80) + .38 * fine, detail);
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
            // Peak-normalized sky masks have fainter outskirts than analytic shapes.
            float volumeGain = vProfile == 0. ? 1. : 3.2;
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
        float falloff = (0.82 * exp(-4.0 * r2) + 0.18 * exp(-1.4 * r2)) * (1.0 - smoothstep(0.55, 1.0, r2));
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
    // Absorbing puffs instead multiply what lies behind by one minus their color.
    // Half-resolution targets keep the nearest puff depth in alpha instead of coverage.
    blending: CustomBlending,
    blendSrc: absorb ? ZeroFactor : OneFactor,
    blendDst: OneMinusSrcColorFactor,
    blendSrcAlpha: absorb ? ZeroFactor : OneFactor,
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
  const resolved = new Map<number, { volume: ReturnType<typeof createMapVolume>; lit: boolean; near: boolean }>()
  if (offscreen && frames) sources.forEach((source, index) => {
    const volume = source.volume?.(uniforms)
    if (!volume) return
    volume.setBand('visible')
    volume.mesh.visible = false
    resolved.set(index, { volume, lit: false, near: false })
    offscreen.add(volume.mesh)
    if (volume.dust) offscreen.add(volume.dust)
    layers.push({ emitter: volume.mesh, veil: volume.dust, center: source.extent!.center, radius: source.extent!.semiAxes[0], depth: 0 })
  })
  const keeper = resolved.size ? createGasKeeper([...resolved.values()].map(({ volume }) => volume), () => refined?.()) : null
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
  let band: WavelengthBandId = 'visible'
  let bandWeight = 1
  let selected: string | null = null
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
        return cluster ? [{ puffs: cluster, count: Math.ceil(cluster.count * fraction), radiusScale: 1, volumeIndex: index, alphaScale: Math.max(exposure, minimumExposure) }] : []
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
      return [{ puffs: source.instances(count, band), count, radiusScale, volumeIndex, alphaScale }]
    })
    gas.reserve(drawn.reduce((sum, { count }) => sum + count, 0))
    const count = gas.update(packNebulaInstances(drawn, gas.buffers))
    if (offscreen) puffs.visible = count > 0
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
    if (resolved.size) frustum.setFromProjectionMatrix(viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse))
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
      const shown = pixels > 2 && frustum.intersectsSphere(bounds.set(center, 1.8 * volume.half))
      if (shown || volume.id === selected) seen.push({ volume, pixels })
      if (!shown) continue
      volume.setPixels(pixels, fraction < 1 ? 0.4 : MAP_STEPS)
      if (volume.ready()) hasDetail = volume.mesh.visible = true
    }
    if (renderer) keeper?.update(renderer, seen, fraction < 1, selected)
    sources.forEach((source, index) => {
      if (!source.extent || !visibility[index] || resolved.has(index)) return
      if (!source.budget && puffRadii[index] === 0) {
        const floor = Math.min(source.count, MIN_DETAIL_PUFFS)
        const { shapes } = source.instances(floor, band)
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
      for (const { volume } of resolved.values()) volume.setBand(next)
      // A band shape may change puff sizes, which set each source's detail.
      puffRadii.fill(0)
      uniforms.bandMix.value = next === 'visible' || absorb ? 0 : 1
      wavelengthBandColor(next, 0, uniforms.bandShort.value)
      wavelengthBandColor(next, 1, uniforms.bandLong.value)
      dirty = true
      repack()
    },
    renderOffscreen(renderer, camera) {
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
    dispose() {
      keeper?.dispose()
      frames?.dispose()
      volumes?.volumeMap.dispose()
      volumes?.packedMap.dispose()
      gas.geometry.dispose()
      for (const { volume } of resolved.values()) volume.dispose()
      material.dispose()
      target?.dispose()
      composite?.dispose()
    },
  }
}
