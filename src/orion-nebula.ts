import { Vector3 } from 'three'
import type { WavelengthBandId } from './wavelength-vision'

export const ORION_ID = 'orion-nebula'
export const ORION_DUST_COUNT = 2048

// Tangent plane in pc at 388 pc, west right and equatorial north up.
// Rotate into (depth, Galactic north, −east) for the sky, undo on the card.
const sin = -0.891843
const cos = 0.452345
export const orionRoll = Math.atan2(sin, cos)
function orionPosition(x: number, y: number, depth: number) {
  return new Vector3(depth, sin * x + cos * y, cos * x - sin * y)
}

export const orionCenter = orionPosition(0.32, -0.36, 0)

// Inner fronts sketched from ESA/Hubble heic0601a (30′ field, 0.113 pc/arcmin).
// Widths, the outer skirt, folds in depth and relative intensities are illustrative.
type Ridge = [number, number][]
const north: Ridge = [[-1.42, -0.16], [-0.74, 0.05], [-0.36, 0.19], [-0.09, 0.26],
  [0.12, 0.45], [0.5, 0.69], [0.96, 0.9], [1.58, 1.09], [2.28, 1.06]]
const east: Ridge = [[-0.18, 0.04], [-0.45, -0.11], [-0.65, -0.35], [-0.8, -0.57],
  [-0.76, -0.92], [-0.65, -1.26], [-0.71, -1.59], [-0.42, -2.13]]
const west: Ridge = [[0.59, 0.7], [1.09, 0.45], [1.34, 0.24], [1.46, -0.06],
  [1.53, -0.37], [1.4, -0.62], [1.55, -0.95], [1.97, -1.36], [1.92, -1.88]]
const south: Ridge = [[-0.64, -1.32], [-0.38, -1.85], [0.26, -2.13], [0.95, -2.28], [1.32, -2.14], [1.98, -1.65]]
const bar: Ridge = [[-0.4, 0.01], [-0.24, -0.09], [-0.09, -0.2], [0.03, -0.28], [0.25, -0.43]]
const mouth: Ridge = [[-1.96, -0.44], [-1.25, -0.15], [-0.87, -0.02], [-0.65, 0.17],
  [-0.41, 0.12], [-0.29, 0.05], [-0.16, 0.06], [-0.1, 0.04]]
const lane: Ridge = [[-0.72, 0.02], [-0.64, 0.34], [-0.61, 0.65], [-0.57, 0.87], [-0.76, 1.07], [-1.22, 1.29]]
const dustRidge: Ridge = [[-0.95, 2.92], [-0.6, 1.96], [-0.42, 1.35], [-0.12, 0.56],
  [0.08, 0.13], [0.06, -0.24], [0.17, -0.95], [0.53, -1.91], [1.22, -2.84]]

export const orionComposite: Partial<Record<WavelengthBandId, number>> = {
  'x-ray': 0x9a85ff, ultraviolet: 0x719bff, visible: 0x47f5e1, 'near-infrared': 0xffbf6a, 'far-infrared': 0xff943b, radio: 0x8c9680,
}

export const orionNotes: Partial<Record<WavelengthBandId, string>> = {
  visible: 'The dark Fish’s Mouth cuts into the bright gas beside the Trapezium. The diagonal ridge is the Orion Bar.',
  ultraviolet: 'Scattered light near the Trapezium fades sharply behind the foreground dust.',
  'near-infrared': 'Young stars shine through the dust along the illuminated cloud surface.',
  'far-infrared': 'Warm dust traces the Orion Bar and the dense ridge behind the Trapezium.',
  radio: 'Radio continuum traces ionized gas through the dark lanes.',
  'x-ray': 'Young stars in the Orion Nebula Cluster. Individual positions are illustrative.',
}

// Hubble/Spitzer ssc2006-21a, Chandra Orion Ultradeep Project, Herschel Orion A,
// SOFIA M42 and the NRAO 21 cm continuum map. The cluster is statistical.
export function orionSampler(random: () => number, normal: () => number, band: WavelengthBandId | 'dust') {
  function puff(x: number, y: number, radius: number, alpha: number, color: number, depth?: number) {
    // The blister opens toward the Sun. Its back wall rolls forward at the edges.
    const r = Math.hypot(x, y)
    const d = depth ?? 0.32 + 0.62 * Math.sin(1.34 * r) - 0.18 * r
      + 0.14 * Math.sin(4 * x - 3 * y) + normal() * (0.07 + 0.09 * r)
    return { position: orionPosition(x, y, d), radius, alpha, color }
  }

  function filament(path: Ridge, width: number, alpha: number, color: number) {
    const t = random() * (path.length - 1)
    const i = Math.floor(t)
    const [a, b] = path[i]!
    const [u, v] = path[i + 1]!
    const x = a + (u - a) * (t - i)
    const y = b + (v - b) * (t - i)
    const taper = Math.min(1, t, path.length - 1 - t)
    const w = width * (path === mouth ? 1.45 - t * 0.16 : 0.94 + 0.24 * Math.sin(3 * t))
    // Let wisps fan out along the inside of the two sweeping wings.
    const inset = path === north || path === east ? Math.abs(normal()) * (0.03 + 0.055 * t) : 0
    const fold = w * (0.24 * Math.sin(17 * x + 23 * y) + 0.15 * Math.sin(41 * x - 36 * y))
    return puff(x + w * 0.46 * normal() + fold + (path === east ? inset : 0),
      y + w * 0.46 * normal() - fold - (path === north ? inset : 0),
      w + 0.26 * inset, alpha * (0.11 + 0.89 * taper) / (1 + 6 * inset), color, band === 'dust' ? -0.52 + 0.24 * y + w * normal() : undefined)
  }

  const infrared = band === 'near-infrared'
  const uv = band === 'ultraviolet'
  const radio = band === 'radio'
  return () => {
    const pick = random()
    if (band === 'dust') {
      if (pick < 0.46) return filament(mouth, 0.11, 0.025, 0xd9f4ff)
      if (pick < 0.68) return filament(lane, 0.074, 0.032, 0xe0f6ff)
      return puff(-0.74 + 0.65 * normal(), 0.37 + 0.18 * normal(), 0.24, 0.011, 0xc3e6ff, -0.7 + 0.18 * normal())
    }
    if (band === 'far-infrared') {
      if (pick < 0.18) return filament(dustRidge, 0.19, 0.014, 0xffffff)
      if (pick < 0.35) {
        const y = 1.39 * normal()
        return puff(-0.49 * y + 0.59 * normal(), y, 0.52, 0.006, 0xffffff, 0.71 + normal() * 0.33)
      }
      if (pick < 0.5) return filament(mouth, 0.12, 0.016, 0xffffff)
      if (pick < 0.58) return filament(bar, 0.075, 0.025, 0xffffff)
      if (pick < 0.7) return puff(0.08 + 0.15 * normal(), 0.1 + 0.22 * normal(), 0.11, 0.013, 0xffffff, 0.6 + 0.19 * normal())
      if (pick < 0.81) return filament(lane, 0.26, 0.006, 0xffffff)
      return filament(pick < 0.91 ? north : east, 0.47, 0.006, 0xffffff)
    }
    if (band === 'x-ray' || (infrared && pick < 0.32)) {
      const w = 0.16 + 1.12 * random() ** 2
      return puff(w * normal(), 1.32 * w * normal(), 0.009 + 0.022 * random(),
        0.045 + 0.98 * random() ** 8, 0xffffff, w * normal())
    }
    if (pick < (radio ? 0.32 : uv ? 0.21 : 0.09)) {
      const w = radio ? 0.26 : 0.16
      return puff(w * normal(), w * normal(), 0.1, 0.013, 0xe3f6ff)
    }
    if (pick > 0.94) {
      // The separate curl of M43 just north of the dark bay.
      return puff(-0.38 + 0.17 * normal(), 0.79 + 0.21 * normal(), 0.15, 0.017, 0xff99c9)
    }
    if (pick > 0.895) return filament(bar, 0.044, 0.066, 0xffc390)
    if (radio && pick > 0.59) {
      // Diffuse free-free emission fills the bay behind the obscuring lane.
      return puff(0.62 * normal(), 0.52 * normal(), 0.23, 0.009, 0xffffff)
    }
    if (pick > 0.8) return filament(north, 0.1, 0.045, 0xe9b0e1)
    if (pick > 0.72) return filament(east, 0.095, 0.055, 0xf6698b)
    if (pick > 0.65 && !uv) return filament(west, 0.13, 0.022, 0xff5366)
    if (pick > 0.61 && !uv) return filament(south, 0.19, 0.011, 0xd57398)
    if (pick > 0.46 && !uv && !radio) {
      // A faint, cooler outer veil surrounds the southern cavity.
      const x = 0.47 + 1.26 * normal()
      const y = -0.69 + 1.18 * normal()
      const r = Math.hypot(x - 0.5, y + 0.69)
      return puff(x, y, 0.56, 0.005 / (1 + Math.max(0, r - 2) * 2), r > 1.67 ? 0xa59bce : 0xe76188)
    }
    if (pick > 0.34 && !radio && !uv) {
      const t = random()
      const upper = pick > 0.39
      const x = upper ? t * 1.99 - 0.2 : -0.25 - 0.53 * Math.sin(3 * t)
      const y = upper ? 0.13 + 1.6 * t - 0.69 * t * t : -1.8 * t
      const w = 0.055 + 0.25 * t
      return puff(x + w * normal(), y + w * normal(), 0.14 + 0.2 * t, 0.021 * (1 - 0.65 * t), upper ? 0xc3b5f2 : 0xc586d7)
    }
    const w = uv ? 0.42 : radio ? 0.63 : 0.72
    const x = w * (0.43 + normal())
    const y = w * (-0.38 + normal())
    const r = Math.hypot(x, y)
    const color = r < 0.35 ? 0xffc3e3 : x < -0.18 || y > 0.4 ? 0xc499de : 0xff5779
    return puff(x, y, 0.17 + 0.11 * r, 0.016 / (1 + r * r), color)
  }
}
