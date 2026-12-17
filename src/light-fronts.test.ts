import { describe, expect, it } from 'vitest'
import { LIGHT_YEARS_PER_PARSEC } from './astronomy'
import { lightArrivalError, lightArrivalYear, movingArrivalYear } from './light-fronts'

const place = (x_pc: number, y_pc = 0) => ({ x_pc, y_pc, z_pc: 0 })

describe('light fronts', () => {
  const source = place(50_000)

  it('reaches places behind the Sun later and places on the near side earlier', () => {
    expect(lightArrivalYear(1987, source, place(0))).toBe(1987)
    expect(lightArrivalYear(1987, source, place(-10))).toBeCloseTo(1987 + 10 * LIGHT_YEARS_PER_PARSEC, 6)
    expect(lightArrivalYear(1987, source, place(10))).toBeCloseTo(1987 - 10 * LIGHT_YEARS_PER_PARSEC, 6)
  })

  it('bends the front of a near supernova', () => {
    expect(lightArrivalYear(1054, place(1900), place(0, 100))).toBeCloseTo(1054 + 100 ** 2 / (2 * 1900) * LIGHT_YEARS_PER_PARSEC, 1)
  })

  it('treats light from Earth as a sphere around the Sun', () => {
    expect(lightArrivalYear(1936, place(0), place(3, 4))).toBeCloseTo(1936 + 5 * LIGHT_YEARS_PER_PARSEC, 6)
  })

  it('meets a moving star where it is when the light arrives', () => {
    const yearly = place(0.0001), today = 2026
    const year = movingArrivalYear(1936, place(0), place(100), yearly, today)
    expect(year).toBeCloseTo(lightArrivalYear(1936, place(0), place(100 + 0.0001 * (year - today))), 3)
    expect(movingArrivalYear(1936, place(0), place(100), place(0), today)).toBe(lightArrivalYear(1936, place(0), place(100)))
  })

  it('reaches the Sun in the recorded year wherever the Sun was then', () => {
    const today = 2026, yearly = place(0, 0.00025), sunThen = place(0, 0.00025 * (1054 - today))
    expect(movingArrivalYear(1054, place(1900), place(0), yearly, today, sunThen)).toBeCloseTo(1054, 2)
  })

  it('takes the error from the star where the front is flat', () => {
    expect(lightArrivalError(source, 0.02, place(-100), 0.1)).toBeCloseTo(10 * LIGHT_YEARS_PER_PARSEC, 3)
    expect(lightArrivalError(source, 0.02, place(0, 100), 0)).toBeLessThan(0.1)
  })
})
