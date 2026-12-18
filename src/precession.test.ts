import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { julianEpoch, precessionAxes } from './precession'

describe('long-term precession', () => {
  const direction = (raDeg: number, decDeg: number) => {
    const ra = raDeg * Math.PI / 180, dec = decDeg * Math.PI / 180
    return new Vector3(Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec))
  }
  const angleDeg = (a: Vector3, b: Vector3) => a.angleTo(b) * 180 / Math.PI

  // Rows of ERFA's eraLtp matrix: the equinox, its quarter along the equator, and the pole.
  it.each([
    [-198000, [[0.362854423213, -0.862256327719, -0.353342175326], [0.853384735167, 0.459779755105, -0.245636053095], [0.374260819936, -0.212406690348, 0.90266950572]]],
    [14000, [[-0.987219466763, -0.151946817316, -0.048061306172], [0.141421637663, -0.696240814402, -0.703739048769], [0.073468665731, -0.701541797093, 0.708831053275]]],
  ])('matches ERFA at epoch %d', (epoch, rows) => {
    const { pole, equinox } = precessionAxes(epoch)
    const axes = [equinox, pole.clone().cross(equinox), pole]
    axes.forEach((axis, row) => axis.toArray().forEach((value, column) => expect(value).toBeCloseTo(rows[row]![column]!, 10)))
  })

  it('keeps the J2000 pole and obliquity at J2000', () => {
    const { pole, ecliptic } = precessionAxes(julianEpoch(new Date(Date.UTC(2000, 0, 1, 12))))
    expect(angleDeg(pole, new Vector3(0, 0, 1))).toBeLessThan(1e-9)
    expect(angleDeg(pole, ecliptic)).toBeCloseTo(84381.406 / 3600, 9)
  })

  it('points the pole at Thuban when the pyramids were built and toward Vega in 13,700', () => {
    expect(angleDeg(precessionAxes(-2790).pole, direction(211.0973, 64.3758))).toBeLessThan(0.1)
    expect(angleDeg(precessionAxes(13700).pole, direction(279.2347, 38.7837))).toBeLessThan(7)
  })
})
