import { describe, expect, it, beforeAll, afterAll, vi } from 'vitest'
import { generatedJsonFetch } from './test-support/generated-json'
import nearby from './data/nearby-planets.json'
import statsRaw from './data/object-stats.json?raw'
import { extrasolarPhysicalSpecs, extrasolarOrbitalSpecs, type ExtrasolarPlanet } from './exoplanet-properties'
import { parseObjectStats } from './object-stats'
import { planetDescriptionForId } from './planet-properties'
import { loadPlanetarySystem, planetarySystemForStar, planetCountForStar, planetHostId, formatOrbitalDistance } from './planetary-systems'

const extrasolarPlanets = nearby.planets as readonly ExtrasolarPlanet[]
const stats = parseObjectStats(JSON.parse(statsRaw))
beforeAll(async () => {
  vi.stubGlobal('fetch', generatedJsonFetch)
  await Promise.all(nearby.systems.map((system) => loadPlanetarySystem(system.hostStarId)))
})
afterAll(() => vi.unstubAllGlobals())

describe('nearby exoplanet coverage and scientific qualifications', () => {
  it('covers every frozen host count and connects all rows to a detail card', () => {
    // 363 nearest-5000, western constellation and naked-eye stellar hosts plus the pulsars Lich, PSR J1719-1438, PSR B0329+54 and PSR J2322-2650.
    expect(nearby.systems).toHaveLength(367)
    expect(extrasolarPlanets).toHaveLength(573)
    for (const system of nearby.systems) {
      const hostStats = stats[system.hostStarId]!
      expect(system.planets).toHaveLength(hostStats.known_planets!)
      expect(planetarySystemForStar(system.hostStarId)).toBeDefined()
      for (const planet of system.planets) {
        const description = planetDescriptionForId(planet.id)!
        expect(description.hostStarId).toBe(system.hostStarId)
        expect(JSON.stringify(extrasolarPhysicalSpecs(description as typeof extrasolarPlanets[number]))).not.toMatch(/NaN|Infinity|undefined/)
      }
    }
  })

  it('serves another catalog ID of the same host from that host system', async () => {
    // Ran in the western constellation catalog is Epsilon Eridani in nearest-100.
    expect(planetHostId('hip-16537')).toBe('epsilon-eridani')
    expect(planetCountForStar('hip-16537')).toBe(planetCountForStar('epsilon-eridani'))
    await loadPlanetarySystem('hip-16537')
    expect(planetarySystemForStar('hip-16537')).toMatchObject({ hostStarId: 'hip-16537', planets: planetarySystemForStar('epsilon-eridani')!.planets })
  })

  it('cites the paper of a planet the archive does not list yet', () => {
    const planet = extrasolarPlanets.find((planet) => planet.id === 'exo-hd-85488-b')!
    expect(planet.hostStarId).toBe('cns5-2435')
    expect(extrasolarOrbitalSpecs(planet).find((spec) => spec.id === 'source')).toMatchObject({ value: 'Binnenfeld et al. 2026', sourceUrl: 'https://arxiv.org/abs/2612.26186' })
  })

  it('distinguishes minimum mass, calculated radii and equilibrium temperature', () => {
    const planet = extrasolarPlanets.find((planet) => planet.id === 'exo-proxima-cen-b')!
    const specs = extrasolarPhysicalSpecs(planet)
    expect(specs.find((spec) => spec.id === 'mass')).toMatchObject({ label: 'Minimum mass (m sin i)', comparison: '1.06×Earth' })
    expect(specs.find((spec) => spec.id === 'radius')!.value).toContain('estimated')
    expect(specs.find((spec) => spec.id === 'temperature')!.detail).toContain('Not a measured surface temperature')
    expect(specs.map((spec) => spec.id)).not.toContain('surface-gravity')
  })

  it('shortens orbital distances and converts them to kilometers', () => {
    const distance = (name: string) => extrasolarOrbitalSpecs(extrasolarPlanets.find((planet) => planet.name === name)!).find(({ id }) => id === 'semi-major-axis')
    expect(distance('Proxima Cen d')).toMatchObject({ value: '0.029 AU', conversions: ['4.31 million km', 'Listed as 0.02881 AU'] })
    expect(distance('GJ 163 d')).toMatchObject({ value: '1.03 AU', conversions: ['154 million km'] })
    expect(distance('COCONUTS-2 b')).toMatchObject({ value: '7,510 AU', conversions: ['1.12 trillion km', 'Listed as 7,506 AU'] })
    expect(distance('GJ 508.2 b')!.value).toBe('> 4.85 AU')
  })

  it('omits unavailable properties and preserves upper limits in comparisons', () => {
    const planet = extrasolarPlanets[0]!
    expect(extrasolarPhysicalSpecs({ ...planet, metrics: {} })).toEqual([])
    const limited = extrasolarPhysicalSpecs({ ...planet, metrics: { pl_bmasse: { ...planet.metrics.pl_bmasse!, limit: 1 } } })[0]!
    expect(limited.value).toMatch(/^< /)
    expect(limited.comparison).toMatch(/^< /)
    const missing = extrasolarPlanets.find((planet) => planet.name === 'GJ 367 c')!
    expect(extrasolarOrbitalSpecs(missing).map((spec) => spec.id)).not.toContain('semi-major-axis')
    expect(formatOrbitalDistance(planetarySystemForStar(missing.hostStarId)!.planets.find((planet) => planet.id === missing.id)!)).toBe('—')
  })
})
