import type { Star } from './catalog-model'

export const spectralClasses = ['O', 'B', 'A', 'F', 'G', 'K', 'M'] as const
export const luminosityRows = [
  ['Ia+', 'Hypergiants'], ['Ia', 'Luminous supergiants'], ['Ib', 'Supergiants'],
  ['II', 'Bright giants'], ['III', 'Giants'], ['IV', 'Subgiants'],
  ['V', 'Main sequence'], ['VI', 'Subdwarfs'],
] as const
const classPositions: Record<string, number> = { 'IA+': 0, IA: 1, IAB: 1.5, IB: 2, I: 1.5, II: 3, III: 4, IV: 5, V: 6, VI: 7 }
const LUMINOSITY = '(Iab|Ia\\+?|Ib|III|II|IV|VI|V|I)'
const MK_TYPE = new RegExp(`^([OBAFGKM])(\\d(?:\\.\\d+)?)[?:\\s-]*\\(?\\s*${LUMINOSITY}(?:[-/]${LUMINOSITY})?(?=$|[^IV])`, 'i')
export interface MkPoint { spectralClass: string; subtype: number; luminosityClass: string; x: number; y: number }

// MK is a classification from spectra, not a conversion from H–R coordinates.
// Morgan, Abt & Tapscott (1978), terminology and autonomous standard grid:
// https://ned.ipac.caltech.edu/level5/March02/Morgan/Morgan1.html
export function mkPoint(star: Pick<Star, 'type' | 'spectral_type'>): MkPoint | null {
  if (star.type !== 'star') return null
  if (/[+/-]\s*[OBAFGKM]\d/i.test(star.spectral_type ?? '')) return null
  // Am notation (e.g. A0mA1Va): place the star by its metallic-line type, as for Sirius A's usual A1V.
  const spectralType = star.spectral_type?.trim()
    .replace(/^k[OBAFGKM]\d(?:\.\d+)?h([OBAFGKM]\d(?:\.\d+)?)(?:m[OBAFGKM]\d(?:\.\d+)?)?/i, '$1')
    .replace(/^[OBAFGKM]\d(?:\.\d+)?m([OBAFGKM]\d(?:\.\d+)?)/i, '$1')
  const spectral = spectralType?.replace(/^([OBAFGKM]\d(?:\.\d+)?)m(?=[IV])/i, '$1').match(MK_TYPE)
  if (!spectral) return null
  const spectralClass = spectral[1]!.toUpperCase()
  const subtype = Number(spectral[2])
  if (!Number.isFinite(subtype) || subtype < 0 || subtype >= 10) return null
  const canonicalClass = (value: string) => value.toUpperCase().replace('IAB', 'Iab').replace('IA', 'Ia').replace('IB', 'Ib')
  const firstClass = canonicalClass(spectral[3]!)
  const secondClass = spectral[4] ? canonicalClass(spectral[4]) : null
  const row = classPositions[firstClass.toUpperCase()]!
  const lastRow = secondClass ? classPositions[secondClass.toUpperCase()]! : row
  return {
    spectralClass, subtype, luminosityClass: secondClass ? `${firstClass}–${secondClass}` : firstClass,
    x: (spectralClasses.indexOf(spectralClass as typeof spectralClasses[number]) + subtype / 10) / spectralClasses.length,
    y: ((row + lastRow) / 2 + 0.5) / luminosityRows.length,
  }
}

// White-dwarf D families describe spectra, not M-K luminosity classes.
// McCook–Sion catalog: https://heasarc.gsfc.nasa.gov/W3Browse/all/mcksion.html
export const whiteDwarfFamilies = [
  ['DA', 'Hydrogen lines'], ['DB', 'Neutral helium lines'], ['DC', 'Featureless spectrum'],
  ['DO', 'Ionized helium lines'], ['DQ', 'Carbon features'], ['DZ', 'Metal lines'],
  ['DX', 'Peculiar or unclassifiable spectrum'],
] as const

/** McCook–Sion temperature index: the number in DA2 is 50,400 K divided by the temperature. */
export const whiteDwarfIndexTemperature = (index: number) => 50_400 / index

export interface WhiteDwarfClassification { family: string; spectralType: string; description: string; temperatureIndex: number | null }

export function whiteDwarfClassification(star: Pick<Star, 'type' | 'spectral_type'>): WhiteDwarfClassification | null {
  if (star.type !== 'white_dwarf') return null
  const spectralType = star.spectral_type?.trim()
  const classification = spectralType?.match(/^D([ABCOQZX])[ABCOQZXHPEV]*(\d+(?:\.\d+)?)?(?:[?:]|pec)?$/i)
  if (!classification || !spectralType) return null
  const family = `D${classification[1]!.toUpperCase()}`
  const description = whiteDwarfFamilies.find(([type]) => type === family)![1]
  const index = classification[2] ? Number(classification[2]) : null
  return { family, spectralType, description, temperatureIndex: index && index > 0 ? index : null }
}

/** Catalog temperature, or else the one implied by the type's temperature index. */
export function whiteDwarfDiagramTemperature(star: Pick<Star, 'type' | 'spectral_type' | 'temperature_k'>): { temperature: number; fromIndex: boolean } | null {
  if (star.type !== 'white_dwarf') return null
  if (star.temperature_k !== null && Number.isFinite(star.temperature_k) && star.temperature_k > 0) return { temperature: star.temperature_k, fromIndex: false }
  const index = whiteDwarfClassification(star)?.temperatureIndex
  return index ? { temperature: whiteDwarfIndexTemperature(index), fromIndex: true } : null
}
