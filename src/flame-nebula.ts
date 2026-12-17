import { Vector3 } from 'three'
import type { WavelengthBandId } from './wavelength-vision'

export const FLAME_ID = 'sh-2-277'
export const FLAME_DUST_COUNT = 4096
// Tangent plane in pc, centered on B33 (05 41 01, −02 27 12), with +y toward
// the illuminating star. Registered against Alnitak and HD 37903 at 403 pc.
// The card uses (depth, Galactic north, −east). Depth is illustrative.
const sin = -0.617
const cos = -0.787
export const flameRoll = Math.atan2(sin, cos)
export function flamePosition(x: number, y: number, depth: number) {
  return new Vector3(depth, -3.84 + sin * x + cos * y, -2.19 + cos * x - sin * y)
}

// Orbit about the two bright regions rather than the offset Sharpless position.
export const flameCenter = flamePosition(-1.78, 0.49, 0)

// Tapered spines (x, y, radius). The tilted neck curls back into the shadow
// beneath the muzzle. Separate forks cross the blister in front of NGC 2024.
// Optical morphology: the Sh 2-277 Info wide field and ESA/Hubble heic0105a.
type Spine = [number, number, number][]
const horse: Spine = [
  [-0.48, -0.83, 0.45], [-0.19, -0.53, 0.34], [0.025, -0.35, 0.158],
  [0.125, -0.14, 0.093], [0.111, 0.02, 0.097], [-0.014, 0.104, 0.101],
  [-0.083, 0.047, 0.092], [-0.18, 0.015, 0.054], [-0.219, 0.034, 0.043],
]
const lanes: Spine[] = [
  [[-5.39, -0.27, 0.025], [-4.78, -0.39, 0.055], [-4.42, -0.56, 0.09], [-4.1, -0.7, 0.19], [-3.38, -0.83, 0.09]],
  [[-4.1, -0.68, 0.11], [-4.26, -0.42, 0.05], [-4.7, 0.06, 0.012]],
  [[-3.98, -0.69, 0.077], [-4.21, -1.08, 0.06], [-4.55, -1.34, 0.024], [-4.78, -1.45, 0.012]],
  [[-4.19, -1.07, 0.04], [-4.39, -1.4, 0.029], [-4.43, -1.72, 0.013]],
  [[-3.74, -0.78, 0.06], [-3.65, -0.42, 0.037], [-3.68, 0.14, 0.017]],
  [[-3.81, -0.94, 0.048], [-3.56, -1.32, 0.022], [-3.31, -1.55, 0.01]],
]

// The IC 434 ionization front rises at the northern end of the bar.
function front(x: number) {
  return -0.29 - 0.22 * x + 0.37 * Math.exp(-((x + 1.94) ** 2) * 2)
    - 1.35 * Math.max(0, -x - 2.26) + 0.022 * Math.sin(6 * x) + 0.016 * Math.sin(17 * x)
}

export const flameNotes: Partial<Record<WavelengthBandId, string>> = {
  visible: 'The Horsehead blocks the red glow of IC 434. Depth and brightness are approximate.',
  ultraviolet: 'Estimated scattered ultraviolet light along the exposed cloud surface.',
  'near-infrared': 'Less dust obscures the embedded cluster and the illuminated rim.',
  'far-infrared': 'Glowing dust outlines the ridge and the Flame’s central lane.',
  radio: 'Modeled radio continuum from ionized gas, strongest inside the Flame.',
  'x-ray': 'Young stars in the Flame cluster. Individual positions are illustrative.',
}

// Hubble heic1307a, ESO eso0949a, Chandra 2014/flame, Herschel/Planck Orion B
// (ESA, 2020) and Bik et al. (2003). Relative weights are display
// estimates. No gamma-ray component is assigned.
export function flameSampler(random: () => number, normal: () => number, band: WavelengthBandId | 'dust') {
  function puff(x: number, y: number, depth: number, radius: number, alpha: number, color: number) {
    return { position: flamePosition(x, y, depth), radius, alpha, color }
  }

  function filament(spine: Spine, rim: boolean) {
    const t = random() * (spine.length - 1)
    const i = Math.floor(t)
    const [x, y, r] = spine[i]!
    const [dx, dy, dr] = spine[i + 1]!
    const w = r + (dr - r) * (t - i)
    const theta = random() * Math.PI * 2
    const offset = w * (rim ? 1 : Math.sqrt(random()))
    const head = spine === horse
    const jitter = w * (head ? 0.12 : 0.42)
    const u = x + (dx - x) * (t - i) + jitter * normal()
    const v = y + (dy - y) * (t - i) + jitter * normal()
    // Break the lanes into ragged streamers, thinning them into the halo.
    const warp = head ? 0 : 0.03 * Math.sin(17 * u + 11 * v) + 0.023 * Math.sin(34 * v - 23 * u)
    const opacity = head
      ? (rim ? 0.009 : 0.145) * Math.min(1, 0.19 / w)
      : 0.13 * Math.min(1, w * 18) * (0.25 + 0.75 * random())
    const length = Math.hypot(dx - x, dy - y)
    const side = offset * Math.cos(theta) / length
    return puff(u - side * (dy - y) + warp, v + side * (dx - x) - warp,
      (head ? -0.2 + 0.25 * y : -0.52 + 0.18 * Math.sin(5 * u)) + offset * Math.sin(theta),
      Math.max(0.037, w * (head ? 0.65 : 1.15)), opacity, band === 'dust' ? 0xeffbff : 0xffffff)
  }

  return () => {
    const pick = random()
    if (band === 'dust' || band === 'far-infrared') {
      if (pick < (band === 'dust' ? 0.25 : 0.024)) return filament(horse, false)
      if (pick < (band === 'dust' ? 0.76 : 0.16)) return filament(lanes[Math.floor(random() * lanes.length)]!, false)
      if (band === 'far-infrared' && pick < 0.53) {
        return puff(-4.22 + 0.84 * normal(), -0.64 + 0.82 * normal(), 0.46 * normal(), 0.22, 0.019, 0xffffff)
      }
      const x = random() * 6.4 - 2.9
      const inset = Math.abs(normal()) * 0.61
      return puff(x, front(x) - inset - 0.1, -0.21 + 0.34 * normal(), 0.21 + inset * 0.29,
        (band === 'dust' ? 0.06 : 0.012) * Math.exp(-inset), 0xffffff)
    }

    // A compact population resolves through the dust in the near IR and X-rays.
    if (band === 'x-ray' || (band === 'near-infrared' && pick < 0.11)) {
      const width = 0.19 + 0.62 * random() ** 2
      return puff(-4.14 + normal() * width, -0.68 + normal() * width, normal() * width,
        0.012 + 0.038 * random(), 0.015 + 0.48 * random() ** 16, 0xffffff)
    }
    if (band === 'near-infrared' && pick < 0.16) return filament(horse, true)

    if (pick > (band === 'ultraviolet' ? 0.87 : 0.66)) {
      // The radio continuum peaks inside the dusty optical cavity.
      const width = band === 'radio' ? 0.41 : 0.76
      const x = normal() * width
      const y = normal() * width
      const d = Math.hypot(x, y)
      return puff(x - 4.18, y - 0.67, 0.14 + 0.26 * d + normal() * 0.33,
        0.16 + 0.14 * d, (band === 'radio' ? 0.023 : 0.021) / (1 + d), d < 0.86 ? 0xffbf94 : 0xef9463)
    }

    if (band === 'visible' && pick < 0.075) {
      // Weak scattered light in the bank below the bright front.
      const x = random() * 6.9 - 3.35
      const inset = Math.abs(normal())
      return puff(x, front(x) - inset, -0.35 + normal() * 0.24, 0.43, 0.008, 0xc98b71)
    }
    const x = random() * 6.56 - 2.86
    const edge = front(x)
    const taper = Math.min(1, (x + 2.86) * 2, (3.7 - x) * 1.25)
    if (pick > 0.46) {
      // Thin, corrugated skin in front of the receding ionized sheet.
      const y = Math.abs(normal()) * 0.045
      return puff(x, edge + y, 0.08 + 0.12 * Math.sin(3 * x) + normal() * 0.08,
        0.042 + y, 0.032 * taper, 0xff8a82)
    }
    const y = Math.abs(normal()) * (band === 'ultraviolet' ? 0.45 : 1.5)
    return puff(x, edge + y, 0.32 + y * 0.33 + normal() * (0.12 + y * 0.28),
      0.24 + 0.13 * y, (band === 'radio' ? 0.013 : 0.029) * taper / (1 + y * y), 0xe34a52)
  }
}
