import { Lightbulb, type IconNode } from 'lucide'

/** A lightbulb holding a four-point star; the plain lightbulb is Tips. */
export const InsightsIcon: IconNode = [
  ...Lightbulb,
  ['path', { d: 'M12 4.4 13 7 15.6 8 13 9 12 11.6 11 9 8.4 8 11 7Z', fill: 'currentColor', stroke: 'none' }],
]

/** Earth in two places, half a year apart, with both lines of sight meeting at a star before the far ones behind it. */
export const ParallaxIcon: IconNode = [
  ['path', { d: 'M4.9 17.4 10 10.8M19.1 17.4 14 10.8M8 19h8' }],
  ['path', { d: 'M12 3.8 13.2 6.8 16.2 8 13.2 9.2 12 12.2 10.8 9.2 7.8 8 10.8 6.8Z', fill: 'currentColor', stroke: 'none' }],
  ['circle', { cx: 4, cy: 19, r: 1.8 }], ['circle', { cx: 20, cy: 19, r: 1.8 }],
  ['path', { d: 'M5 3h.01M19 3h.01M2.5 7h.01M21.5 7h.01' }],
]
