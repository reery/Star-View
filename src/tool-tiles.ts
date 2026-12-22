import { createElement, type IconNode } from 'lucide'

/** Tiles shared by the cards of the Tools menu, styled as the detail cards' fact tiles. */

export const TILE_ICON_SIZE = { width: 20, height: 20, 'stroke-width': 1.7, 'aria-hidden': 'true' } as const

/** A grid of tiles that sit side by side and wrap below each other in a narrow card. */
export const tileGrid = (host: HTMLElement) =>
  host.appendChild(Object.assign(document.createElement('div'), { className: 'planet-facts-grid orbit-tool-tiles' }))

export const tile = (host: HTMLElement, className: string) =>
  host.appendChild(Object.assign(document.createElement('section'), { className: `planet-fact-tile ${className}` }))

/** A small icon and a word for a button. */
export const wordContent = (symbol: IconNode, label: string) =>
  [createElement(symbol, { ...TILE_ICON_SIZE, width: 16, height: 16 }), Object.assign(document.createElement('span'), { textContent: label })]

/** A button that says in a word or two what it does, so a touch needs no tooltip to explain it. */
export function wordButton(symbol: IconNode, label: string, title: string, signal: AbortSignal, onClick: () => void): HTMLButtonElement {
  const button = Object.assign(document.createElement('button'), { type: 'button', className: 'tool-word-button', title })
  button.append(...wordContent(symbol, label))
  button.addEventListener('click', onClick, { signal })
  return button
}

/** A row naming a part of the tool by an icon and a title. */
export function tileHeading(host: HTMLElement, icon: IconNode, title: HTMLElement): HTMLElement {
  const row = Object.assign(document.createElement('div'), { className: 'orbit-tool-tile-heading' })
  title.classList.add('luminosity-factor-title')
  const symbol = createElement(icon, TILE_ICON_SIZE)
  symbol.classList.add('luminosity-factor-icon')
  row.append(symbol, title)
  host.append(row)
  return row
}
