import {
  AddEquation, Color, CustomBlending, Data3DTexture, DataTexture, Float32BufferAttribute, FloatType, Frustum, HalfFloatType, InstancedBufferAttribute, InstancedBufferGeometry,
  LinearFilter, Matrix4, Mesh, MinEquation, OneFactor, OneMinusSrcAlphaFactor, OneMinusSrcColorFactor, PlaneGeometry, RedFormat, RepeatWrapping, Scene,
  ShaderMaterial, Sphere, UnsignedByteType, Vector2, Vector3, WebGLRenderTarget, ZeroFactor,
  type Camera, type Texture, type WebGLRenderer,
} from 'three'
import type { NebulaDetails, Star } from './catalog-model'
import { galacticToWorld, type StarColorMode } from './astronomy'
import { ORION_DUST_COUNT, ORION_ID, orionSampler } from './orion-nebula'
import { FLAME_DUST_COUNT, FLAME_ID, flameSampler } from './flame-nebula'
import { HOMUNCULUS_DUST_COUNT, HOMUNCULUS_ID, homunculusSampler } from './homunculus-nebula'
import { decodeNebulaMask } from './nebula-overlay-model'
import { clusterOffset, createMapVolume, hasCluster, hasNebulaVolume, loadNebulaVolume, MOST_VOLUMES, nebulaFrame, nebulaVolume } from './nebula-volume'
import {
  isCircumstellarNebula, MOLECULAR_CLOUD_BANDS, nebulaBandSurfaceBrightness, remnantBandShape, wavelengthBandColor, type RemnantBandShape, type WavelengthBandId,
} from './wavelength-vision'

// Each puff is one camera-facing quad: all nebulae share a single instanced draw call.
const NEBULA_MAX_SCREEN_FRACTION = 0.2
// Wider overlapping kernels join the emitting gas into a continuous veil.
// Compensate their larger area so smoothing alone does not add light.
const PUFF_OVERLAP = 36
const PUFF_ALPHA = 0.22 * 9 / PUFF_OVERLAP
const MIN_PUFF_PIXELS = 1.5
// Kernel radius of mask-shaped nebulae in mask pixels.
const MASK_PUFF_PIXELS = 2
// A very diffuse H-alpha layer with its own kernel, card preview and exposure.
export const SPICA_ID = 'spica-nebula'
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

interface MaskPixels { values: Uint8Array; lit: number[]; peak: number }

// Every lit pixel gets puffs in turn; a seeded shuffle keeps any prefix an unbiased level-of-detail subset.
function maskPixels(mask: { values: string }, random: () => number): MaskPixels {
  const values = decodeNebulaMask(mask)
  const lit: number[] = []
  let peak = 0
  values.forEach((value, index) => {
    if (value === 0) return
    lit.push(index)
    peak = Math.max(peak, value)
  })
  for (let index = lit.length - 1; index > 0; index--) {
    const swap = Math.floor(random() * (index + 1))
    ;[lit[index], lit[swap]] = [lit[swap]!, lit[index]!]
  }
  return { values, lit, peak }
}

// Whether puff `index` falls in the interleaved share, spread evenly so every prefix keeps it.
const inShare = (index: number, share: number) => Math.floor((index + 1) * share) > Math.floor(index * share)

// Opacity follows the observed brightness pixel by pixel, which avoids the speckle of random placement.
function maskSampler(details: NebulaDetails, { values, lit, peak }: MaskPixels, random: () => number): () => Sample {
  const { kind, semi_axes_pc: [depth, major, minor], mask } = details.shape
  const [columns, rows] = mask!.size
  let next = 0
  return () => {
    const pixel = lit[next++ % lit.length]!
    const v = ((pixel % columns) + random()) / columns * 2 - 1
    const u = (Math.floor(pixel / columns) + random()) / rows * 2 - 1
    // Sky offsets set the depth range of a sphere (filled) or its surface (shell).
    const cap = Math.sqrt(Math.max(0, 1 - u * u - v * v))
    const d = kind === 'shell' ? (random() < 0.5 ? -cap : cap) : (random() * 2 - 1) * Math.max(0.2, cap)
    const brightness = values[pixel]! / peak
    return { d: d * depth, u: u * major, v: v * minor, t: 1 - brightness, size: 1, alpha: brightness }
  }
}

/**
 * Whether a ray from the camera (unit direction) crosses the puffs that a mask draws: a lit pixel on the surface
 * of a shell or within the depth of a filled nebula. Its glow then picks a ring like Barnard's Loop, not only its center.
 */
export function nebulaMaskHitTest(star: Star, observer: Vector3): ((origin: Vector3, direction: Vector3) => boolean) | null {
  const { kind, mask, semi_axes_pc: axes, position_angle_deg } = star.nebula!.shape
  if (!mask || kind === 'filaments') return null
  const [columns, rows] = mask.size
  const center = galacticToWorld(star)
  const { lineOfSight, major, minor } = nebulaBasis(center, observer, position_angle_deg)
  const basis = [lineOfSight, major, minor]
  // Steps of one puff kernel radius (pc) find every puff the ray passes through.
  const kernel = MASK_PUFF_PIXELS * Math.max(2 * axes[1] / rows, 2 * axes[2] / columns)
  const depthTolerance = kernel / axes[0]
  const limits = [1 + depthTolerance, 1, 1]
  const start = [0, 0, 0]
  const slope = [0, 0, 0]
  const offset = new Vector3()
  let values: Uint8Array | null = null
  return (origin, direction) => {
    values ??= decodeNebulaMask(mask)
    offset.subVectors(origin, center)
    // Clip the ray to the box of every puff, in semi-axis units: depth, major, minor.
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
function weightedPicker<T>(items: readonly T[], weight: (item: T) => number, random: () => number): { total: number; next: () => T } {
  const totals = new Float64Array(items.length)
  let total = 0
  items.forEach((item, index) => { totals[index] = total += weight(item) })
  return {
    total,
    next() {
      const pick = random() * total
      let low = 0
      let high = items.length - 1
      while (low < high) {
        const middle = (low + high) >> 1
        if (totals[middle]! < pick) low = middle + 1
        else high = middle
      }
      return items[low]!
    },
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

// With a mask, threads are kept where the observed shell is bright: the outline is measured, the threads illustrative.
// The mask spans more than the shell, so the threads lie on a sphere of the catalogued size inside it.
function filamentSampler(details: NebulaDetails, random: () => number, pixels: MaskPixels | null): () => Sample {
  const [axisMajor, axisMinor] = details.angular_size_arcmin
  const sphere = pixels
    ? details.distance_pc * Math.tan(Math.sqrt(axisMajor * axisMinor) / 120 * Math.PI / 180) / details.shape.semi_axes_pc[1]
    : 1
  const [depth, major, minor] = details.shape.semi_axes_pc.map((axis) => axis * sphere) as [number, number, number]
  const [columns, rows] = details.shape.mask?.size ?? [1, 1]
  const observed = (u: number, v: number) => pixels!.values[
    Math.min(rows - 1, Math.floor((u + 1) / 2 * rows)) * columns + Math.min(columns - 1, Math.floor((v + 1) / 2 * columns))
  ]! / pixels!.peak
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
  const arcPicker = weightedPicker(arcs, (arc) => arc.weight, random)
  const point = new Vector3()
  return () => {
    for (;;) {
      const arc = arcPicker.next()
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
      if (pixels && random() > observed(point.y * radius * sphere, point.z * radius * sphere)) continue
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

// Sample the surfaces directly. Axes come from the overlay, the small-scale structure is
// illustrative. The same seed keeps each knot in place when the band changes its brightness.
function circumstellarSampler(star: Star, random: () => number, infrared: boolean): () => Sample {
  const { kind, semi_axes_pc: [depth, major, minor] } = star.nebula!.shape
  return () => {
    const phi = 2 * Math.PI * random()
    const x = Math.cos(phi), y = Math.sin(phi)
    const jitter = 0.94 + 0.06 * random()
    if (kind === 'spiral') {
      // WR 104, five turns resolved in K. Nearly pole-on, with a flaring dust sheet.
      const r = Math.sqrt(random())
      const angle = 10 * Math.PI * r
      return { u: major * r * Math.cos(angle), v: minor * r * Math.sin(angle), d: depth * r * x,
        t: r, size: 0.47, alpha: (infrared ? 4 : 2) * (1.2 - r) }
    }
    if (kind === 'echo') {
      // V838 Mon, early 2004. Equal delay ct = distance from the star + depth toward the far side.
      const delay = 0.613 // two light-years in pc
      // Uneven arcs of dust, with gaps where the outburst lit little material.
      const arc = Math.floor(random() * 5)
      const r = (arc + 0.55 + 0.22 * Math.sin(3 * phi + arc) + 0.22 * random()) / 5
      const u = major * r * x, v = minor * r * y
      return { u, v, d: (delay ** 2 - u ** 2 - v ** 2) / (2 * delay), t: 1 - r, size: 0.92, alpha: jitter * (1.3 + Math.sin(2 * phi + arc)) }
    }
    if (kind === 'ring') {
      const theta = 2 * Math.PI * random()
      const r = (0.77 + 0.21 * Math.cos(theta)) * jitter
      const halo = star.id === 'helix-nebula' && random() < 0.28
      const radius = halo ? jitter : r
      return { u: major * radius * x, v: minor * radius * y, d: depth * (halo ? x : Math.sin(theta) * 0.75),
        t: (radius - 0.56) / 0.42, size: 0.76, alpha: (halo ? 0.5 : 1.4) * (infrared ? r : 1.3 - r * 0.6) }
    }
    if (kind === 'double-shell' || kind === 'wind-shell') {
      const inner = kind === 'double-shell' && random() < 0.37
      const z = 2 * random() - 1
      const r = jitter * (inner ? 0.51 : 1)
      const plane = r * Math.sqrt(1 - z * z)
      // The inner shell of the Cat’s Eye is distinctly elongated.
      const elongate = inner && star.id === 'cats-eye-nebula'
      const rim = star.id === 'crescent-nebula' ? 0.65 + 0.55 * y : 1
      return { u: major * plane * x * (elongate ? 1.48 : 1), v: minor * plane * y * (elongate ? 0.74 : 1), d: depth * r * z, t: inner ? 0.12 : jitter - 0.4 * Math.abs(z),
        size: inner ? 0.58 : 0.8, alpha: rim * (infrared && inner ? 0.6 : 1.6) }
    }
    // A cross-section perpendicular to the outflow. Opposite signs of u select opposite lobes.
    const sign = random() < 0.5 ? -1 : 1
    let h = random()
    const inner = kind === 'nested-hourglass' && random() < 0.32
    const scale = inner ? 0.38 : 1
    let width: number
    if (kind === 'cones') {
      // Dust ridges on the walls of the Red Rectangle and the Egg.
      if (random() < 0.55) h = Math.ceil(h * 8) / 8
      width = h
      if (star.id === 'egg-nebula') {
        // Two pairs of narrow beams pierce the arcs of dust.
        if (random() < 0.56) width *= 0.32
        else h *= 1 - 0.34 * y * y
      }
    } else if (kind === 'hourglass' || kind === 'nested-hourglass') {
      width = star.id === 'butterfly-nebula' ? 0.06 + 0.94 * h : 0.12 + 0.87 * Math.sqrt(h)
    } else {
      width = 2 * Math.sqrt(h * (1 - h))
      if (star.id === 'ant-nebula' && random() < 0.6) h *= 0.47
      if (star.id === 'calabash-nebula' && sign > 0) h *= 0.65
    }
    if (kind === 'belt') {
      const skirt = random() < 0.6
      const tilt = 0.44
      if (skirt) return { u: minor * tilt * x, v: minor * y, d: minor * Math.sqrt(1 - tilt ** 2) * x,
        t: 0.62, size: 0.52, alpha: 1.8 }
      return { u: sign * major * h, v: minor * width * y, d: depth * (0.34 * width * x - sign * 0.78 * h),
        t: h, size: 0.73, alpha: 1.5 }
    }
    const r = width * scale * jitter
    return { u: sign * major * h * scale, v: minor * r * y, d: depth * r * x,
      t: h * scale, size: inner ? 0.45 : 0.68, alpha: (infrared ? 0.7 + h : 1.6 - h * 0.6) * jitter }
  }
}

function shapeSampler(details: NebulaDetails, random: () => number, pixels: MaskPixels | null = null): () => Sample {
  const { kind, semi_axes_pc: [depth, major, minor], layer_offsets_pc: offsets } = details.shape
  const clumps = Array.from({ length: 7 }, () => ({ u: (random() * 2 - 1) * 0.7, v: (random() * 2 - 1) * 0.7, d: (random() * 2 - 1) * 0.5, weight: 0.5 + random() }))
  const density = (d: number, u: number, v: number) => 0.3 + clumps.reduce((sum, clump) =>
    sum + clump.weight * Math.exp(-((u - clump.u) ** 2 + (v - clump.v) ** 2 + (d - clump.d) ** 2) / 0.08), 0)
  const maxDensity = 0.3 + clumps.reduce((sum, clump) => sum + clump.weight, 0)
  const accept = (d: number, u: number, v: number) => random() * maxDensity < density(d, u, v)

  if (kind === 'blister') {
    // Bowl open toward the observer: the bright back wall lies behind the ionizing star.
    const rimCos = Math.cos(100 * Math.PI / 180)
    const rimAngle = Math.acos(rimCos)
    return () => {
      if (random() < 0.24) {
        const d = 0.2 + gaussian(random) * 0.08
        const u = gaussian(random) * 0.14
        const v = gaussian(random) * 0.14
        return { d: d * depth, u: u * major, v: v * minor, t: Math.min(0.3, Math.hypot(u, v)), size: 1, alpha: 0.85 }
      }
      for (;;) {
        const cosTheta = rimCos + (1 - rimCos) * random()
        const sinTheta = Math.sqrt(1 - cosTheta * cosTheta)
        const phi = 2 * Math.PI * random()
        const radius = 0.72 + 0.28 * random()
        const d = radius * cosTheta
        const u = radius * sinTheta * Math.cos(phi)
        const v = radius * sinTheta * Math.sin(phi)
        const t = 0.15 + 0.85 * Math.acos(cosTheta) / rimAngle
        // Thin the wall toward the rim so the bowl does not read as a limb-brightened ring.
        if (random() > 1.1 - t || !accept(d, u, v)) continue
        return { d: d * depth, u: u * major, v: v * minor, t, size: 1, alpha: 1.5 * (1 - 0.55 * t) }
      }
    }
  }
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
  if (kind === 'filaments') return filamentSampler(details, random, pixels)
  if (kind === 'points') return pointSampler(details, random)
  if (kind === 'layers') {
    const frontOffset = Math.min(...offsets)
    return () => {
      for (;;) {
        const layer = Math.floor(random() * offsets.length)
        const radius = Math.sqrt(random())
        const phi = 2 * Math.PI * random()
        const u = radius * Math.cos(phi)
        const v = radius * Math.sin(phi)
        if (!accept(0, u, v)) continue
        // The front sheet forward-scatters more starlight toward the observer.
        const front = offsets[layer] === frontOffset
        return { d: offsets[layer]! + gaussian(random) * depth, u: u * major, v: v * minor, t: radius, size: 1, alpha: (front ? 1 : 0.6) * (1 - 0.45 * radius * radius) }
      }
    }
  }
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

// Measured pillars (NebulaShape.pillars): columns along their axis points, lit by the stars at `light_pc`. Their light
// comes from the skin that faces the stars, brighter toward the tips, with a faint photo-evaporating haze lifted off
// it; dust fills them. Where dust glows (far infrared, radio), the columns themselves shine instead.
const PILLAR_SKIN = 0.45
const PILLAR_HAZE = 0.25
const PILLAR_GAIN = 8
// Optical depth across a pillar's dust, and across the darkest lane of a traced dust grid.
const PILLAR_DUST_DEPTH = 2.5
const GRID_DUST_DEPTH = 2.5
// Coherent noise about a third of a parsec across textures the pillars.
const PILLAR_NOISE = 3
// Smallest skin and dust puffs (pc), so thin columns are still covered by overlapping puffs rather than beads.
const PILLAR_MIN_SKIN = 0.03
const PILLAR_MIN_DUST = 0.045
// Columns that end narrower than this (pc) end in a rounded, lit head; the broad base they rise from does not.
const PILLAR_HEAD = 0.2
// A tinted column absorbs each channel in proportion to one minus half its tint, the colour its dust lets through.
const PILLAR_TINT = 0.5
// Untinted dust absorbs every channel alike. Read only.
const NEUTRAL = new Color(1, 1, 1)
type Pillars = NonNullable<NebulaDetails['shape']['pillars']>

interface PillarSample { d: number; u: number; v: number; brightness: number; radius: number; absorption: Color }

/** Puffs on a pillar's lit skin, or inside its volume, in local (line of sight, north, east) coordinates. */
function pillarSampler(pillars: Pillars, volume: boolean, random: () => number): { area: number; next: () => PillarSample } {
  const local = ([north, east, depth]: readonly number[]) => new Vector3(depth, north, east)
  const light = local(pillars.light_pc)
  const segments = pillars.columns.flatMap(({ points, opacity = 1, lit = true, tint, fade = false }) => {
    const absorption = tint ? new Color(1, 1, 1).sub(new Color(tint).multiplyScalar(PILLAR_TINT)) : NEUTRAL
    const positions = points.map(local)
    const lengths = positions.slice(1).map((position, index) => position.distanceTo(positions[index]!))
    const total = lengths.reduce((sum, length) => sum + length, 0)
    let along = 0
    return lengths.map((length, index) => {
      const a = positions[index]!
      const dir = positions[index + 1]!.clone().sub(a).normalize()
      const n1 = new Vector3(1, 0, 0).cross(dir)
      if (n1.lengthSq() < 0.01) n1.set(0, 1, 0).cross(dir)
      n1.normalize()
      const r0 = points[index]![3]!
      const r1 = points[index + 1]![3]!
      const segment = { a, dir, n1, n2: dir.clone().cross(n1), length, r0, r1, opacity, lit, absorption, fade, t0: along / total, t1: (along + length) / total, last: index === lengths.length - 1 }
      along += length
      return segment
    })
  })
  // Puffs are spread evenly over each column's projected area, scaled by its opacity: thin, fainter base clouds get
  // proportionally fewer. Unlit columns, such as the base the pillars rise from, have no glowing skin.
  const segmentPicker = weightedPicker(segments, (segment) => segment.length * (segment.r0 + segment.r1) * segment.opacity * (volume || segment.lit ? 1 : 0), random)
  const axis = new Vector3()
  const normal = new Vector3()
  const point = new Vector3()
  return {
    area: segmentPicker.total,
    next() {
      for (;;) {
        const segment = segmentPicker.next()
        const s = random()
        const radius = segment.r0 + (segment.r1 - segment.r0) * s
        const tip = segment.t0 + (segment.t1 - segment.t0) * s
        // A fading column rises out of the glow: its dust and skin grow from nothing at its first point.
        const emerge = segment.fade ? Math.min(1, tip / 0.6) ** 2 : 1
        axis.copy(segment.a).addScaledVector(segment.dir, segment.length * s)
        const angle = 2 * Math.PI * random()
        normal.copy(segment.n1).multiplyScalar(Math.cos(angle)).addScaledVector(segment.n2, Math.sin(angle))
        if (volume) {
          const rho = Math.sqrt(random())
          point.copy(axis).addScaledVector(normal, 0.85 * radius * rho)
          return {
            d: point.x, u: point.y, v: point.z, brightness: (1 - 0.5 * rho * rho) * emerge,
            radius: Math.max(PILLAR_MIN_DUST, 0.6 * radius), absorption: segment.absorption,
          }
        }
        // The rounded head of each pillar.
        if (segment.last && segment.r1 < PILLAR_HEAD && s > 0.8 && random() < 0.5) {
          const z = random()
          normal.multiplyScalar(Math.sqrt(1 - z * z)).addScaledVector(segment.dir, z)
        }
        const haze = random() < PILLAR_HAZE
        point.copy(axis).addScaledVector(normal, radius * (1 + (haze ? 0.3 + 0.8 * random() : 0)))
        const lit = Math.max(0, normal.dot(axis.copy(light).sub(point).normalize()))
        const brightness = lit ** 1.5 * (0.3 + 0.7 * tip * tip) * (haze ? 0.4 : 1) * segment.opacity * emerge
        // Most puffs go where the skin is lit.
        if (brightness < 0.02 && random() > 0.15) continue
        return { d: point.x, u: point.y, v: point.z, brightness, radius: Math.max(PILLAR_MIN_SKIN, radius * (haze ? 0.8 : PILLAR_SKIN)), absorption: segment.absorption }
      }
    },
  }
}

const VOLUME_EXPOSURE = 0.25

export const FILAMENT_PREVIEW_COUNT = 1024
export const filamentSpread = (thinning: number) => thinning ** 0.32

// Full detail down to this projected extent, relative to the viewport height.
const FULL_DETAIL_START = 0.18

// Below it the puffs thin a little faster than the projected area. Steps of a fifth are too small to notice, unlike a few large
// ones, and still spare repacking the instances on every frame of a zoom.
function filamentBudget(diameter: number, saving: boolean) {
  if (saving) return diameter < 0.08 ? 128 : diameter < 0.22 ? 384 : FILAMENT_PREVIEW_COUNT
  if (diameter >= FULL_DETAIL_START) return 8192
  const steps = Math.floor(Math.log(FULL_DETAIL_START / diameter) * 2.8 / Math.log(1.2))
  return Math.max(128, Math.ceil(8192 / 1.2 ** steps))
}

// Negative shader profiles select the resolved filament models on both the map and card.
export function filamentProfile(star: Star) {
  return star.id === ORION_ID ? -1 : star.id === FLAME_ID ? -2 : star.id === HOMUNCULUS_ID ? -3 : 0
}

function filamentDustCount(star: Star) {
  if (star.id === HOMUNCULUS_ID) return HOMUNCULUS_DUST_COUNT
  return star.id === ORION_ID ? ORION_DUST_COUNT : FLAME_DUST_COUNT
}

function filamentPuffs(star: Star, observer: Vector3, limit: number | undefined, band: WavelengthBandId | 'dust') {
  const details = star.nebula!
  const dust = band === 'dust'
  const count = dust ? filamentDustCount(star) : details.puff_count
  const { puffs, place } = nebulaPuffWriter(star, observer, Math.min(count, limit ?? count), dust)
  const random = seededRandom(details.seed + Number(dust))
  const [depth, major, minor] = details.shape.semi_axes_pc
  const sampler = star.id === ORION_ID ? orionSampler : star.id === HOMUNCULUS_ID ? homunculusSampler : flameSampler
  const sample = sampler(random, () => gaussian(random), band, details.shape.semi_axes_pc)
  const pale = band !== 'visible' ? null : star.id === ORION_ID ? new Color(0xffe6de)
    : star.id === HOMUNCULUS_ID ? new Color(0xdbc2a6) : null
  const haze = band === 'visible' && details.shape.mask && maskSampler(details, maskPixels(details.shape.mask, random), random)
  const color = new Color()
  for (let i = 0; i < puffs.count; i++) {
    if (haze && i % 16 === 15) {
      const { d, u, v, alpha } = haze()
      place(i, d, u, v, 1.24, alpha * 0.008, 0.06)
      color.setHex(0xdc485b)
    } else {
      let point = sample()
      while (Math.abs(point.position.x) > depth || Math.abs(point.position.y) > major || Math.abs(point.position.z) > minor) {
        point = sample()
      }
      const { position, radius, alpha } = point
      place(i, position.x, position.y, -position.z, radius, alpha, 0.52)
      color.setHex(point.color)
    }
    if (!dust) color.toArray(puffs.vividColors, 3 * i)
    if (pale) color.lerp(pale, 0.32)
    color.toArray(puffs.realColors, 3 * i)
  }
  return puffs
}

/** Bands in which a nebula's young stars outshine its gas. */
export const CLUSTER_BANDS: readonly WavelengthBandId[] = ['x-ray', 'near-infrared']

/** The young cluster inside a nebula drawn as a volume. It is statistical; Orion keeps its own. */
function clusterPuffs(star: Star, observer: Vector3): PuffInstances {
  if (star.id === ORION_ID) return filamentPuffs(star, observer, 2048, 'x-ray')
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

/** Absorbing puffs of a nebula's traced dust lanes and pillars; their alpha is optical depth. */
export function generateNebulaDust(star: Star, observer: Vector3, limit?: number): PuffInstances {
  const details = star.nebula!
  if (filamentProfile(star)) return filamentPuffs(star, observer, limit, 'dust')
  const { dust, pillars, semi_axes_pc: [depth, major, minor] } = details.shape
  const count = (dust?.puffs ?? 0) + (pillars?.dust_puffs ?? 0)
  const generated = Math.min(count, limit ?? count)
  const random = seededRandom(details.seed + 1)
  const pillarShare = (pillars?.dust_puffs ?? 0) / count
  const columns = pillars ? pillarSampler(pillars, true, random) : null
  // Lanes lie at the front of the nebula, where they are seen against its glow.
  const lanes = dust ? maskPixels(dust, random) : null
  const [columnCells, rowCells] = dust?.size ?? [1, 1]
  const laneRadius = MASK_PUFF_PIXELS * Math.max(2 * major / rowCells, 2 * minor / columnCells)
  const laneOverlap = lanes ? dust!.puffs * Math.PI * MASK_PUFF_PIXELS ** 2 / lanes.lit.length : 1
  const { puffs, place } = nebulaPuffWriter(star, observer, generated, true)
  let lane = 0
  for (let index = 0; index < generated; index++) {
    let d: number, u: number, v: number, radius: number, alpha: number
    let absorption = NEUTRAL
    if (columns && inShare(index, pillarShare)) {
      const sample = columns.next()
      ;({ d, u, v, absorption } = sample)
      radius = sample.radius
      // Puffs this size overlapping at a point, for the same optical depth through every column.
      alpha = PILLAR_DUST_DEPTH * sample.brightness * columns.area / (pillars!.dust_puffs * Math.PI * sample.radius ** 2)
    } else {
      const pixel = lanes!.lit[lane++ % lanes!.lit.length]!
      u = (Math.floor(pixel / columnCells) + random()) / rowCells * 2 - 1
      v = (pixel % columnCells + random()) / columnCells * 2 - 1
      d = -(0.6 + 0.4 * random()) * Math.sqrt(Math.max(0, 1 - u * u - v * v)) * depth
      u *= major
      v *= minor
      radius = laneRadius
      alpha = GRID_DUST_DEPTH * lanes!.values[pixel]! / lanes!.peak / laneOverlap
    }
    place(index, d, u, v, radius * (0.9 + 0.2 * random()), alpha * (0.7 + 0.6 * random()), PILLAR_NOISE)
    absorption.toArray(puffs.realColors, index * 3)
  }
  return puffs
}

// A band shape replaces the observed mask or measured points, scaled about the same center.
function withBandShape(details: NebulaDetails, { kind, scale }: RemnantBandShape): NebulaDetails {
  const { position_angle_deg, layer_offsets_pc, semi_axes_pc } = details.shape
  return { ...details, shape: { kind, position_angle_deg, layer_offsets_pc, semi_axes_pc: semi_axes_pc.map((axis) => axis * scale) as [number, number, number] } }
}

/** Generates the first `limit` puffs in a band, the same prefix every larger limit yields. */
export function generateNebulaPuffs(star: Star, observer: Vector3, limit?: number, band: WavelengthBandId = 'visible'): PuffInstances {
  if (!star.nebula) throw new Error(`Not a nebula: ${star.id}`)
  if (filamentProfile(star)) return filamentPuffs(star, observer, limit, band)
  const bandShape = remnantBandShape(star.id, band)
  const details = bandShape ? withBandShape(star.nebula, bandShape) : star.nebula
  const count = details.puff_count
  const generated = Math.min(count, limit ?? count)
  const random = seededRandom(details.seed)
  const mask = details.shape.mask
  const pixels = mask ? maskPixels(mask, random) : null
  // A filament shell keeps its threads; its mask only says where they are.
  const maskShaped = pixels !== null && details.shape.kind !== 'filaments'
  const sample = maskShaped ? maskSampler(details, pixels, random)
    : !bandShape && isCircumstellarNebula(star) ? circumstellarSampler(star, random, dustEmissionBand(band))
      : shapeSampler(details, random, pixels)
  // Pillar puffs are interleaved with the nebula's, so every prefix keeps both.
  const pillars = details.shape.pillars
  const pillarShare = pillars ? pillars.rim_puffs / count : 0
  const bodyCount = count - (pillars?.rim_puffs ?? 0)
  const columns = pillars ? pillarSampler(pillars, MOLECULAR_CLOUD_BANDS[band].glow > 0, random) : null
  const [, major, minor] = details.shape.semi_axes_pc
  // Point samples give their puff sizes in pc.
  let baseRadius = details.shape.points ? 1 : Math.sqrt(PUFF_OVERLAP * major * minor / bodyCount)
  let alphaScale = 1
  if (mask && maskShaped) {
    // Kernels of a few map pixels blend neighbours smoothly; the brightest pixel
    // then reaches the same optical depth as the core of a uniform nebula.
    const [columns, rows] = mask.size
    // A mask with more lit pixels than puffs widens its kernels to keep the same overlap.
    // Spica lights a very diffuse layer. Blend over a degree of sky
    // while conserving integrated brightness through alphaScale.
    const kernel = (star.id === SPICA_ID ? 3.8 : MASK_PUFF_PIXELS) * Math.sqrt(Math.max(1, pixels.lit.length / bodyCount))
    baseRadius = kernel * Math.max(2 * major / rows, 2 * minor / columns)
    alphaScale = PUFF_OVERLAP * pixels.lit.length / (bodyCount * Math.PI * kernel ** 2)
  }
  const noiseScale = 0.35 / Math.sqrt(major * minor)
  const { puffs, place } = nebulaPuffWriter(star, observer, generated)
  const color = new Color()
  const scratch = new Color()
  // Puffs are independent draws, so any prefix is an unbiased level-of-detail subset.
  for (let index = 0; index < generated; index++) {
    let t: number
    if (columns && inShare(index, pillarShare)) {
      const { d, u, v, brightness, radius } = columns.next()
      place(index, d, u, v, radius * (0.9 + 0.2 * random()), brightness * PILLAR_GAIN * PUFF_ALPHA * (0.8 + 0.2 * random()), PILLAR_NOISE)
      t = 1 - brightness
    } else {
      const puff = sample()
      place(index, puff.d, puff.u, puff.v, baseRadius * puff.size * (0.9 + 0.2 * random()), puff.alpha * alphaScale * PUFF_ALPHA * (0.45 + 0.55 * random()), noiseScale)
      t = puff.t
    }
    paletteColor(details.palette.real, t, color, scratch).toArray(puffs.realColors, index * 3)
    paletteColor(details.palette.exaggerated, t, color, scratch).toArray(puffs.vividColors, index * 3)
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
  /** Loads the volume that replaces the source's distant model, or null once it has. */
  refine?(): Promise<void> | null
  /** The volume that replaces the source's puffs once it has loaded. */
  volume?(shared: Parameters<typeof createMapVolume>[2]): ReturnType<typeof createMapVolume> | undefined
  /** Young stars drawn inside the volume in the bands of CLUSTER_BANDS. */
  cluster?: PuffInstances
  /** Projected extent, relative to the viewport height, at which the volume starts to resolve. */
  volumeStart?: number
  /** Limit dense filament models independently of the broadest diffuse puff. */
  budget?(diameter: number, saving: boolean): number
  /** Reflection nebula projected against a dust screen in this layer. */
  screenIndex?: number
  /** World center and the two largest semi-axes in pc. */
  extent?: { center: Vector3; semiAxes: readonly [number, number] }
  /** Opacity scale at an exposure lift in a wavelength band; 1 without one, 0 where the source is dark. */
  exposure?(lift: number, band: WavelengthBandId): number
  /**
   * Dust that absorbs the light of a half-resolution layer drawn before it, thinned with the source; its exposure is
   * the band's absorption.
   */
  dust?: PuffSource
}

export function puffSource(instances: PuffInstances): PuffSource {
  return { count: instances.count, instances: () => instances }
}

// The coarsest level of detail: a nebula only a few pixels across draws just this prefix.
const MIN_DETAIL_PUFFS = 16

const dustEmissionBand = (band: WavelengthBandId) => band === 'near-infrared' || band === 'far-infrared'

/** Bands with the same variant draw the same puffs. */
export function nebulaPuffVariant(star: Star, band: WavelengthBandId): string {
  if (filamentProfile(star)) return band
  const bandShape = remnantBandShape(star.id, band)
  // Pillars draw their dust as light where dust glows.
  const glow = isCircumstellarNebula(star) ? dustEmissionBand(band) : !!star.nebula!.shape.pillars && MOLECULAR_CLOUD_BANDS[band].glow > 0
  return `${bandShape?.kind}:${bandShape?.scale}:${glow}`
}

// Generates a nebula's puffs only as far as the view has needed them.
export function nebulaPuffSource(star: Star, observer: Vector3): PuffSource {
  const { shape, puff_count: count } = star.nebula!
  const detailed = filamentProfile(star) !== 0
  const volume = hasNebulaVolume(star.id)
  const [first, second] = [...shape.semi_axes_pc].sort((a, b) => b - a)
  let puffs: PuffInstances | null = null
  let puffVariant = ''
  let dustPuffs: PuffInstances | null = null
  let cluster: PuffInstances | undefined
  return {
    count,
    extent: { center: galacticToWorld(star), semiAxes: [first!, second!] },
    ...(detailed && { budget: filamentBudget }),
    volumeStart: volume ? CONTINUOUS_START : VOLUME_START,
    ...(volume && hasCluster(star) && { get cluster() { return cluster ??= clusterPuffs(star, observer) } }),
    ...(volume && {
      refine: () => nebulaVolume(star.id) ? null : loadNebulaVolume(star.id),
      volume: (shared) => nebulaVolume(star.id) && createMapVolume(star, { center: galacticToWorld(star), ...nebulaBasis(galacticToWorld(star), observer, 0) }, shared, OFFSCREEN_DEPTH_RANGE, GAS_DEPTH_SCALE),
    }),
    dust: (detailed || shape.dust || shape.pillars) && {
      count: detailed ? filamentDustCount(star) : (shape.dust?.puffs ?? 0) + (shape.pillars?.dust_puffs ?? 0),
      exposure: (_lift, band) => MOLECULAR_CLOUD_BANDS[band].absorption,
      instances(limit) {
        if (!dustPuffs || dustPuffs.count < limit) dustPuffs = generateNebulaDust(star, observer, limit)
        return dustPuffs
      },
    },
    exposure: (lift, band) => {
      const surfaceBrightness = nebulaBandSurfaceBrightness(star, band)
      if (surfaceBrightness === null) return 0
      const exposure = nebulaExposure(surfaceBrightness, lift)
      // Simulated gas is already exposed for its nebula. Keep only a hint of the differences between them.
      return nebulaVolume(star.id) ? exposure ** VOLUME_EXPOSURE : exposure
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
        if (profile == -1. || profile == -3.) {
          // Moderate folds on the Orion fronts and the Homunculus shells.
          p = local * .59 + seed;
          drift = field(p * .61).rgb;
          p += .046 * drift;
        } else {
          if (profile == -2.) {
            // A finer, warped density field for the sub-parsec filaments in Orion B.
            // Stretch the wisps away from the bar, leaving the Flame turbulent.
            vec3 up = vec3(0., -.787, .617);
            float bar = smoothstep(.08, .42, dot(local, vec3(0., -.617, -.787)));
            p = (local - up * (.54 * bar * dot(local, up))) * 1.07 + seed;
            p += .038 * field(p * .45).rgb;
          }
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
        if (profile == -1.) cloud *= .84;
        if (profile == -3.) cloud *= .62;
        float nearSide = smoothstep(-.85, .85, depth);
        // A soft key light picks out the sides of knots facing the light.
        float relief = broad - center.a;
        float knots = exp(13. * cloud - .39 + .85 * relief);
        knots = mix(knots, 1., .35 * fringe);
        edge = smoothstep(.34, .86, distanceFromCenter - 1.65 * cloud);
        // Distant layers recede into a softer glow. Dust absorbs most strongly on the near side.
        float transmission = profile == -3. ? mix(.62, 1.3, nearSide) : mix(.24, 1.58, nearSide);
        float falloff = exp(-4. * r2) * (1. - (profile < 0. ? smoothstep(.5, ${FILAMENT_EXTENT}, r2) : smoothstep(.6, 1., r2)));
        float light = mix(.62, knots, .55 + .42 * nearSide);
        #ifdef DUST
          if (profile < 0.) light = mix(light, 1., .45);
        #endif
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
  setLevelOfDetail(fraction: number): void
  setColorMode(mode: StarColorMode): void
  /** Lifts fainter puffs, in steps of a longer exposure. */
  setExposureLift(lift: number): void
  /** The lowest exposure of any source shown, e.g. to make faint sources visible in a wavelength band; 0 by default. */
  setMinimumExposure(minimum: number): void
  setViewportHeight(pixels: number): void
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
  const flameIndex = nebulae.findIndex((star) => star.id === FLAME_ID)
  const reflection = sources[nebulae.findIndex((star) => star.id === 'ngc-2023')]
  if (reflection && flameIndex >= 0) reflection.screenIndex = flameIndex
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
    // Analytic profiles are 0, traced masks 1. Negative profiles select
    // the Orion Nebula, the Flame and the Homunculus respectively.
    const id = nebulae[i]!.id
    let profile: number = filamentProfile(nebulae[i]!) || (details.shape.mask ? 1 : 0)
    if (id === 'barnards-loop') profile = 2
    // Resolve the compact reflection against the overlapping Orion B glow.
    if (id === 'ngc-2023') profile = 0.5
    data[i * 12 + 11] = profile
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
  /** Called when a volume has replaced its source's distant model. Without it, volumes never load. */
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
// Simulated gas loads while its nebula is too small to show the difference, and takes over from the puffs down to a few pixels.
const CONTINUOUS_START = 0.01
const REFINE_START = 0.05
// A nebula that is already this large when its gas starts loading stays empty until then, instead of flashing its distant model.
const WAIT_START = 0.15
const FLAME_VOLUME_START = 0.3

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
      void main() {
        #ifdef DETAIL
          vec3 encoded = texture2D(nebulaMap, vUv).rgb;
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
          vec3 color = texture2D(lightMap, vUv).rgb;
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
  // Only nebulae with absorbing dust and their reflections need independent draw order.
  const sortable = (source: PuffSource) => halfResolution && (!!source.dust || source.screenIndex !== undefined)
  const gas = puffInstances(sources.reduce((sum, source) => sum + (sortable(source) ? 0 : source.count), 0), true)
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
        #ifndef DUST
        vColor = mix(vColor, mix(bandLong, bandShort, brightness), bandMix);
        #endif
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
          if (north.w == -2.) detail = showVolume ? smoothstep(${FLAME_VOLUME_START}, .7, diameter) : 0.;
          // Tighter footprints bound overdraw. Keep extra spread on fine filaments.
          float fine = 1. - smoothstep(.02, .07, radius / origin.w);
          #ifndef DUST
            // Match the distant, cheaper shader to the detailed H-alpha exposure.
            if (north.w == -2. && bandMix == 0.) vAlpha *= mix(2.2, 1., detail);
          #endif
          float spread = mix(1., (north.w != 0. ? .94 : .80) + .38 * fine, detail);
          #ifdef DUST
            // The reflection nebula’s own scattering dust dims emission behind it.
            if (north.w == .5) { vColor = vec3(1.); vAlpha *= 2.; }
            // The dust screen is foreground only from the Sun-facing side.
            if (north.w < 0.) vAlpha *= smoothstep(-.35, .35, -dot(axis.xyz, toEye) / eyeDistance);
          #endif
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
        #ifdef DUST
          // Lanes also hide what lies behind the nebula. NGC 2023's scattering dust dims only the Flame, and
          // the Flame's broad dust bank would show as a hard black patch.
          float laneOpacity(vec3 absorbed) {
            return vProfile == .5 || vProfile == -2. ? 0. : absorbed.g;
          }
        #endif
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
          #ifdef DUST
            orionLight = vec4(0.);
          #else
            orionLight = vec4(0., 0., 0., 1.); // MIN blending keeps the transmission.
          #endif
          if (vLocal.w > 0.) {
            float edge;
            float light = nebulaLight(vLocal.xyz, vLight.x, vLight.y, r2, vLight.z, vProfile, edge);
            #ifdef DUST
              volumeColor = 1. - exp(-vColor * vAlpha * 3. * light);
            #else
              // Peak-normalized sky masks have fainter outskirts than analytic shapes.
              float volumeGain = vProfile > 0. ? 3.2 : 1.;
              bool highlighted = vProfile == -1. || vProfile == -3.;
              if (highlighted) volumeGain = resolveGas ? 5. : 3.2;
              if (vProfile == -2.) volumeGain = resolveGas ? 12. : 5.;
              vec3 optical = vColor * vAlpha * gain * volumeGain * light;
              volumeColor = 1. - exp(-optical * (resolveGas ? vLocal.w / ${GAS_DEPTH_SCALE}.0 : 1.));
              // The composite takes the Loop's share back out where denser gas outshines it. The Orion
              // core and both Homunculus lobes share a separate highlight weight.
              if (vProfile > 1.5 && resolveGas) orionLight.gb = volumeColor.rb;
              if (highlighted && resolveGas) {
                float lit = min(1., optical.r) * vLocal.w;
                if (vProfile == -1.) lit *= smoothstep(-.04, .1, -vLight.y);
                orionLight.r = smoothstep(0., vProfile == -3. ? .28 : .36, lit);
              }
            #endif
            // At full detail skip the distant shader, retaining the depth sentinel.
            if (vLocal.w >= .999) {
              float coverage = max(volumeColor.r, max(volumeColor.g, volumeColor.b));
              float cutoff = resolveGas ? .002 / ${GAS_DEPTH_SCALE}.0 : .002;
              gl_FragColor = vec4(volumeColor, coverage > cutoff ? vViewDepth / ${OFFSCREEN_DEPTH_RANGE}.0 : 1.);
              #ifdef DUST
                gl_FragColor.a = 0.;
                distantLight = gl_FragColor;
                orionLight.a = laneOpacity(volumeColor);
              #else
                distantLight = vec4(0., 0., 0., 1.);
              #endif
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
        #ifdef DUST
          // The puff color is the fraction of each channel the dust absorbs.
          gl_FragColor = vec4(vColor * alpha, 0.);
        #elif defined(HALF_RESOLUTION_TARGET)
          // Render targets stay linear, so encode for display as the canvas would.
          gl_FragColor = vec4(sRGBTransferOETF(vec4(vColor, 1.0)).rgb * alpha,
            alpha > 0.002 ? vViewDepth / ${OFFSCREEN_DEPTH_RANGE}.0 : 1.0);
        #else
          gl_FragColor = vec4(vColor, alpha);
          #include <colorspace_fragment>
          gl_FragColor.rgb *= gl_FragColor.a;
        #endif
        #ifdef NEBULA_VOLUME
          #ifdef DUST
            // Dust absorbs both contributions equally.
            gl_FragColor = vec4(mix(gl_FragColor.rgb, volumeColor, vLocal.w), 0.);
            distantLight = gl_FragColor;
            orionLight.a = laneOpacity(gl_FragColor.rgb);
          #else
            // Keep the distant light out of the optical depth decoded for stars.
            distantLight = vec4(gl_FragColor.rgb * (1. - vLocal.w), 1.);
            gl_FragColor.rgb = resolveGas ? volumeColor : mix(gl_FragColor.rgb, volumeColor, vLocal.w);
          #endif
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
  // Dust drawn after the light multiplies each channel by its transmission and leaves the depth in alpha untouched.
  const dustMaterial = sources.some(sortable) ? new ShaderMaterial({
    uniforms,
    ...shaders,
    defines: { ...defines, DUST: '' },
    transparent: true,
    blending: CustomBlending,
    blendSrc: ZeroFactor,
    blendDst: OneMinusSrcColorFactor,
    blendSrcAlpha: ZeroFactor,
    // Zero alpha keeps the depth. Only the lanes' transmission, in the third texture, is multiplied.
    blendDstAlpha: OneMinusSrcAlphaFactor,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  }) : null
  const puffs = new Mesh(gas.geometry, material)
  puffs.frustumCulled = false
  const target = halfResolution ? new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false, count: frames ? 3 : 1 }) : null
  const offscreen = target ? new Scene().add(puffs) : null
  const ordered = sources.map((source) => {
    if (!sortable(source)) return
    const instances = puffInstances(source.count, !!source.refine)
    const emitter = new Mesh(instances.geometry, material)
    emitter.frustumCulled = false
    // NGC 2023 scatters with the same puffs it emits from. Other sources have their own dust lanes.
    const dust = source.dust && puffInstances(source.dust.count)
    const absorber = new Mesh(dust?.geometry ?? instances.geometry, dustMaterial!)
    absorber.frustumCulled = false
    offscreen!.add(emitter, absorber)
    return { emitter, instances, dust, absorber, center: source.extent!.center, radius: source.extent!.semiAxes[0], screenIndex: source.screenIndex, depth: 0 }
  })
  // Drawn back to front. Volumes join as their pictures arrive.
  const layers: { emitter: Mesh; absorber?: Mesh; /** Dust of a volume that dims the nebulae behind it. */ veil?: Mesh | undefined; radius: number; center: Vector3; screenIndex?: number | undefined; depth: number }[] = ordered.filter((entry) => entry !== undefined)
  const resolved = new Map<number, { volume: ReturnType<typeof createMapVolume>; wide: boolean }>()
  function addVolume(index: number): void {
    const source = sources[index]!
    const volume = offscreen && frames && !resolved.has(index) && source.volume?.(uniforms)
    if (!volume) return
    volume.setBand(band)
    resolved.set(index, { volume, wide: false })
    offscreen.add(volume.mesh)
    if (volume.dust) offscreen.add(volume.dust)
    layers.push({ emitter: volume.mesh, veil: volume.dust, center: source.extent!.center, radius: source.extent!.semiAxes[0], depth: 0 })
  }
  /** Frees a volume. The puffs stand in until it loads again. */
  function removeVolume(index: number): void {
    const { volume } = resolved.get(index)!
    offscreen!.remove(volume.mesh)
    if (volume.dust) offscreen!.remove(volume.dust)
    layers.splice(layers.findIndex(({ emitter }) => emitter === volume.mesh), 1)
    volume.dispose()
    resolved.delete(index)
    refining.delete(index)
    dirty = true
  }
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
  const refining = new Set<number>()
  /** Sources whose puffs have been on screen, and those that show nothing until their gas has loaded. */
  const seen = new Set<number>()
  const waiting = new Set<number>()
  let disposed = false
  let orderedCount = 0
  let fraction = 1
  let opacity = 1
  let exposureLift = 0
  let minimumExposure = 0
  let band: WavelengthBandId = 'visible'
  let bandWeight = 1
  // Whether anything the packed instances depend on changed since they were packed.
  let dirty = true
  sources.forEach((_, index) => addVolume(index))

  function updateAlphaScale(): void {
    uniforms.alphaScale.value = opacity * bandWeight / fraction
  }

  function repack(): void {
    if (!dirty) return
    dirty = false
    uniforms.fullDetail.value = fraction === 1
    orderedCount = 0
    let volumesShown = false
    for (const { volume } of resolved.values()) volume.mesh.visible = false
    const drawn = sources.flatMap((source, index) => {
      const separate = ordered[index]
      if (separate) separate.emitter.visible = separate.absorber.visible = false
      if (!visibility[index]) return []
      const exposure = source.exposure?.(exposureLift, band) ?? 1
      // Sources dark in the band cost nothing.
      if (exposure === 0) return []
      const continuous = resolved.get(index)
      if (continuous?.wide) {
        // The shared opacity makes up for thinned puffs, which a volume does not have.
        continuous.volume.setExposure(Math.max(exposure, minimumExposure) * fraction)
        volumesShown = continuous.volume.mesh.visible = true
        const cluster = CLUSTER_BANDS.includes(band) ? source.cluster : undefined
        if (!cluster) return []
        const count = Math.ceil(cluster.count * fraction)
        const batch = [{ puffs: cluster, count, radiusScale: 1, ...(frames && { volumeIndex: index }), alphaScale: Math.max(exposure, minimumExposure) }]
        if (!separate) return batch
        separate.instances.reserve(count)
        separate.emitter.visible = true
        orderedCount += separate.instances.update(packNebulaInstances(batch, separate.instances.buffers))
        return []
      }
      if (waiting.has(index)) return []
      const screenCount = screenCounts[index]!
      const count = Math.max(1, Math.ceil(screenCount * fraction))
      // Large haze kernels make full area compensation expensive and blur the
      // silhouette. Put part of the missing light into opacity instead.
      const thinning = source.count / screenCount
      const radiusScale = source.budget ? filamentSpread(thinning) : Math.sqrt(thinning)
      const compensation = source.budget ? thinning / (radiusScale * radiusScale) : 1
      const alphaScale = Math.max(exposure, minimumExposure) * compensation
      const volumeIndex = frames ? index : undefined
      if (separate?.dust && source.dust) {
        const absorption = source.dust.exposure?.(exposureLift, band) ?? 1
        if (absorption > 0) {
          // Dust thins with its source, so it stays matched to the light it absorbs.
          const dustCount = Math.max(1, Math.ceil(source.dust.count * count / source.count))
          const puffs = source.dust.instances(dustCount, band)
          const batch = [{ puffs, count: dustCount, radiusScale, volumeIndex, alphaScale: absorption * compensation }]
          separate.dust.update(packNebulaInstances(batch, separate.dust.buffers))
          separate.absorber.visible = true
        }
      }
      const batch = [{ puffs: source.instances(count, band), count, radiusScale, volumeIndex, alphaScale }]
      if (!separate) return batch
      separate.instances.reserve(count)
      separate.emitter.visible = true
      orderedCount += separate.instances.update(packNebulaInstances(batch, separate.instances.buffers))
      return []
    })
    gas.reserve(drawn.reduce((sum, { count }) => sum + count, 0))
    const count = gas.update(packNebulaInstances(drawn, gas.buffers))
    if (offscreen) puffs.visible = count > 0
    mesh.visible = (volumesShown || waiting.size > 0 || count + orderedCount > 0) && bandWeight > 0
    updateAlphaScale()
  }

  /** Loads a source's volume, or adds it at once if the card has loaded it already. */
  function refineSource(index: number, size: number): void {
    refining.add(index)
    const request = sources[index]!.refine!()
    if (!request) {
      addVolume(index)
      resolved.get(index)!.wide = true
      dirty = true
      return
    }
    if (size > WAIT_START && !seen.has(index)) {
      waiting.add(index)
      dirty = true
    }
    request.then(() => {
      if (disposed) return
      waiting.delete(index)
      addVolume(index)
      dirty = true
      refined!()
    }).catch(() => {
      // The distant model stands in, and a later frame tries again.
      refining.delete(index)
      seen.add(index)
      if (disposed || !waiting.delete(index)) return
      dirty = true
      refined!()
    })
  }

  /** Whether two nebulae cover each other on screen, taken as spheres. */
  function overlap(a: { center: Vector3; radius: number }, b: { center: Vector3; radius: number }): boolean {
    const [toA, toB] = [a.center.clone().sub(cameraPosition), b.center.clone().sub(cameraPosition)]
    const reach = (to: Vector3, radius: number) => Math.asin(Math.min(1, radius / to.length()))
    return toA.angleTo(toB) < reach(toA, a.radius) + reach(toB, b.radius)
  }

  function updateDetail(camera: Camera, height: number): void {
    cameraPosition.setFromMatrixPosition(camera.matrixWorld)
    let hasDetail = false
    const toRefine: { index: number; size: number }[] = []
    const limited = MOST_VOLUMES < Infinity
    if (limited) frustum.setFromProjectionMatrix(viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse))
    const projection = camera.projectionMatrix.elements[5]!
    const pixelsPerPcAtUnitDistance = projection * 0.5 * height
    sources.forEach((source, index) => {
      if (!source.extent || !visibility[index]) return
      if (!source.budget && puffRadii[index] === 0) {
        const floor = Math.min(source.count, MIN_DETAIL_PUFFS)
        const { shapes } = source.instances(floor, band)
        for (let puff = 0; puff < floor; puff++) puffRadii[index] = Math.max(puffRadii[index]!, shapes[puff * 4]!)
      }
      // The nearest point of the nebula sets its detail; from inside it, everything is drawn.
      const centerDistance = cameraPosition.distanceTo(source.extent.center)
      const radius = source.extent.semiAxes[0]
      if (radius * projection > (source.volumeStart ?? VOLUME_START) * centerDistance) hasDetail = true
      const continuous = resolved.get(index)
      // A few pixels across, the puffs are steadier.
      const wide = radius * projection > CONTINUOUS_START * centerDistance
      if (continuous && continuous.wide !== wide) {
        continuous.wide = wide
        dirty = true
      }
      const distance = centerDistance - radius
      const size = radius * projection / centerDistance
      if (source.refine && refined && fraction === 1 && size > REFINE_START
        && (limited ? frustum.intersectsSphere(bounds.set(source.extent.center, radius)) : !refining.has(index))) toRefine.push({ index, size })
      const screenCount = source.budget
        ? Math.min(source.count, Math.ceil(source.budget(radius * projection / centerDistance, fraction < 1) / fraction))
        : distance > 0 ? detailPuffCount(source, puffRadii[index]!, pixelsPerPcAtUnitDistance / distance) : source.count
      if (screenCount === screenCounts[index]) return
      screenCounts[index] = screenCount
      dirty = true
    })
    // The largest nebula first, as it matters most.
    toRefine.sort((a, b) => b.size - a.size)
    if (limited) toRefine.length = Math.min(toRefine.length, MOST_VOLUMES)
    for (const { index, size } of toRefine) {
      if (refining.has(index)) continue
      if (limited && !resolved.has(index) && new Set([...resolved.keys(), ...refining]).size >= MOST_VOLUMES) {
        const spare = [...resolved.keys()].find((held) => !toRefine.some((wanted) => wanted.index === held))
        if (spare === undefined) break // The end of a download draws another frame, which tries again.
        removeVolume(spare)
      }
      refineSource(index, size)
    }
    repack()
    visibility.forEach((shown, index) => { if (shown && !waiting.has(index)) seen.add(index) })
    // Camera +Z points toward the viewer. Draw each dusty nebula's light and then
    // its dust, back to front, so the Flame cannot absorb foreground Orion light.
    const view = camera.matrixWorldInverse.elements
    for (const entry of layers) {
      const { x, y, z } = entry.center
      entry.depth = x * view[2]! + y * view[6]! + z * view[10]!
    }
    layers.sort((a, b) => a.depth - b.depth)
    let order = 1 // The shared emission batch draws first.
    const drawn: typeof layers = []
    for (const layer of layers) {
      const { emitter, absorber, veil, screenIndex, depth } = layer
      if (veil) veil.visible = false
      if (!emitter.visible) continue
      if (veil) {
        // Only where another nebula shows behind it is its dust worth a second look.
        veil.visible = drawn.some((behind) => overlap(layer, behind))
        veil.renderOrder = order++
      }
      drawn.push(layer)
      if (screenIndex === undefined) {
        emitter.renderOrder = order++
        if (absorber) absorber.renderOrder = order++
      } else if (absorber) {
        // Foreground reflection dust dims the Flame before adding its own blue light.
        absorber.visible = band === 'visible' && visibility[screenIndex]! && depth > ordered[screenIndex]!.depth
        absorber.renderOrder = order++
        emitter.renderOrder = order++
      }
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
      updateDetail(camera, target.height)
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
    instanceCount: () => gas.geometry.instanceCount + orderedCount,
    dispose() {
      disposed = true
      frames?.dispose()
      volumes?.volumeMap.dispose()
      volumes?.packedMap.dispose()
      gas.geometry.dispose()
      for (const { volume } of resolved.values()) volume.dispose()
      for (const entry of ordered) {
        if (!entry) continue
        entry.instances.geometry.dispose()
        entry.dust?.geometry.dispose()
      }
      material.dispose()
      dustMaterial?.dispose()
      target?.dispose()
      composite?.dispose()
    },
  }
}
