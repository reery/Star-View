import type { InfoInline } from './object-info-content'
import { createLoadError } from './load-recovery'
import { streamWhenLoaded } from './content-stream'
import { attachPopoverTooltip } from './popover-tooltips'
import { isExtrasolarPlanet, isSmallBody, planetPhysicalSpecs, specDefinitions, type PlanetDescription, type PlanetSpec } from './planet-properties'
import { smallBodyMedia } from './small-body-media'
import { renderExoplanetSpecs } from './exoplanet-card'
import { renderSolarPlanetSpecs } from './solar-planet-card'
import type { Star } from './catalog-model'
import index from './data/generated/startup-index.json'
import { disposePlanetGlobe, earthGlobeAppearance, moonGlobeAppearance, planetGlobeCreditLine, planetHasGlobe, renderPlanetGlobe, resetPlanetGlobe, setPlanetGlobeBand, type GlobeAppearance } from './planet-globe'
import { renderBandButtons, type GlobeBand } from './globe-bands'
import { bindCompareButtons, createCompareButton, renderMagnifyButton } from './globe-controls'
export { setGlobeEnlarged } from './globe-controls'
import { ArrowDownToLine, ArrowUpRight, Atom, Box, Diameter, Earth, Eye, Moon, Orbit, Radius, ScanLine, Sun, Thermometer, Weight, createElement, type IconNode } from 'lucide'

const primarySpecIds = ['mean-diameter', 'mean-radius', 'mass', 'volume', 'mean-density', 'surface-gravity',
  'escape-velocity', 'synodic-rotation-period', 'sidereal-rotation-period', 'surface-temperature', 'temperature']
const infoIds = new Set(index.planetInfoIds)
const sections = new WeakMap<HTMLElement, { planet: PlanetDescription; info: boolean; moons: boolean }>()

export async function renderPlanetSection(card: HTMLElement, section: 'specs' | 'info' | 'moons', infoLinks: InfoInline): Promise<void> {
  const state = sections.get(card)
  if (!state || section === 'specs' || state[section]) return
  const container = card.querySelector<HTMLElement>(`#planet-${section}`)!
  const current = () => sections.get(card) === state && !card.hidden && !container.hidden && !state[section]
  container.setAttribute('aria-busy', 'true')
  try {
    await streamWhenLoaded(container, (async () => {
      if (section === 'moons') {
        const { renderPlanetMoons } = await import('./moon-card')
        if (!current()) return
        renderPlanetMoons(container, state.planet, factTile)
        state.moons = true
      } else {
        const { renderPlanetInfo } = await import('./planet-info')
        if (!current()) return
        renderPlanetInfo(container, state.planet.id, infoLinks)
        state.info = true
        // The hero image streams in with the article instead of appearing afterwards.
        await container.querySelector('img')?.decode().catch(() => undefined)
      }
    })())
  } catch {
    if (sections.get(card) !== state || card.hidden || container.hidden) return
    container.replaceChildren(createLoadError(section === 'info' ? 'planet Info' : 'moons',
      () => { void renderPlanetSection(card, section, infoLinks) }))
  } finally {
    container.removeAttribute('aria-busy')
  }
}
const specIcons: Readonly<Record<string, IconNode>> = {
  'mean-diameter': Diameter, 'mean-radius': Radius, mass: Weight, volume: Box,
  'mean-density': Atom, 'surface-gravity': ArrowDownToLine, 'escape-velocity': ArrowUpRight,
  'surface-temperature': Thermometer, albedo: Sun,
  'surface-area': ScanLine, temperature: Thermometer,
  'absolute-magnitude': Sun, 'apparent-magnitude': Eye,
  'phase-cycle': Sun,
}

function specTooltipLines(spec: PlanetSpec): readonly string[] | undefined {
  if (spec.conversions) return spec.conversions
  if (spec.temperatureK !== undefined) {
    const format = (temperature: number) => temperature.toLocaleString('en-US', { maximumFractionDigits: 1 })
    const celsius = spec.temperatureK - 273.15
    return [`${format(celsius)} °C`, `${format(celsius * 9 / 5 + 32)} °F`]
  }
  return undefined
}

function sourceLink(url: string): HTMLAnchorElement {
  const link = document.createElement('a')
  link.href = url
  link.target = '_blank'
  link.rel = 'noreferrer'
  return link
}

function specRow(spec: PlanetSpec, showComparison = true, showDetail = true): HTMLDivElement {
  const row = document.createElement('div')
  row.dataset.planetSpec = spec.id
  const label = document.createElement('dt')
  label.textContent = spec.label
  const value = document.createElement('dd')
  const lines = specTooltipLines(spec)
  if (lines) {
    value.classList.add('mass-metric-copy')
    const button = spec.sourceUrl ? sourceLink(spec.sourceUrl) : document.createElement('button')
    if (button instanceof HTMLButtonElement) button.type = 'button'
    button.className = 'mass-metric-help'
    button.textContent = spec.value
    button.setAttribute('aria-label', `${spec.label}: ${spec.value}. ${spec.detail}`)
    const tooltip = document.createElement('span')
    tooltip.id = `planet-${spec.id}-tooltip`
    tooltip.className = 'tooltip mass-metric-tooltip planet-metric-tooltip'
    tooltip.setAttribute('role', 'tooltip')
    for (const line of lines) {
      const span = document.createElement('span')
      span.textContent = line
      tooltip.append(span)
    }
    attachPopoverTooltip(button, tooltip)
    value.append(button, tooltip)
  } else {
    if (spec.sourceUrl) {
      const link = sourceLink(spec.sourceUrl)
      link.textContent = spec.value
      value.append(link)
    } else value.append(spec.value)
    // Provenance and caveats stay available on the value.
    if (showDetail) value.title = spec.detail
  }
  if (showComparison && spec.comparison) {
    const comparison = document.createElement('span')
    comparison.className = 'planet-earth-comparison'
    comparison.textContent = ` (${spec.comparison})`
    value.append(comparison)
  }
  label.classList.add('mass-metric-copy')
  const help = document.createElement('button')
  help.type = 'button'
  help.className = 'mass-metric-help'
  help.textContent = spec.label
  const detailTooltip = document.createElement('span')
  detailTooltip.id = `planet-${spec.id}-detail-tooltip`
  detailTooltip.className = 'tooltip mass-metric-tooltip planet-metric-tooltip'
  detailTooltip.setAttribute('role', 'tooltip')
  detailTooltip.textContent = spec.definition ?? specDefinitions[spec.id] ?? spec.detail
  attachPopoverTooltip(help, detailTooltip)
  label.replaceChildren(help, detailTooltip)
  row.append(label, value)
  return row
}

function earthComparison(spec: PlanetSpec): HTMLSpanElement | undefined {
  if (spec.earthRatio === undefined) return undefined
  const comparison = document.createElement('span')
  comparison.className = 'planet-ratio-row'
  comparison.setAttribute('role', 'img')
  const earthIcon = createElement(Earth, { width: 14, height: 14, 'stroke-width': 1.7, 'aria-hidden': 'true' })
  const text = document.createElement('span')
  text.className = 'planet-ratio-value'
  text.textContent = `${spec.earthRatio.toLocaleString('en-US', { maximumSignificantDigits: 3 })}×`
  const track = document.createElement('span')
  track.className = 'planet-ratio-track mass-ratio-track'
  track.setAttribute('aria-hidden', 'true')
  const fill = document.createElement('span')
  fill.className = 'planet-ratio-fill'
  // A shared bounded scale keeps every ratio in range; equal values sit at the midpoint.
  fill.style.width = `${100 * spec.earthRatio / (1 + spec.earthRatio)}%`
  const reference = document.createElement('span')
  reference.className = 'planet-ratio-earth'
  track.append(fill, reference)
  comparison.title = `${text.textContent} Earth. Earth equality is the midpoint. Bar position = ratio / (1 + ratio).`
  comparison.setAttribute('aria-label', `${text.textContent} Earth`)
  comparison.append(earthIcon, text, track)
  return comparison
}

function factTile(spec: PlanetSpec): HTMLDivElement {
  const row = specRow(spec, false)
  row.className = 'planet-fact-tile'
  const label = row.querySelector('dt')!
  if (!spec.id.startsWith('moon-')) {
    // Keep the icon positioned against the tile while the label owns its tooltip.
    const copy = document.createElement('span')
    copy.className = 'mass-metric-copy planet-fact-label'
    copy.append(...label.childNodes)
    label.classList.remove('mass-metric-copy')
    label.append(copy)
  }
  const icon = createElement(specIcons[spec.iconId ?? spec.id] ?? Orbit, { width: 24, height: 24, 'stroke-width': 1.5, 'aria-hidden': 'true' })
  icon.classList.add('planet-fact-icon')
  row.querySelector('dt')!.prepend(icon)
  const value = row.querySelector('dd')!
  const primaryValue = document.createElement('span')
  primaryValue.className = 'planet-fact-value'
  primaryValue.append(...value.childNodes)
  value.append(primaryValue)
  const comparison = earthComparison(spec)
  if (comparison) value.append(comparison)
  else if (spec.comparison) {
    const note = document.createElement('span')
    note.className = 'planet-fact-note'
    note.textContent = spec.comparison
    value.append(note)
  }
  return row
}

/** Free the card's WebGL globes on close; renderPlanetCard recreates them when it next opens. */
export function releasePlanetCardGlobes(card: HTMLElement): void {
  for (const canvas of card.querySelectorAll('canvas')) disposePlanetGlobe(canvas)
  const globe = card.querySelector<HTMLCanvasElement>('#planet-globe')
  if (!globe) return
  // A canvas cannot obtain a new WebGL context after its context was forcibly lost.
  const fresh = globe.cloneNode(false) as HTMLCanvasElement
  for (const key of Object.keys(fresh.dataset)) delete fresh.dataset[key]
  fresh.classList.remove('is-dragging')
  globe.replaceWith(fresh)
}

export function renderPlanetCard(card: HTMLElement, planet: PlanetDescription, hostStar?: Star): void {
  sections.set(card, { planet, info: false, moons: false })
  const extrasolar = isExtrasolarPlanet(planet)
  card.dataset.planetId = planet.id
  card.querySelector<HTMLElement>('#planet-name')!.textContent = planet.name
  card.querySelector<HTMLElement>('#planet-icon')!.style.setProperty('--planet-color', planet.color)
  const globe = card.querySelector<HTMLCanvasElement>('#planet-globe')!
  let photograph = card.querySelector<HTMLImageElement>('#planet-image')
  if (!photograph) {
    photograph = document.createElement('img')
    photograph.id = 'planet-image'
    photograph.decoding = 'async'
    globe.after(photograph)
  }
  const mediaCredit = card.querySelector<HTMLElement>('#planet-media-credit')!
  const photo = planetHasGlobe(planet.id) ? undefined : smallBodyMedia[planet.id]
  photograph.hidden = !photo
  globe.hidden = Boolean(photo)
  if (photo) {
    photograph.src = photo.image
    photograph.alt = photo.description
    photograph.title = mediaCredit.title = photo.credit
  } else photograph.removeAttribute('src')
  const addEarth = card.querySelector<HTMLButtonElement>('#planet-add-earth')!
  let addMoon = card.querySelector<HTMLButtonElement>('#planet-add-moon')
  if (!addMoon) {
    addMoon = createCompareButton(Moon)
    addMoon.id = 'planet-add-moon'
    addMoon.setAttribute('aria-controls', globe.id)
    addEarth.before(addMoon)
  }
  const globeAvailable = !photo && renderPlanetGlobe(globe, planet.id)
  if (photo) resetPlanetGlobe(globe)
  let band: GlobeBand | undefined
  let companion: GlobeAppearance | undefined
  const updateCredit = () => {
    mediaCredit.textContent = photo ? photo.caption.split(' · ')[0]!
      : planetGlobeCreditLine(planet.id, band, companion)
  }
  globe.parentElement!.hidden = !photo && !globeAvailable
  globe.parentElement!.dataset.mediaType = photo ? 'photograph' : 'globe'
  addEarth.hidden = addMoon.hidden = extrasolar || !globeAvailable
  addEarth.disabled = planet.id === 'earth' || !globeAvailable
  bindCompareButtons(new Map([[addMoon, moonGlobeAppearance], [addEarth, earthGlobeAppearance]]), (next) => {
    companion = next
    renderPlanetGlobe(globe, planet.id, companion)
    updateCredit()
  })
  if (planet.id === 'earth') addEarth.title = 'Earth is already selected'
  updateCredit()
  renderMagnifyButton(globe.parentElement!, globeAvailable ? planet.name : undefined)
  renderBandButtons(globe.parentElement!, globeAvailable ? planet.id : undefined, async (next) => {
    if (!await setPlanetGlobeBand(globe, next)) return false
    band = next
    updateCredit()
    return true
  })
  card.querySelector<HTMLElement>('#planet-moons-toggle')!.hidden = extrasolar || planet.moonCount === 0
  const moons = card.querySelector<HTMLElement>('#planet-moons')!
  const previousMoonGlobe = moons.querySelector<HTMLCanvasElement>('canvas')
  if (previousMoonGlobe) disposePlanetGlobe(previousMoonGlobe)
  delete moons.dataset.selectedMoonId
  moons.replaceChildren()
  card.querySelector<HTMLButtonElement>('#planet-moons-toggle')!.disabled = extrasolar || planet.moonCount === 0
  const infoToggle = card.querySelector<HTMLButtonElement>('#planet-info-toggle')!
  infoToggle.hidden = extrasolar
  const info = card.querySelector<HTMLElement>('#planet-info')!
  info.replaceChildren()
  infoToggle.disabled = extrasolar || !infoIds.has(planet.id)
  card.querySelector<HTMLElement>('.planet-specs-pinned')!.hidden = extrasolar
  const smallBody = isSmallBody(planet)
  card.querySelector<HTMLElement>('#planet-physical-section')!.hidden = !smallBody
  const planetSections = card.querySelector<HTMLElement>('#planet-sections')!
  planetSections.hidden = smallBody
  planetSections.replaceChildren()
  if (extrasolar) {
    renderExoplanetSpecs(planetSections, planet, hostStar, specRow)
    return
  }
  const statsToggle = card.querySelector<HTMLButtonElement>('#planet-stats-toggle')!
  const physicalHeading = card.querySelector<HTMLElement>('#planet-physical-heading')!
  statsToggle.hidden = !smallBody
  if (!smallBody) {
    physicalHeading.textContent = 'Key facts'
    // Hovering across the card should not cover it with source notes; they are listed under More measurements.
    renderSolarPlanetSpecs(planetSections, planet, (spec) => specRow(spec, true, false))
    return
  }
  const physical = card.querySelector<HTMLElement>('#planet-physical-specs')!
  const physicalSpecs = planetPhysicalSpecs(planet)
  const primarySpecs = primarySpecIds.flatMap((id) => physicalSpecs.filter((spec) => spec.id === id))
  const secondarySpecs = physicalSpecs.filter((spec) => !primarySpecIds.includes(spec.id))
  const showStats = (secondary: boolean) => {
    physicalHeading.textContent = secondary ? 'More facts' : 'Key facts'
    physical.dataset.statsPage = secondary ? '2' : '1'
    physical.setAttribute('aria-label', secondary ? 'More facts, page 2 of 2' : 'Key facts, page 1 of 2')
    physical.replaceChildren(...(secondary ? secondarySpecs : primarySpecs).map(factTile))
    statsToggle.setAttribute('aria-pressed', String(secondary))
    statsToggle.setAttribute('aria-label', secondary ? 'Show key facts' : 'Show more stats')
    statsToggle.title = secondary ? 'Show key facts (page 1 of 2)' : 'Show more stats (page 2 of 2)'
  }
  statsToggle.onclick = () => {
    showStats(statsToggle.getAttribute('aria-pressed') !== 'true')
    card.querySelector<HTMLElement>('.card-scroll-content')!.scrollTop = 0
  }
  showStats(false)
}
