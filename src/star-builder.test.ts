import { describe, expect, it } from 'vitest'
import { mainSequence, MAX_MASS, MAX_Z, MIN_MASS, SOLAR_Z } from './star-builder-model'
import { stellarFate } from './glossary-widget-fate'

describe('Star builder', () => {
  it('distinguishes a one-solar-mass star at zero age from the present Sun', () => {
    const model = mainSequence(0.02)
    const young = model.star(1)
    expect(young.luminosity).toBeCloseTo(0.6977, 4)
    expect(young.radius).toBeCloseTo(0.8882, 4)
    expect(young.temperature).toBeCloseTo(5597, 0)
    expect(model.lifetimeMyr(1)).toBeCloseTo(11000, -1)
  })

  it('changes the structure and hydrogen-burning lifetime with composition', () => {
    const poor = mainSequence(0.001), rich = mainSequence(0.03)
    expect(poor.star(2).radius).toBeCloseTo(1.123, 3)
    expect(poor.star(2).luminosity).toBeCloseTo(25.88, 2)
    expect(poor.star(2).temperature).toBeGreaterThan(rich.star(2).temperature)
    expect(poor.lifetimeMyr(2)).toBeLessThan(rich.lifetimeMyr(2)!)
  })

  it('matches the 1 M☉ PARSEC landmarks and measures time from hydrogen burning to exhaustion', () => {
    for (const [z, logL, logT, duration] of [[0.04, -0.25699, 3.72588, 10163.532 - 121.217],
      [0.06, -0.24863, 3.72496, 8772.581 - 148.12]] as const) {
      const sequence = mainSequence(z)
      const point = sequence.star(1)
      expect(point.luminosity).toBeCloseTo(10 ** logL, 6)
      expect(point.temperature).toBeCloseTo(10 ** logT, 2)
      expect(sequence.lifetimeMyr(1)).toBeCloseTo(duration, 1)
      expect(sequence.lifetimeMyr(0.74)).toBeNull()
      expect(sequence.lifetimeMyr(0.75)).toBeGreaterThan(25000)
    }
    expect(MAX_Z / SOLAR_Z).toBe(3)
    expect(() => mainSequence(MAX_Z + 0.001)).toThrow(RangeError)
  })

  it('joins the grids without jumps, including where their mass samples differ', () => {
    for (const z of [0.03, 0.04]) {
      const left = mainSequence(z - 1e-10), right = mainSequence(z + 1e-10)
      for (const m of [0.1, 0.75, 1, 2.35, 24, 100]) {
        expect(left.star(m).luminosity / right.star(m).luminosity).toBeCloseTo(1, 6)
        expect(left.star(m).radius / right.star(m).radius).toBeCloseTo(1, 6)
        if (m >= 0.75) expect(left.lifetimeMyr(m)! / right.lifetimeMyr(m)!).toBeCloseTo(1, 6)
      }
    }
  })

  it('keeps the curve on the diagram across the slider ranges', () => {
    for (const z of [0.0001, 0.0003, 0.001, 0.004, 0.01, 0.02, 0.03, 0.035, 0.04, 0.05, MAX_Z]) {
      const model = mainSequence(z)
      for (let i = 0; i <= 60; i++) {
        const mass = MIN_MASS * (MAX_MASS / MIN_MASS) ** (i / 60)
        const { radius, luminosity, temperature } = model.star(mass)
        expect(radius).toBeGreaterThan(0)
        expect(luminosity).toBeGreaterThan(0.0001)
        expect(luminosity).toBeLessThan(1e7)
        expect(temperature).toBeGreaterThan(2000)
        expect(temperature).toBeLessThan(80000)
        if (z > 0.03 && mass < 0.75) expect(model.lifetimeMyr(mass)).toBeNull()
        else expect(model.lifetimeMyr(mass)).toBeGreaterThan(z > 0.03 ? 2.7 : 3)
      }
    }
  })

  it('uses the same approximate remnant boundaries as the glossary', () => {
    expect([0.1, 7.99, 8, 24.99, 25, 100].map((m) => stellarFate(m).steps.at(-1)![0]))
      .toEqual(['White dwarf', 'White dwarf', 'Neutron star', 'Neutron star', 'Black hole', 'Black hole'])
  })
})
