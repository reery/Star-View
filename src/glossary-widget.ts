import { Pause, Play, createElement } from 'lucide'
import { svgNode } from './spectral-chart'

export { svgNode }
export type WidgetMount = (host: HTMLElement, signal: AbortSignal, variant?: string) => void

export const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
export { clamp } from './math'
export { significant as number } from './format'

/** The widget's drawing surface; text sizes assume this width and scale with the card. */
export function drawing(host: HTMLElement, height: number, label: string, width = 360): SVGSVGElement {
  const svg = svgNode('svg', { viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': label })
  host.append(svg)
  return svg
}

export const text = (content: string, x: number, y: number, anchor: 'start' | 'middle' | 'end' = 'start', className = 'gw-text') =>
  svgNode('text', { x, y, 'text-anchor': anchor, class: className }, content)

/** Makes a label open its glossary term, with the app's dotted underline for explained words. */
export function glossaryLabel<T extends HTMLElement>(label: T, term: string): T {
  label.classList.add('mass-metric-help')
  label.dataset.glossaryTerm = term
  return label
}

interface SliderOptions {
  label: string
  min: number
  max: number
  step?: number
  value: number
  format(value: number): string
  /** Slide along a logarithmic scale; min and max must be positive. */
  log?: boolean
  /** Shows the value in a field the reader can type into, followed by this unit, instead of the formatted text. */
  unit?: string
  /** Glossary term the label opens. */
  term?: string
  signal: AbortSignal
  onInput(value: number): void
}

export function slider(host: HTMLElement, options: SliderOptions): { value(): number; set(value: number): void; row: HTMLElement } {
  const { min, max, log, unit } = options
  const toValue = (position: number) => log ? min * (max / min) ** position : min + (max - min) * position
  const toPosition = (value: number) => log ? Math.log(value / min) / Math.log(max / min) : (value - min) / (max - min)
  // With a typed field, the row holds two inputs, so each is labelled on its own.
  const row = Object.assign(document.createElement(unit === undefined ? 'label' : 'div'), { className: 'range-filter' })
  const heading = Object.assign(document.createElement('span'), { className: 'range-heading' })
  const label = Object.assign(document.createElement('span'), { textContent: options.label })
  if (options.term) glossaryLabel(label, options.term)
  const output = document.createElement('output')
  // A text field keeps the app's number format; a number field would follow the browser's locale.
  const field = Object.assign(document.createElement('input'), { type: 'text', inputMode: 'decimal', autocomplete: 'off' })
  if (unit === undefined) heading.append(label, output)
  else {
    field.setAttribute('aria-label', `${options.label}${unit ? ` in ${unit}` : ''}, typed value`)
    const value = Object.assign(document.createElement('span'), { className: 'range-value' })
    value.append(field, unit)
    heading.append(label, value)
  }
  const input = Object.assign(document.createElement('input'), { type: 'range', min: '0', max: '1', step: options.step === undefined ? '0.001' : String(options.step / (max - min)) })
  if (unit !== undefined) input.setAttribute('aria-label', options.label)
  input.value = String(toPosition(options.value))
  row.append(heading, input)
  host.append(row)
  // The exact value, so a typed or set value survives the slider's step.
  let current = options.value
  const show = () => {
    const formatted = options.format(current)
    output.textContent = formatted
    field.value = String(Number(current.toPrecision(3)))
    input.setAttribute('aria-valuetext', formatted)
  }
  show()
  input.addEventListener('input', () => { current = toValue(Number(input.value)); show(); options.onInput(current) }, { signal: options.signal })
  field.addEventListener('change', () => {
    const typed = Number(field.value.trim().replace(',', '.'))
    if (field.value.trim() && Number.isFinite(typed)) {
      current = Math.min(max, Math.max(min, typed))
      input.value = String(toPosition(current))
      options.onInput(current)
    }
    show()
  }, { signal: options.signal })
  return { value: () => current, set(next) { current = next; input.value = String(toPosition(next)); show() }, row }
}

/** Labelled results below a drawing; returns one setter per label. */
export function readouts(host: HTMLElement, labels: readonly string[]): ((value: string) => void)[] {
  const list = Object.assign(document.createElement('dl'), { className: 'glossary-widget-readouts' })
  host.append(list)
  return labels.map((label) => {
    const value = document.createElement('dd')
    const row = document.createElement('div')
    row.append(Object.assign(document.createElement('dt'), { textContent: label }), value)
    list.append(row)
    return (next: string) => { value.textContent = next }
  })
}

export function note(host: HTMLElement, content: string): HTMLElement {
  const element = Object.assign(document.createElement('p'), { className: 'glossary-widget-note', textContent: content })
  host.append(element)
  return element
}

/** A row of exclusive buttons; returns a function that marks a value as chosen. */
export function choices<T extends string>(host: HTMLElement, label: string, options: readonly (readonly [value: T, title: string])[], selected: T, signal: AbortSignal, onSelect: (value: T) => void): (value: T) => void {
  const group = Object.assign(document.createElement('div'), { className: 'glossary-widget-choices' })
  group.setAttribute('role', 'group')
  group.setAttribute('aria-label', label)
  const sync = (value: T) => { for (const button of group.children) button.setAttribute('aria-pressed', String((button as HTMLElement).dataset.value === value)) }
  for (const [value, title] of options) {
    const button = Object.assign(document.createElement('button'), { type: 'button', textContent: title })
    button.dataset.value = value
    button.addEventListener('click', () => { sync(value); onSelect(value) }, { signal })
    group.append(button)
  }
  sync(selected)
  host.append(group)
  return sync
}

/**
 * A play button that advances until paused; nothing runs until it is pressed, and it stops when the widget or card goes away.
 * With a label, it shows the Stellar motion card's play and pause icons instead of words. onToggle hears when it starts and stops.
 * active replaces the rule that it stops once its button is out of sight.
 * Returns a function that pauses it.
 */
export function player(host: HTMLElement, signal: AbortSignal, advance: (elapsedMs: number) => void, label?: string, onToggle?: (playing: boolean) => void, active?: () => boolean): () => void {
  if (reducedMotion()) return () => {}
  const button = Object.assign(document.createElement('button'), { type: 'button', className: label ? 'panel-lock quiet-button' : 'glossary-widget-play' })
  let frame = 0
  let last = 0
  const show = (playing: boolean) => {
    if (!label) {
      button.textContent = playing ? 'Pause' : 'Play'
      return
    }
    button.replaceChildren(createElement(playing ? Pause : Play, { width: 20, height: 20, 'stroke-width': 1.7, 'aria-hidden': 'true' }))
    button.setAttribute('aria-label', `${playing ? 'Pause' : 'Play'} ${label}`)
    button.setAttribute('aria-pressed', String(playing))
  }
  const stop = () => {
    if (frame) onToggle?.(false)
    cancelAnimationFrame(frame)
    frame = 0
    show(false)
  }
  const tick = (now: number) => {
    if (signal.aborted || !(active ? active() : button.checkVisibility())) return stop()
    // Requested first, so that advance can still stop it.
    frame = requestAnimationFrame(tick)
    advance(Math.min(100, now - last))
    last = now
  }
  button.addEventListener('click', () => {
    if (frame) return stop()
    show(true)
    onToggle?.(true)
    last = performance.now()
    frame = requestAnimationFrame(tick)
  }, { signal })
  signal.addEventListener('abort', stop, { once: true })
  show(false)
  host.append(button)
  return stop
}
