import type { SkyPosition } from './constellations'
import { eveningVisibilityMonths, LATITUDE_STORAGE_KEY, latitudeLabel, visibleLatitudeRange, visibilityMonthLabel, VISIBILITY_MONTHS } from './constellation-visibility'
import land from './data/world-land.json'
import { MISSING_VALUE } from './format'
import { svgNode as svg } from './spectral-chart'

const states = new WeakMap<HTMLElement, { position: SkyPosition | null; name: string; width: number }>()
const explanation = 'Approximate season at 10 pm local solar time on the 15th of each month. The object is above a level horizon and the Sun is at least 18° below it. Civil clock time, terrain, weather, and brightness limits are not included.'

/**
 * A world map with latitude lines every 20° and the chosen latitude in orange. Black land marks a visible
 * `range`. With `slider`, a track down the right edge carries a knob on the orange line. Returns functions
 * that move the line and read the latitude at a pointer's height.
 */
export function drawLatitudeMap(map: HTMLElement, latitude: number, label: string, range: { south: number; north: number } | null, slider = false) {
  const width = Math.max(100, map.clientWidth), left = 2, top = 5, mapWidth = width - left - (slider ? 26 : 2)
  const mapHeight = mapWidth * 0.6, height = mapHeight + top * 2
  const y = (lat: number) => top + (90 - lat) / 180 * mapHeight
  const diagram = svg('svg', { viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': label })
  const clipId = `${map.id}-visible-latitudes`
  const definitions = svg('defs'), clip = svg('clipPath', { id: clipId })
  if (range) clip.append(svg('rect', { x: left, y: y(range.north), width: mapWidth, height: y(range.south) - y(range.north) }))
  definitions.append(clip)
  diagram.append(definitions, svg('rect', { x: left, y: top, width: mapWidth, height: mapHeight, class: 'constellation-map-ocean' }))
  if (range) diagram.append(svg('rect', { x: left, y: y(range.north), width: mapWidth, height: y(range.south) - y(range.north), class: 'constellation-map-visible-band' }))
  const transform = `translate(${left} ${top}) scale(${mapWidth / 360} ${mapHeight / 180})`
  const continents = svg('g', { transform, class: 'constellation-map-land' })
  for (const path of land.paths) continents.append(svg('path', { d: path }))
  diagram.append(continents)
  if (range) {
    const visibleLand = svg('g', { 'clip-path': `url(#${clipId})`, class: 'constellation-map-visible-land' })
    const shapes = continents.cloneNode(true) as SVGGElement
    shapes.removeAttribute('class')
    visibleLand.append(shapes)
    diagram.append(visibleLand)
  }
  for (let lat = -80; lat <= 80; lat += 20) {
    const line = svg('line', { x1: left, x2: left + mapWidth, y1: y(lat), y2: y(lat), class: 'constellation-map-latitude' })
    line.append(svg('title', {}, latitudeLabel(lat)))
    diagram.append(line)
  }
  const trackX = width - 12
  if (slider) diagram.append(svg('line', { x1: trackX, x2: trackX, y1: y(80), y2: y(-80), class: 'constellation-map-track' }))
  const marker = svg('g')
  marker.append(svg('line', { x1: left, x2: slider ? trackX : left + mapWidth, y1: 0, y2: 0, class: 'constellation-map-observer' }))
  if (slider) marker.append(svg('circle', { cx: trackX, cy: 0, r: 9, class: 'constellation-map-knob' }))
  diagram.append(marker)
  const move = (lat: number) => marker.setAttribute('transform', `translate(0 ${y(lat)})`)
  move(latitude)
  map.replaceChildren(diagram)
  return {
    move,
    latitudeAt(clientY: number): number {
      const box = diagram.getBoundingClientRect()
      return 90 - ((clientY - box.top) * height / box.height - top) / mapHeight * 180
    },
  }
}

function drawVisibility(root: HTMLElement): void {
  const { position, name } = states.get(root)!
  const latitude = Number(root.querySelector<HTMLSelectElement>('[data-constellation-part="constellation-latitude"]')!.value)
  const range = position && visibleLatitudeRange(position.dec_deg)
  const latitudeRange = range ? `${latitudeLabel(range.south, range.south === -90 ? 0 : 1)}–${latitudeLabel(range.north, range.north === 90 ? 0 : 1)}` : MISSING_VALUE
  drawLatitudeMap(root.querySelector<HTMLElement>('[data-constellation-part="constellation-visibility-map"]')!, latitude,
    `${name}: ${range ? `visible above the horizon from ${latitudeRange}. Black land marks these latitudes; the orange line marks ${latitudeLabel(latitude)}.` : 'Sky position unavailable.'}`, range)
  root.querySelector<HTMLElement>('[data-constellation-part="constellation-visible-latitudes-value"]')!.textContent = latitudeRange
  const months = position ? eveningVisibilityMonths(position, latitude) : VISIBILITY_MONTHS.map(() => false)
  const monthLabel = position ? visibilityMonthLabel(months) : MISSING_VALUE
  const bar = root.querySelector<HTMLElement>('[data-constellation-part="constellation-visibility-months"]')!
  bar.setAttribute('aria-label', `${name} at ${latitudeLabel(latitude)}, around 10 pm: ${monthLabel}. ${explanation}`)
  bar.replaceChildren(...VISIBILITY_MONTHS.map((month, index) => {
    const segment = document.createElement('span')
    segment.className = `constellation-visibility-month${months[index] ? ' is-visible' : ''}`
    segment.dataset.month = month
    segment.title = `${month}: ${position ? months[index] ? 'above the horizon at 10 pm in darkness' : 'below the horizon or no astronomical darkness at 10 pm' : 'sky position unavailable'}`
    const track = document.createElement('i'), label = document.createElement('span')
    track.setAttribute('aria-hidden', 'true')
    label.textContent = month[0]!
    segment.append(track, label)
    return segment
  }))
  root.querySelector<HTMLElement>('[data-constellation-part="constellation-visible-months-value"]')!.textContent = monthLabel
}

export function renderConstellationVisibility(root: HTMLElement, position: SkyPosition | null, name: string): void {
  const width = root.querySelector<HTMLElement>('[data-constellation-part="constellation-visibility-map"]')!.clientWidth
  const previous = states.get(root)
  // Grid, magnifier and look changes redraw the chart without affecting visibility.
  if (previous && previous.name === name && previous.width === width
    && previous.position?.ra_deg === position?.ra_deg && previous.position?.dec_deg === position?.dec_deg) return
  if (!previous) {
    const latitude = root.querySelector<HTMLSelectElement>('[data-constellation-part="constellation-latitude"]')!
    try {
      const stored = localStorage.getItem(LATITUDE_STORAGE_KEY)
      if (stored !== null && [...latitude.options].some((option) => option.value === stored)) latitude.value = stored
    } catch {}
    latitude.addEventListener('change', () => {
      try { localStorage.setItem(LATITUDE_STORAGE_KEY, latitude.value) } catch {}
      drawVisibility(root)
    })
    root.querySelector<HTMLElement>('[data-constellation-part="constellation-visibility-time"]')!.title = explanation
  }
  states.set(root, { position, name, width })
  root.querySelector<HTMLSelectElement>('[data-constellation-part="constellation-latitude"]')!.disabled = !position
  drawVisibility(root)
}
