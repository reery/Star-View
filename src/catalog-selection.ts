import type { Star } from './catalog-model'

export function catalogSelection(stars: readonly Star[], selectedId: string | null, observerId: string) {
  const selected = stars.some((star) => star.id === selectedId)
  // 'nothing' is 'nothing', spelled out so the Node catalog scripts need not load the viewer.
  return {
    selectedId: selected ? selectedId : null,
    observerId: stars.some((star) => star.id === observerId) ? observerId : selected ? 'sun' : 'nothing',
  }
}
