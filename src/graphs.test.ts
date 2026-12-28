import { Quaternion, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import type { Star } from './catalog-model'
import galaxies from './data/generated/overlays/galaxies.json'
import { companionType, coneSelection, galaxyType, inPulsarClass, motionDirection, nebulaWidth, objectTypeCensus, radialVelocity, spectralGroup, turntable } from './graphs'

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

describe('galaxy types', () => {
  it('reads the broad type from the classification and leaves no catalog galaxy out', () => {
    const type = (classification: string) => galaxyType({ galaxy: { classification } } as Star)
    expect(type('Barred dwarf irregular galaxy')).toBe('Dwarf irregular')
    expect(type('Active intermediate spiral galaxy')).toBe('Intermediate spiral')
    expect(type('Compact elliptical galaxy')).toBe('Elliptical')
    expect(type('Ultra-faint dwarf galaxy')).toBe('Dwarf spheroidal')
    expect((galaxies.objects as unknown as Star[]).filter((star) => !galaxyType(star))).toEqual([])
  })
})

describe('nebula width', () => {
  it('spans the largest apparent size at the distance, or twice the mean radius of a cloud', () => {
    // One degree at 1,000 pc.
    expect(nebulaWidth({ nebula: { distance_pc: 1000, angular_size_arcmin: [60, 30] } } as Star)).toBeCloseTo(17.45, 2)
    expect(nebulaWidth({ dark_nebula: { distance_pc: 1000, angular_diameter_arcmin: 60 } } as Star)).toBeCloseTo(17.45, 2)
    expect(nebulaWidth({ molecular_cloud: { equivalent_radius_pc: 5 } } as Star)).toBe(10)
    expect(nebulaWidth({} as Star)).toBeNull()
  })
})

describe('companion types', () => {
  it('reads the broad type from the companion’s description', () => {
    const type = (companion: string | null) => companionType({ compact: { companion } } as Star)
    expect(type('Probable helium white dwarf')).toBe('White dwarf')
    expect(type('Pulsar PSR J0453+1559')).toBe('Neutron star')
    expect(type('K7–M1 dwarf')).toBe('Main-sequence star')
    expect(type('O6 V((f)) star')).toBe('Main-sequence star')
    expect(type('K-type subgiant')).toBe('Giant or subgiant')
    expect(type('Hot subdwarf (sdB star)')).toBe('Other or unclear')
    expect(type('O9.5 III–B0 V Be star')).toBe('Other or unclear')
    expect(type(null)).toBeNull()
  })
})

describe('pulsar classes', () => {
  it('keeps radio-quiet pulsars out of the radio class and counts probable members', () => {
    const pulsar = (...pulsar_classes: string[]) => ({ compact: { pulsar_classes } }) as unknown as Star
    expect(inPulsarClass(pulsar('Millisecond', 'Radio'), 'Radio')).toBe(true)
    expect(inPulsarClass(pulsar('Radio-quiet'), 'Radio')).toBe(false)
    expect(inPulsarClass(pulsar('Rotating radio transient (probable)'), 'Rotating radio transient')).toBe(true)
  })
})

describe('orbit map turntable', () => {
  it('keeps the galaxy upright through any drag and stops straight above and below', () => {
    const north = (turn: Quaternion) => new Vector3(0, 1, 0).applyQuaternion(turn)
    let turn = new Quaternion()
    for (const [dx, dy] of [[120, 40], [-300, 90], [35, -260], [500, 500], [-80, -900]] as const) {
      turn = turntable(turn, dx, dy, 400)
      expect(north(turn).x).toBeCloseTo(0)
      expect(north(turn).y).toBeGreaterThan(-1e-9)
    }
    expect(north(turn).z).toBeCloseTo(-1)
    // A purely vertical drag only tilts.
    expect(new Vector3(1, 0, 0).applyQuaternion(turntable(new Quaternion(), 0, 70, 400)).x).toBeCloseTo(1)
  })
})
