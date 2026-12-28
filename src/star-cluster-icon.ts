import type { IconNode } from 'lucide'

// A star cluster: dots crowding toward the center, as x, y and radius.
export const StarCluster: IconNode = [
  [12, 12, 2], [8, 10, 1.3], [15.5, 9.5, 1.3], [9.5, 15.7, 1.3], [15, 15, 1.3], [12, 7, 1.1], [4.5, 13.5, 0.9], [19.5, 13, 0.9], [7, 5, 0.9], [17.5, 4.8, 0.9], [12.5, 20.5, 0.9], [18.5, 18.8, 0.9], [5.3, 18.8, 0.9],
].map(([cx, cy, r]) => ['circle', { cx: cx!, cy: cy!, r: r!, fill: 'currentColor', stroke: 'none' }])
