import { Cloud, Galaxy, Sparkles, createElement, type IconNode } from 'lucide'
import { GALAXY_OBJECT_TYPES, isMolecularCloudObject, MOLECULAR_CLOUD_OBJECT_TYPES, NEBULA_OBJECT_TYPES, STAR_CLUSTER_OBJECT_TYPES, type ObjectType, type Star } from './catalog-model'
import { LIGHT_YEARS_PER_PARSEC, starDisplayColor, type DistanceUnit, type StarColorMode } from './astronomy'
import { constellationContains, constellationStarObjects, objectSkyPosition, projectConstellationPosition, projectedBoundaries, type ConstellationChart, type Point } from './constellations'
import { constellationStarDiameter, disposeConstellationStars, renderConstellationStars, type ConstellationMarker, type StarLook } from './constellation-star-appearance'
import { renderConstellationVisibility } from './constellation-visibility-card'
import { constellationGrid } from './constellation-grid'
import { constellationInfoAvailable, loadConstellationInfo } from './constellation-info'
import { intersects, placeNeighborNames, projectDirection, skyBasis, type Box, type ConstellationRegions, type NeighborSpots } from './constellation-regions'
import { createLoadError, loadWithRecovery } from './load-recovery'
import { streamWhenLoaded } from './content-stream'
import { infoSeeAlso, renderObjectInfoContent, type InfoInline, type ObjectInfo } from './object-info-content'
import { objectHipNumbers } from './designations'
import { attachPopoverTooltip } from './popover-tooltips'
import { MISSING_VALUE, quantity } from './format'
import { starComponentIdentity } from './star-systems'
import { svgNode as svg } from './spectral-chart'
import { hideTouchTooltip, registerTouchTooltip, showTouchTooltip, touchTooltipOpen, usingTouchTooltips } from './touch-tooltips'

interface CardOptions { objects: readonly Star[]; colorMode: StarColorMode; starLook: StarLook; distanceUnit: DistanceUnit; magnified: boolean; equatorialGrid: boolean; onSelect: (object: Star) => void; loadObjects: () => Promise<readonly Star[]>; onSelectListed: (object: Star) => void; infoLinks: InfoInline
  /** Explore draws the constellations around the shown one and opens them by name. */
  neighbors?: { regions: ConstellationRegions; onOpen: (name: string) => void }
  /** A swipe between constellations stays on Info. */
  keepInfo?: boolean }
const MAGNIFICATION = 3.5
const OVERVIEW_MAGNIFICATION = 2.5
interface PlottedObject { object: Star; point: Point; icon?: IconNode }
/** A selectable mark on the drawn chart; `reach` is the radius within which it crowds others. */
interface ChartTarget extends Point { object: Star; icon?: IconNode; reach: number; select: (object: Star) => void }
// Overlapping marks chain into one cluster, but only this far from the clicked one: a crowded chart would chain across.
const CLUSTER_RADIUS = 18
interface CardState {
  object: Star | null; chart: ConstellationChart; options: CardOptions; observer: ResizeObserver; width: number; height: number
  info: boolean; infoFor?: ConstellationChart
  // Every catalog object in the constellation beside its figure stars, once found for the chart.
  showObjects: boolean; plotted?: { chart: ConstellationChart; objects: readonly PlottedObject[] }; plotting?: ConstellationChart
  // How far a drag moved the magnified view from its center, in projected units, and the drawn pixels per unit.
  pan: Point; scale: number
  neighborSpots?: NeighborSpots
  // The borders between other constellations in the shown one's projection.
  neighborBorders?: { chart: ConstellationChart; lines: readonly (Point | null)[][] }
}
// From the bottom up, so clouds never cover the nebulae in them. Stars and compact objects draw as stars below.
const OBJECT_ICONS: readonly { types: readonly ObjectType[]; icon: IconNode }[] = [
  { types: MOLECULAR_CLOUD_OBJECT_TYPES, icon: Cloud },
  { types: NEBULA_OBJECT_TYPES, icon: Cloud },
  { types: STAR_CLUSTER_OBJECT_TYPES, icon: Sparkles },
  { types: GALAXY_OBJECT_TYPES, icon: Galaxy },
]
const cards = new Map<HTMLElement, CardState>()

function part<T extends HTMLElement = HTMLElement>(root: HTMLElement, name: string): T {
  return root.querySelector<T>(`[data-constellation-part="constellation-${name}"]`)!
}

function placeLabels(diagram: SVGSVGElement, width: number, height: number): void {
  const markers = [...diagram.querySelectorAll<SVGGElement>('.constellation-star:not(.constellation-object)')]
  const obstacles: Box[] = markers.map((marker) => {
    const x = Number(marker.dataset.x), y = Number(marker.dataset.y)
    const r = marker.classList.contains('is-selected') ? 12 : 8
    return { left: x - r, top: y - r, right: x + r, bottom: y + r }
  })
  for (const text of diagram.querySelectorAll<SVGTextElement>('.constellation-neighbor, .constellation-grid-label')) {
    const box = text.getBBox()
    obstacles.push({ left: box.x - 3, top: box.y - 3, right: box.x + box.width + 3, bottom: box.y + box.height + 3 })
  }
  // Reserve the selected name first, then fit the Greek designations around it.
  markers.sort((a, b) => Number(b.classList.contains('is-selected')) - Number(a.classList.contains('is-selected')))
  // Measured together: moving a label between two measurements would lay the chart out again for each.
  const measuredMarkers = markers.map((marker) => ({ marker, labels: [...marker.querySelectorAll<SVGTextElement>('.constellation-star-name, .constellation-bayer')]
    .sort((a, b) => Number(b.classList.contains('constellation-star-name')) - Number(a.classList.contains('constellation-star-name')))
    .map((label) => ({ label, measured: label.getBBox() })) }))
  for (const { marker, labels } of measuredMarkers) {
    for (const { label, measured } of labels) {
      const x = Number(marker.dataset.x), y = Number(marker.dataset.y)
      const selected = marker.classList.contains('is-selected')
      const gap = selected ? 18 : 12
      const labelWidth = measured.width, baselineOffset = measured.y - Number(label.getAttribute('y'))
      const candidates = [
        { x: x + gap, y: y + 4, anchor: 'start' }, { x: x - gap, y: y + 4, anchor: 'end' },
        { x, y: y - gap, anchor: 'middle' }, { x, y: y + gap + 11, anchor: 'middle' },
        { x: x + gap, y: y - gap, anchor: 'start' }, { x: x - gap, y: y - gap, anchor: 'end' },
        { x: x + gap, y: y + gap + 11, anchor: 'start' }, { x: x - gap, y: y + gap + 11, anchor: 'end' },
      ]
      // Longer offsets provide a leader-line fallback for tightly packed stars.
      for (const offset of [26, 42, 62, 82]) {
        for (const vertical of [0, -26, 26, -42, 42]) {
          candidates.push({ x: x + offset, y: y + 4 + vertical, anchor: 'start' },
            { x: x - offset, y: y + 4 + vertical, anchor: 'end' })
        }
        candidates.push({ x, y: y - offset, anchor: 'middle' }, { x, y: y + offset, anchor: 'middle' })
      }
      let best: typeof candidates[number] & { box: Box; index: number; score: number } | undefined
      for (const [index, candidate] of candidates.entries()) {
        const left = candidate.x - (candidate.anchor === 'end' ? labelWidth : candidate.anchor === 'middle' ? labelWidth / 2 : 0)
        const box = { left: left - 3, right: left + labelWidth + 3,
          top: candidate.y + baselineOffset - 3, bottom: candidate.y + baselineOffset + measured.height + 3 }
        const outside = box.left < 12 || box.right > width - 12 || box.top < 14 || box.bottom > height - 14
        const collisions = obstacles.filter((obstacle) => intersects(box, obstacle)).length
        const score = (outside ? 1000000 : 0) + collisions * 10000 + index
        if (!best || score < best.score) best = { ...candidate, box, index, score }
        // The first free place wins.
        if (score === index) break
      }
      if (!best) continue
      label.setAttribute('x', String(best.x))
      label.setAttribute('y', String(best.y))
      label.setAttribute('text-anchor', best.anchor)
      obstacles.push(best.box)
      if (best.index >= 8) {
        const endX = Math.max(best.box.left + 3, Math.min(best.box.right - 3, x))
        const endY = best.y - 4
        const length = Math.hypot(endX - x, endY - y)
        const r = selected ? 13 : 7
        marker.insertBefore(svg('line', { x1: x + (endX - x) * r / length, y1: y + (endY - y) * r / length,
          x2: endX, y2: endY, class: 'constellation-label-leader' }), label)
      }
    }
  }
}

function distanceFromSun(object: Star, unit: DistanceUnit): string {
  const distancePc = Math.hypot(object.x_pc, object.y_pc, object.z_pc)
  const distance = distancePc * (unit === 'ly' ? LIGHT_YEARS_PER_PARSEC : 1)
  return distancePc * LIGHT_YEARS_PER_PARSEC < 50 ? `${distance.toFixed(1)} ${unit}` : quantity(Math.round(distance), unit, 0)
}

/** The marks that overlap the clicked one, directly or through each other. */
function clusterAround(id: string, targets: readonly ChartTarget[]): ChartTarget[] {
  const start = targets.find(({ object }) => object.id === id)
  if (!start) return []
  const cluster = new Set([start])
  // A set also visits what is added while it is iterated.
  for (const member of cluster) for (const target of targets) {
    if (Math.hypot(target.x - start.x, target.y - start.y) <= CLUSTER_RADIUS
      && Math.hypot(target.x - member.x, target.y - member.y) < target.reach + member.reach) cluster.add(target)
  }
  return [...cluster]
}

/** Circles a cluster and lists its objects beside it, nearest first. */
function openCluster(container: HTMLElement, diagram: SVGSVGElement, cluster: readonly ChartTarget[], options: CardOptions, selectedId?: string): void {
  const xs = cluster.map(({ x }) => x), ys = cluster.map(({ y }) => y)
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2
  const ring = svg('circle', { cx, cy, r: Math.max(...cluster.map(({ x, y, reach }) => Math.hypot(x - cx, y - cy) + reach)) + 4, class: 'constellation-cluster-ring' })
  const list = document.createElement('div')
  list.className = 'constellation-cluster-list'
  list.setAttribute('popover', 'manual')
  list.setAttribute('role', 'group')
  list.setAttribute('aria-label', `${cluster.length} objects`)
  const listeners = new AbortController(), { signal } = listeners
  const close = () => { listeners.abort(); ring.remove(); list.remove() }
  const distance = ({ object }: ChartTarget) => Math.hypot(object.x_pc, object.y_pc, object.z_pc)
  for (const { object, icon, select } of [...cluster].sort((a, b) => distance(a) - distance(b))) {
    const row = document.createElement('button'), name = document.createElement('span'), value = document.createElement('span')
    const color = starDisplayColor(object, options.colorMode).getStyle()
    row.type = 'button'
    if (object.id === selectedId) row.setAttribute('aria-current', 'true')
    let mark: Element
    if (icon) mark = createElement(icon, { width: 12, height: 12, color, 'aria-hidden': 'true' })
    else {
      const swatch = mark = document.createElement('span')
      swatch.className = 'star-swatch'
      swatch.style.backgroundColor = color
      swatch.setAttribute('aria-hidden', 'true')
    }
    name.textContent = name.title = object.name
    value.textContent = distanceFromSun(object, options.distanceUnit)
    row.append(mark, name, value)
    row.addEventListener('click', () => { close(); select(object) })
    list.append(row)
  }
  diagram.append(ring)
  container.append(list)
  list.showPopover()
  const anchor = ring.getBoundingClientRect(), gap = 8
  const roomLeft = anchor.left - 2 * gap, roomRight = window.innerWidth - anchor.right - 2 * gap
  const onRight = roomRight >= list.offsetWidth || roomRight >= roomLeft
  list.style.maxWidth = `${onRight ? roomRight : roomLeft}px`
  list.style.left = `${onRight ? anchor.right + gap : anchor.left - gap - list.offsetWidth}px`
  list.style.top = `${Math.max(gap, Math.min(window.innerHeight - gap - list.offsetHeight, (anchor.top + anchor.bottom - list.offsetHeight) / 2))}px`
  list.querySelector('button')!.focus({ preventScroll: true })
  // The list lies over the chart and its card, whose drags and swipes must not follow a finger scrolling it.
  for (const type of ['pointerdown', 'touchstart', 'click'] as const) list.addEventListener(type, (event) => event.stopPropagation(), { passive: true })
  list.addEventListener('keydown', (event) => { if (event.key === 'Escape') { event.stopPropagation(); close() } })
  const closeOutside = (event: Event) => { if (!(event.target instanceof Node && list.contains(event.target))) close() }
  document.addEventListener('pointerdown', closeOutside, { capture: true, signal })
  document.addEventListener('scroll', closeOutside, { capture: true, passive: true, signal })
  window.addEventListener('resize', close, { signal })
}

function drawChart(root: HTMLElement, object: Star | null, chart: ConstellationChart, options: CardOptions): void {
  const container = part(root, 'chart')
  const focused = root.contains(document.activeElement) ? document.activeElement?.closest<SVGGElement>('.constellation-star')?.dataset.hip : undefined
  const width = Math.max(250, container.clientWidth || 380)
  const preferredHeight = Math.max(340, Math.round(width * 0.94))
  const headingHeight = part(root, 'heading').closest<HTMLElement>('.panel-heading')!.offsetHeight
  // Explore's full overview fits below its heading, including on short screens.
  // Convert available CSS pixels to the SVG's coordinate scale on narrow cards.
  const availableHeight = (root.clientHeight - headingHeight - 1) * width / Math.max(1, container.clientWidth)
  const height = !object && root.clientHeight ? Math.max(96, Math.min(preferredHeight, Math.floor(availableHeight))) : preferredHeight
  const state = cards.get(root)!
  state.width = container.clientWidth
  state.height = root.clientHeight
  const position = object ? objectSkyPosition(object) : chart.center
  const selectedPoint = object && position && projectConstellationPosition(position, chart.center)
  const magnified = Boolean(options.magnified && (!object || selectedPoint))
  const magnifyButton = part<HTMLButtonElement>(root, 'magnify')
  magnifyButton.disabled = Boolean(object && !selectedPoint)
  magnifyButton.setAttribute('aria-pressed', String(magnified))
  magnifyButton.title = magnified ? 'Reset constellation view' : object ? 'Magnify selected star' : 'Magnify constellation'
  const gridButton = part<HTMLButtonElement>(root, 'grid')
  gridButton.setAttribute('aria-pressed', String(options.equatorialGrid))
  gridButton.title = options.equatorialGrid ? 'Hide equatorial grid' : 'Show equatorial grid'
  const points = chart.stars.map((star) => ({ star, point: projectConstellationPosition(star, chart.center)! }))
  const outlines = projectedBoundaries(chart)
  const borders = chart.boundaries.map(({ neighbor }, index) => ({ neighbor, projected: outlines[index]! }))
  // Favor a large figure, with just enough room to keep the IAU outline visible, or for the names around it.
  const neighbors = options.neighbors, margin = neighbors ? 48 : 14
  const all = [...points.map(({ point }) => point), ...(selectedPoint ? [selectedPoint] : [])]
  const left = Math.min(...all.map((p) => p.x)), right = Math.max(...all.map((p) => p.x))
  const top = Math.min(...all.map((p) => p.y)), bottom = Math.max(...all.map((p) => p.y))
  const outline = [...all, ...borders.flatMap((border) => border.projected)]
  const outlineLeft = Math.min(...outline.map((p) => p.x)), outlineRight = Math.max(...outline.map((p) => p.x))
  const outlineTop = Math.min(...outline.map((p) => p.y)), outlineBottom = Math.max(...outline.map((p) => p.y))
  let scale = Math.min((width - 56) / Math.max(right - left, 0.01), (height - 72) / Math.max(bottom - top, 0.01),
    (width - 2 * margin) / Math.max(outlineRight - outlineLeft, 0.01), (height - 2 * margin) / Math.max(outlineBottom - outlineTop, 0.01))
  const halfWidth = (width / 2 - margin) / scale, halfHeight = (height / 2 - margin) / scale
  let centerX = Math.max(outlineRight - halfWidth, Math.min(outlineLeft + halfWidth, (left + right) / 2))
  let centerY = Math.max(outlineBottom - halfHeight, Math.min(outlineTop + halfHeight, (top + bottom) / 2))
  if (magnified) {
    scale *= object ? MAGNIFICATION : OVERVIEW_MAGNIFICATION
    centerX = selectedPoint ? selectedPoint.x : (left + right) / 2
    centerY = selectedPoint ? selectedPoint.y : (top + bottom) / 2
    // A drag stops with the view's center on the outline.
    const x = Math.max(outlineLeft, Math.min(outlineRight, centerX + state.pan.x)), y = Math.max(outlineTop, Math.min(outlineBottom, centerY + state.pan.y))
    state.pan = { x: x - centerX, y: y - centerY }
    centerX = x
    centerY = y
  } else state.pan = { x: 0, y: 0 }
  state.scale = scale
  container.classList.toggle('is-pannable', magnified)
  const screen = (p: Point): Point => ({ x: width / 2 + (p.x - centerX) * scale, y: height / 2 + (p.y - centerY) * scale })
  const id = (suffix: string) => `${container.id}-${suffix}`
  const diagram = svg('svg', { viewBox: `0 0 ${width} ${height}`, role: 'group', 'aria-label': object ? `${chart.name}: ${object.name}` : chart.name, 'aria-describedby': id('description') })
  diagram.append(svg('desc', { id: id('description') }, `Catalogue sky view from Earth, north up and east left. ${magnified ? object ? `Magnified around ${object.name}. ` : 'Magnified constellation overview. ' : ''}${object ? selectedPoint ? `${object.name} is circled in orange.` : `A sky position is unavailable for ${object.name}.` : ''} Figure stars: ${chart.stars.map((star) => star.name).join(', ')}. Solid lines show the Western figure; spaced dashed lines show IAU boundaries. Neighboring constellations: ${[...new Set(borders.map((border) => border.neighbor))].join(', ')}. Stars can be selected; focus or hover reveals their distance from the Sun and apparent magnitude.`))
  const lineMask = svg('mask', { id: id('line-mask'), maskUnits: 'userSpaceOnUse', x: 0, y: 0, width, height })
  lineMask.append(svg('rect', { x: 0, y: 0, width, height, fill: 'white' }))
  // The small card's magnifier and grid button sit in the right corners; labels stay clear of them.
  const chartButtons = root.querySelector('.constellation-chart-button') !== null
  const definitions = svg('defs')
  definitions.append(lineMask)
  const lines = svg('g', { mask: `url(#${id('line-mask')})` })
  diagram.append(definitions, lines)
  const gridLabels: Box[] = []
  if (options.equatorialGrid) {
    const grid = constellationGrid({ center: chart.center, centerX, centerY, scale, width, height })
    const layer = svg('g', { class: 'constellation-grid', 'data-dec-step': grid.decStep, 'aria-hidden': 'true' })
    const labels: Box[] = chartButtons ? [{ left: width - 44, right: width, top: 0, bottom: 44 }, { left: width - 44, right: width, top: height - 44, bottom: height }] : []
    for (const line of grid.lines) {
      layer.append(svg('path', { d: line.path, class: 'constellation-grid-line' }))
      if (!line.edge) continue
      const x = Math.max(6, Math.min(width - 6, line.edge.x))
      const y = Math.max(13, Math.min(height - 6, line.edge.y))
      const anchor = x < 40 ? 'start' : x > width - 40 ? 'end' : 'middle'
      const labelWidth = line.label.length * 7
      const left = x - (anchor === 'end' ? labelWidth : anchor === 'middle' ? labelWidth / 2 : 0)
      const box = { left: left - 4, right: left + labelWidth + 4, top: y - 14, bottom: y + 5 }
      if (labels.some((other) => intersects(box, other))) continue
      labels.push(box)
      gridLabels.push(box)
      layer.append(svg('text', { x, y, 'text-anchor': anchor, class: 'constellation-grid-label' }, line.label))
    }
    // Grid strokes stay behind boundaries, figure strokes, and selectable stars.
    diagram.insertBefore(layer, lines)
    diagram.querySelector('desc')!.textContent += ` Equatorial grid: right ascension every ${grid.raStep / 15} hours and declination every ${grid.decStep} degrees.`
  }
  if (neighbors) {
    const basis = skyBasis(chart.center)
    // Borders are drawn as one path; the shown constellation's own come from its chart.
    if (state.neighborBorders?.chart !== chart) {
      state.neighborBorders = { chart, lines: neighbors.regions.borders.filter(({ sides }) => !sides.includes(chart.name))
        .map((border) => border.points.map((direction) => projectDirection(direction, basis))) }
    }
    const path = state.neighborBorders.lines.flatMap((border) => {
      const line = border.map((point) => point && screen(point))
      if (!line.some((p) => p && p.x > 0 && p.x < width && p.y > 0 && p.y < height)) return []
      return line.map((p, i) => p ? `${i && line[i - 1] ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}` : '')
    }).join(' ')
    diagram.insertBefore(svg('path', { d: path, class: 'constellation-boundary is-neighbor' }), lines)
    const view = `${chart.name} ${scale}`
    if (state.neighborSpots?.view !== view) state.neighborSpots = { view, spots: new Map() }
    const names = placeNeighborNames(neighbors.regions, { name: chart.name, basis, width, height, obstacles: gridLabels, screen,
      unscreen: (p) => ({ x: centerX + (p.x - width / 2) / scale, y: centerY + (p.y - height / 2) / scale }),
      required: new Set(magnified ? [] : borders.map(({ neighbor }) => neighbor)) }, state.neighborSpots)
    for (const { name, lines: words, x, y, box } of names) {
      const link = svg('g', { class: 'constellation-neighbor-link', role: 'button', tabindex: 0, 'aria-label': `Open ${name}` })
      const text = svg('text', { x, y, 'text-anchor': 'middle', class: 'constellation-neighbor' })
      for (const [index, word] of words.entries()) {
        text.append(svg('tspan', { x, y: y + 4 + (index - (words.length - 1) / 2) * 13 }, index < words.length - 1 ? `${word} ` : word))
      }
      link.append(svg('rect', { x: box.left - 4, y: Math.min(box.top, y - 16), width: box.right - box.left + 8, height: Math.max(box.bottom - box.top, 32), rx: 4 }), text)
      link.addEventListener('click', () => neighbors.onOpen(name))
      link.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); neighbors.onOpen(name) }
      })
      diagram.append(link)
    }
  }
  const neighborEdges = new Map<string, typeof borders[number]>()
  for (const boundary of borders) {
    const path = boundary.projected.map((point, i) => { const p = screen(point); return `${i ? 'L' : 'M'}${p.x},${p.y}` }).join(' ')
    lines.append(svg('path', { d: path, class: 'constellation-boundary' }))
    const previous = neighborEdges.get(boundary.neighbor)
    if (!previous || boundary.projected.length > previous.projected.length) neighborEdges.set(boundary.neighbor, boundary)
  }
  const edgeNames = (magnified || neighbors ? [] : [...neighborEdges]).map(([name, edge]) => ({ name, point: screen(edge.projected[Math.floor(edge.projected.length / 2)]!) }))
    .sort((a, b) => a.point.x - b.point.x)
  const split = Math.ceil(edgeNames.length / 2)
  for (const [side, group] of [edgeNames.slice(0, split), edgeNames.slice(split)].entries()) {
    group.sort((a, b) => a.point.y - b.point.y)
    const [top, bottom] = side === 1 && chartButtons ? [56, height - 48] : [18, height - 14]
    for (const [index, neighbor] of group.entries()) {
      diagram.append(svg('text', { x: side === 0 ? 12 : width - 12,
        y: group.length === 1 ? height / 2 : top + index * (bottom - top) / (group.length - 1),
        'text-anchor': side === 0 ? 'start' : 'end', class: 'constellation-neighbor' }, neighbor.name))
    }
  }
  const byHip = new Map(points.map(({ star, point }) => [star.hip, screen(point)]))
  for (const [a, b] of chart.lines) {
    const start = byHip.get(a)!, end = byHip.get(b)!
    lines.append(svg('line', { x1: start.x, y1: start.y, x2: end.x, y2: end.y, class: 'constellation-line' }))
  }
  const canonicalId = object ? starComponentIdentity(object.id)?.canonicalStarId ?? object.id : null
  const figureObjects = constellationStarObjects(chart, options.objects)
  const marks: ConstellationMarker[] = []
  // One tooltip serves every marker; it is filled when shown, so a chart with hundreds of objects stays light.
  const tooltip = document.createElement('span')
  tooltip.id = id('tooltip')
  tooltip.className = 'tooltip mass-metric-tooltip constellation-tooltip'
  tooltip.setAttribute('role', 'tooltip')
  let described: SVGGElement | undefined
  const targets = new Map<string, ChartTarget>()
  const attachTooltip = (marker: SVGGElement, physical: Star, p: Point, apparentMagnitude = physical.apparent_mag ?? null, select = options.onSelect, reach = 8, icon?: IconNode) => {
    // The selected object's own marker can repeat a plotted one.
    if (!targets.has(physical.id)) targets.set(physical.id, { object: physical, x: p.x, y: p.y, reach, icon, select })
    const clusterHere = () => plotted.length ? clusterAround(physical.id, [...targets.values()]) : []
    // A click opens the whole cluster, so the pointer's tooltip counts it; the keyboard
    // selects the one focused object, which it names.
    const fill = (count: number) => {
      tooltip.replaceChildren()
      if (count > 1) {
        tooltip.append(Object.assign(document.createElement('strong'), { textContent: `${count} objects` }))
        return
      }
      const heading = document.createElement('span'), icon = document.createElement('span'), name = document.createElement('strong')
      heading.className = 'constellation-tooltip-object'
      icon.className = 'star-swatch'
      icon.style.backgroundColor = starDisplayColor(physical, options.colorMode).getStyle()
      icon.setAttribute('aria-hidden', 'true')
      name.textContent = physical.name
      heading.append(icon, name)
      tooltip.append(heading)
      const metrics = [
        ['Distance from Sun', distanceFromSun(physical, options.distanceUnit)],
        ['Apparent magnitude', apparentMagnitude === null ? MISSING_VALUE : apparentMagnitude.toFixed(1)],
      ]
      for (const [term, value] of metrics) {
        const row = document.createElement('span'), label = document.createElement('span'), measurement = document.createElement('strong')
        row.className = 'constellation-tooltip-metric'
        label.textContent = term!
        measurement.textContent = value!
        row.append(label, measurement)
        tooltip.append(row)
      }
    }
    const showTooltip = (count = 1) => {
      fill(count)
      described?.removeAttribute('aria-describedby')
      described = marker
      marker.setAttribute('aria-describedby', tooltip.id)
      const tipWidth = Math.min(count > 1 ? 90 : 190, width - 24)
      const x = Math.max(12, Math.min(width - tipWidth - 12, p.x - tipWidth / 2))
      tooltip.style.left = `${x}px`
      tooltip.style.width = `${tipWidth}px`
      tooltip.style.setProperty('--constellation-tooltip-arrow', `${Math.max(12, Math.min(tipWidth - 20, p.x - x))}px`)
      tooltip.classList.add('is-visible')
      tooltip.style.top = `${Math.max(tooltip.offsetHeight + 12, p.y - 20)}px`
    }
    // Another marker may have taken the tooltip over.
    const hideTooltip = () => {
      if (described !== marker) return
      described = undefined
      marker.removeAttribute('aria-describedby')
      tooltip.classList.remove('is-visible')
    }
    // Revealing content on touch makes mobile Safari swallow the click, so touch previews open on click.
    marker.addEventListener('pointerenter', (event) => { if (event.pointerType !== 'touch') showTooltip(clusterHere().length) })
    marker.addEventListener('pointerleave', (event) => { if (event.pointerType !== 'touch' && document.activeElement !== marker) hideTooltip() })
    marker.addEventListener('focus', () => showTooltip())
    marker.addEventListener('blur', hideTooltip)
    registerTouchTooltip(marker, {
      show: () => { marker.classList.add('is-previewed'); showTooltip() },
      hide: () => { marker.classList.remove('is-previewed'); hideTooltip() },
    })
    // The first tap previews a star; only a second tap on it changes the selection.
    marker.addEventListener('click', () => {
      const cluster = clusterHere()
      if (cluster.length > 1) {
        hideTouchTooltip()
        marker.blur()
        hideTooltip()
        openCluster(container, diagram, cluster, options, object?.id)
        return
      }
      if (usingTouchTooltips() && !touchTooltipOpen(marker)) { showTouchTooltip(marker, tooltip); return }
      hideTouchTooltip()
      hideTooltip()
      select(physical)
    })
    marker.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); hideTooltip(); select(physical) }
    })
  }
  const plotted = state.showObjects && state.plotted?.chart === chart ? state.plotted.objects : []
  for (const { object: other, point, icon } of plotted) {
    const p = screen(point)
    if (p.x < 0 || p.x > width || p.y < 0 || p.y > height) continue
    if (!icon) marks.push({ object: other, x: p.x, y: p.y, magnitude: other.apparent_mag ?? null })
    const marker = svg('g', { class: 'constellation-star constellation-object', 'data-object-id': other.id, 'data-object-type': other.type,
      role: 'button', tabindex: icon ? 0 : -1, 'aria-label': `Select ${other.name}` })
    marker.append(svg('circle', { cx: p.x, cy: p.y, r: icon ? 10 : 6, class: 'constellation-star-hit' }))
    const color = starDisplayColor(other, options.colorMode).getStyle()
    marker.style.setProperty('--constellation-star-color', color)
    if (icon) {
      marker.append(createElement(icon, { x: p.x - 7, y: p.y - 7, width: 14, height: 14, color, 'stroke-width': 2, class: 'constellation-object-icon' }))
    }
    attachTooltip(marker, other, p, other.apparent_mag ?? null, options.onSelectListed, icon ? 8 : 4, icon)
    diagram.append(marker)
  }
  const plottedMarks = marks.length
  const selectedMark = (p: Point, name: string) => [svg('circle', { cx: p.x, cy: p.y, r: 11, class: 'constellation-selected-ring' }),
    svg('text', { x: p.x, y: p.y, class: 'constellation-star-name' }, name)]
  for (const { star, point } of points) {
    // Identity, not proximity: Sirius B must retain its own name and marker.
    const figureId = starComponentIdentity(`hip-${star.hip}`)?.canonicalStarId ?? `hip-${star.hip}`
    const knownObject = figureObjects.get(star.hip)!
    const selected = canonicalId === figureId || knownObject.id === object?.id
    const physical = selected && object ? object : knownObject
    const p = screen(selected && selectedPoint ? selectedPoint : point)
    // Cropped stars must not leave invisible buttons or labels in the zoomed view.
    if (magnified && (p.x < 12 || p.x > width - 12 || p.y < 12 || p.y > height - 12)) continue
    const magnitude = physical.apparent_mag ?? star.magnitude_v
    marks.push({ object: physical, x: p.x, y: p.y, magnitude })
    const marker = svg('g', { class: `constellation-star${selected ? ' is-selected' : ''}`, 'data-hip': star.hip, 'data-x': p.x, 'data-y': p.y,
      role: 'button', tabindex: 0, 'aria-label': `Select ${physical.name}`, 'aria-pressed': String(selected) })
    marker.append(svg('circle', { cx: p.x, cy: p.y, r: 12, class: 'constellation-star-hit' }))
    const color = starDisplayColor(physical, options.colorMode).getStyle()
    marker.style.setProperty('--constellation-star-color', color)
    if (star.bayer) marker.append(svg('text', { x: p.x - 16, y: p.y + 4, 'text-anchor': 'end', class: 'constellation-bayer' }, star.bayer))
    if (selected) marker.append(...selectedMark(p, physical.name))
    attachTooltip(marker, physical, p, magnitude)
    diagram.append(marker)
  }
  if (object && selectedPoint && !diagram.querySelector('.is-selected')) {
    const p = screen(selectedPoint)
    if (!plotted.some((other) => other.object.id === object.id)) marks.push({ object, x: p.x, y: p.y, magnitude: object.apparent_mag ?? null })
    const marker = svg('g', { class: 'constellation-star is-selected', 'data-object-id': object.id, 'data-object-type': object.type, 'data-x': p.x, 'data-y': p.y,
      role: 'button', tabindex: 0, 'aria-label': `Select ${object.name}`, 'aria-pressed': 'true' })
    marker.append(svg('circle', { cx: p.x, cy: p.y, r: 12, class: 'constellation-star-hit' }), ...selectedMark(p, object.name))
    attachTooltip(marker, object, p)
    diagram.append(marker)
  }
  // Redraws keep the canvas and its pixel buffer.
  const canvas = container.querySelector('canvas') ?? document.createElement('canvas')
  canvas.className = 'constellation-star-canvas'
  canvas.setAttribute('aria-hidden', 'true')
  // Hide strokes only beneath the figure's stars themselves; lines remain visible through their glow.
  for (const { x, y, magnitude } of marks.slice(plottedMarks)) {
    lineMask.append(svg('circle', { cx: x, cy: y, r: constellationStarDiameter(magnitude) / 2, fill: 'black' }))
  }
  container.replaceChildren(canvas, diagram, tooltip)
  renderConstellationStars(canvas, marks, width, height, options.colorMode, false, options.starLook)
  placeLabels(diagram, width, height)
  if (focused) diagram.querySelector<SVGGElement>(`[data-hip="${focused}"]`)?.focus({ preventScroll: true })
  const note = part(root, 'missing')
  note.hidden = !object || Boolean(selectedPoint)
  note.textContent = !object || selectedPoint ? '' : `Sky position unavailable for ${object.name}.`
  renderConstellationVisibility(part(root, 'visibility'), position, object?.name ?? chart.name)
}

export function renderConstellationCard(root: HTMLElement, object: Star | null, chart: ConstellationChart, options: CardOptions): void {
  let state = cards.get(root)
  if (!state) {
    const observer = new ResizeObserver(() => {
      const current = cards.get(root)
      if (!current || part(root, 'chart').closest('[hidden]')) return
      if (part(root, 'chart').clientWidth !== current.width || (!current.object && root.clientHeight !== current.height)) {
        drawChart(root, current.object, current.chart, current.options)
      }
    })
    state = { object, chart, options, observer, width: 0, height: 0, info: false, showObjects: false, pan: { x: 0, y: 0 }, scale: 1 }
    cards.set(root, state)
    observer.observe(part(root, 'chart'))
    if (!object) observer.observe(root)
    enablePanning(root, state)
  }
  // Info is not remembered: another constellation opens on its chart, unless swiped to.
  if (state.chart !== chart && !options.keepInfo) state.info = false
  if (state.chart !== chart || state.object?.id !== object?.id) state.pan = { x: 0, y: 0 }
  Object.assign(state, { object, chart, options })
  part(root, 'heading').textContent = chart.name
  if (root.dataset.constellation !== chart.abbreviation) part(root, 'source-links').replaceChildren(...chart.sources.map((source) => {
    const link = document.createElement('a')
    link.href = source.url
    link.target = '_blank'
    link.rel = 'noreferrer'
    link.textContent = source.label
    return link
  }))
  root.dataset.constellation = chart.abbreviation
  syncView(root)
}

/** Dragging moves the magnified chart; a press that stays put still selects a star. */
function enablePanning(root: HTMLElement, state: CardState): void {
  const chart = part(root, 'chart')
  let drag: { x: number; y: number; pan: Point } | undefined
  let moved = false, frame = 0
  chart.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary) return
    moved = false
    drag = event.button === 0 && chart.classList.contains('is-pannable') ? { x: event.clientX, y: event.clientY, pan: state.pan } : undefined
  })
  chart.addEventListener('pointermove', (event) => {
    if (!drag || !event.isPrimary) return
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y
    if (!moved) {
      if (Math.hypot(dx, dy) < 4) return
      moved = true
      chart.setPointerCapture(event.pointerId)
      hideTouchTooltip()
      // A pressed star takes the focus, whose tooltip would follow the drag.
      if (chart.contains(document.activeElement)) (document.activeElement as SVGElement).blur()
    }
    state.pan = { x: drag.pan.x - dx / state.scale, y: drag.pan.y - dy / state.scale }
    frame ||= requestAnimationFrame(() => {
      frame = 0
      if (cards.get(root) === state && !chart.closest('[hidden]')) drawChart(root, state.object, state.chart, state.options)
    })
  })
  for (const type of ['pointerup', 'pointercancel'] as const) chart.addEventListener(type, (event) => {
    if (!event.isPrimary) return
    drag = undefined
    // Only the click that ends the drag is ignored.
    setTimeout(() => { moved = false })
  })
  chart.addEventListener('click', (event) => { if (moved) event.stopPropagation() }, true)
}

/** The Info toggle swaps the sky chart for the article while the card stays on this constellation. */
function syncView(root: HTMLElement): void {
  const state = cards.get(root)!
  const available = constellationInfoAvailable(state.chart.name)
  const showing = state.info && available
  const toggle = part<HTMLButtonElement>(root, 'info-toggle')
  toggle.disabled = !available
  toggle.title = available ? 'Info' : 'Info · No data yet'
  toggle.setAttribute('aria-label', toggle.title)
  toggle.setAttribute('aria-pressed', String(showing))
  toggle.onclick = () => {
    state.info = !showing
    syncView(root)
    root.querySelector<HTMLElement>('.card-scroll-content')!.scrollTop = 0
  }
  const objectsToggle = part<HTMLButtonElement>(root, 'objects-toggle')
  objectsToggle.setAttribute('aria-pressed', String(state.showObjects))
  objectsToggle.title = state.showObjects ? 'Hide all objects' : 'Show all objects'
  objectsToggle.onclick = () => {
    state.showObjects = !state.showObjects
    syncView(root)
  }
  part(root, 'sky').hidden = showing
  part(root, 'info').hidden = !showing
  // The chart controls do not apply to the article; drawChart restores the magnifier's own state.
  objectsToggle.disabled = showing
  part<HTMLButtonElement>(root, 'grid').disabled = showing
  part<HTMLButtonElement>(root, 'magnify').disabled = showing
  if (showing) { void renderInfo(root, state); return }
  drawChart(root, state.object, state.chart, state.options)
  if (state.showObjects) void loadChartObjects(root, state)
}

/** Finds the constellation's objects once per chart, then draws them. */
async function loadChartObjects(root: HTMLElement, state: CardState): Promise<void> {
  const { chart } = state
  if (state.plotted?.chart === chart || state.plotting === chart) return
  state.plotting = chart
  const result = await loadWithRecovery(part(root, 'sky'), state.options.loadObjects, { label: `objects in ${chart.name}`, silent: true, keepContent: true,
    retry: () => syncView(root), isCurrent: () => cards.get(root) === state && state.chart === chart })
  if (state.plotting === chart) state.plotting = undefined
  if (!result) return
  const figureHips = new Set(chart.stars.map(({ hip }) => hip))
  const figureIds = new Set(chart.stars.map(({ object }) => starComponentIdentity(object.id)?.canonicalStarId ?? object.id))
  const objects = result.value.flatMap((object) => {
    // Most molecular clouds come without a constellation; their center decides.
    if (object.constellation ? object.constellation !== chart.name : !isMolecularCloudObject(object)) return []
    // The figure draws its own stars.
    const identity = starComponentIdentity(object.id)
    if (figureIds.has(identity?.canonicalStarId ?? object.id) || !identity && objectHipNumbers(object).some((hip) => figureHips.has(hip))) return []
    const position = objectSkyPosition(object), point = position && projectConstellationPosition(position, chart.center)
    if (!point || !object.constellation && !constellationContains(chart, position)) return []
    const layer = OBJECT_ICONS.findIndex(({ types }) => types.includes(object.type))
    return [{ object, point, layer, icon: OBJECT_ICONS[layer]?.icon }]
  })
  state.plotted = { chart, objects: objects.sort((a, b) => a.layer - b.layer) }
  if (!part(root, 'sky').hidden) drawChart(root, state.object, state.chart, state.options)
}

async function renderInfo(root: HTMLElement, state: CardState): Promise<void> {
  const { chart, options } = state
  if (state.infoFor === chart) return
  const container = part(root, 'info')
  container.replaceChildren()
  state.infoFor = chart
  const current = () => cards.get(root) === state && state.infoFor === chart
  container.setAttribute('aria-busy', 'true')
  try {
    await streamWhenLoaded(container, (async () => {
      const info = await loadConstellationInfo(chart.name)
      if (!current()) return
      renderObjectInfoContent(container, info, options.infoLinks)
      container.append(seeAlso(container.id, info))
      // The hero image streams in with the article instead of appearing afterwards.
      await container.querySelector('img')?.decode().catch(() => undefined)
    })())
  } catch (error) {
    if (!current()) return
    state.infoFor = undefined
    container.replaceChildren(createLoadError(`${chart.name} Info`, () => syncView(root)))
    console.error('Could not load constellation Info.', error)
  }
  container.removeAttribute('aria-busy')
}

/** The article's Wikipedia page, styled like the magnitude card's visibility buttons. */
function seeAlso(id: string, info: ObjectInfo): HTMLElement {
  const title = `Wikipedia: ${info.introduction.label}`
  const link = Object.assign(document.createElement('a'), { className: 'icon-button magnitude-visibility-button info-see-also-link', href: info.introduction.source!.url, target: '_blank', rel: 'noreferrer' })
  link.setAttribute('aria-label', title)
  const mark = Object.assign(document.createElement('span'), { className: 'wikipedia-mark', textContent: 'W' })
  mark.setAttribute('aria-hidden', 'true')
  const tooltip = Object.assign(document.createElement('span'), { id: `${id}-wikipedia-tooltip`, className: 'tooltip mass-metric-tooltip', textContent: title })
  tooltip.setAttribute('role', 'tooltip')
  attachPopoverTooltip(link, tooltip, 'below')
  link.append(mark, tooltip)
  return infoSeeAlso(id, link)
}

/** Closing a card forgets Info, so it reopens on the chart. */
export function resetConstellationView(root: HTMLElement): void {
  const state = cards.get(root)
  if (state) state.info = false
}

export function disposeConstellationCard(root?: HTMLElement): void {
  for (const [card, state] of cards) {
    if (root && card !== root) continue
    state.observer.disconnect()
    cards.delete(card)
  }
  if (!cards.size) disposeConstellationStars()
}
