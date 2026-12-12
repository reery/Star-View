import tracks from './data/star-builder-tracks.json'
import { SOLAR_TEMPERATURE_K } from './temperature-properties'

export const MIN_MASS = 0.1
export const MAX_MASS = 100
export const SOLAR_Z = 0.02 // Tout et al. reference, retained across the whole slider.
export const MAX_Z = 0.06
const FIT_LIMIT = 0.03

/** Single stars at the onset of core hydrogen burning. Mass in M☉, Z by mass (0.0001–0.06).
 * Evaluate the metallicity polynomials once for the whole sequence in the HR diagram. */
export function mainSequence(metallicity: number) {
  if (metallicity > MAX_Z || metallicity < 0.0001) throw new RangeError('Metallicity outside the Star builder grid')
  if (metallicity > FIT_LIMIT) return metalRichSequence(metallicity)
  return fittedSequence(metallicity)
}

function fittedSequence(metallicity: number) {
  const z = Math.log10(metallicity / SOLAR_Z)
  const fit = (a: number, b: number, c: number, d: number, e = 0) => a + z * (b + z * (c + z * (d + z * e)))

  // Tout et al. (1996), equations 1–4 and Tables 1–2. https://doi.org/10.1093/mnras/281.1.257
  const alpha = fit(0.39704170, -0.32913574, 0.34776688, 0.37470851, 0.09011915)
  const beta = fit(8.52762600, -24.41225973, 56.43597107, 37.06152575, 5.45624060)
  const gamma = fit(0.00025546, -0.00123461, -0.00023246, 0.00045519, 0.00016176)
  const delta = fit(5.43288900, -8.62157806, 13.44202049, 14.51584135, 3.39793084)
  const epsilon = fit(5.56357900, -10.32345224, 19.44322980, 18.97361347, 4.16903097)
  const zeta = fit(0.78866060, -2.90870942, 6.54713531, 4.05606657, 0.53287322)
  const eta = fit(0.00586685, -0.01704237, 0.03872348, 0.02570041, 0.00383376)
  const theta = fit(1.71535900, 0.62246212, -0.92557761, -1.16996966, -0.30631491)
  const iota = fit(6.59778800, -0.42450044, -12.13339427, -10.73509484, -2.51487077)
  const kappa = fit(10.08855000, -7.11727086, -31.67119479, -24.24848322, -5.33608972)
  const lambda = fit(1.01249500, 0.32699690, -0.00923418, -0.03876858, -0.00412750)
  const mu = fit(0.07490166, 0.02410413, 0.07233664, 0.03040467, 0.00197741)
  const nu = 0.01077422
  const xi = fit(3.08223400, 0.94472050, -2.15200882, -2.49219496, -0.63848738)
  const omicron = fit(17.84778000, -7.45345690, -48.96066856, -40.05386135, -9.09331816)
  const pi = fit(0.00022582, -0.00186899, 0.00388783, 0.00142402, -0.00007671)

  function star(m: number) {
    const luminosity = (alpha * m ** 5.5 + beta * m ** 11)
      / (gamma + m ** 3 + delta * m ** 5 + epsilon * m ** 7 + zeta * m ** 8 + eta * m ** 9.5)
    const radius = (theta * m ** 2.5 + iota * m ** 6.5 + kappa * m ** 11 + lambda * m ** 19 + mu * m ** 19.5)
      / (nu + xi * m ** 2 + omicron * m ** 8.5 + m ** 18.5 + pi * m ** 19.5)
    const temperature = SOLAR_TEMPERATURE_K * (luminosity / radius ** 2) ** 0.25
    return { luminosity, radius, temperature }
  }

  // Hurley, Pols & Tout (2000), equations 4–7, Appendix A. https://arxiv.org/abs/astro-ph/0001295
  const a1 = fit(1593.890, 2053.038, 1231.226, 232.7785)
  const a2 = fit(2706.708, 1483.131, 577.2723, 74.11230)
  const a3 = fit(146.6143, -104.8442, -67.95374, -13.91127)
  const a4 = fit(0.04141960, 0.04564888, 0.02958542, 0.005571483)
  const a6 = fit(19.49814, 1.758178, -6.008212, -4.470533)
  const a8 = fit(0.05212154, 0.03166411, -0.002750074, -0.002271549)
  const a9 = fit(1.312179, -0.3294936, 0.09231860, 0.02610989)
  const hookFloor = Math.max(0.95, Math.min(0.95 - 0.03 * (z + 0.30103), 0.99))

  function lifetimeMyr(m: number): number {
    const giantBranch = (a1 + a2 * m ** 4 + a3 * m ** 5.5 + m ** 7) / (a4 * m ** 2 + 0.3426349 * m ** 7)
    const hook = 1 - 0.01 * Math.max(a6 / m ** 4.903830, a8 + a9 / m ** 0.8073972)
    return giantBranch * Math.max(hook, hookFloor)
  }
  return { star, lifetimeMyr }
}

// PARSEC v1.2S, extracted by scripts/extract-star-builder-tracks.py.
// Each row holds initial mass, log10 L/L☉, log10 Teff/K and log10 lifetime/Myr.
// The mass grids differ slightly. Interpolate each in log mass before mixing in Z.
function trackAt(grid: typeof tracks[number], mass: number) {
  let lo = 0, hi = grid.length - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (grid[mid]![0]! <= mass) lo = mid
    else hi = mid
  }
  const a = grid[lo]!, b = grid[hi]!
  const t = Math.log(mass / a[0]!) / Math.log(b[0]! / a[0]!)
  return (column: 1 | 2 | 3) => a[column]! + t * (b[column]! - a[column]!)
}

function metalRichSequence(z: number) {
  // Join the existing fit at its endpoint. Never evaluate its polynomials above 3%.
  const fit = z < 0.04 ? fittedSequence(FIT_LIMIT) : undefined
  const t = fit ? (z - FIT_LIMIT) / (0.04 - FIT_LIMIT) : (z - 0.04) / (MAX_Z - 0.04)
  const mix = (a: number, b: number) => 10 ** (a + t * (b - a))
  function star(m: number) {
    const from = fit?.star(m)
    const lower = from ? undefined : trackAt(tracks[0]!, m)
    const upper = trackAt(tracks[fit ? 0 : 1]!, m)
    const luminosity = mix(from ? Math.log10(from.luminosity) : lower!(1), upper(1))
    const temperature = mix(from ? Math.log10(from.temperature) : lower!(2), upper(2))
    const radius = Math.sqrt(luminosity) * (SOLAR_TEMPERATURE_K / temperature) ** 2
    return { luminosity, temperature, radius }
  }
  function lifetimeMyr(m: number) {
    // At smaller masses the tracks end before hydrogen exhaustion.
    if (m < 0.75) return null
    const lower = fit ? Math.log10(fit.lifetimeMyr(m)) : trackAt(tracks[0]!, m)(3)
    return mix(lower, trackAt(tracks[fit ? 0 : 1]!, m)(3))
  }
  return { star, lifetimeMyr }
}
