export interface LabelRect {
  left: number
  top: number
  right: number
  bottom: number
}

/** A DOMRect's measures, or a plain copy of them, whose reads do not call into the browser. */
export type ViewportRect = LabelRect & { width: number; height: number }

export interface LayoutViewport {
  left: number
  top: number
  width: number
  height: number
}

export type OrdinaryLabelPlacement = 'right' | 'left' | 'below' | 'above'

export interface OrdinaryLabelCandidate extends LabelRect {
  placement: OrdinaryLabelPlacement
}

export function overlaps(first: LabelRect, second: LabelRect, gap = 6): boolean {
  return first.left < second.right + gap && first.right + gap > second.left &&
    first.top < second.bottom + gap && first.bottom + gap > second.top
}

const ORDINARY_PLACEMENTS: readonly OrdinaryLabelPlacement[] = ['right', 'left', 'below', 'above']

/** Writes a label rectangle of the given size at its top-left corner. */
export function placeLabelRect<T extends LabelRect>(rect: T, left: number, top: number, width: number, height: number): T {
  rect.left = left
  rect.top = top
  rect.right = left + width
  rect.bottom = top + height
  return rect
}

/** How far a futuristic name's leader line reaches from the star along each axis, in CSS px; style.css draws the line to match. */
export const LEADER_REACH_PX = 20

/**
 * The four positions around a star; a layout pass passes `into` to reuse a label's candidates instead of allocating.
 * With `diagonal` (futuristic names) they move to the corners, so a leader line runs from the star to the name's
 * rounded end: right is up-right, left is up-left, below is down-right and above is down-left.
 */
export function ordinaryLabelCandidates(
  anchor: { x: number; y: number },
  width: number,
  height: number,
  into: OrdinaryLabelCandidate[] = ORDINARY_PLACEMENTS.map((placement) => ({ placement, left: 0, top: 0, right: 0, bottom: 0 })),
  diagonal = false,
): OrdinaryLabelCandidate[] {
  if (diagonal) {
    const right = anchor.x + LEADER_REACH_PX
    const left = anchor.x - LEADER_REACH_PX - width
    const up = anchor.y - LEADER_REACH_PX - height / 2
    const down = anchor.y + LEADER_REACH_PX - height / 2
    placeLabelRect(into[0]!, right, up, width, height)
    placeLabelRect(into[1]!, left, up, width, height)
    placeLabelRect(into[2]!, right, down, width, height)
    placeLabelRect(into[3]!, left, down, width, height)
    return into
  }
  placeLabelRect(into[0]!, anchor.x + 22, anchor.y - height / 2, width, height)
  placeLabelRect(into[1]!, anchor.x - width - 22, anchor.y - height / 2, width, height)
  placeLabelRect(into[2]!, anchor.x - width / 2, anchor.y + 22, width, height)
  placeLabelRect(into[3]!, anchor.x - width / 2, anchor.y - height - 22, width, height)
  return into
}

export function chooseOrdinaryLabelPlacement(
  candidates: readonly OrdinaryLabelCandidate[],
  previous: OrdinaryLabelPlacement | undefined,
  blocked: (candidate: OrdinaryLabelCandidate, gap: number) => boolean,
): OrdinaryLabelCandidate | null {
  if (previous) {
    const kept = candidates.find((candidate) => candidate.placement === previous)
    if (kept && !blocked(kept, 2)) return kept
  }
  for (const candidate of candidates) {
    if (candidate.placement !== previous && !blocked(candidate, 6)) return candidate
  }
  return null
}

/** Whether a path on screen reaches well past both sides of the label at its middle; one already shown stays a little longer. */
export function pathClearsLabel(dx: number, dy: number, width: number, height: number, shown: boolean): boolean {
  const length = Math.hypot(dx, dy)
  if (length === 0) return false
  // How much of the path the label covers.
  const covered = length * Math.min(width / Math.abs(dx), height / Math.abs(dy))
  return length >= covered + 2 * (shown ? 18 : 24)
}

export function centeredForegroundLabelBounds(
  anchor: { x: number; y: number },
  width: number,
  height: number,
  viewport: LayoutViewport,
): LabelRect {
  const viewportRight = viewport.left + viewport.width
  const viewportBottom = viewport.top + viewport.height
  const left = Math.max(viewport.left + 12, Math.min(anchor.x - width / 2, viewportRight - width - 12))
  const top = Math.max(viewport.top + 12, Math.min(anchor.y - height / 2, viewportBottom - height - 12))
  return { left, top, right: left + width, bottom: top + height }
}
