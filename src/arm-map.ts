// The arm map's texels. Runs in a worker (src/arm-map.worker.ts), so it must not import three.js.
import { seededRandom, smoothstep } from './math'
import { ARMS, armRadius, R0_PC } from './milky-way-arms'

const DEG = Math.PI / 180
export const MAP_SIZE = 512
export const MAP_KPC = 36

/** Tileable fractal noise from -1 to 1, as a lookup in cells of the arm map. */
function tiledNoise() {
  const random = seededRandom(0x6a1a)
  const tile = new Float32Array(MAP_SIZE * MAP_SIZE)
  for (const [cells, weight] of [[16, 0.42], [32, 0.3], [64, 0.18], [128, 0.1]] as const) {
    const lattice = Float32Array.from({ length: cells * cells }, () => random() * 2 - 1)
    const scale = cells / MAP_SIZE
    for (let y = 0; y < MAP_SIZE; y++) {
      const y0 = Math.floor(y * scale), v = smoothstep(0, 1, y * scale - y0)
      const top = y0 * cells, bottom = (y0 + 1) % cells * cells
      for (let x = 0; x < MAP_SIZE; x++) {
        const x0 = Math.floor(x * scale), x1 = (x0 + 1) % cells, u = smoothstep(0, 1, x * scale - x0)
        const a = lattice[top + x0]! + (lattice[top + x1]! - lattice[top + x0]!) * u
        const b = lattice[bottom + x0]! + (lattice[bottom + x1]! - lattice[bottom + x0]!) * u
        tile[y * MAP_SIZE + x]! += 1.9 * weight * (a + (b - a) * v)
      }
    }
  }
  return (x: number, y: number) => tile[(Math.round(y) & MAP_SIZE - 1) * MAP_SIZE + (Math.round(x) & MAP_SIZE - 1)]!
}

// The disk from above: young light, dust, the old stars' arms and H II regions.
// Differential rotation shears clouds into feathers along the arms, so the noise is averaged along them.
export function drawArmMap(): Uint8Array<ArrayBuffer> {
  const noise = tiledNoise()
  const radii = ARMS.map((arm) => Float32Array.from({ length: arm.drawn[1] - arm.drawn[0] + 2 }, (_, i) => armRadius(arm, arm.drawn[0] + i)))
  const data = new Uint8Array(4 * MAP_SIZE * MAP_SIZE)
  const texel = MAP_KPC / MAP_SIZE
  for (let row = 0, index = 0; row < MAP_SIZE; row++) {
    const y = (row + 0.5) * texel - MAP_KPC / 2
    for (let column = 0; column < MAP_SIZE; column++, index += 4) {
      const x = (column + 0.5) * texel - MAP_KPC / 2
      const r = Math.hypot(x, y)
      const rim = 1 - smoothstep(14, 17.5, r)
      if (rim === 0) continue
      const ux = x / r, uy = y / r
      let feather = 0, spur = 0
      for (let k = -4; k <= 4; k++) {
        // About 14° and 35° of pitch, trailing the rotation.
        feather += noise(column + k * 2.6 * (-.24 * ux - .97 * uy), row + k * 2.6 * (-.24 * uy + .97 * ux))
        spur += noise(row + k * 1.5 * (-.57 * uy + .82 * ux) + 97, column + k * 1.5 * (-.57 * ux - .82 * uy) + 211)
      }
      feather /= 5; spur /= 5.5
      const wander = .26 * noise(column * .4 + 31, row * .4 + 77) + .12 * feather
      const beta = Math.atan2(-y, x) / DEG
      let young = 0, lanes = 0, old = 0
      for (const [i, arm] of ARMS.entries()) {
        const [start, end] = arm.drawn
        for (let turn = beta + 360 * Math.ceil((start - beta) / 360); turn <= end; turn += 360) {
          const at = turn - start, whole = Math.floor(at)
          const path = radii[i]![whole]! + (radii[i]![whole + 1]! - radii[i]![whole]!) * (at - whole)
          const away = r - path - wander * Math.min(1, r / 6)
          if (Math.abs(away) > 2.6) continue
          const weight = Math.min(1, at / 30, (end - turn) / 30) * Math.sqrt(arm.strength)
          // Reid et al.: width 336 pc at the Sun, growing 36 pc per kpc.
          const width = Math.max(.24, .336 + .036 * (r - R0_PC / 1000))
          young += weight * Math.exp(-((away / (1.25 * width)) ** 2))
          // Gas piles up along the inner edge.
          lanes += weight * Math.exp(-(((away + .85 * width) / (.8 * width)) ** 2))
          old += weight * Math.exp(-((away / (2.4 * width)) ** 2))
        }
      }
      // The long bar lies at 29 degrees to the Sun–center line (Wegg et al. 2015). Two dust
      // lanes follow its leading edges into the central molecular zone.
      const along = .875 * x - .485 * y, across = .485 * x + .875 * y
      const lane = Math.exp(-(((across - .69 * along / (1 + Math.abs(along) / 1.15)) / (.2 + .06 * spur)) ** 2)) * (1 - smoothstep(3.2, 4.6, Math.abs(along)))
      const disk = smoothstep(2.6, 4.6, r) * Math.exp(-Math.max(0, r - 5) / 8.5) * rim
      const store = (channel: number, value: number) => { data[index + channel] = 255 * Math.min(1, Math.max(0, value)) }
      store(0, .62 * disk * (young * Math.exp(.62 * feather + .4 * spur) + .1 * Math.exp(feather)))
      store(1, .5 * (disk * (lanes * Math.exp(.7 * feather + .55 * spur) + .2 * Math.exp(1.3 * spur + .6 * feather))
        + .42 * lane * Math.exp(.8 * feather) + .5 * Math.exp(-((r / .28) ** 2))))
      store(2, .5 * old * disk)
      store(3, disk * young * smoothstep(.35, 1.5, spur + .6 * feather))
    }
  }
  return data
}
