/** Textbook optics of a telescope and eyepiece for a person looking through them; lengths in millimetres, angles in degrees unless named. */

/** A dark-adapted pupil of a younger adult. It shrinks with age, often to 5–6 mm. */
export const EYE_PUPIL_MM = 7
/** What the sliders of the tool and the glossary offer, in millimetres and, for the eyepiece's apparent field, degrees. */
export const APERTURE_RANGE = [50, 400] as const
export const FOCAL_RANGE = [300, 3000] as const
export const EYEPIECE_RANGE = [3, 40] as const
export const FIELD_RANGE = [40, 82] as const
/** The widest field stop a two-inch eyepiece barrel holds, 46 mm, as the largest eyepiece focal length times apparent field in degrees. */
const WIDEST_FIELD = 46 * 180 / Math.PI
/** Telescopes for the eye are not made faster than about this focal ratio. */
const FASTEST_FOCAL_RATIO = 3
/** Blur seen at twice the aperture in millimetres, the usual limit of useful magnification: 116″/D × 2D, close to 4′. */
const USEFUL_BLUR_ARCSEC = 232

export interface TelescopeSetup {
  aperture: number
  focalLength: number
  eyepiece: number
  apparentField: number
  barlow: number
}

export function opticsOf({ aperture, focalLength, eyepiece, apparentField, barlow }: TelescopeSetup) {
  const effectiveFocalLength = focalLength * barlow
  const magnification = effectiveFocalLength / eyepiece
  const exitBeam = aperture / magnification
  // Light outside the pupil never enters the eye, as if the telescope were smaller.
  const usedAperture = Math.min(aperture, EYE_PUPIL_MM * magnification)
  return {
    effectiveFocalLength, magnification, exitBeam, usedAperture,
    trueField: apparentField / magnification,
    lightGrasp: (usedAperture / EYE_PUPIL_MM) ** 2,
    /** Brightness of a surface, such as a nebula, against the naked-eye view; a telescope never makes it brighter. */
    surfaceBrightness: Math.min(1, (exitBeam / EYE_PUPIL_MM) ** 2),
  }
}

/** Faintest star, from the faintest the naked eye sees under the same sky and the light gathered. */
export const limitingMagnitude = (usedAperture: number, nakedEyeLimit: number) => nakedEyeLimit + 5 * Math.log10(usedAperture / EYE_PUPIL_MM)

/** Dawes' limit: the closest pair of equal stars an aperture separates, in arcseconds. */
export const dawesLimit = (aperture: number) => 116 / aperture

/** The telescope's and the air's blur add as independent spreads. */
export const combinedBlur = (aperture: number, airBlur: number) => Math.hypot(dawesLimit(aperture), airBlur)

export const highestUsefulMagnification = (blurArcsec: number) => USEFUL_BLUR_ARCSEC / blurArcsec

/** Night-sky brightness in magnitudes per square arcsecond for a naked-eye limit (Schaefer 1990, as used for sky quality meters). */
export const skyBrightness = (nakedEyeLimit: number) => 21.58 - 5 * Math.log10(10 ** (1.586 - nakedEyeLimit / 5) - 1)

/** Keeps the setup buildable; the value just changed stays and its partner follows. */
export function buildable(setup: TelescopeSetup, changed: keyof TelescopeSetup): TelescopeSetup {
  const next = { ...setup }
  if (next.focalLength < FASTEST_FOCAL_RATIO * next.aperture) {
    if (changed === 'focalLength') next.aperture = next.focalLength / FASTEST_FOCAL_RATIO
    else next.focalLength = FASTEST_FOCAL_RATIO * next.aperture
  }
  if (next.eyepiece * next.apparentField > WIDEST_FIELD) {
    if (changed === 'apparentField') next.eyepiece = WIDEST_FIELD / next.apparentField
    else next.apparentField = WIDEST_FIELD / next.eyepiece
  }
  return next
}

/** Square degrees in the whole sky. */
const WHOLE_SKY = 41_253

/** Stars per square degree brighter than a magnitude, averaged over the whole sky. */
export const starDensity = (magnitude: number) => 10 ** (-0.93 + 0.4675 * (magnitude - 6) - 0.0045 * (magnitude - 6) ** 2)

/** The magnitude down to which a collection of stars covers the whole sky: up to there it holds nearly as many as there are. */
export function completeTo(magnitudes: readonly number[]): number {
  const sorted = [...magnitudes].sort((first, second) => first - second)
  let reach = 0, count = 0
  for (let limit = 4; limit <= 15; limit += 0.25) {
    while (count < sorted.length && sorted[count]! <= limit) count++
    if (count < 0.85 * starDensity(limit) * WHOLE_SKY) break
    reach = limit
  }
  return reach
}
