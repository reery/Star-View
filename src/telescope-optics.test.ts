import { describe, expect, it } from 'vitest'
import { buildable, combinedBlur, completeTo, dawesLimit, highestUsefulMagnification, limitingMagnitude, opticsOf, skyBrightness, starDensity } from './telescope-optics'

const setup = { aperture: 200, focalLength: 1200, eyepiece: 25, apparentField: 52, barlow: 1 }

describe('telescope and eyepiece optics', () => {
  it('gives magnification, true field and exit beam', () => {
    const optics = opticsOf(setup)
    expect(optics.magnification).toBe(48)
    expect(optics.trueField).toBeCloseTo(1.083, 3)
    expect(optics.exitBeam).toBeCloseTo(4.167, 3)
    expect(optics.usedAperture).toBe(200)
    expect(opticsOf({ ...setup, barlow: 2 }).magnification).toBe(96)
  })

  it('loses the light that misses the pupil', () => {
    const optics = opticsOf({ ...setup, focalLength: 600, eyepiece: 40 })
    expect(optics.exitBeam).toBeGreaterThan(7)
    expect(optics.usedAperture).toBeCloseTo(105)
    // A telescope never makes a surface brighter than it looks to the naked eye.
    expect(optics.surfaceBrightness).toBe(1)
  })

  it('reaches the limits of common rules', () => {
    expect(limitingMagnitude(7, 6)).toBe(6)
    expect(limitingMagnitude(100, 6)).toBeCloseTo(11.8, 1)
    expect(dawesLimit(116)).toBe(1)
    // Without any blur from the air, the limit is twice the aperture in millimetres.
    expect(highestUsefulMagnification(combinedBlur(100, 0))).toBeCloseTo(200)
    expect(skyBrightness(6)).toBeCloseTo(20.8, 1)
    // About 4,800 stars across the sky are brighter than magnitude 6.
    expect(starDensity(6) * 41_253).toBeCloseTo(4850, -2)
  })

  it('finds how deep a star catalog covers the sky', () => {
    // As many stars as the sky holds down to magnitude 6.5, and a few stray fainter ones.
    const magnitudes = Array.from({ length: 8300 }, (_, index) => {
      let magnitude = -1
      while (starDensity(magnitude) * 41_253 < index + 1) magnitude += 0.05
      return magnitude
    })
    expect(completeTo([...magnitudes, 9, 10.5, 12])).toBeCloseTo(6.5, 0)
    expect(completeTo([1, 2, 3])).toBe(0)
  })

  it('keeps setups buildable around the value just changed', () => {
    expect(buildable({ ...setup, focalLength: 300 }, 'focalLength').aperture).toBe(100)
    expect(buildable({ ...setup, aperture: 401 }, 'aperture').focalLength).toBe(1203)
    // A two-inch barrel limits a 40 mm eyepiece to about 66°.
    expect(buildable({ ...setup, eyepiece: 40, apparentField: 82 }, 'eyepiece').apparentField).toBeCloseTo(65.9, 1)
    expect(buildable({ ...setup, eyepiece: 40, apparentField: 82 }, 'apparentField').eyepiece).toBeCloseTo(32.1, 1)
  })
})
