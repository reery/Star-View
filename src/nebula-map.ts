import { DataTexture, FloatType, Vector3 } from 'three'
import type { NebulaDetails, Star } from './catalog-model'
import { galacticToWorld, type StarColorMode } from './astronomy'
import { seededRandom } from './math'
import { createPuffLayer, GAS_DEPTH_SCALE, gaussian, nebulaBasis, OFFSCREEN_DEPTH_RANGE, type NebulaLayer, type PuffInstances, type PuffSource } from './nebula-layer'
import { decodeNebulaMask } from './nebula-overlay-model'
import { clusterOffset, createGasKeeper, createMapVolume, hasCluster, hasNebulaVolume, LOOP_ID, nebulaFrame, storedShine, VIEW_DISTANCE } from './nebula-volume'
import { ORION_ID, orionClusterSampler } from './orion-nebula'
import { nebulaBandSurfaceBrightness } from './wavelength-vision'

// The nebulae themselves: simulated gas and young stars. Loads only once nebulae are shown.
export { hasNebulaVolume, nebulaFrame }

// How far beyond a mask's lit pixels a click still counts, in mask pixels.
const MASK_HIT_PIXELS = 2
/** The mask value (of 255) from which a shell picks: its bright arcs, not the faint glow across its inside. */
const SHELL_HIT_VALUE = 64
/** The Gum Nebula glows brighter across its inside, so only its brightest patches pick. */
const GUM_HIT_VALUE = 128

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

/**
 * Whether a ray from the camera (unit direction) crosses the gas that a mask outlines: a bright pixel on the
 * surface of a shell or a lit one within the depth of a filled nebula. Its glow then picks a ring like Barnard's Loop, not only its center.
 */
export function nebulaMaskHitTest(star: Star, observer: Vector3): ((origin: Vector3, direction: Vector3) => boolean) | null {
  const { kind, mask, semi_axes_pc: axes, position_angle_deg } = star.nebula!.shape
  if (!mask || kind === 'filaments') return null
  const hitValue = kind !== 'shell' ? 1 : star.id === 'gum-nebula' ? GUM_HIT_VALUE : SHELL_HIT_VALUE
  const [columns, rows] = mask.size
  const center = galacticToWorld(star)
  const { lineOfSight, major, minor } = nebulaBasis(center, observer, position_angle_deg)
  const basis = [lineOfSight, major, minor]
  // Steps of this length (pc) find every lit pixel the ray passes through.
  const kernel = MASK_HIT_PIXELS * Math.max(2 * axes[1] / rows, 2 * axes[2] / columns)
  const depthTolerance = kernel / axes[0]
  // Simulated gas widens with depth around its frame's center, as drawn. In semi-axis units.
  const frame = hasNebulaVolume(star.id) ? nebulaFrame(star) : null
  const widening = frame ? axes[0] / (VIEW_DISTANCE * frame.radius) : 0
  const middleU = frame ? frame.center.y / axes[1] : 0
  const middleV = frame ? -frame.center.z / axes[2] : 0
  const limits = [1 + depthTolerance, 1 + widening * (1 + Math.abs(middleU)), 1 + widening * (1 + Math.abs(middleV))]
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
      const scale = 1 + d * widening
      const u = middleU + (start[1]! + t * slope[1]! - middleU) / scale
      const v = middleV + (start[2]! + t * slope[2]! - middleV) / scale
      if (Math.abs(u) > 1 || Math.abs(v) > 1) continue
      const row = Math.min(rows - 1, Math.max(0, Math.floor((u + 1) / 2 * rows)))
      const column = Math.min(columns - 1, Math.max(0, Math.floor((v + 1) / 2 * columns)))
      if (values[row * columns + column]! < hitValue) continue
      const cap = Math.sqrt(Math.max(0, 1 - u * u - v * v))
      if (kind === 'shell' ? Math.abs(Math.abs(d) - cap) <= depthTolerance : Math.abs(d) <= Math.max(0.2, cap) + depthTolerance) return true
    }
    return false
  }
}

const VOLUME_EXPOSURE = 0.25
// The map dims what is fainter in visible light than Barnard's Loop (R mag/arcsec²), or its gas would look as bright.
// Each magnitude costs less than the last, so even the faintest nebula stays visible. The card shows every nebula in full.
const LOOP_MAG = 23.27
const FAINT_FALLOFF = 0.6

/** How a nebula shows on the map: the share of its light it keeps, and how bright that is beside Barnard's Loop, at most 1. */
export function faintLight(star: Star): { share: number; level: number } {
  const fainter = star.nebula!.surface_brightness_mag_arcsec2 - LOOP_MAG
  if (fainter <= 0) return { share: 1, level: 1 }
  const wanted = 1 / (1 + FAINT_FALLOFF * fainter)
  // Every volume is stored with a brightness of its own. The fainter the nebula, the more of that is evened out, or the order would be lost.
  const own = storedShine(star.id) / storedShine(LOOP_ID)
  const share = Math.min(1, wanted * own ** (wanted * wanted - 1))
  return { share, level: Math.min(1, share * own) }
}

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

/** A nebula's simulated gas, and its young stars as puffs. */
export function nebulaPuffSource(star: Star, observer: Vector3): PuffSource {
  const { shape, puff_count: count } = star.nebula!
  const [first, second] = [...shape.semi_axes_pc].sort((a, b) => b - a)
  let cluster: PuffInstances | undefined
  return {
    count,
    extent: { center: galacticToWorld(star), semiAxes: [first!, second!] },
    ...(hasCluster(star) && { get cluster() { return cluster ??= clusterPuffs(star, observer) } }),
    volume: (shared) => createMapVolume(star, { center: galacticToWorld(star), ...nebulaBasis(galacticToWorld(star), observer, 0) }, shared, OFFSCREEN_DEPTH_RANGE, GAS_DEPTH_SCALE, faintLight(star).level),
    exposure: (lift, band) => {
      const surfaceBrightness = nebulaBandSurfaceBrightness(star, band)
      if (surfaceBrightness === null) return 0
      // Simulated gas is already exposed for its nebula. Keep only a hint of the differences between them.
      return nebulaExposure(surfaceBrightness, lift) ** VOLUME_EXPOSURE
    },
  }
}

export function createNebulaLayer(nebulae: readonly Star[], observer: Vector3, mode: StarColorMode, onRefined = () => {}): NebulaLayer {
  const sources = nebulae.map((nebula) => {
    const source = nebulaPuffSource(nebula, observer)
    const exposure = source.exposure!
    const { share } = faintLight(nebula)
    source.exposure = (lift, band) => exposure(lift, band) * (band === 'visible' ? share : 1)
    return source
  })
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
