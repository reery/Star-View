import type { WavelengthBandId } from './wavelength-vision'

export const HOMUNCULUS_ID = 'homunculus-nebula'

/** The card shows equatorial north up, 27.8° from Galactic north here. */
export const homunculusRoll = -27.8 * Math.PI / 180

export const homunculusNotes: Partial<Record<WavelengthBandId, string>> = {
  visible: 'Simulated dust that reflects light from Eta Carinae. The lobes have their measured shape. A ragged skirt fans out between them.',
  ultraviolet: 'Dust reflects ultraviolet light as well. Estimated from the visible light.',
  'near-infrared': 'Infrared light passes the thin walls and shows more of both lobes. Estimated from the visible light.',
  'far-infrared': 'Dust heated by Eta Carinae glows in the lobes and around the waist.',
  'x-ray': 'The walls of the lobes reflect faint X-rays from the central binary.',
  radio: 'Radio emission from ionized gas near the waist varies as the stars orbit. This view is illustrative.',
}
