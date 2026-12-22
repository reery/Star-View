import { formatOrbitalDistance, type KnownPlanet, type PlanetarySystem } from './planetary-systems'
import { smallBodies } from './small-body-properties'
import { svgNode as svgElement } from './spectral-chart'
import { starDisplayColor, type StarColorMode } from './astronomy'
import type { StarSystem } from './star-systems'
import type { BinaryPair } from './stellar-orbits'
import { renderStellarSystem } from './stellar-system-card'
import { Earth, Leaf, createElement } from 'lucide'
import type { Star } from './catalog-model'
import { habitableZoneForStar, type HabitableZone } from './habitable-zone'

const renderedSystems = new WeakMap<HTMLElement, string>()
// Hosts whose habitable zone is shown; a host's zone starts hidden.
const habitableZoneVisibility = new WeakMap<HTMLElement, Set<string>>()
const diagramUpdates = new WeakMap<HTMLElement, (selectedId: string | null) => void>()

function orbitalDiagram(system: PlanetarySystem, hostColor: string, zone: HabitableZone | null = null, selectedBody?: KnownPlanet): SVGSVGElement {
  const displayed = selectedBody ? [...system.planets, selectedBody] : system.planets
  const positioned = displayed.filter((planet) => planet.semiMajorAxisAu !== null && planet.semiMajorAxisAu > 0 && !('distanceLimit' in planet && planet.distanceLimit))
  const svg = svgElement('svg', { viewBox: '0 0 260 94', class: 'planet-orbit-diagram', role: 'img',
    'aria-label': `${system.name}: ${displayed.map((planet) => `${planet.name} ${formatOrbitalDistance(planet)}`).join(', ')}. Logarithmic orbital distance scale; body sizes and orbits are schematic, not current positions.` })
  const distances = positioned.map((planet) => planet.semiMajorAxisAu!)
  // Include both zone edges in the same distance scale, even when all known
  // planets lie closer to the host or beyond the zone.
  if (zone) distances.push(zone.innerAu, zone.outerAu)
  const nearest = Math.min(...distances)
  const farthest = Math.max(...distances)
  const sunX = 22
  const centerY = 42
  const orbits = svgElement('g', {})
  const bodies = svgElement('g', {})
  const fractionForDistance = (distance: number) => farthest === nearest ? 0.5 : Math.log(distance / nearest) / Math.log(farthest / nearest)
  const habitableZone = svgElement('g', { class: 'planet-habitable-zone' })
  if (zone) {
    const ellipse = (distance: number) => {
      const fraction = fractionForDistance(distance)
      const rx = 30 + 188 * fraction
      const ry = 10 + 20 * fraction
      return `M ${sunX + rx} ${centerY} a ${rx} ${ry} 0 1 0 ${-2 * rx} 0 a ${rx} ${ry} 0 1 0 ${2 * rx} 0 Z`
    }
    habitableZone.append(svgElement('title', {}, `Conservative habitable zone · ${zone.innerAu.toPrecision(3)}–${zone.outerAu.toPrecision(3)} AU`),
      svgElement('path', { d: `${ellipse(zone.outerAu)} ${ellipse(zone.innerAu)}`, 'fill-rule': 'evenodd',
        'data-inner-au': zone.innerAu, 'data-outer-au': zone.outerAu }))
    svg.setAttribute('aria-label', `${svg.getAttribute('aria-label')} Conservative habitable zone: ${zone.innerAu.toPrecision(3)}–${zone.outerAu.toPrecision(3)} AU, host star only.`)
  }
  // Logarithmic spacing separates the inner planets in a narrow panel. The host
  // is a symbolic origin: its zero distance cannot occupy a logarithmic axis.
  positioned.forEach((planet) => {
    const fraction = fractionForDistance(planet.semiMajorAxisAu!)
    const x = 52 + 188 * fraction
    const orbit = svgElement('ellipse', { cx: sunX, cy: centerY, rx: x - sunX, ry: 10 + 20 * fraction,
      class: 'planet-orbit', 'data-orbit-id': planet.id })
    orbits.append(orbit)
    const body = svgElement('g', { class: 'planet-body', 'data-planet-id': planet.id })
    const title = svgElement('title', {}, `${planet.name} · ${formatOrbitalDistance(planet)}`)
    // Symbol sizes preserve legibility rather than representing physical radii.
    const radius = ['jupiter', 'saturn'].includes(planet.id) ? 4.5 : ['uranus', 'neptune'].includes(planet.id) ? 3.5 : 2.5
    const marker = svgElement('circle', { cx: x, cy: centerY, r: radius, fill: planet.color, class: 'planet-marker' })
    const halo = svgElement('circle', { cx: x, cy: centerY, r: radius + 3, class: 'planet-highlight' })
    body.append(title, halo)
    if (planet.id === 'saturn') body.append(svgElement('ellipse', { cx: x, cy: centerY, rx: 8, ry: 2.5,
      fill: 'none', stroke: planet.color, 'stroke-width': 1, transform: `rotate(-25 ${x} ${centerY})` }))
    body.append(marker)
    bodies.append(body)
  })
  const glowId = `system-star-glow-${system.hostStarId}`
  const glow = svgElement('radialGradient', { id: glowId })
  glow.append(svgElement('stop', { offset: 0, 'stop-color': hostColor, 'stop-opacity': 0.6 }),
    svgElement('stop', { offset: 1, 'stop-color': hostColor, 'stop-opacity': 0 }))
  const definitions = svgElement('defs', {})
  definitions.append(glow)
  const star = svgElement('g', {})
  star.append(svgElement('circle', { cx: sunX, cy: centerY, r: 20, fill: `url(#${glowId})` }),
    svgElement('circle', { cx: sunX, cy: centerY, r: 6, fill: hostColor }),
    svgElement('circle', { cx: sunX, cy: centerY, r: 3, fill: '#fff8ed' }))
  svg.append(definitions, habitableZone, orbits, star, bodies)
  return svg
}

export function highlightSystemPlanet(container: HTMLElement, selectedId: string | null): void {
  diagramUpdates.get(container)?.(selectedId)
  for (const row of container.querySelectorAll<HTMLElement>('.planet-row')) {
    const button = row.querySelector<HTMLButtonElement>('button')!
    const selected = String(row.dataset.planetId === selectedId)
    button.setAttribute('aria-pressed', selected)
    button.setAttribute('aria-expanded', selected)
  }
  for (const node of container.querySelectorAll<SVGElement>('[data-orbit-id], .planet-body')) {
    node.classList.toggle('is-highlighted', (node.dataset.planetId ?? node.dataset.orbitId) === selectedId)
  }
}

function planetList(planets: readonly KnownPlanet[], hostName: string, onPlanetSelect: (id: string) => void): HTMLDListElement {
  const list = document.createElement('dl')
  list.className = 'properties planet-list'
  list.setAttribute('aria-label', `Orbital distances from ${hostName}`)
  for (const planet of planets) {
    const row = document.createElement('div')
    row.className = 'planet-row'
    row.dataset.planetId = planet.id
    const name = document.createElement('dt')
    const swatch = document.createElement('span')
    swatch.className = 'star-swatch'
    swatch.style.backgroundColor = planet.color
    swatch.setAttribute('aria-hidden', 'true')
    name.append(swatch, planet.name)
    const value = document.createElement('dd')
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'object-type-toggle'
    button.setAttribute('aria-label', `${planet.name}, orbital distance ${formatOrbitalDistance(planet)} from ${hostName}`)
    button.setAttribute('aria-pressed', 'false')
    button.setAttribute('aria-controls', 'planet-card')
    button.setAttribute('aria-expanded', 'false')
    button.textContent = formatOrbitalDistance(planet)
    row.addEventListener('click', () => onPlanetSelect(planet.id))
    value.append(button)
    row.append(name, value)
    list.append(row)
  }
  return list
}

export function renderSystemCard(container: HTMLElement, planetSystems: readonly PlanetarySystem[], system: StarSystem | undefined,
  selectedStar: Star, colorMode: StarColorMode, onPlanetSelect: (planetId: string) => void, onOrbitTool: (pair: BinaryPair) => void,
  onStarSelect: (starId: string) => void): void {
  const selectedId = selectedStar.id
  const stellarCount = system?.components.length ?? 1
  const key = `${planetSystems.map(({ hostStarId }) => hostStarId).join('|')}:${system?.components.map(({ star }) => star.id).join('|') ?? ''}:${selectedId}:${colorMode}:${selectedStar.luminosity_solar}:${selectedStar.temperature_k}`
  if (renderedSystems.get(container) === key && container.childElementCount > 0) return
  const zonesVisible = habitableZoneVisibility.get(container) ?? new Set<string>()
  for (const hostId of zonesVisible) if (!planetSystems.some(({ hostStarId }) => hostStarId === hostId)) zonesVisible.delete(hostId)
  habitableZoneVisibility.set(container, zonesVisible)
  const updates: ((selectedPlanet: string | null) => void)[] = []
  diagramUpdates.set(container, (selectedPlanet) => { for (const update of updates) update(selectedPlanet) })
  const content: HTMLElement[] = []
  const hosts = planetSystems.filter(({ planets }) => planets.length)
  if (hosts.length) {
    const section = document.createElement('section')
    const heading = document.createElement('h3')
    heading.className = 'card-subgroup-heading stellar-system-heading'
    heading.id = 'system-planets-heading'
    const total = hosts.reduce((count, { planets }) => count + planets.length, 0)
    heading.textContent = `${total} known ${total === 1 ? 'planet' : 'planets'}`
    heading.prepend(createElement(Earth, { class: 'system-heading-icon', width: 18, height: 18, 'stroke-width': 1.7, 'aria-hidden': 'true' }))
    section.setAttribute('aria-labelledby', heading.id)
    section.append(heading)
    // In a multiple system every component's planets show, the selected star's first, each under
    // its host's own heading with that component's name, as in the card's star list.
    hosts.forEach((hostSystem, index) => {
      const hostStar = hostSystem.hostStarId === selectedId ? selectedStar : system?.components.find(({ star }) => star.id === hostSystem.hostStarId)?.star
      const planets = stellarCount > 1 && hostStar ? { ...hostSystem, name: hostStar.name } : hostSystem
      const suffix = index ? `-${index + 1}` : ''
      const figure = document.createElement('figure')
      figure.id = `planet-system-figure${suffix}`
      figure.className = 'planet-system-figure'
      figure.hidden = !planets.planets.some((planet) => planet.semiMajorAxisAu !== null && planet.semiMajorAxisAu > 0 && !planet.distanceLimit)
      const zone = hostStar ? habitableZoneForStar(hostStar) : null
      const hostColor = hostStar ? starDisplayColor(hostStar, colorMode).getStyle() : 'var(--selected-star-color)'
      const zoneToggle = document.createElement('button')
      zoneToggle.id = `habitable-zone-toggle${suffix}`
      zoneToggle.type = 'button'
      zoneToggle.className = 'panel-lock stellar-header-control habitable-zone-toggle'
      zoneToggle.disabled = !zone || figure.hidden
      zoneToggle.setAttribute('aria-label', planets.hostStarId === selectedId ? 'Habitable zone' : `Habitable zone of ${planets.name}`)
      zoneToggle.setAttribute('aria-controls', figure.id)
      zoneToggle.append(createElement(Leaf, { width: 18, height: 18, 'stroke-width': 1.7, 'aria-hidden': 'true' }))
      function updateZoneToggle(): void {
        const zoneVisible = Boolean(zone && zonesVisible.has(planets.hostStarId))
        zoneToggle.setAttribute('aria-pressed', String(zoneVisible))
        zoneToggle.title = zoneToggle.disabled
          ? 'Habitable zone unavailable · Requires orbital distances, host luminosity and temperature within 2600–7200 K'
          : `${zoneVisible ? 'Hide' : 'Show'} habitable zone · ${zone!.innerAu.toPrecision(3)}–${zone!.outerAu.toPrecision(3)} AU · Kopparapu (2014), conservative, 1 Earth mass, host star only`
      }
      let drawn: string | undefined
      updates.push((selectedPlanet) => {
        const zoneVisible = zonesVisible.has(planets.hostStarId)
        const selectedBody = planets.hostStarId === 'sun' ? smallBodies.find((body) => body.id === selectedPlanet) : undefined
        // Only a small body or the habitable zone changes the diagram; other selections just highlight it.
        const diagram = `${selectedBody?.id}:${zoneVisible}`
        if (diagram === drawn) return
        drawn = diagram
        figure.replaceChildren(orbitalDiagram(planets, hostColor, zoneVisible ? zone : null, selectedBody))
      })
      zoneToggle.addEventListener('click', () => {
        if (!zonesVisible.delete(planets.hostStarId)) zonesVisible.add(planets.hostStarId)
        updateZoneToggle()
        const selectedPlanet = container.querySelector<HTMLElement>('.planet-row:has(button[aria-pressed="true"])')?.dataset.planetId ?? null
        highlightSystemPlanet(container, selectedPlanet)
      })
      updateZoneToggle()
      if (stellarCount > 1) {
        const hostHeading = document.createElement('div')
        hostHeading.className = 'card-subgroup-heading stellar-orbit-heading planet-host-heading'
        const hostTitle = document.createElement('h3')
        hostTitle.textContent = `${planets.planets.length} around `
        if (planets.hostStarId === selectedId) hostTitle.append(planets.name)
        else {
          const hostLink = Object.assign(document.createElement('button'), { type: 'button', className: 'constellation-info-link', textContent: planets.name, title: `Select ${planets.name}` })
          hostLink.addEventListener('click', () => onStarSelect(planets.hostStarId))
          hostTitle.append(hostLink)
        }
        const controls = document.createElement('div')
        controls.className = 'stellar-orbit-controls'
        controls.append(zoneToggle)
        hostHeading.append(hostTitle, controls)
        section.append(hostHeading)
      } else {
        zoneToggle.classList.add('stellar-orbit-view-toggle')
        heading.append(zoneToggle)
      }
      const list = planetList(planets.planets, planets.name, onPlanetSelect)
      list.title = planets.source.note
      section.append(figure, list)
      if (planets.hostStarId === 'sun') {
        for (const [group, label] of [['asteroid-belt', 'Asteroid belt'], ['dwarf-planets', 'Dwarf planets']] as const) {
          const disclosure = document.createElement('details')
          disclosure.className = 'designation-details system-body-group'
          disclosure.dataset.bodyGroup = group
          const summary = document.createElement('summary')
          summary.textContent = label
          const bodies = planetList(smallBodies.filter((body) => body.group === group).sort((a, b) => a.semiMajorAxisAu - b.semiMajorAxisAu), planets.name, onPlanetSelect)
          bodies.title = 'JPL osculating heliocentric orbital semi-major axes; epochs and provenance in each object’s Specs. Not current distances.'
          disclosure.append(summary, bodies)
          section.append(disclosure)
        }
      }
    })
    content.push(section)
  }
  if (system) content.push(renderStellarSystem(system, selectedId, colorMode, onOrbitTool))
  container.replaceChildren(...content)
  renderedSystems.set(container, key)
}
