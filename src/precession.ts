import { Vector3 } from 'three'

/**
 * Long-term precession of Vondrák, Capitaine & Wallace (2011, A&A 534, A22; corrigendum 2012, A&A 541, C1),
 * as in ERFA's ltpequ and ltpecl. It matches IAU 2006 near J2000, stays within a few arcseconds over
 * historical times and within a fraction of a degree at ±200,000 years, beyond which it is not valid.
 */
export const PRECESSION_YEAR_LIMIT = 200_000

const ARCSEC = Math.PI / 648_000
const J2000_OBLIQUITY = 84381.406 * ARCSEC
// Period in centuries, then the cosine and sine terms of the two pole coordinates, in arcseconds.
const EQUATOR_TERMS = [
  [256.75, -819.940624, 75004.344875, 81491.287984, 1558.515853],
  [708.15, -8444.676815, 624.033993, 787.163481, 7774.939698],
  [274.20, 2600.009459, 1251.136893, 1251.296102, -2219.534038],
  [241.45, 2755.175630, -1102.212834, -1257.950837, -2523.969396],
  [2309.00, -167.659835, -2660.664980, -2966.799730, 247.850422],
  [492.20, 871.855056, 699.291817, 639.744522, -846.485643],
  [396.10, 44.769698, 153.167220, 131.600209, -1393.124055],
  [288.90, -512.313065, -950.865637, -445.040117, 368.526116],
  [231.10, -819.415595, 499.754645, 584.522874, 749.045012],
  [1610.00, -538.071099, -145.188210, -89.756563, 444.704518],
  [620.00, -189.793622, 558.116553, 524.429630, 235.934465],
  [157.87, -402.922932, -23.923029, -13.549067, 374.049623],
  [220.30, 179.516345, -165.405086, -210.157124, -171.330180],
  [1200.00, -9.814756, 9.344131, -44.919798, -22.899655],
] as const
const EQUATOR_POLYNOMIALS = [[5453.282155, 0.4252841, -0.00037173, -0.000000152], [-73750.930350, -0.7675452, -0.00018725, 0.000000231]] as const
const ECLIPTIC_TERMS = [
  [708.15, -5486.751211, -684.661560, 667.666730, -5523.863691],
  [2309.00, -17.127623, 2446.283880, -2354.886252, -549.747450],
  [1620.00, -617.517403, 399.671049, -428.152441, -310.998056],
  [492.20, 413.442940, -356.652376, 376.202861, 421.535876],
  [1183.00, 78.614193, -186.387003, 184.778874, -36.776172],
  [622.00, -180.732815, -316.800070, 335.321713, -145.278396],
  [882.00, -87.676083, 198.296701, -185.138669, -34.744450],
  [547.00, 46.140315, 101.135679, -120.972830, 22.885731],
] as const
const ECLIPTIC_POLYNOMIALS = [[5851.607687, -0.1189000, -0.00028913, 0.000000101], [-1600.886300, 1.1689818, -0.00000020, -0.000000437]] as const

function poleCoordinates(centuries: number, terms: readonly (readonly number[])[], polynomials: readonly (readonly number[])[]): [number, number] {
  let first = 0, second = 0
  for (const [period, cosFirst, cosSecond, sinFirst, sinSecond] of terms) {
    const angle = 2 * Math.PI * centuries / period!
    first += Math.cos(angle) * cosFirst! + Math.sin(angle) * sinFirst!
    second += Math.cos(angle) * cosSecond! + Math.sin(angle) * sinSecond!
  }
  for (let power = 0; power < 4; power++) {
    first += polynomials[0]![power]! * centuries ** power
    second += polynomials[1]![power]! * centuries ** power
  }
  return [first * ARCSEC, second * ARCSEC]
}

export interface PrecessionAxes {
  /** Mean celestial pole of the epoch. */
  pole: Vector3
  /** Mean equinox of the epoch. */
  equinox: Vector3
  /** Ecliptic pole of the epoch. */
  ecliptic: Vector3
}

/** Earth's mean equator and ecliptic at a Julian epoch, as unit vectors on the J2000 mean equatorial axes. */
export function precessionAxes(epoch: number): PrecessionAxes {
  const centuries = (epoch - 2000) / 100
  const [x, y] = poleCoordinates(centuries, EQUATOR_TERMS, EQUATOR_POLYNOMIALS)
  const pole = new Vector3(x, y, Math.sqrt(Math.max(0, 1 - x * x - y * y)))
  const [p, q] = poleCoordinates(centuries, ECLIPTIC_TERMS, ECLIPTIC_POLYNOMIALS)
  const w = Math.sqrt(Math.max(0, 1 - p * p - q * q))
  const ecliptic = new Vector3(p, -q * Math.cos(J2000_OBLIQUITY) - w * Math.sin(J2000_OBLIQUITY), -q * Math.sin(J2000_OBLIQUITY) + w * Math.cos(J2000_OBLIQUITY))
  return { pole, equinox: pole.clone().cross(ecliptic).normalize(), ecliptic }
}

/** The Julian epoch of an instant, in years. */
export function julianEpoch(date: Date): number {
  return 2000 + (date.getTime() - Date.UTC(2000, 0, 1, 12)) / (365.25 * 86_400_000)
}
