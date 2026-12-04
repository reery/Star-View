import { describe, expect, it } from 'vitest'
import type { Star } from './catalog-model'
import { coneSelection, motionDirection, objectTypeCensus, radialVelocity, spectralGroup } from './graphs'

const object = (id: string, type: Star['type'], temperature_k: number | null) => ({ id, type, temperature_k }) as Star

describe('object type census', () => {
  it('counts the Sun as a star, merges sub-brown dwarfs and sorts by count', () => {
    const census = objectTypeCensus([
      object('sun', 'star', 5772), object('a', 'star', 3000), object('b', 'star', 4000),
      object('c', 'brown_dwarf', 1200), object('d', 'sub_brown_dwarf', 400), object('e', 'white_dwarf', null),
    ])
    expect(census.map(({ label, count }) => [label, count])).toEqual([['Stars', 3], ['Brown dwarfs', 2], ['White dwarfs', 1]])
    expect(census[0]!.typical.id).toBe('b')
    expect(census[2]!.typical.id).toBe('e')
  })
})

describe('spectral groups', () => {
  it('reads the Harvard class letter, skipping subdwarf and Am prefixes', () => {
    const group = (type: Star['type'], spectral_type: string | null) => spectralGroup({ type, spectral_type })
    expect(group('star', 'M5.5Ve')).toBe('M')
    expect(group('star', 'sdM1')).toBe('M')
    expect(group('star', 'kA2hA5mA7V')).toBe('A')
    expect(group('brown_dwarf', 'T8')).toBe('T')
    expect(group('white_dwarf', 'DA2')).toBe('D')
    expect(group('star', null)).toBeNull()
    expect(group('pulsar', 'B0')).toBeNull()
  })
})

describe('radial velocity', () => {
  const body = (x_pc: number, vx_kms: number | null) => ({ x_pc, y_pc: 0, z_pc: 0, vx_kms, vy_kms: 0, vz_kms: 0 }) as Star
  it('is negative while approaching the reference and needs both motions', () => {
    expect(radialVelocity(body(2, -10), body(0, 0))).toBe(-10)
    expect(radialVelocity(body(2, 5), body(4, 0))).toBe(-5)
    expect(radialVelocity(body(2, 5), body(0, null))).toBeNull()
    expect(radialVelocity(body(0, 5), body(0, 0))).toBeNull()
  })
})

describe('motion direction', () => {
  const body = (id: string, vx_kms: number | null, vy_kms: number, vz_kms: number) => ({ id, type: 'star', vx_kms, vy_kms, vz_kms }) as Star
  const sun = body('sun', 10, 20, 0)
  it('points along the velocity relative to the reference and needs both motions', () => {
    // Galactic +y, toward the rotation, is the scene's −z.
    expect(motionDirection(body('a', 10, 50, 0), sun)!.toArray().map((value) => value + 0)).toEqual([0, 0, -1])
    expect(motionDirection(body('a', null, 50, 0), sun)).toBeNull()
    expect(motionDirection(body('a', 10, 20, 0), sun)).toBeNull()
    expect(motionDirection(sun, sun)).toBeNull()
  })
  it('selects motions within a cone around a galactic direction', () => {
    const cone = coneSelection(89.6, 0.2, 30.4, sun)
    expect([cone.label, cone.range]).toEqual(['30° around l 90°, b 0°', [90, 0, 30]])
    expect(cone.test(body('a', 10, 50, 0), 0)).toBe(true)
    expect(cone.test(body('b', 10 + 20, 50, 0), 0)).toBe(false)
    expect(cone.test(body('c', 10 + 10, 50, 0), 0)).toBe(true)
    expect(coneSelection(359.7, -90, 200, sun).range).toEqual([0, -90, 90])
  })
  it('can measure motion relative to the local standard of rest instead', () => {
    // The Sun moves 11.1, 12.24 and 7.25 km/s toward the Galactic center, along rotation and north relative to nearby stars.
    const resting = body('sun', 0, 0, 0)
    expect(motionDirection(resting, resting)).toBeNull()
    const apex = motionDirection(resting, resting, 'lsr')!
    expect(apex.length()).toBeCloseTo(1)
    expect(apex.y).toBeCloseTo(7.25 / Math.hypot(11.1, 12.24, 7.25))
    // A star at rest relative to nearby stars has no motion there, whatever the reference.
    expect(motionDirection(body('a', -11.1, -12.24, -7.25), sun, 'lsr')).toBeNull()
    const cone = coneSelection(48, 24, 10, sun, 'lsr')
    expect([cone.key, cone.range]).toEqual(['48 24 10 lsr', [48, 24, 10, 1]])
    expect(cone.test(resting, 0)).toBe(true)
    expect(coneSelection(48, 24, 10, sun).test(resting, 0)).toBe(false)
  })
})
