import { Lightbulb, createElement, type IconNode } from 'lucide'

/** A lightbulb holding a four-point star; the plain lightbulb is Tips. */
export const InsightsIcon: IconNode = [
  ...Lightbulb,
  ['path', { d: 'M12 4.4 13 7 15.6 8 13 9 12 11.6 11 9 8.4 8 11 7Z', fill: 'currentColor', stroke: 'none' }],
]

/** Earth in two places, half a year apart, with both lines of sight meeting at a star before the far ones behind it. */
const ParallaxIcon: IconNode = [
  ['path', { d: 'M4.9 17.4 10 10.8M19.1 17.4 14 10.8M8 19h8' }],
  ['path', { d: 'M12 3.8 13.2 6.8 16.2 8 13.2 9.2 12 12.2 10.8 9.2 7.8 8 10.8 6.8Z', fill: 'currentColor', stroke: 'none' }],
  ['circle', { cx: 4, cy: 19, r: 1.8 }], ['circle', { cx: 20, cy: 19, r: 1.8 }],
  ['path', { d: 'M5 3h.01M19 3h.01M2.5 7h.01M21.5 7h.01' }],
]

/** A niche topic to try out on the map. Each insight is data; the Insights card lists them as tiles and shows the chosen one in their place. */
export interface Insight {
  id: string
  title: string
  description: string
  icon: IconNode
  /** Tints the tile. */
  color: string
}

export const INSIGHTS: readonly Insight[] = [
  {
    id: 'parallax', title: 'Parallax', icon: ParallaxIcon, color: '#8fb8ff',
    description: 'Travel around the Sun, watch near stars slide past far ones, and measure how far away a star is.',
  },
]

/** Fills the Insights card with one tile per insight. Each opens in the card. */
export function initializeInsights(list: HTMLElement, open: (insight: Insight) => void, signal: AbortSignal): void {
  const tiles = INSIGHTS.map((insight) => {
    const tile = document.createElement('button')
    Object.assign(tile, { type: 'button', className: 'planet-fact-tile mass-fact luminosity-result insight-tile' })
    tile.setAttribute('aria-controls', 'insights-parallax')
    tile.style.setProperty('--luminosity-real-color', insight.color)
    const icon = document.createElement('span')
    icon.className = 'luminosity-factor-icon mass-fact-icon'
    icon.append(createElement(insight.icon, { width: 28, height: 28, 'stroke-width': 1.3, 'aria-hidden': 'true' }))
    const title = Object.assign(document.createElement('strong'), { className: 'mass-fact-title', textContent: insight.title })
    const description = Object.assign(document.createElement('small'), { className: 'mass-benchmark', textContent: insight.description })
    tile.append(icon, title, description)
    tile.addEventListener('click', () => open(insight), { signal })
    return tile
  })
  list.replaceChildren(...tiles)
}
