import { Vector3 } from 'three'
import type { WavelengthBandId } from './wavelength-vision'

export const ORION_ID = 'orion-nebula'

// Tangent plane in pc at 388 pc, west right and equatorial north up.
// Rotate into (depth, Galactic north, −east) for the sky, undo on the card.
const sin = -0.891843
const cos = 0.452345
export const orionRoll = Math.atan2(sin, cos)
function orionPosition(x: number, y: number, depth: number) {
  return new Vector3(depth, sin * x + cos * y, cos * x - sin * y)
}

export const orionNotes: Partial<Record<WavelengthBandId, string>> = {
  visible: 'The dark Fish’s Mouth cuts into the bright gas beside the Trapezium.',
  ultraviolet: 'Scattered light near the Trapezium fades sharply behind the foreground dust.',
  'near-infrared': 'Young stars shine through the dust along the illuminated cloud surface.',
  'far-infrared': 'Warm dust traces the Orion Bar and the dense ridge behind the Trapezium.',
  radio: 'Radio continuum traces ionized gas through the dark lanes.',
  'x-ray': 'Young stars in the Orion Nebula Cluster. Individual positions are illustrative.',
}

/** Young stars after the Chandra Orion Ultradeep Project. The cluster is statistical. */
export function orionClusterSampler(random: () => number, normal: () => number) {
  return () => {
    const w = 0.16 + 1.12 * random() ** 2
    return {
      position: orionPosition(w * normal(), 1.32 * w * normal(), w * normal()),
      radius: 0.009 + 0.022 * random(), alpha: 0.045 + 0.98 * random() ** 8, color: 0xffffff,
    }
  }
}
