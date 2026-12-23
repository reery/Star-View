import { Minus, Plus, ZoomIn, ZoomOut, createElement, type IconNode } from 'lucide'
import type { GlobeAppearance } from './planet-globe'

const icon = (node: IconNode, size: number) => createElement(node, { width: size, height: size, 'stroke-width': 1.7, 'aria-hidden': 'true' })

function labelMagnifyButton(button: HTMLButtonElement, enlarged: boolean): void {
  button.title = enlarged ? 'Smaller view' : 'Larger view'
  button.setAttribute('aria-label', button.title)
  button.replaceChildren(icon(enlarged ? ZoomOut : ZoomIn, 20))
}

/** Adds the magnifier in a globe's top-left corner, with the globe's name for the larger view. */
export function renderMagnifyButton(frame: HTMLElement, name: string | undefined): void {
  frame.querySelector('.globe-magnify')?.remove()
  if (!name) return
  const group = document.createElement('div')
  group.className = 'globe-magnify'
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'panel-lock quiet-button'
  const label = document.createElement('span')
  label.textContent = name
  labelMagnifyButton(button, false)
  group.append(button, label)
  frame.append(group)
}

/** Switches a planet or nebula card between its full contents and a larger view of the globe or gas. */
export function setGlobeEnlarged(card: HTMLElement, enlarged: boolean): void {
  card.classList.toggle('is-globe-enlarged', enlarged)
  for (const button of card.querySelectorAll<HTMLButtonElement>('.globe-magnify > button')) labelMagnifyButton(button, enlarged)
  if (enlarged) return
  // A planet's Moon button and both buttons of a moon exist in the larger view only.
  for (const button of card.querySelectorAll<HTMLButtonElement>(':is(#planet-add-moon, .moon-globe-frame .planet-earth-button)[aria-pressed="true"]')) button.click()
}

/** Resets a globe's Earth and Moon buttons; `compare` receives the one to show beside the globe, or nothing to remove it. Only one is pressed at a time. */
export function bindCompareButtons(buttons: ReadonlyMap<HTMLButtonElement, GlobeAppearance>, compare: (companion?: GlobeAppearance) => void): void {
  const update = (pressed?: HTMLButtonElement) => {
    for (const [button, { name }] of buttons) {
      const comparing = button === pressed
      const label = name === 'Moon' ? 'the Moon' : name
      button.setAttribute('aria-pressed', String(comparing))
      button.setAttribute('aria-label', `${comparing ? 'Remove' : 'Add'} ${label}`)
      button.title = comparing ? `Remove ${label} from size comparison` : `Add ${label} for size comparison`
    }
  }
  update()
  for (const [button, companion] of buttons) {
    button.onclick = () => {
      const comparing = button.getAttribute('aria-pressed') !== 'true'
      update(comparing ? button : undefined)
      compare(comparing ? companion : undefined)
    }
  }
}

export function createCompareButton(node: IconNode): HTMLButtonElement {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'panel-lock planet-earth-button'
  const symbol = document.createElement('span')
  symbol.className = 'planet-earth-symbol'
  symbol.setAttribute('aria-hidden', 'true')
  const part = (className: string, node: IconNode) => {
    const span = document.createElement('span')
    span.className = className
    span.append(icon(node, 20))
    return span
  }
  symbol.append(part('planet-earth-globe', node), part('planet-earth-mark is-plus', Plus), part('planet-earth-mark is-minus', Minus))
  button.append(symbol)
  return button
}
