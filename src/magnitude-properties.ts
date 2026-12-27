import { Binoculars, Building2, Eye, Telescope, type IconNode } from 'lucide'
import { catalogSourceFor } from './catalog-source'
import type { Star } from './catalog-model'
import type { WavelengthBandId } from './wavelength-vision'

export const NAKED_EYE_MAGNITUDE = 6
// Representative stellar limits, rather than averages across unlike instruments.
// Bortle's original scale: class 9 inner city +4 or less; class 8 city +4.5 at best.
// https://skyandtelescope.org/astronomy-resources/light-pollution-and-astronomy-the-bortle-dark-sky-scale/
// Celestron's visual limits span sky conditions and apertures; ESO's FORS V-band
// direct-imaging table reaches about +27 with a large telescope and long exposure.
export const MAGNITUDE_VISIBILITY_GUIDES = [
  { id: 'city', name: 'City sky', limit: 4.5, fadeStart: 4, detail: 'Naked eye: inner-city limit +4 or less (Bortle 9); city limit +4.5 at best (Bortle 8).', icon: Building2 },
  { id: 'eye', name: 'Naked eye', limit: NAKED_EYE_MAGNITUDE, fadeStart: 4, detail: 'Dark skies and dark-adapted eyesight.', icon: Eye },
  { id: 'binoculars', name: 'Binoculars', limit: 10, fadeStart: 8, detail: 'Typical 40–50 mm binoculars; sky conditions matter.', icon: Binoculars },
  { id: 'telescope', name: 'Telescope', limit: 13, fadeStart: 11, detail: 'Typical 100–150 mm amateur telescope under good skies.', icon: Telescope },
  { id: 'observatory', name: 'Observatory', limit: 27, fadeStart: 25, detail: 'Long-exposure camera imaging with a large professional telescope.', icon: [
    ['path', { d: 'M4 12a8 8 0 0 1 16 0M3 12h18v8H3zM2 20h20M12 4v8M15 4.6V12' }],
    ['path', { d: 'M10 20v-4h4v4' }],
  ] as IconNode },
] as const

// Apparent magnitudes outside V, in wavelength order. Most stars have only V and K; Eta Carinae's Johnson colors span U to M.
// The Sun's apparent and absolute Vega magnitudes: Willmer 2018, ApJS 236, 47, Table 3 (about 0.02 mag; 3–5% in the mid infrared).
// There is no solar Johnson R or I; Willmer lists only Cousins R and I, a different filter pair.
// Survey limits: 2MASS 10σ point-source detection levels, Skrutskie et al. 2006, AJ 131, 1163.
export const SOLAR_MAGNITUDE_REFERENCE = 'Willmer 2018, ApJS 236, 47, Table 3'
export const MAGNITUDE_BANDS = [
  { id: 'U', label: 'U', light: 'ultraviolet light at 0.36 µm', sun: -25.97, sunAbsolute: 5.61, sunFilter: 'Johnson U' },
  { id: 'B', label: 'B', light: 'blue light at 0.44 µm', sun: -26.13, sunAbsolute: 5.44, sunFilter: 'Johnson B' },
  { id: 'V', label: 'V', light: 'visible light at 0.55 µm' },
  { id: 'R', label: 'R', light: 'red light at 0.7 µm' },
  { id: 'I', label: 'I', light: 'near-infrared light at 0.9 µm' },
  { id: 'J', label: 'J', light: 'near-infrared light at 1.2 µm', sun: -27.90, sunAbsolute: 3.67, sunFilter: '2MASS J', survey: { name: '2MASS', limit: 15.8 } },
  { id: 'H', label: 'H', light: 'near-infrared light at 1.6 µm', sun: -28.25, sunAbsolute: 3.32, sunFilter: '2MASS H', survey: { name: '2MASS', limit: 15.1 } },
  { id: 'K', label: 'K', light: 'near-infrared light at 2.2 µm', sun: -28.30, sunAbsolute: 3.27, sunFilter: '2MASS Ks', survey: { name: '2MASS', limit: 14.3 } },
  { id: 'L', label: 'L', light: 'infrared light at 3.5 µm', sun: -28.31, sunAbsolute: 3.26, sunFilter: 'Bessell & Brett L' },
  { id: 'W2', label: 'W2', light: 'infrared light at 4.6 µm', sun: -28.29, sunAbsolute: 3.28, sunFilter: 'WISE W2' },
  { id: 'M', label: 'M', light: 'infrared light at 4.7 µm', sun: -28.28, sunAbsolute: 3.29, sunFilter: 'Bessell & Brett M' },
  { id: '60', label: '60 µm', light: 'far-infrared light at 60 µm', sun: -28.29, sunAbsolute: 3.28, sunFilter: 'IRAS 60 µm' },
] as const
export type MagnitudeBand = typeof MAGNITUDE_BANDS[number]
export type MagnitudeBandId = MagnitudeBand['id']
export const magnitudeBand = (id: string | undefined): MagnitudeBand | undefined => MAGNITUDE_BANDS.find((band) => band.id === id)
/** The magnitude band of the map's measured values in a wavelength band. */
export const WAVELENGTH_MAGNITUDE_BANDS: Partial<Record<WavelengthBandId, MagnitudeBandId>> = {
  ultraviolet: 'U', visible: 'V', 'near-infrared': 'K', 'far-infrared': '60',
}

/** The Sun's apparent or absolute magnitude in a band other than V, with its filter and source. */
export function solarBandMagnitude(id: MagnitudeBandId, absolute = false): { value: number; title: string } | null {
  const band = magnitudeBand(id)
  return band && 'sun' in band ? { value: absolute ? band.sunAbsolute : band.sun, title: `${band.sunFilter}, Vega system. ${SOLAR_MAGNITUDE_REFERENCE}.` } : null
}

export const finiteMagnitude = (value: number | null | undefined): value is number => typeof value === 'number' && Number.isFinite(value)

/** The integrated magnitude of a star cluster or galaxy; the component's own magnitude, otherwise the unresolved system value, with the scope that marks it as combined light. */
export function magnitudeValue(star: Star, field: 'absolute_mag' | 'apparent_mag'): { value: number; scope?: string; title?: string } | null {
  if (star.cluster) {
    const kind = field === 'absolute_mag' ? 'absolute' : 'apparent'
    const value = star.cluster[`${kind}_v`]
    return finiteMagnitude(value) ? { value, title: star.cluster[`${kind}_v_source`]?.label } : null
  }
  if (star.galaxy) {
    const { apparent_v: apparent, population } = star.galaxy
    if (field === 'apparent_mag') return apparent ? { value: apparent.value, title: apparent.source.label } : null
    return population ? { value: population.absolute_v, title: population.source.label } : null
  }
  const own = star[field]
  if (finiteMagnitude(own)) return { value: own }
  const unresolved = field === 'apparent_mag' ? star.unresolved_photometry : undefined
  if (unresolved && finiteMagnitude(unresolved.magnitude_v)) return { value: unresolved.magnitude_v, scope: unresolved.scope }
  const source = catalogSourceFor(star, field)
  const value = source?.record[field]
  return source && finiteMagnitude(value) ? { value, scope: source.scope } : null
}

/** Measured map-band values load later; their Specs rows open the card on their own. */
export function magnitudeCardAvailable(star: Star): boolean {
  return magnitudeValue(star, 'absolute_mag') !== null || magnitudeValue(star, 'apparent_mag') !== null
    || magnitudeBand(star.stellar_observations?.infrared_photometry?.band) !== undefined
}

