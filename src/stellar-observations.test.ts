import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseStarCatalog } from './catalog'
import { parseObjectIdentities, supplementObjectIdentities } from './designations'
import { parseObjectStats, supplementObjectStats } from './object-stats'
import massData from './data/mass-models.json'
import { knownMass, massModel } from './stellar-mass'
import { supplementLongBaselineMotion, supplementMasses, supplementStellarObservations, supplementSurfaceGravity } from './stellar-observations'
import longBaselineData from './data/long-baseline-motion.json'
import type { Star } from './catalog-model'
import { mapComponentVisibility, starComponentIdentity } from './star-systems'
import { registerWavelengthBandData, shownInBand, WAVELENGTH_BANDS, wavelengthAbsoluteMagnitude } from './wavelength-vision'
import { specValues } from './spec-values'
import { completeCatalogCompanions } from './stellar-companions'
import { mergeCatalogStars, parseCatalogPayload } from './catalog-runtime'
import { DEFAULT_CATALOG_MANIFEST } from './catalog-manifest'
import { displayMotionForStar } from './astronomy'
import { magnitudeCardAvailable } from './magnitude-card'
import { massProperties } from './mass-properties'
import { missingCatalogMeasurements } from './catalog-source'
import observationData from './data/stellar-observations.json' with { type: 'json' }
import { radiusComparison, radiusStats } from './radius-comparison'
import { variabilityRange, variabilitySummary } from './magnitude-card'

const identities = parseObjectIdentities(JSON.parse(readFileSync(new URL('./data/object-designations.json', import.meta.url), 'utf8')))
const stats = parseObjectStats(JSON.parse(readFileSync(new URL('./data/object-stats.json', import.meta.url), 'utf8')))
const catalogs = ['stars.csv', 'catalogs/nearest-100/stars.csv', 'catalogs/nearest-1000/stars.csv'].map((path) => {
  const parsed = parseStarCatalog(readFileSync(new URL(`./data/${path}`, import.meta.url), 'utf8'))
  return { path, stars: supplementObjectStats(supplementObjectIdentities(parsed, identities), stats) }
})

describe('Eta Carinae', () => {
  const stars = supplementStellarObservations(parseStarCatalog(readFileSync(new URL('./data/catalogs/notable-distant-stars/stars.csv', import.meta.url), 'utf8')))
  const [sun, a, b] = ['sun', 'eta-carinae-a', 'eta-carinae-b'].map((id) => stars.find((star) => star.id === id)!) as [Star, Star, Star]

  it('shows a system with only a combined V as shared light, without color magnitudes', () => {
    const [primary, secondary] = ['hd-15558-a', 'hd-15558-b'].map((id) => stars.find((star) => star.id === id)!) as [Star, Star]
    expect([...mapComponentVisibility([primary, secondary])]).toEqual([1, 0])
    for (const component of [primary, secondary]) {
      expect(specValues(component, sun, 'ly')['apparent-mag']).toMatchObject({ text: '7.96', unresolved: true })
      expect(component.unresolved_photometry).not.toHaveProperty('johnson_magnitudes')
    }
  })

  it('shows historical system light on both cards and draws it only once in each band', () => {
    expect([...mapComponentVisibility([a, b])]).toEqual([1, 0])
    for (const component of [a, b]) {
      expect(component.absolute_mag).toBeNull()
      expect(component.apparent_mag).toBeNull()
      expect(magnitudeCardAvailable(component)).toBe(true)
      expect(specValues(component, sun, 'ly')).toMatchObject({
        'apparent-mag': { text: '6.21', unresolved: true, title: expect.stringContaining('A+B') },
        'system-mag-UB': { text: '6.37 / 6.82' }, 'system-mag-RI': { text: '4.90 / 4.41' },
        'system-mag-JHK': { text: '3.39 / 2.51 / 0.94' }, 'system-mag-LM': { text: '-1.71 / -3.20' },
      })
    }
    for (const { id } of WAVELENGTH_BANDS) {
      if (id !== 'visible') {
        registerWavelengthBandData(id, JSON.parse(readFileSync(new URL(`./data/wavelength/${id}.json`, import.meta.url), 'utf8')))
        const measurement = specValues(a, sun, 'ly', id)['band-value']!
        expect(measurement.text).not.toBe('—')
        expect(measurement.title).toContain('Eta Carinae')
        expect(specValues(b, sun, 'ly', id)['band-value']).toEqual(measurement)
      }
      expect(shownInBand(a, id)).toBe(true)
      expect(Number.isFinite(wavelengthAbsoluteMagnitude(a, id)), id).toBe(true)
      expect(wavelengthAbsoluteMagnitude(b, id), id).toBeNull()
    }
  })

  it('keeps wind layers, model ranges and luminosity limit separate from measured scalars', () => {
    // A's luminosity comes from the infrared light of its nebula (Hillier et al. 2001) and outranks the wind model's 4 million.
    for (const [star, luminosity_solar] of [[a, 5_000_000], [b, null]] as const) {
      expect(star).toMatchObject({ mass_solar: null, radius_solar: null, luminosity_solar, temperature_k: null, age_gyr: null })
      expect(specValues(star, sun, 'ly').age?.text).toBe('≈ 2–3 Myr')
    }
    expect(knownMass(a)).toBe(100)
    expect(knownMass(b)).toBeNull()
    expect(specValues(a, sun, 'ly')).toMatchObject({
      mass: { text: '100 M☉', label: 'Mass (model)' }, luminosity: { text: '5,000,000 L☉' },
      radius: { text: '128 / 742 R☉', label: 'Wind radii (model)' },
    })
    expect(specValues(b, sun, 'ly')).toMatchObject({
      mass: { text: '30–80 M☉' }, luminosity: { text: '≲ 1,000,000 L☉' },
      radius: { text: '14.3–23.6 R☉' }, 'spectral-type': { text: 'O (model)' },
    })
  })
})

describe('scoped WISE 0855-0714 observations', () => {
  it.each(catalogs)('adds the same sourced range and W2 photometry in $path without adopting them as V, scalar mass or RV', ({ stars }) => {
    const before = stars.find((star) => star.id === 'wise-0855-0714')!
    const completed = completeCatalogCompanions(supplementStellarObservations(stars))
    const wise = completed.find((star) => star.id === before.id)!
    expect(wise.stellar_observations?.mass_range).toMatchObject({
      min_jupiter: 3, max_jupiter: 10, status: 'model-derived',
      assumed_age_min_gyr: 1, assumed_age_max_gyr: 10,
      source_url: 'https://arxiv.org/pdf/1404.6501',
    })
    expect(wise.stellar_observations?.infrared_photometry).toMatchObject({
      instrument: 'WISE', band: 'W2', wavelength_microns: 4.6, system: 'Vega',
      magnitude: 13.89, error_mag: 0.05, observed_on: ['2010-05-04', '2010-11-11'],
    })
    expect(wise.stellar_observations?.infrared_photometry?.scope).toContain('subtracting the two stationary background sources')
    expect(wise.stellar_observations?.radial_velocity_review).toMatchObject({ status: 'withheld' })
    expect(wise).toMatchObject({ mass_solar: null, age_gyr: null, absolute_mag: null, apparent_mag: null,
      vx_kms: null, vy_kms: null, vz_kms: null })
    expect(wise.raw_astrometry).toEqual(before.raw_astrometry)
    expect(wise.radial_velocity_observation).toBeUndefined()
    // The card opens on the W2 snapshot; V stays unavailable.
    expect(magnitudeCardAvailable(wise)).toBe(true)
    expect(massProperties(wise)).toMatchObject({ mass: null, gravity: null, kilograms: null })
    for (const frame of ['solar', 'galactic'] as const) expect(displayMotionForStar(wise, frame)?.mode).toBe('transverse')
    expect(missingCatalogMeasurements(before, wise)).toEqual([])
    expect(completed).toHaveLength(completeCatalogCompanions(stars).length)
    const reviewedIds = new Set(Object.keys(observationData.objects))
    expect(completed.filter((star) => !reviewedIds.has(star.id))).toEqual(completeCatalogCompanions(stars).filter((star) => !reviewedIds.has(star.id)))
  })

  it.each(catalogs)('adopts the reviewed JWST-era physical values and marks modelled ones in $path', ({ stars }) => {
    const wise = supplementStellarObservations(stars).find((star) => star.id === 'wise-0855-0714')!
    expect(wise).toMatchObject({ temperature_k: 276, luminosity_solar: 6.0256e-8, constellation: 'Hydra' })
    // Stefan-Boltzmann scaling from the adopted inputs lands inside the 0.10-0.11 R☉ evolutionary prediction.
    expect(wise.radius_solar).toBeCloseTo(Math.sqrt(6.0256e-8) * (5772 / 276) ** 2, 8)
    expect(wise.radius_solar).toBeGreaterThan(0.1)
    expect(wise.radius_solar).toBeLessThan(0.11)
    expect(Math.hypot(wise.x_pc, wise.y_pc, wise.z_pc)).toBeCloseTo(1000 / 439, 5)
    expect(wise.notes).toContain('log(L/Lsun) = -8.57 +/- 0.06')
    const values = specValues(wise, stars.find((star) => star.id === 'sun')!, 'ly')
    expect(values.temperature).toMatchObject({ text: '276 K', unresolved: true, label: 'Temperature (model)' })
    expect(values.temperature!.title).toContain('Modelled, not measured.')
    expect(values.radius).toMatchObject({ text: '0.1 R☉', unresolved: true, label: 'Radius (model)' })
    expect(values.luminosity!.unresolved).toBeFalsy()
  })

  it('rejects a mismatched object identity and preserves the observations across payload loading and catalog merging', () => {
    const stars = supplementStellarObservations(catalogs[0]!.stars)
    const wise = stars.find((star) => star.id === 'wise-0855-0714')!
    expect(() => supplementStellarObservations([{ ...wise, name: 'Different object' }])).toThrow('identity drifted')
    expect(() => supplementStellarObservations([{ ...wise, designations: [] }])).toThrow('identity drifted')
    const loaded = parseCatalogPayload({ schemaVersion: 2, catalogId: DEFAULT_CATALOG_MANIFEST.id, sourceObjectCount: stars.length, stars }, DEFAULT_CATALOG_MANIFEST)
    expect(loaded.find((star) => star.id === wise.id)?.stellar_observations).toEqual(wise.stellar_observations)
    const { stellar_observations: _observations, ...withoutObservations } = wise
    expect(mergeCatalogStars([withoutObservations], [wise])[0]?.stellar_observations).toEqual(wise.stellar_observations)
  })
})

describe('cold brown dwarf enrichment', () => {
  it.each(catalogs.slice(1))('preserves J0722 model scenarios and both objects’ infrared scope in $path', ({ stars }) => {
    const completed = supplementStellarObservations(stars)
    const ugps = completed.find((star) => star.id === '10pc-0068')!
    const wise = completed.find((star) => star.id === '10pc-0084')!
    expect(ugps).toMatchObject({ temperature_k: null, mass_solar: null, radius_solar: null, age_gyr: null,
      metallicity_dex: null, absolute_mag: null, apparent_mag: null })
    expect(ugps.stellar_observations).toMatchObject({
      temperature_range: { min_k: 502, max_k: 539 },
      mass_range: { min_jupiter: 10.7, max_jupiter: 25.8, assumed_age_min_gyr: 1, assumed_age_max_gyr: 5 },
      radius_range: { min_jupiter: 0.886, max_jupiter: 1.0192 },
      infrared_photometry: { instrument: 'JWST/NIRISS', band: 'F480M', magnitude: 12.016, error_mag: 0.011 },
    })
    expect(ugps.raw_astrometry).toMatchObject({ radial_velocity_kms: 35.8, radial_velocity_error_kms: 0.16,
      radial_velocity_ref: '2023ApJ...953..170H' })
    expect(ugps.notes).toContain('46.9 +/- 2.5')
    expect(ugps.notes).toContain('https://arxiv.org/abs/1109.2897')
    expect(wise).toMatchObject({ temperature_k: 361, age_gyr: null, metallicity_dex: null,
      absolute_mag: null, apparent_mag: null, vx_kms: null, vy_kms: null, vz_kms: null })
    expect(wise.stellar_observations?.infrared_photometry).toMatchObject({ instrument: 'JWST/NIRCam',
      band: 'F480M', magnitude: 13.487, error_mag: 0.005 })
    expect(wise.notes).toContain('5 +/- 3 Gyr')
    expect(wise.raw_astrometry?.radial_velocity_kms).toBeNull()
    for (const star of [ugps, wise]) expect(magnitudeCardAvailable(star)).toBe(false)
    expect(massProperties(ugps).mass).toBeNull()
    expect(() => supplementStellarObservations([{ ...ugps, designations: ['WISE J163940.83-684738.6'] }])).toThrow('identity drifted')
    const loaded = parseCatalogPayload({ schemaVersion: 2, catalogId: DEFAULT_CATALOG_MANIFEST.id,
      sourceObjectCount: completed.length, stars: completed }, { ...DEFAULT_CATALOG_MANIFEST, objectCount: completed.length })
    expect(loaded.find((star) => star.id === ugps.id)?.stellar_observations).toEqual(ugps.stellar_observations)
  })
})

describe('rotation and variability observations', () => {
  const stars = completeCatalogCompanions(supplementStellarObservations(catalogs[2]!.stars))
  const byId = (id: string) => stars.find((star) => star.id === id)!

  it('flattens only published rapid rotators and keeps the catalog radius as the equatorial radius', () => {
    const vega = byId('cns5-4607')
    const sun = byId('sun')
    expect(vega.radius_solar).toBe(catalogs[2]!.stars.find((star) => star.id === vega.id)!.radius_solar)
    const comparison = radiusComparison(vega, sun, 'origin')
    expect(comparison.selected.polarRadiusKm! / comparison.selected.radiusKm!).toBeCloseTo(0.887, 3)
    expect(comparison.reference.polarRadiusKm).toBe(comparison.reference.radiusKm)
    const stats = radiusStats(comparison)
    expect(stats.find((row) => row.label === 'Rotation period')!.values.map(({ value }) => value)).toEqual(['17 h', '25.1 days'])
    expect(stats.find((row) => row.label === 'Equatorial velocity')!.values.map(({ value }) => value)).toEqual(['194 km/s', '2.02 km/s'])
    expect(radiusStats(radiusComparison(byId('cns5-0583'), sun, 'origin')).some((row) => row.label === 'Rotation period')).toBe(false)
  })

  it('keeps GCVS ranges as display metadata and plots only V-band ranges', () => {
    const proxima = byId('proxima-centauri')
    expect(proxima.stellar_observations?.variability).toMatchObject({ gcvs_name: 'V645 Cen', system: 'V' })
    expect(proxima.apparent_mag).toBeCloseTo(catalogs[2]!.stars.find((star) => star.id === proxima.id)!.apparent_mag!, 6)
    expect(variabilityRange(proxima.stellar_observations?.variability)).toEqual([10.43, 11.11])
    expect(variabilitySummary({ gcvs_name: 'omi Cet', type: 'M', system: 'V', max_mag: 2, min_mag: 10.1, period_days: 331.96 }))
      .toEqual({ range: '+2 to +10.1', detail: ' V · Mira · period 332 days' })
    const hipparcos = { gcvs_name: 'alf Eri', type: 'BE:', system: 'Hp', max_mag: 0.4, amplitude_mag: 0.06, period_days: 0.5 }
    expect(variabilityRange(hipparcos)).toBeNull()
    expect(variabilitySummary(hipparcos)).toEqual({ range: '+0.4, amplitude 0.06 mag', detail: ' Hipparcos Hp · Be star (uncertain) · period 12 h' })
  })
})

describe('measured surface gravity', () => {
  it('attaches the selected paper without its source record, and leaves other fields alone', () => {
    const stars = catalogs[1]!.stars
    const before = stars.find((star) => star.id === '10pc-0029')!
    const after = supplementSurfaceGravity(stars).find((star) => star.id === before.id)!
    expect(after.stellar_observations?.surface_gravity).toEqual({ log_g: 4.63, reference: '2025A&A...698A..93J', measurements: 27, scatter_dex: 0.105 })
    expect({ ...after, stellar_observations: undefined }).toEqual({ ...before, stellar_observations: undefined })
  })
})

describe('model masses', () => {
  it('moves evolution-model masses out of mass_solar and keeps measured ones', () => {
    const stars = catalogs.flatMap(({ stars }) => stars)
    const supplemented = supplementMasses(completeCatalogCompanions(stars))
    const find = (id: string) => supplemented.find((star) => star.id === id)!
    const vega = find('cns5-4607')
    expect(vega.mass_solar).toBeNull()
    expect(knownMass(vega)).toBe(2.51)
    expect(massModel(vega)).toMatchObject({ value_solar: 2.51, reference: expect.stringContaining('Allende Prieto'), scope: expect.stringContaining('evolution models') })
    // A binary orbit and the empirical Mann et al. relation are not evolution models.
    expect(find('sirius-a').mass_solar).toBe(2.063)
    expect(find('10pc-0102').mass_solar).toBe(0.4221)
    expect(massModel(find('sirius-a'))).toBeUndefined()
    // A TESS mass replaces a model value, which stays in the notes.
    const [id, seismic] = Object.entries(massData.measured as Record<string, { value_solar: number; superseded?: { value_solar: number } }>).find(([, entry]) => entry.superseded)!
    const replaced = supplementMasses([{ ...vega, id, stellar_observations: undefined, mass_solar: seismic.superseded!.value_solar }])[0]!
    expect(replaced).toMatchObject({ mass_solar: seismic.value_solar, notes: expect.stringContaining(`replaces the stellar-evolution model value of ${seismic.superseded!.value_solar} M_sun`) })
    expect(massModel(replaced)).toBeUndefined()
    expect(() => supplementMasses([{ ...stars.find((star) => star.id === 'cns5-4607')!, mass_solar: 3 }])).toThrow('drifted')
  })
})

describe('long-baseline proper motions', () => {
  const star = (pm: [number, number], distance = 1) => ({ id: 'hip-test', name: 'Test', notes: 'Note.', x_pc: distance, y_pc: 0, z_pc: 0, vx_kms: 1, vy_kms: 2, vz_kms: 3,
    raw_astrometry: { pm_ra_cosdec_masyr: pm[0], pm_dec_masyr: pm[1], astrometry_ref: 'Gaia' } }) as unknown as Star
  it('leaves stars without a reviewed entry unchanged', () => {
    const input = star([1, 2])
    expect(supplementLongBaselineMotion([input])[0]).toBe(input)
  })
  it('replaces the motion of an adopted star and refuses a drifted input', () => {
    const [id, entry] = Object.entries(longBaselineData.objects).find(([candidate]) => !starComponentIdentity(candidate))! as [string, { previous: number[]; pm_ra_cosdec_masyr: number; delta_velocity_kms: number[]; distance_pc: number }]
    const [result] = supplementLongBaselineMotion([{ ...star([entry.previous[0]!, entry.previous[1]!], entry.distance_pc), id }])
    expect(result!.raw_astrometry!.pm_ra_cosdec_masyr).toBe(entry.pm_ra_cosdec_masyr)
    expect(result!.vx_kms).toBeCloseTo(1 + entry.delta_velocity_kms[0]!, 5)
    // A star placed twice as far moves twice as fast across the sky for the same proper-motion change.
    const [farther] = supplementLongBaselineMotion([{ ...star([entry.previous[0]!, entry.previous[1]!], 2 * entry.distance_pc), id }])
    expect(farther!.vx_kms).toBeCloseTo(1 + 2 * entry.delta_velocity_kms[0]!, 5)
    expect(result!.notes).toContain(String(entry.previous[0]))
    expect(() => supplementLongBaselineMotion([{ ...star([entry.previous[0]! + 1, entry.previous[1]!]), id }])).toThrow(/drifted/)
  })
})
