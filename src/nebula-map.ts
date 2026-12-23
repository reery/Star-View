import { Color, DataTexture, FloatType, Vector3 } from 'three'
import type { NebulaDetails, Star } from './catalog-model'
import { galacticToWorld, type StarColorMode } from './astronomy'
import {
  createPuffLayer, GAS_DEPTH_SCALE, gaussian, nebulaBasis, OFFSCREEN_DEPTH_RANGE, PUFF_OVERLAP, seededRandom,
  type NebulaLayer, type PuffInstances, type PuffSource,
} from './nebula-layer'
import { decodeNebulaMask } from './nebula-overlay-model'
import { clusterOffset, createGasKeeper, createMapVolume, hasCluster, hasNebulaVolume, nebulaFrame } from './nebula-volume'
import { ORION_ID, orionClusterSampler } from './orion-nebula'
import { nebulaBandSurfaceBrightness, remnantBandShape, type RemnantBandShape, type WavelengthBandId } from './wavelength-vision'

// The nebulae themselves: their puffs, young stars and simulated gas. Loads only once nebulae are shown.
export { hasNebulaVolume, nebulaFrame }

const PUFF_ALPHA = 0.22 * 9 / PUFF_OVERLAP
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

function nebulaNoiseOffset(details: NebulaDetails): number {
  return (details.seed % 997) / 997
}

/** Empty puff buffers for a nebula, and a writer that places puff `index` at line-of-sight, major and minor offsets (pc) from its center. */
function nebulaPuffWriter(star: Star, observer: Vector3, count: number, positionAngle = star.nebula!.shape.position_angle_deg) {
  const center = galacticToWorld(star)
  const { lineOfSight, major, minor } = nebulaBasis(center, observer, positionAngle)
  const noiseOffset = nebulaNoiseOffset(star.nebula!)
  const puffs: PuffInstances = {
    count,
    centers: new Float32Array(count * 3),
    shapes: new Float32Array(count * 4),
    realColors: new Float32Array(count * 3),
    vividColors: new Float32Array(count * 3),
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

/** The young cluster inside a nebula drawn as a volume. It is statistical; Orion keeps its own. */
function clusterPuffs(star: Star, observer: Vector3): PuffInstances {
  if (star.id === ORION_ID) return orionPuffs(star, observer)
  const { puffs, place } = nebulaPuffWriter(star, observer, 768, 0)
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

export function createNebulaLayer(nebulae: readonly Star[], observer: Vector3, mode: StarColorMode, view: 'map' | 'portrait' = 'map', onRefined = () => {}): NebulaLayer {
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
    // Orion's thin young stars are marked -1.
    data[i * 12 + 11] = nebulae[i]!.id === ORION_ID ? -1 : 0
  })
  const frames = new DataTexture(data, 3, data.length / 12, undefined, FloatType)
  frames.needsUpdate = true
  return createPuffLayer(sources, mode, { halfResolution: true, frames, keeper: (volumes) => createGasKeeper(volumes, onRefined) })
}
