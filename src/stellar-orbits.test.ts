import { describe, expect, it, beforeAll, afterAll, vi } from 'vitest'
import { generatedJsonFetch } from './test-support/generated-json'
import { readFileSync } from 'node:fs'
import { parseStarCatalog } from './catalog'
import { completeCatalogCompanions } from './stellar-companions'
import { indexStarSystems, reviewedCompactSystems, reviewedStarSystems } from './star-systems'
import { binaryForOrbit, eccentricAnomaly, loadStellarOrbits, orbitalPlanePoint, orbitBarycenterVisible, orbitHasGeometry, orbitHasPlaneGeometry, orbitMassFraction, projectedOrbitPoint, stellarOrbitsForSystem, type StellarOrbit } from './stellar-orbits'
import orbitData from './data/stellar-orbits.json'
import compactData from './data/compact-system-orbits.json'
import audit from '../catalog-work/star-systems/stellar-orbits-audit.json'
import { NOTABLE_ORBITS } from './orbit-tool'

// TypeScript leaves a JSON module this large untyped.
const data = orbitData as unknown as { systems: { systemId: string; name: string; orbits: StellarOrbit[] }[] }

const stars = completeCatalogCompanions(parseStarCatalog(readFileSync(new URL('./data/stars.csv', import.meta.url), 'utf8')))
const systems = indexStarSystems(stars)
beforeAll(async () => {
  vi.stubGlobal('fetch', generatedJsonFetch)
  await Promise.all(data.systems.map((system) => loadStellarOrbits(system.systemId)))
})
afterAll(() => vi.unstubAllGlobals())

describe('reviewed stellar orbits', () => {
  it('keeps the new relative Nunki orbit and close Spica/YY Gem scope explicit', () => {
    const nunki = data.systems.find((system) => system.systemId === 'msc-18553-2618')!.orbits[0]!
    expect(nunki.primaryIds).toEqual(['bright-nunki'])
    expect(nunki.secondaryIds).toEqual(['msc-18553-2618-ab'])
    expect(nunki.periodYears * 365.25).toBeCloseTo(134.779, 6)
    expect(nunki.semiMajorAxisAu).toBe(1.26)
    expect(nunki.sourceUrl).toContain('2603.17011')
    const spica = data.systems.find((system) => system.systemId === 'msc-13252-1110')!.orbits[0]!
    expect(spica.secondaryIds).toEqual(['msc-13252-1110-ab'])
    expect(spica.periodYears * 365.25).toBeCloseTo(4.0145, 6)
    expect(orbitHasGeometry(spica)).toBe(false)
    const castor = data.systems.find((system) => system.systemId === 'msc-07346+3153')!.orbits
    const yyGem = castor.find((orbit) => orbit.primary === 'Ca' && orbit.secondary === 'Cb')!
    expect(yyGem.eccentricity).toBe(0)
    expect(yyGem.periastronEpoch).toBeNull() // Eclipse timing is not periastron.
    expect(orbitHasGeometry(yyGem)).toBe(false)
    expect(castor.find((orbit) => orbit.secondary === 'C')?.secondaryIds)
      .toEqual(['msc-07346+3153-c', 'msc-07346+3153-cb'])
  })

  it('reproduces published signed offsets and keeps the beta Aur HJD convention distinct from MJD', () => {
    const predict = (orbit: StellarOrbit, elapsedDays: number, angularAxisMas: number) => {
      const mean = 2 * Math.PI * ((elapsedDays / (orbit.periodYears * 365.25) % 1 + 1) % 1)
      let anomaly = mean
      for (let step = 0; step < 15; step++) anomaly -= (anomaly - orbit.eccentricity! * Math.sin(anomaly) - mean)
        / (1 - orbit.eccentricity! * Math.cos(anomaly))
      const point = projectedOrbitPoint(orbit, anomaly)
      return { east: -point.x * angularAxisMas, north: -point.y * angularAxisMas }
    }
    const nunki = data.systems.find((system) => system.systemId === 'msc-18553-2618')!.orbits[0]!
    for (const [mjd, east, north] of [[57950.11, -22.76, 11.08], [57992.06, -3.58, 19.55], [58005.07, 5.05, 14.47]]) {
      const point = predict(nunki, mjd! - nunki.periastronEpoch!, 18)
      expect(Math.abs(point.east - east!)).toBeLessThan(.1)
      expect(Math.abs(point.north - north!)).toBeLessThan(.1)
    }
    const betaAur = data.systems.find((system) => system.systemId === 'orb6-05595+4457-aa-ab')!.orbits[0]!
    expect(betaAur.epochKind).toBe('HJD')
    expect(betaAur.periastronEpoch).toBe(2453827.2048)
    for (const [mjd, east, north] of [[60232.4493, -2.003, .238], [60234.5388, 2.377, -.496], [60259.3951, 1.507, -1.401]]) {
      // Omitting the small heliocentric correction is adequate at this 0.04 mas
      // tolerance; confusing reduced HJD with MJD shifts the orbit by 0.5 day.
      const point = predict(betaAur, mjd! + 2400000.5 - betaAur.periastronEpoch!, 3.36514)
      expect(Math.abs(point.east - east!)).toBeLessThan(.04)
      expect(Math.abs(point.north - north!)).toBeLessThan(.04)
    }
  })

  it('attaches the orbits of split nearby stars to their inner pairs only', () => {
    const pairs = (id: string) => data.systems.find((system) => system.systemId === id)!.orbits.map((orbit) => [...orbit.primaryIds, ...orbit.secondaryIds])
    expect(pairs('cns5-gj-719')).toEqual([['cns5-4590', 'cns5-4590-ab']])
    expect(pairs('cns5-gj-233')).toContainEqual(['cns5-1600', 'cns5-1600-ab'])
    // The outer orbit of HD 45088 belongs to Aa and Ab together; 16 Cyg A and C are separate stars in the app.
    expect(data.systems.find((system) => system.systemId === 'cns5-gj-233')!.orbits.find((orbit) => orbit.secondary === 'B'))
      .toMatchObject({ primary: 'A', primaryIds: ['cns5-1600', 'cns5-1600-ab'], secondaryIds: ['cns5-1599'] })
    expect(pairs('cns5-gj-765.1')).toEqual([['cns5-4877', 'cns5-4878']])
    // WDS A,B of HD 51849 are both inside our A; the ORB6 pair at HD 200560's WDS position is the background star HD 200595.
    expect(pairs('cns5-gj-256')).toEqual([])
    expect(pairs('cns5-gj-816.1')).toEqual([])
  })

  it('audits every reviewed system and retains exact disjoint component scopes', () => {
    const systems = [...data.systems, ...compactData.systems]
    const reviewed = [...reviewedStarSystems, ...reviewedCompactSystems]
    expect(new Set(systems.map((s) => s.systemId))).toEqual(new Set(reviewed.map((s) => s.id)))
    for (const system of systems) {
      const ids = new Set(reviewed.find((s) => s.id === system.systemId)!.components.map((c) => c.starId))
      const pairs = new Set<string>()
      for (const orbit of system.orbits) {
        expect(orbit.periodYears).toBeGreaterThan(0)
        expect(orbit.primaryIds.length).toBeGreaterThan(0)
        expect(orbit.secondaryIds.length).toBeGreaterThan(0)
        for (const id of [...orbit.primaryIds, ...orbit.secondaryIds]) expect(ids.has(id)).toBe(true)
        expect(orbit.primaryIds.some((id) => orbit.secondaryIds.includes(id))).toBe(false)
        if (orbit.semiMajorAxisAu !== null) expect(orbit.semiMajorAxisAu).toBeGreaterThan(0)
        if (orbit.eccentricity !== null) {
          expect(orbit.eccentricity).toBeGreaterThanOrEqual(0)
          expect(orbit.eccentricity).toBeLessThan(1)
        }
        const pair = [orbit.primaryIds.slice().sort().join(','), orbit.secondaryIds.slice().sort().join(',')].sort().join('|')
        expect(pairs.has(pair)).toBe(false)
        pairs.add(pair)
        if (orbit.grade === 9) expect(orbit.semiMajorAxisAu).toBeNull()
      }
    }
  })

  it('retains the Eta Carinae fit without assuming a unique sky projection', () => {
    const orbit = compactData.systems.find((system) => system.systemId === 'eta-carinae-system')!.orbits[0] as unknown as StellarOrbit
    expect(orbit).toMatchObject({
      periodDays: 2022.7, periodErrorDays: 1.3, semiMajorAxisAu: 15.45, eccentricity: 0.9,
      inclinationRangeDeg: [130, 145], nodeDeg: null, argumentDeg: 248, argumentComponent: 'A',
      periastronEpoch: 2454850.1, epochKind: 'JD', fitErrors: { periastronDays: [2.6, 2.3], argumentDeg: [5, 4] },
    })
    expect(orbit.periodYears * 365.25).toBeCloseTo(2022.7, 2)
    expect(orbitHasPlaneGeometry(orbit)).toBe(true)
    expect(orbitHasGeometry(orbit)).toBe(false)
  })

  it('uses the Sirius relative axis, not either individual barycentric axis', () => {
    const system = systems.get('sirius-b')!
    const [orbit] = stellarOrbitsForSystem(system)
    expect(orbit!.periodYears).toBeCloseTo(50.1284)
    expect(orbit!.semiMajorAxisAu).toBeCloseTo(7.4957 / 0.3806693, 3)
    expect(orbitHasGeometry(orbit!)).toBe(true)
    expect(orbitBarycenterVisible(system, orbit!)).toBe(true)
    const fraction = orbitMassFraction(system, orbit!)!
    expect(fraction).toBeGreaterThan(0.3)
    expect(fraction).toBeLessThan(0.4)
  })

  it('matches both EZ Aquarii orbits to the A/C inner pair and AC–B outer pair', () => {
    const system = systems.get('ez-aquarii-c')!
    expect(system.id).toBe('ez-aquarii')
    const orbits = stellarOrbitsForSystem(system)
    expect(orbits).toHaveLength(2)
    const inner = orbits.find((o) => o.primary === 'A' && o.secondary === 'C')!
    expect(inner.primaryIds).toEqual(['ez-aquarii-a'])
    expect(inner.secondaryIds).toEqual(['ez-aquarii-c'])
    expect(inner.periodYears * 365.25).toBeCloseTo(3.786516, 6)
    expect(inner.eccentricity).toBe(0)
    expect(inner.semiMajorAxisAu).toBeNull()
    expect(inner.nodeDeg).toBeNull()
    expect(orbitHasGeometry(inner)).toBe(false)
    const outer = orbits.find((o) => o.primary === 'AC' && o.secondary === 'B')!
    expect(outer.primaryIds).toEqual(['ez-aquarii-a', 'ez-aquarii-c'])
    expect(outer.secondaryIds).toEqual(['ez-aquarii-b'])
    expect(outer.periodYears * 365.25).toBeCloseTo(822.6)
    expect(outer.eccentricity).toBe(0.439)
    expect(outer.semiMajorAxisAu).toBeCloseTo(0.3473 * 1000 / 293.6, 7)
    expect(orbitHasGeometry(outer)).toBe(true)
    expect(stellarOrbitsForSystem({ ...system, components: system.components.filter((c) => c.label !== 'C') })).toHaveLength(0)
  })

  it('covers the formerly name-only nearby systems and records no unaudited UI groups', () => {
    expect(audit.unreviewedNameGroups).toEqual([])
    for (const id of ['luhman-16', 'luyten-726-8', 'ross-614', 'wolf-424', 'gj-1245',
      'ei-cancri', 'stein-2051', 'xi-bootis', 'p-eridani', 'l-601-78']) {
      expect(data.systems.find((s) => s.systemId === id)!.orbits.length).toBeGreaterThan(0)
    }
    const luhman = data.systems.find((s) => s.systemId === 'luhman-16')!.orbits[0]!
    expect(luhman.epochKind).toBe('Julian year')
    expect(luhman.periastronEpoch).toBe(2018.06)
  })

  it('reconciles flat close-pair labels without assigning their outer companions to the inner orbit', () => {
    const gj105 = data.systems.find((s) => s.systemId === 'gj-105')!.orbits
    expect(gj105).toHaveLength(1)
    expect(gj105[0]!.secondaryIds).toEqual(['gj-105-c'])
    const gj22 = data.systems.find((s) => s.systemId === 'gj-22')!.orbits
    expect(gj22.find((o) => o.secondary === 'C')!.primaryIds).toEqual(['cns5-0155'])
    expect(gj22.find((o) => o.secondary === 'B')!.primaryIds).toEqual(['cns5-0155', 'gj-22-c'])
    const gj570 = data.systems.find((s) => s.systemId === 'gj-570')!.orbits
    expect(gj570.find((o) => o.primary === 'B')!.secondaryIds).toEqual(['10pc-0146'])
    expect(gj570.find((o) => o.primary === 'A')!.secondaryIds).toEqual(['10pc-0145', '10pc-0146'])
    const gj1245 = data.systems.find((s) => s.systemId === 'gj-1245')!.orbits
    expect(gj1245.find((o) => o.secondary === 'C')!.secondaryIds).toEqual(['10pc-0088'])
    expect(gj1245.find((o) => o.secondary === 'B')!.primaryIds).toEqual(['10pc-0087', '10pc-0088'])
  })

  it('resolves explicitly cataloged nested centers of mass', () => {
    const mintaka = data.systems.find((s) => s.systemId === 'msc-05320-0018')!.orbits
    const outer = mintaka.find((o) => o.primary === 'Aa')!
    expect(outer.primaryIds).toHaveLength(2)
    expect(outer.secondaryIds).toEqual(['msc-05320-0018-ab'])
    const lambda = data.systems.find((s) => s.systemId === 'msc-04007+1229')!.orbits
    expect(lambda.find((o) => o.primary === 'Aab')!.primaryIds).toHaveLength(2)
    const tau = data.systems.find((s) => s.systemId === 'msc-04422+2257')!.orbits
    expect(tau.find((o) => o.primary === 'Aab')!.primaryIds).toEqual(['hip-21881', 'msc-04422+2257-ab'])
    expect(tau.find((o) => o.primary === 'Aa')!.periodYears * 365.25).toBeCloseTo(2.9565)
    const orion = data.systems.find((s) => s.systemId === 'msc-05353-0524')!.orbits
    expect(orion).toHaveLength(1)
    expect(orion[0]!.primaryIds).toEqual(['trapezium-theta1-orionis-a'])
    expect(orion[0]!.secondaryIds).toEqual(['msc-05353-0524-aa2'])
  })

  it('keeps every letter of compound orbit sides and reconciles Algol hierarchy levels', () => {
    const castor = data.systems.find((s) => s.systemId === 'msc-07346+3153')!.orbits
    expect(castor.find((o) => o.primary === 'AB')!.primaryIds).toHaveLength(4)
    const ashlesha = data.systems.find((s) => s.systemId === 'msc-08468+0625')!.orbits
    const outer = ashlesha.find((o) => o.primary === 'AB')!
    expect(outer.primaryIds).toEqual(['hip-43109', 'msc-08468+0625-b'])
    expect(outer.secondaryIds).toEqual(['msc-08468+0625-ca', 'msc-08468+0625-cb'])
    const algol = data.systems.find((s) => s.systemId === 'msc-03082+4057')!.orbits
    expect(algol.find((o) => o.primary === 'Aa')!.periodYears * 365.25).toBeCloseTo(2.867328)
    expect(algol.find((o) => o.primary === 'A')!.primaryIds).toEqual(['bright-algol', 'msc-03082+4057-ab'])
    const gj667 = data.systems.find((s) => s.systemId === 'gj-667')!.orbits
    expect(gj667.find((o) => o.primary === 'AB')!.primaryIds).toEqual(['cns5-4252', 'gj-667-b'])
  })

  it('requires source cross-references for implicit ORB6 pair labels and preserves photocenter limits', () => {
    const rhoTau = data.systems.find((s) => s.systemId === 'msc-04338+1451')!.orbits
    expect(rhoTau.every((o) => o.catalog === 'ORB6')).toBe(true)
    const inner = rhoTau.find((o) => o.primary === 'Aa')!
    expect(inner.grade).toBe(9)
    expect(inner.semiMajorAxisAu).toBeNull()
    expect(orbitHasGeometry(inner)).toBe(false)
    expect(audit.reconciled.some((r) => r.systemId === 'msc-04338+1451' && r.sourcePair === '')).toBe(true)
  })

  it('does not turn missing subcomponents, planets or adjacent systems into stellar pairs', () => {
    for (const id of ['gj-835']) expect(data.systems.find((s) => s.systemId === id)!.orbits).toEqual([])
    const cephei = data.systems.find((s) => s.systemId === 'gamma-cephei')!.orbits
    expect(cephei.every((o) => o.periodYears > 10)).toBe(true)
    const tau = data.systems.find((s) => s.systemId === 'msc-04287+1552')!.orbits
    expect(tau).toHaveLength(1)
    expect(tau[0]!.periodYears).toBe(16.26)
    const theta2 = data.systems.find((s) => s.systemId === 'orb6-04287+1552-aa-ab')!.orbits
    expect(theta2).toHaveLength(1)
    expect(theta2[0]!).toMatchObject({ primary: 'Aa', secondary: 'Ab', primaryIds: ['hip-20894'] })
    expect(theta2[0]!.periodYears).toBeCloseTo(140.730 / 365.25)
    expect(theta2[0]!.semiMajorAxisAu).toBeGreaterThan(0)
    expect(audit.identityAmbiguities.some((r) => r.wdsId === '05353-0523')).toBe(true)
  })

  it('attaches Proxima to the AB center of mass and hides unavailable catalog branches', () => {
    const system = systems.get('proxima-centauri')!
    const outer = stellarOrbitsForSystem(system).find((o) => o.secondary === 'C')!
    expect(outer.primaryIds).toEqual(['alpha-centauri-a', 'alpha-centauri-b'])
    expect(outer.secondaryIds).toEqual(['proxima-centauri'])
    expect(outer.periodYears).toBe(547000)
    expect(stellarOrbitsForSystem({ ...system, components: system.components.filter((c) => c.label !== 'C') })).toHaveLength(1)
  })

  it('does not invent a barycenter when a required mass is unavailable', () => {
    const system = systems.get('sirius-a')!
    const orbit = stellarOrbitsForSystem(system)[0]!
    const missing = { ...system, components: system.components.map((c) => ({ ...c, star: { ...c.star, mass_solar: null } })) }
    expect(orbitMassFraction(missing, orbit)).toBeNull()
    expect(orbitBarycenterVisible(missing, orbit)).toBe(false)
  })

  it('offers only single-star pairs with both masses and a complete relative orbit to the orbit tool', () => {
    const sirius = systems.get('sirius-a')!
    const orbit = stellarOrbitsForSystem(sirius)[0]!
    const pair = binaryForOrbit(sirius, orbit)!
    expect(pair.name).toBe('Sirius A–B')
    expect(pair.stars.map((star) => star.id)).toEqual(['sirius-a', 'sirius-b'])
    expect(pair.orbit.semiMajorAxisAu).toBeCloseTo(7.4957 / 0.3806693, 3)
    expect(pair.masses.map(({ modelScope }) => modelScope)).toEqual([null, null])
    expect(binaryForOrbit({ ...sirius, components: sirius.components.map((c) => ({ ...c, star: { ...c.star, mass_solar: null } })) }, orbit)).toBeNull()
    const mass_model = { value_solar: 2, status: 'model-derived' as const, reference: 'model paper', source_url: 'https://example.org', scope: 'Isochrone fit.' }
    const modelled = binaryForOrbit({ ...sirius, components: sirius.components.map((c) => ({ ...c,
      star: c.star.id === 'sirius-b' ? { ...c.star, mass_solar: null, stellar_observations: { mass_model } } : c.star })) }, orbit)!
    expect(modelled.masses[1]).toEqual({ value: 2, modelScope: 'Isochrone fit.' })
    expect(modelled.masses[0]!.modelScope).toBeNull()
    expect(binaryForOrbit(sirius, { ...orbit, eccentricity: null })).toBeNull()
    expect(binaryForOrbit(sirius, { ...orbit, grade: 9 })).toBeNull()
    const centauri = systems.get('proxima-centauri')!
    expect(binaryForOrbit(centauri, stellarOrbitsForSystem(centauri).find((o) => o.secondary === 'C')!)).toBeNull()
  })

  it('keeps every notable orbit tool pair complete in the nearest-1000 catalog the tool falls back to', () => {
    const catalog = JSON.parse(readFileSync(new URL('./data/generated/catalogs/nearest-1000.json', import.meta.url), 'utf8')) as { stars: Parameters<typeof indexStarSystems>[0] }
    const byId = new Map([...indexStarSystems(catalog.stars).values()].map((system) => [system.id, system]))
    for (const [systemId, orbitId, name] of NOTABLE_ORBITS) {
      const system = byId.get(systemId)!
      expect(binaryForOrbit(system, stellarOrbitsForSystem(system).find(({ id }) => id === orbitId)!)?.name, orbitId).toBe(name)
    }
  })

  it('solves Kepler’s equation even for very elongated orbits', () => {
    for (const eccentricity of [0, 0.5, 0.95]) {
      for (const meanAnomaly of [0.1, 1, 3, 6]) {
        const E = eccentricAnomaly(meanAnomaly, eccentricity)
        expect(E - eccentricity * Math.sin(E)).toBeCloseTo(meanAnomaly, 9)
      }
    }
  })

  it('suppresses an interior barycenter and incomplete orbital geometry', () => {
    const system = systems.get('sirius-a')!
    const orbit = stellarOrbitsForSystem(system)[0]!
    expect(orbitBarycenterVisible(system, { ...orbit, semiMajorAxisAu: 0.001 })).toBe(false)
    expect(orbitHasGeometry({ ...orbit, inclinationDeg: null })).toBe(false)
    expect(orbitHasPlaneGeometry({ ...orbit, inclinationDeg: null, nodeDeg: null, argumentDeg: null })).toBe(true)
    expect(orbitHasPlaneGeometry({ ...orbit, semiMajorAxisAu: null })).toBe(false)
  })

  it('gives Leepwal a modelled axis for the view from above, never a sky orientation', () => {
    const [orbit, ...rest] = data.systems.find((system) => system.systemId === 'sb9-793')!.orbits
    expect(rest).toHaveLength(0)
    expect(orbit).toMatchObject({ semiMajorAxisAu: 0.2, eccentricity: 0.5, inclinationDeg: null, nodeDeg: null, periodYears: 8.024 / 365.25 })
    expect(orbit!.axisModel?.scope).toContain('Kepler')
    expect(orbitHasPlaneGeometry(orbit!)).toBe(true)
    expect(orbitHasGeometry(orbit!)).toBe(false)
  })

  it('projects face-on and edge-on orbits in the astronomical sky convention', () => {
    const orbit = { eccentricity: 0, inclinationDeg: 0, nodeDeg: 0, argumentDeg: 0, primary: 'A', argumentComponent: 'B' } as StellarOrbit
    expect(projectedOrbitPoint(orbit, 0).y).toBeCloseTo(-1)
    expect(projectedOrbitPoint(orbit, Math.PI / 2).x).toBeCloseTo(-1)
    expect(projectedOrbitPoint({ ...orbit, inclinationDeg: 90 }, Math.PI / 2).x).toBeCloseTo(0)
    expect(projectedOrbitPoint({ ...orbit, argumentComponent: 'A' }, 0).y).toBeCloseTo(1)
  })

  it('scopes SB9 and ORB6 orbits to the MSC subsystem with their period', () => {
    const orbits = (id: string) => data.systems.find((system) => system.systemId === id)!.orbits
    // ORB6 "MCA 18 Aa,Ab" (9.4 yr) is MSC Aab-Ac; the 8-day eclipsing pair keeps Aa-Ab.
    const eta = orbits('msc-05245-0224')
    expect(eta.find((orbit) => orbit.reference === 'Tok2020e')).toMatchObject({ primary: 'Aab', secondary: 'Ac' })
    expect(eta.find((orbit) => orbit.primary === 'Aa' && orbit.secondary === 'Ab')!.periodYears * 365.25).toBeCloseTo(7.99, 1)
    // SB9 1503 (6.0 d) is HD 895 Ca-Cb, never the wide A-B pair.
    expect(orbits('msc-00134+2659').some((orbit) => orbit.catalog === 'SB9' && orbit.primary === 'A')).toBe(false)
  })

  it('shows the unforeshortened orbital ellipse from above', () => {
    const orbit = { eccentricity: 0.5, inclinationDeg: 90, nodeDeg: 123, argumentDeg: 42 } as StellarOrbit
    expect(orbitalPlanePoint(orbit, 0).x).toBeCloseTo(0.5)
    expect(orbitalPlanePoint(orbit, Math.PI).x).toBeCloseTo(-1.5)
    const top = orbitalPlanePoint(orbit, Math.PI / 2)
    expect(top.x).toBeCloseTo(-0.5)
    expect(top.y).toBeCloseTo(-Math.sqrt(0.75))
    expect(orbitalPlanePoint({ ...orbit, inclinationDeg: 0, nodeDeg: 0, argumentDeg: 0 } as StellarOrbit, Math.PI / 2)).toEqual(top)
  })
})
