import { ChevronDown, createElement } from 'lucide'
import type { Star } from './catalog-model'
import { extrasolarOrbitalSpecs, extrasolarPhysicalSpecs, type ExtrasolarPlanet } from './exoplanet-properties'
import { likelyPlanetType, likelyTypeScale, planetScale, renderOrbitFigure, renderSizeComparison, renderTransit, renderWobble, tidalLocking } from './exoplanet-visuals'
import { significant } from './format'
import { habitableZoneForStar } from './habitable-zone'
import type { PlanetSpec } from './planet-properties'

// Starlight relative to Earth's, hottest first like the temperature scales of the star cards.
const LIGHT_ENDS = [3000, 0.001] as const
export const YEAR_DAYS = 365.256

export function duration(days: number): string {
  if (days < 1) return `${significant(days * 24)} hours`
  return days < 730 ? `${significant(days)} days` : `${significant(days / YEAR_DAYS)} years`
}

export function propertyList(rows: readonly HTMLElement[]): HTMLDListElement {
  const list = document.createElement('dl')
  list.className = 'properties'
  list.append(...rows)
  return list
}

export function section(id: string, title: string, ...content: (Node | null)[]): HTMLElement {
  const container = document.createElement('section')
  const heading = document.createElement('h3')
  heading.id = `exoplanet-${id}-heading`
  heading.className = 'card-subgroup-heading'
  heading.textContent = title
  container.setAttribute('aria-labelledby', heading.id)
  container.append(heading, ...content.filter((node) => node !== null))
  return container
}

export function collapsible(title: string, open: boolean, ...content: Node[]): HTMLDetailsElement {
  const details = document.createElement('details')
  details.className = 'planet-atmosphere exoplanet-details'
  details.open = open
  const summary = document.createElement('summary')
  summary.className = 'card-subgroup-heading'
  const chevron = createElement(ChevronDown, { width: 18, height: 18, 'aria-hidden': 'true' })
  summary.append(title, chevron)
  const body = document.createElement('div')
  body.append(...content)
  details.append(summary, body)
  return details
}

export function note(text: string, className = ''): HTMLParagraphElement {
  const paragraph = document.createElement('p')
  paragraph.className = `exoplanet-note ${className}`
  paragraph.textContent = text
  return paragraph
}

export function renderExoplanetSpecs(container: HTMLElement, planet: ExtrasolarPlanet, host: Star | undefined, specRow: (spec: PlanetSpec) => HTMLElement): void {
  const { metrics } = planet
  const specs = new Map([...extrasolarPhysicalSpecs(planet), ...extrasolarOrbitalSpecs(planet)].map((spec) => [spec.id, spec]))
  // Each spec leaves the map once shown, so whatever a chart does not cover ends up under More measurements.
  const take = (id: string, change: Partial<PlanetSpec> = {}): PlanetSpec | null => {
    const spec = specs.get(id)
    specs.delete(id)
    return spec ? { ...spec, ...change } : null
  }
  const row = (spec: PlanetSpec | null, estimated = false) => {
    if (!spec) return []
    const element = specRow(spec)
    if (estimated) element.classList.add('is-estimated')
    return [element]
  }
  const metric = (spec: PlanetSpec | null, estimated: boolean | undefined, ...visuals: HTMLElement[]) => {
    if (!spec) return null
    const wrapper = document.createElement('div')
    wrapper.className = 'exoplanet-metric'
    wrapper.append(propertyList(row(spec, estimated)), ...visuals)
    return wrapper
  }
  // The Earth ratio leads; a measured quantity follows it.
  const earthFirst = (id: string, showQuantity: boolean, prefix = '') => {
    const spec = specs.get(id)
    return spec ? take(id, { value: `${prefix}${spec.comparison}${spec.value.endsWith('estimated') ? ' · estimated' : ''}`,
      comparison: showQuantity ? spec.value : '', detail: `${spec.value}. ${spec.detail}` }) : null
  }

  const { pl_insol: light, pl_rade: radius, pl_bmasse: mass, pl_dens: density, pl_orbper: period, pl_trandep: depth, pl_trandur: transit } = metrics
  const zone = host ? habitableZoneForStar(host) : null
  const luminosity = host?.luminosity_solar ?? 0
  const sections: HTMLElement[] = []

  if (light || specs.has('temperature')) {
    const [hottest, coldest] = LIGHT_ENDS
    sections.push(section('light', 'Starlight',
      light ? metric(take('insolation', { label: 'Light received', value: light.value > 0 ? `${significant(light.value)}×Earth` : '< 0.0001×Earth' }), light.estimated,
        planetScale({ value: light.value || coldest, ends: LIGHT_ENDS, estimated: light.estimated, className: 'is-light is-staggered',
          ticks: [['Mercury', 6.67], ['Venus', 1.91], ['Earth', 1], ['Jupiter', 0.037]],
          bands: zone ? [{ low: luminosity / zone.outerAu ** 2, high: luminosity / zone.innerAu ** 2, className: 'exoplanet-scale-zone' }] : [] }),
        ...zone ? [note('Green: habitable zone', 'is-zone')] : [],
        ...light.value < coldest || light.value > hottest ? [note(`This planet is ${light.value < coldest ? 'below' : 'above'} the scale.`)] : []) : null,
      metric(take('temperature'), metrics.pl_eqt?.estimated)))
  }

  const minimumMass = specs.get('mass')?.label.startsWith('Minimum') ?? false
  const type = likelyPlanetType(planet)
  sections.push(section('size', 'Size and mass',
    radius ? metric(earthFirst('radius', !radius.estimated), radius.estimated, renderSizeComparison(planet, radius.value, radius.estimated)) : null,
    type && radius ? metric(type, true, likelyTypeScale(radius.value)) : null,
    mass ? metric(earthFirst('mass', !minimumMass && !mass.estimated, minimumMass && !mass.limit ? '≥ ' : ''), mass.estimated,
      ...mass.limit === 1 ? [] : [planetScale({ value: mass.value, ends: [0.02, 10000], estimated: mass.estimated, minimum: minimumMass || mass.limit === -1,
        ticks: [['Earth', 1], ['Neptune', 17.15], ['Jupiter', 317.8]] })]) : null,
    density ? metric(take('mean-density', { comparison: '' }), density.estimated,
      ...density.limit === 1 ? [] : [planetScale({ value: density.value, ends: [0.25, 35], estimated: density.estimated, minimum: density.limit === -1, className: 'is-staggered',
        ticks: [['Water', 1], ['Rock', 3], ['Earth', 5.51], ['Iron', 7.87]] })]) : null))

  const figure = renderOrbitFigure(planet, host, zone)
  const facts = document.createElement('div')
  const imaging = planet.discoveryMethod === 'Imaging'
  if (period) {
    const orbits = YEAR_DAYS / period.value
    facts.append(...row(take('orbital-period', { value: `${period.limit === 1 ? '< ' : period.limit === -1 ? '> ' : ''}${duration(period.value)}`,
      comparison: '' })).map((element) => {
      element.classList.add('exoplanet-period')
      const list = propertyList([element])
      if (orbits >= 2 && !period.limit) list.append(note(`${significant(orbits, 2)} orbits per Earth year`))
      return list
    }))
  }
  const orbitRows = [...row(take('semi-major-axis', { comparison: '', ...imaging ? {} : { label: 'Distance' } })), ...row(take('eccentricity')), ...row(tidalLocking(planet, host), true)]
  if (orbitRows.length) facts.append(propertyList(orbitRows))
  if (figure || facts.childElementCount) {
    const layout = document.createElement('div')
    layout.className = `exoplanet-orbit-layout${figure ? '' : ' is-text'}`
    layout.append(...figure ? [figure] : [], facts)
    sections.push(section('orbit', 'Orbit', layout))
  }

  // Show the signal the planet was found by; the other one stays in the list below.
  const hasTransit = Boolean(depth && transit)
  const details: HTMLElement[] = []
  if (hasTransit && (planet.discoveryMethod === 'Transit' || !metrics.pl_rvamp)) {
    const hours = `${significant(transit!.value, 2)} hours`
    details.push(collapsible('Signal', true, propertyList(row(take('transit-depth', { label: 'Starlight blocked', value: `${significant(depth!.value)}%`, comparison: `for ${hours}` }))),
      renderTransit(depth!.value, hours, metrics.pl_ratror?.value, metrics.pl_imppar?.value)))
    specs.delete('transit-duration')
  } else if (metrics.pl_rvamp) {
    details.push(collapsible('Signal', true, propertyList(row(take('rv-amplitude', { label: 'Star’s wobble' }))),
      renderWobble(period && !period.limit ? duration(period.value) : null)))
  }
  const discovery = ['discovery', 'facility', 'host', 'source', 'status'].flatMap((id) => row(take(id)))
  if (specs.size) details.push(collapsible('More measurements', false, propertyList([...specs.values()].flatMap((spec) => row(spec)))))
  const detailGrid = document.createElement('div')
  detailGrid.className = 'exoplanet-details-grid'
  detailGrid.append(...details)
  sections.push(section('detection', 'Detection', propertyList(discovery), detailGrid))
  container.replaceChildren(...sections)
}
