import { Color, SRGBColorSpace, Vector3 } from 'three'
import { galacticToWorld, galacticVelocityToWorld, KMS_PER_AU_PER_YEAR, LIGHT_YEARS_PER_PARSEC, SOLAR_PECULIAR_VELOCITY_KMS, temperatureSpectrumColor, type DistanceUnit } from './astronomy'
import type { Star } from './catalog-model'
import dwarfSequence from './data/stellar-class-references.json'
import { formatNumber } from './format'
import { AU_METERS, SOLAR_RADIUS_METERS } from './luminosity-properties'
import { clamp } from './math'
import { scientificPlanetValue } from './planet-value'
import { radialVelocityKms } from './spec-values'
import { knownMass } from './stellar-mass'
import { SOLAR_TEMPERATURE_K } from './temperature-properties'

/** Overrides for one object's 3D-view appearance; magnitude drives core size and halo like an apparent magnitude. */
export interface StarPaint {
  color?: Color
  magnitude?: number
}

export type StarPainter = (star: Star) => StarPaint

/** Labels evenly spaced along the legend, from its left end to its right end. */
type PaintBounds = readonly string[]

/** What a setting paints: an object's color, or its core size and halo. */
export type PaintChannel = 'color' | 'size'
export const PAINT_CHANNELS: readonly PaintChannel[] = ['color', 'size']
export const PAINT_HISTOGRAM_BINS = 32

/** The visible objects a fitted setting summarizes below its legend. */
export interface PaintLegend {
  bounds: PaintBounds
  /** Visible objects in equal bins between the bounds; objects outside them count in the end bins. */
  histogram: readonly number[]
  /** Visible objects without the painted quantity. */
  missing: number
}

/** Values between 0 and 1 of the extra sliders a setting offers below its legend, and whether a reversible setting brightens its low end. */
export type PaintControls = Readonly<Record<'dimness' | 'width', number> & { reversed?: boolean }>

/** What a saved view keeps of a setting beyond its level and channels, each left out at its default. */
export type PaintOptions = Partial<PaintControls> & { readonly linear?: boolean }

interface PaintControl {
  name: 'dimness' | 'width'
  label: string
  /** Readout of the slider value at the setting's level. */
  text(value: number, level: number): string
}

interface PaintScale extends PaintLegend {
  paint(star: Star, level: number, controls: PaintControls): StarPaint
}

/** A wheel showing directions the main bar does not, with angles growing counterclockwise from the right. */
interface PaintWheel {
  /** CSS background of the wheel at a level between 0 and 1. */
  gradient(level: number, controls: PaintControls, colorBlindPalette?: boolean): string
  /** Labels to the right, top, left and bottom of the wheel. */
  labels: readonly [string, string, string, string]
}

/** The origin distances are measured from, the selected object motions are compared with, the unit distances are shown in and the palette for color vision deficiencies. */
export interface PaintContext {
  origin: Pick<Star, 'x_pc' | 'y_pc' | 'z_pc'>
  selected?: Pick<Star, 'id' | 'vx_kms' | 'vy_kms' | 'vz_kms'>
  unit: DistanceUnit
  colorBlindPalette?: boolean
}

const SUN_CONTEXT: PaintContext = { origin: { x_pc: 0, y_pc: 0, z_pc: 0 }, unit: 'ly' }

interface PaintSetting {
  id: string
  label: string
  /** Names and titles of the scale buttons, the second linear; ranking and the fixed linear scale unless given. */
  scales?: readonly (readonly [string, string])[]
  /** The slider's starting value and label; the midpoint unless given. */
  level?: { initial: number; label: string }
  /** Bounds shown until the setting is fitted to visible objects; missing completes "objects without …". */
  legend: { bounds: PaintBounds; missing: string; note: string; wheel?: PaintWheel }
  /** CSS gradient for the legend bar at a level between 0 and 1. */
  gradient(level: number, controls: PaintControls, colorBlindPalette?: boolean): string
  controls?: readonly PaintControl[]
  /** Keeps the fixed scale, without a choice between ranking and linear. */
  fixed?: true
  /** Names of the low and high ends, offered as the end to highlight; the high end unless reversed. */
  ends?: readonly [string, string]
  /** Fits the scale to the objects the map shows; a linear scale keeps the fixed legend range instead. */
  fit(stars: readonly Star[], linear: boolean, context: PaintContext): PaintScale
}

export const DEFAULT_PAINT_LEVEL = 0.5
export const PAINT_LEVEL_RANGE = [0, 1] as const
/** Saved views and links leave these values out, so they never change. */
export const DEFAULT_PAINT_CONTROLS: PaintControls = { dimness: 0, width: 0.5 }
/** Magnitudes full dimness takes off the weakest painted objects; the strongest keep their paint. */
const PAINT_DIMNESS_MAGNITUDES = 5

const ABSOLUTE_MAGNITUDE_FAINT = 16
const ABSOLUTE_MAGNITUDE_BRIGHT = -8
const GRAY_FLOOR = 0.2
/** Fixed logarithmic linear scales: 0.01–100 M☉ and 10⁻⁵–10⁶ L☉. */
const MASS_POWERS = [-2, 2] as const
const LUMINOSITY_POWERS = [-5, 6] as const
/** Fixed linear radial-velocity scale in km/s, from approaching to receding. */
const RADIAL_VELOCITY_RANGE = [-100, 100] as const
const WHITE = [1, 1, 1] as const
const APPROACHING = [0.25, 0.45, 1] as const
const RECEDING = [1, 0.25, 0.2] as const
/** Fixed logarithmic temperature scale, from the coldest brown dwarfs to the hottest stars. */
const TEMPERATURE_POWERS = [Math.log10(250), Math.log10(40000)] as const
/** Fixed linear metallicity scale in dex. */
const METALLICITY_RANGE = [-2, 0.5] as const
/** Fixed logarithmic linear scale: 0.01–1,000 R☉. */
const RADIUS_POWERS = [-2, 3] as const
/** Fixed logarithmic linear scale in g/cm³, from red supergiants to white dwarfs. */
const DENSITY_POWERS = [-8, 7] as const
const SOLAR_DENSITY_G_CM3 = 1.408
/** Fixed linear scale of speed in the Galactic plane in km/s. */
const PLANAR_SPEED_RANGE = [0, 100] as const
/** Fixed logarithmic scale of total speed: 1–1,000 km/s, from co-moving neighbors to halo stars and pulsars. */
const SPACE_SPEED_POWERS = [0, 3] as const
/** Fixed logarithmic scale: 0.1–10,000 mas/yr, beyond Barnard's Star. */
const PROPER_MOTION_POWERS = [-1, 4] as const
/** Fixed logarithmic scale of velocity difference, from 100 km/s apart to co-moving within 1 km/s. */
const CO_MOVING_POWERS = [-2, 0] as const
/** Differences below this count as equal, so the selection, its system and its group share the top. */
const CO_MOVING_FLOOR_KMS = 0.1
/** Fixed logarithmic scale: 0.001–100 mas, past the largest stellar discs on the sky. */
const ANGULAR_DIAMETER_POWERS = [-3, 2] as const
/** One solar diameter seen from 1 pc, in mas: 1 AU there spans 1 arcsec. */
const SOLAR_DIAMETER_MAS_AT_PC = 2000 * SOLAR_RADIUS_METERS / AU_METERS
/** Fixed logarithmic scale of luminosity relative to the main sequence: 10⁻⁵ to 10⁶ times, 12.5 magnitudes below to 15 above. */
const MAIN_SEQUENCE_POWERS = [-5, 6] as const
/** Planet counts span the bright half of the fixed scale logarithmically, up to TRAPPIST-1's seven. */
const PLANET_COUNT_SCALE = 7
/** Catalog properties an object may lack; radial velocity is read separately. */
const KNOWN_FIELDS = ['spectral_type', 'temperature_k', 'mass_solar', 'radius_solar', 'luminosity_solar', 'metallicity_dex', 'age_gyr', 'absolute_mag'] as const
const KNOWN_PROPERTY_COUNT = KNOWN_FIELDS.length + 1

/** Bends linear progress with an exponent that grows exponentially with the level: linear at the midpoint,
 * up to 4× softer at the left end and 64× harsher at the right, where only the brightest objects stay bright. */
function curved(progress: number, level: number): number {
  return progress ** ((level < 0.5 ? 4 : 64) ** (2 * level - 1))
}

function gray(strength: number): number {
  return GRAY_FLOOR + (1 - GRAY_FLOOR) * strength
}

/** Magnitudes dimmed in proportion to the missing strength, so small differences among the strongest objects stand out. */
const dimming = (strength: number, dimness: number) => PAINT_DIMNESS_MAGNITUDES * dimness * (1 - strength)

function brightness(strength: number, dimness: number): number {
  return gray(strength) * 10 ** (-0.4 * dimming(strength, dimness))
}

/** Grays a tint and sizes by strength; the display magnitudes span from halo-less 3 px cores to the largest cores and halos. */
function painted(strength: number, tint: readonly number[] = WHITE, dimness = 0): StarPaint {
  const value = brightness(strength, dimness)
  return {
    color: new Color().setRGB(value * tint[0]!, value * tint[1]!, value * tint[2]!, SRGBColorSpace),
    magnitude: 10 - 12 * strength + dimming(strength, dimness),
  }
}

/** Blends from white toward a pure hue by a progress between 0 and 1. */
const saturated = (hue: readonly number[], progress: number) => hue.map((channel) => 1 + (channel - 1) * progress)

/** Blends from white at rest to full blue when approaching or red when receding, by a signed progress between −1 and 1. */
const radialTint = (signed: number) => saturated(signed < 0 ? APPROACHING : RECEDING, Math.abs(signed))

/** Brightens both extremes at the midpoint level; toward either end the other side fades out and the near side sharpens
 * like the other settings' bright end, so only its fastest objects stay bright. */
function radialStrength(signed: number, level: number): number {
  const emphasis = 2 * level - 1
  return signed * emphasis >= 0 ? curved(Math.abs(signed), 0.5 + Math.abs(emphasis) / 2) : Math.abs(signed) * (1 - Math.abs(emphasis))
}

function extended(star: Star): boolean {
  return Boolean(star.nebula || star.molecular_cloud || star.dark_nebula || star.bubble || star.galaxy || star.cluster)
}

/** The keys of the visible objects a setting paints, and how many of those objects lack one. */
function visibleKeys(stars: readonly Star[], value: (star: Star) => number | null) {
  const painted = stars.filter((star) => !extended(star))
  const keys = painted.map(value).filter((entry) => entry !== null)
  return { keys, missing: painted.length - keys.length }
}

function histogram(keys: readonly number[], [low, high]: readonly [number, number]): number[] {
  const counts = new Array<number>(PAINT_HISTOGRAM_BINS).fill(0)
  for (const key of keys) counts[high > low ? Math.min(PAINT_HISTOGRAM_BINS - 1, Math.floor(clamp((key - low) / (high - low), 0, 1) * PAINT_HISTOGRAM_BINS)) : PAINT_HISTOGRAM_BINS >> 1]!++
  return counts
}

/** Counts the ascending values below the given one, or at or below it when inclusive. */
function countBelow(sorted: readonly number[], value: number, inclusive: boolean): number {
  let low = 0, high = sorted.length
  while (low < high) {
    const middle = (low + high) >> 1
    if (sorted[middle]! < value || (inclusive && sorted[middle] === value)) low = middle + 1
    else high = middle
  }
  return low
}

function signed(value: number, digits: number): string {
  return `${value > 0 ? '+' : ''}${formatNumber(value, digits).replace('-', '−')}`
}

/** The mean rank of a value among ascending values; equal values share it and values outside reach below 0 or past the last index. */
function meanRank(sorted: readonly number[], value: number): number {
  return (countBelow(sorted, value, false) + countBelow(sorted, value, true) - 1) / 2
}

const logPositive = (value: number | null) => value !== null && value > 0 && Number.isFinite(value) ? Math.log10(value) : null
const decimal = (power: number) => (10 ** power).toLocaleString('en-US', { maximumSignificantDigits: 3 })
const solar = (unit: string) => (power: number) => `${decimal(power)} ${unit}`

const dimnessControl: PaintControl = {
  name: 'dimness', label: 'Dimness', text: (dimness) => dimness ? `${formatNumber(PAINT_DIMNESS_MAGNITUDES * dimness, 1)} mag` : 'Off',
}

/** The sRGB channels of a color. */
const channels = (color: Color) => { const { r, g, b } = color.getRGB({ r: 0, g: 0, b: 0 }, SRGBColorSpace); return [r, g, b] }

const rgb = (channels: readonly number[]) => `rgb(${channels.map((channel) => Math.round(channel * 255)).join(' ')})`

/** Evenly spaced CSS color stops for a progress between 0 and 1, up to a percentage of the bar. */
const colorStops = (color: (progress: number) => readonly number[], reach = 100) =>
  Array.from({ length: 21 }, (_, index) => `${rgb(color(index / 20))} ${Number((index / 20 * reach).toFixed(2))}%`).join(', ')

function keyedGradient(level: number, { dimness, reversed }: PaintControls): string {
  return `linear-gradient(${reversed ? 270 : 90}deg, ${colorStops((progress) => {
    const value = brightness(curved(progress, level), dimness)
    return [value, value, value]
  })})`
}

export function radialGradient(level: number, { dimness }: PaintControls): string {
  return `linear-gradient(90deg, ${colorStops((progress) => {
    const signed = 2 * progress - 1, value = brightness(radialStrength(signed, level), dimness)
    return radialTint(signed).map((channel) => value * channel)
  })})`
}

/** Paints from darkest to brightest by a key that grows toward the bright end, in white unless tinted; objects without a key are painted darkest.
 * The linear scale spans the fixed key range, given from the dark end. */
function keyedSetting<const Id extends string>(
  id: Id, label: string, missing: string, note: string, range: readonly [number, number], format: (key: number) => string, value: (star: Star, context: PaintContext) => number | null,
  tint?: (star: Star, strength: number, context: PaintContext) => readonly number[],
) {
  const bounds: PaintBounds = [format(range[0]), format(range[1])]
  return {
    id, label, gradient: keyedGradient, legend: { bounds, missing, note },
    fit(stars: readonly Star[], linear: boolean, context: PaintContext): PaintScale {
      const visible = visibleKeys(stars, (star) => value(star, context))
      // Ranking spreads even closely spaced values of the visible objects over the whole scale.
      const sorted = linear ? [] : visible.keys.sort((first, second) => first - second)
      const extent = sorted.length ? [sorted[0]!, sorted.at(-1)!] as const : range
      return {
        bounds: [format(extent[0]), format(extent[1])], histogram: histogram(visible.keys, extent), missing: visible.missing,
        paint(star, level, { dimness, reversed }) {
          if (extended(star)) return {}
          const entry = value(star, context)
          if (entry === null) return painted(0, WHITE, dimness)
          // Objects outside the fitted set clamp to its ends.
          const progress = linear ? clamp((entry - range[0]) / (range[1] - range[0]), 0, 1)
            : sorted.length < 2 ? 1 : clamp(meanRank(sorted, entry) / (sorted.length - 1), 0, 1)
          const strength = curved(reversed ? 1 - progress : progress, level)
          return painted(strength, tint?.(star, strength, context), dimness)
        },
      }
    },
  } satisfies PaintSetting
}

const kms = (velocity: number) => `${signed(velocity, 1)} km/s`
const speedText = (speed: number) => `${formatNumber(speed, 1)} km/s`

/** Paints approaching objects blue and receding ones red, deeper with speed; objects without a radial velocity are painted darkest.
 * Ranking spreads each side separately, so objects at rest stay white. */
const radialVelocitySetting = {
  id: 'radial-velocity' as const, label: 'Radial velocity', gradient: radialGradient, controls: [dimnessControl],
  legend: {
    bounds: [kms(RADIAL_VELOCITY_RANGE[0]), kms(RADIAL_VELOCITY_RANGE[1])],
    missing: 'a radial velocity',
    note: 'Blue objects approach the Sun and red objects recede. Rank spreads the visible objects evenly from slowest to fastest on each side; Linear uses the fixed velocity scale. Objects without a radial velocity are painted darkest.',
  },
  fit(stars: readonly Star[], linear: boolean): PaintScale {
    const { keys: velocities, missing } = visibleKeys(stars, radialVelocityKms)
    const speeds = (sign: number) => velocities.filter((entry) => entry * sign > 0).map(Math.abs).sort((first, second) => first - second)
    const sides = [speeds(-1), speeds(1)] as const
    const extent = linear || !velocities.length ? RADIAL_VELOCITY_RANGE : [sides[0].length ? -sides[0].at(-1)! : 0, sides[1].at(-1) ?? 0] as const
    return {
      bounds: [kms(extent[0]), kms(extent[1])], histogram: histogram(velocities, extent), missing,
      paint(star, level, { dimness }) {
        if (extended(star)) return {}
        const entry = radialVelocityKms(star)
        if (entry === null) return painted(0, WHITE, dimness)
        const side = entry > 0 ? sides[1] : sides[0]
        // Even the slowest ranked object keeps a trace of its side's color.
        const progress = linear ? clamp(entry / RADIAL_VELOCITY_RANGE[1], -1, 1)
          : Math.sign(entry) * (side.length ? clamp((meanRank(side, Math.abs(entry)) + 1) / side.length, 0, 1) : 1)
        return painted(radialStrength(progress, level), radialTint(progress), dimness)
      },
    }
  },
} satisfies PaintSetting

/** Velocity components in the Galactic plane relative to the Local Standard of Rest, toward the Galactic center and along Galactic rotation;
 * the Sun moves with its peculiar velocity, so objects sharing its motion share its paint. */
function planarVelocity({ id, vx_kms, vy_kms }: Star): readonly [number, number] | null {
  const { vx_kms: solarX, vy_kms: solarY } = SOLAR_PECULIAR_VELOCITY_KMS
  if (id === 'sun') return [solarX, solarY]
  return vx_kms !== null && vy_kms !== null && Number.isFinite(vx_kms) && Number.isFinite(vy_kms) ? [vx_kms + solarX, vy_kms + solarY] : null
}

/** Speed relative to the Local Standard of Rest, like the motion direction, including motion out of the Galactic plane. */
export function spaceSpeed(star: Star): number | null {
  const planar = planarVelocity(star), vertical = star.id === 'sun' ? 0 : star.vz_kms
  return planar && vertical !== null && Number.isFinite(vertical) ? Math.hypot(...planar, vertical + SOLAR_PECULIAR_VELOCITY_KMS.vz_kms) : null
}

/** Drift across the sky seen from the Sun in mas/yr: the part of the stored velocity across the line of sight, which the map moves the object by,
 * or the catalog proper motion when the map has no velocity. */
function properMotion(star: Star): number | null {
  const velocity = galacticVelocityToWorld(star), position = galacticToWorld(star), distance = position.length()
  if (velocity && distance > 0) return 1000 * velocity.cross(position).length() / (KMS_PER_AU_PER_YEAR * distance ** 2)
  const raw = star.raw_astrometry
  return raw ? Math.hypot(raw.pm_ra_cosdec_masyr, raw.pm_dec_masyr) : null
}

/** The stored velocity relative to the Sun, which the Sun itself stores as zero. */
const sunRelativeVelocity = (star: Pick<Star, 'id' | 'vx_kms' | 'vy_kms' | 'vz_kms'>) => star.id === 'sun' ? new Vector3() : galacticVelocityToWorld(star)

/** How fast an object moves relative to the selected object, in km/s. */
function velocityDifference(star: Star, { selected }: PaintContext): number | null {
  const own = sunRelativeVelocity(star), reference = selected && sunRelativeVelocity(selected)
  return own && reference ? Math.max(CO_MOVING_FLOOR_KMS, own.distanceTo(reference)) : null
}

/** The distance from the origin in parsecs. */
const originDistance = (star: Star, origin: PaintContext['origin']) => Math.hypot(star.x_pc - origin.x_pc, star.y_pc - origin.y_pc, star.z_pc - origin.z_pc)

/** The disc's angular diameter seen from the origin, in mas; not finite at the origin itself. */
const angularDiameter = (star: Star, { origin }: PaintContext) =>
  star.radius_solar === null ? null : SOLAR_DIAMETER_MAS_AT_PC * star.radius_solar / originDistance(star, origin)

/** Mamajek's dwarf sequence as log temperature and log luminosity, coolest first; temperatures follow from luminosity and radius, as on the HR diagram. */
const MAIN_SEQUENCE = dwarfSequence.rows.map(([, , radius, logLuminosity]) =>
  [Math.log10(SOLAR_TEMPERATURE_K * (10 ** Number(logLuminosity) / Number(radius) ** 2) ** 0.25), Number(logLuminosity)] as const)
  .sort(([first], [second]) => first - second)

/** Log luminosity above a main-sequence star of the same temperature, or below it when negative; none outside the sequence's temperatures. */
function mainSequenceHeight({ temperature_k, luminosity_solar }: Star): number | null {
  const power = logPositive(temperature_k), luminosity = logPositive(luminosity_solar)
  if (power === null || luminosity === null || power < MAIN_SEQUENCE[0]![0] || power > MAIN_SEQUENCE.at(-1)![0]) return null
  const index = Math.max(1, MAIN_SEQUENCE.findIndex(([entry]) => entry >= power))
  const [cool, coolLuminosity] = MAIN_SEQUENCE[index - 1]!, [hot, hotLuminosity] = MAIN_SEQUENCE[index]!
  return luminosity - (coolLuminosity + (hotLuminosity - coolLuminosity) * (power - cool) / (hot - cool))
}

/** A closed loop through lightness and blue–yellow, the color differences that survive color vision deficiencies, from toward the Galactic center in the sense of Galactic longitude.
 * Tuned on simulated protanopia, deuteranopia and tritanopia: directions over about 45° apart stay distinct. */
const COLOR_BLIND_DIRECTIONS = [[0.95, 0.87, 0.39], [1, 0.52, 0.26], [0.6, 0.38, 0.09], [0.24, 0.33, 0.87], [0.29, 0.71, 0.98], [0.78, 0.97, 1]] as const

const mixChannels = (from: readonly number[], to: readonly number[], share: number) => from.map((channel, rgb) => channel + (to[rgb]! - channel) * share)

/** The sRGB color of a direction in the Galactic plane, turning from toward the Galactic center in the sense of Galactic longitude: a pure hue from red, or the color-blind loop. */
function directionTint(angle: number, colorBlindPalette = false): readonly number[] {
  const turn = (angle / (2 * Math.PI) % 1 + 1) % 1
  if (!colorBlindPalette) return channels(new Color().setHSL(turn, 1, 0.5, SRGBColorSpace))
  const at = turn * COLOR_BLIND_DIRECTIONS.length, index = Math.floor(at)
  return mixChannels(COLOR_BLIND_DIRECTIONS[index]!, COLOR_BLIND_DIRECTIONS[(index + 1) % COLOR_BLIND_DIRECTIONS.length]!, at - index)
}

/** The Galactic plane seen from the north, +X toward the Galactic center to the right and +Y along rotation up: each direction in its hue,
 * blending from the slowest object's paint at the center to the fastest's at the rim, as the objects are painted. */
function directionWheel(level: number, { dimness }: PaintControls, colorBlindPalette = false): string {
  const rings = Array.from({ length: 21 }, (_, index) => ({ at: index * 5, strength: curved(index / 20, level) }))
  const radial = (color: (strength: number) => string) => `radial-gradient(circle closest-side, ${rings.map(({ at, strength }) => `${color(strength)} ${at}%`).join(', ')})`
  // Darkening over whitening over the hues composes brightness × (white blended toward the hue), like painted().
  return [
    radial((strength) => `rgb(0 0 0 / ${(1 - brightness(strength, dimness)).toFixed(3)})`),
    radial((strength) => `rgb(255 255 255 / ${(1 - strength).toFixed(3)})`),
    // Conic angles run clockwise from the top, where Galactic directions point 90° counterclockwise from the right.
    `conic-gradient(${Array.from({ length: 13 }, (_, index) =>
      `${rgb(directionTint((90 - index * 30) * Math.PI / 180, colorBlindPalette))} ${index * 30}deg`).join(', ')})`,
  ].join(', ')
}

const motionDirection = keyedSetting('motion-direction', 'Motion direction', 'a full space velocity',
  'The wheel shows the Galactic plane from the north: each object takes the color of its direction of motion relative to the Local Standard of Rest, the average motion of stars near the Sun, Inward toward the Galactic center along the map\'s +X axis and Forward along the Galaxy\'s rotation, +Y. Faster objects lie farther out, more saturated and larger, so objects of one color move together. Rank spreads the visible objects evenly from slowest to fastest; Linear uses the fixed speed scale. Objects without a full space velocity are painted darkest.',
  PLANAR_SPEED_RANGE, speedText, (star) => { const velocity = planarVelocity(star); return velocity && Math.hypot(...velocity) },
  (star, strength, { colorBlindPalette }) => { const velocity = planarVelocity(star); return velocity ? saturated(directionTint(Math.atan2(velocity[1], velocity[0]), colorBlindPalette), strength) : WHITE })

/** Paints objects in the color of their direction of motion in the Galactic plane, saturated and sized by their speed in it. */
const motionDirectionSetting = {
  ...motionDirection, controls: [dimnessControl],
  legend: { ...motionDirection.legend, wheel: { gradient: directionWheel, labels: ['Inward\n+X', 'Forward\n+Y', 'Outward\n−X', 'Backward\n−Y'] } },
} satisfies PaintSetting

const bandCenter = (level: number) => TEMPERATURE_POWERS[0] + level * (TEMPERATURE_POWERS[1] - TEMPERATURE_POWERS[0])
/** Half the band width in decades, from ±2% to ±10× around its center. */
const bandHalfWidth = (width: number) => 0.01 * 100 ** width
/** Full inside the band, fading out over one more half width on either side. */
const bandStrength = (power: number, level: number, width: number) => clamp(2 - Math.abs(power - bandCenter(level)) / bandHalfWidth(width), 0, 1)

function temperatureGradient(level: number, { width, dimness }: PaintControls): string {
  return `linear-gradient(90deg, ${colorStops((progress) => {
    const power = bandCenter(progress), value = brightness(bandStrength(power, level, width), dimness)
    return channels(temperatureSpectrumColor(10 ** power)).map((channel) => value * channel)
  })})`
}

/** Paints objects in their temperature's color, brightest within a band on the fixed logarithmic scale; objects without a temperature are painted darkest. */
const temperatureSetting = {
  id: 'temperature' as const, label: 'Temperature', gradient: temperatureGradient, fixed: true as const,
  legend: {
    bounds: [solar('K')(TEMPERATURE_POWERS[0]), solar('K')(TEMPERATURE_POWERS[1])],
    missing: 'a temperature',
    note: 'The slider places the band; objects within it are brightest and fade over one more half width outside it. Width spreads the band. Objects without a temperature are painted darkest.',
  },
  controls: [{
    name: 'width', label: 'Width',
    text: (width, level) => {
      const [low, high] = [-1, 1].map((side) => clamp(bandCenter(level) + side * bandHalfWidth(width), ...TEMPERATURE_POWERS))
      return `${decimal(low!)}–${solar('K')(high!)}`
    },
  }, dimnessControl],
  fit(stars: readonly Star[]): PaintScale {
    const { keys, missing } = visibleKeys(stars, (star) => logPositive(star.temperature_k))
    return {
      bounds: temperatureSetting.legend.bounds, histogram: histogram(keys, TEMPERATURE_POWERS), missing,
      paint(star, level, { width, dimness }) {
        if (extended(star)) return {}
        const power = logPositive(star.temperature_k)
        if (power === null) return painted(0, WHITE, dimness)
        return painted(bandStrength(power, level, width), channels(temperatureSpectrumColor(10 ** power)), dimness)
      },
    }
  },
} satisfies PaintSetting

/** Hues from the nearest objects to the farthest: red, orange, yellow, green, cyan, blue and violet, all bright against the dark sky. */
const DISTANCE_SPECTRUM = [[1, 0.2, 0.2], [1, 0.55, 0.1], [1, 0.92, 0.15], [0.35, 0.9, 0.3], [0.15, 0.85, 0.95], [0.35, 0.5, 1], [0.75, 0.4, 1]] as const
/** Yellow through coral to blue, from the nearest objects to the farthest. Tuned on simulated protanopia, deuteranopia and tritanopia: colors a quarter of the scale apart stay distinct, all bright against the dark sky. */
const COLOR_BLIND_DISTANCE_SPECTRUM = [[0.85, 1, 0.06], [0.84, 0.82, 0.32], [0.95, 0.55, 0.31], [0.83, 0.36, 0.49], [0.49, 0.51, 0.78], [0.37, 0.7, 1]] as const
const DISTANCE_LABELS = 5
/** The logarithmic scale starts no nearer than 1 ly, so close companions of the origin don't stretch it over empty decades. */
const LOG_DISTANCE_FLOOR_PC = 1 / LIGHT_YEARS_PER_PARSEC
/** The shortest reach the slider leaves, as a share of the legend. */
const MIN_DISTANCE_REACH = 0.02

function distanceTint(progress: number, colorBlindPalette = false): readonly number[] {
  const spectrum: readonly (readonly number[])[] = colorBlindPalette ? COLOR_BLIND_DISTANCE_SPECTRUM : DISTANCE_SPECTRUM
  const at = clamp(progress, 0, 1) * (spectrum.length - 1)
  const index = Math.min(spectrum.length - 2, Math.floor(at))
  return mixChannels(spectrum[index]!, spectrum[index + 1]!, at - index)
}

const distanceReach = (level: number) => Math.max(MIN_DISTANCE_REACH, level)

/** The spectrum up to the reach, darkest beyond it. */
function distanceGradient(level: number, _controls: PaintControls, colorBlindPalette = false): string {
  const reach = distanceReach(level) * 100
  return `linear-gradient(90deg, ${colorStops((progress) => distanceTint(progress, colorBlindPalette), reach)}, ${rgb([gray(0), gray(0), gray(0)])} ${reach.toFixed(2)}%)`
}

const distanceText = (unit: DistanceUnit) => (distancePc: number) =>
  `${(distancePc * (unit === 'ly' ? LIGHT_YEARS_PER_PARSEC : 1)).toLocaleString('en-US', { maximumSignificantDigits: 3 })} ${unit}`

/** Paints objects in the spectrum by their distance from the origin, nearest first, and larger nearer;
 * objects beyond the reach are painted darkest. */
const distanceSetting = {
  id: 'distance' as const, label: 'Distance', gradient: distanceGradient,
  scales: [['Log', 'Logarithmic distance scale'], ['Linear', 'Linear distance scale']],
  level: { initial: 1, label: 'Distance reach' },
  legend: {
    bounds: ['Near', '', '', '', 'Far'], missing: 'a position',
    note: 'Distance from the origin; nearer objects are larger. The slider sets the reach: objects beyond it are painted darkest, so a shorter reach tells nearby distances apart more finely. Log spreads nearby objects wider; Linear keeps equal distance steps.',
  },
  fit(stars: readonly Star[], linear: boolean, { origin, unit, colorBlindPalette }: PaintContext): PaintScale {
    const distance = (star: Star) => originDistance(star, origin)
    const distances = stars.filter((star) => !extended(star)).map(distance)
    const farthest = distances.reduce((max, entry) => Math.max(max, entry), 0)
    const nearest = Math.min(farthest, distances.reduce((min, entry) => entry >= LOG_DISTANCE_FLOOR_PC ? Math.min(min, entry) : min, Infinity))
    const key = (distancePc: number) => linear ? distancePc : Math.log10(Math.max(LOG_DISTANCE_FLOOR_PC, nearest, distancePc))
    const extent = [linear ? 0 : key(nearest), key(farthest)] as const
    const span = extent[1] - extent[0]
    const format = distanceText(unit)
    return {
      bounds: Array.from({ length: DISTANCE_LABELS }, (_, index) => {
        const at = extent[0] + index / (DISTANCE_LABELS - 1) * span
        return format(linear ? at : 10 ** at)
      }),
      histogram: histogram(distances.map(key), extent), missing: 0,
      paint(star, level) {
        if (extended(star)) return {}
        const progress = span > 0 ? clamp((key(distance(star)) - extent[0]) / span, 0, 1) : 0
        const reach = distanceReach(level)
        if (progress > reach) return painted(0)
        const share = progress / reach
        const [red, green, blue] = distanceTint(share, colorBlindPalette)
        // Full brightness keeps every hue legible; the farthest objects within reach stay a quarter of the way up the size scale.
        return { color: new Color().setRGB(red!, green!, blue!, SRGBColorSpace), magnitude: painted(1 - 0.75 * share).magnitude }
      },
    }
  },
} satisfies PaintSetting

/** Lets a setting highlight either end, named low end first. */
const reversible = <Setting extends PaintSetting>(setting: Setting, ends: readonly [string, string]) => ({ ...setting, ends })

export const PAINT_SETTINGS = [
  reversible(keyedSetting('absolute-magnitude', 'Absolute magnitude', 'an absolute magnitude',
    'Rank spreads the visible objects evenly from faintest to brightest; Linear uses the fixed magnitude scale. Objects without an absolute magnitude are painted darkest.',
    [-ABSOLUTE_MAGNITUDE_FAINT, -ABSOLUTE_MAGNITUDE_BRIGHT], (key) => signed(-key, 2),
    (star) => star.absolute_mag !== null && Number.isFinite(star.absolute_mag) ? -star.absolute_mag : null), ['Faintest', 'Brightest']),
  reversible(keyedSetting('mass', 'Mass', 'a mass',
    'Rank spreads the visible objects evenly from lightest to heaviest; Linear uses the fixed logarithmic mass scale. Objects without a mass are painted darkest.',
    MASS_POWERS, solar('M☉'), (star) => logPositive(knownMass(star))), ['Lightest', 'Heaviest']),
  reversible(keyedSetting('bolometric-luminosity', 'Bolometric luminosity', 'a bolometric luminosity',
    'Rank spreads the visible objects evenly from faintest to most luminous; Linear uses the fixed logarithmic luminosity scale. Objects without a bolometric luminosity are painted darkest.',
    LUMINOSITY_POWERS, solar('L☉'), (star) => logPositive(star.luminosity_solar)), ['Faintest', 'Most luminous']),
  distanceSetting,
  reversible(keyedSetting('proper-motion', 'Proper motion', 'a proper motion',
    'Drift across the sky seen from the Sun, from the motion the map gives each object. Rank spreads the visible objects evenly from slowest to fastest; Linear uses the fixed logarithmic scale. Objects without a proper motion are painted darkest.',
    PROPER_MOTION_POWERS, solar('mas/yr'), (star) => logPositive(properMotion(star))), ['Slowest', 'Fastest']),
  radialVelocitySetting,
  reversible(keyedSetting('space-speed', 'Total speed', 'a full space velocity',
    'Speed through space relative to the Local Standard of Rest, the average motion of stars near the Sun. Rank spreads the visible objects evenly from slowest to fastest; Linear uses the fixed logarithmic speed scale. Objects without a full space velocity are painted darkest.',
    SPACE_SPEED_POWERS, solar('km/s'), (star) => logPositive(spaceSpeed(star))), ['Slowest', 'Fastest']),
  motionDirectionSetting,
  // Most visible objects move unlike the selection, so the slider starts sharp enough that only the closest matches stay bright.
  { level: { initial: 0.85, label: 'Moving with selected contrast' }, ...reversible(keyedSetting('co-moving', 'Moving with selected', 'a full space velocity',
    'Difference from the selected object\'s velocity; members of its system or moving group share its motion. Rank spreads the visible objects evenly from most different to most alike; Linear uses the fixed logarithmic scale. Objects without a full space velocity, or all objects when the selection lacks one, are painted darkest.',
    CO_MOVING_POWERS, (key) => `${decimal(-key)} km/s`, (star, context) => { const difference = velocityDifference(star, context); return difference && -Math.log10(difference) }),
  ['Different', 'Co-moving']) },
  reversible(keyedSetting('metallicity', 'Metallicity', 'a metallicity',
    'Rank spreads the visible objects evenly from most metal-poor to most metal-rich; Linear uses the fixed [Fe/H] scale. Objects without a metallicity are painted darkest.',
    METALLICITY_RANGE, (key) => `${signed(key, 2)} dex`,
    (star) => star.metallicity_dex !== null && Number.isFinite(star.metallicity_dex) ? star.metallicity_dex : null), ['Metal-poor', 'Metal-rich']),
  {
    ...keyedSetting('planet-hosts', 'Planet hosts', 'planet archive coverage',
      'Known planet hosts are brighter and larger, more so with more planets; objects without planets or without archive coverage are painted darkest. Paint metallicity as Color and planet hosts as Size to compare them.',
      [0, 2], (key) => key < 1 ? 'No planets' : `${formatNumber(PLANET_COUNT_SCALE ** (key - 1), 0)} planets`,
      ({ known_planets: planets }) => planets == null ? null : planets && 1 + Math.log(planets) / Math.log(PLANET_COUNT_SCALE)),
    fixed: true as const,
  },
  reversible(keyedSetting('radius', 'Radius', 'a radius',
    'Rank spreads the visible objects evenly from smallest to largest; Linear uses the fixed logarithmic radius scale. Objects without a radius are painted darkest.',
    RADIUS_POWERS, solar('R☉'), (star) => logPositive(star.radius_solar)), ['Smallest', 'Largest']),
  reversible(keyedSetting('density', 'Density', 'a mass and radius',
    'Mean density from mass and radius. Rank spreads the visible objects evenly from most tenuous to densest; Linear uses the fixed logarithmic density scale. Objects without a mass or radius are painted darkest.',
    DENSITY_POWERS, (power) => `${Math.abs(power) < 4 ? decimal(power) : scientificPlanetValue(10 ** power, 3)} g/cm³`,
    (star) => {
      const mass = knownMass(star), radius = star.radius_solar
      return mass === null || radius === null ? null : logPositive(SOLAR_DENSITY_G_CM3 * mass / radius ** 3)
    }), ['Most tenuous', 'Densest']),
  reversible(keyedSetting('angular-diameter', 'Angular diameter', 'a radius',
    'How wide each disc looks from the origin, from its radius and distance. Rank spreads the visible objects evenly from smallest to largest; Linear uses the fixed logarithmic scale. Objects without a radius are painted darkest.',
    ANGULAR_DIAMETER_POWERS, solar('mas'), (star, context) => logPositive(angularDiameter(star, context))), ['Smallest', 'Largest']),
  temperatureSetting,
  reversible(keyedSetting('main-sequence-height', 'Main-sequence height', 'a luminosity and a temperature on the sequence',
    'Bolometric magnitudes above or below a main-sequence star of the same temperature, from Mamajek\'s dwarf sequence of 2,320–44,900 K. Giants and unresolved pairs sit above it, subdwarfs and white dwarfs below. Rank spreads the visible objects evenly from lowest to highest; Linear uses the fixed magnitude scale. Objects without a luminosity, or with a temperature outside the sequence, are painted darkest.',
    MAIN_SEQUENCE_POWERS, (power) => `${formatNumber(Math.abs(2.5 * power), 1)} mag ${power < 0 ? 'below' : 'above'}`, mainSequenceHeight), ['Below', 'Above']),
  reversible(keyedSetting('data-gaps', 'Data gaps', 'catalog data',
    `Objects lacking more of ${KNOWN_PROPERTY_COUNT} catalog properties are brighter: spectral type, temperature, mass, radius, luminosity, metallicity, age, absolute magnitude and radial velocity. Rank spreads the visible objects evenly from best to least known; Linear uses the fixed count.`,
    [0, KNOWN_PROPERTY_COUNT], (key) => `${formatNumber(key, 1)} of ${KNOWN_PROPERTY_COUNT} unknown`,
    (star) => KNOWN_FIELDS.filter((field) => (field === 'mass_solar' ? knownMass(star) : star[field]) === null).length + Number(radialVelocityKms(star) === null)), ['Best known', 'Least known']),
] as const

export type PaintSettingId = typeof PAINT_SETTINGS[number]['id']

export function isPaintSettingId(value: unknown): value is PaintSettingId {
  return PAINT_SETTINGS.some((setting) => setting.id === value)
}

export interface FittedPaint {
  painter: StarPainter
  legends: ReadonlyMap<PaintSettingId, PaintLegend>
}

/** The latest scale of each setting by the visible objects it was fitted to, so changing levels, controls or channels does not refit. */
const fittedScales = new WeakMap<readonly Star[], Map<PaintSettingId, { linear: boolean; context: PaintContext; scale: PaintScale }>>()

function fit(setting: typeof PAINT_SETTINGS[number], visible: readonly Star[], linear: boolean, context: PaintContext): PaintScale {
  let scales = fittedScales.get(visible)
  if (!scales) fittedScales.set(visible, scales = new Map())
  const last = scales.get(setting.id)
  if (last?.linear === linear && last.context.origin === context.origin && last.context.selected === context.selected
    && last.context.unit === context.unit && last.context.colorBlindPalette === context.colorBlindPalette) return last.scale
  const scale = setting.fit(visible, 'fixed' in setting || linear, context)
  scales.set(setting.id, { linear, context, scale })
  return scale
}

/** Fits a setting's legend to the visible objects as painting would, for a setting shown without painting. */
export function paintLegend(id: PaintSettingId, visible: readonly Star[], linear: boolean, context = SUN_CONTEXT): PaintLegend {
  return fit(PAINT_SETTINGS.find((setting) => setting.id === id)!, visible, linear, context)
}

/** Combines the enabled settings, keyed to their levels and slider controls and fitted to the visible objects unless linear; null when nothing is painted.
 * Each channel takes the paint of the last setting in display order that claims it; settings claim both channels unless given. */
export function starPainter(
  enabled: ReadonlyMap<PaintSettingId, number>, visible: readonly Star[], linear: ReadonlySet<PaintSettingId> = new Set(), controls: ReadonlyMap<PaintSettingId, PaintControls> = new Map(),
  channels: ReadonlyMap<PaintSettingId, readonly PaintChannel[]> = new Map(), context = SUN_CONTEXT,
): FittedPaint | null {
  const settings = PAINT_SETTINGS.filter((setting) => enabled.has(setting.id)).map((setting) => ({
    id: setting.id, channels: channels.get(setting.id) ?? PAINT_CHANNELS, scale: fit(setting, visible, linear.has(setting.id), context),
  }))
  if (!settings.length) return null
  const [colored, sized] = PAINT_CHANNELS.map((channel) => settings.findLast((setting) => setting.channels.includes(channel)))
  const paint = (star: Star, setting = colored) => setting?.scale.paint(star, enabled.get(setting.id)!, controls.get(setting.id) ?? DEFAULT_PAINT_CONTROLS)
  return {
    painter: (star) => {
      const color = paint(star)
      return { color: color?.color, magnitude: (sized === colored ? color : paint(star, sized))?.magnitude }
    },
    legends: new Map(settings.map(({ id, scale }) => [id, scale])),
  }
}
