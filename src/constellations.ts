import { ICRS_TO_GALACTIC_ROWS, type Star } from './catalog-model'
import { objectHipNumbers } from './designations'
import { starComponentIdentity } from './star-systems'
import { completeLoadedCompanions as completeCatalogCompanions, loadConstellationCompanions } from './constellation-companions'
import { constellationCharts } from './data/constellations'

/** A position in a projected chart: x to the right, y down. */
export interface Point { x: number; y: number }
export interface SkyPosition { ra_deg: number; dec_deg: number }
interface ConstellationStar extends SkyPosition { hip: number; name: string; magnitude_v: number; bayer: string | null; object: Star }
export interface ConstellationChart {
  schemaVersion: number
  abbreviation: string
  name: string
  center: SkyPosition
  stars: ConstellationStar[]
  lines: [number, number][]
  boundaries: { neighbor: string; neighbor_abbreviation: string; points: SkyPosition[] }[]
  sources: { label: string; url: string }[]
}

function resolveFigureObjects(figures: readonly ConstellationStar[], objects: readonly Star[]): ReadonlyMap<number, Star> {
  const canonicalIds = new Map(figures.map((figure) => [figure.hip, starComponentIdentity(figure.object.id)?.canonicalStarId ?? figure.object.id]))
  const wantedIds = new Set(canonicalIds.values()), wantedHips = new Set(canonicalIds.keys())
  const canonical = new Map<string, Star>(), aliases = new Map<number, Star>()
  // Retain only this figure's matches, rather than indexing the entire catalog.
  for (const object of objects) {
    const identity = starComponentIdentity(object.id)
    const id = identity?.canonicalStarId ?? object.id
    if (wantedIds.has(id) && !canonical.has(id)) canonical.set(id, object)
    if (canonical.size === wantedIds.size) break
    if (identity) continue
    for (const hip of objectHipNumbers(object)) {
      if (wantedHips.has(hip) && !aliases.has(hip)) aliases.set(hip, object)
    }
  }
  return new Map(figures.map((figure) => {
    const id = canonicalIds.get(figure.hip)!
    // Embedded chart snapshots must obey the same component scope as loaded catalogs.
    return [figure.hip, canonical.get(id) ?? aliases.get(figure.hip) ?? completeCatalogCompanions([{ ...figure.object, id }])[0]!]
  }))
}

const figureObjects = new WeakMap<readonly Star[], WeakMap<ConstellationChart, ReadonlyMap<number, Star>>>()

/** Scan once per chart/catalog pair; subsequent redraws reuse the small match map. */
export function constellationStarObjects(chart: ConstellationChart, objects: readonly Star[]): ReadonlyMap<number, Star> {
  let catalogCharts = figureObjects.get(objects)
  if (!catalogCharts) figureObjects.set(objects, catalogCharts = new WeakMap())
  let resolved = catalogCharts.get(chart)
  if (!resolved) catalogCharts.set(chart, resolved = resolveFigureObjects(chart.stars, objects))
  return resolved
}

const loaded = new Map<string, Promise<ConstellationChart>>()

export function constellationCardAvailable(object: Pick<Star, 'id' | 'constellation'>): boolean {
  return object.id !== 'sun' && constellationCharts.has(object.constellation ?? '')
}

export async function loadConstellationChart(object: Pick<Star, 'id' | 'constellation'>): Promise<ConstellationChart | null> {
  if (!constellationCardAvailable(object)) return null
  return loadConstellationByName(object.constellation!)
}

/** Share chart and companion caches between object cards and Explore. */
export async function loadConstellationByName(name: string): Promise<ConstellationChart | null> {
  if (!constellationCharts.has(name)) return null
  let pending = loaded.get(name)
  if (!pending) {
    pending = Promise.all([constellationCharts.get(name)!(), loadConstellationCompanions(name)]).then(([chart]) => chart).catch((error: unknown) => {
      loaded.delete(name)
      throw error
    })
    loaded.set(name, pending)
  }
  return pending
}

/** Catalogue sky position as seen from the Sun, independent of the 3D-map origin. */
export function objectSkyPosition(object: Star): SkyPosition | null {
  const astrometry = object.raw_astrometry ?? object.sky_position ?? object.nebula ?? object.compact ?? object.galaxy ?? object.cluster
  if (astrometry && Number.isFinite(astrometry.ra_deg) && Number.isFinite(astrometry.dec_deg)) {
    return { ra_deg: astrometry.ra_deg, dec_deg: astrometry.dec_deg }
  }
  // Clouds and other extended objects may only have Galactic Cartesian positions.
  // This is the transpose (inverse) of the shared orthogonal ICRS rotation.
  const galactic = [object.x_pc, object.y_pc, object.z_pc]
  if (!galactic.every(Number.isFinite) || Math.hypot(...galactic) === 0) return null
  const [x, y, z] = [0, 1, 2].map((column) => ICRS_TO_GALACTIC_ROWS.reduce((sum, row, i) => sum + row[column]! * galactic[i]!, 0))
  return { ra_deg: (Math.atan2(y!, x!) * 180 / Math.PI + 360) % 360, dec_deg: Math.atan2(z!, Math.hypot(x!, y!)) * 180 / Math.PI }
}

const projectedOutlines = new WeakMap<ConstellationChart['boundaries'], readonly Point[][]>()

/** The chart's IAU borders in its own projection, one line per boundary. They never change, so redraws share them. */
export function projectedBoundaries({ center, boundaries }: Pick<ConstellationChart, 'center' | 'boundaries'>): readonly Point[][] {
  let outline = projectedOutlines.get(boundaries)
  if (!outline) projectedOutlines.set(boundaries, outline = boundaries.map(({ points }) => points.map((point) => projectConstellationPosition(point, center)!)))
  return outline
}

/** Whether a ray to the right of a point crosses a segment; an odd count along an outline puts the point inside. */
export function rayCrosses({ x, y }: Point, ax: number, ay: number, bx: number, by: number): boolean {
  return ay > y !== by > y && x < ax + (y - ay) * (bx - ax) / (by - ay)
}

/** Whether a position lies inside the constellation's IAU outline. */
export function constellationContains(chart: Pick<ConstellationChart, 'center' | 'boundaries'>, position: SkyPosition): boolean {
  const point = projectConstellationPosition(position, chart.center)
  if (!point) return false
  let inside = false
  for (const line of projectedBoundaries(chart)) {
    for (let index = 1; index < line.length; index++) {
      const a = line[index - 1]!, b = line[index]!
      if (rayCrosses(point, a.x, a.y, b.x, b.y)) inside = !inside
    }
  }
  return inside
}

/** Gnomonic sky projection: north up, east left; null beyond the front hemisphere. */
export function projectConstellationPosition(position: SkyPosition, center: SkyPosition): Point | null {
  const radians = Math.PI / 180
  const delta = (position.ra_deg - center.ra_deg) * radians
  const dec = position.dec_deg * radians, dec0 = center.dec_deg * radians
  const denominator = Math.sin(dec0) * Math.sin(dec) + Math.cos(dec0) * Math.cos(dec) * Math.cos(delta)
  if (!Number.isFinite(denominator) || denominator <= 0) return null
  return {
    x: -Math.cos(dec) * Math.sin(delta) / denominator,
    y: -(Math.cos(dec0) * Math.sin(dec) - Math.sin(dec0) * Math.cos(dec) * Math.cos(delta)) / denominator,
  }
}
