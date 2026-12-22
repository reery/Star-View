import type { DistanceUnit, StarColorMode } from './astronomy'
import type { StarLook } from './constellation-star-appearance'
import type { Star } from './catalog-model'
import { appendConstellationContent } from './constellation-card-content'
import { disposeConstellationCard, renderConstellationCard, resetConstellationInfo } from './constellation-card'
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
  let request = 0
  let magnified = false
  let equatorialGrid = false
  appendConstellationContent(detail, 'discover-')
  // These measurements describe the constellation's chart center in the browser.
  detail.querySelector('.constellation-sources p:last-of-type')!.textContent = 'Visibility uses the constellation center, a level horizon, and astronomical darkness at 10 pm local solar time on each month’s 15th. Black land marks latitudes where the center rises. Weather, terrain, and brightness limits are not modeled.'

  const refresh = () => {
    if (!panel.hidden && !detail.hidden && chart?.name === selected) {
      renderConstellationCard(detail, null, chart, { ...options(), magnified, equatorialGrid })
    }
  }
  const show = async (name: string, redraw = true) => {
    selected = name
    options().onShow(name)
    for (const button of terms.querySelectorAll<HTMLButtonElement>('button')) {
      button.setAttribute('aria-current', String(button.dataset.constellation === name))
    }
    const current = ++request
    if (chart?.name === name) { clearLoadRecovery(detail); if (redraw) refresh(); return }
    detail.querySelector<HTMLElement>('[data-constellation-part="constellation-heading"]')!.textContent = name
    // The first chart streams in with the panel; later ones keep the loading message.
    const first = !chart
    const loading = loadWithRecovery(detail, () => loadConstellationByName(name), {
      label: name, silent: first, retry: () => { void show(name) },
      isCurrent: () => !signal.aborted && !panel.hidden && current === request,
      focusTarget: document.getElementById('constellations-close')!,
    })
    const result = await (first ? streamWhenLoaded(detail, loading) : loading)
    if (!result?.value) return
    chart = result.value
    refresh()
    detail.querySelector<HTMLElement>('.card-scroll-content')!.scrollTop = 0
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
    open: (name?: string) => {
      if (name) {
        selected = name
        search.value = ''
      }
      renderTerms()
      if (name) terms.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' })
    },
    close: () => { request++; clearLoadRecovery(detail); resetConstellationInfo(detail) },
    refresh,
  }
}
