import { SOLAR_PECULIAR_VELOCITY_KMS } from './astronomy'
import type { Star } from './catalog-model'
import { R0_PC, SUN_HEIGHT_PC } from './milky-way-arms'

/**
 * Orbits around the Milky Way in the axisymmetric potential of Irrgang et al. (2013, model I), the one behind the
 * published closest and farthest distances of the globular clusters. Units: kiloparsecs, 10 km/s and 2.325 × 10⁷ solar
 * masses, in which the gravitational constant is 1.
 */
const BULGE = { mass: 409, scale: 0.23 } as const
const DISK = { mass: 2856, length: 4.22, height: 0.292 } as const
const HALO = { mass: 1018, scale: 2.562 } as const
/** The disk's rotation at the Sun, km/s, that the published orbit table assumes with the Sun's own motion. */
const DISK_ROTATION_KMS = 240
/** One kiloparsec at 10 km/s, in years. */
const YEARS_PER_UNIT = 97.7792e6
/** Each step covers about this share of the distance to the center, so close passes get as many steps as wide arcs. */
const STEP = 0.03
/** Trips averaged for the period and tilt. */
const AVERAGED_TRIPS = 20

/** Position in kpc from the Galactic center and velocity in 10 km/s; the third axis points to Galactic north. */
type Phase = [x: number, y: number, z: number, vx: number, vy: number, vz: number]

export interface GalacticOrbit {
  /** Mean time of one trip around the center. */
  periodYears: number
  /** Mean angle between the orbit's plane and the Galactic disk, 0–90°. */
  tiltDeg: number
  /** Whether it circles against the rotation of the disk. */
  retrograde: boolean
  /** Turning points averaged over the trips, in parsecs from the center. */
  nearestPc: number
  farthestPc: number
  /** The path ahead from today's position, x, y, z in parsecs from the center. */
  path: Float32Array
}

function derivative([x, y, z, vx, vy, vz]: Phase): Phase {
  const planar = x * x + y * y, squared = planar + z * z, radius = Math.sqrt(squared)
  const bulge = BULGE.mass / (squared + BULGE.scale ** 2) ** 1.5
  const height = Math.hypot(z, DISK.height), disk = DISK.mass / (planar + (DISK.length + height) ** 2) ** 1.5
  const halo = HALO.mass / (HALO.scale * radius * (HALO.scale + radius))
  const inward = bulge + disk + halo
  return [vx, vy, vz, -x * inward, -y * inward, -z * (bulge + halo + disk * (DISK.length + height) / height)]
}

const moved = (phase: Phase, change: Phase, time: number) => phase.map((value, axis) => value + change[axis]! * time) as Phase

/** One fourth-order Runge–Kutta step. */
function advance(phase: Phase, time: number): Phase {
  const a = derivative(phase), b = derivative(moved(phase, a, time / 2)), c = derivative(moved(phase, b, time / 2)), d = derivative(moved(phase, c, time))
  return phase.map((value, axis) => value + time / 6 * (a[axis]! + 2 * b[axis]! + 2 * c[axis]! + d[axis]!)) as Phase
}

type Vector = readonly [number, number, number]
const startPhase = (positionPc: Vector, velocityKms: Vector) => [...positionPc.map((value) => value / 1000), ...velocityKms.map((value) => value / 10)] as Phase

/** Near a far turning point the pull, not the slow motion, sets the pace. */
function stepTime(phase: Phase, radius: number): number {
  const [, , , ax, ay, az] = derivative(phase)
  return STEP * radius / Math.sqrt(phase[3] ** 2 + phase[4] ** 2 + phase[5] ** 2 + radius * Math.hypot(ax, ay, az))
}

/** The angle around the disk's axis between two points; negative with the disk. */
const turn = (from: Phase, to: Phase) => Math.atan2(from[0] * to[1] - from[1] * to[0], from[0] * to[0] + from[1] * to[1])

/**
 * Follows an object from its position (pc) and velocity (km/s) relative to the Galactic center, with x pointing from the
 * Sun to the center, y along the disk's rotation at the Sun and z to Galactic north; `drawnTrips` sets the path's length.
 */
export function galacticOrbit(positionPc: Vector, velocityKms: Vector, drawnTrips = 3): GalacticOrbit {
  let phase = startPhase(positionPc, velocityKms)
  const path = [...positionPc]
  const nearest: number[] = [], farthest: number[] = []
  let time = 0, turned = 0, tilt = 0
  let radius = Math.hypot(phase[0], phase[1], phase[2]), change = 0
  while (Math.abs(turned) < AVERAGED_TRIPS * 2 * Math.PI) {
    const step = stepTime(phase, radius), next = advance(phase, step)
    turned += turn(phase, next)
    const [x, y, z, vx, vy, vz] = next
    const spin = [y * vz - z * vy, z * vx - x * vz, x * vy - y * vx] as const
    tilt += Math.acos(Math.abs(spin[2]) / Math.hypot(...spin)) * step
    const nextRadius = Math.hypot(x, y, z), nextChange = nextRadius - radius
    if (change < 0 && nextChange >= 0) nearest.push(radius)
    if (change > 0 && nextChange <= 0) farthest.push(radius)
    phase = next
    time += step
    radius = nextRadius
    change = nextChange
    if (Math.abs(turned) <= drawnTrips * 2 * Math.PI) path.push(x * 1000, y * 1000, z * 1000)
  }
  const meanPc = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length * 1000
  return {
    periodYears: time / AVERAGED_TRIPS * YEARS_PER_UNIT, tiltDeg: tilt / time * 180 / Math.PI,
    // Seen from Galactic north the disk turns clockwise: at the Sun, x is negative and y grows.
    retrograde: turned > 0,
    nearestPc: meanPc(nearest), farthestPc: meanPc(farthest), path: new Float32Array(path),
  }
}

type Mover = Pick<Star, 'x_pc' | 'y_pc' | 'z_pc' | 'vx_kms' | 'vy_kms' | 'vz_kms'>
function clusterStart(star: Mover): [Vector, Vector] {
  const sun = SOLAR_PECULIAR_VELOCITY_KMS
  return [[star.x_pc - R0_PC, star.y_pc, star.z_pc + SUN_HEIGHT_PC], [star.vx_kms! + sun.vx_kms, star.vy_kms! + sun.vy_kms + DISK_ROTATION_KMS, star.vz_kms! + sun.vz_kms]]
}

/** An orbit followed only as far ahead as it has been asked for. */
interface OrbitTrack { phase: Phase; years: number[]; turned: number[]; path: number[] }
const orbitTracks = new WeakMap<Mover, OrbitTrack>()

function orbitTrack(star: Mover): OrbitTrack {
  let track = orbitTracks.get(star)
  if (!track) {
    const start = clusterStart(star)
    orbitTracks.set(star, track = { phase: startPhase(...start), years: [0], turned: [0], path: [...start[0]] })
  }
  return track
}

function follow(track: OrbitTrack): void {
  const { phase, years, turned, path } = track, step = stepTime(phase, Math.hypot(phase[0], phase[1], phase[2])), next = advance(phase, step)
  years.push(years.at(-1)! + step * YEARS_PER_UNIT)
  turned.push(turned.at(-1)! + Math.abs(turn(phase, next)))
  path.push(next[0] * 1000, next[1] * 1000, next[2] * 1000)
  track.phase = next
}

/** Where a track is `years` from now: the points around that time and the share of the way from one to the other. */
function locate(track: OrbitTrack, years: number) {
  const { years: times } = track
  while (times.at(-1)! <= years) follow(track)
  // The last point no later than the asked time.
  let first = 0, after = times.length - 1
  while (after - first > 1) {
    const middle = (first + after) >> 1
    if (times[middle]! <= years) first = middle
    else after = middle
  }
  const share = (years - times[first]!) / (times[after]! - times[first]!)
  return { first, after, share, between: (from: number, to: number) => from + (to - from) * share }
}

/**
 * The next `trips` of a star or cluster around the center, `years` from now: x, y, z in parsecs from the center along the galactic axes,
 * starting where it is then. The Sun's own orbit follows from a mover at rest at the origin.
 */
export function tripAhead(star: Mover, years = 0, trips = 1): Float32Array {
  const track = orbitTrack(star), { turned, path } = track, { first, after, between } = locate(track, years)
  const end = between(turned[first]!, turned[after]!) + trips * 2 * Math.PI
  while (turned.at(-1)! < end) follow(track)
  let last = after
  while (turned[last]! < end) last++
  const trip = new Float32Array(3 * (last - first + 1))
  for (let axis = 0; axis < 3; axis++) trip[axis] = between(path[3 * first + axis]!, path[3 * after + axis]!)
  for (let index = 3 * after; index < 3 * (last + 1); index++) trip[index - 3 * first] = path[index]!
  return trip
}

/** The way since today, at most the last `trips`, like `tripAhead` but running back in time from where it is `years` from now. Empty today. */
export function tripBehind(star: Mover, years = 0, trips = 1): Float32Array {
  const track = orbitTrack(star), { turned, path } = track, { first, after, share, between } = locate(track, years)
  const end = between(turned[first]!, turned[after]!) - trips * 2 * Math.PI
  // On a point exactly, the way back begins with the one before.
  const start = share ? first : first - 1
  if (start < 0) return new Float32Array()
  let last = start
  while (last > 0 && turned[last]! > end) last--
  const trip = new Float32Array(3 * (start - last + 2))
  for (let axis = 0; axis < 3; axis++) {
    trip[axis] = between(path[3 * first + axis]!, path[3 * after + axis]!)
    for (let point = start; point >= last; point--) trip[3 * (start - point + 1) + axis] = path[3 * point + axis]!
  }
  return trip
}

/** Whether a trip runs against the rotation of the disk, which turns clockwise seen from Galactic north. */
export const isRetrograde = ([x0, y0, , x1, y1]: Float32Array) => x0! * y1! - y0! * x1! > 0

const clusterOrbits = new WeakMap<Star, GalacticOrbit>()

/** A star cluster's orbit from its catalog position and space velocity, around the center of the drawn Milky Way. */
export function clusterOrbit(star: Star): GalacticOrbit {
  const known = clusterOrbits.get(star)
  if (known) return known
  const orbit = galacticOrbit(...clusterStart(star))
  clusterOrbits.set(star, orbit)
  return orbit
}
