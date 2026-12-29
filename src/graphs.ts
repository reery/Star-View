import { Activity, ChartBar, ChartColumn, ChartPie, ChartScatter, ChevronUp, CircleDot, CircleX, ChevronsDownUp, ChevronsUpDown, Cloud, Galaxy, Gauge, Globe, Layers, Moon, Orbit, Rotate3d, RotateCcw, Sun, ZoomIn, ZoomOut, createElement, type IconNode } from 'lucide'
import { Quaternion, Vector3 } from 'three'
import { LIGHT_YEARS_PER_PARSEC, SOLAR_PECULIAR_VELOCITY_KMS, galacticVelocityToWorld, starDisplayColor, type DistanceUnit, type StarColorMode } from './astronomy'
import { COMPACT_OBJECT_TYPES, MOLECULAR_CLOUD_OBJECT_TYPES, NEBULA_OBJECT_TYPES, STAR_CLUSTER_OBJECT_TYPES, STELLAR_OBJECT_TYPES, type Star } from './catalog-model'
import { choiceButtons } from './choice-buttons'
import { significant } from './format'
import { isRetrograde, tripAhead, tripBehind } from './galactic-orbit'
import { player, slider } from './glossary-widget'
import { MAGNITUDE_VISIBILITY_GUIDES } from './magnitude-properties'
import { clamp } from './math'
import { ARMS, armRadius } from './milky-way-arms'
import { luminosityRows, mkPoint, whiteDwarfClassification, whiteDwarfFamilies } from './mk-properties'
import { FILTER_CATEGORIES, filterKeyForObject, type FilterKey } from './object-filter'
import { scientificPlanetValue, superscript } from './planet-value'
import { svgNode } from './spectral-chart'
import { StarCluster } from './star-cluster-icon'
import { spaceSpeed } from './star-paint'
import type { StarSystem } from './star-systems'
import { knownMass } from './stellar-mass'

/** Distances are from the current reference, as in the object list. */
type ObjectTest = (star: Star, distancePc: number) => boolean
interface GraphItem { star: Star; distancePc: number }
/** Clusters with their next `trips`, `years` from now. The others recede behind `highlighted` ones, by ID. */
export interface GraphOrbits { clusters: readonly Star[]; highlighted: ReadonlySet<string>; years: number; trips: number }
interface GraphOptions {
  items: readonly GraphItem[]
  onFilter(test: ObjectTest | null): void
  /** Draws these orbits in the 3D view, without filtering it, or removes them; `frame` flies out to them. */
  onShowOrbits(orbits: GraphOrbits | null, frame?: boolean): void
  sun: Star | undefined
  reference: Star | undefined
  referenceName: string
  systems: ReadonlyMap<string, StarSystem>
  distanceUnit: DistanceUnit
  colorMode: StarColorMode
  /** Keeps the card open while the scene is used, as a globe turning with the scene or orbits shown in it need. */
  lock(): void
}
interface GraphView { items: readonly GraphItem[]; objects: readonly Star[]; stellar: readonly Star[] }
/**
 * `full` is the view before any graph selection, present when other graphs narrow this one; it shows behind the narrowed counts.
 * `chosen` is this graph's own selection. `bins` shifts the histogram bin width by that many steps; positive values give more, narrower bins.
 * `zoom` holds a zoomed scatter plot's range, low and high per axis. `turn` rotates the scene's frame into the direction globe's view and is null for other graphs, `coloring` picks its dot colors
 * and `motionReference` what its motion is relative to. The orbit map turns too; `orbitKind` picks its cluster type and each step of `orbitZoom` halves its width, or doubles it below 0.
 * `orbitClock` moves it ahead in time and sets how far its lines run, and `sceneOrbits` tells whether the 3D view shows its orbits too.
 */
interface GraphContext extends GraphOptions, GraphView {
  full: GraphView | null; chosen: readonly Selection[]; logScale: boolean; bins: number; zoom: readonly number[] | null; turn: Quaternion | null; coloring: GlobeColoring; motionReference: MotionReference
  orbitKind: OrbitKind | null; orbitZoom: number; orbitClock: OrbitClock; sceneOrbits: boolean
}
/**
 * A collapsible graph inside a topic; topics can hold several. `scalable` graphs switch between log and linear axes, `binned` graphs change their bin count.
 * `boxed` graphs select drawn boxes, which their heading zooms into and clears. `globe` graphs select drawn cones; their heading picks dot colors, turns them with the scene and clears them.
 * `short` names the graph in the filter bar when its title changes or carries units.
 */
interface GraphSection { id: string; glossaryTerm?: string; title: string | ((context: GraphContext) => string); short?: string; icon: IconNode; scalable?: boolean; binned?: boolean; boxed?: boolean; globe?: boolean; render(context: GraphContext): Node[] }
interface GraphTopic { id: string; title: string; icon: IconNode; sections: GraphSection[] }
/** A clickable bar, column, box or cone that narrows the view to the objects it counts; ranges hold low and high ends, per axis, or a cone's galactic longitude, latitude and radius. */
interface Selection { key: string; label: string; test: ObjectTest; range?: readonly number[] }
/** A selection without its test, as kept in saved views; open histogram ends are null. */
export interface SavedGraphSelection { section: string; key: string; label: string; range?: readonly (number | null)[] }
/** `full` is the full view's share of the track, with `title` describing it. */
interface BarRow { label: string; value: number; scale: number; text: string; share?: string; color?: string; select?: Selection; full?: number; title?: string }
interface Histogram {
  values: number[]
  /** The full view's values, when other graphs narrow this one; they also set the bins. */
  full?: number[]
  /** Range text for one bin, from its lower and upper edge. */
  label(low: number, high: number): string
  ticks(min: number, max: number): number[]
  tickLabels(ticks: readonly number[]): string[]
  /** Values below this edge join the first bin, such as the Sun's apparent magnitude. */
  floor?: number
  color?(center: number): string
  markers?: { value: number; icon: IconNode; label: string }[]
  /** Tests one bin, from `low` (inclusive) to `high` (exclusive); open ends are infinite. */
  select?(low: number, high: number): ObjectTest
  /** Values are log10 of a quantity whose selections save linear ends, so they survive a scale switch. */
  linearRanges?: boolean
  bins: number
}

const typeLabels = new Map<FilterKey | 'galaxy', string>([...FILTER_CATEGORIES.flatMap((category) => category.subtypes.map(({ key, label }) => [key, label] as const)), ['galaxy', 'Galaxies']])
const spectralGroups = ['O', 'B', 'A', 'F', 'G', 'K', 'M', 'L', 'T', 'Y', 'D'] as const
const multiplicityLabels = ['Single', 'Binary', 'Triple', 'Quadruple', '5+ components']
const svg = (icon: IconNode, size = 20) => createElement(icon, { width: size, height: size, 'stroke-width': 1.7, 'aria-hidden': 'true' })
/** Values too large or small to read in full, such as magnetic fields, use powers of ten. */
const number = (value: number) => (value && (Math.abs(value) >= 1e9 || Math.abs(value) < 1e-4) ? scientificPlanetValue(value, 3) : significant(value)).replace('-', '−')
const isStellar = (star: Pick<Star, 'type'>) => STELLAR_OBJECT_TYPES.includes(star.type as never)
const selections = new WeakMap<Element, Selection>()
// Histogram columns and scatter plots rebuild a saved range, whose bins may differ once restored, with its key and label.
const rangeSelections = new WeakMap<Element, (...ends: number[]) => Selection>()
// Scatter plots turn a dragged box, in fractions of the plot from its top left, into a selection.
const brushes = new WeakMap<Element, (x0: number, y0: number, x1: number, y1: number) => Selection>()
// Histograms widen their columns `scale` times and show them from `start`, a fraction of the full range; the axis follows the shown part.
const columnZooms = new WeakMap<Element, (scale: number, start: number) => void>()
type GlobeColoring = 'plain' | 'temperature' | 'velocity'
/** Motion relative to the reference, or to the local standard of rest: the average motion of the stars around the Sun. */
type MotionReference = 'reference' | 'lsr'
/** A cone of motion directions, `radius` degrees around a unit `axis` in the scene's frame. */
interface Cone { key: string; label: string; axis: Vector3; radius: number }
/** A direction globe redraws in place while it turns or a cone changes, and turns a drawn cone into a selection. The orbit map turns alike but has no cones. */
interface Globe { turn: Quaternion; cones: readonly Cone[]; draw(turn: Quaternion, cones: readonly Cone[]): void; select?(axis: Vector3, radius: number): Selection }
const globes = new WeakMap<Element, Globe>()

function groupBy<K>(objects: readonly Star[], key: (star: Star) => K | null): Map<K, Star[]> {
  const groups = new Map<K, Star[]>()
  for (const object of objects) {
    const value = key(object)
    if (value === null) continue
    const members = groups.get(value)
    if (members) members.push(object)
    else groups.set(value, [object])
  }
  return groups
}

/** The median-temperature member gives a group its typical scene color. */
function typicalMember(members: readonly Star[]): Star {
  const ranked = members.filter((member) => member.temperature_k !== null).sort((a, b) => a.temperature_k! - b.temperature_k!)
  return ranked[ranked.length >> 1] ?? members[0]!
}
const typicalColor = (members: readonly Star[], colorMode: StarColorMode) => starDisplayColor(typicalMember(members), colorMode).getStyle()
// Below about 2,000 K the scene switches to brown-dwarf colors.
const temperatureColor = (temperature_k: number, colorMode: StarColorMode) =>
  starDisplayColor({ type: temperature_k < 2000 ? 'brown_dwarf' : 'star', temperature_k, spectral_type: null }, colorMode).getStyle()

/** Thousands of dots share a few dozen temperature colors. */
function temperatureShades(colorMode: StarColorMode): (temperature_k: number) => string {
  const shades = new Map<number, string>()
  return (temperature_k) => {
    const step = Math.round(Math.log10(temperature_k) * 50)
    if (!shades.has(step)) shades.set(step, temperatureColor(10 ** (step / 50), colorMode))
    return shades.get(step)!
  }
}

/** Groups the view, and the full view when other graphs narrow it; rows and colors follow the full view, so they stay put. */
function groupBoth<K>(context: GraphContext, list: (view: GraphView) => readonly Star[], key: (star: Star) => K | null) {
  const size = (groups: Map<K, Star[]>) => [...groups.values()].reduce((sum, members) => sum + members.length, 0)
  const groups = groupBy(list(context), key)
  const full = context.full ? groupBy(list(context.full), key) : groups
  const total = size(groups)
  return {
    groups, full, total, fullTotal: context.full ? size(full) : undefined, missing: list(context).length - total,
    tally: (group: K) => ({ count: groups.get(group)?.length ?? 0, full: full.get(group)!.length }),
    color: (group: K) => typicalColor(full.get(group)!, context.colorMode),
  }
}

/** The Sun counts as a star. */
function objectType(star: Pick<Star, 'id' | 'type'>): FilterKey | 'galaxy' {
  const key = filterKeyForObject(star)
  return key === 'sun' ? 'star' : key
}

/** Counts objects per filter type, largest first. */
export function objectTypeCensus(objects: readonly Star[]) {
  return [...groupBy(objects, objectType)].map(([type, members]) => ({ type, label: typeLabels.get(type)!, count: members.length, typical: typicalMember(members) }))
    .sort((a, b) => b.count - a.count)
}

/** Harvard class letter; white dwarfs form the D class. Subdwarf and Am (k…h…m…) prefixes are skipped. */
export function spectralGroup(star: Pick<Star, 'type' | 'spectral_type'>): typeof spectralGroups[number] | null {
  if (star.type === 'white_dwarf') return 'D'
  if (!isStellar(star)) return null
  return (star.spectral_type?.trim().match(/^(?:e?sd|usd|d|k)?([OBAFGKMLTY])/)?.[1] as typeof spectralGroups[number] | undefined) ?? null
}

/** Ranges such as IV–V count with their first class; Iab and plain I join Ib. */
function luminosityGroup(star: Star): string | null {
  if (star.type !== 'star') return null
  const luminosityClass = mkPoint(star)?.luminosityClass.split('–')[0]
  return luminosityClass === 'Iab' || luminosityClass === 'I' ? 'Ib' : luminosityClass ?? null
}

/** A system counts with all its known components, capped at five. */
const multiplicity = (star: Star, systems: ReadonlyMap<string, StarSystem>) => Math.min(systems.get(star.id)?.components.length ?? 1, 5) - 1
const spectralLabel = (group: string) => group === 'D' ? 'D · white dwarfs' : group

/** Rounds up to 1, 2 or 5 × 10ⁿ so a range splits into at most `count` steps. */
function niceStep(range: number, count: number): number {
  const raw = Math.max(range, 1e-9) / count
  const power = 10 ** Math.floor(Math.log10(raw))
  return [1, 2, 5, 10].map((factor) => factor * power).find((step) => step >= raw)!
}

const stepFactors = [1, 1.5, 2, 3, 5, 7.5]
/** Moves a 1, 2 or 5 × 10ⁿ step by `count` places along 1, 1.5, 2, 3, 5 and 7.5 × 10ⁿ; positive counts make it smaller. */
function shiftStep(step: number, count: number): number {
  const power = Math.floor(Math.log10(step) + 1e-9)
  const place = 6 * power + stepFactors.indexOf(Math.round(step / 10 ** power)) - count
  return stepFactors[place - 6 * Math.floor(place / 6)]! * 10 ** Math.floor(place / 6)
}

const linearTicks = (min: number, max: number) => {
  const step = niceStep(max - min, 4)
  return Array.from({ length: Math.floor(max / step) - Math.ceil(min / step) + 1 }, (_, index) => (Math.ceil(min / step) + index) * step)
}
/** Decades, with 3× steps when fewer than three decades fit and finer ones when that leaves a single tick; wider axes keep about six decades, at multiples of the step, so labels stay legible. */
const logTicks = (min: number, max: number) => {
  const decades = Array.from({ length: Math.floor(max) - Math.floor(min) + 1 }, (_, index) => Math.floor(min) + index)
  const inside = (tick: number) => tick >= min - 1e-9 && tick <= max + 1e-9
  const shown = decades.filter(inside)
  if (shown.length < 3) {
    const steps = (factors: readonly number[]) => decades.flatMap((decade) => factors.map((factor) => decade + Math.log10(factor))).filter(inside)
    const thirds = steps([1, 3])
    return thirds.length > 1 ? thirds : steps([1, 2, 3, 5])
  }
  const every = Math.ceil(shown.length / 6)
  return shown.filter((decade) => decade % every === 0)
}
const linearTickLabels = (ticks: readonly number[]) => ticks.map(number)

/** Labels log ticks; an axis reaching beyond 0.01 to 10⁴ switches to powers of ten throughout, so its labels stay narrow. */
const logTickLabels = (ticks: readonly number[]) => ticks.some((tick) => tick < -2 || tick >= 5)
  ? ticks.map((tick) => {
    const decade = Math.floor(tick + 1e-9), factor = Math.round(10 ** (tick - decade))
    return `${factor > 1 ? `${factor}×` : ''}10${superscript(decade)}`
  })
  : ticks.map((tick) => number(10 ** tick))
const LINEAR_AXIS = { ticks: linearTicks, tickLabels: linearTickLabels }
const LOG_AXIS = { ticks: logTicks, tickLabels: logTickLabels }
/** Centers an axis label on its tick, `at` a fraction of the axis; near an end it aligns with the end, to stay inside the card. */
const tickShift = (at: number, edge = 0.05) => `translateX(${at <= edge ? 0 : at >= 1 - edge ? -100 : -50}%)`

const countText = (count: number) => `${count.toLocaleString('en-US')} ${count === 1 ? 'object' : 'objects'}`
const hint = (text: string) => Object.assign(document.createElement('p'), { className: 'filter-hint', textContent: text })
const missingText = (count: number, text: string) => count ? [`${countText(count)} without ${text}.`] : []
const missingNote = (count: number, text: string): Node[] => missingText(count, text).map(hint)

/** A bar or column becomes a toggle button when it can narrow the view. */
function selectable<K extends keyof HTMLElementTagNameMap>(tag: K, select: Selection | undefined): HTMLElementTagNameMap[K] | HTMLButtonElement {
  if (!select) return document.createElement(tag)
  const button = document.createElement('button')
  button.type = 'button'
  button.dataset.select = select.key
  button.setAttribute('aria-pressed', 'false')
  selections.set(button, select)
  return button
}

function bars(rows: readonly BarRow[]): Node[] {
  return rows.map(({ label, value, scale, text, share, color, select, full, title }) => {
    const row = selectable('div', select)
    row.classList.add('graph-bar-row')
    if (title) row.title = title
    const name = document.createElement('span')
    name.textContent = label
    name.title = label
    const track = document.createElement('span')
    track.className = 'mass-ratio-track'
    track.setAttribute('aria-hidden', 'true')
    const fill = document.createElement('span')
    fill.className = 'planet-ratio-fill'
    fill.style.width = `${scale ? value / scale * 100 : 0}%`
    if (color) fill.style.background = color
    if (full !== undefined) {
      const fullFill = document.createElement('span')
      fullFill.className = 'graph-bar-full'
      fullFill.style.width = `${full * 100}%`
      track.append(fullFill)
    }
    track.append(fill)
    const valueText = document.createElement('span')
    valueText.className = 'graph-bar-value'
    valueText.append(text)
    if (share) valueText.append(' ', Object.assign(document.createElement('small'), { textContent: share }))
    row.append(name, track, valueText)
    return row
  })
}

const percent = (count: number, total: number) => `${significant(total ? count / total * 100 : 0, 2)}%`
const share = (count: number, total: number) => total ? count / total : 0
const fullTitle = (text: string, count: number, total: number) => `Full view: ${text} · ${percent(count, total)}`

/**
 * Counted groups as bars scaled to the largest share. A `fullTotal` marks a view narrowed by other graphs,
 * whose full-view shares show behind, so a group's rise or fall reads at any selection size.
 */
function countBars(groups: readonly { label: string; count: number; full?: number; color?: string; select?: Selection }[], total: number, fullTotal?: number): Node[] {
  const scale = Math.max(...groups.map(({ count, full = 0 }) => Math.max(share(count, total), fullTotal ? share(full, fullTotal) : 0)))
  return bars(groups.map(({ label, count, full = 0, color, select }) => ({
    label, value: share(count, total), scale, text: count.toLocaleString('en-US'), share: percent(count, total), color, select: count ? select : undefined,
    ...(fullTotal !== undefined && { full: scale ? share(full, fullTotal) / scale : 0, title: fullTitle(full.toLocaleString('en-US'), full, fullTotal) }),
  })))
}

function histogram({ values, full, label, ticks, tickLabels, floor = -Infinity, color, markers = [], select, linearRanges, bins: binShift }: Histogram): HTMLElement {
  // Bins span the full view, so they stay put while other graphs narrow this one.
  const clamped = (full ?? values).map((value) => Math.max(value, floor))
  const low = Math.min(...clamped), high = Math.max(...clamped)
  // Aim for about 40 equal bins by default; a single value still gets one.
  const step = shiftStep(niceStep(high - low, 40), binShift)
  const min = Math.floor(low / step) * step
  const bins = Math.max(1, Math.ceil((high - min) / step - 1e-9))
  const max = min + bins * step
  const binCounts = (list: readonly number[]) => {
    const counts = new Array<number>(bins).fill(0)
    for (const value of list) counts[Math.min(bins - 1, Math.floor((Math.max(value, floor) - min) / step + 1e-9))]!++
    return counts
  }
  const counts = binCounts(values), fullCounts = full && binCounts(full)
  // Heights are shares of each population, so a narrowed view compares with the full one at any size.
  const peak = Math.max(...counts.map((count) => share(count, values.length)), ...(fullCounts ?? []).map((count) => share(count, full!.length)))
  const belowFloor = (full ?? values).some((value) => value < floor)
  const position = (value: number) => `${(value - min) / (max - min) * 100}%`

  const chart = document.createElement('div')
  chart.className = 'graph-histogram'
  const columns = document.createElement('div')
  columns.className = 'graph-columns'
  // A range open below is the first bin, keyed and labeled like it.
  if (select) rangeSelections.set(columns, (low, high) => {
    const [start, end] = linearRanges ? [low, high].map((value) => value! > 0 ? Math.log10(value!) : -Infinity) as [number, number] : [low!, high!]
    const binLow = Number.isFinite(start) ? start : min
    const rangeLabel = label(Number.isFinite(start) || !belowFloor ? binLow : -Infinity, Number.isFinite(end) ? end : binLow + step)
    return { key: binLow.toPrecision(12), label: rangeLabel, test: select(start, end), range: [low!, high!] }
  })
  columns.append(...counts.map((count, index) => {
    const binLow = min + index * step
    const range = label(index === 0 && belowFloor ? -Infinity : binLow, binLow + step)
    // Empty bins have nothing to show, and the outer bins also hold values on their open side.
    const binRange = [index === 0 ? -Infinity : binLow, index === bins - 1 ? Infinity : binLow + step] as const
    const bin = selectable('span', select && count ? { key: binLow.toPrecision(12), label: range, test: select(...binRange), range: linearRanges ? binRange.map((end) => 10 ** end) as [number, number] : binRange } : undefined)
    bin.classList.add('graph-bin')
    bin.dataset.range = range
    bin.dataset.count = fullCounts ? `${count.toLocaleString('en-US')} of ${countText(fullCounts[index]!)}` : countText(count)
    bin.setAttribute('aria-label', `${range} · ${bin.dataset.count}`)
    if (fullCounts) {
      const fullFill = document.createElement('b')
      fullFill.style.height = `${share(fullCounts[index]!, full!.length) / peak * 100}%`
      bin.append(fullFill)
    }
    const fill = document.createElement('i')
    fill.style.height = `${share(count, values.length) / peak * 100}%`
    if (color) fill.style.background = color(binLow + step / 2)
    bin.append(fill)
    return bin
  }), ...markers.filter(({ value }) => value >= min && value <= max).map(({ value, icon, label: markerLabel }) => {
    const marker = document.createElement('span')
    marker.className = 'graph-marker'
    marker.style.left = position(value)
    marker.title = markerLabel
    marker.append(svg(icon, 12), document.createElement('i'))
    return marker
  }))
  const axis = document.createElement('div')
  axis.className = 'graph-axis'
  axis.setAttribute('aria-hidden', 'true')
  const columnsView = document.createElement('div')
  columnsView.className = 'graph-columns-view'
  columnsView.append(columns)
  // One shared tooltip follows the hovered or focused column.
  const tooltip = document.createElement('span')
  tooltip.className = 'tooltip mass-metric-tooltip constellation-tooltip'
  tooltip.setAttribute('aria-hidden', 'true')
  const tooltipRange = document.createElement('strong'), tooltipCount = document.createElement('span')
  tooltip.append(tooltipRange, tooltipCount)
  const showTooltip = (event: Event) => {
    const bin = event.target instanceof Element ? event.target.closest<HTMLElement>('.graph-bin') : null
    if (!bin) return
    tooltipRange.textContent = bin.dataset.range!
    tooltipCount.textContent = bin.dataset.count!
    tooltip.classList.add('is-visible')
    // The tooltip sits above the taller of the column and its full-view shadow.
    const chartBounds = chart.getBoundingClientRect(), fillBounds = [...bin.children].map((fill) => fill.getBoundingClientRect())
    const center = fillBounds[0]!.left + fillBounds[0]!.width / 2 - chartBounds.left
    const left = clamp(center - tooltip.offsetWidth / 2, 0, chartBounds.width - tooltip.offsetWidth)
    tooltip.style.left = `${left}px`
    tooltip.style.top = `${Math.min(...fillBounds.map(({ top }) => top)) - chartBounds.top - 8}px`
    tooltip.style.setProperty('--constellation-tooltip-arrow', `${clamp(center - left - 4, 10, tooltip.offsetWidth - 18)}px`)
  }
  const hideTooltip = () => tooltip.classList.remove('is-visible')
  const zoom = (scale: number, start: number) => {
    hideTooltip()
    columns.style.width = scale > 1 ? `${scale * 100}%` : ''
    columns.style.transform = start ? `translateX(${-start * 100}%)` : ''
    const low = min + start * (max - min), high = low + (max - min) / scale
    const tickValues = ticks(low, high), labels = tickLabels(tickValues)
    // Keep the outermost labels inside the card; zoomed, ticks near an edge align with it too.
    const edge = scale > 1 ? 0.1 : 0
    axis.replaceChildren(...tickValues.map((value, index) => {
      const label = document.createElement('span'), at = (value - low) / (high - low)
      label.textContent = labels[index]!
      label.style.left = `${at * 100}%`
      label.style.transform = tickShift(at, edge)
      return label
    }))
  }
  zoom(1, 0)
  columnZooms.set(columnsView, zoom)
  columns.addEventListener('pointerover', showTooltip)
  columns.addEventListener('pointerleave', hideTooltip)
  columns.addEventListener('focusin', showTooltip)
  columns.addEventListener('focusout', hideTooltip)
  columns.addEventListener('click', hideTooltip)
  chart.append(columnsView, axis, tooltip)
  return chart
}

const landmark = (icon: IconNode, label: string) => (value: number | null | undefined) => typeof value === 'number' && Number.isFinite(value) ? [{ value, icon, label }] : []
const sunMarker = landmark(Sun, 'Sun')
const inRange = (value: number | null | undefined, low: number, high: number) => typeof value === 'number' && Number.isFinite(value) && value >= low && value < high
const finite = (values: readonly (number | null | undefined)[]) => values.filter((value): value is number => typeof value === 'number' && Number.isFinite(value))

function objectTypeBars({ objects, full, colorMode }: GraphContext): Node[] {
  const counts = full && groupBy(objects, objectType)
  return countBars(objectTypeCensus(full?.objects ?? objects).map(({ type, label, count, typical }) => ({
    label, count: counts ? counts.get(type)?.length ?? 0 : count, full: count, color: starDisplayColor(typical, colorMode).getStyle(),
    select: { key: type, label, test: (star) => objectType(star) === type },
  })), objects.length, full?.objects.length)
}

function spectralClassBars(context: GraphContext): Node[] {
  const { full, total, fullTotal, missing, tally, color } = groupBoth(context, ({ stellar }) => stellar, spectralGroup)
  return [
    ...countBars(spectralGroups.filter((group) => full.has(group)).map((group) => ({
      label: spectralLabel(group), ...tally(group), color: color(group),
      select: { key: group, label: group, test: (star) => spectralGroup(star) === group },
    })), total, fullTotal),
    ...missingNote(missing, 'a spectral class'),
  ]
}

const unitScale = (unit: DistanceUnit) => unit === 'ly' ? LIGHT_YEARS_PER_PARSEC : 1
function distanceHistogram({ items, full, distanceUnit, referenceName, logScale, bins }: GraphContext, member: (star: Star) => boolean = () => true): Node[] {
  const scale = unitScale(distanceUnit)
  if (logScale) {
    // The reference object and anything within 1 unit join the first bin.
    const value = (distancePc: number) => distancePc > 0 ? Math.log10(distancePc * scale) : -Infinity
    return [histogram({
      values: items.map(({ distancePc }) => value(distancePc)), full: full?.items.map(({ distancePc }) => value(distancePc)), floor: 0, linearRanges: true, bins,
      label: (low, high) => `${low === -Infinity ? 'Within' : `${number(10 ** low)} to`} ${number(10 ** high)} ${distanceUnit} ${low === -Infinity ? 'of' : 'from'} ${referenceName}`,
      ...LOG_AXIS,
      select: (low, high) => (star, distancePc) => member(star) && value(distancePc) >= low && value(distancePc) < high,
    })]
  }
  return [histogram({
    values: items.map(({ distancePc }) => distancePc * scale), full: full?.items.map(({ distancePc }) => distancePc * scale), bins,
    label: linearRange(`${distanceUnit} from ${referenceName}`),
    ...LINEAR_AXIS,
    select: (low, high) => (star, distancePc) => member(star) && inRange(distancePc * scale, low, high),
  })]
}

// The local standard of rest moves opposite to the Sun's motion relative to it.
const LSR_VELOCITY = { vx_kms: -SOLAR_PECULIAR_VELOCITY_KMS.vx_kms, vy_kms: -SOLAR_PECULIAR_VELOCITY_KMS.vy_kms, vz_kms: -SOLAR_PECULIAR_VELOCITY_KMS.vz_kms }
/**
 * Velocity in km/s along the galactic axes, relative to the reference or to the local standard of rest (`lsr`), the average motion of the stars
 * around the Sun. It needs a full space motion, and relative to the reference that of the reference too.
 */
function relativeVelocity(star: Star, reference: Star, frame: MotionReference): readonly [number, number, number] | null {
  if (!moving(star) || (frame === 'reference' && !moving(reference))) return null
  const origin = frame === 'lsr' ? LSR_VELOCITY : reference
  return [star.vx_kms! - origin.vx_kms!, star.vy_kms! - origin.vy_kms!, star.vz_kms! - origin.vz_kms!]
}

/** Line-of-sight velocity in km/s away from the reference, negative while approaching, measured relative to the reference or to the local standard of rest. */
export function radialVelocity(star: Star, reference: Star, frame: MotionReference = 'reference'): number | null {
  const dx = star.x_pc - reference.x_pc, dy = star.y_pc - reference.y_pc, dz = star.z_pc - reference.z_pc
  const distance = Math.hypot(dx, dy, dz), velocity = relativeVelocity(star, reference, frame)
  return distance && velocity ? (dx * velocity[0] + dy * velocity[1] + dz * velocity[2]) / distance : null
}

const motionLabels = ['Approaching', 'Receding'] as const
const moving = (star: Star) => star.vx_kms !== null && star.vy_kms !== null && star.vz_kms !== null
// A selection keeps the reference it was made from, so moving the origin does not change what it holds.
function motionBars(context: GraphContext): Node[] {
  const { stellar, reference } = context
  if (!reference) return []
  if (!moving(reference)) return [hint(`${reference.name} has no full space motion.`)]
  const motion = (star: Star) => {
    const velocity = radialVelocity(star, reference)
    return velocity === null ? null : motionLabels[velocity < 0 ? 0 : 1]
  }
  const { full, total, fullTotal, tally } = groupBoth(context, ({ stellar }) => stellar, motion)
  return [
    ...countBars(motionLabels.filter((label) => full.has(label)).map((label) => ({
      label, ...tally(label),
      select: { key: `${label} ${reference.id}`, label: `${label} ${reference.name}`, test: (star: Star) => isStellar(star) && motion(star) === label },
    })), total, fullTotal),
    ...missingNote(stellar.filter((star) => !moving(star)).length, 'a full space motion'),
  ]
}

// The reference itself has no line of sight, so it is left out rather than counted as missing.
function radialVelocityHistogram(context: GraphContext): Node[] {
  const { reference, referenceName, full } = context
  if (!reference) return []
  if (!moving(reference)) return [hint(`${reference.name} has no full space motion.`)]
  const others = ({ stellar }: GraphView) => stellar.filter((star) => star.id !== reference.id)
  return propertyHistogram({ ...context, stellar: others(context), full: full && { ...full, stellar: others(full) } },
    (star) => radialVelocity(star, reference), 'a full space motion', {
      label: linearRange(`km/s relative to ${referenceName}`), ...LINEAR_AXIS,
      note: `Negative: moving toward ${referenceName}, positive: moving away`,
    })
}

// Measured from the local standard of rest, so a star keeps its speed as it passes the Sun.
function spaceSpeedHistogram(context: GraphContext): Node[] {
  // A log axis, as in the paint, keeps the few runaway pulsars from flattening the disk stars into one bar.
  return propertyHistogram(context, (star) => logValue(spaceSpeed(star)), 'a full space motion', {
    label: logRange('km/s'), ...LOG_AXIS, markers: sunMarker(logValue(context.sun && spaceSpeed(context.sun))),
    note: 'Relative to the local standard of rest, the average motion of the stars around the Sun',
  })
}

const RADIANS = Math.PI / 180
/** Motion relative to the reference or the local standard of rest as a unit vector in the scene's frame; the reference has none relative to itself. */
export function motionDirection(star: Star, reference: Star, frame: MotionReference = 'reference'): Vector3 | null {
  const velocity = frame === 'reference' && star.id === reference.id ? null : relativeVelocity(star, reference, frame)
  return velocity && galacticVelocityToWorld({ vx_kms: velocity[0], vy_kms: velocity[1], vz_kms: velocity[2] })?.normalize() || null
}
const galacticDirection = (l: number, b: number) =>
  galacticVelocityToWorld({ vx_kms: Math.cos(b * RADIANS) * Math.cos(l * RADIANS), vy_kms: Math.cos(b * RADIANS) * Math.sin(l * RADIANS), vz_kms: Math.sin(b * RADIANS) })!
/** Galactic longitude and latitude in degrees of a unit vector in the scene's frame. */
const galacticAngles = ({ x, y, z }: Vector3) => [(Math.atan2(-z, x) / RADIANS + 360) % 360, Math.asin(clamp(y, -1, 1)) / RADIANS] as const

/**
 * Objects of any type moving within `radius` degrees of galactic longitude `l` and latitude `b`, relative to the reference it was drawn for or to the
 * local standard of rest; whole degrees keep the label exact. A fourth range value marks the local standard of rest.
 */
export function coneSelection(l: number, b: number, radius: number, reference: Star, frame: MotionReference = 'reference'): Selection {
  const lon = Math.round(l) % 360, lat = Math.round(b), size = clamp(Math.round(radius), 1, 90)
  const axis = galacticDirection(lon, lat), limit = Math.cos(size * RADIANS), lsr = frame === 'lsr'
  return {
    key: `${lon} ${lat} ${size} ${lsr ? 'lsr' : reference.id}`, label: `${size}° around l ${lon}°, b ${number(lat)}°${lsr ? ' relative to nearby stars' : ''}`,
    range: lsr ? [lon, lat, size, 1] : [lon, lat, size],
    test: (star) => (motionDirection(star, reference, frame)?.dot(axis) ?? -1) >= limit,
  }
}

// The globe spans 0 to 1,000 units, like the HR diagram, leaving room around it for the axis arrows.
const GLOBE_RADIUS = 360
const globeX = (view: Vector3) => (500 + GLOBE_RADIUS * view.x).toFixed(1), globeY = (view: Vector3) => (500 - GLOBE_RADIUS * view.y).toFixed(1)
/**
 * Directions that stick out of the globe as arrows, ending this many globe radii from its center. The Sun's is its motion relative to nearby stars;
 * its icon, explained below the globe, marks where the arrow leaves the globe, clear of the labels outside the tips.
 */
const globeAxes: readonly { text: string; icon?: IconNode; direction: Vector3 }[] = [
  { text: 'Galactic center', direction: galacticDirection(0, 0) }, { text: 'Galactic north', direction: galacticDirection(0, 90) },
  { text: 'Sun’s motion', icon: Sun, direction: galacticVelocityToWorld(SOLAR_PECULIAR_VELOCITY_KMS)!.normalize() },
]
const AXIS_LENGTH = 1.3

/** An arrow along `direction` in the globe's view, from `from` globe radii out; the part behind the globe is `far`, and a label sits outside its tip. */
function axisArrow(direction: Vector3, from = 1) {
  const spread = Math.hypot(direction.x, direction.y)
  const at = (scale: number) => [500 + GLOBE_RADIUS * scale * direction.x, 500 - GLOBE_RADIUS * scale * direction.y] as const
  const segment = (from: number, to: number) => `M${at(from).map((value) => value.toFixed(1)).join(' ')}L${at(to).map((value) => value.toFixed(1)).join(' ')}`
  // Screen direction of the arrow; one pointing at the viewer has none and no head.
  const [ux, uy] = spread > 0.05 ? [direction.x / spread, -direction.y / spread] : [0, 0]
  const [tx, ty] = at(AXIS_LENGTH)
  const head = ux || uy ? `M${(tx - 16 * ux - 9 * uy).toFixed(1)} ${(ty - 16 * uy + 9 * ux).toFixed(1)}L${tx.toFixed(1)} ${ty.toFixed(1)}L${(tx - 16 * ux + 9 * uy).toFixed(1)} ${(ty - 16 * uy - 9 * ux).toFixed(1)}` : ''
  // Behind the globe, the arrow is hidden until it leaves the disc.
  const split = direction.z < 0 ? clamp(1 / spread, from, AXIS_LENGTH) : from
  return {
    far: `${split > from ? segment(from, split) : ''}${split >= AXIS_LENGTH ? head : ''}`,
    near: split < AXIS_LENGTH ? `${segment(split, AXIS_LENGTH)}${head}` : '',
    hidden: split >= AXIS_LENGTH, behind: direction.z < 0, base: at(1), tip: [tx, ty] as const, outward: [ux, uy] as const,
  }
}

/** A circle `radius` degrees around `axis` in the globe's view, from a point on its near side when it has one. */
function sphereCircle(axis: Vector3, radius: number, turn: Quaternion): Vector3[] {
  const center = axis.clone().applyQuaternion(turn)
  // The two in-plane directions start from one across the screen, so the circle is the same however its axis turns about the view.
  const across = new Vector3(0, 0, 1).cross(center)
  if (across.lengthSq() < 1e-12) across.set(1, 0, 0)
  else across.normalize()
  const along = center.clone().cross(across)
  const cos = Math.cos(radius * RADIANS), sin = Math.sin(radius * RADIANS)
  return Array.from({ length: 97 }, (_, index) => center.clone().multiplyScalar(cos)
    .addScaledVector(across, Math.cos(index / 96 * 2 * Math.PI) * sin).addScaledVector(along, Math.sin(index / 96 * 2 * Math.PI) * sin))
}
/** Path data for a circle's runs on the far or near side of the globe. */
function sideRuns(points: readonly Vector3[], near: boolean): string {
  let d = '', open = false
  for (const point of points) {
    const shown = point.z >= 0 === near
    if (shown) d += `${open ? 'L' : 'M'}${globeX(point)} ${globeY(point)}`
    open = shown
  }
  return d
}

/** A dot color key: a short bar with its ticks below, at fractions along it, and gray for objects without a value. */
function colorKey(title: string, color: (fraction: number) => string, ticks: readonly { at: number; label: string }[], missing?: string): HTMLElement {
  const key = document.createElement('div')
  key.className = 'graph-color-key'
  const bar = document.createElement('i')
  bar.style.background = `linear-gradient(90deg, ${Array.from({ length: 11 }, (_, index) => `${color(index / 10)} ${index * 10}%`).join(', ')})`
  const axis = document.createElement('div')
  axis.className = 'graph-axis'
  axis.append(...ticks.map(({ at, label }) => {
    const tick = Object.assign(document.createElement('span'), { textContent: label })
    tick.style.left = `${at * 100}%`
    tick.style.transform = tickShift(at)
    return tick
  }))
  key.append(Object.assign(document.createElement('span'), { textContent: title }), bar, axis)
  if (missing) key.append(Object.assign(document.createElement('b'), { textContent: missing }))
  return key
}

/**
 * Blue while approaching, gray at rest and yellow while receding, by a signed share of the scale between −1 and 1. Lightness rises throughout, so the
 * scale also reads in lightness alone; blue against yellow survives color vision deficiencies and, unlike red against blue, doesn't shimmer between neighbors.
 */
const VELOCITY_STOPS = [[0.3, 0.45, 0.95], [0.6, 0.6, 0.62], [0.98, 0.84, 0.3]] as const
const velocityColor = (signed: number) => {
  const rest = VELOCITY_STOPS[1], end = VELOCITY_STOPS[signed < 0 ? 0 : 2]
  return `rgb(${rest.map((channel, index) => Math.round((channel + (end[index]! - channel) * Math.abs(signed)) * 255)).join(' ')})`
}

/** The button that removes a drawn box or cone, and the handle that resizes it. */
function selectionHandles(label: string): [HTMLButtonElement, HTMLElement] {
  const remove = Object.assign(document.createElement('button'), { type: 'button' as const, className: 'graph-brush-remove', title: `Remove ${label}` })
  remove.setAttribute('aria-label', `Remove ${label}`)
  remove.append(svg(CircleX, 16))
  return [remove, Object.assign(document.createElement('span'), { className: 'graph-brush-resize', title: 'Drag to resize' })]
}

/**
 * Each object's direction of motion relative to the reference as a dot on a globe: the near side moves toward the viewer and the far side,
 * seen through the globe, away. The globe can turn with the scene until dragged; a click adds a cone of directions, which moves and resizes like a box.
 */
function directionGlobe(context: GraphContext): Node[] {
  const { reference, referenceName, objects, full, chosen, colorMode, turn, coloring, motionReference } = context
  if (!reference || !turn) return []
  const lsr = motionReference === 'lsr'
  if (!lsr && !moving(reference)) return [hint(`${reference.name} has no full space motion.`)]
  const plotted = (list: readonly Star[]) => list.flatMap((star) => {
    const direction = motionDirection(star, reference, motionReference)
    return direction ? [{ star, direction }] : []
  })
  // Every object with a full space motion shows, whatever its type.
  const shown = plotted(objects), all = full ? plotted(full.objects) : shown
  // The reference has no motion relative to itself, so it counts as missing only relative to nearby stars.
  const missing = missingText(objects.filter((star) => lsr || star.id !== reference.id).length - shown.length, 'a full space motion')
  if (!all.length) return missing.map(hint)
  // Dots share one color, follow temperature as in the HR diagram, with gray for objects without one, or follow radial velocity relative
  // to the reference, on a scale that ends at a round speed most objects stay below.
  const velocities = new Map(coloring === 'velocity' ? all.map(({ star }) => [star, radialVelocity(star, reference, motionReference) ?? 0]) : [])
  const speeds = [...velocities.values()].map(Math.abs).sort((a, b) => a - b)
  const limit = niceStep(speeds[Math.floor(speeds.length * 0.9)] ?? 1, 1)
  const temperatures = coloring === 'temperature' ? finite(all.map(({ star }) => logValue(star.temperature_k))) : []
  const shade = temperatureShades(colorMode)
  const color = coloring === 'plain' ? () => 'plain' : coloring === 'velocity'
    ? (star: Star) => velocityColor(Math.round(clamp(velocities.get(star)! / limit, -1, 1) * 10) / 10)
    : (star: Star) => star.temperature_k ? shade(star.temperature_k) : 'none'
  // Dots outside this graph's own cones recede, like unselected bars; layers draw the full view, then those outside, then those inside.
  const dots = [
    ...full ? all.map(({ direction }) => ({ direction, layer: 0, color: '' })) : [],
    ...shown.map(({ star, direction }) => ({ direction, layer: !chosen.length || chosen.some(({ test }) => test(star, 0)) ? 2 : 1, color: color(star) })),
  ]
  const north = galacticDirection(0, 90)
  const plot = document.createElement('div')
  plot.className = 'graph-plot graph-globe'
  plot.title = 'Drag to turn, click to add a cone'
  const chart = svgNode('svg', { viewBox: '0 0 1000 1000', role: 'img', 'aria-label': `${countText(shown.length)} by direction of motion` })
  const view = new Vector3()
  const line = (d: string, className: string) => svgNode('path', { d, class: className })
  const disc = svgNode('circle', { cx: 500, cy: 500, r: GLOBE_RADIUS, class: 'graph-globe-disc' })
  // The dots, the equator and the landmark arrows change only when the globe turns, so dragging a cone redraws just the cones.
  let turned: { turn: Quaternion; far: Node[]; near: Node[]; labels: HTMLElement[] } | undefined
  const drawTurn = (next: Quaternion) => {
    // One path per side, layer and color keeps thousands of dots cheap to redraw while the globe turns.
    const paths = Array.from({ length: 6 }, () => new Map<string, string>())
    for (const { direction, layer, color } of dots) {
      view.copy(direction).applyQuaternion(next)
      const side = paths[(view.z >= 0 ? 3 : 0) + layer]!
      side.set(color, `${side.get(color) ?? ''}M${globeX(view)} ${globeY(view)}h0`)
    }
    const layers = (offset: number) => ['graph-dots-full', 'graph-dots-muted', 'graph-dots'].map((className, layer) => {
      const group = svgNode('g', { class: className })
      group.append(...[...paths[offset + layer]!].map(([key, d]) => svgNode('path', key === 'none' || key === 'plain' ? { d, class: `graph-dot-${key}` } : key ? { d, stroke: key } : { d })))
      return group
    })
    const equator = sphereCircle(north, 90, next)
    const arrows = globeAxes.map(({ text, icon, direction }) => ({ text, icon, ...axisArrow(direction.clone().applyQuaternion(next)) }))
    const labels = arrows.map(({ text, icon, hidden, behind, base, tip, outward: [ux, uy] }) => {
      const label = Object.assign(document.createElement('span'), { className: (icon ? behind : hidden) ? 'graph-globe-label is-far' : 'graph-globe-label', title: text })
      label.append(icon ? svg(icon, 16) : text)
      const [left, top] = icon ? base : tip
      Object.assign(label.style, { left: `${left / 10}%`, top: `${top / 10}%`, transform: icon ? 'translate(-50%, -50%)' : `translate(calc(${-50 + 50 * ux}% + ${4 * ux}px), calc(${-50 + 50 * uy}% + ${4 * uy}px))` })
      return label
    })
    return {
      turn: next, labels,
      far: [...layers(0), line(sideRuns(equator, false), 'graph-globe-line is-far'), ...arrows.map(({ far }) => line(far, 'graph-globe-axis is-far'))],
      near: [line(sideRuns(equator, true), 'graph-globe-line'), ...layers(3), ...arrows.map(({ near }) => line(near, 'graph-globe-axis'))],
    }
  }
  const draw = (next: Quaternion, cones: readonly Cone[]) => {
    globe.turn = next
    globe.cones = cones
    if (turned?.turn !== next) turned = drawTurn(next)
    const outlines = cones.map(({ axis, radius }) => sphereCircle(axis, radius, next))
    // Each cone's direction runs from the globe's center through the cone and out of the globe.
    const coneArrows = cones.map(({ axis }) => axisArrow(axis.clone().applyQuaternion(next), 0))
    // Far dots and lines show dimmed through the globe; cones draw on top, where drags reach them.
    chart.replaceChildren(
      ...turned.far, ...outlines.map((points) => line(sideRuns(points, false), 'graph-globe-line is-cone is-far')),
      ...coneArrows.map(({ far }) => line(far, 'graph-globe-axis is-cone is-far')), disc, ...turned.near,
      ...outlines.map((points) => line(sideRuns(points, true), 'graph-globe-line is-cone')), ...coneArrows.map(({ near }) => line(near, 'graph-globe-axis is-cone')),
      ...cones.map(({ key }, index) => {
        const fill = line(`M${outlines[index]!.map((point) => `${globeX(point)} ${globeY(point)}`).join('L')}Z`, 'graph-cone')
        fill.dataset.key = key
        return fill
      }),
    )
    const place = (element: HTMLElement, point: Vector3) => Object.assign(element.style, { left: `${(0.5 + point.x * GLOBE_RADIUS / 1000) * 100}%`, top: `${(0.5 - point.y * GLOBE_RADIUS / 1000) * 100}%` })
    // Each cone removes from its upper left and resizes from its lower right, where those sides face the viewer.
    const handles = cones.flatMap(({ key, label }, index) => {
      const near = outlines[index]!.filter((point) => point.z >= 0)
      if (!near.length) return []
      const corner = (sign: number) => near.reduce((best, point) => sign * (point.y - point.x) > sign * (best.y - best.x) ? point : best)
      const [remove, resize] = selectionHandles(label)
      for (const handle of [remove, resize]) handle.dataset.key = key
      place(remove, corner(1))
      place(resize, corner(-1))
      return [remove, resize]
    })
    plot.replaceChildren(chart, ...turned.labels, ...handles)
  }
  const globe: Globe = {
    turn, cones: [], draw,
    select: (axis, radius) => {
      const [l, b] = galacticAngles(axis)
      return coneSelection(l, b, radius, reference, motionReference)
    },
  }
  globes.set(plot, globe)
  rangeSelections.set(plot, (l, b, radius, frame) => coneSelection(l!, b!, radius!, reference, frame === 1 ? 'lsr' : 'reference'))
  draw(turn, chosen.flatMap(({ key, label, range }) => range && range.length >= 3 ? [{ key, label, axis: galacticDirection(range[0]!, range[1]!), radius: range[2]! }] : []))
  let key: HTMLElement | undefined
  if (coloring === 'velocity') {
    key = colorKey('Radial velocity (km/s)', (fraction) => velocityColor(2 * fraction - 1),
      [{ at: 0, label: `≤${number(-limit)}` }, { at: 0.5, label: '0' }, { at: 1, label: `≥${number(limit)}` }])
  } else if (coloring === 'temperature') {
    let low = Math.min(...temperatures, Infinity), high = Math.max(...temperatures, -Infinity)
    if (!(high - low >= 0.2)) [low, high] = Number.isFinite(low) ? [low - 0.1, high + 0.1] : [3, 4]
    // Two decades at most keep the short bar's labels apart.
    const ticks = logTicks(low, high), decades = ticks.filter(Number.isInteger)
    const shown = decades.length >= 2 ? [decades[0]!, decades.at(-1)!] : ticks
    const labels = logTickLabels(shown)
    key = colorKey('Temperature (K)', (fraction) => temperatureColor(10 ** (low + (high - low) * fraction), colorMode),
      shown.map((tick, index) => ({ at: (tick - low) / (high - low), label: labels[index]! })), temperatures.length < all.length ? 'No temperature' : undefined)
  }
  // The Sun's key leads the line with the missing count, as in the HR diagram.
  const legend = Object.assign(document.createElement('p'), { className: 'filter-hint graph-legend' })
  legend.append(svg(Sun, 12), ['Sun’s motion relative to nearby stars', `Dots relative to ${lsr ? 'nearby stars' : referenceName}, faded ones moving away from the viewer`, ...missing].join(' · '))
  return [plot, ...key ? [key] : [], legend]
}

function multiplicityBars({ stellar, full, systems }: GraphContext): Node[] {
  // A system counts once when any member is shown.
  const tally = (list: readonly Star[]) => {
    const counted = new Set<string>()
    const counts = multiplicityLabels.map(() => 0)
    for (const star of list) {
      const system = systems.get(star.id)
      if (system && counted.has(system.id)) continue
      if (system) counted.add(system.id)
      counts[multiplicity(star, systems)]!++
    }
    return counts
  }
  const sum = (counts: readonly number[]) => counts.reduce((total, count) => total + count, 0)
  const counts = tally(stellar), fullCounts = full ? tally(full.stellar) : counts
  return countBars(multiplicityLabels.map((label, index) => ({
    label, count: counts[index]!, full: fullCounts[index]!,
    select: { key: label, label, test: (star: Star) => isStellar(star) && multiplicity(star, systems) === index },
  })).filter(({ full }) => full), sum(counts), full ? sum(fullCounts) : undefined)
}

function planetHostBars(context: GraphContext): Node[] {
  const { stellar, full } = context
  const isHost = (star: Star) => (star.known_planets ?? 0) > 0
  const { groups, full: fullGroups, color: groupColor } = groupBoth(context, ({ stellar }) => stellar, spectralGroup)
  const hosts = (count: number, members: number) => `${count.toLocaleString('en-US')} / ${members.toLocaleString('en-US')}`
  const row = (key: string, label: string, members: readonly Star[] = [], fullMembers: readonly Star[], test: ObjectTest, color?: string): BarRow => {
    const count = members.filter(isHost).length
    const fullCount = full ? fullMembers.filter(isHost).length : 0
    return {
      label, value: count, scale: members.length, color, select: count ? { key, label: `${label} hosts`, test } : undefined,
      text: hosts(count, members.length), share: percent(count, members.length),
      ...(full && { full: share(fullCount, fullMembers.length), title: fullTitle(hosts(fullCount, fullMembers.length), fullCount, fullMembers.length) }),
    }
  }
  return bars([
    row('all', 'All', stellar, full?.stellar ?? stellar, (star) => isStellar(star) && isHost(star)),
    ...spectralGroups.filter((group) => fullGroups.has(group)).map((group) => row(group, spectralLabel(group), groups.get(group), fullGroups.get(group)!,
      (star) => isHost(star) && spectralGroup(star) === group, groupColor(group))),
  ])
}

/** One axis of a scatter plot. `at` places a value along it, rising to the right or top unless `flip` is set, and `from` reads it back; ticks are in placed units. */
interface ScatterAxis {
  title: string
  value(star: Star): number | null | undefined
  at(value: number): number
  from(position: number): number
  flip: boolean
  ticks(low: number, high: number): number[]
  tickLabels(ticks: readonly number[]): string[]
  /** Range text between two values. */
  label(low: number, high: number): string
}
/** Values show multiplied by `scale`, in `unit`. */
function scatterAxis(name: string, unit: string, value: ScatterAxis['value'], { log = false, scale = 1, flip = false } = {}): ScatterAxis {
  return {
    title: `${name} (${unit})`, value, flip, label: (low, high) => linearRange(unit)(low * scale, high * scale),
    at: (shown) => log ? Math.log10(shown * scale) : shown * scale, from: (position) => (log ? 10 ** position : position) / scale,
    ...log ? LOG_AXIS : LINEAR_AXIS,
  }
}
interface Scatter {
  x: ScatterAxis
  y: ScatterAxis
  /** What the axes show, as in "temperature and luminosity". */
  subject: string
  /** The scene's color unless set. */
  color?(star: Star): string
  /** A landmark explained below the plot. A `light` one stays readable away from crowded dots. */
  marker?: { star: Star | undefined; icon: IconNode; label: string; light?: boolean }
  /** Ends of a dashed line within the shown range, as x and y values. */
  guide?(x0: number, x1: number, y0: number, y1: number): readonly (readonly [number, number])[]
  notes?: readonly string[]
}

/** Temperature against luminosity, hot stars left and bright ones on top. */
function hrScatter(context: GraphContext): Node[] {
  const shade = temperatureShades(context.colorMode)
  return scatterPlot(context, {
    x: scatterAxis('Temperature', 'K', (star) => isStellar(star) ? star.temperature_k : null, { log: true, flip: true }),
    y: scatterAxis('Luminosity', 'L☉', (star) => isStellar(star) ? star.luminosity_solar : null, { log: true }),
    subject: 'temperature and luminosity', color: (star) => shade(star.temperature_k!),
    marker: { star: context.sun, icon: Sun, label: 'Sun' },
  })
}

/** Two properties against each other; dragging a box selects the objects inside it. */
function scatterPlot({ items, stellar, full, chosen, zoom, colorMode }: GraphContext, {
  x: across, y: up, subject, color = (star) => starDisplayColor(star, colorMode).getStyle(), marker, guide, notes = [],
}: Scatter): Node[] {
  const select = (...range: [x0: number, x1: number, y0: number, y1: number]): Selection => {
    const [x0, x1, y0, y1] = range
    return {
      key: range.map((end) => end.toPrecision(4)).join(' '), label: `${across.label(x0, x1)}, ${up.label(y0, y1)}`, range,
      test: (star) => inRange(across.value(star), x0, x1) && inRange(up.value(star), y0, y1),
    }
  }
  const pointOf = (star: Star) => {
    const [x, y] = [across, up].map((axis) => {
      const value = axis.value(star)
      return typeof value === 'number' ? axis.at(value) : NaN
    }) as [number, number]
    return Number.isFinite(x) && Number.isFinite(y) ? [x, y] as const : null
  }
  const plotted = (list: readonly GraphItem[]) => list.flatMap((item) => {
    const point = pointOf(item.star)
    return point ? [{ ...item, point }] : []
  })
  const shown = plotted(items), all = full ? plotted(full.items) : shown
  if (!all.length) return missingNote(stellar.length, `a ${subject}`)
  // The axes span the full view, so they stay put while other graphs narrow this one.
  const extent = (axis: 0 | 1) => {
    if (zoom) return [0, 1].map((end) => [across, up][axis]!.at(zoom[2 * axis + end]!)) as [number, number]
    const values = all.map(({ point }) => point[axis])
    const low = Math.min(...values), high = Math.max(...values), pad = Math.max(high - low, 0.5) * 0.04
    return [low - pad, high + pad] as const
  }
  const [left, right] = across.flip ? extent(0).toReversed() as [number, number] : extent(0), [top, bottom] = up.flip ? extent(1) : extent(1).toReversed() as [number, number]
  const x = (value: number) => (value - left) / (right - left), y = (value: number) => (value - top) / (bottom - top)
  const position = (fraction: number) => `${clamp(fraction, 0, 1) * 100}%`
  const plotPoint = (point: readonly [number, number]) => `${(x(point[0]) * 1000).toFixed(1)} ${(y(point[1]) * 1000).toFixed(1)}`

  // One path per color keeps thousands of dots cheap to draw; 1,000 units span the plot.
  const layer = (className: string, list: typeof all, colored: boolean) => {
    const paths = new Map<string, string>()
    for (const { star, point } of list) {
      const key = colored ? color(star) : ''
      paths.set(key, `${paths.get(key) ?? ''}M${plotPoint(point)}h0`)
    }
    const group = svgNode('g', { class: className })
    group.append(...[...paths].map(([key, d]) => svgNode('path', colored ? { d, stroke: key } : { d })))
    return group
  }
  // Dots outside this graph's own boxes recede, like unselected bars.
  const inside: typeof all = [], outside: typeof all = []
  for (const entry of shown) (!chosen.length || chosen.some(({ test }) => test(entry.star, entry.distancePc)) ? inside : outside).push(entry)
  const chart = svgNode('svg', { viewBox: '0 0 1000 1000', preserveAspectRatio: 'none', role: 'img', 'aria-label': `${countText(shown.length)} by ${subject}` })
  const ends = (axis: ScatterAxis, a: number, b: number) => [axis.from(Math.min(a, b)), axis.from(Math.max(a, b))] as const
  const line = guide?.(...ends(across, left, right), ...ends(up, top, bottom)) ?? []
  if (line.length) chart.append(svgNode('path', { d: `M${line.map(([lineX, lineY]) => plotPoint([across.at(lineX), up.at(lineY)])).join('L')}`, class: 'graph-guide' }))
  if (full) chart.append(layer('graph-dots-full', all, false))
  chart.append(layer('graph-dots-muted', outside, true), layer('graph-dots', inside, true))

  const plot = document.createElement('div')
  plot.className = zoom ? 'graph-plot is-zoomed' : 'graph-plot'
  plot.title = 'Drag to select a region'
  rangeSelections.set(plot, (x0, x1, y0, y1) => select(x0!, x1!, y0!, y1!))
  const xAt = (fraction: number) => left + fraction * (right - left), yAt = (fraction: number) => top + fraction * (bottom - top)
  brushes.set(plot, (x0, y0, x1, y1) => select(...ends(across, xAt(x0), xAt(x1)), ...ends(up, yAt(y0), yAt(y1))))
  plot.append(chart)
  // A zoomed plot can leave the marker out.
  const markerPoint = marker?.star && pointOf(marker.star)
  const markerShown = markerPoint && [x(markerPoint[0]), y(markerPoint[1])].every((fraction) => fraction >= 0 && fraction <= 1)
  if (markerShown) {
    const element = document.createElement('span')
    // The Sun turns dark over the bright main sequence and keeps its light color where the dots recede.
    element.className = marker!.light || (chosen.length && !chosen.some(({ test }) => test(marker!.star!, 0))) ? 'graph-plot-marker is-muted' : 'graph-plot-marker'
    element.title = marker!.label
    Object.assign(element.style, { left: position(x(markerPoint[0])), top: position(y(markerPoint[1])) })
    element.append(svg(marker!.icon, 12))
    plot.append(element)
  }
  // Each box removes from its upper left corner and resizes from its lower right one.
  plot.append(...chosen.flatMap((selection) => {
    if (selection.range?.length !== 4) return []
    const [x0, x1] = selection.range.slice(0, 2).map((end) => x(across.at(end))).sort((a, b) => a - b) as [number, number]
    const [y0, y1] = selection.range.slice(2).map((end) => y(up.at(end))).sort((a, b) => a - b) as [number, number]
    const box = Object.assign(document.createElement('span'), { className: 'graph-brush', title: selection.label })
    box.dataset.key = selection.key
    Object.assign(box.style, { left: position(x0), right: position(1 - x1), top: position(y0), bottom: position(1 - y1) })
    box.append(...selectionHandles(selection.label))
    return [box]
  }))

  const axis = (className: string, { ticks: ticksIn, tickLabels }: ScatterAxis, [a, b]: readonly [number, number], place: (label: HTMLElement, tick: number) => void) => {
    const ticks = ticksIn(Math.min(a, b), Math.max(a, b))
    const element = document.createElement('div')
    element.className = className
    element.setAttribute('aria-hidden', 'true')
    const labels = tickLabels(ticks)
    element.append(...ticks.map((tick, index) => {
      const label = Object.assign(document.createElement('span'), { textContent: labels[index]! })
      place(label, tick)
      return label
    }))
    // The labels sit outside the flow; a hidden copy of the longest sets the axis width.
    element.append(Object.assign(document.createElement('span'), { className: 'graph-axis-sizer', textContent: labels.reduce((longest, label) => label.length > longest.length ? label : longest, '') }))
    return element
  }
  const title = (text: string) => Object.assign(document.createElement('span'), { className: 'graph-axis-title', textContent: text })
  const scatter = document.createElement('div')
  scatter.className = 'graph-scatter'
  scatter.append(
    title(up.title),
    axis('graph-axis graph-axis-y', up, [top, bottom], (label, tick) => { label.style.top = position(y(tick)) }),
    plot,
    axis('graph-axis', across, [left, right], (label, tick) => {
      label.style.left = position(x(tick))
      label.style.transform = tickShift(x(tick))
    }),
    title(across.title),
  )
  // The marker's key leads the line with the notes and the missing count.
  const lines = [...markerShown ? [marker!.label] : [], ...notes, ...missingText(stellar.length - shown.length, `a ${subject}`)]
  if (!lines.length) return [scatter]
  const key = hint(lines.join(' · '))
  if (markerShown) {
    key.classList.add('graph-legend')
    key.prepend(svg(marker!.icon, 12))
  }
  return [scatter, key]
}

/** Objects by a property. A `note` leads the line with the missing count. */
function propertyHistogram({ stellar, full, bins }: GraphContext, value: (star: Star) => number | null | undefined, missing: string, { note, ...options }: Omit<Histogram, 'values' | 'full' | 'select' | 'bins'> & { note?: string }, member: (star: Star) => boolean = isStellar): Node[] {
  const values = finite(stellar.map(value)), fullValues = full ? finite(full.stellar.map(value)) : undefined
  if (!(fullValues ?? values).length) return missingNote(stellar.length, missing)
  const select = (low: number, high: number): ObjectTest => (star) => member(star) && inRange(value(star), low, high)
  const chart = histogram({ ...options, values, full: fullValues, select, bins }), without = missingText(stellar.length - values.length, missing)
  return [chart, ...note ? [hint([note, ...without].join(' · '))] : without.map(hint)]
}

const linearRange = (unit: string) => (low: number, high: number) => `${number(low)} to ${number(high)} ${unit}`
const logRange = (unit: string) => (low: number, high: number) => `${number(10 ** low)} to ${number(10 ** high)} ${unit}`
const magnitudeRange = (low: number, high: number) => `${low === -Infinity ? 'Brighter than' : `${number(low)} to`} ${number(high)} mag`
const logValue = (value: number | null | undefined) => value && value > 0 ? Math.log10(value) : null

/** A solar-unit property on a log axis, with the Sun marked. */
const solarHistogram = (value: (star: Star) => number | null, unit: string, missing: string) => (context: GraphContext): Node[] =>
  propertyHistogram(context, (star) => logValue(value(star)), missing, {
    label: logRange(unit), ...LOG_AXIS, markers: sunMarker(logValue(context.sun && value(context.sun))),
  })

function temperatureHistogram(context: GraphContext): Node[] {
  const { sun, colorMode } = context
  return propertyHistogram(context, (star) => logValue(star.temperature_k), 'a temperature', {
    label: logRange('K'), ...LOG_AXIS,
    color: (center) => temperatureColor(10 ** center, colorMode),
    markers: sunMarker(logValue(sun?.temperature_k)),
  })
}

// Metallicity is relative to the Sun, which marks 0 dex.
function metallicityHistogram(context: GraphContext): Node[] {
  return propertyHistogram(context, (star) => star.metallicity_dex, 'a metallicity', {
    label: linearRange('dex'), ...LINEAR_AXIS, markers: sunMarker(0),
  })
}

function apparentMagnitudeHistogram(context: GraphContext): Node[] {
  return propertyHistogram(context, (star) => star.apparent_mag, 'an apparent magnitude', {
    label: magnitudeRange, ...LINEAR_AXIS, floor: -2,
    markers: MAGNITUDE_VISIBILITY_GUIDES.filter(({ id }) => id !== 'city').map(({ limit, icon, name }) => ({ value: limit, icon, label: `${name} +${limit}` })),
  })
}

function absoluteMagnitudeHistogram(context: GraphContext): Node[] {
  return propertyHistogram(context, (star) => star.absolute_mag, 'an absolute magnitude', {
    label: magnitudeRange, ...LINEAR_AXIS, markers: sunMarker(context.sun?.absolute_mag),
  })
}

function whiteDwarfClassBars(context: GraphContext): Node[] {
  const whiteDwarfs = ({ stellar }: GraphView) => stellar.filter((star) => star.type === 'white_dwarf')
  const family = (star: Star) => whiteDwarfClassification(star)?.family ?? null
  const { full, total, fullTotal, missing, tally, color } = groupBoth(context, whiteDwarfs, family)
  return [
    ...countBars(whiteDwarfFamilies.filter(([type]) => full.has(type)).map(([type, description]) => ({
      label: `${type} · ${description.toLowerCase()}`, ...tally(type), color: color(type),
      select: { key: type, label: type, test: (star: Star) => family(star) === type },
    })), total, fullTotal),
    ...missingNote(missing, 'a white dwarf class'),
  ]
}

function luminosityClassBars(context: GraphContext): Node[] {
  const { full, total, fullTotal, missing, tally, color } = groupBoth(context, ({ stellar }) => stellar.filter((star) => star.type === 'star'), luminosityGroup)
  return [
    ...countBars(luminosityRows.filter(([luminosityClass]) => full.has(luminosityClass)).map(([luminosityClass, name]) => ({
      label: `${luminosityClass} · ${name.toLowerCase()}`, ...tally(luminosityClass), color: color(luminosityClass),
      select: { key: luminosityClass, label: luminosityClass, test: (star: Star) => luminosityGroup(star) === luminosityClass },
    })), total, fullTotal),
    ...missingNote(missing, 'a luminosity class'),
  ]
}

/** A graph of only the objects `member` keeps, whatever their type. */
const graphOf = (member: (star: Star) => boolean, render: (context: GraphContext) => Node[]) => (context: GraphContext): Node[] => {
  const only = ({ items }: GraphView): GraphView => {
    const kept = items.filter(({ star }) => member(star)), objects = kept.map(({ star }) => star)
    return { items: kept, objects, stellar: objects }
  }
  const members = { ...context, ...only(context), full: context.full && only(context.full) }
  return (members.full ?? members).items.length ? render(members) : []
}

/** A positive property of the objects `member` keeps, on a log axis. */
const logHistogram = (member: (star: Star) => boolean, value: (star: Star) => number | null | undefined, unit: string, missing: string, markers?: Histogram['markers']) =>
  graphOf(member, (context) => propertyHistogram(context, (star) => logValue(value(star)), missing, { label: logRange(unit), ...LOG_AXIS, markers }, member))

const galaxyTypes = ['Elliptical', 'Dwarf elliptical', 'Dwarf spheroidal', 'Lenticular', 'Spiral', 'Intermediate spiral', 'Barred spiral', 'Irregular', 'Dwarf irregular', 'Transition dwarf'] as const
// The first match counts, so the dwarfs and barred spirals come before the wider types their names contain.
const galaxyTypePatterns: readonly (readonly [RegExp, typeof galaxyTypes[number]])[] = [
  [/ultra-faint|spheroidal/i, 'Dwarf spheroidal'], [/transition/i, 'Transition dwarf'], [/dwarf elliptical/i, 'Dwarf elliptical'], [/dwarf (irregular|starburst)/i, 'Dwarf irregular'],
  [/elliptical/i, 'Elliptical'], [/lenticular/i, 'Lenticular'], [/intermediate/i, 'Intermediate spiral'], [/barred/i, 'Barred spiral'], [/spiral/i, 'Spiral'],
  [/irregular|starburst|peculiar/i, 'Irregular'],
]
/** The broad type behind a galaxy's plain-language classification. */
export const galaxyType = (star: Pick<Star, 'galaxy'>) => galaxyTypePatterns.find(([pattern]) => star.galaxy && pattern.test(star.galaxy.classification))?.[1] ?? null

const isGalaxy = (star: Star) => !!star.galaxy
const MILKY_WAY_ID = 'milky-way'
const milkyWay = ({ full, objects }: GraphContext) => (full?.objects ?? objects).find(({ id }) => id === MILKY_WAY_ID)
const milkyWayMarker = landmark(Galaxy, 'Milky Way')
// Velocities are measured from the Sun, inside the Milky Way, so our own galaxy has none.
const isOtherGalaxy = (star: Star) => isGalaxy(star) && star.id !== MILKY_WAY_ID

function galaxyTypeBars(context: GraphContext): Node[] {
  const { full, total, fullTotal, missing, tally } = groupBoth(context, ({ stellar }) => stellar, galaxyType)
  return [
    ...countBars(galaxyTypes.filter((type) => full.has(type)).map((type) => ({
      label: type, ...tally(type), select: { key: type, label: type, test: (star: Star) => galaxyType(star) === type },
    })), total, fullTotal),
    ...missingNote(missing, 'a type'),
  ]
}

/** Dwarfs without a sharp edge are listed with a smaller kind of diameter. */
function halfLightNote({ stellar }: GraphContext): string[] {
  const count = stellar.filter(({ galaxy }) => galaxy?.half_light_diameter).length
  return count ? [`${count} faint ${count === 1 ? 'dwarf uses its' : 'dwarfs use their'} half-light diameter, the width that holds half the light`] : []
}

function galaxyDiameterHistogram(context: GraphContext): Node[] {
  const { distanceUnit } = context
  const diameter = (star: Star | undefined) => logValue(star?.galaxy && star.galaxy.diameter_pc * unitScale(distanceUnit))
  return [
    ...propertyHistogram(context, diameter, 'a diameter', { label: logRange(distanceUnit), ...LOG_AXIS, markers: milkyWayMarker(diameter(milkyWay(context))) }, isGalaxy),
    ...halfLightNote(context).map((note) => hint(`${note}.`)),
  ]
}

const galaxyMagnitude = (star: Star | undefined) => star?.galaxy?.population?.absolute_v
const galaxyMagnitudeHistogram = (context: GraphContext) => propertyHistogram(context, galaxyMagnitude, 'an absolute magnitude', {
  label: magnitudeRange, ...LINEAR_AXIS, markers: milkyWayMarker(galaxyMagnitude(milkyWay(context))),
}, isGalaxy)

const galaxyVelocityHistogram = (context: GraphContext) => [
  ...propertyHistogram(context, (star) => star.galaxy?.radial_velocity_kms, 'a radial velocity', {
    label: linearRange('km/s relative to the Sun'), ...LINEAR_AXIS,
  }, isGalaxy),
  hint('Negative: moving toward the Sun, positive: moving away.'),
]

const PARSECS_PER_MPC = 1e6
/** A round value between the main published measurements of the Hubble constant, 67 to 73 km/s per Mpc. */
const HUBBLE_KMS_PER_MPC = 70
/** Distance from the Sun against radial velocity, with the expansion of space as a line. */
function hubbleDiagram(context: GraphContext): Node[] {
  const { distanceUnit } = context
  const scale = unitScale(distanceUnit) / PARSECS_PER_MPC, unit = distanceUnit === 'ly' ? 'million ly' : 'Mpc'
  const perParsec = HUBBLE_KMS_PER_MPC / PARSECS_PER_MPC
  return scatterPlot(context, {
    x: scatterAxis('Distance from the Sun', unit, (star) => star.galaxy?.distance_pc, { scale }),
    y: scatterAxis('Radial velocity', 'km/s', (star) => star.galaxy?.radial_velocity_kms),
    subject: 'distance and radial velocity',
    guide: (d0, d1, v0, v1) => {
      const start = Math.max(d0, v0 / perParsec, 0), end = Math.min(d1, v1 / perParsec)
      return end > start ? [start, end].map((distance) => [distance, distance * perParsec] as const) : []
    },
    notes: [`Line: expansion of space, about ${significant(perParsec / scale, 2)} km/s per ${unit}`],
  })
}

/** Diameter against absolute magnitude, bright galaxies on top. */
function galaxySizeScatter(context: GraphContext): Node[] {
  const { distanceUnit } = context
  return scatterPlot(context, {
    x: scatterAxis('Diameter', distanceUnit, (star) => star.galaxy?.diameter_pc, { log: true, scale: unitScale(distanceUnit) }),
    y: scatterAxis('Absolute magnitude', 'mag', galaxyMagnitude, { flip: true }),
    subject: 'diameter and absolute magnitude',
    marker: { star: milkyWay(context), icon: Galaxy, label: 'Milky Way', light: true }, notes: halfLightNote(context),
  })
}

const nebulaTypes = [...NEBULA_OBJECT_TYPES, ...MOLECULAR_CLOUD_OBJECT_TYPES, 'bubble'] as const
const isNebulous = (star: Star) => nebulaTypes.includes(star.type as never)
/** Largest apparent size in arcminutes; clouds and bubbles are mapped in 3D and have none. */
const angularSize = ({ nebula, dark_nebula }: Star) => nebula ? Math.max(...nebula.angular_size_arcmin) : dark_nebula?.angular_diameter_arcmin
/** Width in parsecs: the largest apparent size at the object's distance, or twice the mean radius of a cloud or bubble. */
export function nebulaWidth(star: Star): number | null {
  const size = angularSize(star), distance = star.nebula?.distance_pc ?? star.dark_nebula?.distance_pc
  if (size && distance) return 2 * distance * Math.tan(size / 120 * RADIANS)
  const radius = star.molecular_cloud?.equivalent_radius_pc ?? star.bubble?.average_radius_pc
  return radius ? 2 * radius : null
}

/** Counts the given object types, in their order. */
const typeBars = (types: readonly FilterKey[]) => (context: GraphContext): Node[] => {
  const { full, total, fullTotal, tally, color } = groupBoth(context, ({ objects }) => objects, objectType)
  return countBars(types.filter((type) => full.has(type)).map((type) => ({
    label: typeLabels.get(type)!, ...tally(type), color: color(type), select: { key: type, label: typeLabels.get(type)!, test: (star: Star) => star.type === type },
  })), total, fullTotal)
}

const nebulaWidthHistogram = (context: GraphContext) => propertyHistogram(context, (star) => logValue((nebulaWidth(star) ?? 0) * unitScale(context.distanceUnit)), 'a width',
  { label: logRange(context.distanceUnit), ...LOG_AXIS }, isNebulous)

function opacityClassBars(context: GraphContext): Node[] {
  const opacity = (star: Star) => star.dark_nebula?.opacity_class ?? null
  const { full, total, fullTotal, missing, tally } = groupBoth(context, ({ objects }) => objects, opacity)
  return [
    ...countBars([1, 2, 3, 4, 5, 6].filter((group) => full.has(group)).map((group) => ({
      label: `${group}${group === 1 ? ' · faintest' : group === 6 ? ' · darkest' : ''}`, ...tally(group),
      select: { key: String(group), label: `Class ${group}`, test: (star: Star) => opacity(star) === group },
    })), total, fullTotal),
    ...missingNote(missing, 'an opacity class'),
  ]
}

const isCloud = (star: Star) => !!star.molecular_cloud

/** A property of nebulae or clouds against their width, both on log axes. */
const widthScatter = (name: string, unit: string, value: ScatterAxis['value'], notes?: readonly string[]) => (context: GraphContext): Node[] => scatterPlot(context, {
  x: scatterAxis(name, unit, value, { log: true }),
  y: scatterAxis('Width', context.distanceUnit, nebulaWidth, { log: true, scale: unitScale(context.distanceUnit) }),
  subject: `${name.toLowerCase()} and width`, notes,
})
/** The middle of the published range on a log scale. */
const remnantAge = ({ nebula }: Star) => nebula?.remnant && Math.sqrt(nebula.remnant.age_yr[0] * nebula.remnant.age_yr[1])

const isCluster = (star: Star) => !!star.cluster
const clusterRadius = (star: Star) => star.cluster?.half_member_radius_pc
const clusterMetallicity = (star: Star) => star.cluster?.metallicity_fe_h
const clusterAge = (star: Star) => star.cluster && star.cluster.age_myr * 1e6

const clusterRadiusHistogram = (context: GraphContext) => [
  ...propertyHistogram(context, (star) => logValue((clusterRadius(star) ?? 0) * unitScale(context.distanceUnit)), 'a radius', { label: logRange(context.distanceUnit), ...LOG_AXIS }, isCluster),
  hint('Open clusters: the radius that holds half the members.'),
]
const clusterMetallicityHistogram = (context: GraphContext) => propertyHistogram(context, clusterMetallicity, 'a metallicity', {
  label: linearRange('dex'), ...LINEAR_AXIS, markers: sunMarker(0),
}, isCluster)
const clusterMagnitudeHistogram = (context: GraphContext) => propertyHistogram(context, (star) => star.cluster?.absolute_v, 'an absolute magnitude', {
  label: magnitudeRange, ...LINEAR_AXIS, markers: sunMarker(context.sun?.absolute_mag),
}, isCluster)
const clusterAgeMetallicityScatter = (context: GraphContext) => scatterPlot(context, {
  x: scatterAxis('Age', 'years', clusterAge, { log: true }), y: scatterAxis('Metallicity', 'dex', clusterMetallicity), subject: 'metallicity and age',
})
const clusterMassRadiusScatter = (context: GraphContext) => scatterPlot(context, {
  x: scatterAxis('Mass', 'M☉', (star) => star.cluster?.mass_solar, { log: true }),
  y: scatterAxis('Half-light radius', context.distanceUnit, clusterRadius, { log: true, scale: unitScale(context.distanceUnit) }),
  subject: 'mass and half-light radius',
})

const CLUSTER_ORBITS_ID = 'cluster-orbits'
/** The cluster types with measured space motions, one of which the orbit map shows at a time. */
type OrbitKind = 'globular_cluster' | 'open_cluster'
/** The orbit map's time from now and the trips its lines run ahead, kept while the map redraws; `stop` ends the controls of the map before. */
interface OrbitClock { years: number; trips: number; playing: boolean; stop: AbortController | null; onChange(): void }
const newOrbitClock = (onChange = () => {}): OrbitClock => ({ years: 0, trips: 1, playing: false, stop: null, onChange })
const ORBIT_SPAN_YEARS = 1e9, ORBIT_YEARS_PER_MS = 25e3
/** The clusters of a type with a full space motion. */
const orbitingClusters = (objects: readonly Star[], kind: OrbitKind | null) => objects.filter((star) => (kind ? star.type === kind : star.type === 'globular_cluster' || star.type === 'open_cluster') && moving(star))
/** The Sun, at rest at the origin of the catalog's frame. */
const sunMover = { x_pc: 0, y_pc: 0, z_pc: 0, vx_kms: 0, vy_kms: 0, vz_kms: 0 }
const NORTH = new Vector3(0, 1, 0), ACROSS = new Vector3(1, 0, 0)
/**
 * Turns the orbit map without ever rolling it: sideways drags spin the galaxy about its axis, up and down drags tilt it between straight above
 * and straight below. `size` pixels make half a turn.
 */
export function turntable(from: Quaternion, dx: number, dy: number, size: number): Quaternion {
  const north = NORTH.clone().applyQuaternion(from), tilt = Math.atan2(north.z, north.y)
  const change = clamp(tilt + dy / size * Math.PI, -Math.PI / 2, Math.PI / 2) - tilt
  return new Quaternion().setFromAxisAngle(ACROSS, change).multiply(from).multiply(new Quaternion().setFromAxisAngle(NORTH, dx / size * Math.PI))
}
/** The orbit map's first view, from 50° above the disk: the Sun on the left, the disk turning clockwise. */
const ORBIT_TURN = new Quaternion().setFromAxisAngle(ACROSS, 50 * RADIANS)
// The simplified Milky Way: its disk and bulge as circles and the spiral arms the 3D map uses, in parsecs from the center along the scene's axes.
const DISK_RADIUS_PC = 15000, BULGE_RADIUS_PC = 1800, ARM_WIDTH_PC = 600
/** Half the map's width before zooming, which fits the galaxy. Three steps out hold the widest orbit. */
const ORBIT_VIEW_PC = 19000, ORBIT_ZOOM_STEPS = 3
const aroundCenter = (radiusPc: number, beta: number) => new Vector3(-radiusPc * Math.cos(beta * RADIANS), 0, -radiusPc * Math.sin(beta * RADIANS))
const diskRim = Array.from({ length: 91 }, (_, index) => aroundCenter(DISK_RADIUS_PC, index * 4))
const diskArms = ARMS.map((arm) => ({
  strength: arm.strength,
  // A band in the disk's plane: out along one edge and back along the other.
  points: [-0.5, 0.5].flatMap((side) => {
    const edge = Array.from({ length: Math.ceil((arm.drawn[1] - arm.drawn[0]) / 4) + 1 }, (_, index) => Math.min(arm.drawn[0] + index * 4, arm.drawn[1]))
      .filter((beta) => armRadius(arm, beta) * 1000 < DISK_RADIUS_PC - ARM_WIDTH_PC / 2).map((beta) => aroundCenter(armRadius(arm, beta) * 1000 + side * ARM_WIDTH_PC, beta))
    return side < 0 ? edge : edge.reverse()
  }),
}))

/**
 * The trips ahead of every globular or open cluster around a simplified Milky Way, and fainter the way since today, turned by dragging. The parts behind the disk show dimmed through it,
 * and each orbit is a toggle like a bar. Without an `orbitKind` it holds both types, for restoring a saved selection.
 */
function clusterOrbitMap(context: GraphContext): Node[] {
  const { objects, full, chosen, turn, orbitKind, orbitZoom, orbitClock: clock, sceneOrbits, distanceUnit } = context
  const kept = new Set(objects)
  const orbits = orbitingClusters(full?.objects ?? objects, orbitKind).map((star) => {
    const trip = tripAhead(star)
    let farthest = star.cluster!.orbit?.farthest_pc ?? 0
    for (let index = 0; index < trip.length; index += 3) farthest = Math.max(farthest, Math.hypot(trip[index]!, trip[index + 1]!, trip[index + 2]!))
    return { star, retrograde: isRetrograde(trip), farthest }
  })
  if (!orbits.length || !turn) return []
  const widest = Math.max(...orbits.map(({ farthest }) => farthest))
  // Zooming out ends where every orbit fits.
  const whole = Math.max(ORBIT_VIEW_PC, widest * 1.06), extent = Math.min(ORBIT_VIEW_PC / 2 ** orbitZoom, whole)

  const plot = document.createElement('div')
  plot.className = 'graph-plot graph-globe graph-orbits'
  plot.toggleAttribute('data-whole', extent === whole)
  plot.title = 'Drag to turn, click an orbit to select it'
  const shown = orbits.filter(({ star }) => kept.has(star))
  const chart = svgNode('svg', { viewBox: '0 0 1000 1000', role: 'group', 'aria-label': `Orbits of ${countText(shown.length)} around the Milky Way` })
  const disk = svgNode('path', { class: 'graph-orbit-disk' }), bulge = svgNode('circle', { cx: 500, cy: 500, r: BULGE_RADIUS_PC / extent * 500, class: 'graph-orbit-bulge' })
  const arms = diskArms.map(({ points, strength }) => ({ points, line: svgNode('path', { class: 'graph-orbit-arm', 'fill-opacity': 0.1 + 0.2 * strength }) }))
  const lines = orbits.map(({ star, retrograde }) => {
    const active = kept.has(star), state = !active ? ' is-full' : !chosen.length ? '' : chosen.some(({ key }) => key === star.id) ? ' is-chosen' : ' is-muted'
    const stroke = velocityColor(retrograde ? 1 : -1)
    // The way since today and the way ahead, each split by the disk.
    const split = (time: string) => ({
      far: svgNode('path', { class: `graph-orbit is-far${time}${state}`, stroke }), near: svgNode('path', { class: `graph-orbit${time}${state}`, stroke }),
    })
    const past = split(' is-past'), ahead = split('')
    const target = svgNode('path', { class: 'graph-orbit-target' }), dot = svgNode('path', { class: `graph-orbit-dot${state}`, stroke })
    const group = svgNode('g')
    group.append(past.near, ahead.near, dot)
    if (active) {
      group.append(target)
      for (const [name, value] of [['data-select', star.id], ['role', 'button'], ['tabindex', '0'], ['aria-pressed', 'false'], ['aria-label', star.name]] as const) group.setAttribute(name, value)
      selections.set(group, { key: star.id, label: star.name, test: ({ id }) => id === star.id })
    }
    return { star, past, ahead, target, dot, group, at: [0, 0] as readonly [number, number] }
  })
  chart.append(...lines.flatMap(({ past, ahead }) => [past.far, ahead.far]), disk, ...arms.map(({ line }) => line), bulge, ...lines.map(({ group }) => group))
  const sunMark = Object.assign(document.createElement('span'), { className: 'graph-plot-marker is-muted', title: 'Sun' })
  sunMark.append(svg(Sun, 12))
  const nameLabel = (star: Star | null) => ({ star, label: Object.assign(document.createElement('span'), { className: 'graph-globe-label', textContent: star?.name ?? '' }) })
  // Selected orbits keep their names, and the hovered or focused one shows its own.
  const named = shown.filter(({ star }) => chosen.some(({ key }) => key === star.id)).map(({ star }) => nameLabel(star))
  const hovered = nameLabel(null)
  const view = new Vector3()
  const place = (point: Vector3) => {
    view.copy(point).applyQuaternion(map.turn).multiplyScalar(500 / extent)
    return [500 + view.x, 500 - view.y] as const
  }
  const outline = (points: readonly Vector3[]) => `M${points.map((point) => place(point).map((value) => value.toFixed(1)).join(' ')).join('L')}Z`
  const placeLabel = ({ star, label }: { star: Star | null; label: HTMLElement }) => {
    const line = lines.find((candidate) => candidate.star === star)
    label.hidden = !line
    // A cluster outside the view keeps its name at the edge.
    if (line) [label.style.left, label.style.top] = line.at.map((value, axis) => `${clamp(value / 10, axis ? 2 : 10, 90)}%`) as [string, string]
  }
  const map: Globe = {
    turn, cones: [],
    draw: (next) => {
      map.turn = next
      const above = new Vector3(0, 1, 0).applyQuaternion(next).z >= 0
      disk.setAttribute('d', outline(diskRim))
      for (const { points, line } of arms) line.setAttribute('d', outline(points))
      const point = new Vector3()
      for (const line of lines) {
        for (const [paths, trip] of [[line.past, tripBehind(line.star, clock.years, clock.trips)], [line.ahead, tripAhead(line.star, clock.years, clock.trips)]] as const) {
          let whole = '', near = '', far = '', side: boolean | undefined
          for (let index = 0; index < trip.length; index += 3) {
            // Galactic +y is the scene's −z and galactic north its y.
            const at = place(point.set(trip[index]!, trip[index + 2]!, -trip[index + 1]!)), text = `${at[0].toFixed(1)} ${at[1].toFixed(1)}`
            if (!index) line.at = at
            const front = trip[index + 2]! >= 0 === above
            whole += `${index ? 'L' : 'M'}${text}`
            // Crossing the disk ends the run on one side where the other begins.
            const step = side === undefined ? 'M' : 'L'
            if (side === true || front) near += `${front && side === false ? 'M' : step}${text}`
            if (side === false || !front) far += `${!front && side === true ? 'M' : step}${text}`
            side = front
          }
          paths.far.setAttribute('d', far)
          paths.near.setAttribute('d', near)
          if (paths === line.ahead) line.target.setAttribute('d', whole)
        }
        line.dot.setAttribute('d', `M${line.at.join(' ')}h0`)
      }
      const sun = tripAhead(sunMover, clock.years, 0), [sunX, sunY] = place(point.set(sun[0]!, sun[2]!, -sun[1]!))
      Object.assign(sunMark.style, { left: `${sunX / 10}%`, top: `${sunY / 10}%` })
      for (const label of [...named, hovered]) placeLabel(label)
    },
  }
  globes.set(plot, map)
  const highlight = (event: Event) => {
    const group = event.type === 'pointerleave' || event.type === 'focusout' ? null : (event.target as Element).closest('[data-select]')
    const line = lines.find((candidate) => candidate.group === group)
    for (const { star, past, ahead } of lines) for (const path of [past.far, past.near, ahead.far, ahead.near]) path.classList.toggle('is-active', star === line?.star)
    hovered.star = line && !named.some(({ star }) => star === line.star) ? line.star : null
    hovered.label.textContent = hovered.star?.name ?? ''
    placeLabel(hovered)
  }
  for (const type of ['pointerover', 'pointerleave', 'focusin', 'focusout']) plot.addEventListener(type, highlight)
  // SVG groups take no clicks from the keyboard on their own.
  plot.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    event.target!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  })
  // Names and the Sun keep to the square in the middle that the drawing is scaled to; the orbits run on to the card's edges.
  const stage = Object.assign(document.createElement('div'), { className: 'graph-orbit-stage' })
  stage.append(sunMark, ...named.map(({ label }) => label), hovered.label)
  plot.append(chart, stage)
  map.draw(turn, [])

  // Playback goes on in the new map when a selection or zoom redraws it, and pauses with a hidden one.
  const resume = clock.playing
  clock.stop?.abort()
  const { signal } = clock.stop = new AbortController()
  const timeline = Object.assign(document.createElement('div'), { className: 'orbit-tool-timeline' })
  const redraw = () => {
    frame = 0
    map.draw(map.turn, [])
    clock.onChange()
  }
  // Pointers can report faster than the screen refreshes, so the sliders redraw once per frame.
  let frame = 0
  const redrawSoon = () => { frame ||= requestAnimationFrame(redraw) }
  const pause = player(timeline, signal, (elapsedMs) => {
    // Playing on from the end starts over.
    const years = clock.years >= ORBIT_SPAN_YEARS ? 0 : Math.min(ORBIT_SPAN_YEARS, clock.years + elapsedMs * ORBIT_YEARS_PER_MS)
    time.set(years)
    clock.years = years
    redraw()
    if (years >= ORBIT_SPAN_YEARS) pause()
  }, 'orbits', (playing) => { clock.playing = playing })
  const time = slider(timeline, {
    label: 'Time from now', min: 0, max: ORBIT_SPAN_YEARS, value: clock.years, signal, onInput: (years) => { clock.years = years; redrawSoon() },
    format: (years) => years ? `${Math.round(years / 1e6).toLocaleString('en-US')} million years` : 'Today',
  })
  if (resume) timeline.querySelector('button')?.click()
  const trail = slider(timeline, {
    label: 'Trail length', min: 0, max: 3, step: 0.1, value: clock.trips, signal, format: (trips) => `${trips.toFixed(1)} ${trips.toFixed(1) === '1.0' ? 'trip' : 'trips'}`,
    onInput: (trips) => {
      clock.trips = trips
      redrawSoon()
    },
  })
  trail.row.classList.add('graph-orbit-trail')

  const key = document.createElement('p')
  key.className = 'filter-hint graph-orbit-key'
  const directions = [[-1, 'With the disk’s turn', shown.some(({ retrograde }) => !retrograde)], [1, 'Against it', shown.some(({ retrograde }) => retrograde)]] as const
  key.append(...directions.flatMap(([sign, text, present]) => {
    if (!present) return []
    const entry = Object.assign(document.createElement('span'), { textContent: text })
    entry.style.setProperty('--orbit-color', velocityColor(sign))
    return [entry]
  }))
  const sceneButton = Object.assign(document.createElement('button'), { type: 'button', className: 'tool-word-button', title: 'Draw all these orbits in the 3D view, without filtering it' })
  sceneButton.dataset.sceneOrbits = ''
  sceneButton.setAttribute('aria-pressed', String(sceneOrbits))
  sceneButton.append(svg(Rotate3d, 16), 'Show in 3D view')
  key.prepend(sceneButton)
  const beyond = shown.filter(({ farthest }) => farthest > extent).length
  return [plot, timeline, key, hint([
    'Modelled: each line shows the way ahead of its cluster, the dot, and fainter the way since today', 'The arms stay as they are today', `Disk: about ${significant(2 * DISK_RADIUS_PC * unitScale(distanceUnit), 2)} ${distanceUnit} wide`,
    ...beyond ? [`${beyond} ${beyond === 1 ? 'orbit reaches' : 'orbits reach'} beyond the view`] : [],
  ].join(' · '))]
}

const isCompact = (star: Star) => !!star.compact
const isPulsar = (star: Star) => star.type === 'pulsar'
const pulsarClasses = ['Radio', 'Millisecond', 'High-energy pulses', 'Radio-quiet', 'Rotating radio transient', 'Magnetar', 'X-ray isolated neutron star'] as const
// Probable members count with their class.
export const inPulsarClass = ({ compact }: Pick<Star, 'compact'>, name: string) => !!compact?.pulsar_classes.some((entry) => entry.replace(' (probable)', '') === name)

// A pulsar can hold several classes, so the shares add up to more than 100%.
function pulsarClassBars({ objects, full }: GraphContext): Node[] {
  const count = (list: readonly Star[], name: string) => list.filter((star) => inPulsarClass(star, name)).length
  return [
    ...countBars(pulsarClasses.map((name) => ({
      label: name, count: count(objects, name), full: count(full?.objects ?? objects, name), select: { key: name, label: name, test: (star: Star) => inPulsarClass(star, name) },
    })).filter(({ full }) => full), objects.length, full?.objects.length),
    hint('A pulsar can belong to several classes.'),
  ]
}

const companionTypes = ['White dwarf', 'Neutron star', 'Main-sequence star', 'Giant or subgiant', 'Ultra-light or planet', 'Other or unclear'] as const
// The first match counts. Be stars span several luminosity classes, and a subdwarf is a stripped core rather than a dwarf.
const companionPatterns: readonly (readonly [RegExp, typeof companionTypes[number]])[] = [
  [/white dwarf/i, 'White dwarf'], [/neutron star|^pulsar/i, 'Neutron star'], [/ultra-light/i, 'Ultra-light or planet'], [/giant/i, 'Giant or subgiant'],
  [/subdwarf|\bBe star/i, 'Other or unclear'], [/main-sequence|dwarf|low-mass star|\d V(e|\b)/i, 'Main-sequence star'],
]
/** The broad type behind a companion's description; null without a known companion. */
export const companionType = ({ compact }: Pick<Star, 'compact'>) => compact?.companion
  ? companionPatterns.find(([pattern]) => pattern.test(compact.companion!))?.[1] ?? 'Other or unclear' : null

function companionBars(context: GraphContext): Node[] {
  const { full, total, fullTotal, missing, tally } = groupBoth(context, ({ objects }) => objects, companionType)
  return [
    ...countBars(companionTypes.filter((type) => full.has(type)).map((type) => ({
      label: type, ...tally(type), select: { key: type, label: type, test: (star: Star) => companionType(star) === type },
    })), total, fullTotal),
    ...missingNote(missing, 'a known companion'),
  ]
}

/** Rotation period against its rate of increase: young pulsars on top, old recycled ones at the lower left. */
const pulsarSpinScatter = (context: GraphContext) => scatterPlot(context, {
  x: scatterAxis('Rotation period', 's', (star) => star.compact?.rotation_period_s, { log: true }),
  y: scatterAxis('Slowdown', 's/s', (star) => star.compact?.period_derivative, { log: true }),
  subject: 'rotation period and measured slowdown',
})

// The Milky Way's central black hole is far heavier than every remnant of a star.
const isStellarRemnant = (star: Star) => isCompact(star) && (star.mass_solar ?? 0) < 1000
const compactMassHistogram = logHistogram(isStellarRemnant, (star) => star.mass_solar, 'M☉', 'a measured mass')
const compactMassGraph = (context: GraphContext): Node[] => {
  const giant = context.objects.find((star) => isCompact(star) && !isStellarRemnant(star))
  return [...compactMassHistogram(context), ...giant ? [hint(`Not shown: ${giant.name}, ${number(giant.mass_solar!)} M☉.`)] : []]
}

/** A distance graph of every object, or of only those `member` keeps. */
const distanceSection = (id: string, short: string, member?: (star: Star) => boolean): GraphSection => ({
  id, title: ({ distanceUnit, referenceName }) => `Distance from ${referenceName} (${distanceUnit})`, short, icon: ChartColumn, scalable: true, binned: true,
  render: member ? graphOf(member, (context) => distanceHistogram(context, member)) : (context) => distanceHistogram(context),
})

export const topics: GraphTopic[] = [
  { id: 'star-distribution', title: 'Star distribution', icon: ChartPie, sections: [
    { id: 'object-types', title: 'Object types', icon: ChartBar, render: objectTypeBars },
    { id: 'spectral-classes', glossaryTerm: 'spectral-type', title: 'Spectral classes', icon: ChartBar, render: spectralClassBars },
    distanceSection('distance', 'Distance'),
    { id: 'motion', title: ({ referenceName }) => `Motion relative to ${referenceName}`, short: 'Motion', icon: ChartBar, render: motionBars },
    { id: 'radial-velocity', glossaryTerm: 'radial-velocity', title: 'Radial velocity (km/s)', icon: ChartColumn, binned: true, render: radialVelocityHistogram },
    { id: 'space-speed', glossaryTerm: 'space-velocity', title: 'Speed through space (km/s)', icon: ChartColumn, binned: true, render: spaceSpeedHistogram },
    { id: 'motion-direction', glossaryTerm: 'space-velocity', title: 'Direction of motion', icon: Globe, globe: true, render: directionGlobe },
    { id: 'multiplicity', glossaryTerm: 'binary', title: 'Multiplicity', icon: ChartBar, render: multiplicityBars },
    { id: 'planet-hosts', title: 'Known planet hosts', icon: ChartBar, render: planetHostBars },
  ] },
  { id: 'physical-properties', title: 'Physical properties', icon: Gauge, sections: [
    { id: 'hr-diagram', glossaryTerm: 'hr-diagram', title: 'HR diagram', icon: ChartScatter, boxed: true, render: hrScatter },
    { id: 'mass', glossaryTerm: 'mass', title: 'Mass (M☉)', icon: ChartColumn, binned: true, render: solarHistogram(knownMass, 'M☉', 'a mass') },
    { id: 'radius', glossaryTerm: 'radius', title: 'Radius (R☉)', icon: ChartColumn, binned: true, render: solarHistogram((star) => star.radius_solar, 'R☉', 'a radius') },
    { id: 'luminosity', glossaryTerm: 'solar-luminosity', title: 'Luminosity (L☉)', icon: ChartColumn, binned: true, render: solarHistogram((star) => star.luminosity_solar, 'L☉', 'a luminosity') },
    { id: 'temperature', glossaryTerm: 'temperature', title: 'Temperature (K)', icon: ChartColumn, binned: true, render: temperatureHistogram },
    { id: 'metallicity', glossaryTerm: 'metallicity', title: 'Metallicity (dex)', icon: ChartColumn, binned: true, render: metallicityHistogram },
    { id: 'apparent-magnitude', glossaryTerm: 'apparent-magnitude', title: 'Apparent magnitude', icon: ChartColumn, binned: true, render: apparentMagnitudeHistogram },
    { id: 'absolute-magnitude', glossaryTerm: 'absolute-magnitude', title: 'Absolute magnitude', icon: ChartColumn, binned: true, render: absoluteMagnitudeHistogram },
  ] },
  { id: 'subtypes', title: 'Subtypes', icon: Layers, sections: [
    { id: 'white-dwarf-classes', title: 'White dwarf classes', icon: ChartBar, render: whiteDwarfClassBars },
    { id: 'luminosity-classes', glossaryTerm: 'luminosity-class', title: 'Luminosity classes', icon: ChartBar, render: luminosityClassBars },
  ] },
  { id: 'compact-objects', title: 'Compact objects', icon: CircleDot, sections: [
    { id: 'compact-types', title: 'Object types', short: 'Compact object types', icon: ChartBar, render: graphOf(isCompact, typeBars(COMPACT_OBJECT_TYPES)) },
    distanceSection('compact-distance', 'Compact object distance', isCompact),
    { id: 'compact-mass', glossaryTerm: 'mass', title: 'Mass (M☉)', short: 'Compact object mass', icon: ChartColumn, binned: true, render: compactMassGraph },
    { id: 'compact-companions', glossaryTerm: 'binary', title: 'Companions', icon: ChartBar, render: graphOf(isCompact, companionBars) },
    { id: 'compact-orbit', glossaryTerm: 'orbital-period', title: 'Orbital period (days)', icon: ChartColumn, binned: true, render: logHistogram(isCompact, (star) => star.compact?.orbital_period_days, 'days', 'an orbital period') },
  ] },
  { id: 'pulsars', title: 'Pulsars', icon: Activity, sections: [
    { id: 'pulsar-classes', glossaryTerm: 'pulsar', title: 'Pulsar classes', icon: ChartBar, render: graphOf(isPulsar, pulsarClassBars) },
    { id: 'pulsar-spin', glossaryTerm: 'pulsar', title: 'Pulsar spin and slowdown', icon: ChartScatter, boxed: true, render: graphOf(isPulsar, pulsarSpinScatter) },
    { id: 'pulsar-period', glossaryTerm: 'rotation', title: 'Pulsar rotation period (s)', icon: ChartColumn, binned: true, render: logHistogram(isPulsar, (star) => star.compact?.rotation_period_s, 's', 'a rotation period') },
    { id: 'pulsar-age', glossaryTerm: 'characteristic-age', title: 'Characteristic age (years)', short: 'Pulsar characteristic age', icon: ChartColumn, binned: true, render: logHistogram(isPulsar, (star) => star.compact?.characteristic_age_yr, 'years', 'a characteristic age') },
    { id: 'pulsar-field', glossaryTerm: 'magnetic-field', title: 'Pulsar magnetic field (G)', icon: ChartColumn, binned: true, render: logHistogram(isPulsar, (star) => star.compact?.surface_magnetic_field_gauss, 'G', 'a magnetic field') },
    { id: 'pulsar-speed', glossaryTerm: 'transverse-velocity', title: 'Speed across the sky (km/s)', short: 'Pulsar speed across the sky', icon: ChartColumn, binned: true, render: logHistogram(isPulsar, (star) => star.compact?.transverse_velocity_kms, 'km/s', 'a measured speed') },
    distanceSection('pulsar-distance', 'Pulsar distance', isPulsar),
  ] },
  { id: 'nebulae', title: 'Nebulae and clouds', icon: Cloud, sections: [
    { id: 'nebula-types', title: 'Nebula and cloud types', icon: ChartBar, render: graphOf(isNebulous, typeBars(nebulaTypes)) },
    distanceSection('nebula-distance', 'Nebula distance', isNebulous),
    { id: 'nebula-width', title: ({ distanceUnit }) => `Width (${distanceUnit})`, short: 'Nebula width', icon: ChartColumn, binned: true, render: graphOf(isNebulous, nebulaWidthHistogram) },
    { id: 'nebula-apparent-size', glossaryTerm: 'apparent-size', title: 'Apparent size (arcminutes)', icon: ChartColumn, binned: true, render: logHistogram((star) => !!angularSize(star), angularSize, 'arcminutes', 'an apparent size', [{ value: Math.log10(31), icon: Moon, label: 'Full Moon' }]) },
    { id: 'dark-nebula-opacity', title: 'Dark nebula opacity', icon: ChartBar, render: graphOf((star) => !!star.dark_nebula, opacityClassBars) },
    { id: 'cloud-mass', glossaryTerm: 'molecular_cloud', title: 'Molecular cloud mass (M☉)', icon: ChartColumn, binned: true, render: logHistogram(isCloud, (star) => star.mass_solar, 'M☉', 'a mass') },
    { id: 'cloud-mass-width', title: 'Molecular cloud mass and width', icon: ChartScatter, boxed: true, render: graphOf(isCloud, widthScatter('Mass', 'M☉', (star) => star.mass_solar)) },
    { id: 'remnant-age-width', title: 'Supernova remnant age and width', icon: ChartScatter, boxed: true, render: graphOf((star) => !!star.nebula?.remnant, widthScatter('Age', 'years', remnantAge, ['Uncertain ages show at the middle of their range'])) },
  ] },
  { id: 'star-clusters', title: 'Star clusters', icon: StarCluster, sections: [
    { id: 'cluster-types', glossaryTerm: 'star-cluster', title: 'Cluster types', icon: ChartBar, render: graphOf(isCluster, typeBars(STAR_CLUSTER_OBJECT_TYPES)) },
    { id: CLUSTER_ORBITS_ID, title: 'Orbits around the Milky Way', short: 'Cluster orbits', icon: Orbit, render: graphOf(isCluster, clusterOrbitMap) },
    distanceSection('cluster-distance', 'Cluster distance', isCluster),
    { id: 'cluster-age', glossaryTerm: 'age', title: 'Age (years)', short: 'Cluster age', icon: ChartColumn, binned: true, render: logHistogram(isCluster, clusterAge, 'years', 'an age') },
    { id: 'cluster-mass', glossaryTerm: 'mass', title: 'Mass (M☉)', short: 'Cluster mass', icon: ChartColumn, binned: true, render: logHistogram(isCluster, (star) => star.cluster?.mass_solar, 'M☉', 'a mass') },
    { id: 'cluster-radius', title: ({ distanceUnit }) => `Half-light radius (${distanceUnit})`, short: 'Cluster half-light radius', icon: ChartColumn, binned: true, render: graphOf(isCluster, clusterRadiusHistogram) },
    { id: 'cluster-metallicity', glossaryTerm: 'metallicity', title: 'Metallicity (dex)', short: 'Cluster metallicity', icon: ChartColumn, binned: true, render: graphOf(isCluster, clusterMetallicityHistogram) },
    { id: 'cluster-magnitude', glossaryTerm: 'absolute-magnitude', title: 'Absolute magnitude', short: 'Cluster absolute magnitude', icon: ChartColumn, binned: true, render: graphOf(isCluster, clusterMagnitudeHistogram) },
    { id: 'cluster-age-metallicity', title: 'Age and metallicity', short: 'Cluster age and metallicity', icon: ChartScatter, boxed: true, render: graphOf(isCluster, clusterAgeMetallicityScatter) },
    { id: 'cluster-mass-radius', title: 'Mass and size', short: 'Cluster mass and size', icon: ChartScatter, boxed: true, render: graphOf(isCluster, clusterMassRadiusScatter) },
  ] },
  { id: 'galaxies', title: 'Galaxies', icon: Galaxy, sections: [
    { id: 'galaxy-types', glossaryTerm: 'galaxy', title: 'Galaxy types', icon: ChartBar, render: graphOf(isGalaxy, galaxyTypeBars) },
    distanceSection('galaxy-distance', 'Galaxy distance', isGalaxy),
    { id: 'galaxy-diameter', title: ({ distanceUnit }) => `Diameter (${distanceUnit})`, short: 'Galaxy diameter', icon: ChartColumn, binned: true, render: graphOf(isGalaxy, galaxyDiameterHistogram) },
    { id: 'galaxy-magnitude', glossaryTerm: 'absolute-magnitude', title: 'Absolute magnitude', short: 'Galaxy absolute magnitude', icon: ChartColumn, binned: true, render: graphOf(isGalaxy, galaxyMagnitudeHistogram) },
    { id: 'galaxy-velocity', glossaryTerm: 'radial-velocity', title: 'Radial velocity (km/s)', short: 'Galaxy radial velocity', icon: ChartColumn, binned: true, render: graphOf(isOtherGalaxy, galaxyVelocityHistogram) },
    { id: 'hubble-diagram', glossaryTerm: 'redshift', title: 'Hubble diagram', icon: ChartScatter, boxed: true, render: graphOf(isOtherGalaxy, hubbleDiagram) },
    { id: 'galaxy-size-brightness', title: 'Diameter and brightness', icon: ChartScatter, boxed: true, render: graphOf(isGalaxy, galaxySizeScatter) },
  ] },
]
const allSections = topics.flatMap((topic) => topic.sections)

/** An icon button in a graph's heading, named by `label` where its title is too short. */
function headingButton(icon: IconNode, title: string, { label, className = '', disabled = false, pressed }: { label?: string; className?: string; disabled?: boolean; pressed?: boolean }): HTMLButtonElement {
  const button = Object.assign(document.createElement('button'), { type: 'button', className: `panel-lock quiet-button ${className}`.trim(), title, disabled })
  if (label) button.setAttribute('aria-label', label)
  if (pressed !== undefined) button.setAttribute('aria-pressed', String(pressed))
  button.append(svg(icon, 16))
  return button
}

// Collapsed sections persist for the browser session.
const COLLAPSED_STORAGE_KEY = 'star-view-graph-sections-collapsed'

function readCollapsed(): Set<string> {
  try {
    const stored: unknown = JSON.parse(sessionStorage.getItem(COLLAPSED_STORAGE_KEY) ?? '[]')
    return new Set(Array.isArray(stored) ? stored.filter((id): id is string => typeof id === 'string') : [])
  } catch {
    return new Set()
  }
}

export function initializeGraphs(signal: AbortSignal, options: () => GraphOptions) {
  const panel = document.getElementById('graphs-panel')!
  const terms = document.getElementById('graphs-terms')!
  const heading = document.getElementById('graphs-title')!
  const sections = document.getElementById('graphs-sections')!
  const toggleAll = document.getElementById('graphs-collapse-all')!
  const filterBar = document.getElementById('graphs-filter')!
  const filterList = document.getElementById('graphs-filter-list')!
  const clear = document.getElementById('graphs-clear')!
  const expand = document.getElementById('graphs-filter-expand')!
  const collapsed = readCollapsed()
  const linearSections = new Set<string>()
  // Dot colors per globe; absent means one shared color.
  const colorings = new Map<string, GlobeColoring>()
  // Globes showing motion relative to nearby stars; the others show it relative to the reference.
  const restFrames = new Set<string>()
  // Bin shifts per histogram, from fewest to most bins; absent means the default.
  const binShifts = new Map<string, number>()
  // Range per zoomed scatter plot; it holds while boxes change, so a box stays put under the pointer.
  const zooms = new Map<string, readonly number[]>()
  // Column zoom per histogram, as its scale and the shown start; absent means unzoomed.
  const histogramZooms = new Map<string, { scale: number; start: number }>()
  // The scene camera's orientation, the globes that turn with it and the rotations of the others, which start from the camera's.
  const camera = new Quaternion()
  const following = new Set<string>()
  const turns = new Map<string, Quaternion>()
  let orbitKind: OrbitKind = 'globular_cluster', orbitZoom = 0, sceneOrbits = false
  let shownOrbits: GraphOrbits | null = null
  // Time runs every frame, so it only moves the orbits already shown.
  const orbitClock = newOrbitClock(() => {
    if (shownOrbits) showOrbits(shownOrbits = { ...shownOrbits, years: orbitClock.years, trips: orbitClock.trips })
  })
  const showOrbits = options().onShowOrbits
  const showSceneOrbits = (frame: boolean) => {
    shownOrbits = sceneOrbits ? {
      clusters: orbitingClusters(options().items.map(({ star }) => star), orbitKind), highlighted: new Set(filters.get(CLUSTER_ORBITS_ID)?.keys()), years: orbitClock.years, trips: orbitClock.trips,
    } : null
    showOrbits(shownOrbits, frame && sceneOrbits)
    renderFilterBar()
  }
  // Selected bars per graph: the same graph combines with "or", different graphs with "and".
  const filters = new Map<string, Map<string, Selection>>()
  let selected = topics[0]!

  const sectionId = (element: Element) => element.closest<HTMLElement>('[data-section]')!.dataset.section!
  const saveCollapsed = () => {
    try { sessionStorage.setItem(COLLAPSED_STORAGE_KEY, JSON.stringify([...collapsed])) } catch {}
  }
  const syncToggleAll = () => {
    const allCollapsed = selected.sections.every(({ id }) => collapsed.has(id))
    const label = `${allCollapsed ? 'Expand' : 'Collapse'} all graphs`
    toggleAll.setAttribute('aria-expanded', String(!allCollapsed))
    toggleAll.setAttribute('aria-label', label)
    toggleAll.title = label
    toggleAll.replaceChildren(svg(allCollapsed ? ChevronsUpDown : ChevronsDownUp))
  }
  /** Tests objects against the current selections, except those of one graph; the lists are built once, as thousands of objects run through them. */
  const matcher = (except?: string): ObjectTest => {
    const groups = [...filters].filter(([id]) => id !== except).map(([, chosen]) => [...chosen.values()])
    return (star, distancePc) => groups.every((chosen) => chosen.some(({ test }) => test(star, distancePc)))
  }
  const setExpanded = (expanded: boolean) => {
    filterBar.toggleAttribute('data-expanded', expanded)
    expand.setAttribute('aria-expanded', String(expanded))
  }
  // Lists each topic's selections and the orbits in the 3D view, so those set elsewhere stay visible; a click opens that topic. The list folds up again once cleared.
  const renderFilterBar = () => {
    filterBar.hidden = !filters.size && !sceneOrbits
    if (filterBar.hidden) setExpanded(false)
    const clears = !sceneOrbits ? 'Clear graph filter' : filters.size ? 'Clear graph filter and hide orbits' : 'Hide orbits'
    clear.setAttribute('aria-label', clears)
    clear.title = clears
    filterList.replaceChildren(...topics.flatMap((topic) => {
      const active = topic.sections.filter(({ id }) => filters.has(id))
      const orbits = sceneOrbits && topic.sections.some(({ id }) => id === CLUSTER_ORBITS_ID)
      if (!active.length && !orbits) return []
      const button = document.createElement('button')
      button.type = 'button'
      button.dataset.topic = topic.id
      const name = document.createElement('span')
      name.textContent = `${topic.title}: `
      button.append(name, ...active.map(({ id, title, short }, index) => Object.assign(document.createElement('b'), {
        textContent: `${index ? ' · ' : ''}${short ?? (typeof title === 'string' ? title.replace(/ \(.*\)$/, '') : '')} ${[...filters.get(id)!.values()].map(({ label }) => label).join(', ')}`,
      })))
      if (orbits) button.append(Object.assign(document.createElement('b'), { textContent: `${active.length ? ' · ' : ''}${orbitKind === 'open_cluster' ? 'Open' : 'Globular'} orbits in 3D view` }))
      // Long selections end in an ellipsis; the title holds them in full.
      button.title = `Show ${button.textContent}`
      return [button]
    }))
  }
  const applyFilters = () => {
    renderFilterBar()
    options().onFilter(filters.size ? matcher() : null)
    if (sceneOrbits) showSceneOrbits(false)
  }
  // A moved or resized box replaces the selection it `replaces`.
  const toggleSelection = (section: string, select: Selection, replaces?: string) => {
    const chosen = filters.get(section) ?? new Map<string, Selection>()
    if (replaces !== undefined) chosen.delete(replaces)
    if (replaces === undefined && chosen.has(select.key)) chosen.delete(select.key)
    else chosen.set(select.key, select)
    if (chosen.size) filters.set(section, chosen)
    else filters.delete(section)
    applyFilters()
  }

  terms.replaceChildren(...topics.map((topic) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'glossary-term'
    button.append(
      Object.assign(document.createElement('span'), { className: 'glossary-term-icon', title: topic.title }),
      Object.assign(document.createElement('span'), { className: 'glossary-term-label', textContent: topic.title }),
    )
    button.firstElementChild!.append(svg(topic.icon, 16))
    button.dataset.topic = topic.id
    button.setAttribute('aria-controls', 'graphs-detail')
    return button
  }))

  const view = (items: readonly GraphItem[]): GraphView => {
    const objects = items.map(({ star }) => star)
    return { items, objects, stellar: objects.filter(isStellar) }
  }
  // A globe that doesn't follow the scene keeps the camera's orientation from when it first showed.
  const globeTurn = (id: string) => {
    if (!turns.has(id)) turns.set(id, camera.clone().invert())
    return turns.get(id)!
  }
  // Each graph applies every other graph's selection but not its own, so its alternatives stay visible; the full view shows behind when they narrow it.
  // Graphs without a selection share one narrowed view. A collapsed graph needs only its heading, so it skips the filtering.
  const contextsFor = (graphOptions: GraphOptions) => {
    const full = view(graphOptions.items)
    const narrow = (except?: string) => {
      const matches = matcher(except), items = full.items.filter(({ star, distancePc }) => matches(star, distancePc))
      return items.length < full.items.length ? view(items) : full
    }
    let shared: GraphView | undefined
    return ({ id, globe }: GraphSection): GraphContext => {
      const shown = !filters.size || collapsed.has(id) ? full : filters.has(id) ? narrow(id) : (shared ??= narrow())
      return {
        ...graphOptions, ...shown, full: shown === full ? null : full, chosen: [...filters.get(id)?.values() ?? []],
        logScale: !linearSections.has(id), bins: binShifts.get(id) ?? 0, zoom: zooms.get(id) ?? null,
        turn: id === CLUSTER_ORBITS_ID ? turns.get(id) ?? ORBIT_TURN : !globe ? null : following.has(id) ? camera.clone().invert() : globeTurn(id), coloring: colorings.get(id) ?? 'plain',
        motionReference: restFrames.has(id) ? 'lsr' : 'reference', orbitKind, orbitZoom, orbitClock, sceneOrbits,
      }
    }
  }
  const renderBody = (body: HTMLElement, section: GraphSection, context: GraphContext) => {
    const chosen = filters.get(section.id)
    const content = context.objects.length ? section.render(context) : []
    body.replaceChildren(...(content.length ? content : [hint('No matching objects.')]))
    for (const button of body.querySelectorAll<HTMLElement>('[data-select]')) button.setAttribute('aria-pressed', String(!!chosen?.has(button.dataset.select!)))
    const zoomOut = body.parentElement?.querySelector<HTMLButtonElement>('.graph-orbits-out')
    if (zoomOut && body.querySelector('.graph-orbits[data-whole]')) zoomOut.disabled = true
    const zoom = histogramZooms.get(section.id), columns = body.querySelector('.graph-columns-view')
    if (zoom && columns) setColumnZoom(columns, zoom.scale, zoom.start)
    const slider = body.parentElement?.querySelector<HTMLInputElement>('.graph-bins > input')
    if (slider) slider.setAttribute('aria-valuetext', `${body.querySelectorAll('.graph-bin').length} bars`)
  }
  // Collapsed graphs stay empty until they open.
  const drawBody = (details: HTMLElement) => {
    const section = selected.sections.find(({ id }) => id === details.dataset.section)!
    renderBody(details.querySelector<HTMLElement>('.graph-body')!, section, contextsFor(options())(section))
  }
  const render = () => {
    const contextFor = contextsFor(options())
    for (const button of terms.querySelectorAll<HTMLButtonElement>('button')) {
      button.setAttribute('aria-current', String(button.dataset.topic === selected.id))
    }
    heading.textContent = selected.title
    // Redrawing after a selection keeps the graph in view.
    const scroll = sections.scrollTop
    sections.replaceChildren(...selected.sections.map((section) => {
      const context = contextFor(section)
      const chosen = filters.get(section.id)
      const details = document.createElement('details')
      details.className = 'planet-atmosphere graph-section'
      details.dataset.section = section.id
      details.open = !collapsed.has(section.id)
      const summary = document.createElement('summary')
      summary.className = 'card-subgroup-heading'
      const title = document.createElement('span')
      title.className = 'graph-section-title'
      title.textContent = title.title = typeof section.title === 'string' ? section.title : section.title(context)
      if (section.glossaryTerm) {
        const term = Object.assign(document.createElement('button'), { type: 'button', className: 'mass-metric-help', textContent: title.textContent })
        term.dataset.glossaryTerm = section.glossaryTerm
        title.replaceChildren(term)
      }
      const chevron = svg(ChevronUp)
      chevron.classList.add('graph-section-chevron')
      // The selection follows the title, or wraps below it when space runs out.
      const label = document.createElement('span')
      label.className = 'graph-section-label'
      label.append(title)
      if (chosen) {
        const filter = document.createElement('span')
        filter.className = 'graph-section-filter'
        filter.textContent = [...chosen.values()].map(({ label }) => label).join(', ')
        filter.title = filter.textContent
        label.append(filter)
      }
      summary.append(svg(section.icon), label)
      if (section.scalable) {
        summary.append(choiceButtons('scale', 'Axis scale', context.logScale ? 'Log' : 'Linear', [['Log', 'Log', 'Logarithmic axis'], ['Linear', 'Linear', 'Linear axis']]))
      }
      // Fewer bars to the left, more to the right; the default sits in the middle.
      if (section.binned) {
        const bins = Object.assign(document.createElement('span'), { className: 'graph-bins' })
        const slider = Object.assign(document.createElement('input'), { type: 'range', min: '-4', max: '4', step: '1', value: String(context.bins), title: 'Fewer or more bars' })
        slider.setAttribute('aria-label', 'Number of bars')
        bins.append(
          slider,
          headingButton(RotateCcw, 'Reset bars', { label: 'Reset number of bars', disabled: !context.bins }),
          headingButton(ZoomOut, 'Reset zoom', { label: 'Reset bar zoom', className: 'graph-unzoom', disabled: !histogramZooms.has(section.id) }),
        )
        summary.append(bins)
      }
      if (section.boxed) {
        const controls = Object.assign(document.createElement('span'), { className: 'graph-reset' })
        const zoomed = zooms.has(section.id)
        controls.append(
          headingButton(zoomed ? ZoomOut : ZoomIn, zoomed ? 'Zoom out' : 'Zoom in', { className: 'graph-zoom', pressed: zoomed }),
          headingButton(RotateCcw, 'Clear boxes and zoom', { label: 'Clear drawn boxes and zoom', disabled: !chosen && !zoomed }),
        )
        summary.append(controls)
      }
      if (section.globe) {
        const coloring = choiceButtons('coloring', 'Dot colors', context.coloring, [
          ['plain', 'No filter', 'One color for every object'], ['temperature', 'Temperature', 'Color dots by temperature'], ['velocity', 'Radial velocity', 'Color dots by radial velocity'],
        ])
        coloring.classList.add('graph-coloring')
        const controls = Object.assign(document.createElement('span'), { className: 'graph-reset' })
        controls.append(
          headingButton(Rotate3d, 'Turn with the 3D view', { className: 'graph-follow', pressed: following.has(section.id) }),
          headingButton(RotateCcw, 'Clear cones', { label: 'Clear drawn cones', disabled: !chosen }),
        )
        summary.append(coloring, choiceButtons('motionReference', 'Motion relative to', context.motionReference, [
          ['reference', context.referenceName, `Motion relative to ${context.referenceName}`],
          ['lsr', 'Nearby stars', 'Motion relative to the average of the stars around the Sun, the local standard of rest'],
        ]), controls)
      }
      if (section.id === CLUSTER_ORBITS_ID) {
        const controls = Object.assign(document.createElement('span'), { className: 'graph-reset' })
        controls.append(
          headingButton(ZoomOut, 'Zoom out', { className: 'graph-orbits-out', disabled: orbitZoom <= -ORBIT_ZOOM_STEPS }),
          headingButton(ZoomIn, 'Zoom in', { className: 'graph-orbits-in', disabled: orbitZoom >= ORBIT_ZOOM_STEPS }),
          headingButton(RotateCcw, 'Reset view and selection', { disabled: !chosen && !orbitZoom && !turns.has(section.id) }),
        )
        summary.append(choiceButtons('orbitKind', 'Cluster type', orbitKind, [['globular_cluster', 'Globular', 'Globular clusters'], ['open_cluster', 'Open', 'Open clusters']]), controls)
      }
      summary.append(chevron)
      const body = document.createElement('div')
      body.className = 'graph-body'
      details.append(summary, body)
      if (details.open) renderBody(body, section, context)
      return details
    }))
    sections.scrollTop = scroll
    syncToggleAll()
  }
  // The bar slider holds off the full redraw, which would replace it mid-drag.
  let holdRedraw = false
  const refresh = () => { if (!panel.hidden && !holdRedraw) render() }
  // New bars reset the graph's selection; only graph bodies redraw, so a slider drag continues.
  const setBins = (slider: HTMLInputElement, value: number) => {
    const details = slider.closest<HTMLElement>('[data-section]')!
    const id = details.dataset.section!
    slider.value = String(value)
    if (value) binShifts.set(id, value)
    else binShifts.delete(id)
    slider.parentElement!.querySelector('button')!.disabled = !value
    // Without this graph's selection, every other graph counts more objects.
    const cleared = filters.delete(id)
    if (cleared) {
      details.querySelector('.graph-section-filter')?.remove()
      holdRedraw = true
      applyFilters()
      holdRedraw = false
    }
    const contextFor = contextsFor(options())
    for (const section of selected.sections) {
      if (collapsed.has(section.id) || (!cleared && section.id !== id)) continue
      renderBody(sections.querySelector<HTMLElement>(`[data-section="${section.id}"] > .graph-body`)!, section, contextFor(section))
    }
  }

  const selectTopic = (event: Event) => {
    const id = event.target instanceof Element ? event.target.closest<HTMLButtonElement>('button')?.dataset.topic : undefined
    const topic = topics.find((candidate) => candidate.id === id)
    if (!topic || topic === selected) return
    selected = topic
    render()
    sections.scrollTop = 0
  }
  terms.addEventListener('click', selectTopic, { signal })
  filterList.addEventListener('click', selectTopic, { signal })
  // Selecting a bar narrows the 3D view; the resulting refresh re-renders every graph.
  sections.addEventListener('click', (event) => {
    const target = event.target
    if (!(target instanceof Element)) return
    // Dot colors leave the selection alone.
    const coloring = target.closest<HTMLElement>('[data-coloring]')
    if (coloring) {
      const id = sectionId(coloring)
      const value = coloring.dataset.coloring as GlobeColoring
      if (value !== (colorings.get(id) ?? 'plain')) {
        colorings.set(id, value)
        render()
      }
      sections.querySelector<HTMLElement>(`[data-section="${id}"] [data-coloring="${coloring.dataset.coloring}"]`)?.focus()
      return
    }
    // A cone means another set of objects relative to another frame, so switching it clears the cones.
    const frame = target.closest<HTMLElement>('[data-motion-reference]')
    if (frame) {
      const id = sectionId(frame)
      const lsr = frame.dataset.motionReference === 'lsr'
      if (lsr !== restFrames.has(id)) {
        if (lsr) restFrames.add(id)
        else restFrames.delete(id)
        if (filters.delete(id)) applyFilters()
        else render()
      }
      sections.querySelector<HTMLElement>(`[data-section="${id}"] [data-motion-reference="${frame.dataset.motionReference}"]`)?.focus()
      return
    }
    if (target.closest('[data-scene-orbits]')) {
      sceneOrbits = !sceneOrbits
      // A locked card stays open and moves the view's center beside it, where the orbits are in full view.
      if (sceneOrbits) options().lock()
      showSceneOrbits(true)
      render()
      sections.querySelector<HTMLElement>('[data-scene-orbits]')?.focus()
      return
    }
    // The other type's orbits leave the map, so switching clears the selection.
    const kind = target.closest<HTMLElement>('[data-orbit-kind]')
    if (kind) {
      if (kind.dataset.orbitKind !== orbitKind) {
        orbitKind = kind.dataset.orbitKind as OrbitKind
        // The types reach differently far out.
        orbitZoom = Math.max(orbitZoom, 0)
        if (filters.delete(CLUSTER_ORBITS_ID)) applyFilters()
        else {
          if (sceneOrbits) showSceneOrbits(false)
          render()
        }
      }
      sections.querySelector<HTMLElement>(`[data-orbit-kind="${orbitKind}"]`)?.focus()
      return
    }
    const scale = target.closest<HTMLElement>('[data-scale]')
    if (scale) {
      const id = sectionId(scale)
      const linear = scale.dataset.scale === 'Linear'
      if (linear !== linearSections.has(id)) {
        if (linear) linearSections.add(id)
        else linearSections.delete(id)
        histogramZooms.delete(id)
        // New bars reset the graph's selection; applying that redraws every graph.
        if (filters.delete(id)) applyFilters()
        else render()
      }
      sections.querySelector<HTMLElement>(`[data-section="${id}"] [data-scale="${scale.dataset.scale}"]`)?.focus()
      return
    }
    // Bar controls sit in the section heading but do not toggle it.
    const bins = target.closest('.graph-bins')
    if (bins) {
      event.preventDefault()
      const slider = bins.querySelector('input')!
      const button = target.closest('button')
      if (button?.classList.contains('graph-unzoom')) {
        const columns = bins.closest('[data-section]')!.querySelector('.graph-columns-view')
        if (columns) setColumnZoom(columns, 1, 0)
        else histogramZooms.delete(sectionId(bins))
        button.disabled = true
        slider.focus()
      } else if (button) {
        setBins(slider, 0)
        slider.focus()
      }
      return
    }
    const clearBoxes = target.closest('.graph-reset')
    if (clearBoxes) {
      event.preventDefault()
      const button = target.closest('button')
      const id = sectionId(clearBoxes)
      if (id === CLUSTER_ORBITS_ID) {
        if (!button) return
        const step = button.classList.contains('graph-orbits-in') ? 1 : button.classList.contains('graph-orbits-out') ? -1 : 0
        orbitZoom = step && orbitZoom + step
        if (!step) turns.delete(id)
        if (!step && filters.delete(id)) applyFilters()
        else render()
        // The redraw replaces the button; zooming often takes several presses.
        if (step) sections.querySelector<HTMLElement>(`.graph-orbits-${step > 0 ? 'in' : 'out'}`)?.focus()
        return
      }
      const plotSelector = `[data-section="${id}"] .graph-plot`
      let plot = sections.querySelector<HTMLElement>(plotSelector)
      if (button?.classList.contains('graph-zoom')) {
        // Zooming a collapsed graph needs its axes.
        if (!plot) {
          drawBody(clearBoxes.closest<HTMLElement>('[data-section]')!)
          plot = sections.querySelector<HTMLElement>(plotSelector)
        }
        if (!zooms.delete(id) && plot) zooms.set(id, zoomWindow(plot))
        render()
      } else if (button?.classList.contains('graph-follow')) {
        // A globe keeps its turn when it stops following; following the scene keeps the card open while the scene is used.
        if (following.delete(id)) turns.set(id, plot ? globes.get(plot)!.turn : camera.clone().invert())
        else {
          following.add(id)
          options().lock()
        }
        render()
      } else if (button) {
        const zoomed = zooms.delete(id)
        if (filters.delete(id)) applyFilters()
        else if (zoomed) render()
      }
      return
    }
    const remove = target.closest<HTMLElement>('.graph-brush-remove')
    if (remove) {
      const section = sectionId(remove)
      toggleSelection(section, filters.get(section)!.get(remove.closest<HTMLElement>('[data-key]')!.dataset.key!)!)
      return
    }
    const button = target.closest<HTMLElement>('[data-select]')
    const select = button && selections.get(button)
    if (select) toggleSelection(sectionId(button), select)
  }, { signal })
  // Zooms a histogram's columns so the point `anchor` of the range shows `at` across the width, keeping the shown part within the range;
  // the closest zoom still shows four bins.
  const setColumnZoom = (columns: Element, scale: number, anchor: number, at = 0) => {
    const details = columns.closest<HTMLElement>('[data-section]')!
    scale = clamp(scale, 1, Math.max(1, columns.querySelectorAll('.graph-bin').length / 4))
    const start = clamp(anchor - at / scale, 0, 1 - 1 / scale)
    if (scale > 1) histogramZooms.set(details.dataset.section!, { scale, start })
    else histogramZooms.delete(details.dataset.section!)
    columnZooms.get(columns)!(scale, start)
    details.querySelector<HTMLButtonElement>('.graph-unzoom')!.disabled = scale <= 1
  }
  const columnZoom = (columns: Element) => histogramZooms.get(sectionId(columns)) ?? { scale: 1, start: 0 }
  // Two fingers zoom a histogram's columns around their middle and slide them; one finger or a mouse slides them alone, while vertical swipes still scroll.
  // Capture starts only once a pointer moves, and a slide keeps its click from selecting a column.
  const columnPointers = new Map<number, number>()
  let columnGesture: { columns: HTMLElement; scale: number; start: number; pointers: number[]; slid: boolean } | null = null
  let slidColumns = false
  const fromPointers = (columns: HTMLElement) => {
    columnGesture = { columns, ...columnZoom(columns), pointers: [...columnPointers.values()], slid: columnGesture?.slid ?? false }
  }
  sections.addEventListener('click', (event) => {
    if (slidColumns) event.stopPropagation()
    slidColumns = false
  }, { signal, capture: true })
  sections.addEventListener('pointerdown', (event) => {
    slidColumns = false
    // A redraw mid-gesture leaves its columns behind.
    if (columnGesture && !columnGesture.columns.isConnected) {
      columnPointers.clear()
      columnGesture = null
    }
    const columns = event.target instanceof Element ? event.target.closest<HTMLElement>('.graph-columns-view') : null
    if (!columns || (columnGesture && columnGesture.columns !== columns) || columnPointers.size > 1 || event.button) return
    columnPointers.set(event.pointerId, event.clientX)
    const first = !columnGesture
    fromPointers(columns)
    if (!first) return
    const move = (moveEvent: PointerEvent) => {
      if (!columnPointers.has(moveEvent.pointerId) || !columnGesture) return
      columnPointers.set(moveEvent.pointerId, moveEvent.clientX)
      const { scale, start, pointers } = columnGesture, now = [...columnPointers.values()]
      const bounds = columns.getBoundingClientRect()
      const middle = (xs: readonly number[]) => ((xs[0]! + xs[xs.length - 1]!) / 2 - bounds.left) / bounds.width
      const spread = (xs: readonly number[]) => Math.abs(xs[0]! - xs[xs.length - 1]!)
      if (!columnGesture.slid && Math.abs(middle(now) - middle(pointers)) * bounds.width + Math.abs(spread(now) - spread(pointers)) < 6) return
      if (!columnGesture.slid) for (const id of columnPointers.keys()) columns.setPointerCapture(id)
      columnGesture.slid = true
      // The point of the range under the fingers' middle stays under it.
      setColumnZoom(columns, now.length > 1 && spread(pointers) ? scale * spread(now) / spread(pointers) : scale, start + middle(pointers) / scale, middle(now))
    }
    const finish = (finishEvent: PointerEvent) => {
      if (!columnPointers.delete(finishEvent.pointerId)) return
      if (columnPointers.size) {
        fromPointers(columns)
        return
      }
      slidColumns = !!columnGesture?.slid
      columnGesture = null
      columns.removeEventListener('pointermove', move)
      columns.removeEventListener('pointerup', finish)
      columns.removeEventListener('pointercancel', finish)
    }
    columns.addEventListener('pointermove', move)
    columns.addEventListener('pointerup', finish)
    columns.addEventListener('pointercancel', finish)
  }, { signal })
  // A trackpad pinch zooms the columns around the pointer, and a sideways swipe slides zoomed columns.
  sections.addEventListener('wheel', (event) => {
    const columns = event.target instanceof Element ? event.target.closest<HTMLElement>('.graph-columns-view') : null
    if (!columns) return
    const { scale, start } = columnZoom(columns), bounds = columns.getBoundingClientRect()
    const at = (event.clientX - bounds.left) / bounds.width
    if (event.ctrlKey) setColumnZoom(columns, scale * Math.exp(-event.deltaY / 100), start + at / scale, at)
    else if (scale > 1 && Math.abs(event.deltaX) > Math.abs(event.deltaY)) setColumnZoom(columns, scale, start + event.deltaX / bounds.width / scale)
    else return
    event.preventDefault()
  }, { signal, passive: false })
  // Zooming doubles both axes around the drawn boxes, or the plot center without any, so a box covers four times its area; the window stays within the plot.
  const zoomWindow = (plot: HTMLElement) => {
    // A collapsed graph has no size, so it zooms into the center.
    const bounds = plot.getBoundingClientRect(), boxes = bounds.width ? [...plot.querySelectorAll('.graph-brush')].map((box) => box.getBoundingClientRect()) : []
    const start = (low: 'left' | 'top', high: 'right' | 'bottom', size: 'width' | 'height') => clamp((boxes.length
      ? ((Math.min(...boxes.map((box) => box[low])) + Math.max(...boxes.map((box) => box[high]))) / 2 - bounds[low]) / bounds[size] : 0.5) - 0.25, 0, 0.5)
    const x0 = start('left', 'right', 'width'), y0 = start('top', 'bottom', 'height')
    return brushes.get(plot)!(x0, y0, x0 + 0.5, y0 + 0.5).range!
  }
  // Dragging across a scatter plot adds the box to its selection. Dragging a box moves it and dragging its corner handle resizes it
  // from the opposite corner, both within the plot. Capture starts only once the pointer moves, so a plain click still reaches a box's remove button.
  sections.addEventListener('pointerdown', (event) => {
    const target = event.target instanceof Element ? event.target : null
    const plot = target?.closest<HTMLElement>('.graph-plot')
    const globe = plot && globes.get(plot)
    if (globe) {
      dragGlobe(event, plot, globe)
      return
    }
    const brush = plot && brushes.get(plot)
    if (!brush || !event.isPrimary || event.button || target!.closest('.graph-brush-remove')) return
    const bounds = plot.getBoundingClientRect()
    const at = ({ clientX, clientY }: { clientX: number; clientY: number }) => [clamp((clientX - bounds.left) / bounds.width, 0, 1), clamp((clientY - bounds.top) / bounds.height, 0, 1)] as const
    const existing = target!.closest<HTMLElement>('.graph-brush'), resizing = !!target!.closest('.graph-brush-resize')
    const frame = existing?.getBoundingClientRect()
    const [startX, startY] = at(event)
    const [left, top] = frame ? at({ clientX: frame.left, clientY: frame.top }) : [startX, startY]
    const [right, bottom] = frame ? at({ clientX: frame.right, clientY: frame.bottom }) : [startX, startY]
    let ends: readonly [number, number, number, number] | null = null
    const box = existing ?? Object.assign(document.createElement('span'), { className: 'graph-brush' })
    const move = (moveEvent: PointerEvent) => {
      const [x, y] = at(moveEvent)
      const dx = clamp(x - startX, -left, 1 - right), dy = clamp(y - startY, -top, 1 - bottom)
      const next = existing && !resizing ? [left + dx, top + dy, right + dx, bottom + dy] as const : [left, top, x, y] as const
      // A box needs some height and width, and a move some distance; smaller moves stay a click.
      if (!ends && (existing && !resizing ? Math.hypot(dx * bounds.width, dy * bounds.height) < 3
        : Math.abs(next[2] - next[0]) * bounds.width < 6 || Math.abs(next[3] - next[1]) * bounds.height < 6)) return
      if (!ends) {
        plot.setPointerCapture(event.pointerId)
        if (!existing) plot.append(box)
      }
      ends = next
      const [x0, y0, x1, y1] = next
      Object.assign(box.style, { left: `${Math.min(x0, x1) * 100}%`, top: `${Math.min(y0, y1) * 100}%`, right: `${(1 - Math.max(x0, x1)) * 100}%`, bottom: `${(1 - Math.max(y0, y1)) * 100}%` })
    }
    const finish = (finishEvent: PointerEvent) => {
      plot.removeEventListener('pointermove', move)
      plot.removeEventListener('pointerup', finish)
      plot.removeEventListener('pointercancel', finish)
      if (!existing) box.remove()
      if (ends && finishEvent.type === 'pointerup') toggleSelection(sectionId(plot), brush(...ends), existing?.dataset.key)
      // A cancelled move or resize puts the box back.
      else if (ends && existing) render()
    }
    plot.addEventListener('pointermove', move)
    plot.addEventListener('pointerup', finish)
    plot.addEventListener('pointercancel', finish)
  }, { signal })
  // Dragging a globe turns it away from the scene's view; dragging a cone moves it and its rim handle resizes it, both about the globe's center.
  // A click without a drag adds a cone there. Capture starts only once the pointer moves, so a plain click still reaches a cone's remove button.
  const dragGlobe = (event: PointerEvent, plot: HTMLElement, globe: Globe) => {
    const target = event.target as Element
    if (!event.isPrimary || event.button || target.closest('.graph-brush-remove')) return
    const id = sectionId(plot)
    const bounds = plot.getBoundingClientRect()
    // The pointer's point on the near side of the globe in its view, or on its rim from outside.
    const at = ({ clientX, clientY }: { clientX: number; clientY: number }) => {
      // The drawing fills the smaller side; the orbit map can be wider than tall.
      const scale = 1000 / Math.min(bounds.width, bounds.height) / GLOBE_RADIUS
      const x = (clientX - bounds.left - bounds.width / 2) * scale, y = (bounds.top + bounds.height / 2 - clientY) * scale
      const rim = Math.hypot(x, y)
      return rim > 1 ? new Vector3(x / rim, y / rim, 0) : new Vector3(x, y, Math.sqrt(1 - rim * rim))
    }
    const startTurn = globe.turn, inverse = startTurn.clone().invert(), start = at(event)
    const scene = (point: Vector3) => point.clone().applyQuaternion(inverse)
    const key = (target.closest('[data-key]') as HTMLElement | SVGElement | null)?.dataset.key
    const cone = globe.cones.find((candidate) => candidate.key === key), resizing = !!target.closest('.graph-brush-resize')
    const startCones = globe.cones
    let moved = false, edited: Cone | undefined, latest = event, frame = 0
    // Pointer moves redraw once per frame; the selection, which filters every view, changes only on release.
    const apply = () => {
      frame = 0
      const point = at(latest)
      if (!cone) {
        const turn = globe.select ? new Quaternion().setFromUnitVectors(start, point).multiply(startTurn) : turntable(startTurn, latest.clientX - event.clientX, latest.clientY - event.clientY, Math.min(bounds.width, bounds.height))
        following.delete(id)
        turns.set(id, turn)
        globe.draw(turn, globe.cones)
        return
      }
      edited = { ...cone, ...resizing
        ? { radius: clamp(Math.acos(clamp(scene(point).dot(cone.axis), -1, 1)) / RADIANS, 1, 90) }
        : { axis: cone.axis.clone().applyQuaternion(new Quaternion().setFromUnitVectors(scene(start), scene(point))) } }
      globe.draw(startTurn, startCones.map((candidate) => candidate === cone ? edited! : candidate))
    }
    const move = (moveEvent: PointerEvent) => {
      if (!moved && Math.hypot(moveEvent.clientX - event.clientX, moveEvent.clientY - event.clientY) < 3) return
      if (!moved) plot.setPointerCapture(event.pointerId)
      moved = true
      latest = moveEvent
      frame ||= requestAnimationFrame(apply)
    }
    const finish = (finishEvent: PointerEvent) => {
      if (frame) {
        cancelAnimationFrame(frame)
        apply()
      }
      plot.removeEventListener('pointermove', move)
      plot.removeEventListener('pointerup', finish)
      plot.removeEventListener('pointercancel', finish)
      const point = at(finishEvent)
      if (finishEvent.type !== 'pointerup') {
        if (moved) render()
      } else if (edited) {
        toggleSelection(id, globe.select!(edited.axis, edited.radius), cone!.key)
      } else if (moved) {
        // The heading shows the globe no longer follows the scene.
        render()
      } else if (!cone && point.z > 0 && globe.select) {
        // A cone matching one already drawn keeps it.
        const select = globe.select(scene(point), 15)
        toggleSelection(id, select, select.key)
      }
    }
    plot.addEventListener('pointermove', move)
    plot.addEventListener('pointerup', finish)
    plot.addEventListener('pointercancel', finish)
  }
  // Globes that follow the scene turn with each new camera orientation.
  const turn = (orientation: Quaternion) => {
    if (camera.equals(orientation)) return
    camera.copy(orientation)
    if (panel.hidden || !following.size) return
    for (const plot of sections.querySelectorAll<HTMLElement>('details[open] .graph-globe')) {
      const globe = globes.get(plot)!
      if (following.has(sectionId(plot))) globe.draw(camera.clone().invert(), globe.cones)
    }
  }
  sections.addEventListener('input', (event) => {
    if (event.target instanceof HTMLInputElement && event.target.closest('.graph-bins')) setBins(event.target, Number(event.target.value))
  }, { signal })
  expand.addEventListener('click', () => setExpanded(!filterBar.hasAttribute('data-expanded')), { signal })
  clear.addEventListener('click', () => {
    filters.clear()
    if (sceneOrbits) {
      sceneOrbits = false
      showSceneOrbits(false)
    }
    applyFilters()
  }, { signal })
  const save = (): SavedGraphSelection[] => [...filters].flatMap(([section, chosen]) => [...chosen.values()].map(({ key, label, range }) =>
    ({ section, key, label, ...(range && { range: range.map((end) => Number.isFinite(end) ? end : null) }) })))
  // Rebuilds saved selections from each graph's available data; selections without a matching entry are dropped.
  const restore = (saved: readonly SavedGraphSelection[]) => {
    filters.clear()
    const graphOptions = options()
    const context: GraphContext = { ...graphOptions, ...view(graphOptions.items), full: null, chosen: [], logScale: true, bins: 0, zoom: null, turn: camera.clone().invert(), coloring: 'plain', motionReference: 'reference', orbitKind: null, orbitZoom: 0, orbitClock: newOrbitClock(), sceneOrbits: false }
    const { objects } = context
    const rendered = new Map<string, HTMLElement>()
    for (const { section: id, key, label, range } of saved) {
      const section = allSections.find((candidate) => candidate.id === id)
      if (!section || !objects.length) continue
      let body = rendered.get(id)
      if (!body) {
        body = document.createElement('div')
        body.append(...section.render(context))
        rendered.set(id, body)
      }
      const columns = range && body.querySelector('.graph-columns, .graph-plot')
      const build = columns ? rangeSelections.get(columns) : undefined
      const ends = range?.map((end, index) => end ?? (index % 2 ? Infinity : -Infinity))
      // Views saved in this browser keep a range's key and label; view links leave them to the graph.
      const select = build && ends ? { ...build(...ends), ...key && { key, label } }
        : [...body.querySelectorAll('[data-select]')].map((element) => selections.get(element)).find((candidate) => candidate?.key === key)
      if (!select) continue
      if (!filters.has(id)) filters.set(id, new Map())
      filters.get(id)!.set(select.key, select)
      if (id === CLUSTER_ORBITS_ID) orbitKind = objects.find((star) => star.id === select.key)!.type as OrbitKind
      // A globe shows the frame its restored cones were drawn in.
      if (section.globe && select.range?.length === 4) restFrames.add(id)
      else if (section.globe) restFrames.delete(id)
    }
    applyFilters()
  }
  // Collapsed sections stay collapsed across view and color changes.
  sections.addEventListener('toggle', (event) => {
    const details = event.target as HTMLDetailsElement
    const body = details.querySelector('.graph-body')!
    if (details.open) {
      collapsed.delete(details.dataset.section!)
      if (!body.hasChildNodes()) drawBody(details)
    } else {
      collapsed.add(details.dataset.section!)
      body.replaceChildren()
    }
    saveCollapsed()
    syncToggleAll()
  }, { signal, capture: true })
  // Collapsing all applies to every topic, so the choice holds when switching topics.
  toggleAll.addEventListener('click', () => {
    const collapse = !selected.sections.every(({ id }) => collapsed.has(id))
    collapsed.clear()
    if (collapse) for (const { id } of allSections) collapsed.add(id)
    saveCollapsed()
    render()
  }, { signal })
  // A link to one graph opens its topic with the graph expanded and in view.
  const open = (section?: string) => {
    const topic = topics.find((candidate) => candidate.sections.some(({ id }) => id === section))
    if (topic) {
      selected = topic
      collapsed.delete(section!)
      saveCollapsed()
    }
    refresh()
    if (topic) sections.querySelector(`[data-section="${section}"]`)?.scrollIntoView({ block: 'nearest' })
  }
  return { open, refresh, save, restore, turn }
}
