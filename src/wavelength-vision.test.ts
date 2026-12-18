import { describe, expect, it } from 'vitest'
import manifestRaw from './data/overlays/nebulae/manifest.json?raw'
import payloadRaw from './data/overlays/nebulae/objects.json?raw'
import radioRaw from './data/wavelength/radio.json?raw'
import gammaRaw from './data/wavelength/gamma.json?raw'
import type { Star } from './catalog-model'
import { parseNebulaOverlayManifest, parseNebulaOverlayPayload } from './nebula-overlay-model'
import { specValues } from './spec-values'
import {
  blackbodyColorIndex, bubbleBandWeight, bubbleFilledInBand, isWavelengthBandId, MOLECULAR_CLOUD_BANDS, nebulaBandSurfaceBrightness, registerWavelengthBandData, shownInBand,
  WAVELENGTH_BANDS, wavelengthAbsoluteMagnitude, type WavelengthBandData,
} from './wavelength-vision'

const nebulae = parseNebulaOverlayPayload(JSON.parse(payloadRaw), parseNebulaOverlayManifest(manifestRaw))
const nebula = (id: string) => nebulae.find((candidate) => candidate.id === id)!

function star(fields: Partial<Star>): Star {
  return {
    type: 'star', id: 'test', name: 'Test', spectral_type: null, constellation: null, x_pc: 10, y_pc: 0, z_pc: 0,
    vx_kms: null, vy_kms: null, vz_kms: null, temperature_k: null, mass_solar: null, luminosity_solar: null, radius_solar: null,
    metallicity_dex: null, age_gyr: null, absolute_mag: null, epoch: 2000, notes: '', raw_astrometry: null, ...fields,
  } as Star
}

const pulsar = (compact: Partial<NonNullable<Star['compact']>>) => star({ type: 'pulsar', compact: { associations: [], detection_method: 'Radio pulses', radio_luminosity_1400_mjy_kpc2: null, ...compact } as NonNullable<Star['compact']> })

describe('wavelength bands', () => {
  it('orders the bands from the shortest wavelength to the longest, with visible light among them', () => {
    expect(WAVELENGTH_BANDS.map((band) => band.id)).toEqual(['gamma', 'x-ray', 'ultraviolet', 'visible', 'near-infrared', 'far-infrared', 'radio'])
    // Each band starts where the previous one ends, or after a gap (the mid infrared), on the logarithmic bar.
    WAVELENGTH_BANDS.forEach(({ wavelengthsM: [shortest, longest] }, index) => {
      expect(longest).toBeGreaterThan(shortest)
      expect(shortest).toBeGreaterThanOrEqual(WAVELENGTH_BANDS[index - 1]?.wavelengthsM[1] ?? 0)
    })
    expect(isWavelengthBandId('radio')).toBe(true)
    expect(isWavelengthBandId('microwave')).toBe(false)
  })

  it('gives blackbody colors relative to a Vega-like star', () => {
    expect(blackbodyColorIndex(9600, 2.2)).toBeCloseTo(0, 10)
    // The Sun is redder than Vega: brighter in K and fainter in the ultraviolet, relative to V.
    expect(blackbodyColorIndex(5772, 2.2)).toBeCloseTo(-1.19, 2)
    expect(blackbodyColorIndex(5772, 0.23)).toBeGreaterThan(1.5)
    expect(blackbodyColorIndex(30_000, 0.23)).toBeLessThan(0)
  })

  it('brightens cool stars in the near infrared and hot ones in the ultraviolet', () => {
    const red = star({ temperature_k: 3000, absolute_mag: 12 })
    const blue = star({ temperature_k: 25_000, absolute_mag: -3 })
    expect(wavelengthAbsoluteMagnitude(red, 'near-infrared')!).toBeLessThan(12 - 3)
    expect(wavelengthAbsoluteMagnitude(blue, 'ultraviolet')!).toBeLessThan(-3)
    expect(wavelengthAbsoluteMagnitude(red, 'visible')).toBe(12)
  })

  it('estimates a missing V from luminosity, radius or the dwarf sequence', () => {
    // Chi1 Orionis A: blended V withheld; 1.14 L☉ at 5920 K gives about its measured M_V 4.71.
    expect(wavelengthAbsoluteMagnitude(star({ temperature_k: 5920, luminosity_solar: 1.14 }), 'visible')).toBeCloseTo(4.7, 1)
    // Without a luminosity: from radius and temperature, else on the mean dwarf sequence (M3.5V: M_Ks 7.36, V − Ks 5.25).
    expect(wavelengthAbsoluteMagnitude(star({ temperature_k: 5772, radius_solar: 1 }), 'visible')).toBeCloseTo(4.83, 2)
    expect(wavelengthAbsoluteMagnitude(star({ temperature_k: 3210 }), 'visible')).toBeCloseTo(12.61, 2)
    expect(wavelengthAbsoluteMagnitude(star({ temperature_k: 3210 }), 'near-infrared')).toBeCloseTo(7.36, 2)
    // Known only by mass: 1.00 M☉ sits at the 5770 K row; below the sequence's lightest dwarf, nothing is estimated.
    expect(wavelengthAbsoluteMagnitude(star({ mass_solar: 1 }), 'visible')).toBeCloseTo(3.24 + 1.56, 2)
    expect(wavelengthAbsoluteMagnitude(star({ mass_solar: 0.05 }), 'visible')).toBeNull()
    // Giants and white dwarfs are off the dwarf sequence; a star whose light another shows stays dark.
    expect(wavelengthAbsoluteMagnitude(star({ spectral_type: 'K0III' }), 'visible')).toBeNull()
    expect(wavelengthAbsoluteMagnitude(star({ type: 'white_dwarf', temperature_k: 8000 }), 'visible')).toBeNull()
    expect(wavelengthAbsoluteMagnitude(star({ temperature_k: 3210, unresolved_photometry: { magnitude_v: 9, map_star_id: 'other' } as Star['unresolved_photometry'] }), 'visible')).toBeNull()
  })

  it('estimates the near infrared from dwarf-sequence colors, and keeps V without a temperature', () => {
    // Pecaut & Mamajek G2V: V − Ks 1.56; Mbol − M_Ks 1.48 with the solar Mbol of 4.74.
    expect(wavelengthAbsoluteMagnitude(star({ temperature_k: 5770, absolute_mag: 4.83 }), 'near-infrared')).toBeCloseTo(4.83 - 1.56, 2)
    expect(wavelengthAbsoluteMagnitude(star({ temperature_k: 5770, luminosity_solar: 1 }), 'near-infrared')).toBeCloseTo(4.74 - 1.48, 2)
    expect(wavelengthAbsoluteMagnitude(star({ absolute_mag: 8 }), 'near-infrared')).toBe(8)
  })

  it('gives cool brown dwarfs their sequence K brightness instead of a blackbody color', () => {
    // A 600 K blackbody would be 33 magnitudes brighter in K than in V; a T8.5 dwarf has M_Ks 18.3.
    const tDwarf = star({ type: 'brown_dwarf', temperature_k: 600, absolute_mag: 19 })
    expect(wavelengthAbsoluteMagnitude(tDwarf, 'near-infrared')).toBeCloseTo(18.3, 6)
    expect(wavelengthAbsoluteMagnitude(star({ type: 'brown_dwarf', temperature_k: 600, luminosity_solar: 10 ** -5.6 }), 'near-infrared')).toBeCloseTo(4.74 + 14 - 1.27, 6)
    // An ordinary star without V or luminosity, outside the dwarf sequence's colors, stays unknown.
    expect(wavelengthAbsoluteMagnitude(star({ temperature_k: 600 }), 'near-infrared')).toBeNull()
  })

  it('removes ordinary stars outside the thermal bands', () => {
    const sunLike = star({ temperature_k: 5772, absolute_mag: 4.83 })
    for (const band of ['gamma', 'x-ray', 'far-infrared', 'radio'] as const) {
      expect(shownInBand(sunLike, band)).toBe(false)
      expect(wavelengthAbsoluteMagnitude(sunLike, band)).toBeNull()
    }
  })

  it('shows pulsars by their radio luminosity, gamma-ray association or X-ray evidence', () => {
    // About 1 Jy at Vela's 287 pc shows near magnitude 0.
    const radio = pulsar({ radio_luminosity_1400_mjy_kpc2: 1000 * 0.287 ** 2 })
    expect(wavelengthAbsoluteMagnitude(radio, 'radio')! + 5 * (Math.log10(287) - 1)).toBeCloseTo(0, 6)
    expect(shownInBand(radio, 'gamma')).toBe(false)
    expect(shownInBand(pulsar({ associations: ['Gamma-ray source: 4FGL J0835.3-4510'] }), 'gamma')).toBe(true)
    expect(shownInBand(pulsar({ associations: ['X-ray source: RX J0007.0+7303'] }), 'x-ray')).toBe(true)
    expect(shownInBand(pulsar({ detection_method: 'Astrometric and spectroscopic binary orbit' }), 'x-ray')).toBe(false)
    for (const band of ['ultraviolet', 'near-infrared'] as const) expect(shownInBand(radio, band)).toBe(false)
    expect(shownInBand(radio, 'visible')).toBe(true)
  })

  it('gives every supernova remnant a high-energy or radio appearance and keeps visible light unchanged', () => {
    // Some remnants (including Simeis 147) rely on the measurements loaded when a band opens.
    registerWavelengthBandData('radio', JSON.parse(radioRaw))
    registerWavelengthBandData('gamma', JSON.parse(gammaRaw))
    for (const remnant of nebulae.filter((candidate) => candidate.type === 'supernova_remnant')) {
      expect(['gamma', 'x-ray', 'radio'].some((band) => nebulaBandSurfaceBrightness(remnant, band as 'gamma') !== null), remnant.id).toBe(true)
    }
    for (const candidate of nebulae) expect(nebulaBandSurfaceBrightness(candidate, 'visible')).toBe(candidate.nebula!.surface_brightness_mag_arcsec2)
    expect(nebulaBandSurfaceBrightness(nebula('crab-nebula'), 'x-ray')!).toBeLessThan(nebulaBandSurfaceBrightness(nebula('sn-1006'), 'x-ray')!)
    expect(shownInBand(nebula('pleiades-nebula'), 'x-ray')).toBe(false)
    expect(shownInBand(nebula('orion-nebula'), 'radio')).toBe(true)
  })

  it('keeps every bubble in visible light and shows it elsewhere only where it emits', () => {
    const bubble = (id: string) => star({ type: 'bubble', id, bubble: {} as NonNullable<Star['bubble']> })
    for (const id of ['local-bubble', 'loop-i-superbubble', 'orion-eridanus-superbubble', 'per-tau-shell']) {
      expect(bubbleBandWeight(id, 'visible'), id).toBe(1)
      expect(shownInBand(bubble(id), 'x-ray'), id).toBe(true)
      expect(shownInBand(bubble(id), 'near-infrared'), id).toBe(false)
    }
    // Loop I's synchrotron shell is the brightest radio loop; only it is seen in gamma rays.
    expect(bubbleBandWeight('loop-i-superbubble', 'radio')).toBeGreaterThan(bubbleBandWeight('orion-eridanus-superbubble', 'radio'))
    expect(['local-bubble', 'orion-eridanus-superbubble', 'per-tau-shell'].map((id) => shownInBand(bubble(id), 'gamma'))).toEqual([false, false, false])
    expect(shownInBand(bubble('loop-i-superbubble'), 'gamma')).toBe(true)
    expect([bubbleFilledInBand('x-ray'), bubbleFilledInBand('radio')]).toEqual([true, false])
  })

  it('hides the dust-shrouded W49A and W51 in visible light and lets them shine in radio waves and the far infrared', () => {
    for (const id of ['w49a', 'w51']) {
      const visible = nebulaBandSurfaceBrightness(nebula(id), 'visible')!
      expect(visible, id).toBeGreaterThan(nebulaBandSurfaceBrightness(nebula('orion-nebula'), 'visible')! + 8)
      for (const band of ['radio', 'far-infrared'] as const) expect(nebulaBandSurfaceBrightness(nebula(id), band)!, `${id} ${band}`).toBeLessThan(visible - 7)
    }
  })

  it('prefers measured values over the model once a band’s data is loaded', () => {
    const data = (objects: WavelengthBandData['objects']): WavelengthBandData => ({ unit: '', sources: {}, objects })
    // At 10 pc the absolute magnitude equals the apparent one.
    const measured = star({ id: 'measured', temperature_k: 5772, absolute_mag: 4.83, x_pc: 10 })
    expect(shownInBand(measured, 'x-ray')).toBe(false)
    registerWavelengthBandData('x-ray', data({ measured: [1e-11, null, 'erass1'] }))
    registerWavelengthBandData('near-infrared', data({ measured: [3.2, 0.02, '2mass'] }))
    expect(shownInBand(measured, 'x-ray')).toBe(true)
    expect(wavelengthAbsoluteMagnitude(measured, 'x-ray')).toBeCloseTo(2.5, 10)
    expect(wavelengthAbsoluteMagnitude(measured, 'near-infrared')).toBe(3.2)
    // A remnant's measured radio flux sets its surface brightness: more flux on the same area is brighter.
    const casA = nebula('cassiopeia-a')
    registerWavelengthBandData('radio', data({ 'cassiopeia-a': [2_000_000, null, 'green'] }))
    const bright = nebulaBandSurfaceBrightness(casA, 'radio')!
    registerWavelengthBandData('radio', data({ 'cassiopeia-a': [200_000, null, 'green'] }))
    expect(nebulaBandSurfaceBrightness(casA, 'radio')!).toBeCloseTo(bright + 2.5, 10)
  })

  it('lets dust clouds fade in the near infrared and glow in the far infrared', () => {
    expect(MOLECULAR_CLOUD_BANDS['near-infrared'].absorption).toBeLessThan(0.3)
    expect(MOLECULAR_CLOUD_BANDS['far-infrared']).toEqual({ absorption: 0, glow: 1 })
  })
})

describe('band values on the object card', () => {
  const source = { label: 'Survey', reference: 'Author 2024', url: '', note: '0.2–2.3 keV flux' }
  const measured = star({ id: 'card-star' })
  const sun = star({ id: 'sun', x_pc: 0 })

  it('shows the measured value in the chosen band with its source, and nothing in visible light', () => {
    registerWavelengthBandData('x-ray', { unit: 'erg cm-2 s-1', sources: { survey: source }, objects: { 'card-star': [6.182e-11, 1.66e-12, 'survey', '1eRASS J0', 'Whole system'] } })
    registerWavelengthBandData('radio', { unit: 'mJy', sources: { survey: source }, objects: { 'card-star': [2_400_000, null, 'survey'] } })
    registerWavelengthBandData('near-infrared', { unit: 'mag', sources: { survey: source }, objects: { 'card-star': [4.213, 0.02, 'survey'] } })
    expect(specValues(measured, sun, 'ly', 'x-ray')['band-value']).toEqual({
      text: '(6.18 ± 0.17) × 10⁻¹¹ erg/cm²/s', label: 'X-ray flux',
      title: '1eRASS J0. Survey, Author 2024. 0.2–2.3 keV flux. Whole system.',
    })
    expect(specValues(measured, sun, 'ly', 'radio')['band-value']!.text).toBe('2,400 Jy')
    expect(specValues(measured, sun, 'ly', 'near-infrared')['band-value']!.text).toBe('4.21 ± 0.02')
    expect(specValues(measured, sun, 'ly', 'visible')['band-value']!.text).toBe('—')
    registerWavelengthBandData('near-infrared', { unit: 'mag', sources: { survey: source }, objects: { 'card-star': [4.213, 0.02, 'survey:2013AJ....145...84W'] } })
    expect(specValues(measured, sun, 'ly', 'near-infrared')['band-value']!.title).toBe('Survey, Author 2024. 0.2–2.3 keV flux. 2013AJ....145...84W.')
  })
})
