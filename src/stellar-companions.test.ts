import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import type { Star } from './catalog-model'
import { parseStarCatalog } from './catalog'
import { completeCompanionRecords } from './companion-records'
import { completeCatalogCompanions } from './stellar-companions'
import { indexStarSystems, reviewedStarSystems, starComponentIdentity } from './star-systems'
import { mergeCatalogStars } from './catalog-runtime'
import { mkPoint } from './mk-diagram'
import { catalogMeasurement, missingCatalogMeasurements, withoutRetiredValues } from './catalog-source'
import { parseObjectStats, supplementObjectStats } from './object-stats'
import { parseObjectIdentities, supplementObjectIdentities } from './designations'
import { apparentVisualMagnitude } from './astronomy'
import { spaceMotionForStar } from './space-motion'

const retirements = JSON.parse(readFileSync(new URL('../catalog-work/reviewed-data-retirements.json', import.meta.url), 'utf8')).retirements

const bright = parseStarCatalog(readFileSync(new URL('../catalog-work/bright-stars/retired-catalog/stars.csv', import.meta.url), 'utf8'))
const western = parseStarCatalog(readFileSync(new URL('./data/catalogs/western-constellation-stars/stars.csv', import.meta.url), 'utf8'))
const dubhe = bright.find((star) => star.id === 'bright-dubhe')!
const sun = bright.find((star) => star.id === 'sun')!

describe('component coverage shared by every catalog', () => {
  it('finds a companion that a catalog carries under an alternate ID', () => {
    const pool = new Map(completeCatalogCompanions([{ id: 'capella-ab', name: 'Capella Ab' } as Star]).map((star) => [star.id, star]))
    const primary = { ...pool.get('cns5-1318')!, id: 'hip-24608' }
    pool.delete('cns5-1318')
    pool.set(primary.id, primary)
    const ids = completeCompanionRecords([pool.get('capella-ab')!], pool).map((star) => star.id)
    expect(ids.sort()).toEqual(['capella-ab', 'cns5-1323', 'cns5-1324', 'hip-24608'])
  })

  it('withdraws the unconfirmed Wasat Ab and keeps the eclipses of HD 9770 on its B component', () => {
    const pool = JSON.parse(readFileSync(new URL('./data/stellar-companions.json', import.meta.url), 'utf8')) as { stars: Star[] }
    const wasat = reviewedStarSystems.find((system) => system.id === 'msc-07201+2159')!
    expect(wasat.components.map(({ starId, label }) => [starId, label])).toEqual([['hip-35550', 'A'], ['msc-07201+2159-b', 'B']])
    const labels = (id: string) => pool.stars.find((star) => star.id === id)!.subtypes
    expect(labels('hip-35550')).toEqual(['Main-sequence'])
    expect(labels('cns5-0396')).toEqual(['Spectroscopic binary'])
    expect(labels('orb6-01350-2955-a-b-b')).toContain('Eclipsing binary')
  })

  it.each([['bright stars', bright], ['constellation stars', western]])('exposes the reviewed Castor and Spica individuals in %s', (_label, input) => {
    const completed = completeCatalogCompanions(input)
    const byId = new Map(completed.map((star) => [starComponentIdentity(star.id)?.canonicalStarId ?? star.id, star]))
    const ca = byId.get('msc-07346+3153-c')!, cb = byId.get('msc-07346+3153-cb')!
    expect(ca).toMatchObject({ name: 'Castor Ca', mass_solar: .60597, radius_solar: .614, apparent_mag: null })
    expect(cb).toMatchObject({ name: 'Castor Cb', mass_solar: .60633, radius_solar: .612, apparent_mag: null })
    expect(indexStarSystems(completed).get(ca.id)?.components.map((component) => component.label))
      .toEqual(['Aa', 'Ab', 'Ba', 'Bb', 'Ca', 'Cb'])
    for (const star of [ca, cb]) {
      expect(star.unresolved_photometry?.scope).toContain('Ca+Cb')
      expect(star.catalog_sources?.some((source) => source.record.name === 'Castor C')).toBe(true)
      expect(star.notes).toContain('adopted common atmosphere parameter')
    }
    const a = byId.get('bright-spica')!, b = byId.get('msc-13252-1110-ab')!
    expect(a).toMatchObject({ name: 'Spica Aa', mass_solar: 11.43, radius_solar: 7.47, temperature_k: 25300, apparent_mag: null })
    expect(b).toMatchObject({ name: 'Spica Ab', mass_solar: 7.21, radius_solar: 3.74, temperature_k: 20900, apparent_mag: null })
    expect(byId.has('msc-13252-1110-ac')).toBe(true)
    expect(a.catalog_sources?.some((source) => source.record.name === 'Spica Aab')).toBe(true)
    for (const source of input.filter((star) => ['bright-spica', 'hip-65474'].includes(star.id))) {
      expect(missingCatalogMeasurements(source, byId.get('bright-spica')!)).toEqual([])
    }
  })

  it('keeps Nunki model masses distinct from total dynamical mass and updates the beta Aur solution', () => {
    const stars = new Map(completeCatalogCompanions(bright).map((star) => [star.id, star]))
    for (const [id, mass, radius] of [['bright-nunki', 6.5, 4.1], ['msc-18553-2618-ab', 6.3, 3.9]] as const) {
      const star = stars.get(id)!
      expect(star.mass_solar).toBe(mass)
      expect(star.radius_solar).toBe(radius)
      expect(star.luminosity_solar).toBeNull()
      expect(star.notes).toContain('total binary mass')
    }
    expect(stars.get('bright-menkalinan')).toMatchObject({ mass_solar: 2.359, radius_solar: 2.752 })
    expect(stars.get('orb6-05595+4457-aa-ab-ab')).toMatchObject({ mass_solar: 2.293, radius_solar: 2.622 })
    expect(stars.get('orb6-05595+4457-aa-ab-ab')?.temperature_k).toBe(Math.round(9350 * .997543))
  })

  it.each(['nearest-100', 'nearest-1000'])('applies reviewed component gap repairs and preserves pair flux in %s', (catalog) => {
    const input = parseStarCatalog(readFileSync(new URL(`./data/catalogs/${catalog}/stars.csv`, import.meta.url), 'utf8'))
    const stars = new Map(completeCatalogCompanions(input).map((star) => [star.id, star]))
    for (const [aId, bId, aMass, bMass, pairV, deltaV] of [
      ['10pc-0066', '10pc-0067', .223, .109, 11.14, 3.08],
      ['10pc-0074', '10pc-0075', .1379, .1258, 12.47, -.01],
      ['10pc-0087', '10pc-0088', .120, .081, 13.41, 3.29],
    ] as const) {
      const a = stars.get(aId)!, b = stars.get(bId)!
      expect(a.mass_solar).toBe(aMass)
      expect(b.mass_solar).toBe(bMass)
      expect(b.apparent_mag! - a.apparent_mag!).toBeCloseTo(deltaV, 8)
      expect(-2.5 * Math.log10(10 ** (-.4 * a.apparent_mag!) + 10 ** (-.4 * b.apparent_mag!)))
        .toBeCloseTo(pairV, 8)
      for (const star of [a, b]) {
        expect(star.absolute_mag).not.toBeNull()
        expect(star.notes).not.toContain('multi-star system V withheld')
      }
    }
    expect(stars.get('10pc-0030')?.mass_solar).toBe(.6289) // 61 Cyg B is the fit's primary.
    expect(stars.get('10pc-0110')).toMatchObject({ mass_solar: .573, radius_solar: .01308, luminosity_solar: .01349 })
  })

  it('keeps reviewed component gap repairs exact through hierarchical and filtered component completion', () => {
    const pool = JSON.parse(readFileSync(new URL('./data/stellar-companions.json', import.meta.url), 'utf8')) as { stars: typeof bright }
    const byId = new Map(pool.stars.map((star) => [star.id, star]))
    for (const [id, mass] of [['cns5-0155', .405], ['gj-22-c', .157],
      ['cns5-4014', .379], ['msc-16240+4822-ab', .114],
      ['cns5-5064', .237], ['orb6-20298+0941-a-b-b', .114]] as const) {
      const star = byId.get(id)!
      expect(star.mass_solar).toBe(mass)
      expect(completeCatalogCompanions([star]).find((candidate) => candidate.id === id)?.mass_solar).toBe(mass)
    }
    expect(byId.get('cns5-3857')).toMatchObject({ temperature_k: 3571, mass_solar: .2883,
      radius_solar: .296, luminosity_solar: .0105504 })
    // These source rows are flagged or aggregated; the exception must not spread.
    for (const id of ['cns5-3682', 'cns5-1155', 'cns5-1702', 'hd-50281-bb']) {
      expect(byId.get(id)?.mass_solar, id).toBeNull()
    }
    expect(byId.get('10pc-0035')?.spectral_type).toBe('M1.0V')
    expect(byId.get('10pc-0089')?.spectral_type).toBe('M5.5V')
  })

  it.each(['nearest-100', 'nearest-1000'])('keeps reviewed Kruger 60 components and source motion intact in %s', (catalog) => {
    const input = parseStarCatalog(readFileSync(new URL(`./data/catalogs/${catalog}/stars.csv`, import.meta.url), 'utf8'))
    const expanded = completeCatalogCompanions(input)
    const review = JSON.parse(readFileSync(new URL('../catalog-work/shared-enrichment/kruger-60-review.json', import.meta.url), 'utf8'))
    const provenance = JSON.parse(readFileSync(new URL('./data/catalogs/nearest-100/provenance.json', import.meta.url), 'utf8'))
    const a = expanded.find((star) => star.id === '10pc-0061')!
    const b = expanded.find((star) => star.id === '10pc-0062')!
    expect(a).toMatchObject({ name: 'Kruger 60 A', spectral_type: 'M3V', temperature_k: 3342,
      mass_solar: .268, radius_solar: .3085, luminosity_solar: .00983, age_gyr: null, metallicity_dex: null })
    expect(b).toMatchObject({ name: 'DO Cep', spectral_type: 'M4V', temperature_k: 3097,
      mass_solar: .172, radius_solar: .2085, luminosity_solar: .00393, age_gyr: null,
      metallicity_dex: -.25, metallicity_kind: '[Fe/H]' })
    for (const star of [a, b]) {
      const before = review.objects[star.id].previousEffectiveComponent
      // The reviewed Gaia DR4 pair parallax (2026-12-05) moved both stars along the line of sight; provenance keeps the replaced values.
      const { distanceScale, previousValues } = provenance.objects.find((object: { id: string }) => object.id === star.id).gaiaDr4Parallax
      expect(star.raw_astrometry).toEqual({ ...before.raw_astrometry, parallax_mas: 247.1034, parallax_error_mas: .0744,
        astrometry_ref: expect.stringMatching(/^2018yCat\.1345\.\.\.\.0G; parallax Gaia DR4 /) })
      for (const field of ['parallax_mas', 'parallax_error_mas'] as const) expect(Number(previousValues[field])).toBe(before.raw_astrometry[field])
      for (const field of ['x_pc', 'y_pc', 'z_pc', 'vx_kms', 'vy_kms', 'vz_kms'] as const) expect(Number(previousValues[field])).toBe(before[field])
      for (const field of ['x_pc', 'y_pc', 'z_pc'] as const) expect(star[field]).toBeCloseTo(before[field] * distanceScale, 6)
      // The line-of-sight velocity does not depend on distance.
      const radial = (value: typeof star) => (value.x_pc * value.vx_kms! + value.y_pc * value.vy_kms! + value.z_pc * value.vz_kms!)
        / Math.hypot(value.x_pc, value.y_pc, value.z_pc)
      expect(radial(star)).toBeCloseTo(radial(before), 4)
      expect(star.subtypes).toContain('Main-sequence')
      expect(star.notes).not.toContain('multi-star system V withheld')
      const source = input.find((candidate) => candidate.id === star.id)!
      expect(missingCatalogMeasurements(source, star)).toEqual([])
      expect(apparentVisualMagnitude(star.absolute_mag, Math.hypot(star.x_pc, star.y_pc, star.z_pc)))
        .toBeCloseTo(star.apparent_mag!, 6)
    }
    expect(b.subtypes).toContain('Eruptive variable')
    expect(b.apparent_mag! - a.apparent_mag!).toBeCloseTo(1.61, 5)
    // Deblended components must reproduce the observed system flux, not each inherit it.
    expect(-2.5 * Math.log10(10 ** (-.4 * a.apparent_mag!) + 10 ** (-.4 * b.apparent_mag!)))
      .toBeCloseTo(9.57, 6)
  })

  it('recovers individual Orion photometry from the final adopted component distances', () => {
    const inputs = [...bright, ...western.filter((star) => star.id === 'hip-26207')]
    const components = completeCatalogCompanions(inputs)
    // Alnitak Aa: Tycho V of the unresolved A split by the interferometric Aa-Ab difference (reviewed 2026-12-03).
    for (const [id, magnitude] of [['bright-alnitak', 2.03], ['bright-mintaka', 2.76], ['hip-26207', 3.47]] as const) {
      const star = components.find((star) => star.id === id)!
      const distance = Math.hypot(star.x_pc, star.y_pc, star.z_pc)
      expect(star.apparent_mag, star.name).toBe(magnitude)
      expect(apparentVisualMagnitude(star.absolute_mag, distance), star.name).toBeCloseTo(magnitude, 6)
    }
  })

  it('retains Furud source photometry without assigning unresolved flux to Aa/Ab', () => {
    const furud = western.find((star) => star.id === 'hip-30122')!
    const expanded = completeCatalogCompanions([furud])
    const a = expanded.find((star) => star.id === furud.id)!
    const b = expanded.find((star) => star.name === 'Furud Ab')!
    // Aa dominates the single-lined pair's light, so it takes the row's pulsation; both stars are the spectroscopic pair.
    expect(a).toMatchObject({ spectral_type: 'B2.5V', subtypes: ['Main-sequence', 'Pulsating variable', 'Spectroscopic binary'],
      apparent_mag: null, absolute_mag: null, mass_solar: null, luminosity_solar: null,
      unresolved_photometry: { magnitude_v: 2.99, error_mag: .01 } })
    expect(a.unresolved_photometry?.scope).toContain('Aa+Ab')
    // The rejected SED-fit luminosity and radius are retired, so nothing can display them.
    const [shipped] = withoutRetiredValues([a], retirements)
    expect(furud).toMatchObject({ luminosity_solar: null, radius_solar: null })
    expect(catalogMeasurement(shipped!, 'luminosity_solar')).toBeNull()
    expect(catalogMeasurement(shipped!, 'radius_solar')).toBeNull()
    expect(shipped!.catalog_sources?.some((source) => source.record.luminosity_solar != null || source.record.radius_solar != null)).toBe(false)
    expect(catalogMeasurement(a, 'absolute_mag')).toBe(furud.absolute_mag)
    expect(catalogMeasurement(a, 'temperature_k')).toBe(18500)
    expect(missingCatalogMeasurements(furud, a)).toEqual([])
    expect(b).toMatchObject({ apparent_mag: null, absolute_mag: null, spectral_type: null, subtypes: ['Spectroscopic binary'] })
    // Ab sits at Aa's position, so it refers to the pair's light there without drawing it again.
    expect(b.unresolved_photometry).toEqual({ ...a.unresolved_photometry, map_star_id: a.id })
    expect(b.catalog_sources?.every((source) => source.catalog_id === 'constellation-motion-before-20261019')).toBe(true)
    expect(completeCatalogCompanions([b]).find((star) => star.id === furud.id)).toEqual(a)
  })

  it('preserves every known source measurement and uncertainty across all bundled catalogs', () => {
    const identities = parseObjectIdentities(JSON.parse(readFileSync(new URL('./data/object-designations.json', import.meta.url), 'utf8')))
    const stats = parseObjectStats(JSON.parse(readFileSync(new URL('./data/object-stats.json', import.meta.url), 'utf8')))
    const csv = (id: string) => readFileSync(new URL(`./data/catalogs/${id}/stars.csv`, import.meta.url), 'utf8')
    // An extending catalog's CSV holds only additions to its base catalog.
    const catalogs = [parseStarCatalog(readFileSync(new URL('./data/stars.csv', import.meta.url), 'utf8')),
      ...readdirSync(new URL('./data/catalogs/', import.meta.url)).map((id) => {
        const base = JSON.parse(readFileSync(new URL(`./data/catalogs/${id}/catalog.json`, import.meta.url), 'utf8')).extends as string | undefined
        return parseStarCatalog(csv(id), base ? parseStarCatalog(csv(base)) : undefined)
      })]
    for (const catalog of catalogs) {
      const original = supplementObjectStats(supplementObjectIdentities(catalog, identities), stats)
      const expanded = new Map(completeCatalogCompanions(original).map((star) => [star.id, star]))
      for (const source of original) {
        expect(expanded.has(source.id), source.id).toBe(true)
        expect(missingCatalogMeasurements(source, expanded.get(source.id)!), source.id).toEqual([])
      }
    }
  })

  it('detects replacement loss of physical values and nested astrometric uncertainties', () => {
    // Dabih Aa withholds the blended temperature and takes MSC's parallax, which has no error.
    const source = western.find((star) => star.id === 'hip-100345')!
    const a = completeCatalogCompanions([source])[0]!
    expect(missingCatalogMeasurements(source, { ...a, catalog_sources: undefined })).toContain('temperature_k')
    expect(missingCatalogMeasurements(source, { ...a, catalog_sources: undefined })).toContain('raw_astrometry.parallax_error_mas')
    expect(missingCatalogMeasurements(source, a)).toEqual([])
  })

  it('retains new input measurements when a bundled component lacks them', () => {
    const furud = western.find((star) => star.id === 'hip-30122')!
    const input = { ...furud, mass_solar: 7.7 }
    const expanded = completeCatalogCompanions([input])
    const a = expanded[0]!
    expect(a.mass_solar).toBeNull()
    expect(catalogMeasurement(a, 'mass_solar')).toBe(7.7)
    expect(missingCatalogMeasurements(input, a)).toEqual([])
    expect(completeCatalogCompanions(expanded)).toEqual(expanded)
    expect(expanded.find((star) => star.name === 'Furud Ab')?.catalog_sources?.some((source) => source.record.mass_solar === 7.7)).toBe(false)
  })

  it('carries a split row\'s labels to the components they describe, or queues them for review', () => {
    const pool = JSON.parse(readFileSync(new URL('./data/stellar-companions.json', import.meta.url), 'utf8')) as { stars: Star[] }
    const audit = JSON.parse(readFileSync(new URL('../catalog-work/star-systems/catalog-companions-audit.json', import.meta.url), 'utf8'))
    const subtypes = (id: string) => pool.stars.find((star) => star.id === id)!.subtypes
    // Spectral-range classes go to the one component whose own spectrum fits.
    expect(subtypes('hip-17851')).toEqual(expect.arrayContaining(['Be star', 'Chemically peculiar', 'Eruptive variable']))
    expect(subtypes('msc-03492+2408-ab')).toEqual([])
    expect(subtypes('hip-18532')).toContain('Beta Cephei variable')
    // Pair labels go to both stars of the eclipsing pair, not to the wider B.
    expect(subtypes('bright-algol')).toContain('Eclipsing binary')
    expect(subtypes('msc-03082+4057-ab')).toContain('Eclipsing binary')
    expect(subtypes('msc-03082+4057-b')).not.toContain('Eclipsing binary')
    // Two B stars of comparable brightness both fit Beta Cephei: Spica's stays for review.
    expect(subtypes('bright-spica')).not.toContain('Beta Cephei variable')
    expect(audit.subtypeReviewQueue).toContainEqual(expect.objectContaining({ componentId: 'bright-spica', label: 'Beta Cephei variable' }))
  })

  it('classifies new components from their own spectra while keeping ambiguous stages unavailable', () => {
    const pool = JSON.parse(readFileSync(new URL('./data/stellar-companions.json', import.meta.url), 'utf8')) as { stars: typeof bright }
    const byId = new Map(pool.stars.map((star) => [star.id, star]))
    // Luminosity classes come from the component's own spectrum; its split row may add other labels.
    const classes = new Set(['Main-sequence', 'Subgiant', 'Giant', 'Bright giant', 'Supergiant', 'Subdwarf'])
    const stage = (id: string) => byId.get(id)?.subtypes?.filter((label) => classes.has(label.replace(/ candidate$/, '')))
    expect(stage('hip-45336')).toEqual(['Main-sequence'])
    expect(stage('hip-112158')).toEqual(['Bright giant'])
    expect(stage('orb6-16003-2237-a-b-b')).toEqual(['Main-sequence'])
    expect(stage('cns5-2182')).toEqual([]) // IV-V cannot select one stage.
    const individual = pool.stars.filter((star) => star.apparent_mag != null)
    expect(individual.every((star) => star.unresolved_photometry === undefined)).toBe(true)
  })

  it.each([
    ['Achernar', 'bright-achernar', ['A', 'B']],
    ['Porrima', 'hip-61941', ['A', 'B']],
    ['Sabik', 'bright-sabik', ['A', 'B']],
    ['Ascella', 'bright-ascella', ['A', 'B']],
    ['Rasalhague', 'bright-rasalhague', ['A', 'B']],
    ['Mu Velorum', 'bright-mu-velorum', ['A', 'B']],
    ['Alhena', 'bright-alhena', ['Aa', 'Ab']],
    ['Chamukuy', 'hip-20894', ['Aa', 'Ab']],
  ])('loads the detected components of %s despite its single catalog spectrum', (_name, id, labels) => {
    const parent = [...bright, ...western].find((star) => star.id === id)!
    const expanded = completeCatalogCompanions([parent])
    expect(indexStarSystems(expanded).get(parent.id)?.components.map((member) => member.label)).toEqual(labels)
    expect(completeCatalogCompanions(expanded)).toEqual(expanded)
    const secondary = expanded.find((star) => star.id !== parent.id)!
    expect(completeCatalogCompanions([secondary])[0]!.id).toBe(secondary.id)
    expect(spaceMotionForStar(expanded[0]!)).toMatchObject({ systemicMotion: true, label: 'System bulk motion' })
  })

  it('loads reviewed Dschubba properties from either catalog while retaining direct B selection', () => {
    const fromBright = completeCatalogCompanions([bright.find((star) => star.id === 'bright-dschubba')!])
    const fromWestern = completeCatalogCompanions([western.find((star) => star.id === 'hip-78401')!])
    for (const expanded of [fromBright, fromWestern]) {
      const a = expanded.find((star) => star.name === 'Dschubba A')!
      const b = expanded.find((star) => star.name === 'Dschubba B')!
      expect(a).toMatchObject({ spectral_type: 'B0.3IV', temperature_k: 29700,
        mass_solar: 15.3, luminosity_solar: 28000, age_gyr: .0073 })
      expect(a.radius_solar).toBeCloseTo(Math.sqrt(28000) / (29700 / 5772) ** 2, 7)
      expect(b).toMatchObject({ spectral_type: 'B1-3V', mass_solar: 8.2,
        temperature_k: null, luminosity_solar: null, radius_solar: null, age_gyr: null,
        apparent_mag: null, absolute_mag: null })
      expect(spaceMotionForStar(b).label).toBe('System bulk motion')
      expect(completeCatalogCompanions([b])[0]).toMatchObject({ id: b.id, mass_solar: 8.2 })
    }
    expect(mergeCatalogStars(fromBright, fromWestern)).toHaveLength(2)
  })

  it('uses individual eclipsing-binary values and preserves unresolved source gaps', () => {
    const expanded = completeCatalogCompanions([bright.find((star) => star.id === 'bright-menkalinan')!])
    expect(expanded.map((star) => star.mass_solar)).toEqual([2.359, 2.293])
    expect(expanded.map((star) => star.radius_solar)).toEqual([2.752, 2.622])
    expect(expanded[0]?.temperature_k).toBe(9350)
    expect(expanded[1]?.temperature_k).toBe(Math.round(9350 * .997543))
    expect(expanded.map((star) => star.apparent_mag)).toEqual([2.602, 2.705])
    const unreviewed = completeCatalogCompanions([western.find((star) => star.id === 'hip-61941')!])
    expect(unreviewed[0]).toMatchObject({ mass_solar: null, luminosity_solar: null, radius_solar: null })
  })

  it('keeps the per-component gap audit synchronized with the generated pool', () => {
    const pool = JSON.parse(readFileSync(new URL('./data/stellar-companions.json', import.meta.url), 'utf8')) as { stars: typeof bright }
    const audit = JSON.parse(readFileSync(new URL('../catalog-work/star-systems/catalog-companions-audit.json', import.meta.url), 'utf8')) as {
      propertyCoverage: { fields: (keyof typeof bright[number])[]; available: Record<string, number>;
        withoutProperties: string[]; missingByComponent: Record<string, string[]> }
    }
    for (const field of audit.propertyCoverage.fields) {
      expect(audit.propertyCoverage.available[field]).toBe(pool.stars.filter((star) => star[field] !== null).length)
    }
    for (const star of pool.stars) {
      const missing = audit.propertyCoverage.fields.filter((field) => star[field] === null)
      expect(audit.propertyCoverage.missingByComponent[star.id] ?? []).toEqual(missing)
      expect(audit.propertyCoverage.withoutProperties.includes(star.id)).toBe(missing.length === audit.propertyCoverage.fields.length)
    }
  })

  it('closes over every newly authored detected pair in the source coverage audit', () => {
    const audit = JSON.parse(readFileSync(new URL('../catalog-work/star-systems/catalog-companions-audit.json', import.meta.url), 'utf8')) as {
      ordinaryBinaryCoverage: { decision: string; systemId?: string; labels: string[] }[]
    }
    const detected = audit.ordinaryBinaryCoverage.filter((pair) => pair.decision === 'authored-detected-pair')
    expect(detected.length).toBeGreaterThan(50)
    const pool = JSON.parse(readFileSync(new URL('./data/stellar-companions.json', import.meta.url), 'utf8')) as { stars: typeof bright }
    for (const pair of detected) {
      const system = reviewedStarSystems.find((system) => system.id === pair.systemId)!
      // The nearby-companion review can split a member further or add a wide one.
      const labels = system.components.map((component) => component.label)
      for (const label of pair.labels) expect(labels.some((member) => member.startsWith(label)), `${system.id} ${label}`).toBe(true)
      for (const component of system.components) {
        const star = pool.stars.find((star) => star.id === component.starId)!
        const expanded = completeCatalogCompanions([star])
        expect(expanded[0]!.id).toBe(star.id)
        expect(indexStarSystems(expanded).get(star.id)?.components.map((member) => member.label)).toEqual(labels)
      }
    }
  })

  it('recognizes Adhara A/B from both catalogs and merges their exact component identities', () => {
    const fromBright = completeCatalogCompanions([bright.find((star) => star.id === 'bright-adhara')!])
    const fromWestern = completeCatalogCompanions([western.find((star) => star.id === 'hip-33579')!])
    for (const expanded of [fromBright, fromWestern]) {
      expect(expanded).toHaveLength(2)
      expect(expanded[0]!.name).toBe('Adhara A')
      expect(indexStarSystems(expanded).get(expanded[0]!.id)?.components.map((member) => member.label)).toEqual(['A', 'B'])
      const b = expanded.find((star) => star.id === 'adhara-b')!
      // B's values come from its own Gaia source, never from the 22,000 K primary.
      expect(b).toMatchObject({ name: 'Adhara B', spectral_type: null,
        temperature_k: 7013, mass_solar: null, radius_solar: 1.591,
        luminosity_solar: 5.504, metallicity_dex: null, age_gyr: null, apparent_mag: 8.452 })
      expect(b.raw_astrometry).toMatchObject({ parallax_mas: 7.6159, radial_velocity_kms: 27.3 })
      expect(spaceMotionForStar(b).label).toBe('System bulk motion')
      expect(b.designations).toContain('Gaia DR3 5608832155887268480')
      expect(b.x_pc).not.toBe(expanded[0]!.x_pc)
      expect(completeCatalogCompanions(expanded)).toEqual(expanded)
      const direct = completeCatalogCompanions([b])
      expect(direct[0]!.id).toBe('adhara-b')
      expect(indexStarSystems(direct).get(b.id)?.components).toHaveLength(2)
    }
    expect(starComponentIdentity('hip-33579')).toMatchObject({ canonicalStarId: 'bright-adhara', label: 'A' })
    expect(mergeCatalogStars(fromBright, fromWestern)).toHaveLength(2)
  })

  it('loads faint and unclassified companions with their own records and no primary-property copying', () => {
    const expanded = completeCatalogCompanions([sun, dubhe])
    const a = expanded.find((star) => star.id === dubhe.id)!
    const b = expanded.find((star) => star.name === 'Dubhe B')!
    expect(a).toMatchObject({ name: 'Dubhe A', spectral_type: 'G9III', apparent_mag: 1.87, mass_solar: 4.25 })
    expect(b).toMatchObject({ spectral_type: 'A7.5', apparent_mag: 4.86, mass_solar: null, luminosity_solar: null })
    expect(mkPoint(a)).toMatchObject({ luminosityClass: 'III' })
    expect(mkPoint(b)).toBeNull()
    expect(indexStarSystems(expanded).get(b.id)?.components.map((member) => member.label)).toEqual(['A', 'B', 'Ca', 'Cb', 'D'])
  })

  it('retains the directly loaded B component and closes over the rest of its system', () => {
    const b = completeCatalogCompanions([sun, dubhe]).find((star) => star.name === 'Dubhe B')!
    const expanded = completeCatalogCompanions([sun, b])
    expect(expanded[1]!.id).toBe(b.id)
    expect(expanded.filter((star) => star.name === 'Dubhe A')).toHaveLength(1)
    expect(starComponentIdentity(b.id)).toMatchObject({ name: 'Dubhe', label: 'B' })
  })

  it('loads the three measured 1 Gem masses without copying primary properties into Ba/Bb', () => {
    const expanded = completeCatalogCompanions([western.find((star) => star.id === 'hip-28734')!])
    const system = indexStarSystems(expanded).get('hip-28734')!
    expect(system.components.map((member) => member.label)).toEqual(['A', 'Ba', 'Bb'])
    expect(system.components.map((member) => member.star.mass_solar)).toEqual([1.94, 1.707, 1.012])
    const ba = expanded.find((star) => star.name === '1 Gem Ba')!
    const bb = expanded.find((star) => star.name === '1 Gem Bb')!
    expect(ba.spectral_type).toBe('F6IV')
    expect(bb.spectral_type).toBe('G2V?')
    expect(mkPoint(ba)).toMatchObject({ luminosityClass: 'IV' })
    for (const companion of [ba, bb]) {
      expect(companion).toMatchObject({ radius_solar: null, luminosity_solar: null, metallicity_dex: null, age_gyr: null })
    }
    // Ba's temperature is modelled from its own F6IV class, not copied from A (G5III).
    expect(ba.temperature_k).not.toBe(system.components[0]!.star.temperature_k)
    expect(ba.stellar_observations?.modelled_values?.temperature_k?.status).toBe('model-derived')
    expect(bb.temperature_k).toBeNull()
    expect(completeCatalogCompanions([bb])[0]).toMatchObject({ id: bb.id, mass_solar: 1.012 })
  })

  it('keeps alternate selection IDs stable and merges shared-position components individually', () => {
    const fromWestern = completeCatalogCompanions([sun, western.find((star) => star.id === 'hip-54061')!])
    expect(fromWestern[1]).toMatchObject({ id: 'hip-54061', name: 'Dubhe A', spectral_type: 'G9III' })
    const fromBright = completeCatalogCompanions([sun, dubhe])
    const merged = mergeCatalogStars(fromBright, fromWestern)
    expect(merged).toHaveLength(fromBright.length)
    expect(merged.filter((star) => star.name === 'Dubhe B')).toHaveLength(1)
    expect(merged.filter((star) => star.name === 'Dubhe A')).toHaveLength(1)
  })

  it('does not add duplicate companions on repeated completion', () => {
    const first = completeCatalogCompanions(bright)
    expect(completeCatalogCompanions(first)).toEqual(first)
    expect(new Set(first.map((star) => star.id)).size).toBe(first.length)
  })

  it('loads EZ Aquarii from any component and preserves all three shared-position identities', () => {
    const nearest = parseStarCatalog(readFileSync(new URL('./data/stars.csv', import.meta.url), 'utf8'))
    const c = nearest.find((star) => star.id === 'ez-aquarii-c')!
    const expanded = completeCatalogCompanions([c])
    expect(expanded[0]!.id).toBe(c.id)
    expect(expanded.map((star) => star.id).sort()).toEqual(['ez-aquarii-a', 'ez-aquarii-b', 'ez-aquarii-c'])
    expect(indexStarSystems(expanded).get(c.id)?.id).toBe('ez-aquarii')
    const merged = mergeCatalogStars([], expanded)
    expect(merged).toHaveLength(3)
    expect(mergeCatalogStars(merged, completeCatalogCompanions(expanded))).toHaveLength(3)
  })

  it('unifies Epsilon Indi Ba/Bb with their existing census component IDs', () => {
    const nearest = parseStarCatalog(readFileSync(new URL('./data/catalogs/nearest-100/stars.csv', import.meta.url), 'utf8'))
    const a = nearest.find((star) => star.id === '10pc-0040')!
    const expanded = completeCatalogCompanions([a])
    expect(expanded.map((star) => star.id).sort()).toEqual(['10pc-0040', '10pc-0042', '10pc-0043'])
    expect(indexStarSystems(expanded).get(a.id)?.components.map((c) => c.label)).toEqual(['A', 'Ba', 'Bb'])
    expect(starComponentIdentity('msc-22034-5647-ba')?.canonicalStarId).toBe('10pc-0042')
    const merged = mergeCatalogStars(expanded, nearest.filter((star) => ['10pc-0042', '10pc-0043'].includes(star.id)))
    expect(merged).toHaveLength(3)
  })

  it('does not infer a system from a spectral label or a shared sky position', () => {
    const unrelated = { ...dubhe, id: 'unreviewed-binary', name: 'Unreviewed binary' }
    expect(completeCatalogCompanions([sun, unrelated])).toEqual([sun, unrelated])
  })

  it('splits only confirmed ultracool composites and keeps spectral-binary candidates single', () => {
    const audit = JSON.parse(readFileSync(new URL('../catalog-work/star-systems/catalog-companions-audit.json', import.meta.url), 'utf8')) as {
      ultracoolCompositeCoverage: { id: string; decision: string }[]
    }
    for (const { id, decision } of audit.ultracoolCompositeCoverage) {
      expect(reviewedStarSystems.some((system) => system.components.some((component) => component.starId === id))).toBe(decision === 'authored-confirmed-pair')
    }
    const pool = JSON.parse(readFileSync(new URL('./data/stellar-companions.json', import.meta.url), 'utf8')) as { stars: typeof bright }
    const wise0146 = reviewedStarSystems.find((system) => system.id === 'spectroscopic-cns5-0455')!
    expect(wise0146.components.map((component) => pool.stars.find((star) => star.id === component.starId)?.spectral_type)).toEqual(['T9', 'Y0'])
  })

  it('keeps distinct Trapezium subsystems separate even when their common names match', () => {
    const cluster = parseStarCatalog(readFileSync(new URL('./data/catalogs/western-constellation-stars/stars.csv', import.meta.url), 'utf8'))
    const expanded = completeCatalogCompanions(cluster)
    const systems = indexStarSystems(expanded)
    const a = systems.get('trapezium-theta1-orionis-a')!
    const d = systems.get('trapezium-theta1-orionis-d')!
    expect(a.components.map((member) => member.label)).toEqual(['Aa1', 'Aa2', 'Ab'])
    expect(d.components.map((member) => member.label)).toEqual(['Da1', 'Da2'])
    expect(a).not.toBe(d)
  })
})

describe('reviewed naked-eye binaries', () => {
  const pool = JSON.parse(readFileSync(new URL('./data/stellar-companions.json', import.meta.url), 'utf8')) as { stars: Star[] }
  const star = (id: string) => pool.stars.find((candidate) => candidate.id === id)!

  it('shows 49 Lib masses as models, never as measurements', () => {
    for (const [id, mass] of [['hip-78400', 1.55], ['sb9-3221-ab', 0.5]] as const) {
      expect(star(id).mass_solar).toBeNull()
      expect(star(id).stellar_observations?.mass_model?.value_solar).toBe(mass)
    }
    expect(star('sb9-3221-ab').type).toBe('white_dwarf')
  })

  it('fills empty components from their own sources and greys what is only estimated', () => {
    // c UMa B: both masses from velocities and a measured inclination.
    expect(star('sb9-558-b').mass_solar).toBe(0.619)
    expect(star('sb9-558-b').stellar_observations?.mass_model).toBeUndefined()
    const plan = JSON.parse(readFileSync(new URL('../catalog-work/star-systems/reviewed-component-fill.json', import.meta.url), 'utf8')) as {
      objects: Record<string, { fields: Record<string, { value: number; source: string }> }> }
    const estimated = Object.entries(plan.objects).filter(([, { fields }]) => fields.mass_solar?.source === 'Main-sequence estimate')
    // Alpha Mus B and Theta PsA C (MSC's co-moving stars, not the optical WDS stars SIMBAD names) are estimated from MSC's V.
    expect(estimated).toHaveLength(271)
    for (const [id, { fields }] of estimated) {
      const { absolute_mag, mass_solar, luminosity_solar, spectral_type, stellar_observations } = star(id)
      expect(absolute_mag).toBeGreaterThanOrEqual(4)
      expect([mass_solar, luminosity_solar, spectral_type]).toEqual([null, null, null])
      expect(stellar_observations?.mass_model).toMatchObject({ value_solar: fields.mass_solar!.value })
      expect(Object.keys(stellar_observations?.modelled_values ?? {}).sort()).toEqual(['radius_solar', 'temperature_k'])
    }
    // Gaia's source for HD 224890 Aa also holds Ab, so its size and brightness stay blank.
    expect(star('hip-128')).toMatchObject({ luminosity_solar: null, radius_solar: null, mass_solar: null })
  })

  it('takes orbital masses from the papers, not from MSC’s copy or an estimate', () => {
    // MSC has Sigma Ori Aa at 16.70, f Vel at its evolutionary 20.2, and QZ Car's eclipsing pair the wrong way round.
    for (const [id, mass] of [['hip-26549', 16.99], ['hip-43413', 16.8], ['msc-10444-6000-ac1', 26.1], ['msc-10444-6000-ac2', 32.3], ['hip-38957', 14]] as const) {
      expect(star(id).mass_solar).toBe(mass)
      expect(star(id).stellar_observations?.mass_model).toBeUndefined()
    }
    // HD 10800 B: the measured mass replaces the estimate; temperature and radius stay estimated.
    expect(star('msc-01379-8259-b').mass_solar).toBe(1.033)
    expect(Object.keys(star('msc-01379-8259-b').stellar_observations?.modelled_values ?? {}).sort()).toEqual(['radius_solar', 'temperature_k'])
  })

  it('shows Leepwal’s isochrone values as models without deriving a luminosity', () => {
    for (const [id, mass, temperature] of [['hip-68002', 8.9, 22100], ['sb9-793-b', 7, 20000]] as const) {
      expect(star(id).mass_solar).toBeNull()
      expect(star(id).luminosity_solar).toBeNull()
      expect(star(id).stellar_observations?.mass_model?.value_solar).toBe(mass)
      expect(star(id).temperature_k).toBe(temperature)
      expect(star(id).stellar_observations?.modelled_values?.temperature_k?.status).toBe('model-derived')
      expect(star(id).stellar_observations?.modelled_values?.radius_solar?.status).toBe('model-derived')
    }
  })

  it('applies a long-baseline proper motion to every member sharing one velocity', () => {
    const adopted = JSON.parse(readFileSync(new URL('./data/long-baseline-motion.json', import.meta.url), 'utf8')) as { objects: Record<string, { pm_ra_cosdec_masyr: number }> }
    const shared = pool.stars.filter((candidate) => adopted.objects[candidate.id] && candidate.raw_astrometry?.astrometry_ref?.includes('2021ApJS..254...42B'))
    expect(shared.length).toBeGreaterThan(0)
    for (const candidate of shared) expect(candidate.raw_astrometry!.pm_ra_cosdec_masyr).toBe(adopted.objects[candidate.id]!.pm_ra_cosdec_masyr)
  })

  it('adds reviewed Gaia double-lined companions and keeps the held orbits out', () => {
    const review = JSON.parse(readFileSync(new URL('../catalog-work/star-systems/gaia-double-lined-review.json', import.meta.url), 'utf8')) as { adopted: Record<string, unknown>; held: Record<string, unknown> }
    // A better orbit catalog can author the same pair, so test membership, not the system ID.
    for (const id of Object.keys(review.adopted)) expect(reviewedStarSystems.find((system) => system.components.some((component) => component.starId === id))?.components.length).toBeGreaterThan(1)
    for (const id of Object.keys(review.held)) expect(star(id)?.notes ?? '').not.toContain('Gaia DR3 double-lined')
  })

  it('keeps a moving system together and holds back the HD 27483 hierarchy', () => {
    expect(star('hip-78400').vx_kms).toBe(star('sb9-3221-ab').vx_kms)
    expect(star('hip-20284')).toBeUndefined()
  })

  it('adopts a combined giant temperature only for the dominant star and models the rest from its class', () => {
    // Beta Ret Aa outshines Ab by 3 mag, so the combined spectroscopic temperature is its own, not a model.
    expect(star('hip-17440').temperature_k).toBe(4570)
    expect(star('hip-17440').stellar_observations?.modelled_values?.temperature_k).toBeUndefined()
    expect(star('msc-06041+2316-ba').stellar_observations?.modelled_values?.temperature_k?.status).toBe('model-derived')
    // A hot companion pulls 3 Boo's measurement off the G5 III class, so it waits for review; early-A giants have no reliable class value.
    expect(star('hip-67239-component-b').temperature_k).toBeNull()
    expect(star('hip-49065').temperature_k).toBeNull()
  })

  it('keeps SIMBAD classes against conflicting MSC classes and the Cepheid on Delta Cep Aa', () => {
    // MSC lists F4II and B9Iab; the stars' own SIMBAD types are dwarf and HgMn classes.
    expect(star('hip-5081').spectral_type).toBe('F4V((Sr))')
    expect(star('hip-85783').spectral_type).toBe('B9pHgMn')
    expect(star('hip-85783').subtypes).not.toContain('Supergiant')
    // C (B7IV) cannot be the Cepheid, so the GCVS class belongs to Aa.
    expect(star('hip-110991')).toMatchObject({ spectral_type: 'F5Iab:' })
    expect(star('hip-110991').subtypes).toContain('Classical Cepheid')
  })

  it('places unresolved MSC members at their reviewed parallax, never a perturbed primary Gaia value', () => {
    const parallax = (id: string) => star(id).raw_astrometry!
    // Albireo A's DR3 (RUWE 9.4) and MSC's DR2 9.95 lose to Hipparcos 2007, which matches the orbital parallax.
    expect(parallax('hip-95947')).toMatchObject({ parallax_mas: 7.51, parallax_error_mas: 0.33 })
    // Polaris and Delta Cep take the Gaia DR3 parallax of their wide companion, with its error.
    expect(parallax('bright-polaris').parallax_mas).toBeCloseTo(7.2869, 4)
    expect(parallax('bright-polaris').parallax_error_mas).toBeCloseTo(0.0178, 4)
    expect(parallax('hip-110991').parallax_mas).toBeCloseTo(3.4544, 4)
    // Sigma Cet A's own DR3 43.38 mas (RUWE 3.3) is not adopted.
    expect(parallax('hip-11783').parallax_mas).toBeCloseTo(37.188, 3)
    // An orbital solution outranks single-star solutions of an orbiting star (Lambda Mus: Gaia DR3 474-day orbit).
    expect(parallax('hip-57363').parallax_mas).toBeCloseTo(24.0085, 4)
    // Fang: the clean Gaia DR4 parallax (RUWE 1.05) agrees with Hipparcos 1997; Gaia DR3 (RUWE 2.4) and the stochastic Hipparcos 2007 solution do not.
    expect(parallax('hip-78265')).toMatchObject({ parallax_mas: 7.2893, parallax_error_mas: 0.1267 })
    // Robust beats formally precise: Hummel et al. 2013 prefer their photometric 387 pc to their orbital 294 pc for Alnitak.
    expect(1000 / parallax('bright-alnitak').parallax_mas!).toBeCloseTo(387, 3)
    // Mintaka A and C share companion C's clean Gaia DR3 parallax (381 pc).
    expect(parallax('bright-mintaka').parallax_mas).toBeCloseTo(2.6245, 4)
    expect(parallax('msc-05320-0018-ca').parallax_mas).toBeCloseTo(2.6245, 4)
  })

  it('fixes the Mimosa distance, the Alnitak Ab magnitude and the Acrux B position (2026-12-03)', () => {
    // Mimosa: the Hipparcos 1997 acceleration solution, not the 2007 stochastic one; the SB9 pair moves with the systemic velocity.
    for (const id of ['hip-62434', 'sb9-2446-ab']) {
      expect(star(id).raw_astrometry).toMatchObject({ parallax_mas: 9.25, parallax_error_mas: 0.61, radial_velocity_kms: 10.3 })
      expect(star(id).vx_kms).not.toBeNull()
    }
    // Spectroscopy, asteroseismology and interferometry of the primary (2026-12-21), not the 24107 K SED fit.
    expect(star('hip-62434')).toMatchObject({ temperature_k: 26800, mass_solar: 14.5, radius_solar: 8.2 })
    expect(star('sb9-2446-ab').temperature_k).toBeNull()
    // L2 Pup A keeps SIMBAD's class, not MSC's M2III.
    expect(star('hip-34922').spectral_type).toBe('M5IIIe')
    // Alnitak Ab: 2.2 mag fainter than Aa (Hummel et al. 2013), not MSC's 4.0.
    expect(star('msc-05407-0157-ab').apparent_mag).toBe(4.23)
    // Acrux B lies 4.0" from A at 112.7 deg (Tycho double-star positions); MSC had 1.5". Both take C's Gaia DR3 parallax.
    const a = star('bright-acrux').raw_astrometry!, b = star('msc-12266-6306-b').raw_astrometry!
    const east = (b.ra_deg - a.ra_deg) * Math.cos(a.dec_deg * Math.PI / 180) * 3600, north = (b.dec_deg - a.dec_deg) * 3600
    expect(Math.hypot(east, north)).toBeCloseTo(4.02, 2)
    expect(Math.atan2(east, north) * 180 / Math.PI).toBeCloseTo(112.7, 1)
    expect(b.parallax_mas).toBeCloseTo(9.3964, 4)
  })

  it('gives Alnitak Aa its spectroscopic temperature and never ships the rejected SED fit', () => {
    // de Burgos et al. 2024 for * zet Ori A, whose light Aa dominates; McDonald et al. 2012 fitted 17188 K to the blend.
    const [aa] = withoutRetiredValues([star('bright-alnitak')], retirements)
    expect(aa!.temperature_k).toBe(31000)
    for (const source of aa!.catalog_sources ?? []) {
      expect(source.record.temperature_k, source.catalog_id).not.toBe(17188)
      expect(source.record.luminosity_solar, source.catalog_id).not.toBe(30118.9)
    }
  })

  it('moves automatic batch splits onto their MSC hierarchy without changing record IDs', () => {
    const component = (id: string) => reviewedStarSystems.flatMap((system) => system.components.map((member) => ({ system: system.id, ...member })))
      .find((member) => member.starId === id)
    // Published URLs keep their record; Sigma Ori's composite B0.2V(n) part is WDS B, not the spectroscopic Ab.
    expect(component('cns5-0170-component-b')).toMatchObject({ system: 'msc-00352-0336', label: 'B' })
    expect(component('hip-26549-component-b')).toMatchObject({ system: 'msc-05387-0236', label: 'B' })
    expect(star('hip-26549-component-b').apparent_mag).toBe(5.2)
    // The composite lists 26 Aur's giant second; MSC's per-component classes keep it on A.
    expect(star('hip-26536').spectral_type).toBe('G3III')
    expect(star('hip-26536-component-b').spectral_type).toBe('A2V')
    // FF Aql's SB9 "F8Ia" is the Cepheid's own spectral range, so its unseen companion stays unclassified.
    expect(star('sb9-1107-ab').spectral_type).toBeNull()
    expect(star('sb9-1107-ab').temperature_k).toBeNull()
    // The B7III twin is the eclipsing Ab; the earlier B record is SIMBAD's eta Mus B.
    expect(star('msc-13152-6754-ab').spectral_type).toBe('B7III')
    expect(component('hip-64661-component-b')?.label).toBe('B')
    expect(star('hip-20591-component-b')).toMatchObject({ type: 'white_dwarf', spectral_type: 'DA' })
  })

  it('gives 12 Per A and B their own published values instead of the unresolved pair', () => {
    // CHARA dynamical masses (Bagnuolo et al. 2006); component T, R and M_bol from Barlow et al. 1998.
    expect(star('cns5-0679')).toMatchObject({ mass_solar: 1.382, temperature_k: 6125, radius_solar: 1.58, apparent_mag: 5.422 })
    expect(star('orb6-02422+4012-a-b-b')).toMatchObject({ spectral_type: 'G1.5V', mass_solar: 1.24, temperature_k: 5800, radius_solar: 1.37 })
    // The pair's 5.37 Lsun stays a retained source, not A's luminosity.
    expect(star('cns5-0679').luminosity_solar).toBeCloseTo(3.22, 2)
    expect(star('cns5-0679').catalog_sources?.some((source) => source.record.luminosity_solar === 5.368738)).toBe(true)
    expect(star('orb6-02422+4012-a-b-b').raw_astrometry?.radial_velocity_kms).toBe(-23.0346)
  })

  it('withholds values a catalog row measured on a close unresolved pair and says why', () => {
    // 72 Peg B is 0.57″ from A and 0.44 mag fainter: every physical value includes its light.
    const peg = star('hip-116310')
    expect(peg).toMatchObject({ temperature_k: null, luminosity_solar: null, radius_solar: null, metallicity_dex: null })
    expect(catalogMeasurement(peg, 'luminosity_solar')).toBe(465.8409317)
    expect(peg.catalog_sources?.[0]?.scope).toBe('Measured on 72 Peg A and B together. B, 0.57″ away and 0.44 mag fainter in V, '
      + 'is not separated in this source, so its light is included. Not 72 Peg A’s own value.')
    // Psi Sgr's A9 companion heated the pair's temperature; G8III A now has its own class value.
    expect(star('hip-94643').temperature_k).toBe(4810)
    // Kappa For B is 4.9 mag fainter, so A keeps its temperature and [Fe/H] but not the pair's luminosity.
    expect(star('cns5-0609')).toMatchObject({ temperature_k: 5815, metallicity_dex: -0.15, luminosity_solar: null, radius_solar: null })
    // The pair's own SB9 + ORB6 orbit gives each star its dynamical mass instead.
    expect(star('cns5-4306').mass_solar).toBe(0.976)
    expect(star('orb6-17304-0104-a-b-b').mass_solar).toBe(0.906)
    // Triples whose B is itself a pair: each star's own dynamical mass from the reviewed papers.
    expect(['hip-107354', 'msc-21446+2539-ba', 'msc-21446+2539-bb'].map((id) => star(id).mass_solar)).toEqual([1.391, 1.616, 0.835])
    expect(['hip-84949', 'msc-17217+3958-ba', 'msc-17217+3958-bb'].map((id) => star(id).mass_solar)).toEqual([1.954, 1.469, 1.09])
    // V819 Her A is the G7 III-IV giant (Scarfe et al. 1994); F7V was the three stars' composite spectrum.
    expect(star('hip-84949')).toMatchObject({ spectral_type: 'G7III-IV', temperature_k: 4898, radius_solar: 5.82 })
    expect(star('hip-84949').subtypes).not.toContain('Main-sequence')
    expect(star('hip-84949').notes).not.toContain('Estimated temperature')
    expect(star('msc-17217+3958-ba')).toMatchObject({ radius_solar: 1.866, temperature_k: 6761 })
  })
})
