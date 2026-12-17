import { Vector3 } from 'three'

// Reid et al. 2019 (ApJ 885, 131): R0 = 8.15 kpc and the Sun 5.5 pc above the plane.
export const R0_PC = 8150
export const SUN_HEIGHT_PC = 5.5
const DEG = Math.PI / 180

interface Arm {
  name: string
  /** Azimuth range covered by maser parallaxes, deg. */
  measured: readonly [number, number]
  kink: number
  /** Radius at the kink, kpc. */
  radius: number
  /** Pitch angles below and above the kink, deg. */
  pitch: readonly [number, number]
  /** Azimuth range drawn, including the extrapolated far side, deg. */
  drawn: readonly [number, number]
  /** Pitch beyond the measured range, deg. */
  extrapolated?: number
  strength: number
}

// Reid et al. 2019, Table 2: log-spiral segments ln(R / R_kink) = -(β - β_kink) tan ψ,
// with Galactocentric azimuth β = 0 toward the Sun, increasing with Galactic rotation.
// Outside the measured range each arm continues at a typical pitch across the
// unmapped far side. Scutum–Centaurus and Perseus are the major stellar arms.
const EXTRAPOLATED_PITCH = 12
export const ARMS: readonly Arm[] = [
  // Near 3-kpc arm, and the far one mirrored through the centre (Dame & Thaddeus 2008).
  { name: 'Near 3-kpc', measured: [15, 18], kink: 15, radius: 3.52, pitch: [-4.2, -4.2], drawn: [-25, 60], strength: 0.3 },
  { name: 'Far 3-kpc', measured: [195, 198], kink: 195, radius: 3.52, pitch: [-4.2, -4.2], drawn: [155, 240], strength: 0.3 },
  // Norma–Outer is one arm: continuing Norma at the Outer segment's pitch meets
  // that segment's measured end (β = 71° = -289°) across the far side.
  { name: 'Norma', measured: [5, 54], kink: 18, radius: 4.46, pitch: [-1, 19.5], drawn: [-289, 54], extrapolated: 9.5, strength: 0.45 },
  { name: 'Scutum–Centaurus', measured: [0, 104], kink: 23, radius: 4.91, pitch: [14.1, 12.1], drawn: [-260, 104], strength: 1 },
  { name: 'Sagittarius–Carina', measured: [2, 97], kink: 24, radius: 6.04, pitch: [17.1, 1], drawn: [-150, 150], strength: 0.5 },
  // The Local Arm (Orion Spur) passes just outside the Sun.
  { name: 'Local', measured: [-8, 34], kink: 9, radius: 8.26, pitch: [11.4, 11.4], drawn: [-35, 55], strength: 0.75 },
  { name: 'Perseus', measured: [-23, 115], kink: 40, radius: 8.87, pitch: [10.3, 8.7], drawn: [-140, 210], strength: 1 },
  { name: 'Outer', measured: [-16, 71], kink: 18, radius: 12.24, pitch: [3, 9.4], drawn: [-60, 71], strength: 0.45 },
]

/** Arm radius in kpc at Galactocentric azimuth β in degrees. */
export function armRadius(arm: Arm, beta: number): number {
  const turn = (from: number, to: number, pitch: number) => (to - from) * DEG * Math.tan(pitch * DEG)
  const inside = Math.min(arm.measured[1], Math.max(arm.measured[0], beta))
  const measured = turn(arm.kink, inside, inside < arm.kink ? arm.pitch[0] : arm.pitch[1])
  return arm.radius * Math.exp(-measured - turn(inside, beta, arm.extrapolated ?? EXTRAPOLATED_PITCH))
}

/** World position (pc) of a point at Galactocentric radius R (pc), azimuth β (deg) and height z (pc). */
export function galactocentricToWorld(radiusPc: number, beta: number, heightPc: number): [number, number, number] {
  return [R0_PC - radiusPc * Math.cos(beta * DEG), heightPc - SUN_HEIGHT_PC, -radiusPc * Math.sin(beta * DEG)]
}

// The Galactic Center in world pc, where the Milky Way model is centered.
export const GALACTIC_CENTER = new Vector3(...galactocentricToWorld(0, 0, 0))
