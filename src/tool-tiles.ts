import { createElement, type IconNode } from 'lucide'

/** Tiles shared by the cards of the Tools menu, styled as the detail cards' fact tiles. */

export const TILE_ICON_SIZE = { width: 20, height: 20, 'stroke-width': 1.7, 'aria-hidden': 'true' } as const

/** A grid of tiles that sit side by side and wrap below each other in a narrow card. */
export const tileGrid = (host: HTMLElement) =>
  host.appendChild(Object.assign(document.createElement('div'), { className: 'planet-facts-grid orbit-tool-tiles' }))

export const tile = (host: HTMLElement, className: string) =>
  host.appendChild(Object.assign(document.createElement('section'), { className: `planet-fact-tile ${className}` }))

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
