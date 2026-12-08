import { createElement } from 'lucide'
import { OriginIcon } from './origin-icon'
import type { Star } from './catalog-model'
import { searchableDesignations } from './catalog-designations'
import { formatDistance, starDisplayColor, sunRelativeMetrics, type DistanceUnit, type StarColorMode } from './astronomy'
import { ObjectDatabase } from './object-database'
import { companionIcon } from './companion-icon'

const VIRTUAL_THRESHOLD = 200
const ROW_HEIGHT = 36
const OVERSCAN = 4
const GREEK_SEARCH_NAMES: Record<string, string> = Object.fromEntries(
  [...'αβγδεζηθικλμνξοπρστυφχψω'].map((letter, index) => [letter,
    'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma tau upsilon phi chi psi omega'.split(' ')[index]!]),
)

export function normalizeObjectSearch(value: string): string {
  return value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase()
    .replace(/[α-ω]/g, (letter) => `${GREEK_SEARCH_NAMES[letter] ?? letter} `)
    // Coordinate signs distinguish different objects, unlike name punctuation.
    .replace(/[+\-−](?=\d)/g, (sign) => sign === '+' ? 'plus' : 'minus')
    .replace(/[^a-z0-9]+/g, ' ').trim()
}

export function objectSearchText(star: Star): string {
  return normalizeObjectSearch([star.name, star.id, star.spectral_type ?? '', ...(star.subtypes ?? []), ...searchableDesignations(star), star.molecular_cloud?.complex_name ?? '', star.molecular_cloud?.association?.name ?? ''].join(' '))
}

export function virtualRange(scrollTop: number, viewportHeight: number, count: number): { start: number; end: number } {
  const start = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN)
  const end = Math.min(count, Math.ceil((scrollTop + viewportHeight) / ROW_HEIGHT) + OVERSCAN)
  return { start, end }
}

interface ObjectListItem {
  star: Star
  distancePc: number
  sunDistancePc: number
  /** Built on the first search: normalizing every designation is the list's largest startup cost. */
  search?: { text: string; compact: string }
  color: string
}

export function sortObjectListItemsByDistance<T extends { distancePc: number }>(items: readonly T[]): T[] {
  return [...items].sort((first, second) => first.distancePc - second.distancePc)
}

/** Receives the row's distance from the current reference, already computed for sorting. */
export type ObjectListFilter = (star: Star, distancePc: number) => boolean

export class ObjectList {
  private readonly container: HTMLElement
  private readonly onChange: (shown: readonly { star: Star }[], total: number) => void
  private items: ObjectListItem[] = []
  private filtered: ObjectListItem[] = []
  private query = ''
  private compactQuery = ''
  private filter: ObjectListFilter = () => true
  private countedTotal = -1
  private selectedId: string | null = null
  private referenceId = 'sun'
  private unit: DistanceUnit = 'ly'
  private colorMode: StarColorMode = 'real'
  private scrollFrame: number | null = null
  private renderedVirtualItems: ObjectListItem[] | null = null
  private renderedVirtualStart = -1
  private renderedVirtualEnd = -1
  private readonly database: ObjectDatabase | null
  private expanded = false

  /** onChange receives the listed objects whenever they or the catalog size change. */
  constructor(container: HTMLElement, onSelect: (id: string) => void, onChange: (shown: readonly { star: Star }[], total: number) => void, databaseContainer?: HTMLElement) {
    this.container = container
    this.onChange = onChange
    this.database = databaseContainer ? new ObjectDatabase(databaseContainer, () => this.refresh(true), onSelect) : null
    container.addEventListener('scroll', () => this.scheduleScrollRender(), { passive: true })
    container.addEventListener('click', (event) => {
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>('button[data-star]')
      if (button) onSelect(button.dataset.star!)
    })
  }

  setStars(stars: readonly Star[], unit: DistanceUnit, selectedId: string | null, referenceId = 'sun', filter?: ObjectListFilter): void {
    const sun = stars.find((star) => star.id === 'sun')!
    const reference = stars.find((star) => star.id === referenceId) ?? sun
    this.items = sortObjectListItemsByDistance(stars.map((star) => ({
      star,
      distancePc: sunRelativeMetrics(star, reference).distancePc,
      sunDistancePc: sunRelativeMetrics(star, sun).distancePc,
      color: starDisplayColor(star, this.colorMode).getStyle(),
    })))
    this.query = ''
    this.compactQuery = ''
    this.unit = unit
    this.selectedId = selectedId
    this.referenceId = reference.id
    this.database?.setStars(stars)
    this.database?.setReference(reference.id, reference.name)
    if (filter) this.filter = filter
    this.refresh()
  }

  /** A filter that depends on the reference distance is applied in the same refresh. */
  setReference(id: string, filter?: ObjectListFilter): void {
    const reference = id === this.referenceId ? undefined : this.items.find((item) => item.star.id === id)?.star
    if (!reference) {
      if (filter) this.setFilter(filter)
      return
    }
    this.referenceId = id
    this.database?.setReference(id, reference.name)
    this.items = sortObjectListItemsByDistance(this.items.map((item) => ({
      ...item,
      distancePc: sunRelativeMetrics(item.star, reference).distancePc,
    })))
    if (filter) this.filter = filter
    this.refresh()
  }

  setQuery(query: string): void {
    this.query = normalizeObjectSearch(query)
    this.compactQuery = this.query.replace(/ /g, '')
    this.refresh()
  }

  /** Designations arrived after the query was typed, so rows that did not match may match now. */
  refreshSearch(): void {
    for (const item of this.items) item.search = undefined
    if (this.query) this.refresh()
  }

  setFilter(filter: ObjectListFilter): void {
    this.filter = filter
    this.refresh()
  }

  /** Map objects with their reference distances, ignoring search. Pass null for every loaded object. */
  mapItems(filter: ObjectListFilter | null = this.filter): readonly Pick<ObjectListItem, 'star' | 'distancePc'>[] {
    return filter ? this.items.filter((item) => filter(item.star, item.distancePc)) : this.items
  }

  setExpanded(expanded: boolean): void {
    this.expanded = expanded && this.database !== null
    this.container.hidden = this.expanded
    this.closeColumnFilter()
    this.refresh(true)
  }

  closeColumnFilter(): void {
    this.database?.closeFilter()
  }

  private matchesQuery(item: ObjectListItem): boolean {
    if (!item.search) {
      const text = objectSearchText(item.star)
      item.search = { text, compact: text.replace(/ /g, '') }
    }
    return item.search.text.includes(this.query) || item.search.compact.includes(this.compactQuery)
  }

  private refresh(force = false): void {
    const matching = this.items.filter((item) => this.filter(item.star, item.distancePc) && (!this.query || this.matchesQuery(item)))
    const filtered = this.expanded ? this.database!.filterAndSort(matching) : matching
    const unchanged = filtered.length === this.filtered.length && filtered.every((item, index) => item === this.filtered[index])
    if (!unchanged || this.items.length !== this.countedTotal) {
      this.countedTotal = this.items.length
      this.onChange(filtered, this.items.length)
    }
    if (!force && unchanged) return
    this.filtered = filtered
    this.container.scrollTop = 0
    if (this.expanded) this.database!.resetScroll()
    this.render(true)
  }

  setDistanceUnit(unit: DistanceUnit): void {
    if (unit === this.unit) return
    this.unit = unit
    this.render(true)
  }

  setColorMode(mode: StarColorMode): void {
    if (mode === this.colorMode) return
    this.colorMode = mode
    for (const item of this.items) item.color = starDisplayColor(item.star, mode).getStyle()
    this.render(true)
  }

  setSelected(id: string | null, reveal = false): void {
    if (id === this.selectedId && !reveal) return
    this.selectedId = id
    if (this.expanded && reveal && id) this.database!.reveal(id)
    if (reveal && id) {
      const index = this.filtered.findIndex((item) => item.star.id === id)
      if (index >= 0 && this.filtered.length > VIRTUAL_THRESHOLD) {
        const top = index * ROW_HEIGHT
        if (top < this.container.scrollTop || top + ROW_HEIGHT > this.container.scrollTop + this.container.clientHeight) {
          this.container.scrollTop = Math.max(0, top - this.container.clientHeight / 2 + ROW_HEIGHT / 2)
        }
      }
    }
    this.render(true)
  }

  private button(item: ObjectListItem, index: number, virtual: boolean): HTMLButtonElement {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'catalog-entry'
    button.classList.toggle('is-selected', item.star.id === this.selectedId)
    button.classList.toggle('is-reference', item.star.id === this.referenceId)
    button.dataset.star = item.star.id
    button.setAttribute('aria-label', `Select ${item.star.name}`)
    button.setAttribute('aria-pressed', String(item.star.id === this.selectedId))
    if (item.star.id === this.referenceId) button.setAttribute('aria-current', 'true')
    if (virtual) {
      button.style.position = 'absolute'
      button.style.transform = `translateY(${index * ROW_HEIGHT}px)`
    }
    const swatch = document.createElement('span')
    swatch.className = 'star-swatch'
    swatch.style.background = item.color
    if (item.star.type === 'black_hole') swatch.dataset.remnant = 'black_hole'
    swatch.setAttribute('aria-hidden', 'true')
    const marker = document.createElement('span')
    marker.className = 'catalog-marker'
    marker.append(swatch)
    if (item.star.id === this.referenceId) {
      const reference = document.createElement('span')
      reference.className = 'reference-target'
      reference.append(createElement(OriginIcon, { width: 11, height: 11, 'stroke-width': 1.7, 'aria-hidden': 'true' }))
      reference.title = 'Origin object'
      reference.setAttribute('aria-hidden', 'true')
      marker.append(reference)
    }
    const name = document.createElement('span')
    name.className = 'catalog-name'
    name.textContent = item.star.name
    const companion = companionIcon(item.star.id)
    if (companion) name.prepend(companion)
    const distance = document.createElement('span')
    distance.className = 'catalog-distance'
    distance.textContent = formatDistance(item.distancePc, this.unit)
    button.setAttribute('aria-description', distance.textContent)
    button.append(marker, name, distance)
    return button
  }

  private scheduleScrollRender(): void {
    if (this.scrollFrame !== null) return
    this.scrollFrame = requestAnimationFrame(() => {
      this.scrollFrame = null
      this.render()
    })
  }

  private render(force = false): void {
    if (force && this.scrollFrame !== null) {
      cancelAnimationFrame(this.scrollFrame)
      this.scrollFrame = null
    }
    if (this.database) this.database.setVisible(this.expanded)
    if (this.expanded) {
      this.database!.render(this.filtered, this.selectedId, this.unit, force)
      return
    }
    const virtual = this.filtered.length > VIRTUAL_THRESHOLD
    this.container.classList.toggle('is-virtualized', virtual)
    if (!virtual) {
      this.renderedVirtualItems = null
      this.renderedVirtualStart = -1
      this.renderedVirtualEnd = -1
      this.replaceRows(this.filtered.map((item, index) => this.button(item, index, false)))
      return
    }
    const { start, end } = virtualRange(this.container.scrollTop, this.container.clientHeight || 320, this.filtered.length)
    if (!force && this.renderedVirtualItems === this.filtered && this.renderedVirtualStart === start && this.renderedVirtualEnd === end) return
    const spacer = document.createElement('div')
    spacer.className = 'catalog-virtual-spacer'
    spacer.style.height = `${this.filtered.length * ROW_HEIGHT}px`
    this.replaceRows([spacer, ...this.filtered.slice(start, end).map((item, offset) => this.button(item, start + offset, true))])
    this.renderedVirtualItems = this.filtered
    this.renderedVirtualStart = start
    this.renderedVirtualEnd = end
  }

  // Rows are rebuilt on selection; keep keyboard focus on the same object.
  private replaceRows(rows: HTMLElement[]): void {
    const focused = document.activeElement instanceof HTMLElement && this.container.contains(document.activeElement)
      ? document.activeElement.dataset.star : undefined
    this.container.replaceChildren(...rows)
    if (focused) this.container.querySelector<HTMLElement>(`[data-star="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true })
  }
}
