import { ArrowLeftRight, CalendarClock, Gauge, Ruler } from 'lucide'
import { BufferGeometry, Float32BufferAttribute, OrthographicCamera, PerspectiveCamera, Points, Scene, Sphere, Uint16BufferAttribute, Vector2, Vector3, WebGLRenderer } from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import {
  displayMotionForStar, galacticToWorld, galacticVelocityToWorld, LIGHT_YEARS_PER_PARSEC, rawAstrometryVelocityToWorld, SOLAR_PECULIAR_VELOCITY_KMS, starDisplayColor, sunRelativeMetrics,
  type DistanceUnit, type MotionFrame, type StarColorMode,
} from './astronomy'
import { equatorialToGalacticPc, type RawAstrometry, type Star } from './catalog-model'
import { renderFact, type Fact } from './comparison-tiles'
import type { StarLook } from './constellation-star-appearance'
import { MISSING_VALUE } from './format'
import { classRangePlacement, type MassRange } from './mass-classification'
import { spaceMotionForStar } from './space-motion'
import { radialVelocityKms, radialVelocitySource } from './spec-values'
import { createStarAppearance, displayMagnitude, STAR_SELECTED_FLUX } from './star-appearance'
import { DEFAULT_PAINT_CONTROLS, DEFAULT_PAINT_LEVEL, radialGradient } from './star-paint'
import { CAMERA_FOV_DEG, SIMULATION_YEAR_LIMIT } from './viewer'
import { motionTravelDistancePc, STAR_DIAMETER_PX, starApparentDiameter, starCoreShape, starCoreWhiteStrength, starHaloDiameter, starHaloEmphasis, starHaloOpacity } from './viewer-primitives'

const WIDTH = 560
const HEIGHT = 232
const RADIUS = 82
const CENTER_Y = 116
/** About 80% of the catalog's radial velocities lie within this many km/s of rest. */
const RADIAL_VELOCITY_LIMIT = 40
/** Motion arrows, in canvas pixels: full length, shortest drawn, and gap from the star's center. */
const ARROW_PX = 20
const ARROW_MIN_PX = 6
const ARROW_GAP_PX = 7

export function distanceGeometry(selected: Star, reference: Star, years = 0, frame: MotionFrame = 'galactic') {
  // Objects without a catalog motion stay in place.
  const velocity = (star: Star) => displayMotionForStar(star, frame)?.velocity ?? new Vector3()
  const position = (star: Star) => {
    const result = galacticToWorld(star)
    // The travel helper only measures forward distances; the sign moves the star into the past.
    if (years !== 0) result.addScaledVector(velocity(star), Math.sign(years) * motionTravelDistancePc(1, Math.abs(years)))
    return result
  }
  const offset = position(selected).sub(position(reference))
  const motion = velocity(selected).sub(velocity(reference))
  return {
    offset, motion,
    distancePc: offset.length(),
    // Top: forward (Galactic +Y / world -Z) is up; Galactic center (+X) is right.
    topX: offset.x, topY: offset.z,
    // Side: look toward Galactic +X, with Galactic north up.
    sideX: offset.z, sideY: -offset.y,
    heightPc: offset.y,
    // The motion relative to the reference, in km/s, projected the same way.
    speedKms: motion.length(), topMotion: { x: motion.x, y: motion.z }, sideMotion: { x: motion.z, y: -motion.y },
  }
}

function number(value: number): string {
  return value.toLocaleString('en-US', { maximumSignificantDigits: 3 })
}

function units(pc: number): [string, string] {
  return [`${number(pc * LIGHT_YEARS_PER_PARSEC)} ly`, `${number(pc)} pc`]
}

// Rounding step for an uncertainty: its leading digit, or two digits when that digit is 1.
function precision(error: number): number {
  const power = 10 ** Math.floor(Math.log10(error))
  return error / power < 2 ? power / 10 : power
}

// Rounds to the coarser of the uncertainty's step and three significant digits.
function coarseStep(value: number, error: number): number {
  return Math.max(precision(error), 10 ** (Math.floor(Math.log10(Math.abs(value))) - 2))
}

function rounded(value: number, step: number): string {
  const decimals = Math.max(0, Math.ceil(-Math.log10(step) - 1e-9))
  return (Math.round(value / step) * step).toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })
}

/** The parallax distance and its 1σ error; `adopted` when the catalog distance lies within that error. */
export function parallaxDistance(star: Star, distancePc: number) {
  const raw = star.raw_astrometry
  if (!raw?.parallax_error_mas || !(raw.parallax_mas > 0)) return null
  const parallaxPc = 1000 / raw.parallax_mas
  const errorPc = parallaxPc * raw.parallax_error_mas / raw.parallax_mas
  return { parallaxPc, errorPc, adopted: Math.abs(distancePc - parallaxPc) <= Math.max(errorPc, distancePc * 1e-4) }
}

const PC_PER_KMS_YEAR = motionTravelDistancePc(1, 1)
const APPROACH_TERMS = [
  ['parallax_mas', 'parallax_error_mas'], ['pm_ra_cosdec_masyr', 'pm_ra_error_masyr'],
  ['pm_dec_masyr', 'pm_dec_error_masyr'], ['radial_velocity_kms', 'radial_velocity_error_kms'],
] as const

function approach(position: Vector3, velocity: Vector3) {
  const years = -position.dot(velocity) / velocity.lengthSq() / PC_PER_KMS_YEAR
  return { years, distancePc: position.clone().addScaledVector(velocity, years * PC_PER_KMS_YEAR).length() }
}

/** Position and space velocity of a star relative to the reference, or to the Sun when none is given. */
function relativeMotion(star: Star, reference?: Star) {
  const velocity = galacticVelocityToWorld(star)
  const referenceVelocity = reference ? galacticVelocityToWorld(reference) : new Vector3()
  if (!velocity || !referenceVelocity) return null
  const position = galacticToWorld(star)
  return reference ? { position: position.sub(galacticToWorld(reference)), velocity: velocity.sub(referenceVelocity) } : { position, velocity }
}

/**
 * 1σ spread of each measured value from the parallax, proper-motion and radial-velocity errors of
 * the star and, when given, the reference. Each error's effect is applied to the catalog state, which
 * may use a systemic velocity.
 */
function propagatedErrors(objects: Star[], position: Vector3, velocity: Vector3, measure: (position: Vector3, velocity: Vector3) => number[]) {
  const state = (source: RawAstrometry) => ({
    position: galacticToWorld(equatorialToGalacticPc(source.ra_deg, source.dec_deg, 1000 / source.parallax_mas)),
    velocity: rawAstrometryVelocityToWorld(source),
  })
  const variances = measure(position, velocity).map(() => 0)
  for (const [index, object] of objects.entries()) {
    const raw = object.raw_astrometry
    if (!raw || raw.radial_velocity_kms === null) return null
    // The reference's errors move the separation the opposite way.
    const sign = index === 0 ? 1 : -1
    const base = state(raw)
    for (const [term, errorTerm] of APPROACH_TERMS) {
      const error = raw[errorTerm]
      if (error === null) return null
      const [high, low] = [error, -error].map((shift) => {
        const shifted = state({ ...raw, [term]: raw[term]! + shift })
        return shifted.velocity && base.velocity && measure(
          position.clone().addScaledVector(shifted.position.sub(base.position), sign),
          velocity.clone().addScaledVector(shifted.velocity.sub(base.velocity), sign),
        )
      })
      if (!high || !low) return null
      high.forEach((value, measured) => { variances[measured]! += ((value - low[measured]!) / 2) ** 2 })
    }
  }
  return variances.map(Math.sqrt)
}

/**
 * Straight-line closest approach to the reference (the Sun when omitted), as the map moves the star.
 * Returned only inside the timeline, and only when the 1σ astrometric errors shift its time and
 * distance by under 10%.
 */
export function closestApproach(star: Star, reference?: Star) {
  const objects = reference ? [star, reference] : [star]
  if (!objects.every((object) => object.raw_astrometry?.radial_velocity_kms != null && parallaxDistance(object, galacticToWorld(object).length())?.adopted)) return null
  const motion = relativeMotion(star, reference)
  if (!motion) return null
  const nominal = approach(motion.position, motion.velocity)
  if (!(Math.abs(nominal.years) <= SIMULATION_YEAR_LIMIT)) return null
  const errors = propagatedErrors(objects, motion.position, motion.velocity, (position, velocity) => {
    const shifted = approach(position, velocity)
    return [shifted.years, shifted.distancePc]
  })
  if (!errors) return null
  const [yearsError, distanceErrorPc] = errors as [number, number]
  return yearsError <= 0.1 * Math.abs(nominal.years) && distanceErrorPc <= 0.1 * nominal.distancePc ? { ...nominal, yearsError, distanceErrorPc } : null
}

/**
 * The rate the star's distance from the reference changes and the relative space speed, with 1σ errors when
 * both objects have them. Null without both space velocities; the speeds are null when the catalog gives both
 * one position or motion.
 */
export function relativeVelocity(star: Star, reference: Star) {
  const motion = relativeMotion(star, reference)
  if (!motion) return null
  if (motion.position.lengthSq() === 0 || motion.velocity.lengthSq() === 0) return { speed: null, error: null, spaceSpeed: null, spaceError: null }
  const measure = (position: Vector3, velocity: Vector3) => [velocity.dot(position) / position.length(), velocity.length()]
  const [speed, spaceSpeed] = measure(motion.position, motion.velocity) as [number, number]
  const errors = propagatedErrors([star, reference], motion.position, motion.velocity, measure)
  return { speed, error: errors?.[0] ?? null, spaceSpeed, spaceError: errors?.[1] ?? null }
}

function distanceFact(star: Star, reference: Star | null, distancePc: number, errorPc: number | null, unit: DistanceUnit, sharedParallax = false): Fact {
  const title = `Distance from ${reference?.name ?? 'Sun'} today`
  if (reference && distancePc === 0) return { title, icon: Ruler, value: MISSING_VALUE, unit: '', notes: [`Same catalog position as ${reference.name}`] }
  const scale = unit === 'ly' ? LIGHT_YEARS_PER_PARSEC : 1
  // The parallax-only distance and distance method describe the Sun-relative distance.
  const parallax = reference ? null : parallaxDistance(star, distancePc)
  const step = errorPc ? precision(errorPc * scale) : 0
  const parallaxStep = parallax ? precision(parallax.errorPc * scale) : 0
  return {
    title, icon: Ruler, unit,
    value: step ? rounded(distancePc * scale, step) : number(distancePc * scale),
    notes: [errorPc ? `± ${rounded(errorPc * scale, step)} ${unit}`
      : parallax ? `Parallax alone: ${rounded(parallax.parallaxPc * scale, parallaxStep)} ± ${rounded(parallax.errorPc * scale, parallaxStep)} ${unit}`
        // A shared parallax places both at one distance, so its error does not measure their separation.
        : (reference ? sharedParallax ? 'Both share one parallax' : null : star.compact?.distance_method) ?? ''],
  }
}

function lightFact(distancePc: number, errorPc: number | null): Fact {
  const years = distancePc * LIGHT_YEARS_PER_PARSEC
  const step = Math.max(1, errorPc ? precision(errorPc * LIGHT_YEARS_PER_PARSEC) : 10 ** (Math.floor(Math.log10(years)) - 2))
  const now = new Date()
  const start = new Date(now.getFullYear(), 0)
  const end = new Date(now.getFullYear() + 1, 0)
  const departure = now.getFullYear() + (now.getTime() - start.getTime()) / (end.getTime() - start.getTime()) - years
  const year = step === 1 ? Math.floor(departure) : Math.round(departure / step) * step
  // Exact years count BCE from 1 (no year 0); rounded ones stay round.
  const [value, unit] = year >= 1000 ? [String(year), ''] : year > 0 ? [String(year), 'CE']
    : [Math.max(1, step === 1 ? 1 - year : -year).toLocaleString('en-US'), 'BCE']
  return { title: 'Light we see left in', icon: CalendarClock, value: `${step > 1 ? '~' : ''}${value}`, unit, notes: [`${number(years)} years in transit`] }
}

/**
 * 10th–90th percentile space velocities (km/s) of the nearest-5000 stars relative to the Sun, to the local standard
 * of rest, and between two of them.
 */
const TYPICAL_SPEED_FROM_SUN: MassRange = [17, 84]
const TYPICAL_SPEED_FROM_LSR: MassRange = [15, 79]
const TYPICAL_SPEED_BETWEEN_STARS: MassRange = [24, 106]

/**
 * Radial velocity and space velocity from the reference, or from the Sun when none is given;
 * `lsr` measures the Sun-relative space velocity from the local standard of rest instead.
 */
function motionFacts(star: Star, reference: Star | null, unit: DistanceUnit, comparing: boolean, lsr: boolean): [Fact, Fact] {
  const from = reference ? ` from ${reference.name}` : ''
  const radialFact = {
    title: `Radial velocity${from}`, icon: ArrowLeftRight,
    tooltip: `How fast the distance from ${reference?.name ?? 'the Sun'} changes. Sideways motion is not included.`,
  }
  const spaceFact = {
    title: `Space velocity${from}`, icon: Gauge,
    tooltip: `Full speed through space, including sideways motion, relative to ${reference?.name ?? (lsr ? 'the local standard of rest, the average motion of stars near the Sun' : 'the Sun')}.`,
  }
  const missing = (fact: typeof radialFact, note: string): Fact => ({ ...fact, value: MISSING_VALUE, unit: '', notes: [note] })
  const unavailable = (object: Star) => {
    const note = object.raw_astrometry ? 'radial velocity unavailable; only motion across the sky is measured.' : 'motion data unavailable.'
    return reference ? `${object.name}: ${note}` : note[0]!.toUpperCase() + note.slice(1)
  }
  let speed: number | null
  let error: number | null | undefined
  let space: { speed: number; error: number | null } | null = null
  // Today's rate predicts the distance only while the motion runs mostly along the line between them.
  let alongLine = true
  let scope: string
  if (reference) {
    // Both space velocities are needed to find how fast the separation changes.
    const relative = relativeVelocity(star, reference)
    if (!relative) {
      const note = unavailable(galacticVelocityToWorld(star) ? reference : star)
      return [missing(radialFact, note), missing(spaceFact, note)]
    }
    if (relative.speed === null) {
      const note = sunRelativeMetrics(star, reference).distancePc === 0 ? `Same catalog position as ${reference.name}` : `Shares one catalog motion with ${reference.name}; orbital motion is not modeled`
      return [missing(radialFact, note), missing(spaceFact, note)]
    }
    speed = relative.speed
    error = relative.error
    space = { speed: relative.spaceSpeed!, error: relative.spaceError }
    alongLine = Math.abs(speed) * Math.SQRT2 >= relative.spaceSpeed!
    scope = [star, reference].some((object) => spaceMotionForStar(object).systemicMotion) ? 'System bulk motion' : ''
  } else {
    const velocity = galacticVelocityToWorld(star)
    const observed = star.radial_velocity_observation
    const source = radialVelocitySource(star)?.record.raw_astrometry
    speed = radialVelocityKms(star)
    if (speed === null) return [missing(radialFact, unavailable(star)), missing(spaceFact, unavailable(star))]
    error = velocity ? star.raw_astrometry?.radial_velocity_error_kms ?? source?.radial_velocity_error_kms : observed ? observed.error_kms : source?.radial_velocity_error_kms
    scope = velocity ? spaceMotionForStar(star).systemicMotion ? 'System bulk motion' : '' : observed ? observed.observed_from ? 'Includes orbital motion' : '' : 'System velocity'
    if (velocity) {
      // Relative to the local standard of rest, the Sun's own peculiar motion adds to the star's.
      const offset = lsr ? galacticVelocityToWorld(SOLAR_PECULIAR_VELOCITY_KMS)! : new Vector3()
      const measure = (_: Vector3, shifted: Vector3) => [shifted.clone().add(offset).length()]
      space = { speed: measure(galacticToWorld(star), velocity)[0]!, error: propagatedErrors([star], galacticToWorld(star), velocity, measure)?.[0] ?? null }
      alongLine = Math.abs(speed) * Math.SQRT2 >= velocity.length()
    }
  }
  const closest = closestApproach(star, reference ?? undefined)
  const scale = unit === 'ly' ? LIGHT_YEARS_PER_PARSEC : 1
  const when = closest && rounded(Math.abs(closest.years), coarseStep(closest.years, closest.yearsError))
  const where = closest && `${rounded(closest.distancePc * scale, coarseStep(closest.distancePc * scale, closest.distanceErrorPc * scale))} ${unit}`
  const typical = reference ? TYPICAL_SPEED_BETWEEN_STARS : lsr ? TYPICAL_SPEED_FROM_LSR : TYPICAL_SPEED_FROM_SUN
  const placement = space && space.speed > 0 ? classRangePlacement(space.speed, typical) : null
  return [{
    ...radialFact, value: number(Math.abs(speed)), unit: `km/s ${speed < 0 ? 'approaching' : 'receding'}`,
    bar: {
      gradient: radialGradient(DEFAULT_PAINT_LEVEL, DEFAULT_PAINT_CONTROLS),
      marker: 50 + 50 * Math.max(-1, Math.min(1, speed / RADIAL_VELOCITY_LIMIT)),
    },
    notes: [
      ...(error ? [`± ${number(error)} km/s`] : []), scope,
      ...(closest ? [closest.years >= 0 ? `Closest approach in ${when} years at ${where}` : `Closest approach was ${when} years ago at ${where}`] : []),
      // Paired cells are too narrow for a conversion.
      ...(comparing || !alongLine ? [] : [`${number(motionTravelDistancePc(Math.abs(speed), 1000) * scale)} ${unit} ${speed < 0 ? 'closer' : 'farther'} every 1,000 years`]),
    ],
  }, space ? {
    ...spaceFact, value: number(space.speed), unit: 'km/s',
    bar: placement ? {
      from: placement.rangeLowPosition, to: placement.rangeHighPosition, marker: placement.position,
      caption: reference ? 'Typical between nearby stars' : 'Typical for nearby stars', ends: [String(typical[0]), `${typical[1]}\u00a0km/s`],
    } : undefined,
    notes: [...(space.error ? [`± ${number(space.error)} km/s`] : []), scope],
  } : missing(spaceFact, star.raw_astrometry ? 'Motion across the sky unavailable.' : 'Motion data unavailable.')]
}

/** Distance from the Sun and its 1σ error: the parallax error when the catalog adopts it, otherwise a catalog error. */
function sunDistance(star: Star, sun: Star) {
  const { distancePc } = sunRelativeMetrics(star, sun)
  const parallax = parallaxDistance(star, distancePc)
  return { distancePc, errorPc: parallax?.adopted ? parallax.errorPc : star.nebula?.distance_error_pc ?? null }
}

/**
 * Distance and radial velocity from the reference, for the selected object and any comparison object;
 * the reference itself is omitted. The light-travel time always counts from the Sun, where we see it.
 */
export function renderDistanceFacts(card: HTMLElement, selected: Star, sun: Star, colorMode: StarColorMode, unit: DistanceUnit, other?: Star, reference = sun, lsr = false): void {
  const shown = [selected, ...(other ? [other] : [])].filter((star) => star.id !== reference.id)
  const comparing = shown.length > 1
  card.classList.toggle('has-comparison', comparing)
  const fromSun = reference.id === sun.id
  // Only Sun-relative motion has a choice of frame; between two stars it cancels.
  const lsrButton = fromSun ? Object.assign(document.createElement('button'), {
    id: 'distance-lsr', type: 'button', className: 'panel-lock quiet-button distance-lsr', textContent: 'LSR', title: 'Measure space velocity from the local standard of rest',
  }) : undefined
  lsrButton?.setAttribute('aria-pressed', String(lsr))
  const referenceDistance = sunDistance(reference, sun)
  const facts = shown.map((star) => {
    const fromEarth = sunDistance(star, sun)
    let { distancePc, errorPc } = fromEarth
    const [raw, referenceRaw] = [star.raw_astrometry, reference.raw_astrometry]
    const sharedParallax = Boolean(raw && referenceRaw && raw.parallax_mas === referenceRaw.parallax_mas && raw.parallax_error_mas === referenceRaw.parallax_error_mas)
    if (!fromSun) {
      distancePc = sunRelativeMetrics(star, reference).distancePc
      // Each distance error lies along its line of sight; only its share along the separation counts.
      const separation = galacticToWorld(star).sub(galacticToWorld(reference)).normalize()
      errorPc = errorPc === null || referenceDistance.errorPc === null || sharedParallax ? null : Math.hypot(
        errorPc * galacticToWorld(star).normalize().dot(separation),
        referenceDistance.errorPc * galacticToWorld(reference).normalize().dot(separation),
      )
    }
    const [radial, space] = motionFacts(star, fromSun ? null : reference, unit, comparing, lsr)
    return [
      distanceFact(star, fromSun ? null : reference, distancePc, errorPc, unit, sharedParallax),
      lightFact(fromEarth.distancePc, fromEarth.errorPc),
      radial, { ...space, corner: lsrButton },
    ]
  })
  const container = card.querySelector<HTMLElement>('#distance-facts')!
  container.hidden = shown.length === 0
  container.replaceChildren(...(facts[0] ?? []).map((_, row) => renderFact(facts.map((entry) => entry[row]!), shown, colorMode, row === 0)))
}

// A single offscreen renderer is reused, created only when this card is opened.
// Its point materials are the exact ones used by the main 3D map.
function createPointRenderer() {
  const renderer = new WebGLRenderer({ antialias: true })
  renderer.setClearColor(0, 1)
  const scene = new Scene()
  const camera = new OrthographicCamera(0, WIDTH, 0, -HEIGHT, 0.1, 1000)
  camera.position.z = 100
  // These are close-up illustrations, independent of the pair's separation.
  const previewDistance = { value: 1 }
  const appearance = createStarAppearance(previewDistance)
  const geometry = new BufferGeometry()
  for (const [name, size] of Object.entries({
    position: 3, color: 3, coreDiameter: 1, coreEmphasis: 1, coreWhiteStrength: 1,
    haloDiameter: 1, haloOpacity: 1, starFlux: 1, coreShape: 1,
  })) geometry.setAttribute(name, new Float32BufferAttribute(new Float32Array(6 * size), size))
  geometry.setIndex(new Uint16BufferAttribute(new Uint16Array(6), 1))
  const cores = new Points(geometry, appearance.starMaterial)
  const halos = new Points(geometry, appearance.haloMaterial)
  cores.frustumCulled = halos.frustumCulled = false
  cores.renderOrder = 2
  halos.renderOrder = 3
  scene.add(cores, halos)
  return { renderer, scene, camera, geometry, appearance, halos }
}
let pointRenderer: ReturnType<typeof createPointRenderer> | undefined
let portraitSource: HTMLCanvasElement | undefined
const renderSize = new Vector2()

// Each view's scale snaps to a 1–2–5 distance and eases between them, so radial motion stays visible.
const ZOOM_MS = 450
type Zoom = { ringPc: number; unit: DistanceUnit; fromPc: number; start: number }
const zooms: [Zoom, Zoom] = [{ ringPc: 0, unit: 'ly', fromPc: 0, start: 0 }, { ringPc: 0, unit: 'ly', fromPc: 0, start: 0 }]
let zoomFrame = 0

function ringFor(distancePc: number, unit: DistanceUnit): number {
  const unitScale = unit === 'ly' ? LIGHT_YEARS_PER_PARSEC : 1
  const value = distancePc * unitScale
  const power = 10 ** Math.floor(Math.log10(value))
  return [1, 2, 5, 10].find((step) => step * power >= value * (1 - 1e-9))! * power / unitScale
}

/** The displayed outer-ring distance; zooms when the farthest star leaves 40–100% of the ring. */
function zoomRing(zoom: Zoom, distancePc: number, unit: DistanceUnit, now: number): number {
  const current = () => {
    const progress = Math.min(1, (now - zoom.start) / ZOOM_MS)
    return progress >= 1 ? zoom.ringPc : zoom.fromPc * (zoom.ringPc / zoom.fromPc) ** (1 - (1 - progress) ** 3)
  }
  if (distancePc > 0 && (unit !== zoom.unit || !(distancePc <= zoom.ringPc * (1 + 1e-9) && distancePc >= zoom.ringPc * 0.4))) {
    const target = ringFor(distancePc, unit)
    const animate = zoom.ringPc > 0 && unit === zoom.unit && !matchMedia('(prefers-reduced-motion: reduce)').matches
    zoom.fromPc = animate ? current() : target
    zoom.start = animate ? now : 0
    zoom.ringPc = target
    zoom.unit = unit
  }
  return current()
}

// The 3D view's camera orbits at distance 1 where the stars fit the view, so its distance holds only the user's zoom.
let orbit: { camera: PerspectiveCamera; controls: OrbitControls; key: string } | undefined
let redraw: (() => void) | undefined

function closeOrbit(): void {
  orbit?.controls.dispose()
  orbit = undefined
}

/** The orbit camera, seen from beside the farthest star's line and a little above the Galactic plane whenever the objects change. */
function orbitCamera(canvas: HTMLCanvasElement, key: string, farthest: Vector3): PerspectiveCamera {
  if (!orbit) {
    const camera = new PerspectiveCamera(CAMERA_FOV_DEG)
    const controls = new OrbitControls(camera, canvas)
    controls.enablePan = false
    controls.rotateSpeed = 0.6
    controls.minDistance = 0.2
    controls.maxDistance = 5
    controls.cursorStyle = 'grab'
    controls.addEventListener('change', () => {
      cancelAnimationFrame(zoomFrame)
      zoomFrame = requestAnimationFrame(() => redraw?.())
    })
    orbit = { camera, controls, key: '' }
  }
  if (orbit.key !== key) {
    orbit.key = key
    // Like the side view, look toward Galactic +X rather than away from it.
    const side = new Vector3(farthest.z, 0, -farthest.x)
    if (side.lengthSq() === 0) side.x = -1
    else if (side.x > 0) side.negate()
    orbit.camera.position.copy(side.normalize().multiplyScalar(Math.cos(0.42)).setY(Math.sin(0.42)))
    orbit.camera.lookAt(0, 0, 0)
  }
  return orbit.camera
}

export function disposeDistanceComparison(): void {
  cancelAnimationFrame(zoomFrame)
  zoomFrame = 0
  closeOrbit()
  redraw = undefined
  for (const zoom of zooms) Object.assign(zoom, { ringPc: 0, fromPc: 0, start: 0 })
  if (!pointRenderer) return
  const { renderer, geometry, appearance } = pointRenderer
  geometry.dispose()
  appearance.dotTexture.dispose()
  appearance.haloTexture.dispose()
  appearance.starMaterial.dispose()
  appearance.haloMaterial.dispose()
  renderer.dispose()
  renderer.forceContextLoss()
  pointRenderer = undefined
  portraitSource = undefined
}

/** Draws the top and side views or, given the map's star look, one 3D view the user can turn and zoom. */
export function renderDistanceComparison(
  canvas: HTMLCanvasElement, selected: Star, reference: Star, colorMode: StarColorMode, unit: DistanceUnit = 'ly',
  years = 0, frame: MotionFrame = 'galactic', other?: Star, look?: StarLook,
): void {
  redraw = () => renderDistanceComparison(canvas, selected, reference, colorMode, unit, years, frame, other, look)
  canvas.dataset.view = look ? '3d' : '2d'
  if (!look) closeOrbit()
  // A compared star that is the reference is drawn only at the center; each star keeps its line color.
  const comparisons = [selected, ...(other ? [other] : [])]
    .map((star, index) => ({ star, color: index === 0 ? '#de995f' : '#94b7da', geometry: distanceGeometry(star, reference, years, frame) }))
    .filter(({ star }, _, all) => all.length === 1 || star.id !== reference.id)
  const { heightPc } = comparisons[0]!.geometry
  // Each view zooms to its own projected distances: the top view to the separation in the Galactic plane.
  const now = performance.now()
  const [ringPc, sidePc] = zooms.map((zoom, pane) => zoomRing(zoom, Math.max(...comparisons.map(({ geometry }) =>
    pane === 0 ? Math.hypot(geometry.topX, geometry.topY) : Math.hypot(geometry.sideX, geometry.sideY))), unit, now)) as [number, number]
  cancelAnimationFrame(zoomFrame)
  zoomFrame = look || zooms.every((zoom, pane) => zoom.ringPc === [ringPc, sidePc][pane]) ? 0 : requestAnimationFrame(redraw)
  const scale = ringPc > 0 ? RADIUS / ringPc : 0
  const sideScale = sidePc > 0 ? RADIUS / sidePc : 0
  const [ringLabel, sideLabel] = zooms.map(({ ringPc }) => ringPc > 0 ? `${number(ringPc * (unit === 'ly' ? LIGHT_YEARS_PER_PARSEC : 1))} ${unit}` : null)
  const left = { x: WIDTH / 4, y: CENTER_Y }
  const right = { x: WIDTH * 3 / 4, y: CENTER_Y }
  const portrait = window.matchMedia('(max-width: 720px) and (orientation: portrait)').matches
  // The 3D view is a single pane; phones show it at half the width instead of stacking two.
  const width = look && portrait ? WIDTH / 2 : WIDTH
  const paneWidth = look ? width : WIDTH / 2
  const projections = comparisons.map(({ star, geometry, color }) => ({
    star, geometry, color,
    top: { x: left.x + geometry.topX * scale, y: left.y + geometry.topY * scale },
    side: { x: right.x + geometry.sideX * sideScale, y: right.y + geometry.sideY * sideScale },
  }))
  const stacked = portrait && !look
  // Draw both projections at their usual scale, then stack the panes for phones.
  const source = stacked ? portraitSource ??= document.createElement('canvas') : canvas
  const context = source.getContext('2d')
  if (!context) return
  const ratio = Math.min(3, window.devicePixelRatio || 1)
  // Keep text and point sizes consistent at every card width.
  const displayWidth = stacked ? WIDTH / 2 : width
  const displayScale = (canvas.getBoundingClientRect().width || displayWidth) / displayWidth
  source.width = stacked ? 2 * Math.round(WIDTH / 2 * displayScale * ratio) : Math.round(width * displayScale * ratio)
  source.height = Math.round(HEIGHT * displayScale * ratio)
  context.scale(source.width / width, source.height / HEIGHT)
  context.fillStyle = '#090b10'
  context.fillRect(0, 0, width, HEIGHT)
  const fontFamily = getComputedStyle(canvas).fontFamily
  const line = (x1: number, y1: number, x2: number, y2: number, color = '#47515f', dashed = false) => {
    context.strokeStyle = color
    context.lineWidth = 1
    context.setLineDash(dashed ? [2, 4] : [])
    context.beginPath()
    context.moveTo(x1, y1)
    context.lineTo(x2, y2)
    context.stroke()
    context.setLineDash([])
  }
  const label = (value: string, x: number, y: number, color = '#7e8999', size = 11) => {
    context.fillStyle = color
    context.font = `${size}px ${fontFamily}`
    context.textAlign = 'center'
    context.fillText(value, x, y)
  }
  // Rings sit at fixed 1–2–5 distances, so they sweep in or out while the view zooms.
  // They fade in away from the center and fade out past the outer ring; outer rings carry their distance.
  const ringLabelY = left.y - RADIUS - 5
  const sideTickY = right.y - 9
  const unitScale = unit === 'ly' ? LIGHT_YEARS_PER_PARSEC : 1
  const gridSteps = (pixelsPerUnit: number) => {
    const steps = pixelsPerUnit > 0 ? [] : [{ radius: RADIUS, alpha: 1, distance: 0 }]
    for (let power = 10 ** Math.floor(Math.log10(12 / pixelsPerUnit)); pixelsPerUnit > 0 && power * pixelsPerUnit <= RADIUS * 1.25; power *= 10) {
      for (const step of [1, 2, 5]) {
        const radius = step * power * pixelsPerUnit
        const alpha = Math.min(1, (radius - 12) / 12, 1 - (radius - RADIUS) / (RADIUS * 0.25))
        if (alpha > 0) steps.push({ radius, alpha, distance: step * power })
      }
    }
    return steps
  }
  // Overlay text keeps clear of these.
  type Bounds = { left: number; top: number; right: number; bottom: number }
  const occupied: Bounds[] = []
  const arrow = (startX: number, startY: number, tipX: number, tipY: number, color: string) => {
    const length = Math.hypot(tipX - startX, tipY - startY)
    const [x, y] = [(tipX - startX) / length, (tipY - startY) / length]
    const head = (sign: number) => [tipX - 4 * (x * Math.cos(0.5) - sign * y * Math.sin(0.5)), tipY - 4 * (y * Math.cos(0.5) + sign * x * Math.sin(0.5))] as const
    context.strokeStyle = color
    context.lineWidth = 1
    context.beginPath()
    context.moveTo(startX, startY)
    context.lineTo(tipX, tipY)
    context.moveTo(...head(1))
    context.lineTo(tipX, tipY)
    context.lineTo(...head(-1))
    context.stroke()
    occupied.push({ left: Math.min(startX, tipX) - 2, right: Math.max(startX, tipX) + 2, top: Math.min(startY, tipY) - 2, bottom: Math.max(startY, tipY) + 2 })
  }
  type Mark = { star: Star; point: { x: number; y: number }; depth: number; pane: number; reference: boolean }
  let marks: Mark[]
  // Each moving star's direction of motion on the canvas; its length is the share of the motion that is not along the view.
  let motions: { star: Star; point: { x: number; y: number }; x: number; y: number }[]
  if (look) {
    const farthest = comparisons.reduce((best, { geometry }) => geometry.distancePc > best.length() ? geometry.offset : best, new Vector3())
    const reachPc = farthest.length()
    const camera = orbitCamera(canvas, [selected.id, reference.id, other?.id].join('|'), farthest)
    const tangent = Math.tan(CAMERA_FOV_DEG * Math.PI / 360)
    const focal = HEIGHT / 2 / tangent
    // A sphere around the stars fits from every side, so turning the view never changes the distance.
    const { center: pivot, radius } = new Sphere().setFromPoints([new Vector3(), ...comparisons.map(({ geometry }) => geometry.offset)])
    const eyeDistance = (radius || 1) * Math.hypot(1, focal / RADIUS) * camera.position.length()
    const toCamera = camera.quaternion.clone().invert()
    const near = eyeDistance * 0.01
    const local = (point: Vector3) => {
      const placed = point.clone().sub(pivot).applyQuaternion(toCamera)
      return placed.setZ(placed.z - eyeDistance)
    }
    const project = ({ x, y, z }: Vector3) => ({ x: width / 2 - x * focal / z, y: HEIGHT / 2 + y * focal / z })
    // Lines are cut off just before the camera, where they would flip to the other side.
    const path = (points: Vector3[], color: string, dashed = false) => {
      const placed = points.map(local)
      context.strokeStyle = color
      context.lineWidth = 1
      context.setLineDash(dashed ? [2, 4] : [])
      context.beginPath()
      for (let index = 1; index < placed.length; index++) {
        const [start, end] = [placed[index - 1]!, placed[index]!]
        if (start.z > -near && end.z > -near) continue
        const cut = (from: Vector3, to: Vector3) => project(from.z <= -near ? from : from.clone().lerp(to, (from.z + near) / (from.z - to.z)))
        const [from, to] = [cut(start, end), cut(end, start)]
        if (index === 1 || start.z > -near) context.moveTo(from.x, from.y)
        context.lineTo(to.x, to.y)
      }
      context.stroke()
      context.setLineDash([])
    }
    const center = new Vector3()
    if (reachPc > 0) {
      // The rings lie in the plane through the center object, parallel to the Galactic plane.
      const onPlane = (angle: number, radius: number) => new Vector3(Math.cos(angle) * radius, 0, Math.sin(angle) * radius)
      const right = new Vector3(1, 0, 0).applyQuaternion(camera.quaternion)
      const rightAngle = Math.atan2(right.z, right.x)
      // A label continues outward from its line or ring, and stays whole at the frame's edge.
      const placeLabel = (value: string, at: Vector3, color: string) => {
        const [placed, middle] = [local(at), local(center)]
        if (placed.z > -near || middle.z > -near) return
        const [{ x, y }, from] = [project(placed), project(middle)]
        if (x < 0 || x > width || y < 0 || y > HEIGHT) return
        const length = Math.hypot(x - from.x, y - from.y) || 1
        context.font = `10px ${fontFamily}`
        const half = context.measureText(value).width / 2
        const outward = x + (x - from.x) / length * (half + 5)
        const labelX = Math.max(half + 6, Math.min(width - half - 6, outward))
        // Pushed back over its line by the edge, it moves above it.
        const labelY = y + (y - from.y) / length * 9 + (labelX === outward ? 3 : -5)
        label(value, labelX, labelY, color, 10)
        occupied.push({ left: labelX - half, right: labelX + half, top: labelY - 9, bottom: labelY + 2 })
      }
      for (let index = 1; index < 8; index++) path([center, onPlane(index * Math.PI / 4, reachPc)], '#1d2632')
      for (const { radius, alpha, distance } of gridSteps(RADIUS / (reachPc * unitScale))) {
        const ring = radius / RADIUS * reachPc
        context.globalAlpha = alpha
        path(Array.from({ length: 97 }, (_, index) => onPlane(index * Math.PI / 48, ring)), '#27313e')
        if (radius >= RADIUS * 0.25) placeLabel(`${number(distance)} ${unit}`, onPlane(rightAngle, ring), '#7e8999')
      }
      context.globalAlpha = 1
      path([center, onPlane(0, reachPc)], '#536579')
      placeLabel('Galactic center', onPlane(0, reachPc), '#8a98ac')
    }
    for (const { geometry: { offset }, color } of comparisons) {
      const foot = offset.clone().setY(0)
      path([center, foot], '#47515f', true)
      path([foot, offset], color, true)
      path([center, offset], color)
    }
    marks = [{ star: reference, offset: center }, ...comparisons.map(({ star, geometry }) => ({ star, offset: geometry.offset }))]
      .map(({ star, offset }, index) => ({ star, placed: local(offset), reference: index === 0 }))
      .filter(({ placed }) => placed.z < -near)
      .map(({ star, placed, reference }) => ({ star, point: project(placed), depth: -placed.z / near, pane: 0, reference }))
    // Labels also keep clear of the distance lines.
    const middle = marks.find((mark) => mark.reference)?.point
    for (const { point, reference } of marks) {
      if (reference || !middle) continue
      for (let share = 0.1; share < 0.95; share += 0.1) {
        const [x, y] = [middle.x + (point.x - middle.x) * share, middle.y + (point.y - middle.y) * share]
        occupied.push({ left: x, right: x, top: y, bottom: y })
      }
    }
    motions = comparisons.flatMap(({ star, geometry }) => {
      const mark = marks.find((candidate) => candidate.star.id === star.id && !candidate.reference)
      if (!mark) return []
      const direction = geometry.motion.clone().applyQuaternion(toCamera).divideScalar(geometry.speedKms || 1)
      return { star, point: mark.point, x: direction.x, y: -direction.y }
    })
  } else {
    if (!stacked) line(WIDTH / 2, 0, WIDTH / 2, HEIGHT, '#262c36')
    // The horizontal arrow points toward Galactic +X, on the right of this view.
    label('Galactic center →', WIDTH / 2 - 77, 24, '#8a98ac', 10)
    context.strokeStyle = '#27313e'
    for (const { radius, alpha, distance } of gridSteps(scale / unitScale)) {
      context.globalAlpha = alpha
      context.beginPath()
      context.arc(left.x, left.y, radius, 0, 2 * Math.PI)
      context.stroke()
      if (distance && radius >= RADIUS * 0.6) label(`${number(distance)} ${unit}`, left.x, left.y - radius - 5, '#7e8999', 10)
    }
    context.globalAlpha = 1
    for (let angle = 0; angle < Math.PI * 2; angle += Math.PI / 4) {
      line(left.x, left.y, left.x + Math.cos(angle) * RADIUS, left.y + Math.sin(angle) * RADIUS, '#1d2632')
    }
    for (const { top, color } of projections) line(left.x, left.y, top.x, top.y, color)
    // The height guide retains the map's relative world-Y separation.
    context.fillStyle = '#283b551d'
    context.fillRect(WIDTH / 2 + 18, right.y - 5, WIDTH / 2 - 36, 10)
    line(WIDTH / 2 + 18, right.y, WIDTH - 18, right.y, '#536579')
    for (const { radius, alpha, distance } of gridSteps(sideScale / unitScale)) {
      context.globalAlpha = alpha
      for (const x of [right.x - radius, right.x + radius]) line(x, right.y - 4, x, right.y + 4, '#536579')
      if (distance && radius >= RADIUS * 0.6) label(`${number(distance)} ${unit}`, right.x + radius, sideTickY, '#7e8999', 10)
    }
    context.globalAlpha = 1
    for (const { side, geometry, color } of projections) {
      line(right.x, right.y, side.x, side.y, color)
      line(side.x, side.y, side.x, right.y, color, true)
      if (Math.abs(geometry.heightPc) > 1e-9) line(side.x - 3, right.y, side.x + 3, right.y, color)
    }
    marks = [0, 1].flatMap((pane) => [
      { star: reference, point: pane === 0 ? left : right, depth: 0, pane, reference: true },
      ...projections.map(({ star, top, side }) => ({ star, point: pane === 0 ? top : side, depth: 0, pane, reference: false })),
    ])
    motions = projections.flatMap(({ star, geometry, top, side }) => ([[top, geometry.topMotion], [side, geometry.sideMotion]] as const)
      .map(([point, { x, y }]) => ({ star, point, x: x / (geometry.speedKms || 1), y: y / (geometry.speedKms || 1) })))
  }
  const [heightLy, heightPcLabel] = units(Math.abs(heightPc))
  const points = pointRenderer ??= createPointRenderer()
  const renderWidth = width * displayScale
  const renderHeight = HEIGHT * displayScale
  const currentSize = points.renderer.getSize(renderSize)
  if (points.renderer.getPixelRatio() !== ratio) points.renderer.setPixelRatio(ratio)
  if (currentSize.x !== renderWidth || currentSize.y !== renderHeight) points.renderer.setSize(renderWidth, renderHeight, false)
  points.camera.right = width
  points.camera.updateProjectionMatrix()
  const realistic = look?.style === 'realistic'
  points.appearance.setStyle(look?.style ?? 'exaggerated')
  points.appearance.pixelRatio.value = ratio
  points.halos.visible = !realistic
  for (const [index, { star, point, depth, reference: isReference }] of marks.entries()) {
    const color = starDisplayColor(star, colorMode)
    const isSelected = star.id === selected.id
    const magnitude = look ? displayMagnitude(star.absolute_mag, star, look.brightness) : star.absolute_mag
    // In 3D the shown stars take the map's selection glow, and the center object its usual look there.
    const glows = isSelected || !isReference
    const diameter = look ? Math.max(starApparentDiameter(magnitude), glows ? STAR_DIAMETER_PX : 0) : STAR_DIAMETER_PX
    const emphasis = starHaloEmphasis(magnitude)
    points.geometry.getAttribute('position').setXYZ(index, point.x, -point.y, -depth / 100)
    points.geometry.getAttribute('color').setXYZ(index, color.r, color.g, color.b)
    const attributes = {
      coreDiameter: diameter * displayScale, coreEmphasis: emphasis,
      coreWhiteStrength: starCoreWhiteStrength(star),
      haloDiameter: Math.max(look && glows ? 68 : 36, starHaloDiameter(magnitude, diameter)) * displayScale,
      haloOpacity: Math.max(look && glows ? 0.75 : 0.5, starHaloOpacity(magnitude, isSelected)),
      // The center object stays as visible as a magnitude 3 star.
      starFlux: Math.max(magnitude === null ? 0 : 10 ** (-0.4 * magnitude), glows ? STAR_SELECTED_FLUX : 10 ** -1.2),
      coreShape: look ? starCoreShape(star) : 0,
    }
    for (const [name, value] of Object.entries(attributes)) points.geometry.getAttribute(name).setX(index, value)
  }
  // Keep coincident projections honest: don't move either star to invent a gap.
  const index = points.geometry.index!
  let visibleCount = 0
  for (const [markIndex, { point, pane }] of marks.entries()) {
    if (marks.slice(0, markIndex).some((previous) => previous.pane === pane && Math.hypot(point.x - previous.point.x, point.y - previous.point.y) < 0.01)) continue
    index.setX(visibleCount++, markIndex)
  }
  index.needsUpdate = true
  points.geometry.setDrawRange(0, visibleCount)
  for (const attribute of Object.values(points.geometry.attributes)) attribute.needsUpdate = true
  points.renderer.render(points.scene, points.camera)
  // Composite light over the guides. An opaque black render target avoids
  // premultiplied-alpha artifacts from the map's additive halo materials.
  context.save()
  context.globalCompositeOperation = 'screen'
  context.drawImage(points.renderer.domElement, 0, 0, width, HEIGHT)
  context.restore()
  // Place each measurement directly below its star name, using one shared color.
  occupied.push(...marks.map(({ point }) => ({ left: point.x - 8, right: point.x + 8, top: point.y - 8, bottom: point.y + 8 })))
  // A thin arrow from each moving star points along its motion relative to the center object.
  // Motion out of the view's plane shortens it; nearly face-on motion has none.
  for (const { star, point, x, y } of motions) {
    const share = Math.hypot(x, y)
    if (!(ARROW_PX * share >= ARROW_MIN_PX)) continue
    const [startX, startY] = [point.x + x / share * ARROW_GAP_PX, point.y + y / share * ARROW_GAP_PX]
    arrow(startX, startY, startX + x * ARROW_PX, startY + y * ARROW_PX, starDisplayColor(star, colorMode).getStyle())
  }
  if (!look && ringLabel) {
    context.font = `10px ${fontFamily}`
    const halfWidth = context.measureText(ringLabel).width / 2
    occupied.push({ left: left.x - halfWidth, right: left.x + halfWidth, top: ringLabelY - 9, bottom: ringLabelY + 2 })
  }
  if (!look && sideLabel) {
    context.font = `10px ${fontFamily}`
    const halfWidth = context.measureText(sideLabel).width / 2
    occupied.push({ left: right.x + RADIUS - halfWidth, right: right.x + RADIUS + halfWidth, top: sideTickY - 9, bottom: sideTickY + 2 })
  }
  const fitName = (name: string, maxWidth: number) => {
    let displayed = name
    while (context.measureText(displayed).width > maxWidth && displayed.length > 1) displayed = displayed.slice(0, -1)
    return displayed === name ? name : `${displayed.slice(0, -1)}…`
  }
  context.font = `11px ${fontFamily}`
  for (const pane of look ? [0] : [0, 1]) {
    const rows = comparisons.map(({ star, geometry }) => ({
      star,
      value: units(pane === 0 ? geometry.distancePc : Math.abs(geometry.heightPc))[unit === 'ly' ? 1 : 0],
    }))
    const valueWidth = Math.max(...rows.map(({ value }) => context.measureText(value).width))
    const right = (pane + 1) * paneWidth - 12
    for (const [index, { star, value }] of rows.entries()) {
      const y = HEIGHT - 12 - (rows.length - 1 - index) * 17
      const nameRight = right - valueWidth - 8
      const name = fitName(star.name, paneWidth - 32 - valueWidth)
      context.fillStyle = starDisplayColor(star, colorMode).getStyle()
      context.textAlign = 'right'
      context.fillText(name, nameRight, y)
      context.fillText(value, right, y)
      occupied.push({ left: nameRight - context.measureText(name).width, right, top: y - 12, bottom: y + 3 })
    }
  }
  const overlaps = (a: Bounds, b: Bounds) => a.left < b.right + 3 && a.right > b.left - 3 && a.top < b.bottom + 3 && a.bottom > b.top - 3
  const annotate = (lines: string[], candidates: { x: number; y: number }[], pane: number, color: string) => {
    const maxWidth = paneWidth - 32
    context.font = `11px ${fontFamily}`
    const displayed = [fitName(lines[0]!, maxWidth), ...lines.slice(1)]
    const width = Math.max(...displayed.map((value, index) => {
      context.font = `${index === 0 ? 11 : 12}px ${fontFamily}`
      return context.measureText(value).width
    }))
    const height = displayed.length === 1 ? 14 : 30
    const placements = candidates.map(({ x, y }) => {
      const left = Math.max(pane + 12, Math.min(pane + paneWidth - 12 - width, x))
      const top = Math.max(34, Math.min(HEIGHT - 12 - height, y - 11))
      return { left, top, right: left + width, bottom: top + height }
    })
    const bounds = placements.find((candidate) => !occupied.some((other) => overlaps(candidate, other)))
      ?? placements.reduce((best, candidate) => occupied.filter((other) => overlaps(candidate, other)).length < occupied.filter((other) => overlaps(best, other)).length ? candidate : best)
    context.textAlign = 'left'
    context.lineWidth = 4
    context.lineJoin = 'round'
    context.strokeStyle = '#090b10'
    context.fillStyle = color
    for (const [index, value] of displayed.entries()) {
      context.font = `${index === 0 ? 11 : 12}px ${fontFamily}`
      const baseline = bounds.top + 11 + index * 16
      context.strokeText(value, bounds.left, baseline)
      context.fillText(value, bounds.left, baseline)
    }
    occupied.push(bounds)
  }
  for (const { star, point, pane, reference: isReference } of marks) {
    if (!isReference && star.id === reference.id) continue
    const comparison = comparisons.find((candidate) => candidate.star.id === star.id)
    const metric = comparison ? pane === 0 ? comparison.geometry.distancePc : Math.abs(comparison.geometry.heightPc) : null
    const lines = [star.name, ...(metric === null ? [] : [units(metric)[unit === 'ly' ? 0 : 1]])]
    context.font = `11px ${fontFamily}`
    const width = Math.max(...lines.map((value) => context.measureText(value).width))
    const center = marks.find((mark) => mark.pane === pane && mark.reference)?.point
    const coincident = !isReference && center && Math.hypot(point.x - center.x, point.y - center.y) < 8
    const preferredY = point.y + (coincident ? 22 : -13)
    annotate(lines, [
      { x: point.x + 12, y: preferredY }, { x: point.x - width - 12, y: preferredY },
      { x: point.x + 12, y: point.y + 24 }, { x: point.x - width - 12, y: point.y + 24 },
      { x: point.x - width / 2, y: point.y - 34 }, { x: point.x - width / 2, y: point.y + 32 },
    ], pane * paneWidth, starDisplayColor(star, colorMode).getStyle())
  }
  const heightSign = heightPc < 0 ? '−' : heightPc > 0 ? '+' : ''
  if (stacked) {
    const output = canvas.getContext('2d')
    if (!output) return
    const stackWidth = source.width / 2
    const paneHeight = source.height
    canvas.width = stackWidth
    canvas.height = paneHeight * 2
    output.drawImage(source, 0, 0, stackWidth, paneHeight, 0, 0, stackWidth, paneHeight)
    output.drawImage(source, stackWidth, 0, stackWidth, paneHeight, 0, paneHeight, stackWidth, paneHeight)
    output.fillStyle = '#262c36'
    output.fillRect(0, paneHeight, stackWidth, displayScale * ratio)
  }
  const description = comparisons.map(({ star, geometry }) => `${star.name} from ${reference.name}: ${units(geometry.distancePc).join(', ')}.`).join(' ')
  if (look) {
    canvas.setAttribute('aria-label', `${description} 3D view: drag to rotate, scroll or pinch to zoom. ${heightSign}${heightLy}, ${heightSign}${heightPcLabel} vertical separation.`)
    return
  }
  const shared = comparisons.length > 1 ? ' Shared distance scale for both stars in each view.' : ''
  canvas.setAttribute('aria-label', `${description}${shared} Top view: Galactic center right${ringLabel ? `, outer ring ${ringLabel}` : ''}. Side view${sideLabel ? `, outer tick ${sideLabel}` : ''}: ${heightSign}${heightLy}, ${heightSign}${heightPcLabel} vertical separation. Measurements use ${unit}.`)
}
