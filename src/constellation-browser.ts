import type { DistanceUnit, StarColorMode } from './astronomy'
import type { StarLook } from './constellation-star-appearance'
import type { Star } from './catalog-model'
import { initializeSideSwipe } from './card-swipe'
import { appendConstellationContent } from './constellation-card-content'
import { disposeConstellationCard, renderConstellationCard, resetConstellationView } from './constellation-card'
import { loadConstellationRegions, type ConstellationRegions } from './constellation-regions'
import { loadConstellationByName, type ConstellationChart } from './constellations'
import { constellationAbbreviations, constellationCharts } from './data/constellations'
import type { InfoInline } from './object-info-content'
import { clearLoadRecovery, loadWithRecovery } from './load-recovery'
import { streamWhenLoaded } from './content-stream'

interface BrowserOptions {
  objects: readonly Star[]
  colorMode: StarColorMode
  starLook: StarLook
  distanceUnit: DistanceUnit
  onSelect(object: Star): void
  loadObjects(): Promise<readonly Star[]>
  onSelectListed(object: Star): void
  infoLinks: InfoInline
  // Reports the shown constellation, whose page the URL names.
  onShow(name: string): void
}

export function initializeConstellationBrowser(signal: AbortSignal, options: () => BrowserOptions, initialName?: string) {
  const panel = document.getElementById('constellations-panel')!
  const search = document.getElementById('constellations-search') as HTMLInputElement
  const terms = document.getElementById('constellations-terms')!
  const detail = document.getElementById('constellations-detail')!
  const empty = document.getElementById('constellations-empty')!
  const names = [...constellationCharts.keys()].sort((a, b) => a.localeCompare(b))
  const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
  let selected = names.includes(initialName ?? '') ? initialName! : names[0]!
  let chart: ConstellationChart | null = null
  let regions: ConstellationRegions | null = null
  let keepInfo = false
  let request = 0
  let magnified = false
  let equatorialGrid = false
  appendConstellationContent(detail, 'discover-')
  // These measurements describe the constellation's chart center in the browser.
  detail.querySelector('.constellation-sources p:last-of-type')!.textContent = 'Visibility uses the constellation center, a level horizon, and astronomical darkness at 10 pm local solar time on each month’s 15th. Black land marks latitudes where the center rises. Weather, terrain, and brightness limits are not modeled.'

  const content = detail.querySelector<HTMLElement>('.card-scroll-content')!
  const heading = detail.querySelector<HTMLElement>('[data-constellation-part="constellation-heading"]')!

  const refresh = () => {
    if (!panel.hidden && !detail.hidden && chart?.name === selected) {
      renderConstellationCard(detail, null, chart, { ...options(), magnified, equatorialGrid, keepInfo, neighbors: regions ? { regions, onOpen: openNeighbor } : undefined })
    }
  }
  const show = async (name: string, redraw = true, swiped = false) => {
    selected = name
    keepInfo = swiped
    options().onShow(name)
    for (const button of terms.querySelectorAll<HTMLButtonElement>('button')) {
      button.setAttribute('aria-current', String(button.dataset.constellation === name))
    }
    const current = ++request
    if (chart?.name === name) { clearLoadRecovery(detail); if (redraw) refresh(); return }
    heading.textContent = name
    // The first chart streams in with the panel; later ones keep the loading message.
    const first = !chart
    const loading = loadWithRecovery(detail, async () => {
      const [loaded, loadedRegions] = await Promise.all([loadConstellationByName(name), loadConstellationRegions()])
      regions = loadedRegions
      return loaded
    }, {
      label: name, silent: first, retry: () => { void show(name, true, swiped) },
      isCurrent: () => !signal.aborted && !panel.hidden && current === request,
      focusTarget: document.getElementById('constellations-close')!,
    })
    const result = await (first || swiped ? streamWhenLoaded(first ? detail : content, loading) : loading)
    if (!result?.value) return
    chart = result.value
    refresh()
    content.scrollTop = 0
  }
  // Typing keeps a chart that is already on screen.
  const renderTerms = (typing = false) => {
    const keepChart = typing && !detail.hidden
    const query = normalize(search.value)
    const matches = names.filter((name) => normalize(name).includes(query))
    terms.replaceChildren(...matches.map((name) => {
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'glossary-term'
      const abbreviation = Object.assign(document.createElement('span'), { className: 'glossary-term-icon', title: name, textContent: constellationAbbreviations.get(name)! })
      abbreviation.setAttribute('aria-hidden', 'true')
      button.append(abbreviation, Object.assign(document.createElement('span'), { className: 'glossary-term-label', textContent: name }))
      button.dataset.constellation = name
      button.setAttribute('aria-controls', detail.id)
      return button
    }))
    detail.hidden = !matches.length
    empty.hidden = Boolean(matches.length)
    if (matches.length) void show(matches.includes(selected) ? selected : matches[0]!, !keepChart)
    else { request++; clearLoadRecovery(detail) }
  }
  const open = (name?: string) => {
    if (name) {
      selected = name
      search.value = ''
    }
    renderTerms()
    if (name) currentTerm()?.scrollIntoView({ block: 'nearest' })
  }
  const currentTerm = () => terms.querySelector<HTMLButtonElement>('[aria-current="true"]')
  function openNeighbor(name: string): void {
    open(name)
    // The name that had the focus is gone.
    currentTerm()?.focus({ preventScroll: true })
  }
  // Left goes to the next constellation in the sidebar and right to the previous one, around its ends.
  initializeSideSwipe(detail, (direction) => {
    const listed = [...terms.querySelectorAll<HTMLButtonElement>('button')].map((button) => button.dataset.constellation!)
    const next = listed[(listed.indexOf(selected) - direction + listed.length) % listed.length]
    if (!next || next === selected) return
    void show(next, true, true)
    currentTerm()?.scrollIntoView({ block: 'nearest' })
  }, signal, (dx, completed) => {
    for (const part of [heading, content]) {
      const { transform, opacity } = part.style
      part.style.transform = dx === null ? '' : `translateX(${dx}px)`
      part.style.opacity = dx === null ? '' : String(1 - 0.6 * Math.min(1, Math.abs(dx) / 96))
      if (dx === null && !completed) part.animate([{ transform, opacity }, { transform: 'none', opacity: 1 }], { duration: 160, easing: 'ease-out' })
    }
  })
  search.addEventListener('input', () => renderTerms(true), { signal })
  document.getElementById('discover-constellation-magnify')!.addEventListener('click', () => {
    magnified = !magnified
    refresh()
  }, { signal })
  document.getElementById('discover-constellation-grid')!.addEventListener('click', () => {
    equatorialGrid = !equatorialGrid
    refresh()
  }, { signal })
  terms.addEventListener('click', (event) => {
    const name = event.target instanceof Element ? event.target.closest<HTMLButtonElement>('button')?.dataset.constellation : undefined
    if (name) void show(name)
  }, { signal })
  signal.addEventListener('abort', () => disposeConstellationCard(detail), { once: true })
  return {
    // A link to one constellation opens it.
    open,
    close: () => { request++; clearLoadRecovery(detail); resetConstellationView(detail) },
    refresh,
  }
}
