import { Earth, Minus, Plus, ZoomIn, ZoomOut, createElement, type IconNode } from 'lucide'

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
  // A moon's Earth button exists in the larger view only.
  if (!enlarged) card.querySelector<HTMLButtonElement>('.moon-globe-frame .planet-earth-button[aria-pressed="true"]')?.click()
}

/** Resets an Earth button for a new globe; `compare` shows or removes Earth on each click. */
export function bindEarthButton(button: HTMLButtonElement, compare: (comparing: boolean) => void): void {
  const update = (comparing: boolean) => {
    button.setAttribute('aria-pressed', String(comparing))
    button.setAttribute('aria-label', comparing ? 'Remove Earth' : 'Add Earth')
    button.title = comparing ? 'Remove Earth from size comparison' : 'Add Earth for size comparison'
  }
  update(false)
  button.onclick = () => {
    const comparing = button.getAttribute('aria-pressed') !== 'true'
    update(comparing)
    compare(comparing)
  }
}

export function createEarthButton(): HTMLButtonElement {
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
  symbol.append(part('planet-earth-globe', Earth), part('planet-earth-mark is-plus', Plus), part('planet-earth-mark is-minus', Minus))
  button.append(symbol)
  return button
}
