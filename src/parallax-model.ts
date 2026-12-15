import { LIGHT_YEARS_PER_PARSEC, starDisplayColor } from './astronomy'
import { STELLAR_OBJECT_TYPES, type Star } from './catalog-model'

/** The jump between two photos half a year apart is twice the parallax. Angles are in milliarcseconds. */
export const jumpOf = (lightYears: number) => 2000 * LIGHT_YEARS_PER_PARSEC / lightYears
/** The same formula backwards: the distance that makes a star jump this far. */
export const distanceOf = jumpOf

export interface ParallaxStar {
  id: string
  name: string
  parallaxMas: number
  /** The catalog's 1σ error, when its distance comes from this parallax. */
  errorMas: number | null
  ra: number
  dec: number
  color: string
  radiusSolar: number | null
  magnitude: number | null
  /** Seen by radio telescopes only. */
  pulsar?: boolean
}

/** From an easy jump to one too small to measure by hand. The values repeat the catalogs’ so the tool need not load them; a test compares both. */
export const PARALLAX_STARS: readonly (ParallaxStar & { catalog: string })[] = [
  { catalog: 'nearest-100', id: 'sirius-a', name: 'Sirius', parallaxMas: 380.6693, errorMas: 0.0284, ra: 101.287, dec: -16.716, color: '#cfe2ff', radiusSolar: 1.7144, magnitude: -1.47 },
  { catalog: 'nearest-100', id: 'proxima-centauri', name: 'Proxima Centauri', parallaxMas: 768.0851, errorMas: 0.0102, ra: 217.392, dec: -62.676, color: '#ffb08a', radiusSolar: 0.1504, magnitude: 11.1 },
  { catalog: 'nearest-1000', id: 'cns5-4607', name: 'Vega', parallaxMas: 130.23, errorMas: 0.36, ra: 279.235, dec: 38.784, color: '#dfe9ff', radiusSolar: 2.7095, magnitude: 0.03 },
  { catalog: 'western-constellation-stars', id: 'hip-21421', name: 'Aldebaran', parallaxMas: 48.94, errorMas: 0.77, ra: 68.98, dec: 16.509, color: '#ffc58f', radiusSolar: 44.2, magnitude: 0.86 },
  { catalog: 'western-constellation-stars', id: 'hip-27989', name: 'Betelgeuse', parallaxMas: 6.55, errorMas: 0.83, ra: 88.793, dec: 7.407, color: '#ffb27d', radiusSolar: 674.7501, magnitude: 0.42 },
]

/** The selected object as the tool measures it, or why it cannot. Its details must be loaded. */
export function parallaxSubject(star: Star): ParallaxStar | string {
  const parsecs = Math.hypot(star.x_pc, star.y_pc, star.z_pc)
  if (!parsecs) return 'The Sun is home: Earth circles it, so it has no yearly jump to measure.'
  if (star.type === 'galaxy') return `${star.name} is a galaxy. Its jump is far too small to see in two photos. Limits shows how galaxies are measured.`
  if (star.type.endsWith('cluster')) return `${star.name} is a star cluster. Astronomers measure its stars one by one and take the average.`
  if (star.type === 'black_hole' || star.type === 'neutron_star') return `${star.name} gives off hardly any visible light. Astronomers measure a companion star or its radio light instead.`
  if (star.type !== 'pulsar' && !STELLAR_OBJECT_TYPES.some((type) => type === star.type)) return `${star.name} is a cloud, with no sharp point to measure. Astronomers measure stars inside or around it.`
  const raw = star.raw_astrometry, position = raw ?? star.sky_position
  const parallaxMas = 1000 / parsecs
  return {
    id: star.id, name: star.name, parallaxMas,
    // A distance adopted from another method has its own error, which this one does not describe.
    errorMas: raw?.parallax_error_mas && Math.abs(raw.parallax_mas / parallaxMas - 1) < 0.02 ? raw.parallax_error_mas : null,
    ra: position?.ra_deg ?? 0, dec: position?.dec_deg ?? 0, color: starDisplayColor(star).getStyle(),
    radiusSolar: star.radius_solar, magnitude: star.apparent_mag ?? null, pulsar: star.type === 'pulsar',
  }
}

const ORBIT_IN_SOLAR_RADII = 215.032
/**
 * A star’s width compared with Earth’s orbit. Its disc and its jump shrink alike with distance,
 * so this is also how wide the disc looks compared with the jump, from anywhere.
 */
export const widthInOrbits = ({ radiusSolar }: Pick<ParallaxStar, 'radiusSolar'>) => (radiusSolar ?? 0) / ORBIT_IN_SOLAR_RADII

export const TELESCOPES = [['ground', 'Ground'], ['hipparcos', 'Hipparcos'], ['gaia', 'Gaia'], ['radio', 'Radio']] as const
export type TelescopeId = typeof TELESCOPES[number][0]

/** Gaia’s typical parallax error in its fourth data release, from its published performance formula. */
export function gaiaError(magnitude: number): number {
  // The brightest stars need a special mode, whose errors are mostly between 0.2 and 1 mas.
  if (magnitude < 2) return 0.5
  const faintness = Math.max(10 ** (0.4 * (13 - 15)), 10 ** (0.4 * (magnitude - 15)))
  return 0.749 * Math.sqrt(40 + 800 * faintness + 30 * faintness ** 2) / 1000
}

/** Giants boil: their light’s middle wanders by 4 to 13% of their radius in simulations. The low end matches the catalog’s errors. */
const wander = (star: ParallaxStar) => (star.radiusSolar ?? 0) >= 100 ? 0.04 * widthInOrbits(star) * star.parallaxMas : 0

/** The typical parallax error of a telescope for this star, or null when it cannot see it. Simplified. */
export function telescopeError(star: ParallaxStar, telescope: TelescopeId): number | null {
  const { magnitude, pulsar, radiusSolar } = star
  let error: number | null
  if (telescope === 'radio') error = pulsar || (radiusSolar ?? 0) >= 100 ? 0.05 : null
  else if (pulsar) error = null
  else if (telescope === 'ground') error = 10
  else if (telescope === 'hipparcos') error = magnitude !== null && magnitude < 12 ? 1 : null
  else error = magnitude === null ? star.errorMas ?? 0.1 : magnitude < 20.7 ? gaiaError(magnitude) : null
  return error === null ? null : Math.hypot(error, wander(star))
}
export const isGiantProblem = (star: ParallaxStar) => wander(star) > 0

/** How far away a 1 euro coin (23.25 mm) looks as wide as this angle. */
export const coinDistanceKm = (mas: number) => 0.02325 / (mas * Math.PI / (180 * 3_600_000)) / 1000

/** How long something on the Moon is that looks this wide from Earth. One milliarcsecond is 1.86 m, the height of a person. */
export const metersOnMoon = (mas: number) => 384_400_000 * mas * Math.PI / (180 * 3_600_000)

/** Familiar things by length in meters, to picture a jump as if it lay on the Moon. */
export const LANDMARKS = [
  ['coin', 0.023, 'a 1 euro coin'], ['phone', 0.15, 'a smartphone'], ['person', 1.86, 'a person'], ['car', 4.5, 'a car'], ['bus', 12, 'a bus'], ['court', 23.77, 'a tennis court'],
  ['jet', 71, 'a jumbo jet'], ['pitch', 105, 'a football pitch'], ['ship', 350, 'a large cruise ship'], ['bridge', 2737, 'the Golden Gate Bridge'],
] as const
export type Landmark = typeof LANDMARKS[number]
/** The thing closest in length. */
export const landmarkFor = (meters: number): Landmark => LANDMARKS.reduce((best, next) => Math.abs(Math.log(next[1] / meters)) < Math.abs(Math.log(best[1] / meters)) ? next : best)

/** The two months when Earth stands farthest to either side of the line to the star. */
export function photoMonths({ ra, dec }: Pick<ParallaxStar, 'ra' | 'dec'>): [string, string] {
  const radians = Math.PI / 180, tilt = 23.439 * radians
  const longitude = Math.atan2(Math.sin(ra * radians) * Math.cos(tilt) + Math.tan(dec * radians) * Math.sin(tilt), Math.cos(ra * radians)) / radians
  const month = (sun: number) => new Date(Date.UTC(2026, 2, 20) + (sun + 720) % 360 / 360 * 365.25 * 86_400_000).toLocaleString('en', { month: 'long', timeZone: 'UTC' })
  return [month(longitude - 90), month(longitude + 90)]
}

/** The distance you would work out when the backdrop jumps as well and hides part of the star’s jump. */
export const distanceAgainst = (starLy: number, backdropLy: number) => distanceOf(jumpOf(starLy) - jumpOf(backdropLy))

/** Betelgeuse’s jump, and how finely a star must be placed to measure it well. */
export const FAR_JUMP = 2 * PARALLAX_STARS[4]!.parallaxMas
export const PLACING_GOAL = FAR_JUMP / 10

export interface Observation {
  space: boolean
  /** Bits of light collected per visit. */
  light: number
  visits: number
  betelgeuse: boolean
}

/**
 * How finely the middle of a star’s image can be placed, simplified and step by step: a blur, narrowed by the light
 * collected, then averaged over the visits. Full settings end at Gaia’s 0.01 mas for a steady star, and at the
 * catalog’s uncertainty (twice 0.83 mas, for the whole jump) for Betelgeuse.
 */
export function placingSteps({ space, light, visits, betelgeuse }: Observation) {
  // Air also makes the star wander, whatever the light.
  const spread = space ? 42 : 425, photo = Math.hypot(spread / Math.sqrt(light), space ? 0 : 15)
  return { spread, blur: space ? 100 : 1000, photo, averaged: Math.hypot(photo / Math.sqrt(visits), 0.0087), total: Math.hypot(photo / Math.sqrt(visits), betelgeuse ? 1.66 : 0.0087) }
}

/** The true power of a pulsing star in Suns, from its rhythm: the Leavitt law, set by the parallaxes of nearby Cepheids. */
const cepheidMagnitude = (days: number) => -2.43 * (Math.log10(days) - 1) - 4.05
export const cepheidPower = (days: number) => 10 ** (0.4 * (4.83 - cepheidMagnitude(days)))
/** The distance at which a star of that power looks this bright. */
export const cepheidDistance = (days: number, magnitude: number) => 10 ** ((magnitude - cepheidMagnitude(days) + 5) / 5) * LIGHT_YEARS_PER_PARSEC
