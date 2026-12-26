import type { ConstellationFigures } from './constellation-figures-layer'
import { rayCrosses, type Point, type SkyPosition } from './constellations'

type Vector = readonly [number, number, number]
export type Box = { left: number; top: number; right: number; bottom: number }
export const intersects = (a: Box, b: Box) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
/** A gnomonic view's axes: its center and the directions east and north of it. */
interface Basis { center: Vector; east: Vector; north: Vector }
interface Region extends Basis {
  name: string
  /** The outline's segments around the region's own center: x and y of both ends. */
  segments: number[]
  bounds: Box
}
export interface ConstellationRegions {
  regions: readonly Region[]
  borders: readonly { sides: readonly [string, string]; points: readonly Vector[] }[]
}
export interface NeighborName extends Point { name: string; lines: string[]; box: Box }
/** Where each name was last placed in one view, in projected units, so names stay put while the chart is dragged. */
export interface NeighborSpots { view: string; spots: Map<string, Point> }

const dot = (a: Vector, b: Vector) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

export function skyBasis({ ra_deg, dec_deg }: SkyPosition): Basis {
  const ra = ra_deg * Math.PI / 180, dec = dec_deg * Math.PI / 180
  return {
    center: [Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec)],
    east: [-Math.sin(ra), Math.cos(ra), 0],
    north: [-Math.sin(dec) * Math.cos(ra), -Math.sin(dec) * Math.sin(ra), Math.cos(dec)],
  }
}

/** projectConstellationPosition for a direction of any length; null near and beyond the horizon. */
export function projectDirection(direction: Vector, { center, east, north }: Basis): Point | null {
  const depth = dot(direction, center)
  return depth > 0.1 * Math.sqrt(dot(direction, direction)) ? { x: -dot(direction, east) / depth, y: -dot(direction, north) / depth } : null
}

function directionAt({ x, y }: Point, { center, east, north }: Basis): Vector {
  return [0, 1, 2].map((axis) => center[axis]! - x * east[axis]! - y * north[axis]!) as unknown as Vector
}

export function constellationRegions({ constellations, boundaries, boundarySides }: Pick<ConstellationFigures, 'constellations' | 'boundaries' | 'boundarySides'>): ConstellationRegions {
  const borders = boundaries.map((flat, index) => ({
    sides: boundarySides[index]!.map((side) => constellations[side]!.name) as [string, string],
    points: Array.from({ length: flat.length / 2 }, (_, point) => skyBasis({ ra_deg: flat[point * 2]!, dec_deg: flat[point * 2 + 1]! }).center),
  }))
  return {
    borders,
    regions: constellations.map(({ name, center }) => {
      const basis = skyBasis({ ra_deg: center[0], dec_deg: center[1] })
      const segments: number[] = []
      const bounds = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity }
      for (const { sides, points } of borders) {
        if (!sides.includes(name)) continue
        const line = points.map((point) => projectDirection(point, basis)!)
        for (const [index, { x, y }] of line.entries()) {
          bounds.left = Math.min(bounds.left, x)
          bounds.right = Math.max(bounds.right, x)
          bounds.top = Math.min(bounds.top, y)
          bounds.bottom = Math.max(bounds.bottom, y)
          if (index) segments.push(line[index - 1]!.x, line[index - 1]!.y, x, y)
        }
      }
      return { ...basis, name, segments, bounds }
    }),
  }
}

function holds(region: Region, direction: Vector): boolean {
  const point = projectDirection(direction, region)
  const { bounds, segments } = region
  if (!point || point.x < bounds.left || point.x > bounds.right || point.y < bounds.top || point.y > bounds.bottom) return false
  let inside = false
  for (let index = 0; index < segments.length; index += 4) {
    if (rayCrosses(point, segments[index]!, segments[index + 1]!, segments[index + 2]!, segments[index + 3]!)) inside = !inside
  }
  return inside
}

/** The constellation whose IAU region holds a direction. `nearby`, the region beside it, is tried first. */
export function regionAt({ regions }: ConstellationRegions, direction: Vector, nearby?: Region): Region | undefined {
  return nearby && holds(nearby, direction) ? nearby : regions.find((region) => region !== nearby && holds(region, direction))
}

const CELL = 12, EDGE = 5, LETTER_WIDTH = 6.2, LINE_HEIGHT = 13

/**
 * Places the name of every other constellation in view inside the part of its region that shows. `required` names,
 * the direct neighbors in the overview, also appear where they do not fully fit.
 */
export function placeNeighborNames(data: ConstellationRegions, view: {
  name: string; basis: Basis; width: number; height: number; required: ReadonlySet<string>; obstacles: readonly Box[]
  screen: (point: Point) => Point; unscreen: (point: Point) => Point
}, { spots }: NeighborSpots): NeighborName[] {
  const { width, height, basis, obstacles } = view
  const columns = Math.ceil(width / CELL), rows = Math.ceil(height / CELL)
  const owners: (string | null)[] = []
  const cells = new Map<string, Point[]>()
  let region: Region | undefined
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const cell = { x: (column + 0.5) * CELL, y: (row + 0.5) * CELL }
      region = regionAt(data, directionAt(view.unscreen(cell), basis), region)
      const owner = region?.name ?? null
      owners.push(owner)
      if (!owner || owner === view.name) continue
      const owned = cells.get(owner)
      if (owned) owned.push(cell)
      else cells.set(owner, [cell])
    }
  }
  const placed: NeighborName[] = [], taken = [...obstacles]
  // The least room chooses first.
  for (const [name, owned] of [...cells].sort((a, b) => a[1].length - b[1].length)) {
    const layouts = [[name], ...name.includes(' ') ? [name.split(' ')] : []].map((lines) => ({
      lines, halfWidth: Math.max(...lines.map((line) => line.length)) * LETTER_WIDTH / 2 + 2, halfHeight: lines.length * LINE_HEIGHT / 2,
    }))
    const evaluate = (layout: typeof layouts[number], at: Point) => {
      const x = Math.max(EDGE + layout.halfWidth, Math.min(width - EDGE - layout.halfWidth, at.x))
      const y = Math.max(EDGE + layout.halfHeight, Math.min(height - EDGE - layout.halfHeight, at.y))
      const box = { left: x - layout.halfWidth, right: x + layout.halfWidth, top: y - layout.halfHeight, bottom: y + layout.halfHeight }
      let own = 0, all = 0
      for (let row = Math.floor(box.top / CELL); row <= Math.floor(box.bottom / CELL); row++) {
        for (let column = Math.floor(box.left / CELL); column <= Math.floor(box.right / CELL); column++) {
          all++
          if (owners[row * columns + column] === name) own++
        }
      }
      const free = !taken.some((other) => intersects(box, other))
      return { name, lines: layout.lines, x, y, box, fits: own === all && free, misfit: (1 - own / all) * 2000 + (free ? 0 : 1500) }
    }
    const previous = spots.get(name)
    const target = previous ? view.screen(previous)
      : { x: owned.reduce((sum, { x }) => sum + x, 0) / owned.length, y: owned.reduce((sum, { y }) => sum + y, 0) / owned.length }
    let best: ReturnType<typeof evaluate> | undefined, bestScore = Infinity
    for (const [index, layout] of layouts.entries()) {
      for (const cell of [target, ...owned]) {
        const candidate = evaluate(layout, cell)
        const score = candidate.misfit + index * 40 + Math.hypot(candidate.x - target.x, candidate.y - target.y)
        if (score < bestScore) { best = candidate; bestScore = score }
      }
    }
    if (!best || !best.fits && !view.required.has(name)) { spots.delete(name); continue }
    spots.set(name, view.unscreen(best))
    placed.push(best)
    taken.push(best.box)
  }
  return placed
}

let loading: Promise<ConstellationRegions | null> | undefined
/** Null when the borders cannot load; the chart then keeps its own outline. */
export function loadConstellationRegions(): Promise<ConstellationRegions | null> {
  return loading ??= import('./data/generated/constellation-figures/figures.json')
    .then((module) => constellationRegions(module.default as unknown as ConstellationFigures), () => (loading = undefined, null))
}
