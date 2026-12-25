// The cells of one cloud's dust. Runs in a worker (src/cloud-cells.worker.ts), so it must not import three.js.

type Triple = [number, number, number]

export interface CloudToFill {
  count: number
  centers: Float32Array
  /** Per sample: radius in pc and opacity. */
  shapes: Float32Array
  /** Each sample's share of blue starlight that it scatters. */
  blueness: Float32Array
  /** The box: cells along each axis, a cell's width in pc and the lowest corner. */
  size: Triple
  cell: number
  low: Triple
}

interface Baked {
  /** Per cell: the square root of its dust, relative to the peak. */
  dust: Uint8Array
  /** Per cell: its share of blue light, if any has some. */
  blue: Uint8Array | null
  peak: number
  /** First and last cells that hold dust. */
  first: Triple
  last: Triple
}

export interface FilledClouds {
  /** All clouds side by side, `ATLAS` cells wide and high. */
  cells: Uint8Array<ArrayBuffer>
  depth: number
  /** `start` is where the first cell of a cloud's box would lie, and `blue` how much deeper its blue light starts, or 0. */
  clouds: (Pick<Baked, 'peak' | 'first' | 'last'> & { start: Triple; blue: number })[]
}

export const ATLAS = 256
/** Width of a cell on the coarsest level used. Clouds are placed in whole ones, so that all levels stay the same wherever they lie. */
export const ALIGN = 4

/** How far the wisps push the dust aside, in cells. */
export const SWAY = 2.1
/** The most dust in a cell, as column per pc. */
const DENSEST = 0.16

const smooth = (t: number) => t * t * (3 - 2 * t)
const LATTICE = 64
const lattice = (() => {
  let state = 0x5eed
  return Float32Array.from({ length: LATTICE ** 3 }, () => {
    state = (state + 0x6d2b79f5) >>> 0
    let value = Math.imul(state ^ (state >>> 15), state | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296 - 0.5
  })
})()

/** Smooth noise between -0.5 and 0.5 that repeats after 64 units. */
function noise(x: number, y: number, z: number): number {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z)
  const u = smooth(x - ix), v = smooth(y - iy), w = smooth(z - iz)
  const x0 = ix & 63, x1 = (ix + 1) & 63, y0 = (iy & 63) << 6, y1 = ((iy + 1) & 63) << 6, z0 = (iz & 63) << 12, z1 = ((iz + 1) & 63) << 12
  const a = lattice[z0 | y0 | x0]! * (1 - u) + lattice[z0 | y0 | x1]! * u, b = lattice[z0 | y1 | x0]! * (1 - u) + lattice[z0 | y1 | x1]! * u
  const c = lattice[z1 | y0 | x0]! * (1 - u) + lattice[z1 | y0 | x1]! * u, d = lattice[z1 | y1 | x0]! * (1 - u) + lattice[z1 | y1 | x1]! * u
  return (a * (1 - v) + b * v) * (1 - w) + (c * (1 - v) + d * v) * w
}

/** Fills one cloud's cells: the samples as soft balls, then pushed aside and thinned out into wisps. */
function bake({ count, centers, shapes, blueness, size, cell, low }: CloudToFill): Baked {
  const [columns, rows, slices] = size, total = columns * rows * slices
  const dust = new Float32Array(total), blue = new Float32Array(total)
  for (let i = 0; i < count; i++) {
    const radius = shapes[2 * i]! / cell, reach = radius
    // The ball whose column through the middle is the sample's opacity.
    const strength = 2.6 * shapes[2 * i + 1]! / (1.28 * shapes[2 * i]!), glow = blueness[i]!
    const [x, y, z] = [0, 1, 2].map((axis) => (centers[3 * i + axis]! - low[axis]!) / cell - 0.5) as [number, number, number]
    for (let k = Math.ceil(z - reach); k <= z + reach; k++) for (let j = Math.ceil(y - reach); j <= y + reach; j++) for (let h = Math.ceil(x - reach); h <= x + reach; h++) {
      const left = 1 - ((h - x) ** 2 + (j - y) ** 2 + (k - z) ** 2) / radius ** 2
      if (left <= 0) continue
      const at = (k * rows + j) * columns + h
      dust[at]! += strength * left
      if (glow > 0) blue[at]! += strength * left * glow
    }
  }
  const held = new Float32Array(total)
  const row = columns, slice = columns * rows
  let peak = 0
  const first: Triple = [Infinity, Infinity, Infinity], last: Triple = [-Infinity, -Infinity, -Infinity]
  for (let k = 2, at = 0; k < slices - 2; k++) for (let j = 2; j < rows - 2; j++) for (let h = 2; h < columns - 2; h++) {
    at = k * slice + j * row + h
    // Only where the wisps can reach any dust.
    if (dust[at] === 0 && dust[at - 2] === 0 && dust[at + 2] === 0 && dust[at - 2 * row] === 0 && dust[at + 2 * row] === 0 && dust[at - 2 * slice] === 0 && dust[at + 2 * slice] === 0) continue
    // In cells, but anchored in space, so clouds that touch share their wisps.
    const x = low[0] / cell + h, y = low[1] / cell + j, z = low[2] / cell + k
    const a = noise(x * 0.13, y * 0.13, z * 0.13), b = noise(y * 0.13 + 17.3, z * 0.13, x * 0.13), c = noise(z * 0.13 + 41.7, x * 0.13, y * 0.13)
    const fine = noise(x * 0.31 + 3 * b, y * 0.31 + 3 * c, z * 0.31 + 3 * a), finest = noise(x * 0.62 + 2 * c, y * 0.62 + 2 * a, z * 0.62 + 2 * b)
    const px = Math.min(columns - 2, Math.max(0, h + 2 * SWAY * (a + 0.5 * fine))), py = Math.min(rows - 2, Math.max(0, j + 2 * SWAY * (b + 0.5 * finest))), pz = Math.min(slices - 2, Math.max(0, k + 2 * SWAY * (c - 0.5 * fine)))
    const ix = Math.floor(px), iy = Math.floor(py), iz = Math.floor(pz), u = px - ix, v = py - iy, w = pz - iz
    const from = iz * slice + iy * row + ix
    const mix = (field: Float32Array) =>
      ((field[from]! * (1 - u) + field[from + 1]! * u) * (1 - v) + (field[from + row]! * (1 - u) + field[from + row + 1]! * u) * v) * (1 - w)
      + ((field[from + slice]! * (1 - u) + field[from + slice + 1]! * u) * (1 - v) + (field[from + slice + row]! * (1 - u) + field[from + slice + row + 1]! * u) * v) * w
    const pushed = mix(dust)
    if (pushed === 0) continue
    const wisps = pushed * Math.exp(3.4 * (a + b) * 0.5 + 3.2 * fine + 1.8 * finest - 0.12)
    // Denser cores look no darker, but would end in a hard edge.
    held[at] = wisps / (1 + wisps / DENSEST)
    blue[at] = Math.min(1, blue[at]! / Math.max(dust[at]!, 1e-6))
    peak = Math.max(peak, held[at]!)
    first[0] = Math.min(first[0], h); first[1] = Math.min(first[1], j); first[2] = Math.min(first[2], k)
    last[0] = Math.max(last[0], h); last[1] = Math.max(last[1], j); last[2] = Math.max(last[2], k)
  }
  const dusty = new Uint8Array(total), bluish = blueness.some((share) => share > 0) ? new Uint8Array(total) : null
  for (let at = 0; at < total; at++) {
    if (held[at] === 0) continue
    // Square roots keep thin dust smooth in 8 bits.
    dusty[at] = Math.round(255 * Math.sqrt(held[at]! / peak))
    if (bluish) bluish[at] = Math.round(255 * blue[at]!)
  }
  return { dust: dusty, blue: bluish, peak, first, last }
}

/** Fills all clouds and packs them closely: only the part that holds dust, and only one empty coarse cell between two clouds. */
export function fillClouds(clouds: readonly CloudToFill[]): FilledClouds {
  const wide = ATLAS / ALIGN
  const boxes = clouds.map((cloud) => {
    const { dust, blue, peak, first, last } = bake(cloud)
    // In coarse cells. Filtering also reads the empty one behind the dust; the one before it belongs to the neighbor.
    const from = first.map((cell) => Math.floor(cell / ALIGN)) as Triple
    const size = peak > 0 ? last.map((cell, axis) => Math.floor(cell / ALIGN) - from[axis]! + 2) as Triple : [0, 0, 0] as Triple
    const [columns, rows, slices] = size.map((cells) => cells * ALIGN) as Triple
    const parts = (blue ? [dust, blue] : [dust]).map((source) => {
      const part = new Uint8Array(columns * rows * slices)
      const [left, below, front] = from.map((cells) => cells * ALIGN) as Triple
      for (let k = 0; k < Math.min(slices, cloud.size[2] - front); k++) for (let j = 0; j < Math.min(rows, cloud.size[1] - below); j++) {
        const start = ((front + k) * cloud.size[1] + below + j) * cloud.size[0] + left
        part.set(source.subarray(start, start + Math.min(columns, cloud.size[0] - left)), (k * rows + j) * columns)
      }
      return part
    })
    return { peak, first, last, from, size, parts, at: [0, 0, 0] as Triple }
  })
  // The largest first, each where it can lie lowest on those before.
  const heights = new Uint16Array(wide * wide)
  const highest = ([columns, rows]: Triple, x: number, y: number, limit: number) => {
    let height = 0
    for (let j = y; j < y + rows && height < limit; j++) for (let i = x; i < x + columns; i++) height = Math.max(height, heights[j * wide + i]!)
    return height
  }
  const deep = ({ size, parts }: typeof boxes[number]) => size[2] * parts.length
  const volume = (box: typeof boxes[number]) => box.size[0] * box.size[1] * deep(box)
  for (const box of [...boxes].sort((a, b) => volume(b) - volume(a))) {
    const { size } = box
    let lowest = Infinity
    for (let y = 0; y + size[1] <= wide; y++) for (let x = 0; x + size[0] <= wide; x++) {
      const height = highest(size, x, y, lowest)
      if (height < lowest) box.at = [x, y, lowest = height]
    }
    for (let j = 0; j < size[1]; j++) heights.fill(lowest + deep(box), (box.at[1] + j) * wide + box.at[0], (box.at[1] + j) * wide + box.at[0] + size[0])
  }
  const depth = ALIGN * Math.max(1, ...heights)
  const cells = new Uint8Array(ATLAS * ATLAS * depth)
  for (const { at, size, parts } of boxes) {
    const [columns, rows, slices] = size.map((count) => count * ALIGN) as Triple, [x, y, z] = at.map((count) => count * ALIGN) as Triple
    parts.forEach((part, index) => {
      for (let k = 0; k < slices; k++) for (let j = 0; j < rows; j++) {
        const start = (k * rows + j) * columns
        cells.set(part.subarray(start, start + columns), ((z + index * slices + k) * ATLAS + y + j) * ATLAS + x)
      }
    })
  }
  return { cells, depth, clouds: boxes.map(({ peak, first, last, from, at, size, parts }) => ({
    peak, first, last, start: at.map((count, axis) => ALIGN * (count - from[axis]!)) as Triple, blue: parts.length > 1 ? ALIGN * size[2] : 0,
  })) }
}
