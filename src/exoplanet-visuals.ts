import type { Star } from './catalog-model'
import { starDisplayColor } from './astronomy'
import { ARCHIVE_EARTH_RADIUS_KM, type ExtrasolarPlanet } from './exoplanet-properties'
import type { PlanetSpec } from './planet-properties'
import type { HabitableZone } from './habitable-zone'
import { significant } from './format'
import { svgNode } from './spectral-chart'
import planetDetails from './data/generated/planet-details.json'

const GAS_GIANT_LIMIT_EARTH_MASSES = 4_132 // 13 Jupiter masses, where deuterium starts to fuse.
const RADIUS_CLASSES = [
  { label: 'Rocky', low: 0.3, high: 1.6 },
  { label: 'Neptune-like', low: 2, high: 4 },
  { label: 'Gas giant', low: 8, high: 20 },
] as const

/** A guess from size alone; the gaps between the classes are real overlaps. Sources: docs/planetary-systems.md. */
export function likelyPlanetType(planet: ExtrasolarPlanet): PlanetSpec | null {
  const { pl_rade: radius, pl_bmasse: mass } = planet.metrics
  if (!radius || radius.limit) return null
  const size = radius.value
  const value = mass && mass.limit !== 1 && mass.value > GAS_GIANT_LIMIT_EARTH_MASSES ? 'Gas giant or brown dwarf'
    : size < 1.6 ? 'Rocky planet' : size < 2 ? 'Rocky or Neptune-like'
      : size <= 4 ? 'Neptune-like (ice giant)' : size < 8 ? 'Ice or gas giant' : 'Gas giant (hydrogen and helium)'
  const detail = `A guess from the planet’s size${radius.estimated ? ', which is itself estimated from its mass' : ''}. What it is made of has not been measured.`
  return { id: 'likely-type', label: 'Likely type', value, comparison: '', detail, definition: detail }
}

/** A guess whether tides have locked the planet's spin to its orbit. Method and sources: docs/planetary-systems.md. */
export function tidalLocking(planet: ExtrasolarPlanet, host: Star | undefined): PlanetSpec | null {
  const { pl_orbper: period, pl_orbeccen: eccentricity, pl_rade: radius } = planet.metrics
  if (!period || period.limit) return null
  // Kasting et al. (1993): 0.46 AU for a rocky planet (Q = 100) after 4.5 billion years around the Sun.
  // Fluid planets dissipate tides far more weakly (Q ≈ 100,000), which also covers planets of unknown size.
  const rocky = radius !== undefined && !radius.limit && radius.value < 2
  const youngAge = host?.stellar_observations?.age_range?.max_myr
  const age = host?.age_gyr ?? (youngAge === undefined ? 4.5 : youngAge / 1000)
  // That distance grows with the cube root of the star's mass, as a fixed period's orbit does, so in periods the mass cancels.
  const reach = 0.46 * (age / 4.5 / (rocky ? 1 : 1000)) ** (1 / 6)
  // A stretched or unknown orbit may hold another steady spin, as Mercury's does.
  const circular = eccentricity !== undefined && eccentricity.limit !== -1 && eccentricity.value < 0.1
  const ratio = (period.value / 365.256) ** (2 / 3) / reach
  const value = ratio > 1.25 ? 'Unlikely' : ratio < 0.8 && circular ? 'Likely' : 'Possibly'
  const definition = 'Whether one side always faces the star, as the Moon does with Earth. A guess from the orbital period and the star’s age, not a measurement.'
  return { id: 'tidal-locking', label: 'Tidally locked', value, comparison: '', detail: definition, definition }
}

interface ScaleOptions {
  /** Position of the planet's dot, if it has one. */
  readonly value?: number
  /** Scale ends, left to right; a falling pair puts the largest value on the left. */
  readonly ends: readonly [number, number]
  readonly ticks?: readonly (readonly [label: string, value: number])[]
  readonly bands?: readonly { readonly low: number; readonly high: number; readonly label?: string; readonly className: string }[]
  readonly estimated?: boolean
  /** Only a lower limit is known: the bar fades out toward larger values. */
  readonly minimum?: boolean
  readonly className?: string
  /** Even steps instead of a logarithmic scale. */
  readonly linear?: boolean
}

/** Where a value sits between the ends of a scale, in percent. */
export function scalePosition(at: number, [start, end]: readonly [number, number], linear = false): number {
  return Math.max(0, Math.min(100, 100 * (linear ? (at - start) / (end - start) : Math.log(at / start) / Math.log(end / start))))
}

/** A logarithmic scale with reference ticks and a dot for the planet. */
export function planetScale({ value, ends, ticks = [], bands = [], estimated, minimum, className, linear }: ScaleOptions): HTMLElement {
  const position = (at: number) => scalePosition(at, ends, linear)
  const scale = document.createElement('div')
  scale.className = `exoplanet-scale${className ? ` ${className}` : ''}`
  scale.setAttribute('aria-hidden', 'true')
  const add = (name: string, left: number, width?: number, label?: string) => {
    const mark = document.createElement('span')
    mark.className = name
    mark.style.left = `${left}%`
    if (width !== undefined) mark.style.width = `${width}%`
    if (label) {
      const text = document.createElement('span')
      text.textContent = label
      mark.append(text)
    }
    scale.append(mark)
  }
  for (const { low, high, label, className: name } of bands) {
    const [left, right] = [position(low), position(high)].sort((a, b) => a - b) as [number, number]
    add(name, left, right - left, label)
  }
  const dot = value === undefined ? undefined : position(value)
  if (minimum && dot !== undefined) add('exoplanet-scale-minimum', dot, 100 - dot)
  for (const [label, at] of ticks) add('exoplanet-scale-tick', position(at), undefined, label)
  if (dot !== undefined) add(`exoplanet-scale-dot${estimated ? ' is-estimated' : ''}`, dot)
  return scale
}

export const likelyTypeScale = (radius: number) => planetScale({ value: radius, ends: [0.3, 20], estimated: true, className: 'is-classes',
  bands: RADIUS_CLASSES.map((band) => ({ ...band, className: 'exoplanet-scale-class' })) })

// Drawn from the app's own globes (src/assets/planet-sizes/README.md); extent is the image width over the globe's diameter.
export const globeImages = import.meta.glob<string>('./assets/planet-sizes/*.webp', { eager: true, query: '?url', import: 'default' })
const sizeReferences = [{ id: 'moon', name: 'Moon', meanRadiusKm: 1737.4 }, ...planetDetails.planets]
  .map(({ id, name, meanRadiusKm }) => ({ id, name, radiusKm: meanRadiusKm, extent: id === 'saturn' ? 2.425 : 1.04 }))
  .sort((a, b) => a.radiusKm - b.radiusKm)

/** Earth and the Solar System bodies just smaller and just larger than this radius, smallest first. */
export function sizeNeighbors(radiusKm: number) {
  const larger = sizeReferences.findIndex((body) => body.radiusKm >= radiusKm)
  const upper = larger < 0 ? sizeReferences.length : larger
  return sizeReferences.filter((body, index) => index === upper - 1 || index === upper || body.id === 'earth')
}

/** The planet beside familiar globes, all at one scale. The planet stays a plain sphere: its appearance is unknown. */
export function renderSizeComparison(planet: ExtrasolarPlanet, radius: number, estimated: boolean): HTMLElement {
  const radiusKm = radius * ARCHIVE_EARTH_RADIUS_KM
  const bodies = [...sizeNeighbors(radiusKm), { id: '', name: planet.name, radiusKm, extent: 1 }].sort((a, b) => a.radiusKm - b.radiusKm)
  // Shares of the figure's width, leaving 3% between bodies and at least a label's width for each.
  const LABEL_SHARE = 17
  const widths = (share: number) => bodies.map((body) => Math.max(LABEL_SHARE, body.radiusKm * body.extent * share))
  let share = 38 / Math.max(...bodies.map((body) => body.radiusKm))
  while (widths(share).reduce((total, width) => total + width + 3, 0) > 100) share *= 0.98
  const figure = document.createElement('div')
  figure.className = 'exoplanet-sizes'
  figure.setAttribute('role', 'img')
  figure.setAttribute('aria-label', `${bodies.map((body) => body.name).join(', ')}, from smallest to largest at the same scale.`)
  widths(share).forEach((width, index) => {
    const { id, name, radiusKm: size, extent } = bodies[index]!
    const body = document.createElement('div')
    body.style.width = `${width}cqi`
    const image = document.createElement(id ? 'img' : 'span')
    if (image instanceof HTMLImageElement) {
      image.src = globeImages[`./assets/planet-sizes/${id}.webp`]!
      image.alt = ''
    } else {
      image.className = `exoplanet-sphere${estimated ? ' is-estimated' : ''}`
      image.style.setProperty('--planet-color', planet.color)
    }
    image.style.width = `${size * extent * share}cqi`
    const label = document.createElement('span')
    label.textContent = name
    body.append(image, label)
    figure.append(body)
  })
  return figure
}

/** The orbit from above, to scale, with the star at its focus. */
export function renderOrbitFigure(planet: ExtrasolarPlanet, host: Star | undefined, zone: HabitableZone | null): SVGSVGElement | null {
  const { pl_orbsmax: axis, pl_orbeccen: eccentricity } = planet.metrics
  // A projected separation is not an orbit size.
  if (!axis || axis.limit || axis.value <= 0 || planet.discoveryMethod === 'Imaging') return null
  const known = eccentricity !== undefined && !eccentricity.limit
  const e = known ? eccentricity.value : 0
  const farthest = axis.value * (1 + e)
  // An orbit far inside the zone would shrink to a dot, so the figure then shows the orbit alone.
  const shownZone = zone && farthest > zone.outerAu * 0.12 ? zone : null
  const center = 100
  const scale = 92 / Math.max(farthest, shownZone?.outerAu ?? 0)
  const svg = svgNode('svg', { viewBox: '0 0 200 222', class: 'exoplanet-orbit', role: 'img',
    'aria-label': `Orbit of ${planet.name} seen from above, to scale${known ? '' : ', drawn as a circle because its shape is unknown'}.${shownZone ? ' The green ring is the habitable zone.' : ''}` })
  if (shownZone) {
    const ring = (au: number) => {
      const r = au * scale
      return `M${center + r} ${center}a${r} ${r} 0 1 0 ${-2 * r} 0a${r} ${r} 0 1 0 ${2 * r} 0Z`
    }
    const group = svgNode('g', { class: 'planet-habitable-zone' })
    group.append(svgNode('path', { d: ring(shownZone.outerAu) + ring(shownZone.innerAu), 'fill-rule': 'evenodd' }))
    svg.append(group)
  }
  const rx = axis.value * scale
  const ry = rx * Math.sqrt(1 - e * e)
  const cx = center - rx * e
  const angle = -0.9
  const color = host ? starDisplayColor(host).getStyle() : '#ffd9b0'
  svg.append(
    svgNode('ellipse', { cx, cy: center, rx, ry, class: `exoplanet-orbit-path${known ? '' : ' is-assumed'}` }),
    svgNode('circle', { cx: center, cy: center, r: Math.min(7, rx * 0.4), fill: color, 'fill-opacity': 0.25 }),
    svgNode('circle', { cx: center, cy: center, r: Math.min(3, rx * 0.2), fill: color }),
    svgNode('circle', { cx: cx + rx * Math.cos(angle), cy: center + ry * Math.sin(angle), r: 4, class: 'exoplanet-orbit-planet' }))
  // The scale bar takes the largest 1, 2 or 5 × 10ⁿ AU that fits in 90 units.
  const limit = 90 / scale
  const power = 10 ** Math.floor(Math.log10(limit))
  const bar = [5, 2, 1].map((step) => step * power).find((length) => length <= limit) ?? power
  svg.append(svgNode('path', { d: `M8 206v6h${bar * scale}v-6`, class: 'exoplanet-bracket' }),
    svgNode('text', { x: 15 + bar * scale, y: 215 }, `${significant(bar, 1)} AU`))
  return svg
}

const chart = (label: string) => svgNode('svg', { viewBox: '0 0 330 112', class: 'exoplanet-signal', role: 'img', 'aria-label': label })
const dashes = (d: string) => svgNode('path', { d, class: 'exoplanet-signal-guide' })
const curve = (d: string) => svgNode('path', { d, class: 'exoplanet-signal-curve' })

/** Two orbits of the star's motion toward and away from us, as a plain wave. */
export function renderWobble(period: string | null): SVGSVGElement {
  const svg = chart('The star moves away from us and toward us once per orbit.')
  const points = Array.from({ length: 121 }, (_, i) => `${(70 + i * 2.1).toFixed(1)} ${(46 - 30 * Math.sin(i / 30 * Math.PI)).toFixed(1)}`)
  svg.append(dashes('M70 46H322'), curve(`M${points.join('L')}`),
    svgNode('text', { x: 62, y: 20, 'text-anchor': 'end' }, 'Away'), svgNode('text', { x: 62, y: 80, 'text-anchor': 'end' }, 'Toward us'))
  if (period) svg.append(svgNode('path', { d: 'M70 88v6H196v-6', class: 'exoplanet-bracket' }), svgNode('text', { x: 133, y: 108, 'text-anchor': 'middle' }, period))
  return svg
}

/** The star's brightness during one transit, from the measured depth and duration. */
export function renderTransit(depthPercent: number, duration: string, radiusRatio?: number, impact = 0): SVGSVGElement {
  const svg = chart(`The star dims by ${significant(depthPercent)}% for ${duration}.`)
  // Share of the transit spent fully in front of the star; the rest is the sloped entry and exit. A grazing transit has no flat part.
  const k = radiusRatio ?? Math.sqrt(depthPercent / 100)
  const flat = Math.sqrt(Math.max(0, (1 - k) ** 2 - impact ** 2) / Math.max(1e-6, (1 + k) ** 2 - impact ** 2))
  const middle = 196, half = 74
  svg.append(dashes('M70 20H322M70 72H322'),
    curve(`M70 20H${middle - half}L${middle - half * flat} 72H${middle + half * flat}L${middle + half} 20H322`),
    svgNode('text', { x: 62, y: 24, 'text-anchor': 'end' }, '100%'),
    svgNode('text', { x: 62, y: 76, 'text-anchor': 'end' }, `${significant(100 - depthPercent, 4)}%`),
    svgNode('path', { d: `M${middle - half} 88v6H${middle + half}v-6`, class: 'exoplanet-bracket' }),
    svgNode('text', { x: middle, y: 108, 'text-anchor': 'middle' }, duration))
  return svg
}
