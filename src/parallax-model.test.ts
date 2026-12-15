import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseStarCatalog } from './catalog'
import type { Star } from './catalog-model'
import { cepheidDistance, cepheidPower, coinDistanceKm, distanceAgainst, distanceOf, FAR_JUMP, gaiaError, jumpOf, landmarkFor, metersOnMoon, PARALLAX_STARS, parallaxSubject, photoMonths, PLACING_GOAL, placingSteps, telescopeError, widthInOrbits, type ParallaxStar } from './parallax-model'
import { catalogSourceUrl } from './test-support/catalog-source'

describe('Parallax insight', () => {
  it('uses the catalogs’ own values', () => {
    for (const { catalog, ...example } of PARALLAX_STARS) {
      const star = parseStarCatalog(readFileSync(catalogSourceUrl(catalog), 'utf8')).find(({ id }) => id === example.id)!
      const subject = parallaxSubject(star) as ParallaxStar
      expect(star.raw_astrometry!.parallax_mas, example.id).toBe(example.parallaxMas)
      expect(subject.errorMas, example.id).toBe(example.errorMas)
      // Photometry is resolved later, when the catalogs are generated.
      for (const key of ['parallaxMas', 'ra', 'dec', 'radiusSolar'] as const) expect(Math.abs(subject[key]! - example[key]!), `${example.id} ${key}`).toBeLessThan(0.011)
    }
  })

  it('explains what cannot be measured', () => {
    const sun = { type: 'star', name: 'Sun', x_pc: 0, y_pc: 0, z_pc: 0 } as Star
    expect(parallaxSubject(sun)).toContain('home')
    expect(parallaxSubject({ ...sun, type: 'hii_region', name: 'Orion Nebula', x_pc: 400 })).toContain('Orion Nebula is a cloud')
  })

  it('finds the same problem in every star as big as Betelgeuse, near or far', () => {
    const betelgeuse = PARALLAX_STARS[4]!
    expect(widthInOrbits(betelgeuse)).toBeCloseTo(3.14, 2)
    const percent = (parallaxMas: number) => 100 * telescopeError({ ...betelgeuse, parallaxMas }, 'radio')! / parallaxMas
    // The catalog's own uncertainty is 0.83 of 6.55 mas, or 13%.
    expect(percent(6.55)).toBeCloseTo(12.6, 1)
    expect(percent(65.5)).toBeCloseTo(12.6, 1)
  })

  it('follows Gaia’s published errors and limits', () => {
    expect(gaiaError(10)).toBeCloseTo(0.01, 3)
    expect(gaiaError(15)).toBeCloseTo(0.022, 3)
    expect(gaiaError(20)).toBeCloseTo(0.42, 1)
    expect(telescopeError(PARALLAX_STARS[1]!, 'radio')).toBeNull()
    expect(telescopeError({ ...PARALLAX_STARS[1]!, magnitude: 21 }, 'gaia')).toBeNull()
  })

  it('turns a jump into a distance and back', () => {
    expect(distanceOf(2 * 380.6693)).toBeCloseTo(8.57, 2)
    expect(distanceOf(jumpOf(500))).toBeCloseTo(500)
  })

  it('compares jumps with a coin', () => {
    expect(coinDistanceKm(2 * 768.0851)).toBeCloseTo(3.1, 1)
    expect(coinDistanceKm(FAR_JUMP)).toBeCloseTo(366, 0)
  })

  it('pictures a milliarcsecond as a person on the Moon', () => {
    expect(metersOnMoon(1)).toBeCloseTo(1.86, 2)
    expect(landmarkFor(metersOnMoon(FAR_JUMP))[2]).toBe('a tennis court')
    expect(metersOnMoon(FAR_JUMP)).toBeCloseTo(24.4, 1)
  })

  it('finds the Andromeda Galaxy’s distance from Hubble’s pulsing star', () => {
    // M31-V1 pulses every 31.4 days at about magnitude 19.4. Dust on the way makes it look a little farther than 2.5 million light-years.
    expect(cepheidDistance(31.4, 19.4) / 1e6).toBeCloseTo(2.8, 1)
    expect(cepheidPower(31.4)).toBeGreaterThan(cepheidPower(5))
  })

  it('photographs a star when Earth stands to either side of it', () => {
    expect(photoMonths(PARALLAX_STARS[0]!)).toEqual(['April', 'October'])
    expect(photoMonths(PARALLAX_STARS[4]!)).toEqual(['March', 'September'])
  })

  it('needs a backdrop that stands still', () => {
    expect(distanceAgainst(500, 1000)).toBeCloseTo(1000)
    expect(distanceAgainst(500, 5e9)).toBeCloseTo(500, 3)
  })

  it('places a steady star as finely as Gaia, but not Betelgeuse', () => {
    const best = { space: true, light: 1e6, visits: 70 }
    expect(placingSteps({ ...best, betelgeuse: false }).total).toBeCloseTo(0.01, 3)
    expect(placingSteps({ ...best, betelgeuse: true }).total).toBeGreaterThan(PLACING_GOAL)
    expect(placingSteps({ ...best, space: false, betelgeuse: false }).total).toBeGreaterThan(PLACING_GOAL)
  })
})
