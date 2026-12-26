import { Camera, Matrix4, Vector3, Vector4 } from 'three'
import type { Star } from './catalog-model'
import { appearanceKelvin, displayMotionForStar, isMapVisibilityBase, LIGHT_YEARS_PER_PARSEC, type MotionFrame, type VisibilityTier } from './astronomy'
import type { LabelRect, LayoutViewport } from './label-layout'
import { filterKeyForObject, type FilterKey } from './object-filter'

export const STAR_DIAMETER_PX = 10
export const STAR_CORE_FULL_STRENGTH_DISTANCE_PC = 200 / LIGHT_YEARS_PER_PARSEC
export const STAR_CORE_VIEW_DISTANCE_FALLOFF_POWER = 1.6
export const STAR_HALO_FULL_STRENGTH_DISTANCE_PC = 50 / LIGHT_YEARS_PER_PARSEC
export const STAR_CORE_MIN_DIAMETER_PX = 2
/** Keeps the shapes of compact remnants legible at any zoom, though they lack a magnitude to size them. */
export const STAR_REMNANT_MIN_DIAMETER_PX = 8
export const STAR_CORE_MIN_VIEW_SCALE = 0.3
export const STAR_HALO_MIN_VIEW_SCALE = 0.3
export const STAR_HALO_MIN_OPACITY_SCALE = 0.08
export const GUIDE_DASH_PX = 4
export const GUIDE_GAP_PX = 3

/** Bounded, illustrative core size from apparent magnitude. */
export function starApparentDiameter(magnitude: number | null): number {
  if (magnitude === null || !Number.isFinite(magnitude)) return STAR_DIAMETER_PX
  return Math.max(3, Math.min(14, STAR_DIAMETER_PX * 10 ** (-0.1 * magnitude)))
}

export function guideDashScale(worldLength: number, projectedLengthPx: number, viewportDiagonalPx: number): number {
  if (!Number.isFinite(worldLength) || !Number.isFinite(projectedLengthPx) || !Number.isFinite(viewportDiagonalPx) ||
      worldLength <= 0 || projectedLengthPx <= 0 || viewportDiagonalPx <= 0) return 0
  return Math.min(projectedLengthPx, viewportDiagonalPx) / worldLength
}

/** Orders object indices by label priority, then apparent magnitude, then catalog order. */
export function mapLabelRankComparator(
  priorities: ArrayLike<number>,
  magnitudes: ArrayLike<number>,
): (first: number, second: number) => number {
  return (first, second) => priorities[first]! - priorities[second]! || magnitudes[first]! - magnitudes[second]! || first - second
}

/** Puts sorted object indices back in order after some objects changed. The others keep their order, so only the changed ones are sorted, then merged in. */
export function resortChanged(order: Int32Array, changed: ArrayLike<number>, compare: (first: number, second: number) => number): void {
  const moved = order.filter((index) => changed[index]).sort(compare)
  const kept = order.filter((index) => !changed[index])
  for (let at = 0, k = 0, m = 0; at < order.length; at++) {
    order[at] = m === moved.length || (k < kept.length && compare(kept[k]!, moved[m]!) < 0) ? kept[k++]! : moved[m++]!
  }
}

const ORDINARY_LABEL_LAYOUT_INTERVAL_MS = 1000 / 30

export function shouldRunOrdinaryLabelLayout(
  timeMs: number,
  lastLayoutTimeMs: number,
  motionActive: boolean,
  layoutDirty: boolean,
): boolean {
  if (layoutDirty || !motionActive) return true
  if (!Number.isFinite(timeMs) || !Number.isFinite(lastLayoutTimeMs) || timeMs < lastLayoutTimeMs) return true
  return timeMs - lastLayoutTimeMs >= ORDINARY_LABEL_LAYOUT_INTERVAL_MS
}

/** Changes an element's only text. Replacing the text, as `textContent` does, has the browser check every `:has()` rule. */
export function setText(element: HTMLElement, value: string): void {
  const { firstChild } = element
  if (firstChild instanceof Text && !firstChild.nextSibling) firstChild.data = value
  else element.textContent = value
}

/** Hides a name on the map. Safari checks every `:has()` rule about `[hidden]` when that attribute changes, 0.3 ms or more each time. */
export function setHidden(element: HTMLElement, hidden: boolean): void {
  const display = hidden ? 'none' : ''
  if (element.style.display !== display) element.style.display = display
}

export const isHidden = (element: HTMLElement) => element.style.display === 'none'

const budgetScratch: number[] = []

export function budgetVisibleLabelIndices(
  groups: readonly { indices: readonly number[] }[],
  projections: readonly { visible: boolean; depth: number }[],
  budget: number,
): number[] {
  if (budget <= 0) return []
  const selected: number[] = []
  const byDepth = (first: number, second: number) => projections[first]!.depth - projections[second]!.depth || first - second
  for (const group of groups) {
    budgetScratch.length = 0
    for (const index of group.indices) if (projections[index]?.visible) budgetScratch.push(index)
    if (budgetScratch.length > 1) budgetScratch.sort(byDepth)
    for (const index of budgetScratch) {
      selected.push(index)
      if (selected.length >= budget) return selected
    }
  }
  return selected
}

/** The visibility base without a selection or lock: all stars shine as from the same distance, and as from the camera within it. */
export const NOWHERE = { id: 'nothing', x_pc: NaN, y_pc: NaN, z_pc: NaN }
/** That distance, about as far as the Large Magellanic Cloud: any nearer, giants would flood the zoomed-out map with light. */
export const NOWHERE_DISTANCE_PC = 50_000

/** The selection and origin stay eligible; extended nebulae, clouds, bubbles and clusters have no point magnitude to limit. */
export function mapVisibilityTier(star: Star, observer: Star, selectedId: string | null, originId: string, magnitude: number, limit: number): VisibilityTier {
  if (isMapVisibilityBase(star, observer)) return 'base'
  return star.id === selectedId || star.id === originId || star.nebula || star.molecular_cloud || star.bubble || star.galaxy || star.cluster || magnitude <= limit ? 'eligible' : 'background'
}

/** The map's core shape, telling compact remnants apart without color: 0 round, 1 pulsar plus, 2 neutron star diamond, 3 black hole ring. */
export function starCoreShape({ type }: Pick<Star, 'type'>): number {
  return type === 'pulsar' ? 1 : type === 'neutron_star' ? 2 : type === 'black_hole' ? 3 : 0
}

export function starCoreWhiteStrength(star: Pick<Star, 'type' | 'temperature_k' | 'spectral_type'>): number {
  if (star.type === 'pulsar' || star.type === 'neutron_star' || star.type === 'black_hole') return 0.2
  if (star.type === 'brown_dwarf' || star.type === 'sub_brown_dwarf') return 0.08
  const temperature = appearanceKelvin(star)
  if (temperature === null || temperature >= 5000) return 1
  if (temperature <= 4000) {
    return 0.15 + 0.25 * Math.max(0, Math.min(1, (temperature - 2500) / 1500))
  }
  return 0.4 + 0.6 * (temperature - 4000) / 1000
}

/** Enough room for the galaxies out to Messier 109, 82 million ly away. */
const GALAXY_REACH_PC = 95_000_000 / LIGHT_YEARS_PER_PARSEC

/**
 * The farthest orbit distance. Zoom-out reach follows the object visibility distance, reaching its full 181,000 ly at
 * 1,000 ly; with galaxies shown and no distance limit, it reaches past the neighbouring galaxy groups.
 */
export function maxOrbitDistancePc(objectDistanceLimitLy: number, galaxies = false): number {
  if (galaxies && objectDistanceLimitLy === Infinity) return GALAXY_REACH_PC
  return Math.min(objectDistanceLimitLy, 1000) * 181 / LIGHT_YEARS_PER_PARSEC
}

export function isObjectMapVisible(
  star: Pick<Star, 'id' | 'type'>,
  visibleKeys: ReadonlySet<FilterKey>,
  selectedId: string | null,
  observerId: string,
  distanceLy = 0,
  distanceLimitLy = Infinity,
  galaxiesVisible = true,
): boolean {
  // The selected object shows even when its type is filtered out, and leaves again with the selection.
  if (star.id === selectedId) return true
  const key = filterKeyForObject(star)
  // Galaxies are scenery far beyond any distance limit; the Galaxies filter alone shows them.
  if (key === 'galaxy') return galaxiesVisible || star.id === observerId
  if (key === 'sun') return visibleKeys.has(key)
  return visibleKeys.has(key) && (star.id === observerId || distanceLy <= distanceLimitLy)
}

function smoothstep(value: number): number {
  const progress = Math.max(0, Math.min(1, value))
  return progress * progress * (3 - 2 * progress)
}

export function focusProgress(elapsedMs: number): number {
  return smoothstep(elapsedMs / 300)
}

export function starHaloStrength(apparentMagnitude: number | null, selected = false): number {
  const strength = apparentMagnitude !== null && Number.isFinite(apparentMagnitude)
    ? Math.max(0.08, Math.min(1.4, 0.65 * 10 ** (-0.1 * (apparentMagnitude - 4.83))))
    : 0.65
  return Math.min(1.8, strength * (selected ? 1.3 : 1))
}

/** Halo size from apparent magnitude, scaled with the square root of the core it surrounds. */
export function starHaloDiameter(apparentMagnitude: number | null, coreDiameterPx = STAR_DIAMETER_PX): number {
  const diameter = apparentMagnitude === null || !Number.isFinite(apparentMagnitude) ? 30
    : Math.max(20, Math.min(80, 68 - 4.25 * apparentMagnitude))
  return coreDiameterPx === STAR_DIAMETER_PX ? diameter : diameter * Math.sqrt(coreDiameterPx / STAR_DIAMETER_PX)
}

export function starHaloOpacity(apparentMagnitude: number | null, selected = false): number {
  return 0.9 * (1 - Math.exp(-1.4 * starHaloStrength(apparentMagnitude, selected)))
}

export function starHaloEmphasis(apparentMagnitude: number | null): number {
  if (apparentMagnitude === null || !Number.isFinite(apparentMagnitude)) return 0
  return Math.max(smoothstep((2 - apparentMagnitude) / 2), 0.4 * smoothstep((3 - apparentMagnitude) / 1.5))
}

const SECONDS_PER_JULIAN_YEAR = 31_557_600
const KILOMETERS_PER_PARSEC = 30_856_775_814_913.673

export function motionTravelDistancePc(speedKms: number, years: number): number {
  if (!Number.isFinite(speedKms) || !Number.isFinite(years) || speedKms <= 0 || years <= 0) return 0
  return speedKms * years * SECONDS_PER_JULIAN_YEAR / KILOMETERS_PER_PARSEC
}

/** Yearly displacement in parsecs along world axes; null without a catalog motion. */
export function yearlyMotionPc(star: Parameters<typeof displayMotionForStar>[0], frame: MotionFrame): Vector3 | null {
  return displayMotionForStar(star, frame)?.velocity.multiplyScalar(motionTravelDistancePc(1, 1)) ?? null
}

export const MOTION_ARROW_TAIL_OFFSET_PX = STAR_DIAMETER_PX / 2
// Sizes keep the original 16 CSS px Lucide ArrowRight styling (24-unit icon at 16/24 scale).
const ARROW_ICON_SCALE = 16 / 24
export const MOTION_ARROW_STROKE_PX = 1.7 * ARROW_ICON_SCALE
export const MOTION_ARROW_HEAD_PX = 7 * ARROW_ICON_SCALE
export const MOTION_ARROW_DASH_PX = 3 * ARROW_ICON_SCALE
export const MOTION_ARROW_GAP_PX = 2 * ARROW_ICON_SCALE

export interface MotionArrowGeometry extends LabelRect {
  tailX: number
  tailY: number
  tipX: number
  tipY: number
}

export function motionArrowGeometryInto(
  x: number,
  y: number,
  motionX: number,
  motionY: number,
  length: number,
  target: MotionArrowGeometry,
): MotionArrowGeometry {
  target.tailX = x + motionX * MOTION_ARROW_TAIL_OFFSET_PX
  target.tailY = y + motionY * MOTION_ARROW_TAIL_OFFSET_PX
  target.tipX = target.tailX + motionX * length
  target.tipY = target.tailY + motionY * length
  const centerX = (target.tailX + target.tipX) / 2
  const centerY = (target.tailY + target.tipY) / 2
  const strokeRadius = MOTION_ARROW_STROKE_PX / 2
  const halfWidth = length / 2 * Math.abs(motionX) + MOTION_ARROW_HEAD_PX * Math.abs(motionY) + strokeRadius
  const halfHeight = length / 2 * Math.abs(motionY) + MOTION_ARROW_HEAD_PX * Math.abs(motionX) + strokeRadius
  target.left = centerX - halfWidth
  target.right = centerX + halfWidth
  target.top = centerY - halfHeight
  target.bottom = centerY + halfHeight
  return target
}

export type Viewport = LayoutViewport

export interface ProjectedPickable {
  id: string
  x: number
  y: number
  depth: number
}

export interface PointerPosition {
  clientX: number
  clientY: number
}

export class ScreenSpaceGrid<T> {
  // Cell coordinates are packed into a 32-bit key (16 bits per axis), which is
  // collision-free for coordinates in [-32768, 32767] per axis — about
  // ±1,048,576 px at the default 32 px cell size, far beyond any viewport.
  private readonly buckets = new Map<number, T[]>()
  private readonly inverseCellSize: number

  constructor(cellSize = 32) {
    this.inverseCellSize = 1 / cellSize
  }

  // Buckets are emptied in place so per-frame rebuilds don't reallocate them.
  clear(): void {
    if (this.buckets.size > 16_384) {
      this.buckets.clear()
      return
    }
    for (const bucket of this.buckets.values()) bucket.length = 0
  }

  insert(bounds: LabelRect, value: T): void {
    const { minColumn, maxColumn, minRow, maxRow } = this.cellRange(bounds)
    for (let row = minRow; row <= maxRow; row++) {
      for (let column = minColumn; column <= maxColumn; column++) {
        const key = cellKey(column, row)
        const bucket = this.buckets.get(key)
        if (bucket) bucket.push(value)
        else this.buckets.set(key, [value])
      }
    }
  }

  // Allocation-free short-circuit for "is any candidate blocked?" checks; a predicate that always returns false visits
  // every candidate. The predicate may run more than once for a value occupying several queried cells.
  queryAny(bounds: LabelRect, predicate: (value: T) => boolean): boolean {
    const { minColumn, maxColumn, minRow, maxRow } = this.cellRange(bounds)
    for (let row = minRow; row <= maxRow; row++) {
      for (let column = minColumn; column <= maxColumn; column++) {
        const bucket = this.buckets.get(cellKey(column, row))
        if (bucket) for (const value of bucket) if (predicate(value)) return true
      }
    }
    return false
  }

  private readonly range = { minColumn: 0, maxColumn: 0, minRow: 0, maxRow: 0 }

  private cellRange(bounds: LabelRect) {
    const range = this.range
    range.minColumn = Math.floor(bounds.left * this.inverseCellSize)
    range.maxColumn = Math.floor(bounds.right * this.inverseCellSize)
    range.minRow = Math.floor(bounds.top * this.inverseCellSize)
    range.maxRow = Math.floor(bounds.bottom * this.inverseCellSize)
    return range
  }
}

function cellKey(column: number, row: number): number {
  return ((column & 0xffff) << 16) | (row & 0xffff)
}

/** The screen radius in CSS px around the pointer that picks an object: about the largest star core (14 px) for a mouse, more for a finger. */
export function pointerPickRadius(pointerType?: string): number {
  return pointerType === 'touch' ? 16 : 8
}

export function pickProjectedStarAtScreenPoint(
  grid: ScreenSpaceGrid<ProjectedPickable>, viewport: Viewport, pointer: PointerPosition, radius: number,
): string | null {
  if (
    pointer.clientX < viewport.left || pointer.clientX > viewport.left + viewport.width ||
    pointer.clientY < viewport.top || pointer.clientY > viewport.top + viewport.height
  ) return null
  const query = {
    left: pointer.clientX - radius,
    right: pointer.clientX + radius,
    top: pointer.clientY - radius,
    bottom: pointer.clientY + radius,
  }
  // Pickables are points, so each sits in one cell and is visited once per pass.
  let frontDepth = Infinity
  grid.queryAny(query, (star) => {
    if (star.depth < frontDepth && Math.hypot(pointer.clientX - star.x, pointer.clientY - star.y) <= radius) frontDepth = star.depth
    return false
  })
  // The object in front wins over those behind it. Objects within 10% of the front depth are side by side
  // rather than in front of each other, so the one closest to the pointer wins among them.
  let selected: string | null = null
  let nearestDistance = radius
  let nearestDepth = Infinity
  grid.queryAny(query, (star) => {
    if (star.depth > 1.1 * frontDepth) return false
    const distance = Math.hypot(pointer.clientX - star.x, pointer.clientY - star.y)
    if (distance > radius) return false
    if (distance < nearestDistance - 1e-6 || (Math.abs(distance - nearestDistance) < 1e-6 && star.depth < nearestDepth)) {
      selected = star.id
      nearestDistance = distance
      nearestDepth = star.depth
    }
    return false
  })
  return selected
}

type ProjectedPointTarget = Omit<ProjectedPickable, 'id'>

export function projectWorldPointInto(
  position: Vector3,
  viewProjection: Matrix4,
  viewport: Viewport,
  clip: Vector4,
  target: ProjectedPointTarget,
): boolean {
  if (viewport.width <= 0 || viewport.height <= 0) return false
  clip.set(position.x, position.y, position.z, 1).applyMatrix4(viewProjection)
  if (clip.w <= 0) return false
  const normalizedX = clip.x / clip.w
  const normalizedY = clip.y / clip.w
  const normalizedZ = clip.z / clip.w
  // Negated so NaN fails too: one comparison per axis rejects non-finite and out-of-view points.
  if (!(Math.abs(normalizedX) <= 1 && Math.abs(normalizedY) <= 1 && Math.abs(normalizedZ) <= 1)) return false
  target.x = viewport.left + (normalizedX + 1) * viewport.width / 2
  target.y = viewport.top + (1 - normalizedY) * viewport.height / 2
  target.depth = clip.w
  return true
}

export function projectSelectedAnchor(position: Vector3, camera: Camera, viewport: Viewport) {
  if (viewport.width <= 0 || viewport.height <= 0) return null
  const clip = new Vector4(position.x, position.y, position.z, 1)
    .applyMatrix4(camera.matrixWorldInverse)
    .applyMatrix4(camera.projectionMatrix)
  let horizontal = clip.x / Math.max(Math.abs(clip.w), 1e-9)
  let vertical = clip.y / Math.max(Math.abs(clip.w), 1e-9)
  if (!Number.isFinite(horizontal) || !Number.isFinite(vertical)) return null
  // Moved along the line from the center, so the edge point keeps the object's direction.
  const extent = Math.max(Math.abs(horizontal), Math.abs(vertical))
  if (extent > 1 || clip.w <= 0) {
    if (extent > 1e-9) {
      horizontal /= extent
      vertical /= extent
    } else vertical = -1
  }
  return {
    x: viewport.left + (horizontal + 1) * viewport.width / 2,
    y: viewport.top + (1 - vertical) * viewport.height / 2,
  }
}

export interface MotionProjectionTarget {
  motionX: number
  motionY: number
  motionScale: number
  motionDepthScale: number
  motionVisible: boolean
}

function motionDepthScale(
  positionFromCamera: Pick<Vector3, 'x' | 'y' | 'z'>,
  velocityInCameraSpace: Pick<Vector3, 'x' | 'y' | 'z'>,
): number {
  const positionLength = Math.hypot(positionFromCamera.x, positionFromCamera.y, positionFromCamera.z)
  const velocityLength = Math.hypot(velocityInCameraSpace.x, velocityInCameraSpace.y, velocityInCameraSpace.z)
  if (!Number.isFinite(positionLength) || !Number.isFinite(velocityLength) || positionLength === 0 || velocityLength === 0) return 0
  const alignment = (
    positionFromCamera.x * velocityInCameraSpace.x +
    positionFromCamera.y * velocityInCameraSpace.y +
    positionFromCamera.z * velocityInCameraSpace.z
  ) / (positionLength * velocityLength)
  return Math.sqrt(Math.max(0, 1 - Math.min(1, Math.abs(alignment)) ** 2))
}

export function projectMotionDirectionInto(
  position: Vector3,
  velocity: Vector3,
  camera: Camera,
  viewport: Viewport,
  clipPoint: Vector4,
  viewPoint: Vector4,
  viewVelocity: Vector4,
  clipTangent: Vector4,
  target: MotionProjectionTarget,
): void {
  target.motionVisible = false
  target.motionScale = 0
  target.motionDepthScale = 0
  const speed = velocity.length()
  if (!Number.isFinite(speed) || speed === 0 || clipPoint.w <= 0) return
  viewPoint.set(position.x, position.y, position.z, 1).applyMatrix4(camera.matrixWorldInverse)
  viewVelocity.set(velocity.x / speed, velocity.y / speed, velocity.z / speed, 0)
    .applyMatrix4(camera.matrixWorldInverse)
  target.motionDepthScale = motionDepthScale(viewPoint, viewVelocity)
  if (target.motionDepthScale < 1e-6) return
  clipTangent.copy(viewVelocity).applyMatrix4(camera.projectionMatrix)
  const horizontal = clipTangent.x - clipPoint.x / clipPoint.w * clipTangent.w
  const vertical = clipTangent.y - clipPoint.y / clipPoint.w * clipTangent.w
  if (Math.hypot(horizontal, vertical) < 1e-6 * clipTangent.length()) return
  const screenX = horizontal / clipPoint.w * viewport.width / 2
  const screenY = -vertical / clipPoint.w * viewport.height / 2
  const length = Math.hypot(screenX, screenY)
  if (!Number.isFinite(length) || length === 0) return
  target.motionX = screenX / length
  target.motionY = screenY / length
  target.motionScale = length
  target.motionVisible = true
}

type GesturePointer = PointerPosition & { pointerId: number; button: number }

/** How long an unmoved touch rests on an object before it opens the object's context menu. */
export const CONTEXT_MENU_HOLD_MS = 500

export class TapGesture {
  private active = new Set<number>()
  private origin: GesturePointer | null = null
  private blocked = false

  begin(pointer: GesturePointer): void {
    if (this.active.size === 0) {
      this.origin = pointer
      this.blocked = pointer.button !== 0
    }
    this.active.add(pointer.pointerId)
    if (this.active.size > 1) this.blocked = true
  }

  /** True while a single unmoved primary pointer is down and could still end as a tap. */
  get pending(): boolean {
    return this.origin !== null && !this.blocked && this.active.size === 1
  }

  move(pointer: GesturePointer): void {
    if (this.origin?.pointerId === pointer.pointerId) {
      const distance = Math.hypot(pointer.clientX - this.origin.clientX, pointer.clientY - this.origin.clientY)
      if (distance > 6) this.blocked = true
    }
  }

  end(pointer: GesturePointer): boolean {
    if (!this.active.has(pointer.pointerId)) return false
    this.move(pointer)
    const tapped = !this.blocked && this.active.size === 1 && this.origin?.pointerId === pointer.pointerId && pointer.button === 0
    this.active.delete(pointer.pointerId)
    if (this.active.size === 0) this.origin = null
    return tapped
  }

  cancel(pointerId: number): void {
    this.active.delete(pointerId)
    this.blocked = true
    if (this.active.size === 0) this.origin = null
  }
}
