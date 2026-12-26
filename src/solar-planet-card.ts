import { YEAR_DAYS, collapsible, duration, note, propertyList, section } from './exoplanet-card'
import { globeImages, planetScale, scalePosition } from './exoplanet-visuals'
import { significant } from './format'
import { planetPhysicalSpecs, planetPressureSpec, solarPlanets, type PlanetSpec, type SolarPlanetDescription } from './planet-properties'
import { attachPopoverTooltip } from './popover-tooltips'
import { KM_PER_AU, planetOrbit } from './solar-system-sky'
import { svgNode } from './spectral-chart'

const JUMP_ON_EARTH_M = 0.5
const JUMPS_PER_TAP = 5
const TILT_LABEL_MIN_DEG = 10
const GAS_COLORS = ['var(--accent)', 'var(--stat-bar-reference)', '#8cbd9b', '#c98a7a', '#8f8a84']
// Where Earth has the same pressure: U.S. Standard Atmosphere 1976, or seawater of 1,025 kg/m³ below sea level.
const PRESSURE_ON_EARTH: Readonly<Record<string, string>> = {
  mercury: 'more than 1,000 km above Earth', venus: 'about 900 m deep in Earth’s ocean',
  earth: 'sea level', mars: 'about 34 km above Earth',
}

const earth = solarPlanets.find((planet) => planet.id === 'earth')!
const minus = (text: string) => text.replaceAll('-', '−')
const degrees = (kelvin: readonly number[], convert: (kelvin: number) => number, unit: string) =>
  `${kelvin.map((value) => minus(Math.round(convert(value)).toLocaleString('en-US'))).join(' to ')} ${unit}`
const celsius = (kelvin: readonly number[]) => degrees(kelvin, (value) => value - 273.15, '°C')
const temperatures = (planet: SolarPlanetDescription) => planet.temperatureAtOneBarK !== undefined ? [planet.temperatureAtOneBarK]
  : planet.meanSurfaceTemperatureK !== undefined ? [planet.meanSurfaceTemperatureK] : [planet.surfaceTemperatureMinK!, planet.surfaceTemperatureMaxK!]
const pressure = (planet: SolarPlanetDescription) => planet.surfacePressurePa ?? planet.surfacePressureUpperPa
const pressureText = (planet: SolarPlanetDescription) => planet.surfacePressurePa ? `${significant(planet.surfacePressurePa / 100_000)} bar`
  : planetPressureSpec(planet).value
const sunlight = (planet: SolarPlanetDescription) => planetOrbit(planet.id).semiMajorAxisAu ** -2
const earthMasses = (planet: SolarPlanetDescription) => {
  const ratio = planet.massKg / earth.massKg
  return ratio < 1 ? `${significant(ratio * 100, 2)}% of Earth’s` : ratio === 1 ? 'Earth’s mass' : `${significant(ratio)}× Earth’s`
}

interface Comparison {
  readonly id: string
  readonly title: string
  readonly ends: readonly [number, number]
  readonly linear?: boolean
  /** Every other label sits lower, where labels are close together. */
  readonly staggered?: boolean
  readonly ticks: readonly (readonly [label: string, value: number])[]
  readonly endLabels?: readonly [string, string]
  readonly values: (planet: SolarPlanetDescription) => readonly number[]
  readonly text: (planet: SolarPlanetDescription) => string
}

const massComparison: Comparison = { id: 'mass', title: 'Mass', ends: [0.04, 400], ticks: [['0.1×', 0.1], ['Earth 1×', 1], ['10×', 10], ['100×', 100]],
  values: (planet) => [planet.massKg / earth.massKg], text: earthMasses }
const densityComparison: Comparison = { id: 'density', title: 'Density', ends: [0, 8.4], linear: true, ticks: [['Water 1', 1], ['Rock 3', 3], ['Iron 7.9', 7.87]],
  values: (planet) => [planet.meanDensityKgM3 / 1000], text: (planet) => `${significant(planet.meanDensityKgM3 / 1000)} g/cm³` }
// Hot and close to the Sun on the left, as on the star cards.
const sunlightComparison: Comparison = { id: 'sunlight', title: 'Sunlight', ends: [10, 0.0008], ticks: [['Earth 1×', 1], ['0.1×', 0.1], ['0.01×', 0.01], ['0.001×', 0.001]],
  values: (planet) => [sunlight(planet)], text: (planet) => `${significant(sunlight(planet))}×Earth` }
const temperatureComparison: Comparison = { id: 'heat', title: 'Temperature', ends: [773.15, 0], linear: true, staggered: true,
  ticks: [['Lead melts 327°', 600.6], ['Boils 100°', 373.15], ['Water freezes 0°', 273.15]], endLabels: ['500 °C', '−273 °C'],
  values: temperatures, text: (planet) => celsius(temperatures(planet)) }
const pressureComparison: Comparison = { id: 'air', title: 'Surface pressure', ends: [1e8, 1e-10], staggered: true,
  ticks: [['1 km deep', 1.016e7], ['Sea level', 101_325], ['50 km up', 79.8], ['Space Station, 400 km up', 1.45e-6]],
  values: (planet) => pressure(planet) ? [pressure(planet)!] : [], text: (planet) => pressure(planet) ? `${pressureText(planet)}, same as ${PRESSURE_ON_EARTH[planet.id]}` : 'no solid surface' }

/** All planets on one scale. Dots that would overlap stack upward; the selected planet stays on the line. */
function comparisonScale(selected: SolarPlanetDescription, comparison: Comparison): HTMLElement {
  const { id, title, ends, linear, staggered, ticks, endLabels, values, text } = comparison
  const own = values(selected)
  const labeled = solarPlanets.map((planet) => ({ planet, label: text(planet) }))
  const scale = planetScale({ ends, linear, ticks, className: `planet-comparison${staggered ? ' is-staggered' : ''}${id === 'heat' ? ' is-heat' : ''}`,
    bands: own.length > 1 ? [{ low: own[0]!, high: own[1]!, className: 'planet-comparison-range' }] : [] })
  scale.removeAttribute('aria-hidden')
  scale.setAttribute('role', 'img')
  scale.setAttribute('aria-label', `${title}. ${labeled.map(({ planet, label }) => `${planet.name}: ${label}`).join('. ')}.`)
  endLabels?.forEach((label, index) => {
    const end = document.createElement('span')
    end.className = 'planet-comparison-end'
    end.style[index ? 'right' : 'left'] = '-7px'
    end.textContent = label
    scale.append(end)
  })
  const dots = labeled.flatMap(({ planet, label }) => values(planet).map((value) => ({ planet, label, selected: planet === selected, left: scalePosition(value, ends, linear), lane: 0 })))
    .sort((a, b) => Number(b.selected) - Number(a.selected) || a.left - b.left)
  dots.forEach((dot, index) => {
    // Distances in percent of the scale, about 3.4 px each on the narrowest card.
    if (!dot.selected) while (dots.slice(0, index).some((other) => other.lane === dot.lane && Math.abs(other.left - dot.left) < (other.selected ? 5.5 : 3.8))) dot.lane++
    const mark = document.createElement('span')
    mark.className = `planet-comparison-dot${dot.selected ? ' is-selected' : ''}`
    mark.dataset.planetId = dot.planet.id
    mark.style.left = `${dot.left}%`
    mark.style.top = `${3 - 13 * dot.lane}px`
    const image = document.createElement('img')
    image.src = globeImages[`./assets/planet-sizes/${dot.planet.id}.webp`]!
    image.alt = ''
    const tooltip = document.createElement('span')
    tooltip.id = `planet-comparison-${id}-${index}`
    tooltip.className = 'tooltip mass-metric-tooltip planet-metric-tooltip'
    tooltip.setAttribute('role', 'tooltip')
    const name = document.createElement('strong')
    name.textContent = dot.planet.name
    tooltip.append(name, ` ${dot.label}`)
    mark.append(image)
    attachPopoverTooltip(mark, tooltip)
    scale.append(mark, tooltip)
  })
  scale.style.marginTop = `${13 + 13 * Math.max(...dots.map((dot) => dot.lane))}px`
  return scale
}

/** The same push-off on both planets; a tap plays a few jumps in real time. */
function jumpButton(planet: SolarPlanetDescription): HTMLButtonElement {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'planet-jump'
  const height = (body: SolarPlanetDescription) => JUMP_ON_EARTH_M * earth.surfaceGravityMs2 / body.surfaceGravityMs2
  const ground = 92, unitsPerMeter = 27
  const place = (x: number, meters: number) => `translate(${x} ${ground - unitsPerMeter * meters})`
  const svg = svgNode('svg', { viewBox: '0 0 208 116', 'aria-hidden': 'true' })
  const jumpers = (planet === earth ? [{ body: earth, x: 86 }] : [{ body: planet, x: 34 }, { body: earth, x: 138 }]).map(({ body, x }) => {
    const person = (className: string, meters: number) => {
      const figure = svgNode('g', { class: className, transform: place(x, meters) })
      figure.append(svgNode('circle', { cy: -38, r: 4.5 }), svgNode('path', { d: 'M0-29V-18M0-28L-7.500-22M0-28L7.500-22M0-18L-4.500-2.500M0-18L4.500-2.500' }))
      return figure
    }
    const top = ground - unitsPerMeter * height(body)
    const group = svgNode('g', { class: body === planet ? 'is-selected' : '' })
    const jumper = person('planet-jumper', 0)
    group.append(person('planet-jump-peak', height(body)), jumper,
      svgNode('path', { d: `M${x + 20} ${ground}V${top}M${x + 16} ${ground}h8M${x + 16} ${top}h8`, class: 'exoplanet-bracket' }),
      svgNode('text', { x: x + 29, y: Math.min(ground - 3, (ground + top) / 2 + 4) }, `${significant(height(body), 2)} m`),
      svgNode('path', { d: `M${x - 26} ${ground + 2}H${x + 62}`, class: 'planet-jump-ground', stroke: body.color, ...body.temperatureAtOneBarK === undefined ? {} : { 'stroke-dasharray': '4 4' } }),
      svgNode('text', { x: x + 18, y: ground + 18, 'text-anchor': 'middle' }, body.name))
    svg.append(group)
    return { jumper, x, gravity: body.surfaceGravityMs2 }
  })
  svg.append(svgNode('path', { d: 'M193 8l9 5.500-9 5.500z', class: 'planet-jump-play' }))
  button.append(svg)
  button.setAttribute('aria-label', `Play the jump. The same jump reaches ${significant(height(planet), 2)} m${planet === earth ? '' : ` on ${planet.name} and ${JUMP_ON_EARTH_M} m`} on Earth.`)
  const speed = Math.sqrt(2 * earth.surfaceGravityMs2 * JUMP_ON_EARTH_M)
  const interval = Math.max(...jumpers.map(({ gravity }) => 2 * speed / gravity)) + 0.45
  let frame = 0
  button.addEventListener('click', () => {
    cancelAnimationFrame(frame)
    button.classList.add('is-playing')
    let start: number | undefined
    const step = (time: number) => {
      start ??= time
      const elapsed = (time - start) / 1000
      const playing = elapsed < JUMPS_PER_TAP * interval && button.checkVisibility()
      const t = playing ? elapsed % interval : 0
      for (const { jumper, x, gravity } of jumpers) jumper.setAttribute('transform', place(x, Math.max(0, speed * t - gravity * t * t / 2)))
      if (playing) frame = requestAnimationFrame(step)
      else button.classList.remove('is-playing')
    }
    frame = requestAnimationFrame(step)
  })
  return button
}

function tiltFigure(planet: SolarPlanetDescription): SVGSVGElement {
  const tilt = planet.axialTiltDeg
  const x = 100, y = 92, arc = 66
  const at = (angle: number, radius: number) => `${x + radius * Math.sin(angle * Math.PI / 180)} ${y - radius * Math.cos(angle * Math.PI / 180)}`
  const [width, height] = planet.id === 'saturn' ? [146, 87] : [78, 78]
  const svg = svgNode('svg', { viewBox: '-10 10 220 164', class: 'exoplanet-orbit', role: 'img', 'aria-label': `${planet.name}’s axis, tilted ${tilt}°, with an arrow showing which way it spins.` })
  const axis = svgNode('g', { transform: `rotate(${tilt} ${x} ${y})` })
  axis.append(svgNode('path', { d: `M${x} ${y - 72}V${y + 72}`, class: 'planet-tilt-axis' }),
    svgNode('image', { href: globeImages[`./assets/planet-sizes/${planet.id}.webp`]!, x: x - width / 2, y: y - height / 2, width, height }),
    // Around the north end, the near side moves east.
    svgNode('path', { d: `M${x - 6} ${y - 58}a13 5 0 1 0 19 5`, class: 'planet-spin' }),
    svgNode('path', { d: `M${x + 13.5} ${y - 60}l4 7.500h-8z`, class: 'planet-spin-head' }))
  svg.append(svgNode('path', { d: `M8 ${y}H192M${x} ${y}V${y - 76}`, class: 'planet-tilt-guide' }), axis)
  if (tilt >= TILT_LABEL_MIN_DEG) {
    const [labelX, labelY] = at(tilt / 2, arc + 6).split(' ').map(Number) as [number, number]
    svg.append(svgNode('path', { d: `M${at(0, arc)}A${arc} ${arc} 0 0 1 ${at(tilt, arc)}`, class: 'planet-tilt-arc' }),
      svgNode('text', { x: labelX, y: labelY + (tilt < 60 ? 0 : 4) }, `${significant(tilt)}°`))
  }
  return svg
}

/** The orbit from above, to scale, inside its neighbors' orbits. Bodies follow their real perihelion directions. */
function orbitFigure(planet: SolarPlanetDescription): SVGSVGElement {
  const index = solarPlanets.indexOf(planet)
  const reach = (body: SolarPlanetDescription) => { const { semiMajorAxisAu, eccentricity } = planetOrbit(body.id); return semiMajorAxisAu * (1 + eccentricity) }
  const next = solarPlanets[index + 1]
  const outermost = next && reach(next) < reach(planet) * 2.2 ? next : planet
  const scale = 92 / reach(outermost)
  const svg = svgNode('svg', { viewBox: '-10 18 220 164', class: 'exoplanet-orbit planet-orbit-figure', role: 'img', 'aria-label': `Orbit of ${planet.name} from above, to scale, with the closest and farthest points from the Sun.` })
  for (const body of solarPlanets.slice(0, solarPlanets.indexOf(outermost) + 1)) {
    const { semiMajorAxisAu, eccentricity, perihelionLongitudeDeg } = planetOrbit(body.id)
    const radius = semiMajorAxisAu * scale
    const orbit = svgNode('g', { transform: `rotate(${-perihelionLongitudeDeg} 100 100)` })
    orbit.append(svgNode('ellipse', { cx: 100 - radius * eccentricity, cy: 100, rx: radius, ry: radius * Math.sqrt(1 - eccentricity ** 2), class: body === planet ? 'exoplanet-orbit-path' : 'planet-orbit' }))
    if (body === planet) orbit.append(svgNode('circle', { cx: 100 + radius * (1 - eccentricity), cy: 100, r: 4, class: 'planet-perihelion' }),
      svgNode('circle', { cx: 100 - radius * (1 + eccentricity), cy: 100, r: 4, class: 'planet-aphelion' }))
    svg.append(orbit)
  }
  svg.append(svgNode('circle', { cx: 100, cy: 100, r: 4.5, fill: '#ffe2ad' }))
  return svg
}

function atmosphere(planet: SolarPlanetDescription, specRow: (spec: PlanetSpec) => HTMLElement): Node[] {
  const spec = planetPressureSpec(planet)
  const pascal = pressure(planet)
  const shown = pascal ? { ...spec, value: pressureText(planet), comparison: planet.surfacePressurePa && planet !== earth ? `${significant(pascal / earth.surfacePressurePa!, 2)}×Earth` : '',
    conversions: [spec.value, `Same as ${PRESSURE_ON_EARTH[planet.id]}`] } : spec
  const composition = specRow({ id: 'composition', label: 'Composition', value: '', comparison: '', detail: `The main gases or atoms in the atmosphere or exosphere. ${planet.notes.atmosphere}` })
  const gases = planet.composition.map((gas) => ({ name: `${gas.name} (${gas.symbol})`, abundance: 'abundance' in gas ? gas.abundance : undefined }))
  const shares = gases.filter(({ abundance }) => abundance?.endsWith('%'))
  const traces = gases.filter((gas) => !shares.includes(gas))
  const nodes: Node[] = [propertyList([specRow(shown)]), ...pascal ? [comparisonScale(planet, pressureComparison)] : [], propertyList([composition])]
  if (shares.length) {
    const bar = document.createElement('div')
    bar.className = 'planet-gases'
    bar.setAttribute('aria-hidden', 'true')
    const list = document.createElement('ul')
    list.className = 'planet-gas-list'
    shares.forEach(({ name, abundance }, index) => {
      const share = document.createElement('span')
      share.style.flexGrow = String(parseFloat(abundance!))
      const item = document.createElement('li')
      item.textContent = `${name} ${abundance}`
      for (const element of [share, item]) element.style.setProperty('--gas-color', GAS_COLORS[index % GAS_COLORS.length]!)
      bar.append(share)
      list.append(item)
    })
    nodes.push(bar, list)
  }
  if (traces.length) nodes.push(note(`${shares.length ? 'Traces: ' : ''}${traces.map(({ name, abundance }) => `${name}${abundance ? ` ${abundance}` : ''}`).join(', ')}`))
  return nodes
}

function sourceNotes(planet: SolarPlanetDescription): HTMLElement {
  const container = document.createElement('div')
  container.className = 'planet-source-notes'
  const links = note('Sources: ')
  const sources = [[`NASA ${planet.name} fact sheet`, `https://nssdc.gsfc.nasa.gov/planetary/factsheet/${planet.id}fact.html`], ['JPL orbital elements', 'https://ssd.jpl.nasa.gov/planets/approx_pos.html']] as const
  sources.forEach(([label, url], index) => {
    const link = document.createElement('a')
    link.href = url
    link.target = '_blank'
    link.rel = 'noreferrer'
    link.textContent = label
    links.append(index ? ', ' : '', link)
  })
  const { notes } = planet
  const texts = [...planet.flattening === 0 ? [['Flattening', 'Rounded to zero in the source; the planet is not a perfect sphere.']] : [],
    ['Surface area', notes.surfaceArea], ['Temperature', notes.surfaceTemperatures], ['Absolute magnitude', notes.absoluteMagnitude],
    ['Apparent magnitude', notes.apparentMagnitude], ['Atmosphere', notes.atmosphere]]
  container.append(...texts.map(([label, text]) => note(`${label}: ${text}`)), links)
  return container
}

export function renderSolarPlanetSpecs(container: HTMLElement, planet: SolarPlanetDescription, specRow: (spec: PlanetSpec) => HTMLElement): void {
  const specs = new Map(planetPhysicalSpecs(planet).map((spec) => [spec.id, spec]))
  // Each spec leaves the map once shown, so whatever has no place above ends up under More measurements.
  const take = (id: string, change: Partial<PlanetSpec> = {}): HTMLElement => {
    const spec = specs.get(id)!
    specs.delete(id)
    return specRow({ ...spec, comparison: '', ...change })
  }
  const lead = (row: HTMLElement) => { row.classList.add('planet-lead'); return row }
  const group = (className: string, ...content: Node[]) => {
    const element = document.createElement('div')
    element.className = className
    element.append(...content)
    return element
  }
  const isEarth = planet === earth
  const { semiMajorAxisAu, eccentricity } = planetOrbit(planet.id)
  const yearDays = YEAR_DAYS * semiMajorAxisAu ** 1.5
  const daysPerYear = yearDays * 24 / planet.solarDayHours
  const orbitSource = 'JPL Solar System Dynamics, approximate orbital elements for J2000.'
  const derived = (id: string, label: string, value: string, extra: Partial<PlanetSpec> = {}) => specRow({ id, label, value, comparison: '', detail: orbitSource, ...extra })
  const distance = (id: string, label: string, au: number) => {
    const row = derived(id, label, `${significant(au)} AU`, { conversions: [`${significant(au * KM_PER_AU / 1e6, 4)} million km`] })
    row.classList.add(`planet-${id}-row`)
    return row
  }
  const heat = (kelvin: readonly number[]) => ({ value: celsius(kelvin), conversions: [degrees(kelvin, (value) => value * 9 / 5 - 459.67, '°F'), degrees(kelvin, (value) => value, 'K')] })

  const facts = group('planet-size-facts',
    group('exoplanet-metric', propertyList([take('mean-diameter', { comparison: specs.get('mean-diameter')!.comparison })])),
    group('exoplanet-metric', propertyList([take('mass', isEarth ? {} : { value: earthMasses(planet), comparison: specs.get('mass')!.value })]), comparisonScale(planet, massComparison)),
    group('exoplanet-metric', propertyList([take('mean-density')]), comparisonScale(planet, densityComparison)))

  const weight = Math.round(70 * planet.surfaceGravityMs2 / earth.surfaceGravityMs2)
  const gravity = group('planet-gravity-layout', jumpButton(planet), propertyList([lead(take('surface-gravity')),
    ...isEarth ? [] : [lead(specRow({ id: 'felt-weight', label: '70 kg feels like', value: `${weight} kg`, comparison: '', detail: 'Calculated from the gravity shown here.',
      definition: 'What a bathroom scale made for Earth would show for a person of 70 kg.' }))]]))

  const rotation = group('planet-motion-layout', tiltFigure(planet), orbitFigure(planet),
    propertyList([lead(take('synodic-rotation-period', { label: 'Day, noon to noon', ...planet.solarDayHours < 48 ? { value: `${significant(planet.solarDayHours, 4)} hours` } : {} }))]),
    propertyList([lead(derived('orbital-period', 'Year', duration(yearDays), { detail: `Calculated from the size of the orbit. ${orbitSource}` }))]),
    propertyList([take('axial-inclination'), take('flattening'), derived('days-per-year', 'Days per year', significant(daysPerYear, daysPerYear < 100 ? 2 : 3),
      { definition: 'How often noon comes around during one orbit of the Sun.', detail: 'Year length divided by day length.' })]),
    propertyList([distance('perihelion', 'Closest', semiMajorAxisAu * (1 - eccentricity)), distance('aphelion', 'Farthest', semiMajorAxisAu * (1 + eccentricity)),
      derived('eccentricity', 'Eccentricity', significant(eccentricity))]))

  const climate = [
    group('exoplanet-metric', propertyList([derived('insolation', 'Sunlight', sunlightComparison.text(planet),
      { definition: 'How much sunlight reaches the planet compared with Earth.', detail: `Calculated from the average distance to the Sun. ${orbitSource}` })]), comparisonScale(planet, sunlightComparison)),
    group('exoplanet-metric', propertyList([take('surface-temperature', heat(temperatures(planet)))]), comparisonScale(planet, temperatureComparison),
      propertyList([take('temperature', { label: 'From sunlight alone', ...heat([planet.blackBodyTemperatureK]) })])),
  ]
  const more = collapsible('More measurements', false, propertyList([...specs.values()].map((spec) => specRow(spec))), sourceNotes(planet))
  // A full-width section bar rather than the tile that groups details inside a section.
  more.className = 'planet-more'
  container.replaceChildren(facts, section('gravity', 'Gravity', gravity), section('motion', 'Rotation and orbit', rotation),
    section('climate', 'Sunlight and temperature', ...climate), section('atmosphere', 'Atmosphere', ...atmosphere(planet, specRow)), more)
}
