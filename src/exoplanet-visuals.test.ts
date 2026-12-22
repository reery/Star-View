import { describe, expect, it } from 'vitest'
import nearby from './data/nearby-planets.json'
import type { Star } from './catalog-model'
import type { ExtrasolarPlanet } from './exoplanet-properties'
import { likelyPlanetType, sizeNeighbors, tidalLocking } from './exoplanet-visuals'

const planets = nearby.planets as unknown as readonly ExtrasolarPlanet[]
const type = (name: string) => likelyPlanetType(planets.find((planet) => planet.name === name)!)

describe('exoplanet card visuals', () => {
  it('guesses the planet type from size and says so', () => {
    expect(type('Proxima Cen d')).toMatchObject({ value: 'Rocky planet', detail: expect.stringContaining('estimated from its mass') })
    expect(type('TOI-2443 b')).toMatchObject({ value: 'Neptune-like (ice giant)', detail: expect.not.stringContaining('estimated') })
    expect(type('LHS 1140 b')!.value).toBe('Rocky or Neptune-like')
    expect(type('51 Peg b')!.value).toBe('Gas giant (hydrogen and helium)')
  })

  it('makes no guess without a radius or from a limit', () => {
    expect(type('HD 7924 b')).toBeNull()
    expect(type('HD 219134 d')).toBeNull()
  })

  it('guesses tidal locking from the orbital period and age', () => {
    const locked = (name: string, age_gyr: number | null = null) =>
      tidalLocking(planets.find((planet) => planet.name === name)!, { age_gyr } as Star)?.value
    expect(locked('Proxima Cen d')).toBe('Likely')
    expect(locked('51 Peg b')).toBe('Likely')
    expect(locked('TOI-2443 b')).toBe('Possibly')
    expect(locked('GJ 163 d')).toBe('Unlikely')
    expect(locked('HN Peg b')).toBeUndefined()
  })

  it('compares with Earth and the nearest smaller and larger bodies', () => {
    const ids = (radiusKm: number) => sizeNeighbors(radiusKm).map(({ id }) => id)
    expect(ids(2_156)).toEqual(['moon', 'mercury', 'earth'])
    expect(ids(4_414)).toEqual(['mars', 'venus', 'earth'])
    expect(ids(15_071)).toEqual(['earth', 'neptune'])
    expect(ids(90_000)).toEqual(['earth', 'jupiter'])
  })
})
