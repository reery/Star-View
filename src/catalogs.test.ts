import { describe, expect, it, vi } from 'vitest'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import csv from './data/stars.csv?raw'
import largeCsv from './data/catalogs/nearest-100/stars.csv?raw'
import manifest from './data/catalogs/nearest-100/catalog.json?raw'
import nearest1000Csv from './data/catalogs/nearest-1000/stars.csv?raw'
import nearest5000Csv from './data/catalogs/nearest-5000/stars.csv?raw'
import nearest1000Manifest from './data/catalogs/nearest-1000/catalog.json?raw'
import nearest1000Provenance from './data/catalogs/nearest-1000/provenance.json?raw'
import brightCsv from '../catalog-work/bright-stars/retired-catalog/stars.csv?raw'
import brightManifest from '../catalog-work/bright-stars/retired-catalog/catalog.json?raw'
import brightProvenance from '../catalog-work/bright-stars/retired-catalog/provenance.json?raw'
import westernCsv from './data/catalogs/western-constellation-stars/stars.csv?raw'
import westernManifest from './data/catalogs/western-constellation-stars/catalog.json?raw'
import westernProvenance from './data/catalogs/western-constellation-stars/provenance.json?raw'
import clusterCsv from '../catalog-work/famous-cluster-stars/retired-catalog/stars.csv?raw'
import clusterManifest from '../catalog-work/famous-cluster-stars/retired-catalog/catalog.json?raw'
import clusterProvenance from '../catalog-work/famous-cluster-stars/retired-catalog/provenance.json?raw'
import compactIdentities from './data/compact-system-identities.json'
import compactManifestRaw from './data/overlays/compact-remnants/manifest.json?raw'
import compactPayloadRaw from './data/overlays/compact-remnants/objects.json?raw'
import notableCsv from './data/catalogs/notable-distant-stars/stars.csv?raw'
import { buildCatalog, catalogCoverage, catalogSelection, DEFAULT_CATALOG_MANIFEST, loadCatalog, parseCatalogManifest } from './catalogs'
import { CONSTELLATIONS, parseStarCatalog } from './catalog'
import { apparentVisualMagnitude, displayMotionForStar, formatDistance, isMapVisibilityBase, rawAstrometryVelocityToWorld, temperatureToColor } from './astronomy'
import { mapVisibilityTier } from './viewer-primitives'
import type { Star } from './catalog-model'
import { catalogLoader, mergeCatalogStars, parseCatalogPayload } from './catalog-runtime'
import { mapComponentVisibility, indexStarSystems } from './star-systems'
import { completeCatalogCompanions } from './stellar-companions'
import { parseCompactOverlayManifest, parseCompactOverlayPayload } from './compact-overlay-model'

describe('catalog packages and display settings', () => {
  const small = parseStarCatalog(csv)
  const large = loadCatalog({ manifest: parseCatalogManifest(manifest), csv: largeCsv })
  const nearest1000 = loadCatalog({ manifest: parseCatalogManifest(nearest1000Manifest), csv: nearest1000Csv })
  const bright = loadCatalog({ manifest: parseCatalogManifest(brightManifest), csv: brightCsv })
  const western = loadCatalog({ manifest: parseCatalogManifest(westernManifest), csv: westernCsv })
  const cluster = loadCatalog({ manifest: parseCatalogManifest(clusterManifest), csv: clusterCsv })

  it('validates both real catalogs and shared object metadata', () => {
    expect(small).toHaveLength(22)
    expect(large).toHaveLength(101)
    expect(catalogCoverage(small).constellations).toBe(21)
    expect(catalogCoverage(large).constellations).toBe(100)
    for (const star of small) expect(large.find((candidate) => candidate.id === star.id)).toEqual(star)
    expect(small[0]).toMatchObject({ constellation: null, absolute_mag: 4.83 })
    expect(small.find((star) => star.id === 'sirius-a')!.constellation).toBe('Canis Major')
    expect(small.find((star) => star.id === 'barnards-star')!.constellation).toBe('Ophiuchus')
    expect(large.find((star) => star.id === '10pc-0059')).toMatchObject({ mass_solar: 0.281 })
    expect(large.find((star) => star.id === '10pc-0098')).toMatchObject({
      vx_kms: null,
      vy_kms: null,
      vz_kms: null,
      raw_astrometry: { pm_ra_cosdec_masyr: 1012.798, pm_dec_masyr: -553.7797, radial_velocity_kms: null },
    })
    expect(catalogCoverage(large)).toMatchObject({ rawAstrometry: 100 })
  })

  it('excludes the reviewed background source while retaining its rejected measurements', () => {
    const provenance = JSON.parse(nearest1000Provenance)
    for (const stars of [small, large, nearest1000, bright, western]) {
      expect(completeCatalogCompanions(stars).some((star) => star.id === 'cns5-3707')).toBe(false)
    }
    expect(nearest1000).toHaveLength(1097)
    expect(nearest1000.find((star) => star.id === 'cns5-2673')?.name).toBe('WISE J105553.59-165216.3')
    const exclusion = provenance.audit.find((entry: { id?: string }) => entry.id === 'cns5-3707')
    expect(exclusion).toMatchObject({ status: 'excluded', membershipReview: {
      cns5Id: '3707', gaiaDr3Id: '6305165514134625024', status: 'excluded-background-object',
      previousProvenance: { astrometry: { parallax_mas: 174.03640225187837, parallax_error_mas: 1.8315082 } },
      sourceSnapshots: { gaia: { record: { source_id: '6305165514134625024', parallax: '174.02530425165742', parallax_error: '1.9005988' } } },
    } })
    expect(exclusion.membershipReview.previousCatalogRecords[0].record).toMatchObject({
      id: 'cns5-3707', name: 'Gaia DR3 6305165514134625024', parallax_error_mas: '1.8315082',
    })
    expect(exclusion.membershipReview.references).toEqual(expect.arrayContaining([
      expect.objectContaining({ bibcode: '2024ApJS..271...55K' }),
    ]))
    expect(provenance.objects.some((entry: { id: string }) => entry.id === 'cns5-3707')).toBe(false)
    expect(provenance.cutoff).toMatchObject({ baselineRank: 999, id: 'cns5-2673', nextId: 'cns5-0851' })
  })

  it('removes background stars with false parallaxes and lists the nearby systems the CNS5 import skipped', () => {
    const listed = (id: string) => `${nearest1000Csv}\n${nearest5000Csv}`.includes(`,${id},`)
    for (const id of ['cns5-4613', 'cns5-3820', 'cns5-4361', 'cns5-4456']) expect(listed(id), id).toBe(false)
    // GJ 1005, GJ 831, GJ 358 and 16 Cyg A: SIMBAD marks all four as multiple stars.
    for (const id of ['cns5-0069', 'cns5-5302', 'cns5-2390', 'cns5-4877']) expect(listed(id), id).toBe(true)
  })

  it('validates the nearest-1000 release and preserves every curated shared row', () => {
    expect(nearest1000).toHaveLength(1097)
    expect(catalogCoverage(nearest1000)).toMatchObject({
      objects: 1096,
      constellations: 1096,
      rawAstrometry: 1096,
    })
    for (const star of large) expect(nearest1000.find((candidate) => candidate.id === star.id)).toEqual(star)
    const provenance = JSON.parse(nearest1000Provenance)
    expect(provenance.cutoff).toMatchObject({ baselineRank: 999, id: 'cns5-2673', nextId: 'cns5-0851', oneSigmaIntervalsOverlap: true })
    expect(provenance.reviewedAdditionIds).toHaveLength(97)
    expect(nearest1000.find((star) => star.id === 'cns5-3517')?.name).toBe('Arcturus')
    expect(nearest1000.find((star) => star.id === 'cns5-1415')).toMatchObject({
      raw_astrometry: { radial_velocity_kms: 106.304, radial_velocity_error_kms: 0.149, radial_velocity_ref: 'Gaia DR4 3340477717172813568 (gaia_source radial_velocity)' },
    })
    expect(provenance.objects.find((object: { id: string }) => object.id === 'cns5-1415')?.radialVelocity).toMatchObject({
      status: 'gaia-dr3-fallback',
      observation: { sourceId: 'gaia-dr3', valueKms: 106.061874 },
    })
    expect(nearest1000.find((star) => star.id === 'cns5-1208')).toMatchObject({
      name: 'Tabit', vx_kms: -25.645926, vy_kms: -14.814296, vz_kms: 4.397823,
      raw_astrometry: {
        radial_velocity_kms: 24.11,
        radial_velocity_error_kms: 0.08,
        radial_velocity_ref: '2010A&A...521A..12M',
      },
    })
    expect(provenance.objects.find((object: { id: string }) => object.id === 'cns5-1208')?.radialVelocity).toMatchObject({
      status: 'reviewed-literature-override',
      observation: { sourceId: 'reviewed-literature-rv', sourceRecordId: 'HIP 22449', valueKms: 24.11, uncertaintyKms: 0.08 },
    })
    expect(provenance.objects.find((object: { id: string }) => object.id === 'cns5-4846')?.radialVelocity).toMatchObject({
      status: 'compiled-cns5',
      observation: { sourceId: 'cns5', valueKms: 26.576419830322266 },
    })
    expect(nearest1000.find((star) => star.id === 'cns5-1475')).toMatchObject({
      vx_kms: null, vy_kms: null, vz_kms: null,
      raw_astrometry: { radial_velocity_kms: null },
    })
    expect(provenance.objects.find((object: { id: string }) => object.id === 'cns5-1475')?.radialVelocity).toMatchObject({
      status: 'withheld-white-dwarf',
      observation: { sourceId: 'gaia-dr3', valueKms: -414.01544 },
    })
    expect(nearest1000.find((star) => star.id === 'cns5-4566')).toMatchObject({
      temperature_k: 985, mass_solar: 0.02068605705, radius_solar: 0.109956073,
      luminosity_solar: 9.77237221e-6, age_gyr: null, metallicity_dex: null,
      vx_kms: null, raw_astrometry: { radial_velocity_kms: null },
    })
    expect(provenance.objects.find((object: { id: string }) => object.id === 'cns5-1604')?.radialVelocity).toMatchObject({
      status: 'reviewed-literature-fallback',
      observation: { sourceId: 'reviewed-ultracool-rv', valueKms: 1.2, uncertaintyKms: 1, reference: '2021ApJS..257...45H' },
    })
    expect(small.find((star) => star.id === 'barnards-star')).toMatchObject({ mass_solar: 0.144, radius_solar: 0.1931, luminosity_solar: 0.0035225088 })
    expect(nearest1000.find((star) => star.id === 'cns5-5672')).toMatchObject({ mass_solar: 0.6116, radius_solar: 0.6299 })
  })

  it('keeps the bright landmark catalog bounded and merges it without duplicates', () => {
    expect(bright).toHaveLength(126)
    expect(bright.at(-1)?.name).toBe('Arneb')
    expect(bright.find((star) => star.name === 'Rigel')).toMatchObject({
      temperature_k: 11968, radius_solar: 74.0262, luminosity_solar: 83226.2, metallicity_dex: -0.159,
    })
    expect(bright.find((star) => star.name === 'Antares')).toMatchObject({
      temperature_k: 3548, mass_solar: 15, radius_solar: 682.1352, luminosity_solar: 66430.9, age_gyr: 0.013,
    })
    expect(bright.find((star) => star.name === 'Acrux')).toMatchObject({
      temperature_k: 24547, mass_solar: null, radius_solar: 10.5782, luminosity_solar: 36602.6,
    })
    expect(bright.find((star) => star.name === 'Denebola')).toMatchObject({
      temperature_k: 8421, mass_solar: 1.9, radius_solar: 1.621810097, luminosity_solar: 11.91651817,
    })
    expect(bright.find((star) => star.name === 'Sadr')).toMatchObject({
      temperature_k: 5863, mass_solar: 12.11, radius_solar: 173.5751, luminosity_solar: 32073.7,
    })
    expect(bright.find((star) => star.name === 'Aludra')).toMatchObject({
      temperature_k: 16000, mass_solar: 19.19, radius_solar: null, luminosity_solar: null,
    })
    expect(bright.find((star) => star.name === 'Menkar')).toMatchObject({
      temperature_k: 3795, mass_solar: 2.3, radius_solar: 89, luminosity_solar: 1460, metallicity_dex: -0.221,
    })
    expect(bright.find((star) => star.name === 'Beta Gruis')).toMatchObject({
      temperature_k: 3508, mass_solar: null, radius_solar: 153.871, luminosity_solar: 3221.38, metallicity_dex: 0.208,
    })
    expect(bright.find((star) => star.name === 'Gacrux')).toMatchObject({
      temperature_k: 3689, mass_solar: 1.5, radius_solar: 71.952, luminosity_solar: 861.411,
    })
    expect(bright.find((star) => star.name === 'Mizar A')).toMatchObject({
      temperature_k: 9700, mass_solar: null, radius_solar: null, luminosity_solar: null,
    })
    expect(['Alnitak', 'Alnilam', 'Mintaka'].every((name) => bright.some((star) => star.name === name))).toBe(true)
    expect(['Sabik', 'Arneb', 'Muphrid'].every((name) => bright.some((star) => star.name === name))).toBe(true)
    expect(bright.some((star) => star.name === 'NGC 1980')).toBe(false)
    expect(bright.filter((star) => Math.hypot(star.x_pc, star.y_pc, star.z_pc) * 3.261563777 > 1000).map((star) => star.name)).toEqual([
      'Naos', 'Regor', 'Deneb', 'Wezen', 'Sadr', 'Alnilam', 'Aludra', 'Arneb',
    ])
    expect(Math.max(...bright.map((star) => Math.hypot(star.x_pc, star.y_pc, star.z_pc) * 3.261563777))).toBeLessThan(3000)
    expect(parseCatalogManifest(brightManifest).cutoffPolicy).toContain('3000 light-years')
    const brightOriginalIds = new Set<string>(JSON.parse(brightProvenance).originalLandmarkIds)
    expect(Math.max(...bright.filter((star) => brightOriginalIds.has(star.id)).map((star) => apparentVisualMagnitude(
      star.absolute_mag, Math.hypot(star.x_pc, star.y_pc, star.z_pc),
    )!))).toBeLessThan(2.70)
    const originalAltair = structuredClone(large.find((star) => star.name === 'Altair'))
    const merged = mergeCatalogStars(large, bright)
    expect(merged).toHaveLength(218)
    expect(new Set(merged.map((star) => star.id)).size).toBe(merged.length)
    expect(merged.find((star) => star.name === 'Altair')).toMatchObject({
      id: '10pc-0117', spectral_type: 'A7Vn', temperature_k: 7586, mass_solar: 1.6, metallicity_dex: 0.19,
    })
    expect(merged.find((star) => star.name === 'Altair')!.radius_solar).toBeCloseTo(1.8183, 4)
    expect(large.find((star) => star.name === 'Altair')).toEqual(originalAltair)
    expect(merged.filter((star) => star.name === 'Procyon A' || star.name === 'Procyon')).toHaveLength(1)
    const sirius = bright.find((star) => star.id === 'sirius-a')!
    expect(mergeCatalogStars([sirius], [{ ...sirius, id: 'duplicate-sirius' }])).toHaveLength(1)
    expect(mergeCatalogStars([sirius], [small.find((star) => star.id === 'sirius-b')!])).toHaveLength(2)
    const largestMerged = mergeCatalogStars(nearest1000, bright)
    expect(largestMerged).toHaveLength(1202)
    expect(largestMerged.filter((star) => star.name === 'Denebola')).toHaveLength(1)
    expect(new Set(largestMerged.map((star) => star.id)).size).toBe(largestMerged.length)
  })

  it('enriches Procyon components and keeps reviewed parameters across catalogs', () => {
    const primary = large.find((star) => star.id === '10pc-0031')!
    const companion = large.find((star) => star.id === '10pc-0032')!
    expect(primary).toMatchObject({ temperature_k: 6591, mass_solar: 1.478, radius_solar: 2.019, metallicity_dex: -0.05, age_gyr: 2.7 })
    expect(companion).toMatchObject({ temperature_k: 7740, mass_solar: 0.592, radius_solar: 0.01232, metallicity_dex: null, age_gyr: 2.7 })
    expect(primary.absolute_mag).not.toBeNull()
    expect(companion.absolute_mag).not.toBeNull()
    expect(primary.luminosity_solar).toBeGreaterThan(6)
    expect(companion.luminosity_solar).toBeGreaterThan(0)
    for (const stars of [bright, western]) {
      expect(stars.find((star) => star.name === 'Procyon')).toMatchObject({
        temperature_k: primary.temperature_k, mass_solar: primary.mass_solar,
        radius_solar: primary.radius_solar, age_gyr: primary.age_gyr,
      })
    }
    const provenance = JSON.parse(nearest1000Provenance)
    const estimated = provenance.objects.filter((object: any) => object.sharedPhysicalEnrichment?.temperature_k?.status === 'estimated')
    expect(estimated.length).toBeGreaterThan(0)
    for (const object of estimated) {
      const star = nearest1000.find((candidate) => candidate.id === object.id)!
      expect(star.notes).toContain('not an object-specific measurement')
      expect(object.fieldStatus.temperature_k).toBe('estimated')
    }
  })

  it('ships reviewed Mu Cas primary properties with uncertainties and model caveats', () => {
    expect(nearest1000.find((star) => star.id === 'cns5-0317')).toMatchObject({
      name: 'Mu Cassiopeiae A', temperature_k: 5346, mass_solar: 0.744, luminosity_solar: 0.458,
      radius_solar: 0.789, metallicity_dex: -0.81, age_gyr: 12.7, absolute_mag: 5.784,
    })
    const provenance = JSON.parse(nearest1000Provenance)
    const physical = provenance.objects.find((object: { id: string }) => object.id === 'cns5-0317').supersededSharedPhysicalEnrichment
    expect(physical.mass_solar).toMatchObject({ component: 'A', uncertainty: 0.0122, status: 'measured' })
    expect(physical.age_gyr).toMatchObject({ uncertainty: 2.7, status: 'model-derived' })
    expect(physical.radius_solar.caveat).toContain('systematic')
  })

  it('restores resolved Mu Cas B properties and explicitly shared systemic motion', () => {
    const primary = nearest1000.find((star) => star.id === 'cns5-0317')!
    const secondary = nearest1000.find((star) => star.id === 'mu-cassiopeiae-b')!
    expect(secondary).toMatchObject({
      type: 'star', absolute_mag: 11.6, mass_solar: 0.1728, temperature_k: 3034,
      radius_solar: 0.26, luminosity_solar: 0.0051, metallicity_dex: null,
    })
    for (const star of [primary, secondary]) {
      expect(star.raw_astrometry?.radial_velocity_kms).toBe(-97)
      expect(star.raw_astrometry?.radial_velocity_error_kms).toBeNull()
      expect(displayMotionForStar(star, 'solar')?.mode).toBe('full')
      const object = JSON.parse(nearest1000Provenance).objects.find((item: any) => item.id === star.id)
      expect(object.radialVelocity).toMatchObject({ status: 'systemic-approximation' })
      expect(object.astrometryScope).toContain('without individual orbital velocity')
    }
    const age = JSON.parse(nearest1000Provenance).objects.find((item: any) => item.id === secondary.id).reviewedComponentEnrichment.adopted.age_gyr
    expect(age.scope).toContain('not an independent B age')
    expect(secondary.notes).not.toContain('absolute_mag,')
  })

  it('uses the published EZ Aquarii systemic velocity consistently across catalogs and effective components', () => {
    const provenance = JSON.parse(nearest1000Provenance)
    for (const catalog of [small, large, nearest1000]) {
      const effective = completeCatalogCompanions(catalog)
      for (const id of ['ez-aquarii-a', 'ez-aquarii-b', 'ez-aquarii-c']) {
        const source = catalog.find((star) => star.id === id)!
        const star = effective.find((star) => star.id === id)!
        for (const record of [source, star]) {
          expect(record.raw_astrometry).toMatchObject({
            radial_velocity_kms: -50.08, radial_velocity_error_kms: 0.01,
            radial_velocity_ref: '2000A&A...364..665S:Table 2; shared systemic velocity approximation; EZ Aquarii ABC',
            parallax_mas: 293.6, parallax_error_mas: 0.9,
            pm_ra_cosdec_masyr: 2314.8, pm_dec_masyr: 2295.3,
          })
          expect(record).toMatchObject({ vx_kms: -64.727748, vy_kms: 3.589095, vz_kms: 32.798766 })
          expect(displayMotionForStar(record, 'solar')?.mode).toBe('full')
          expect(record.notes).toContain('individual orbital velocities and orbital phase are not modeled')
        }
        const adopted = provenance.objects.find((item: any) => item.id === id).sharedObjectAdoption
        expect(adopted.sourceSelections.astrometryAndMotion).toMatchObject({
          status: 'systemic-approximation', valueKms: -50.08, uncertaintyKms: 0.01,
          source: 'literature-system:gl866-abc', reference: '2000A&A...364..665S:Table 2',
        })
        expect(adopted.scope).toContain('shared EZ Aquarii ABC center-of-mass radial velocity')
      }
    }
  })

  it('keeps the four reviewed compact systems together with shared bulk motion', () => {
    const groups = [
      { ids: ['luyten-726-8-a', 'luyten-726-8-b'], rv: 39.04, error: 0.2 },
      { ids: ['10pc-0066', '10pc-0067'], rv: 16.18, error: null },
      { ids: ['10pc-0074', '10pc-0075'], rv: 1, error: 4 },
      { ids: ['10pc-0087', '10pc-0088', '10pc-0089'], rv: 5.43, error: 0.1 },
    ]
    for (const catalog of [large, nearest1000]) {
      const effective = completeCatalogCompanions(catalog)
      for (const { ids, rv, error } of groups) {
        const motions = ids.map((id) => {
          const source = catalog.find((star) => star.id === id)!
          const star = effective.find((star) => star.id === id)!
          for (const record of [source, star]) {
            expect(record.raw_astrometry).toMatchObject({ radial_velocity_kms: rv, radial_velocity_error_kms: error })
            expect(record.raw_astrometry!.radial_velocity_ref).toContain('; shared systemic velocity approximation;')
            expect(record.notes).toContain('individual orbital velocities and orbital phase are not modeled')
          }
          const solar = displayMotionForStar(star, 'solar')!
          const galactic = displayMotionForStar(star, 'galactic')!
          expect(solar.mode).toBe('full')
          expect(galactic.mode).toBe('full')
          expect(displayMotionForStar(source, 'solar')!.velocity.toArray()).toEqual(solar.velocity.toArray())
          return [solar.velocity.toArray(), galactic.velocity.toArray()]
        })
        // Identical vectors preserve component separations at every display time.
        for (const motion of motions) expect(motion).toEqual(motions[0])
      }
      const proxima = catalog.find((star) => star.id === 'proxima-centauri')!
      expect(proxima.raw_astrometry!.radial_velocity_ref).not.toContain('shared systemic velocity approximation')
      expect(proxima.raw_astrometry!.radial_velocity_kms).not.toBe(-22.3796)
    }
    const originalPrimary = completeCatalogCompanions(large).find((star) => star.id === '10pc-0066')!
    expect(originalPrimary.catalog_sources!.some((source) =>
      source.record.raw_astrometry?.radial_velocity_kms === 16.7
      && source.record.raw_astrometry.radial_velocity_error_kms === 0.2)).toBe(true)
  })

  it('adopts resolved compact-system properties consistently and retains unsupported gaps', () => {
    for (const catalog of [large, nearest1000]) {
      const stars = completeCatalogCompanions(catalog)
      for (const [id, mass] of [['10pc-0066', 0.223], ['10pc-0067', 0.109], ['10pc-0074', 0.1379], ['10pc-0075', 0.1258]] as const) {
        for (const record of [catalog.find((star) => star.id === id)!, stars.find((star) => star.id === id)!]) {
          expect(record.mass_solar).toBe(mass)
          expect(record.absolute_mag).not.toBeNull()
          expect(record.radius_solar).toBeNull()
          expect(record.luminosity_solar).toBeNull()
        }
      }
      for (const [id, mass, radius, temperature] of [
        ['10pc-0087', 0.120, 0.146, 2927], ['10pc-0088', 0.081, 0.087, 2611], ['10pc-0089', 0.1266, 0.1428, 2900],
      ] as const) {
        for (const record of [catalog.find((star) => star.id === id)!, stars.find((star) => star.id === id)!]) {
          expect(record).toMatchObject({ mass_solar: mass, radius_solar: radius, temperature_k: temperature })
          expect(record.luminosity_solar).toBeGreaterThan(0)
          expect(record.absolute_mag).not.toBeNull()
          expect(record.age_gyr).toBeNull()
        }
      }
    }
  })

  it('uses comparable resolved Achird iron measurements and restores B physical properties', () => {
    const primary = nearest1000.find((star) => star.id === 'cns5-0239')!
    const secondary = nearest1000.find((star) => star.id === 'cns5-0238')!
    expect(primary).toMatchObject({ metallicity_kind: '[Fe/H]', metallicity_dex: -0.230 })
    expect(secondary).toMatchObject({
      metallicity_kind: '[Fe/H]', metallicity_dex: -0.305, temperature_k: 4011,
      mass_solar: 0.5487, radius_solar: 0.57, luminosity_solar: 0.082, age_gyr: null,
    })
    const provenance = JSON.parse(nearest1000Provenance)
    const observations = [primary, secondary].map((star) => provenance.objects.find((item: any) => item.id === star.id).reviewedComponentEnrichment)
    expect(observations[0].replaced.metallicity_dex).toMatchObject({ value: -0.972, kind: '[M/H]' })
    expect(observations[1].adopted.metallicity_dex.uncertainty).toBe(0.448)
    expect(observations[1].adopted.metallicity_dex.caveat).toContain('no accurate Fe II')
    expect(observations[1].adopted.luminosity_solar.uncertainty).toBeNull()
  })

  it('restores Achird A space motion from its resolved observed radial velocity', () => {
    const primary = nearest1000.find((star) => star.id === 'cns5-0239')!
    const secondary = nearest1000.find((star) => star.id === 'cns5-0238')!
    expect(primary.raw_astrometry).toMatchObject({
      radial_velocity_kms: 8.397,
      radial_velocity_error_kms: null,
      radial_velocity_ref: 'arXiv:1207.6212:Table 3',
    })
    expect(displayMotionForStar(primary, 'solar')?.mode).toBe('full')
    expect(Math.hypot(primary.vx_kms!, primary.vy_kms!, primary.vz_kms!)).toBeCloseTo(35.0226, 3)
    const object = JSON.parse(nearest1000Provenance).objects.find((item: any) => item.id === primary.id)
    expect(object.radialVelocity).toMatchObject({
      status: 'reviewed-literature-override',
      observation: { sourceRecordId: 'HIP 3821', valueKms: 8.397, uncertaintyKms: null },
    })
    expect(primary.notes).toContain('Includes component orbital motion, not a binary systemic velocity')
    expect(primary.notes).toContain('0.117 km/s is observation scatter, not a formal uncertainty')
    expect(secondary.raw_astrometry?.radial_velocity_kms).toBe(10.48)
  })

  it('keeps abundance types through payload loading and overlay supplementation', () => {
    for (const stars of [small, large, nearest1000, bright, western, cluster]) {
      for (const star of stars) {
        if (star.metallicity_dex !== null) expect(['[M/H]', '[Fe/H]']).toContain(star.metallicity_kind)
        else expect(star.metallicity_kind).toBeNull()
      }
    }
    const source = nearest1000.find((star) => star.id === 'cns5-0239')!
    const blank = { ...source, metallicity_dex: null, metallicity_kind: null }
    expect(mergeCatalogStars([blank], [source])[0]).toMatchObject({ metallicity_dex: -0.23, metallicity_kind: '[Fe/H]' })
    const metadata = parseCatalogManifest(nearest1000Manifest)
    expect(() => parseCatalogPayload({ schemaVersion: 2, catalogId: metadata.id, sourceObjectCount: metadata.objectCount, stars: nearest1000.map((star) => star.id === source.id ? { ...star, metallicity_kind: null } : star) }, metadata)).toThrow('metallicity quantity')
  })

  it('composes an extending catalog from additions only, sharing its base rows', async () => {
    const metadata = { ...parseCatalogManifest(nearest1000Manifest), id: 'extended', extends: 'nearest-1000', objectCount: nearest1000.length + 1 }
    const addition = { ...nearest1000.find((star) => star.id === 'cns5-0239')!, id: 'cns5-9999', name: 'Addition' }
    const payload = { schemaVersion: 2, catalogId: 'extended', extends: 'nearest-1000', sourceObjectCount: metadata.objectCount, stars: [addition] }
    const composed = parseCatalogPayload(payload, metadata, nearest1000)
    expect(composed).toHaveLength(nearest1000.length + 1)
    expect(composed[0]).toBe(nearest1000[0])
    expect(composed.at(-1)).toMatchObject({ id: 'cns5-9999' })
    expect(() => parseCatalogPayload(payload, metadata)).toThrow('Invalid catalog payload')
    const fetcher = vi.fn(async () => new Response(JSON.stringify(payload)))
    const loadBase = vi.fn(async () => nearest1000)
    await expect(catalogLoader(metadata, 'extended.json', fetcher, loadBase)()).resolves.toHaveLength(nearest1000.length + 1)
    expect(() => loadCatalog({ manifest: metadata, csv: nearest1000Csv })).toThrow('extended base')
  })

  it('keeps the Mu Cas primary bright when its shared-position companion remains the visibility reference', () => {
    const primary = nearest1000.find((star) => star.id === 'cns5-0317')!
    const secondary = nearest1000.find((star) => star.id === 'mu-cassiopeiae-b')!
    // A lock keeps the chosen component as the visibility reference after deselection.
    // Neither direction may demote a co-located primary/companion to background.
    expect(isMapVisibilityBase(primary, secondary)).toBe(true)
    expect(isMapVisibilityBase(secondary, primary)).toBe(true)
    expect(isMapVisibilityBase(primary, { ...secondary, x_pc: secondary.x_pc + 10 })).toBe(false)
  })

  it('draws one close component while retaining wide Alpha Centauri members', () => {
    const visible = mapComponentVisibility(nearest1000)
    const shown = (id: string) => visible[nearest1000.findIndex((star) => star.id === id)]
    expect(shown('cns5-0317')).toBe(1)
    expect(shown('mu-cassiopeiae-b')).toBe(0)
    expect(['alpha-centauri-a', 'alpha-centauri-b', 'proxima-centauri'].map(shown)).toEqual([1, 0, 1])
  })

  it('carries resolved companion supplements into overlays and retains unknown individual fields', () => {
    for (const id of ['zeta-herculis-b', 'iota-pegasi-b', 'gamma-cephei-b', 'capella-ab']) {
      const base = nearest1000.find((star) => star.id === id)!
      const overlay = western.find((star) => star.id === id)!
      expect(overlay).toMatchObject({
        temperature_k: base.temperature_k, radius_solar: base.radius_solar,
        luminosity_solar: base.luminosity_solar, mass_solar: base.mass_solar,
        age_gyr: base.age_gyr, absolute_mag: base.absolute_mag,
      })
      expect(mergeCatalogStars(nearest1000, western).filter((star) => star.id === id)).toHaveLength(1)
    }
    expect(nearest1000.find((star) => star.id === 'gj-644-bb')?.absolute_mag).toBe(11.71)
    expect(nearest1000.find((star) => star.id === 'hd-50281-bb')).toMatchObject({
      temperature_k: null, luminosity_solar: null, absolute_mag: null,
    })
    expect(nearest1000.find((star) => star.id === 'gj-569-bb')).toMatchObject({
      temperature_k: 2400, radius_solar: 0.102, mass_solar: null,
    })
    const calibrated = JSON.parse(nearest1000Provenance).objects.find((item: any) => item.id === 'cns5-1324')
    expect(calibrated.reviewedComponentEnrichment.adopted.mass_solar.status).toBe('estimated')
    expect(calibrated.reviewedComponentEnrichment.review.gaiaDr3Id).toBe(calibrated.gaiaDr3Id)
  })

  it('ships the reviewed hot-star corrections across every containing catalog', () => {
    const temperatures = new Map([
      ['hip-78820', 30540], ['hip-26451', 21478], ['hip-81377', 30700], ['hip-78401', 30900],
      ['hip-4427', 27990], ['hip-59196', 22150], ['hip-18246', 23500], ['hip-35037', 17170],
      ['hip-17448', 22840], ['hip-18614', 35900], ['hip-92814', 14001], ['hip-33347', 16800], ['hip-22783', 29000],
    ])
    const aliases = new Map([
      ['bright-beta-scorpii-a', 'hip-78820'], ['bright-zeta-ophiuchi', 'hip-81377'],
      ['bright-dschubba', 'hip-78401'], ['bright-gamma-cassiopeiae', 'hip-4427'], ['bright-delta-centauri', 'hip-59196'],
    ])
    for (const [id, temperature] of temperatures) expect(western.find((star) => star.id === id)?.temperature_k, id).toBe(temperature)
    for (const [id, primaryId] of aliases) expect(bright.find((star) => star.id === id)?.temperature_k, id).toBe(temperatures.get(primaryId))
    for (const star of [...western, ...bright]) {
      const id = aliases.get(star.id) ?? star.id
      const temperature = temperatures.get(id)
      if (temperature === undefined) continue
      expect(star.temperature_k, star.id).toBe(temperature)
      if (id === 'hip-35037') {
        expect(star.radius_solar).toBe(10.5)
        expect(star.luminosity_solar).toBeCloseTo(10.5 ** 2 * (17170 / 5772) ** 4, 5)
      } else if (id === 'hip-18614') {
        // Gordon et al. 2018, CHARA angular diameter
        expect(star.radius_solar).toBe(9.79)
        expect(star.luminosity_solar).toBe(143000)
      } else {
        expect(star.radius_solar, star.id).toBeNull()
        expect(star.luminosity_solar, star.id).toBeNull()
      }
    }
    const provenance = JSON.parse(westernProvenance).objects
    expect(provenance['hip-81377'].sharedObjectAdoption.sourceSelections.physicalTemperatureReview.adoptedFields.temperature_k).toMatchObject({
      reference: '2024A&A...687A.228D', uncertainty: { lower: 600, upper: 600 }, sourceRecordId: 'HD 149757',
    })
    expect(provenance['hip-78401'].sharedObjectAdoption.sourceSelections.physicalTemperatureReview.adoptedFields.radius_solar.status).toBe('withheld')
  })

  it('ships reviewed Zeta1 Scorpii temperature and consistent model properties', () => {
    const star = western.find((candidate) => candidate.id === 'hip-82671')!
    expect(star).toMatchObject({ spectral_type: 'B1.5Ia+', temperature_k: 17200, radius_solar: 103 })
    expect(star.luminosity_solar).toBeCloseTo(10 ** 5.93, 3)
    const color = temperatureToColor(star.temperature_k)
    expect(color.b).toBeGreaterThan(color.r)
    const observations = JSON.parse(westernProvenance).objects[star.id].physicalObservations
    expect(observations.find((item: any) => item.field === 'temperature_k')).toMatchObject({
      reference: '2012A&A...541A.145C', value: 17200, uncertainty: 500, status: 'model-derived',
    })
    expect(observations.find((item: any) => item.field === 'radius_solar')).toMatchObject({
      reference: '2012A&A...541A.145C', inputs: { temperature_k: 17200, source_distance_pc: 1640 },
    })
  })

  it('ships reviewed Gorgonea Tertia properties with source uncertainties and radius inputs', () => {
    const star = western.find((candidate) => candidate.id === 'hip-14354')!
    expect(star).toMatchObject({
      name: 'Gorgonea Tertia', temperature_k: 3619, metallicity_dex: -0.4384,
      mass_solar: 1.9, luminosity_solar: 2691.534804, radius_solar: 143, age_gyr: null,
    })
    const observations = JSON.parse(westernProvenance).objects[star.id].physicalObservations
    expect(observations.find((item: any) => item.field === 'mass_solar')).toMatchObject({
      reference: '2019A&A...624A..35K', uncertainty: 0.7, status: 'derived',
    })
    expect(observations.find((item: any) => item.field === 'radius_solar')).toMatchObject({
      uncertainty: 12, status: 'derived', inputs: { temperature_k: 3479 },
    })
    expect(star.notes).toContain('Rho Persei (Gorgonea Tertia)')
    expect(star.notes).not.toContain('Mu Cas')
  })

  it('includes every source-defined Western constellation figure star as an independent overlay', () => {
    const provenance = JSON.parse(westernProvenance)
    expect(catalogCoverage(western)).toMatchObject({
      objects: western.length - 1, constellations: western.length - 1, rawAstrometry: western.length - 1,
    })
    expect(provenance).toMatchObject({ figureConstellations: 88, uniqueHipparcosStars: 691 })
    expect(new Set(Object.values(provenance.objects).flatMap((entry: any) => entry.figureConstellations ?? [])).size).toBe(88)
    expect(Math.max(...western.map((star) => Math.hypot(star.x_pc, star.y_pc, star.z_pc) * 3.261563777))).toBeLessThan(10000)
    expect(Math.max(...western.filter((star) => provenance.objects[star.id]?.figureConstellations?.length && star.absolute_mag !== null).map((star) => apparentVisualMagnitude(
      star.absolute_mag, Math.hypot(star.x_pc, star.y_pc, star.z_pc),
    )!))).toBeLessThan(6.54)
    expect(Math.hypot(...(['x_pc', 'y_pc', 'z_pc'] as const).map((field) => western.find((star) => star.name === 'x Car')![field]))).toBeCloseTo(2623, 5)
    expect(Math.hypot(...(['x_pc', 'y_pc', 'z_pc'] as const).map((field) => western.find((star) => star.name === 'Polis')![field]))).toBeCloseTo(1499.9503, 5)
    expect(Math.hypot(...(['x_pc', 'y_pc', 'z_pc'] as const).map((field) => western.find((star) => star.name === 'Beta Phe')![field]))).toBeCloseTo(55.772448, 5)
    expect(provenance.objects['hip-54463'].adoptedDistance).toMatchObject({ method: 'co-moving group distance', sourceId: '2026A&A...708A..78K' })
    expect(provenance.objects['hip-89341'].adoptedDistance).toMatchObject({ method: 'associated-system geometric posterior' })
    expect(provenance.objects['hip-5165'].adoptedDistance).toMatchObject({ method: 'binary-orbit parallax', sourceId: '2015AN....336..378A' })
    expect(western.find((star) => star.id === 'hip-22449')).toMatchObject({
      name: 'Tabit', vx_kms: -25.645926, vy_kms: -14.814296, vz_kms: 4.397823,
      raw_astrometry: { radial_velocity_kms: 24.11, radial_velocity_error_kms: 0.08, radial_velocity_ref: '2010A&A...521A..12M' },
    })
    expect(western.find((star) => star.id === 'hip-81266')).toMatchObject({
      name: 'Paikauhale', vx_kms: 1.748073, vy_kms: -16.806049, vz_kms: -4.278355,
      raw_astrometry: { radial_velocity_kms: 3.15, radial_velocity_error_kms: 0.7, radial_velocity_ref: '2017A&A...603A..56C' },
    })
    expect(western.find((star) => star.id === 'hip-52419')).toMatchObject({
      name: 'Theta Car', vx_kms: -6.812084, vy_kms: -23.879625, vz_kms: -0.497474,
      raw_astrometry: { radial_velocity_kms: 20.18, radial_velocity_error_kms: 0.04, radial_velocity_ref: '2008A&A...488..287H' },
    })
    expect(provenance.objects['hip-81266'].radialVelocity).toMatchObject({
      status: 'reviewed-literature-override', frozenSimbadValueKms: -650.47, adoptedValueKms: 3.15,
    })
    expect(provenance.objects['hip-52419'].radialVelocity).toMatchObject({
      status: 'reviewed-literature-override', frozenSimbadValueKms: 459.7, adoptedValueKms: 20.18,
    })
    const withBrightStars = mergeCatalogStars(bright, western)
    expect(withBrightStars).toHaveLength(750)
    expect(withBrightStars.filter((star) => star.name === 'Rigel')).toHaveLength(1)
  })

  it('keeps famous cluster stars curated, recognizable and separate from bright-star membership', () => {
    const provenance = JSON.parse(clusterProvenance)
    expect(cluster).toHaveLength(43)
    // HD 93194's broadband-fit temperature is retired, and no measured one replaces it.
    expect(catalogCoverage(cluster)).toMatchObject({
      objects: 42, constellations: 42, magnitudes: 42, rawAstrometry: 42, temperatures: 41,
    })
    expect(provenance.groups.map((group: { name: string }) => group.name)).toEqual([
      'Pleiades', 'Trapezium Cluster', 'Hyades', 'Coma Star Cluster', 'Southern Pleiades', 'Omicron Velorum Cluster', 'Beehive Cluster',
    ])
    expect(['Celaeno', 'Electra', 'Taygeta', 'Asterope', 'Maia', 'Merope', 'Alcyone', 'Theta1 Orionis C'].every((name) => cluster.some((star) => star.name === name))).toBe(true)
    expect(cluster.some((star) => star.name === 'Aldebaran')).toBe(false)
    expect(bright.some((star) => star.name === 'Alcyone')).toBe(false)
    expect(cluster.find((star) => star.name === 'Alcyone')).toMatchObject({ temperature_k: 13490, luminosity_solar: null })
    expect(cluster.find((star) => star.name === 'Theta1 Orionis C')).toMatchObject({
      temperature_k: 39000, mass_solar: 33.4, luminosity_solar: 177827.941, radius_solar: 9.4,
    })
    expect(cluster.find((star) => star.id === 'hip-52419')).toMatchObject({
      vx_kms: -6.812084, vy_kms: -23.879625, vz_kms: -0.497474,
      raw_astrometry: { radial_velocity_kms: 20.18, radial_velocity_error_kms: 0.04, radial_velocity_ref: '2008A&A...488..287H' },
    })
    expect(provenance.objects['hip-52419'].radialVelocity).toMatchObject({
      status: 'reviewed-literature-override', frozenSimbadValueKms: 459.7, adoptedValueKms: 20.18,
    })

    const sirius = western.find((star) => star.id === 'hip-32349')!
    const merged = mergeCatalogStars(small, [sirius, ...cluster])
    expect(merged.filter((star) => star.name === 'Sirius' || star.name === 'Sirius A')).toHaveLength(1)
    expect(merged).toHaveLength(64)
    expect(mergeCatalogStars(small, [sirius])).toHaveLength(22)
  })

  it('offers reviewed overlay components and preserves shared-position companions in either merge order', () => {
    expect(mergeCatalogStars(small, bright)).toHaveLength(142)
    const withWestern = mergeCatalogStars(small, western).length
    expect(mergeCatalogStars(mergeCatalogStars(small, bright), western)).toHaveLength(withWestern)
    expect(mergeCatalogStars(mergeCatalogStars(small, western), cluster)).toHaveLength(withWestern)
    expect(mergeCatalogStars(mergeCatalogStars(mergeCatalogStars(small, bright), western), cluster)).toHaveLength(withWestern)
    const expected = { 'Alpha Centauri': ['A', 'B', 'C'], Sirius: ['A', 'B'], Procyon: ['A', 'B'],
      Fomalhaut: ['A', 'B', 'C'], Capella: ['Aa', 'Ab', 'H', 'L'], Rigel: ['A', 'Ba', 'Bb', 'C'] }
    for (const stars of [bright, western, mergeCatalogStars(bright, western), mergeCatalogStars(western, bright),
      mergeCatalogStars(nearest1000, mergeCatalogStars(bright, western))]) {
      const systems = indexStarSystems(stars)
      for (const [name, labels] of Object.entries(expected)) {
        const system = [...systems.values()].find((item) => item.name === name)!
        expect(system?.components.map((item) => item.label), name).toEqual(labels)
        expect(new Set(system.components.map((item) => item.star.id)).size).toBe(labels.length)
      }
      expect(stars.find((star) => star.id === 'rigel-bb')).toMatchObject({ temperature_k: null, mass_solar: null,
        radius_solar: null, luminosity_solar: null, absolute_mag: null })
    }
    // The shared system velocity is propagated when companions are completed, not stored in the catalog row.
    expect(completeCatalogCompanions(western).find((star) => star.id === 'rigel-bb')?.raw_astrometry?.radial_velocity_kms).toBe(17.8)
    const forward = mergeCatalogStars(bright, western)
    const reverse = mergeCatalogStars(western, bright)
    expect(forward).toHaveLength(reverse.length)
    for (const stars of [bright, western]) {
      const capella = [...indexStarSystems(stars).values()].find((system) => system.name === 'Capella')!
      expect(capella.components[0]!.star).toMatchObject({ mass_solar: 2.5687, temperature_k: 4970,
        luminosity_solar: 78.7, age_gyr: 0.649 })
      expect(capella.components[1]!.star).toMatchObject({ mass_solar: 2.4828, temperature_k: 5730, luminosity_solar: 72.7 })
    }
    expect(indexStarSystems(western).get('hip-86974')?.components.map((item) => item.label)).toEqual(['Aa', 'Ab', 'B', 'C'])
    const trapezium = cluster.filter((star) => star.name.startsWith('Theta1 Orionis'))
    expect(trapezium.every((star) => !indexStarSystems(cluster).has(star.id))).toBe(true)
  })

  it('rebuilds landmark catalogs exactly from frozen sources', () => {
    execFileSync('python3', ['scripts/author-landmark-stars.py'], { cwd: fileURLToPath(new URL('../', import.meta.url)) })
  }, 30_000)

  it('moves the hypervelocity stars with their Gaia proper motions and measured radial velocities', () => {
    const notable = parseStarCatalog(notableCsv)
    const speed = (id: string) => rawAstrometryVelocityToWorld(notable.find((star) => star.id === id)!.raw_astrometry!)!.length()
    // Relative to the Sun; Koposov et al. (2020) give 1755 km/s for S5-HVS1 in the Galactic rest frame.
    expect(speed('s5-hvs1')).toBeGreaterThan(1700)
    expect(speed('us-708')).toBeGreaterThan(900)
  })

  it('validates the source-defined compact-remnant overlay and its nullable measurements', () => {
    const compactManifest = parseCompactOverlayManifest(compactManifestRaw)
    const compact = parseCompactOverlayPayload(JSON.parse(compactPayloadRaw), compactManifest)
    expect(compact).toHaveLength(556)
    expect(compactManifest.counts).toEqual({ pulsar: 446, neutron_star: 25, black_hole: 85 })
    // Only reviewed landmarks lie beyond the radius: famous pulsars, neutron stars of historical remnants, microquasars, gamma-ray binaries, magnetars and Sagittarius A*. PSR J0955-3947 moved out with its Gaia DR4 parallax.
    expect(compact.filter((object) => object.compact?.distance_method !== 'Dispersion measure model' && Math.hypot(object.x_pc, object.y_pc, object.z_pc) * 3.261563777 > 10000).map((object) => object.id)).toEqual(['psr-j0955m3947', 'psr-j0045m7319', 'psr-j0514m4002e', 'psr-j0537m6910', 'psr-j0540m6919', 'psr-j0952m0607', 'psr-j1119m6127', 'psr-j1124m5916', 'psr-j1141m6545', 'psr-j1513m5908', 'psr-j1550m5418', 'psr-j1745m2900', 'psr-j1748m2446ad', 'psr-j1824m2452a', 'psr-j1824m2452i', 'psr-j1833m1034', 'psr-j1841m0456', 'psr-j1846m0258', 'psr-j1903p0327', 'psr-j1906p0746', 'psr-j1915p1606', 'psr-j2129p1210c', 'psr-j1915p1606-b', 'psr-j2129p1210c-b', 'gaia-bh51', 'cxou-j232327', 'ns-1987a', 'ss-433', 'grs-1915p105', '1fgl-j1018m5856', 'cygnus-x-3', 'sgr-1806m20', 'sgr-1900p14', 'sgr-a-star', '1e-161348m5055', 'omegacat-bh-2',
      'gro-j1655m40', 'swift-j1727m1613', 'grs-1009m45', 'xte-j1550m564', 'v4641-sagittarii', 'grs-1124m684', 'gx-339m4', 'maxi-j1305m704', '4u-1543m475', 'h-1705m250', 'xte-j1859p226', 'gs-1354m64', 'gaia-bh31', 'gaia-bh34', 'gaia-bh48', 'gaia-bh50', 'gaia-bh52', 'ngc-3201-bh1', 'ngc-3201-bh2', 'lmc-x-1', 'lmc-x-3', 'vfts-243', 'm33-x-7'])
    // The landmark pulsar renders from its verbatim ATNF record like the pulsars inside the radius.
    expect(compact.find((object) => object.id === 'psr-j1748m2446ad')?.compact).toMatchObject({
      rotation_period_s: 0.00139595482, orbital_period_days: 1.09443034, companion: 'Main-sequence star', companion_min_mass_solar: 0.1386,
      associations: ['Globular cluster: Terzan5'], pulsar_classes: ['Millisecond', 'Radio'],
    })
    // Model distances come from NE2025; only the pulsar it has no solution for keeps ATNF's YMW16 value.
    const modelled = compact.filter((object) => object.compact?.distance_method === 'Dispersion measure model')
    expect(modelled).toHaveLength(208)
    expect(modelled.filter((object) => object.compact!.distance_source !== 'NE2025 (Ocker & Cordes 2026)').map((object) => object.id)).toEqual(['psr-j0657m4657'])
    expect(compact.filter((object) => object.name.endsWith('_P'))).toEqual([])
    expect(compact.filter((object) => object.type === 'pulsar' && object.compact?.rotation_period_s !== null)).toHaveLength(443)
    // astropy spellings (Ophiucus, Boötes, Chamaleon) would break constellation links.
    expect(compact.filter((object) => !CONSTELLATIONS.includes(object.constellation as never))).toEqual([])
    // ATNF writes 0 for a missing uncertainty; the overlay stores null instead.
    expect(compact.some((object) => object.compact?.rotation_period_error_s === 0 || object.compact?.orbital_period_error_days === 0)).toBe(false)
    expect(compact.find((object) => object.id === 'psr-j0835m4510')?.compact).toMatchObject({
      glitch_count: 21, associations: expect.arrayContaining(['Supernova remnant: Vela']),
    })
    expect(compact.find((object) => object.id === 'psr-j0453p1559-b')).toMatchObject({
      type: 'neutron_star', mass_solar: 1.174, compact: { companion: 'Pulsar PSR J0453+1559' },
    })
    expect(compact.find((object) => object.id === 'gaia-bh1')).toMatchObject({
      type: 'black_hole', mass_solar: 9.27, compact: { confidence: 'confirmed', orbital_period_days: 185.387 },
    })
    // The third-nearest known black hole, from Gaia DR4, with a white-dwarf companion.
    expect(compact.find((object) => object.id === 'gaia-bh21')).toMatchObject({
      type: 'black_hole', constellation: 'Fornax', mass_solar: 10.24, compact: { confidence: 'confirmed', orbital_period_days: 172.78, companion: 'Low-mass white dwarf' },
    })
    // The nearest known black hole, whose 16.3-year orbit needed ground-based astrometry beyond Gaia DR4.
    expect(compact.find((object) => object.id === 'gaia-bh27')).toMatchObject({
      type: 'black_hole', constellation: 'Hercules', mass_solar: 8.88, compact: { confidence: 'confirmed', orbital_period_days: 5945, companion: 'Magnetic white dwarf' },
    })
    // The second-nearest: its orbit bends Gaia's single-star proper motion, so no motion is adopted.
    expect(compact.find((object) => object.id === 'gaia-bh44')).toMatchObject({
      type: 'black_hole', constellation: 'Monoceros', mass_solar: 9.3, raw_astrometry: null, compact: { confidence: 'confirmed', orbital_period_days: 3442, companion: 'Cool white dwarf' },
    })
    // Black holes seen only through astrometry stay candidates until velocities confirm them.
    expect(compact.filter((object) => object.type === 'black_hole' && object.compact?.confidence === 'candidate').map((object) => object.id)).toEqual(
      ['gaia-bh28', 'gaia-bh29', 'gaia-bh30', 'gaia-bh32', 'gaia-bh33', 'gaia-bh35', 'gaia-bh36', 'gaia-bh37', 'ss-433', 'cygnus-x-3', 'omegacat-bh-2', 'gaia-bh50', 'gaia-bh52'])
    expect(compact.find((object) => object.id === 'gaia-ns1')).toMatchObject({
      type: 'neutron_star', mass_solar: 1.9, compact: { confidence: 'candidate' },
    })
    // Curated magnetars beyond the radius derive spin-down values from their ATNF timing, as psrcat does.
    expect(compact.find((object) => object.id === 'sgr-1806m20')?.compact).toMatchObject({
      rotation_period_s: 7.55592, period_derivative: 5.49e-10, characteristic_age_yr: 218, surface_magnetic_field_gauss: 2.06e15, pulsar_classes: ['Magnetar'],
    })
    // Only reviewed dynamical masses are adopted; ATNF companion limits never become pulsar masses.
    expect(compact.filter((object) => object.type === 'pulsar' && object.mass_solar !== null).map((object) => object.id).sort()).toEqual([
      'psr-j0337p1715', 'psr-j0348p0432', 'psr-j0437m4715', 'psr-j0453p1559', 'psr-j0621p1002', 'psr-j0653p0443_p', 'psr-j0737m3039a', 'psr-j0737m3039b',
      'psr-j0740p6620', 'psr-j0751p1807', 'psr-j0952m0607', 'psr-j1012m4235', 'psr-j1012p5307', 'psr-j1141m6545', 'psr-j1302m6350', 'psr-j1518p4904',
      'psr-j1528m3146', 'psr-j1537p1155', 'psr-j1614m2230', 'psr-j1713p0747', 'psr-j1738p0333', 'psr-j1756m2251', 'psr-j1802m2124', 'psr-j1829p2456',
      'psr-j1857p0943', 'psr-j1903p0327', 'psr-j1906p0746', 'psr-j1909m3744', 'psr-j1915p1606', 'psr-j1918m0642', 'psr-j1933m6211', 'psr-j2032p4127',
      'psr-j2043p1711', 'psr-j2129p1210c', 'psr-j2222m0137', 'psr-j2234p0611',
    ])
    expect(compact.find((object) => object.id === 'psr-j1856m3754')).toMatchObject({
      mass_solar: null,
      compact: { distance_source: 'Walter et al. 2010', transverse_velocity_kms: 193, mass_model: { value_solar: 1.4, reference: 'Ho et al. 2007' } },
    })
    // A system heading keeps the host's display name, and a wider star joins as its own component.
    const compactSystems = new Map(compactIdentities.systems.map((system) => [system.id, system]))
    expect(compactSystems.get('psr-j1959p2048-system')!.name).toBe('Black Widow Pulsar')
    expect(compactSystems.get('v404-cygni-system')!.components.map(({ label }) => label)).toEqual(['A', 'B', 'C'])
    // A modelled mass never counts as a measurement.
    expect(compact.find((object) => object.id === 'psr-j2322m2650')).toMatchObject({ compact: { distance_source: 'Shamohammadi et al. 2024' } })
    expect(compact.filter((object) => object.compact?.mass_model).map((object) => [object.id, object.mass_solar])).toEqual([
      ['psr-j1856m3754', null], ['xmmu-j173203', null],
    ])
    for (const object of compact) {
      const references = object.raw_astrometry?.astrometry_ref.split(', ') ?? []
      expect(new Set(references).size, object.id).toBe(references.length)
    }
    const unsafePayload = JSON.parse(compactPayloadRaw)
    unsafePayload.objects[0].compact.source_url = 'javascript:alert(1)'
    expect(() => parseCompactOverlayPayload(unsafePayload, compactManifest)).toThrow(/row/)
  })

  it('rejects malformed packages and preserves nullable selection', () => {
    expect(() => parseCatalogManifest('{}')).toThrow('schemaVersion')
    expect(() => loadCatalog({ manifest: parseCatalogManifest(manifest), csv })).toThrow('objectCount')
    expect(catalogSelection(small, null, 'sirius-a')).toEqual({ selectedId: null, observerId: 'sirius-a' })
    expect(catalogSelection(small, 'absent', 'absent')).toEqual({ selectedId: null, observerId: 'nothing' })
  })

  it('validates the completed browser records for every catalog without further enrichment', () => {
    const manifests = [DEFAULT_CATALOG_MANIFEST, ...[manifest, nearest1000Manifest, westernManifest].map(parseCatalogManifest)]
    for (const metadata of manifests) {
      const payload = JSON.parse(readFileSync(new URL(`./data/generated/catalogs/${metadata.id}.json`, import.meta.url), 'utf8'))
      const loaded = parseCatalogPayload(payload, metadata).map((star) => {
        expect(star.catalog_detail_key).toBeDefined()
        const { catalog_detail_key, catalog_flags: _flags, ...record } = star
        const details = JSON.parse(readFileSync(new URL(`./data/generated/catalog-details/catalog-detail-${catalog_detail_key}.json`, import.meta.url), 'utf8'))
        return { ...record, ...details }
      })
      // Generation strips retired values, so compare membership: completing the records must not add objects.
      expect(completeCatalogCompanions(loaded).map(({ id }) => id), metadata.id).toEqual(loaded.map(({ id }) => id))
    }
  })

  it('fetches and parses each browser catalog payload once', async () => {
    const manifest = { ...DEFAULT_CATALOG_MANIFEST, objectCount: 22 }
    const stars = parseStarCatalog(csv)
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ schemaVersion: 2, catalogId: manifest.id, sourceObjectCount: stars.length, stars: completeCatalogCompanions(stars) })))
    const load = catalogLoader(manifest, '/assets/nearest-neighbors.json', fetcher)
    const first = load()
    const second = load()
    expect(second).toBe(first)
    expect(await first).toEqual(completeCatalogCompanions(stars))
    expect(await load()).toBe(await first)
    expect(fetcher).toHaveBeenCalledOnce()
  })

  it('builds deterministic native subsets and rejects incomplete adopted inputs', () => {
    const definition = { ...parseCatalogManifest(manifest), id: 'custom-sample', objectCount: 4 }
    const provenance = Object.fromEntries(small.map((star) => [star.id, { source: star.notes }]))
    const result = buildCatalog(definition, csv, provenance)
    expect(parseStarCatalog(result.csv).map((star) => star.id)).toEqual(['sun', 'proxima-centauri', 'alpha-centauri-b', 'alpha-centauri-a'])
    expect(buildCatalog(definition, csv, provenance)).toEqual(result)
    expect(() => buildCatalog(definition, csv, {})).toThrow('Missing object provenance')
    expect(() => buildCatalog({ ...definition, objectCount: 1000 }, csv, provenance)).toThrow('Not enough candidates')
    expect(() => buildCatalog({ ...definition, epoch: 2016 }, csv, provenance)).toThrow('epoch')
    expect(() => buildCatalog({ ...definition, id: 'nearest-neighbors' }, csv, provenance)).toThrow('reserved')
  })

  it('runs the authoring CLI offline and refuses accidental overwrites', () => {
    const directory = mkdtempSync(join(tmpdir(), 'star-view-catalog-'))
    const input = join(directory, 'adopted.json')
    const output = join(directory, 'custom-sample')
    const script = fileURLToPath(new URL('../scripts/catalogs.ts', import.meta.url))
    try {
      writeFileSync(join(directory, 'candidates.csv'), csv)
      writeFileSync(input, JSON.stringify({
        manifest: { ...parseCatalogManifest(manifest), id: 'custom-sample', objectCount: 4 },
        candidatesCsv: 'candidates.csv',
        provenance: Object.fromEntries(small.map((star) => [star.id, { source: star.notes }])),
      }))
      execFileSync(process.execPath, [script, 'build', input, output])
      const before = readFileSync(join(output, 'stars.csv'), 'utf8')
      expect(parseStarCatalog(before)).toHaveLength(4)
      expect(spawnSync(process.execPath, [script, 'build', input, output]).status).toBe(1)
      execFileSync(process.execPath, [script, 'build', input, output, '--force'])
      expect(readFileSync(join(output, 'stars.csv'), 'utf8')).toBe(before)
      expect(execFileSync(process.execPath, [script, 'validate', output], { encoding: 'utf8' })).toContain('4 rows')
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('keeps authoring inputs contained and refuses symlinked outputs', () => {
    const directory = mkdtempSync(join(tmpdir(), 'star-view-catalog-security-'))
    const recipeDirectory = join(directory, 'recipe')
    const input = join(recipeDirectory, 'adopted.json')
    const script = fileURLToPath(new URL('../scripts/catalogs.ts', import.meta.url))
    const definition = { ...parseCatalogManifest(manifest), id: 'custom-secure', objectCount: 4 }
    const provenance = Object.fromEntries(parseStarCatalog(csv).map((star) => [star.id, { source: star.notes }]))
    try {
      mkdirSync(recipeDirectory)
      writeFileSync(join(directory, 'outside.csv'), csv)
      const recipe = (candidatesCsv: string) => JSON.stringify({ manifest: definition, candidatesCsv, provenance })
      writeFileSync(input, recipe('../outside.csv'))
      expect(spawnSync(process.execPath, [script, 'build', input, join(directory, 'escaped')], { encoding: 'utf8' }).stderr).toContain('stay inside')
      writeFileSync(input, recipe(join(directory, 'outside.csv')))
      expect(spawnSync(process.execPath, [script, 'build', input, join(directory, 'absolute')], { encoding: 'utf8' }).stderr).toContain('must be relative')
      writeFileSync(join(recipeDirectory, 'candidates.csv'), csv)
      writeFileSync(input, recipe('candidates.csv'))
      symlinkSync(join(directory, 'real-output'), join(directory, 'linked-output'))
      expect(spawnSync(process.execPath, [script, 'build', input, join(directory, 'linked-output'), '--force'], { encoding: 'utf8' }).stderr).toContain('symbolic link')
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('formats presentation distances without changing canonical data', () => {
    expect(formatDistance(0.5, 'ly')).toBe('1.63 ly')
    expect(formatDistance(0.5, 'pc')).toBe('0.50 pc')
    expect(formatDistance(-1, 'ly', 3)).toBe('-3.262 ly')
    expect(formatDistance(-0.00001, 'pc')).toBe('0.00 pc')
    expect(formatDistance(63_467.79, 'pc')).toBe('63,467.79 pc')
    expect(temperatureToColor(null).r).toBe(temperatureToColor(null).b)
  })

  it('uses the distance modulus with inclusive unrounded thresholds', () => {
    expect(apparentVisualMagnitude(7, 10)).toBe(7)
    expect(apparentVisualMagnitude(7, 1)).toBe(2)
    expect(apparentVisualMagnitude(7, 100)).toBe(12)
    expect(apparentVisualMagnitude(-1, 10)).toBe(-1)
    for (const distance of [0, -1, NaN, Infinity]) expect(apparentVisualMagnitude(7, distance)).toBeNull()
    for (const magnitude of [null, NaN, Infinity]) expect(apparentVisualMagnitude(magnitude, 10)).toBeNull()
    const observer = { id: 'base', type: 'star', x_pc: 100, y_pc: 0, z_pc: 0 } as Star
    const target = { ...observer, id: 'target', x_pc: 110 }
    const tier = (star: Star, base: Star, magnitude: number, limit: number) => mapVisibilityTier(star, base, null, 'sun', magnitude, limit)
    expect(tier(target, observer, 7, 7)).toBe('eligible')
    expect(tier(target, observer, 7.00001, 7)).toBe('background')
    expect(tier({ ...target, x_pc: 100 }, observer, 12, 0)).toBe('base')
    expect(tier({ ...target, id: 'base' }, observer, 12, 0)).toBe('base')
  })
})
