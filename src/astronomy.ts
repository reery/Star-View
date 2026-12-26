import { Color, Matrix3, Vector3 } from 'three'
export { apparentVisualMagnitude, mapAbsoluteMagnitude } from './photometry.ts'
import { ICRS_TO_GALACTIC_ROWS, type RawAstrometry, type Star } from './catalog-model'

export const LIGHT_YEARS_PER_PARSEC = 3.261563777
export const SOLAR_GALACTIC_VELOCITY_KMS = Object.freeze({ vx_kms: 12.9, vy_kms: 245.6, vz_kms: 7.78 })
/** Kilometres per second for one milliarcsecond per year at one milliarcsecond of parallax: one astronomical unit per year. */
export const KMS_PER_AU_PER_YEAR = 4.74047
/** The Sun's peculiar velocity relative to the Local Standard of Rest (Schönrich, Binney & Dehnen 2010). */
export const SOLAR_PECULIAR_VELOCITY_KMS = Object.freeze({ vx_kms: 11.1, vy_kms: 12.24, vz_kms: 7.25 })
const ICRS_TO_GALACTIC = new Matrix3().set(...ICRS_TO_GALACTIC_ROWS.flat() as [number, number, number, number, number, number, number, number, number])
export type Position = Pick<Star, 'x_pc' | 'y_pc' | 'z_pc'>
export type MotionMode = 'full' | 'transverse'
export type MotionFrame = 'galactic' | 'solar'

interface DisplayMotion {
  velocity: Vector3
  mode: MotionMode
}

export type DistanceUnit = 'pc' | 'ly'

export interface GridScale {
  spacing: number
  spacingPc: number
  halfSizePc: number
}

interface GridScaleStep {
  maxDistance: number
  spacing: number
  size: number
}

const GRID_SCALE_STEPS: Record<DistanceUnit, readonly GridScaleStep[]> = {
  ly: [
    { maxDistance: 25, spacing: 1, size: 40 },
    { maxDistance: 100, spacing: 5, size: 150 },
    { maxDistance: 150, spacing: 10, size: 300 },
    { maxDistance: 500, spacing: 20, size: 1_000 },
    { maxDistance: 1_000, spacing: 50, size: 2_000 },
    { maxDistance: 2_000, spacing: 100, size: 4_000 },
    { maxDistance: 5_000, spacing: 200, size: 10_000 },
    { maxDistance: 10_000, spacing: 500, size: 20_000 },
    { maxDistance: 20_000, spacing: 1_000, size: 40_000 },
    { maxDistance: 50_000, spacing: 2_000, size: 100_000 },
    { maxDistance: 100_000, spacing: 5_000, size: 200_000 },
    { maxDistance: 250_000, spacing: 10_000, size: 500_000 },
    { maxDistance: 500_000, spacing: 25_000, size: 1_000_000 },
    { maxDistance: 1_000_000, spacing: 50_000, size: 2_000_000 },
    { maxDistance: 2_000_000, spacing: 100_000, size: 4_000_000 },
    { maxDistance: Infinity, spacing: 500_000, size: 10_000_000 },
  ],
  pc: [
    { maxDistance: 3, spacing: 0.5, size: 6 },
    { maxDistance: 15, spacing: 0.5, size: 30 },
    { maxDistance: 50, spacing: 2, size: 100 },
    { maxDistance: 150, spacing: 3, size: 300 },
    { maxDistance: 300, spacing: 6, size: 600 },
    { maxDistance: 600, spacing: 30, size: 1_200 },
    { maxDistance: 1_500, spacing: 60, size: 3_000 },
    { maxDistance: 3_000, spacing: 150, size: 6_000 },
    { maxDistance: 6_000, spacing: 300, size: 12_000 },
    { maxDistance: 15_000, spacing: 600, size: 30_000 },
    { maxDistance: 30_000, spacing: 1_500, size: 60_000 },
    { maxDistance: 75_000, spacing: 3_000, size: 150_000 },
    { maxDistance: 150_000, spacing: 7_500, size: 300_000 },
    { maxDistance: 300_000, spacing: 15_000, size: 600_000 },
    { maxDistance: 600_000, spacing: 30_000, size: 1_200_000 },
    { maxDistance: Infinity, spacing: 150_000, size: 3_000_000 },
  ],
}

export function gridScaleForViewDistance(distancePc: number, unit: DistanceUnit): GridScale {
  const conversion = unit === 'ly' ? LIGHT_YEARS_PER_PARSEC : 1
  const distance = Math.max(0, distancePc * conversion)
  const steps = GRID_SCALE_STEPS[unit]
  const step = steps.find((candidate) => distance <= candidate.maxDistance) ?? steps.at(-1)!
  return {
    spacing: step.spacing,
    spacingPc: step.spacing / conversion,
    halfSizePc: step.size / conversion / 2,
  }
}

const distanceFormatters = new Map<number, Intl.NumberFormat>()

/** Why a distance is a model value rather than a measurement. */
export const distanceModelNote = (star: Pick<Star, 'compact'>): string | undefined =>
  star.compact?.distance_method === 'Dispersion measure model'
    ? 'Modelled, not measured. Estimated from the delay of its radio pulses; it can be off by a factor of two or more.' : undefined

export function formatDistance(distancePc: number, unit: DistanceUnit, digits = 2): string {
  const converted = distancePc * (unit === 'ly' ? LIGHT_YEARS_PER_PARSEC : 1)
  const value = Math.abs(converted) < 0.5 * 10 ** -digits ? 0 : converted
  let formatter = distanceFormatters.get(digits)
  if (!formatter) {
    formatter = new Intl.NumberFormat('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })
    distanceFormatters.set(digits, formatter)
  }
  return `${formatter.format(value)} ${unit}`
}

export function isMapVisibilityBase(target: Pick<Star, 'id'> & Position, observer: Pick<Star, 'id'> & Position): boolean {
  // Close components can share an explicitly approximate catalog position.
  // Keep their intrinsic display brightness rather than treating an undefined
  // zero-distance magnitude as a background object.
  return target.id === observer.id || (
    target.x_pc === observer.x_pc && target.y_pc === observer.y_pc && target.z_pc === observer.z_pc
  )
}

export type VisibilityTier = 'base' | 'eligible' | 'background'

export function galacticToWorld(position: Position): Vector3 {
  return new Vector3(position.x_pc, position.z_pc, -position.y_pc)
}

export function galacticVelocityToWorld(star: Pick<Star, 'vx_kms' | 'vy_kms' | 'vz_kms'>): Vector3 | null {
  const { vx_kms, vy_kms, vz_kms } = star
  if (vx_kms === null || vy_kms === null || vz_kms === null) return null
  if (![vx_kms, vy_kms, vz_kms].every(Number.isFinite)) return null
  if (vx_kms === 0 && vy_kms === 0 && vz_kms === 0) return null
  return new Vector3(vx_kms, vz_kms, -vy_kms)
}

const SOLAR_GALACTIC_VELOCITY_WORLD = galacticVelocityToWorld(SOLAR_GALACTIC_VELOCITY_KMS)!

export function galactocentricVelocityToWorld(star: Pick<Star, 'id' | 'vx_kms' | 'vy_kms' | 'vz_kms'>): Vector3 | null {
  if (star.id === 'sun') return SOLAR_GALACTIC_VELOCITY_WORLD.clone()
  const { vx_kms, vy_kms, vz_kms } = star
  if (vx_kms === null || vy_kms === null || vz_kms === null) return null
  return galacticVelocityToWorld({
    vx_kms: vx_kms + SOLAR_GALACTIC_VELOCITY_KMS.vx_kms,
    vy_kms: vy_kms + SOLAR_GALACTIC_VELOCITY_KMS.vy_kms,
    vz_kms: vz_kms + SOLAR_GALACTIC_VELOCITY_KMS.vz_kms,
  })
}

export function rawAstrometryVelocityToWorld(raw: RawAstrometry, includeRadial = raw.radial_velocity_kms !== null): Vector3 | null {
  if (!Number.isFinite(raw.parallax_mas) || raw.parallax_mas <= 0) return null
  const radialKms = raw.radial_velocity_kms
  if (includeRadial && (radialKms === null || !Number.isFinite(radialKms))) return null
  const alpha = raw.ra_deg * Math.PI / 180
  const delta = raw.dec_deg * Math.PI / 180
  const cosAlpha = Math.cos(alpha), sinAlpha = Math.sin(alpha), cosDelta = Math.cos(delta), sinDelta = Math.sin(delta)
  const scale = KMS_PER_AU_PER_YEAR / raw.parallax_mas
  const east = new Vector3(-sinAlpha, cosAlpha, 0).multiplyScalar(scale * raw.pm_ra_cosdec_masyr)
  const north = new Vector3(-sinDelta * cosAlpha, -sinDelta * sinAlpha, cosDelta).multiplyScalar(scale * raw.pm_dec_masyr)
  const equatorial = east.add(north)
  if (includeRadial) equatorial.add(new Vector3(cosDelta * cosAlpha, cosDelta * sinAlpha, sinDelta).multiplyScalar(radialKms!))
  const galactic = equatorial.applyMatrix3(ICRS_TO_GALACTIC)
  return galacticVelocityToWorld({ vx_kms: galactic.x, vy_kms: galactic.y, vz_kms: galactic.z })
}

export function displayMotionForStar(
  star: Pick<Star, 'id' | 'vx_kms' | 'vy_kms' | 'vz_kms' | 'raw_astrometry'> & Partial<Pick<Star, 'x_pc' | 'y_pc' | 'z_pc'>>,
  frame: MotionFrame = 'galactic',
): DisplayMotion | null {
  const hasStoredMotion = [star.vx_kms, star.vy_kms, star.vz_kms]
    .every((value) => value !== null && Number.isFinite(value))
  if (hasStoredMotion) {
    const stored = frame === 'galactic' ? galactocentricVelocityToWorld(star) : galacticVelocityToWorld(star)
    return stored ? { velocity: stored, mode: 'full' } : null
  }
  const raw = star.raw_astrometry
  if (!raw) return null
  // Proper motion turns into speed at the plotted distance, which can rest on better data than this parallax.
  const distancePc = Math.hypot(star.x_pc ?? 0, star.y_pc ?? 0, star.z_pc ?? 0)
  const velocity = rawAstrometryVelocityToWorld(raw.parallax_mas > 0 && distancePc > 0 ? { ...raw, parallax_mas: 1000 / distancePc } : raw)
  if (!velocity) return null
  const mode = raw.radial_velocity_kms === null ? 'transverse' : 'full'
  if (frame === 'solar') return { velocity, mode }
  // Transverse-only stars share the Sun's orbit too, so their Sun-relative motion is the same in both frames.
  velocity.add(SOLAR_GALACTIC_VELOCITY_WORLD)
  return velocity.lengthSq() === 0 ? null : { velocity, mode }
}

export function sunRelativeMetrics(star: Position, sun: Position) {
  const offsetX = star.x_pc - sun.x_pc
  const offsetY = star.y_pc - sun.y_pc
  const heightPc = star.z_pc - sun.z_pc
  const distancePc = Math.hypot(offsetX, offsetY, heightPc)
  const planeDistancePc = Math.hypot(offsetX, offsetY)
  const side = Math.abs(heightPc) < 1e-9 ? 'on' : heightPc > 0 ? 'above' : 'below'
  return { distancePc, distanceLy: distancePc * LIGHT_YEARS_PER_PARSEC, planeDistancePc, heightPc, side }
}

export type StarColorMode = 'real' | 'exaggerated'

const REAL_TEMPERATURE_COLORS = [
  { kelvin: 250, color: 0xff3d22 },
  { kelvin: 600, color: 0xff4c29 },
  { kelvin: 1000, color: 0xff6038 },
  { kelvin: 3000, color: 0xffac63 },
  { kelvin: 5772, color: 0xffe6bc },
  { kelvin: 7000, color: 0xeff3ff },
  { kelvin: 9845, color: 0xbad6ff },
  { kelvin: 20000, color: 0x94b5ff },
  { kelvin: 40000, color: 0x82a8ff },
] as const

const EXAGGERATED_TEMPERATURE_COLORS = [
  { kelvin: 250, color: 0xff280f },
  { kelvin: 600, color: 0xff3518 },
  { kelvin: 1000, color: 0xff4822 },
  { kelvin: 3000, color: 0xff7f32 },
  { kelvin: 5772, color: 0xffcc4f },
  { kelvin: 7000, color: 0xd9e8ff },
  { kelvin: 9845, color: 0x75a9ff },
  { kelvin: 20000, color: 0x568cff },
  { kelvin: 40000, color: 0x4778ff },
] as const

const BROWN_DWARF_COLORS = [
  { kelvin: 250, color: 0xa06a48 },
  { kelvin: 1300, color: 0xbd7b48 },
  { kelvin: 2400, color: 0xd9985f },
] as const

// Color-only stand-ins for blank brown dwarf temperatures; never shown as data.
const BROWN_DWARF_CLASS_KELVIN = { M: 2400, L: 1800, T: 1000, Y: 350 } as const
const STAR_CLASS_KELVIN = { O: 30000, B: 15000, A: 8500, F: 6500, G: 5500, K: 4500, M: 3500 } as const

// A resolved disk's visible-light impression, unlike the legible locator ramp above. M and L dwarfs
// are red; alkali absorption of green light pushes T dwarfs toward dim magenta (Burrows et al. 2001,
// https://arxiv.org/abs/astro-ph/0103383). Below about 600 K a blackbody is under the eye's detection
// threshold, so the coldest stops are the darkest shades a display can still separate from the sky.
const BROWN_DWARF_SURFACE_COLORS = [
  { kelvin: 250, color: 0x100a11 },
  { kelvin: 500, color: 0x1e0b16 },
  { kelvin: 800, color: 0x3a0f21 },
  { kelvin: 1000, color: 0x581429 },
  { kelvin: 1300, color: 0x85202a },
  { kelvin: 1800, color: 0xbc3a1f },
  { kelvin: 2400, color: 0xee6a2a },
  { kelvin: 3000, color: 0xffac63 },
] as const

function interpolateColor(stops: readonly { kelvin: number; color: number }[], kelvin: number): Color {
  if (kelvin <= stops[0]!.kelvin) return new Color(stops[0]!.color)
  for (let index = 1; index < stops.length; index++) {
    const lower = stops[index - 1]!
    const upper = stops[index]!
    if (kelvin <= upper.kelvin) {
      const fraction = (kelvin - lower.kelvin) / (upper.kelvin - lower.kelvin)
      return new Color(lower.color).lerp(new Color(upper.color), fraction)
    }
  }
  return new Color(stops.at(-1)!.color)
}

export function temperatureToColor(kelvin: number | null, mode: StarColorMode = 'real'): Color {
  if (kelvin === null) return new Color(0xb8b8b8)
  if (!Number.isFinite(kelvin) || kelvin <= 0) throw new RangeError('Temperature must be positive and finite.')
  return interpolateColor(mode === 'exaggerated' ? EXAGGERATED_TEMPERATURE_COLORS : REAL_TEMPERATURE_COLORS, kelvin)
}

/** A vivid spectrum from brown through red, orange, yellow and white to blue, blending the brown dwarf colors into the exaggerated stellar ones. */
export function temperatureSpectrumColor(kelvin: number): Color {
  if (kelvin <= 1300) return interpolateColor(BROWN_DWARF_COLORS, kelvin)
  const stellar = temperatureToColor(kelvin, 'exaggerated')
  return kelvin >= 1800 ? stellar : interpolateColor(BROWN_DWARF_COLORS, kelvin).lerp(stellar, (kelvin - 1300) / 500)
}

const DARK_NEBULA_RIM = { real: '#7e7c78', exaggerated: '#a9a19a' } as const

export function starDisplayColor(
  star: Pick<Star, 'type' | 'temperature_k' | 'spectral_type'> & Partial<Pick<Star, 'nebula' | 'molecular_cloud' | 'dark_nebula' | 'bubble' | 'galaxy' | 'cluster'>>,
  mode: StarColorMode = 'real',
): Color {
  if (star.nebula) {
    const palette = star.nebula.palette[mode]
    return new Color(palette[Math.floor(palette.length / 2)]!)
  }
  if (star.molecular_cloud) return new Color(star.molecular_cloud.palette[mode].rim)
  // A dark nebula drawn with its cloud's dust takes the neutral dust rim.
  if (star.dark_nebula) return new Color(star.dark_nebula.geometry?.palette[mode].rim ?? DARK_NEBULA_RIM[mode])
  if (star.bubble) return new Color(star.bubble.palette[mode])
  if (star.galaxy) return new Color(star.galaxy.palette[mode])
  if (star.cluster) return new Color(star.cluster.palette[mode])
  if (star.type === 'pulsar') return new Color(0x7aa3bf)
  if (star.type === 'neutron_star') return new Color(0xa78bfa)
  if (star.type === 'black_hole') return new Color(0xff9f43)
  if (star.type === 'brown_dwarf' || star.type === 'sub_brown_dwarf') return interpolateColor(BROWN_DWARF_COLORS, brownDwarfAppearanceKelvin(star))
  return temperatureToColor(appearanceKelvin(star), mode)
}

function measuredKelvin(star: Pick<Star, 'temperature_k'>): number | null {
  const temperature = star.temperature_k
  return temperature !== null && Number.isFinite(temperature) && temperature > 0 ? temperature : null
}

/** The temperature a stellar object's shade is drawn from: measured, or a class stand-in; never show or store it as a temperature. */
export function appearanceKelvin(star: Pick<Star, 'type' | 'temperature_k' | 'spectral_type'>): number | null {
  if (star.type === 'brown_dwarf' || star.type === 'sub_brown_dwarf') return brownDwarfAppearanceKelvin(star)
  const measured = measuredKelvin(star)
  if (measured !== null || star.type !== 'star') return measured
  // Wolf–Rayet stars (WN, WC, WO) are hotter than O stars; the O shade is the closest stand-in.
  const spectralClass = /^W[NCO]/.test(star.spectral_type ?? '') ? 'O' : star.spectral_type?.match(/[OBAFGKM]/)?.[0] as keyof typeof STAR_CLASS_KELVIN | undefined
  return spectralClass ? STAR_CLASS_KELVIN[spectralClass] : null
}

/** G stars and cooler. */
const DIM_STAR_MAX_KELVIN = 6000
/** Just brighter than a G0 dwarf; giants and most subgiants are brighter still. */
const DIM_STAR_MIN_ABSOLUTE_MAGNITUDE = 4
const DIM_STAR_MAX_LUMINOSITY_SOLAR = 2

/** Whether a star gives off little light itself: a brown, white or red dwarf, or a K or G dwarf; never a hot star or a giant. */
export function isDimStar(star: Pick<Star, 'type' | 'temperature_k' | 'spectral_type' | 'absolute_mag' | 'luminosity_solar' | 'x_pc' | 'y_pc' | 'z_pc'>): boolean {
  if (star.type === 'white_dwarf' || star.type === 'brown_dwarf' || star.type === 'sub_brown_dwarf') return true
  if (star.type !== 'star' || (appearanceKelvin(star) ?? 0) >= DIM_STAR_MAX_KELVIN) return false
  if (star.absolute_mag !== null) return star.absolute_mag >= DIM_STAR_MIN_ABSOLUTE_MAGNITUDE
  if (star.luminosity_solar !== null) return star.luminosity_solar < DIM_STAR_MAX_LUMINOSITY_SOLAR
  // Without a brightness, only a nearby M star not classed as a giant is surely a dwarf; distant ones are giants such as X Oph.
  return /^[a-z]*M(?!.*I)/.test(star.spectral_type ?? '') && Math.hypot(star.x_pc, star.y_pc, star.z_pc) < 100
}

/** The measured temperature, or a class stand-in for choosing a shade only; never show or store the result as a temperature. */
export function brownDwarfAppearanceKelvin(star: Pick<Star, 'temperature_k' | 'spectral_type'>): number {
  const measured = measuredKelvin(star)
  if (measured !== null) return measured
  const spectralClass = star.spectral_type?.match(/([MLTY])\d/)?.[1] as keyof typeof BROWN_DWARF_CLASS_KELVIN | undefined
  return spectralClass ? BROWN_DWARF_CLASS_KELVIN[spectralClass] : 1300
}

export function brownDwarfSurfaceColor(kelvin: number): Color {
  return interpolateColor(BROWN_DWARF_SURFACE_COLORS, kelvin)
}
