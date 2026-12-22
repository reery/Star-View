import { ChartScatter, Sun } from 'lucide'
import type { Star } from './catalog-model'
import { stellarDuration } from './format'
import { choices, drawing, glossaryLabel, note, number, readouts, slider, svgNode, text } from './glossary-widget'
import { stellarFate } from './glossary-widget-fate'
import { luminosityCardAvailable, positiveMeasurement } from './luminosity-properties'
import { temperatureColor } from './spectral-chart'
import { mainSequence, MAX_MASS, MAX_Z, MIN_MASS, SOLAR_Z } from './star-builder-model'
import { starPreview } from './star-builder-preview'
import { SOLAR_TEMPERATURE_K, temperatureAppearance } from './temperature-properties'
import { tile, tileGrid, tileHeading } from './tool-tiles'

const sun = { name: 'Sun', temperature: SOLAR_TEMPERATURE_K, luminosity: 1, radius: 1 }
type Point = { temperature: number; luminosity: number }

function diagram(host: HTMLElement, signal: AbortSignal, setMass: (mass: number) => void) {
  const svg = drawing(host, 222, 'HR diagram of luminosity against temperature. Drag along the main sequence to set the mass.')
  const grid = svgNode('g')
  const stars = svgNode('g', { 'stroke-linecap': 'round', 'stroke-width': 2.2, opacity: 0.48 })
  const curve = svgNode('polyline', { fill: 'none', stroke: 'var(--ink)', 'stroke-width': 1.5, 'stroke-opacity': 0.8 })
  const comparison = svgNode('circle', { r: 4.5, stroke: 'var(--ink)', 'stroke-width': 1.5 })
  const marker = svgNode('circle', { r: 5, stroke: '#14161b', 'stroke-width': 1.5 })
  const ring = svgNode('circle', { r: 10, fill: 'none', stroke: 'var(--accent-vibrant)', 'stroke-width': 2 })
  svg.append(grid, stars, curve, comparison, ring, marker)
  let positions: { mass: number; x: number; y: number }[] = []
  let hot = 0, cool = 0, bright = 0, faint = 0, span = 1
  let catalog: readonly Star[] | undefined
  let sequence: ReturnType<typeof mainSequence> | undefined
  const x = (k: number) => 47 + 299 * Math.log(hot / k) / span
  const y = (l: number) => 16 + 169 * (bright - Math.log10(l)) / (bright - faint)

  function plot(list: readonly Star[], other?: Point) {
    // Expand for the comparison star, never pin a point to the wrong value.
    hot = Math.max(80000, (other?.temperature ?? 0) * 1.15)
    cool = Math.min(2000, (other?.temperature ?? Infinity) / 1.15)
    bright = Math.max(7, Math.ceil(Math.log10(other?.luminosity ?? 1) + 0.5))
    faint = Math.min(-4, Math.floor(Math.log10(other?.luminosity ?? 1) - 0.5))
    span = Math.log(hot / cool)
    grid.replaceChildren(text('L☉', 36, 16, 'end', 'gw-text gw-small'), text('Temperature (K)', 197, 219, 'middle', 'gw-text gw-small'))
    for (const [power, label] of [[6, '1M'], [4, '10k'], [2, '100'], [0, '1'], [-2, '0.01'], [-4, '0.0001']] as const) {
      const row = y(10 ** power)
      grid.append(svgNode('line', { x1: 47, x2: 346, y1: row, y2: row, stroke: 'var(--line)' }), text(label, 41, row + 4, 'end', 'gw-text gw-small'))
    }
    for (const k of [50000, 20000, 10000, 5000, 2500]) {
      const column = x(k)
      grid.append(svgNode('line', { x1: column, x2: column, y1: 16, y2: 185, stroke: 'var(--line)' }), text(number(k), column, 200, 'middle', 'gw-text gw-small'))
    }
    // Batch the background dots by temperature, as in Graphs.
    const paths = new Map<number, string>()
    const faintest = 10 ** faint, brightest = 10 ** bright
    for (const star of list) {
      const { temperature_k: k, luminosity_solar: l } = star
      if (!luminosityCardAvailable(star) || !positiveMeasurement(k) || !l || k < cool || k > hot || l < faintest || l > brightest) continue
      const key = Math.round(Math.log10(k) * 20)
      paths.set(key, (paths.get(key) ?? '') + `M${x(k).toFixed(1)} ${y(l).toFixed(1)}h0`)
    }
    stars.replaceChildren(...Array.from(paths, ([key, d]) => svgNode('path', { d, stroke: temperatureColor(10 ** (key / 20)) })))
  }

  function drag(event: PointerEvent) {
    if (!svg.hasPointerCapture(event.pointerId)) return
    const at = new DOMPoint(event.clientX, event.clientY).matrixTransform(svg.getScreenCTM()!.inverse())
    let nearest = Infinity, mass = 1
    for (const p of positions) {
      const distance = (p.x - at.x) ** 2 + (p.y - at.y) ** 2
      if (distance < nearest) { nearest = distance; mass = p.mass }
    }
    setMass(mass)
  }
  svg.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary || event.button !== 0) return
    // WebKit can start a text selection across the SVG even with user-select disabled.
    event.preventDefault()
    svg.setPointerCapture(event.pointerId)
    drag(event)
  }, { signal })
  svg.addEventListener('pointermove', drag, { signal })

  let reference: Point | undefined
  return (list: readonly Star[], model: ReturnType<typeof mainSequence>, star: Point, other?: Point) => {
    if (catalog !== list || reference?.temperature !== other?.temperature || reference?.luminosity !== other?.luminosity) {
      catalog = list
      reference = other
      plot(list, other)
      comparison.style.display = other ? '' : 'none'
      if (other) {
        comparison.setAttribute('fill', temperatureColor(other.temperature))
        comparison.setAttribute('cx', String(x(other.temperature)))
        comparison.setAttribute('cy', String(y(other.luminosity)))
      }
      sequence = undefined
    }
    if (sequence !== model) {
      sequence = model
      positions = Array.from({ length: 301 }, (_, i) => {
        const mass = MIN_MASS * (MAX_MASS / MIN_MASS) ** (i / 300)
        const point = model.star(mass)
        return { mass, x: x(point.temperature), y: y(point.luminosity) }
      })
      curve.setAttribute('points', positions.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' '))
    }
    marker.setAttribute('fill', temperatureColor(star.temperature))
    const cx = String(x(star.temperature)), cy = String(y(star.luminosity))
    for (const dot of [marker, ring]) {
      dot.setAttribute('cx', cx)
      dot.setAttribute('cy', cy)
    }
  }
}

const termButton = (textContent: string, term: string) =>
  glossaryLabel(Object.assign(document.createElement('button'), { type: 'button', textContent }), term)

/** Three digits with their trailing zeros, so a value keeps its width while a slider moves. */
const steady = (value: number) => value.toLocaleString('en-US', { minimumSignificantDigits: 3, maximumSignificantDigits: 3 })

interface BuilderHost {
  selected(): Star | undefined
  catalog(): readonly Star[]
  openGraph(): void
}

export function initializeStarBuilder(container: HTMLElement, signal: AbortSignal, host: BuilderHost) {
  const grid = tileGrid(container)
  const scene = tile(grid, 'builder-scene')
  const preview = starPreview(scene)
  const captions = Object.assign(document.createElement('div'), { className: 'builder-captions' })
  // A name after a dot in its star's color, as in the app's lists.
  const starLabel = (host: HTMLElement) => {
    const swatch = Object.assign(document.createElement('span'), { className: 'star-swatch' }), name = document.createElement('span')
    host.replaceChildren(swatch, name)
    return (content: string, temperature?: number) => {
      name.textContent = content
      swatch.hidden = temperature === undefined
      if (temperature !== undefined) swatch.style.background = temperatureColor(temperature)
    }
  }
  const mine = document.createElement('span'), theirs = document.createElement('span')
  const labelMine = starLabel(mine), labelTheirs = starLabel(theirs)
  captions.append(mine, theirs)
  scene.append(captions)

  const controls = tile(grid, 'builder-controls')
  const mass = slider(controls, { label: 'Birth mass', term: 'mass', min: MIN_MASS, max: MAX_MASS, value: 1, log: true, unit: 'M☉',
    format: (m) => `${number(m)} solar masses`, signal, onInput: render })
  const solarRatio = (percent: number) => `${number(Number(percent.toPrecision(3)) / (SOLAR_Z * 100), 4)}× solar`
  const metals = slider(controls, { label: 'Metallicity by mass', term: 'metallicity', min: 0.01, max: MAX_Z * 100, value: SOLAR_Z * 100, log: true, unit: '%',
    format: (percent) => `${number(percent)}% by mass, ${solarRatio(percent)}`, signal, onInput: render })
  metals.row.classList.add('builder-metallicity')
  const solar = document.createElement('output')
  metals.row.querySelector('.range-value')!.append(' · ', solar)
  let percent = metals.value()
  solar.value = solarRatio(percent)
  let model = mainSequence(percent / 100)
  let selected: (typeof sun & { scope?: string }) | undefined
  type Mode = 'solo' | 'sun' | 'selected'
  let mode: Mode = 'sun'
  const setMode = choices(controls, 'Size comparison', [['solo', 'Solo'], ['sun', 'With Sun'], ['selected', 'Selected star']] as const, mode, signal,
    (next: Mode) => { mode = next; render() })
  const useSelected = controls.querySelector<HTMLButtonElement>('[data-value="selected"]')!
  const labelSelected = starLabel(useSelected)

  const chart = tile(grid, 'builder-chart')
  const heading = tileHeading(chart, ChartScatter, termButton('HR diagram', 'hr-diagram'))
  const graph = Object.assign(document.createElement('button'), { type: 'button', className: 'constellation-info-link', textContent: 'Open in Graphs' })
  graph.addEventListener('click', host.openGraph, { signal })
  heading.append(graph)
  const updateChart = diagram(chart, signal, (value) => { mass.set(value); render() })
  note(chart, 'Drag along the line to change mass. The dots are catalog stars.')

  const results = tile(grid, 'builder-results')
  tileHeading(results, Sun, Object.assign(document.createElement('span'), { textContent: 'Your young star' }))
  const [temperature, color, radius, luminosity, lifetime, fate] = readouts(results,
    ['Surface temperature', 'Color', 'Radius', 'Luminosity', 'Main-sequence lifetime', 'Possible remnant'])
  const terms = ['temperature', 'black-body', 'radius', 'bolometric-luminosity', 'subtype-main-sequence', 'stellar-evolution']
  results.querySelectorAll('dt').forEach((label, index) => label.replaceChildren(termButton(label.textContent!, terms[index]!)))
  const about = document.createElement('details')
  about.append(Object.assign(document.createElement('summary'), { textContent: 'About the model' }))
  note(about, 'The model starts when the star settles into steady hydrogen fusion. Metallicity (Z) is the share of its mass in elements heavier than helium. Here 1× solar means 2% by mass, the value Tout and colleagues used for the young Sun. The catalog’s [Fe/H] compares iron to hydrogen, so it can give a different ratio.')
  note(about, 'The disks share a size scale. Their brightness is adjusted so you can see both surfaces. The darker edge follows real stars, more strongly for cool ones. The glow is illustrative. The remnant is a rough guide based on birth mass alone. Composition, mass loss and companions can change the outcome.')
  const sources = note(about, '')
  const link = (textContent: string, href: string) => Object.assign(document.createElement('a'), { textContent, href, target: '_blank', rel: 'noreferrer' })
  sources.append('Up to 3%, radius and luminosity come from ', link('Tout et al. (1996)', 'https://doi.org/10.1093/mnras/281.1.257'),
    ' and lifetime from ', link('Hurley et al. (2000)', 'https://arxiv.org/abs/astro-ph/0001295'), '.')
  note(about, 'Above 3%, the builder interpolates from that endpoint to stellar models at 4% and 6%. Below 0.75 solar masses these tracks end while the stars are still burning hydrogen, so only a lower limit is shown.')
  note(about, '').append(link('PARSEC v1.2S tracks', 'https://stev.oapd.inaf.it/PARSEC/tracks_v12s.html'), ' · ',
    link('Bressan et al. (2012)', 'https://ui.adsabs.harvard.edu/abs/2012MNRAS.427..127B/abstract'), ', ',
    link('Chen et al. (2014)', 'https://ui.adsabs.harvard.edu/abs/2014MNRAS.444.2525C/abstract'), ', ',
    link('Chen et al. (2015)', 'https://ui.adsabs.harvard.edu/abs/2015MNRAS.452.1068C/abstract'), ', ',
    link('Fu et al. (2018)', 'https://ui.adsabs.harvard.edu/abs/2018MNRAS.476..496F/abstract'))
  container.append(about)

  function render() {
    // Use the precision shown by the editable fields, including at the fate boundaries.
    const zPercent = Number(metals.value().toPrecision(3))
    if (zPercent !== percent) {
      percent = zPercent
      solar.value = solarRatio(percent)
      model = mainSequence(percent / 100)
    }
    const m = Number(mass.value().toPrecision(3))
    const star = model.star(m)
    const other = mode === 'selected' ? selected : mode === 'sun' ? sun : undefined
    preview(star, other)
    labelMine(`Your star · ${steady(star.radius)} R☉`, star.temperature)
    theirs.hidden = !other
    if (other) {
      labelTheirs(`${other.name} · ${number(other.radius)} R☉`, other.temperature)
      theirs.title = mode === 'selected' ? selected!.scope ?? 'Catalog radius' : 'Today’s Sun'
    }
    updateChart(host.catalog(), model, star, other)
    temperature!(`${number(Math.round(star.temperature), 5)} K`)
    color!(temperatureAppearance(star.temperature).replace(' appearance', ''))
    radius!(`${steady(star.radius)} R☉`)
    luminosity!(`${steady(star.luminosity)} L☉`)
    const myr = model.lifetimeMyr(m)
    lifetime!(myr === null ? '>25 billion years' : stellarDuration(myr / 1000, 3).join(' '))
    fate!(stellarFate(m).steps.at(-1)![0])
  }

  function open() {
    const star = host.selected()
    selected = star && star.id !== 'sun' && luminosityCardAvailable(star) && positiveMeasurement(star.temperature_k) && positiveMeasurement(star.radius_solar)
      ? { name: star.name, temperature: star.temperature_k, radius: star.radius_solar, luminosity: star.luminosity_solar!,
        scope: star.stellar_observations?.radius_note?.scope ?? star.stellar_observations?.modelled_values?.radius_solar?.scope } : undefined
    useSelected.disabled = !selected
    labelSelected(selected?.name ?? 'Selected star', selected?.temperature)
    useSelected.title = selected ? `Compare with ${selected.name}` : 'Select a star with a known radius, temperature and luminosity on the map.'
    if (!selected && mode === 'selected') mode = 'sun'
    setMode(mode)
    render()
  }
  open()
  return {
    open,
    reset() {
      mass.set(1)
      metals.set(SOLAR_Z * 100)
      mode = 'sun'
      open()
    },
  }
}
