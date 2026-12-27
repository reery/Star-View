import { describe, expect, it } from 'vitest'
import type { Star } from './catalog-model'
import { bandAbsoluteMagnitude, bandMagnitude, magnitudeAxis, magnitudeBrightnessRatio, magnitudeCardAvailable, magnitudeNumber, magnitudePoints, NAKED_EYE_MAGNITUDE } from './magnitude-card'

const sun: Star = {
  id: 'sun', name: 'Sun', type: 'star', spectral_type: 'G2V', mass_solar: 1, radius_solar: 1, luminosity_solar: 1, temperature_k: 5772,
  metallicity_dex: 0, age_gyr: 4.6, constellation: null, x_pc: 0, y_pc: 0, z_pc: 0, vx_kms: 0, vy_kms: 0, vz_kms: 0,
  absolute_mag: 4.83, apparent_mag: -26.74, epoch: 2000, notes: '', raw_astrometry: null,
}
const sirius: Star = { ...sun, id: 'sirius-a', name: 'Sirius A', absolute_mag: 1.42, apparent_mag: -1.46 }

describe('individual visual magnitude comparisons', () => {
  it('keeps zero and negative magnitudes valid and leaves missing measurements unavailable', () => {
    for (const value of [0, -1.46, 4.83]) expect(magnitudeCardAvailable({ ...sun, absolute_mag: value, apparent_mag: null })).toBe(true)
    for (const value of [null, NaN, Infinity, -Infinity]) {
      expect(magnitudeCardAvailable({ ...sun, absolute_mag: value, apparent_mag: value })).toBe(false)
      expect(magnitudeNumber(value)).toBe('—')
    }
    expect(magnitudeNumber(-1.46)).toBe('−1.46')
    expect(magnitudeNumber(4.83)).toBe('+4.83')
    expect(magnitudeNumber(-0)).toBe('0')
  })

  it('orders brighter stars to the right, includes outliers and marks the dark-sky threshold', () => {
    const absolute = magnitudeAxis('absolute', [sun.absolute_mag!, sirius.absolute_mag!, 38, -16])
    expect(absolute.position(sirius.absolute_mag!)).toBeGreaterThan(absolute.position(sun.absolute_mag!))
    expect(absolute.position(38)).toBeGreaterThan(0)
    expect(absolute.position(-16)).toBeLessThan(100)
    // Equal steps in magnitude correspond to equal spacing; 5 mag is a 100× flux ratio.
    expect(absolute.position(5) - absolute.position(10)).toBeCloseTo(absolute.position(0) - absolute.position(5))
    const apparent = magnitudeAxis('apparent', [-1.46, -4.9, 32])
    // The omitted Sun would lie outside the nighttime range.
    expect(apparent.position(-26.74)).toBeGreaterThan(100)
    expect(apparent.position(32)).toBeLessThan(apparent.position(NAKED_EYE_MAGNITUDE))
    expect(apparent.position(-1.46)).toBeGreaterThan(apparent.position(NAKED_EYE_MAGNITUDE))
  })

  it('omits the Sun from the apparent scale for every selection and origin role', () => {
    const points = magnitudePoints('apparent', sirius, sun, sun)
    const axis = magnitudeAxis('apparent', points.map(({ value }) => value))
    expect(axis).toMatchObject({ faint: 16, bright: -6 })
    expect(axis.position(sirius.apparent_mag!)).toBeGreaterThan(75)
    expect(points.some(({ id }) => id === sun.id)).toBe(false)
    expect(magnitudePoints('apparent', sun, sirius, sun).some(({ id }) => id === sun.id)).toBe(false)
    expect(magnitudePoints('absolute', sirius, sun, sun).find(({ id }) => id === sun.id)?.value).toBe(4.83)
  })

  it('derives equal-distance visible brightness from V magnitude rather than bolometric luminosity', () => {
    expect(magnitudeBrightnessRatio(sirius.absolute_mag, sun.absolute_mag)).toBeCloseTo(23.1206, 3)
    expect(magnitudeBrightnessRatio(0, 5)).toBe(100)
    expect(magnitudeBrightnessRatio(5, 0)).toBe(0.01)
    expect(magnitudeBrightnessRatio(-1, -1)).toBe(1)
    expect(magnitudeBrightnessRatio(null, 4.83)).toBeNull()
    expect(magnitudeBrightnessRatio(1.42, NaN)).toBeNull()
  })

  it('merges selected, origin and benchmark roles only for the same object', () => {
    expect(magnitudePoints('absolute', sun, sun, sun)).toMatchObject([{ id: 'sun', selected: true }])
    const points = magnitudePoints('apparent', sirius, sirius, sun, sirius)
    expect(points.filter(({ id }) => id === 'sirius-a')).toHaveLength(1)
    expect(points.find(({ id }) => id === 'sirius-a')).toMatchObject({ selected: true, origin: true, value: -1.46 })
    expect(points.find(({ id }) => id === 'venus')).toMatchObject({ value: -4.9 })
  })

  it('retains Earth-view apparent measurements when the origin changes', () => {
    const otherOrigin = { ...sun, id: 'origin', name: 'Origin', apparent_mag: 7 }
    const selectedBefore = magnitudePoints('apparent', sirius, sun, sun).find(({ selected }) => selected)
    const selectedAfter = magnitudePoints('apparent', sirius, otherOrigin, sun).find(({ selected }) => selected)
    expect(selectedAfter?.value).toBe(selectedBefore?.value)
    expect(magnitudePoints('apparent', sirius, otherOrigin, sun).find(({ origin }) => origin)?.value).toBe(7)
  })

  it('compares the integrated magnitudes of a star cluster', () => {
    const source = { label: 'Source', url: 'https://example.org' }
    const cluster = { ...sun, id: 'cluster', name: 'Cluster', type: 'globular_cluster', absolute_mag: null, apparent_mag: null,
      cluster: { apparent_v: 3.5, apparent_v_source: source, absolute_v: -10.55, absolute_v_source: source } } as unknown as Star
    expect(magnitudeCardAvailable(cluster)).toBe(true)
    expect(bandAbsoluteMagnitude(cluster, 'V')).toEqual({ value: -10.55, title: 'Source' })
    const points = magnitudePoints('absolute', cluster, sun, sun)
    expect(points.find(({ selected }) => selected)?.value).toBe(-10.55)
    expect(magnitudeAxis('absolute', points.map(({ value }) => value)).bright).toBe(-15)
    expect(magnitudeCardAvailable({ ...cluster, cluster: { ...cluster.cluster!, apparent_v: null, absolute_v: null } })).toBe(false)
  })

  it('reads the integrated magnitudes of a galaxy, each on its own', () => {
    const source = { label: 'Source', url: 'https://example.org' }
    const galaxy = (details: object) => ({ ...sun, id: 'galaxy', type: 'galaxy', absolute_mag: null, apparent_mag: null, galaxy: details }) as unknown as Star
    const apparentOnly = galaxy({ apparent_v: { value: 6.94, error: null, source } })
    expect(magnitudeCardAvailable(apparentOnly)).toBe(true)
    expect(bandMagnitude(apparentOnly, 'V')).toEqual({ value: 6.94, title: 'Source' })
    expect(bandAbsoluteMagnitude(apparentOnly, 'V')).toBeNull()
    expect(bandAbsoluteMagnitude(galaxy({ population: { absolute_v: -18.1, error_v: 0.1, source } }), 'V')?.value).toBe(-18.1)
    expect(magnitudeCardAvailable(galaxy({}))).toBe(false)
  })

  it('plots unresolved system magnitudes with their scope when a component has none of its own', () => {
    const component: Star = { ...sun, id: 'component-b', name: 'Component B', absolute_mag: null, apparent_mag: null,
      unresolved_photometry: { magnitude_v: 2, error_mag: 0.1, scope: 'Combined A+B', source: 'Source', source_url: null },
      catalog_sources: [{ catalog_id: 'test', scope: 'Catalog A+B', record: sun }],
    }
    expect(magnitudeCardAvailable(component)).toBe(true)
    expect(magnitudePoints('apparent', component, sun, sun).find(({ id }) => id === component.id)).toMatchObject({ value: 2, scope: 'Combined A+B' })
    expect(magnitudePoints('absolute', sirius, component, sun).find(({ id }) => id === component.id)).toMatchObject({ value: sun.absolute_mag, scope: 'Catalog A+B' })
    expect(magnitudeCardAvailable({ ...component, unresolved_photometry: undefined, catalog_sources: undefined })).toBe(false)
  })

  it('reads other bands from the Sun\'s reference values, infrared snapshots and system Johnson colors', () => {
    expect(bandMagnitude(sun, 'K')?.value).toBe(-28.3)
    expect(bandMagnitude(sun, 'R')).toBeNull()
    expect(bandMagnitude(sun, 'V')?.value).toBe(-26.74)
    const system: Star = { ...sirius, id: 'system-a', apparent_mag: null,
      unresolved_photometry: { magnitude_v: 6.2, error_mag: null, scope: 'Combined A+B', source: 'Johnson photometry', source_url: null, johnson_magnitudes: { L: -1.7 } },
    }
    expect(bandMagnitude(system, 'L')).toMatchObject({ value: -1.7, scope: 'Combined A+B' })
    const coldDwarf: Star = { ...sun, id: 'cold-dwarf', name: 'Cold dwarf', absolute_mag: null, apparent_mag: null, stellar_observations: {
      infrared_photometry: { band: 'W2', instrument: 'WISE', wavelength_microns: 4.6, system: 'Vega', magnitude: 13.89, error_mag: 0.05,
        observed_on: ['2010-05-04'], reference: 'Reference', source_url: '', scope: 'Scope' } } }
    expect(magnitudeCardAvailable(coldDwarf)).toBe(true)
    expect(bandMagnitude(coldDwarf, 'W2')?.value).toBe(13.89)
  })

  it('keeps the selected star\'s V on another band\'s scale and drops the V-only benchmarks', () => {
    const red: Star = { ...sun, id: 'red', name: 'Red', apparent_mag: 11, unresolved_photometry: {
      magnitude_v: 11, error_mag: null, scope: 'Combined', source: 'Johnson photometry', source_url: null, johnson_magnitudes: { L: 4 } } }
    const points = magnitudePoints('apparent', red, sun, sun, undefined, undefined, 'L')
    expect(points.find(({ selected }) => selected)?.value).toBe(4)
    expect(points.find(({ reference }) => reference)).toMatchObject({ value: 11, name: 'V' })
    expect(points.some(({ id }) => id === 'venus')).toBe(false)
    expect(magnitudePoints('apparent', red, sun, sun).some(({ reference }) => reference)).toBe(false)
  })

  it('derives absolute magnitudes outside V from the apparent value and distance, with the Sun\'s published values', () => {
    expect(bandAbsoluteMagnitude(sun, 'K')?.value).toBe(3.27)
    expect(bandAbsoluteMagnitude(sun, 'V')?.value).toBe(4.83)
    const system: Star = { ...sirius, id: 'system-a', x_pc: 100, y_pc: 0, z_pc: 0,
      unresolved_photometry: { magnitude_v: 6.2, error_mag: null, scope: 'Combined A+B', source: 'Johnson photometry', source_url: null, johnson_magnitudes: { L: 4 } },
    }
    expect(bandAbsoluteMagnitude(system, 'L')).toMatchObject({ value: -1, scope: 'Combined A+B' })
    expect(bandAbsoluteMagnitude({ ...system, x_pc: 0 }, 'L')).toBeNull()
    const points = magnitudePoints('absolute', system, sun, sun, undefined, undefined, 'L')
    expect(points.find(({ id }) => id === 'sun')?.value).toBe(3.26)
    expect(points.some(({ reference }) => reference)).toBe(false)
  })
})
