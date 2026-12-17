import { Vector3 } from 'three'
import type { WavelengthBandId } from './wavelength-vision'

export const HOMUNCULUS_ID = 'homunculus-nebula'
export const HOMUNCULUS_DUST_COUNT = 256

// Separate the cool ultraviolet fringe from the warm reflecting walls.
export const homunculusComposite: Partial<Record<WavelengthBandId, number>> = {
  'x-ray': 0x805aca, ultraviolet: 0x368cff, visible: 0xffadb2, 'near-infrared': 0xfb7145, 'far-infrared': 0xc13e25, radio: 0xffdeb0,
}

export const homunculusNotes: Partial<Record<WavelengthBandId, string>> = {
  visible: 'Dust reflects light from Eta Carinae. A ragged skirt fans out between the lobes.',
  ultraviolet: 'Ultraviolet light reveals warm gas just outside the dusty lobes.',
  'near-infrared': 'Molecular hydrogen traces the thin walls of both lobes. The skirt fades from view.',
  'far-infrared': 'Dust heated by Eta Carinae glows in the lobes and around the waist.',
  'x-ray': 'The walls of the lobes reflect faint X-rays from the central binary.',
  radio: 'Radio emission from ionized gas near the waist varies as the stars orbit. This view is illustrative.',
}

// Smith (2006, astro-ph/0602464), Steffen et al. (2014, arXiv:1407.4096).
// The polar axis is 41° from our sightline. Positive axial offsets point
// southeast, toward us. The catalog supplies the sky rotation and scale.
const tilt = 41 * Math.PI / 180
const sin = Math.sin(tilt)
const cos = Math.cos(tilt)
const streamers = [-1.98, -1.53, -1.15, 0.8, 1.36, 1.58, 2.1, 3.3]

export function homunculusSampler(random: () => number, normal: () => number, band: WavelengthBandId | 'dust',
  [depth, major, minor]: readonly [number, number, number]) {
  // Coordinates in the outflow frame, in pc. The two transverse coordinates
  // span the equator. Rotate the skirt and shells together.
  function puff(axis: number, x: number, y: number, size: number, alpha: number, color: number) {
    const position = new Vector3(x * sin - axis * cos, axis * sin + x * cos, -y)
    return { position, radius: size * minor, alpha, color }
  }

  const length = Math.min(depth / cos, major / sin) * 0.83
  const dust = band === 'dust'
  const radio = band === 'radio'
  const thermal = band === 'far-infrared'
  const uv = band === 'ultraviolet'
  const xRay = band === 'x-ray'
  const scale = uv ? 1.15 : thermal ? 0.9 : 1
  const size = xRay || uv ? 0.36 : thermal ? 0.32 : 0.27
  const alpha = radio ? 0.009 : xRay ? 0.026 : uv ? 0.022 : thermal ? 0.029 : 0.056
  return () => {
    const pick = random()
    const angle = random() * Math.PI * 2
    // Broken equatorial fan. Concentrate ionized gas near the binary and
    // leave the optical streamers out of the near-IR hydrogen shell.
    if (radio && pick < 0.82) {
      const r = minor * 0.44 * random() ** 1.5
      return puff(minor * normal() * 0.05, r * Math.cos(angle), r * Math.sin(angle), 0.15, 0.012, 0xffffff)
    }
    if (dust || (thermal && pick < 0.25)) {
      const r = minor * (0.25 + 0.39 * random())
      return puff(minor * normal() * 0.04, r * Math.cos(angle), r * Math.sin(angle), 0.19, dust ? 0.031 : 0.04, 0xffffff)
    }
    // Gamma uses the visible silhouette as a reference only.
    if ((band === 'visible' || band === 'gamma') && pick < 0.27) {
      const theta = streamers[Math.floor(random() * streamers.length)]! + normal() * 0.027
      const t = random()
      const r = minor * t
      return puff(minor * normal() * 0.013, r * Math.cos(theta), r * Math.sin(theta),
        0.12 - 0.046 * t, 0.21 * (1 - t), 0xffd9aa)
    }

    // Broad shoulders taper to a narrow waist. Leave a small polar opening
    // and ripple the wall slightly. Hubble heic1912a shows UV-bright gas
    // beyond the reflecting skin. The folds and intensities are illustrative.
    const side = random() < 0.5 ? -1 : 1
    const h = 0.05 + 0.93 * random()
    const fold = Math.sin(5 * angle + 4 * h) + 0.55 * Math.sin(9 * angle - 7 * h)
    const width = (1 - (2 * h - 1) ** 2) ** 0.39 * (0.55 + 0.74 * h)
    const r = minor * width * scale * (0.84 + 0.055 * fold + 0.022 * normal())
    const color = h < 0.28 ? 0xffe3b1 : fold > 0 ? 0xffab68 : 0xec6a39
    return puff(side * h * length * scale, r * Math.cos(angle), r * Math.sin(angle), size, alpha, color)
  }
}
