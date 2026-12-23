import { Vector3 } from 'three'

export const FLAME_ID = 'sh-2-277'
// Tangent plane in pc, centered on B33 (05 41 01, −02 27 12), with +y toward
// the illuminating star. Registered against Alnitak and HD 37903 at 403 pc.
// The card uses (depth, Galactic north, −east). Depth is illustrative.
const sin = -0.617
const cos = -0.787
export const flameRoll = Math.atan2(sin, cos)
export function flamePosition(x: number, y: number, depth: number) {
  return new Vector3(depth, -3.84 + sin * x + cos * y, -2.19 + cos * x - sin * y)
}
