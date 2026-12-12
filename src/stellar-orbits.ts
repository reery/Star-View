import type { Star } from './catalog-model'
import { starComponentIdentity, type StarSystem } from './star-systems'
import { knownMass, massModel } from './stellar-mass'

export interface StellarOrbit {
  id: string
  primary: string
  secondary: string
  primaryIds: string[]
  secondaryIds: string[]
  periodYears: number
  periodDays?: number
  periodErrorDays?: number
  inclinationRangeDeg?: [number, number]
  /** Asymmetric fit errors are positive magnitudes, lower then upper. */
  fitErrors?: { eccentricity: number; argumentDeg: [number, number]; periastronDays: [number, number] }
  additionalSources?: { label: string; url: string }[]
  scope?: string
  semiMajorAxisAu: number | null
  eccentricity: number | null
  inclinationDeg: number | null
  nodeDeg: number | null
  // Optional source-convention normalization; retain the published node above.
  projectionNodeDeg?: number
  argumentDeg: number | null
  argumentComponent: string | null
  periastronEpoch: number | null
  epochKind: string | null
  grade: number | null
  nodeAmbiguous: boolean
  catalog: string
  reference: string
  sourceUrl: string
  axisDerivation: { angularAxisArcsec: number; parallaxMas: number | null; parallaxStarId: string | null } | null
  axisSource?: { adoptedDistancePc: number; scope: string }
  /** The axis comes from model masses through Kepler's third law, not from a measured orbit. */
  axisModel?: { scope: string }
}

const solutions = new Map<string, readonly StellarOrbit[]>()
const pending = new Map<string, Promise<void>>()

export function loadStellarOrbits(systemId: string): Promise<void> {
  let result = pending.get(systemId)
  if (!result) {
    result = import('./stellar-orbit-data').then(({ loadStellarOrbitData }) => loadStellarOrbitData(systemId))
      .then((orbits) => { solutions.set(systemId, orbits) })
      .catch((error: unknown) => { pending.delete(systemId); throw error })
    pending.set(systemId, result)
  }
  return result
}

export function stellarOrbitsForSystem(system: StarSystem): readonly StellarOrbit[] {
  const ids = new Set(system.components.map(({ star }) => starComponentIdentity(star.id)?.canonicalStarId ?? star.id))
  return (solutions.get(system.id) ?? []).filter((orbit) => [...orbit.primaryIds, ...orbit.secondaryIds].every((id) => ids.has(id)))
}

/** Size and shape suffice for the face-on view, which needs no orientation. */
export function orbitHasPlaneGeometry(orbit: StellarOrbit): boolean {
  return orbit.semiMajorAxisAu !== null && orbit.semiMajorAxisAu > 0
    && orbit.eccentricity !== null && orbit.eccentricity >= 0 && orbit.eccentricity < 1
}

export function orbitHasGeometry(orbit: StellarOrbit): boolean {
  return orbitHasPlaneGeometry(orbit)
    && orbit.inclinationDeg !== null && orbit.nodeDeg !== null && orbit.argumentDeg !== null
    // A primary-only spectroscopic argument is not a secondary relative orbit.
    && (orbit.catalog === 'ORB6' || orbit.argumentComponent !== null)
}

/** Relative orbit projected onto the sky, north up and east left; unit axis. */
export function projectedOrbitPoint(orbit: StellarOrbit, eccentricAnomaly: number): { x: number; y: number } {
  const radians = Math.PI / 180
  const omega = (orbit.argumentDeg! + (orbit.argumentComponent === orbit.primary ? 180 : 0)) * radians
  const node = (orbit.projectionNodeDeg ?? orbit.nodeDeg!) * radians
  const inclination = orbit.inclinationDeg! * radians
  const plane = orbitalPlanePoint(orbit, eccentricAnomaly)
  const x = plane.x, y = -plane.y
  const north = (Math.cos(node) * Math.cos(omega) - Math.sin(node) * Math.sin(omega) * Math.cos(inclination)) * x
    + (-Math.cos(node) * Math.sin(omega) - Math.sin(node) * Math.cos(omega) * Math.cos(inclination)) * y
  const east = (Math.sin(node) * Math.cos(omega) + Math.cos(node) * Math.sin(omega) * Math.cos(inclination)) * x
    + (-Math.sin(node) * Math.sin(omega) + Math.cos(node) * Math.cos(omega) * Math.cos(inclination)) * y
  return { x: -east, y: -north }
}

/** Face-on orbital plane, with periastron to the right; unit axis. */
export function orbitalPlanePoint(orbit: Pick<StellarOrbit, 'eccentricity'>, eccentricAnomaly: number): { x: number; y: number } {
  return { x: Math.cos(eccentricAnomaly) - orbit.eccentricity!,
    y: -Math.sqrt(1 - orbit.eccentricity! ** 2) * Math.sin(eccentricAnomaly) }
}

export function orbitMassFraction(system: StarSystem, orbit: StellarOrbit): number | null {
  const mass = (ids: readonly string[]) => {
    let total = 0
    for (const id of ids) {
      const star = system.components.find(({ star }) => (starComponentIdentity(star.id)?.canonicalStarId ?? star.id) === id)?.star
      const value = star && knownMass(star)
      if (!value || value <= 0) return null
      total += value
    }
    return total
  }
  const primary = mass(orbit.primaryIds), secondary = mass(orbit.secondaryIds)
  return primary !== null && secondary !== null ? secondary / (primary + secondary) : null
}

/** Conservative: known masses, resolved primary radius, and offset >2 radii even at periastron. */
export function orbitBarycenterVisible(system: StarSystem, orbit: StellarOrbit): boolean {
  const fraction = orbitMassFraction(system, orbit)
  if (fraction === null || orbit.semiMajorAxisAu === null || orbit.eccentricity === null) return false
  if (orbit.primaryIds.length > 1) return true
  const primary = system.components.find(({ star }) => (starComponentIdentity(star.id)?.canonicalStarId ?? star.id) === orbit.primaryIds[0])?.star
  return primary?.radius_solar !== null && primary?.radius_solar !== undefined && primary.radius_solar > 0
    && orbit.semiMajorAxisAu * (1 - orbit.eccentricity) * fraction > 2 * primary.radius_solar * 0.00465046726
}

/** Solves Kepler's equation M = E − e sin E for the eccentric anomaly E. */
export function eccentricAnomaly(meanAnomaly: number, eccentricity: number): number {
  let E = eccentricity < 0.8 ? meanAnomaly : Math.PI
  for (let i = 0; i < 12; i++) E -= (E - eccentricity * Math.sin(E) - meanAnomaly) / (1 - eccentricity * Math.cos(E))
  return E
}

/** A catalog pair the orbit tool can replay: one star on each side, both masses, and the true relative orbit's size and shape. */
export interface BinaryPair {
  name: string
  stars: readonly [Star, Star]
  /** Measured mass, or the published model mass (with its scope) where none is measured. */
  masses: readonly [PairMass, PairMass]
  orbit: StellarOrbit & { semiMajorAxisAu: number; eccentricity: number }
}

export interface PairMass { value: number; modelScope: string | null }

function pairMass(star: Star): PairMass | null {
  const value = knownMass(star)
  return value && value > 0 ? { value, modelScope: massModel(star)?.scope ?? null } : null
}

export function binaryForOrbit(system: StarSystem, orbit: StellarOrbit): BinaryPair | null {
  const { semiMajorAxisAu: axis, eccentricity } = orbit
  // A photocenter solution (grade 9) describes the center of light, not the separation of the stars.
  if (orbit.grade === 9 || orbit.primaryIds.length !== 1 || orbit.secondaryIds.length !== 1
    || axis === null || !(axis > 0) || eccentricity === null || !(eccentricity >= 0 && eccentricity < 1)) return null
  const star = (id: string) => system.components.find(({ star }) => (starComponentIdentity(star.id)?.canonicalStarId ?? star.id) === id)?.star
  const primary = star(orbit.primaryIds[0]!), secondary = star(orbit.secondaryIds[0]!)
  const masses = primary && secondary ? [pairMass(primary), pairMass(secondary)] as const : null
  if (!masses?.[0] || !masses[1]) return null
  return { name: `${system.name} ${orbit.primary}–${orbit.secondary}`, stars: [primary!, secondary!], masses: [masses[0], masses[1]],
    orbit: { ...orbit, semiMajorAxisAu: axis, eccentricity } }
}
