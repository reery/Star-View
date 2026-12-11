import { registerTouchTooltip, usingTouchTooltips } from './touch-tooltips'

let hideActiveTooltip: (() => void) | undefined

/**
 * Tooltips prefer the space above their label and stay within the card. With `extend`, they may reach past
 * the card's edge on that side, staying within the viewport; 'below' also makes below the preferred side.
 * With `control`, label text that cannot take focus opens its tooltip when the keyboard reaches its control.
 * With `target`, the tooltip points at that part of the button. A `hidden` tooltip never opens.
 */
export function attachPopoverTooltip(button: HTMLElement, tooltip: HTMLElement, extend?: 'above' | 'below', control?: HTMLElement, target = button): void {
  const preferBelow = extend === 'below'
  tooltip.setAttribute('popover', 'manual')
  button.setAttribute('aria-describedby', tooltip.id)
  let hovered = false
  let listeners: AbortController | undefined
  let observer: MutationObserver | undefined
  let resizeObserver: ResizeObserver | undefined
  const hide = () => {
    if (tooltip.matches(':popover-open')) tooltip.hidePopover()
    listeners?.abort()
    observer?.disconnect()
    resizeObserver?.disconnect()
    if (hideActiveTooltip === hide) hideActiveTooltip = undefined
  }
  const position = () => {
    if (tooltip.hidden || !button.isConnected || !button.checkVisibility()) {
      hide()
      return
    }
    const card = button.closest<HTMLElement>('.dock-card, .selected-object')!
    // Buttons outside a scroll area, such as in card headings, never scroll out of view.
    const scroller = button.closest<HTMLElement>('.card-scroll-content, .object-card-body')
    const anchor = target.getBoundingClientRect()
    const scrollBounds = scroller?.getBoundingClientRect()
    if (scrollBounds && (anchor.bottom <= scrollBounds.top || anchor.top >= scrollBounds.bottom)) {
      hide()
      return
    }
    const bounds = card.getBoundingClientRect()
    const margin = 8, gap = 8
    const leftEdge = Math.max(margin, bounds.left + margin)
    const rightEdge = Math.min(window.innerWidth - margin, bounds.right - margin)
    const topEdge = Math.max(margin, extend === 'above' ? 0 : bounds.top + margin)
    const bottomEdge = Math.min(window.innerHeight, preferBelow ? Infinity : bounds.bottom) - margin
    const maxWidth = rightEdge - leftEdge
    let width = Math.min(button.closest('.moon-properties') ? 300 : 280, maxWidth)
    tooltip.style.maxWidth = `${width}px`
    // A wider tooltip needs fewer lines when its label is near the preferred edge.
    const room = preferBelow ? bottomEdge - anchor.bottom - gap : anchor.top - gap - topEdge
    while (tooltip.offsetHeight > room && width < maxWidth) {
      width = Math.min(width + 24, maxWidth)
      tooltip.style.maxWidth = `${width}px`
    }
    const size = tooltip.getBoundingClientRect()
    const alignRight = (anchor.left + anchor.right) / 2 > (bounds.left + bounds.right) / 2
    const left = Math.max(leftEdge, Math.min(alignRight ? anchor.right - size.width : anchor.left, rightEdge - size.width))
    const above = anchor.top - gap - size.height
    const fitsBelow = anchor.bottom + gap + size.height <= bottomEdge
    const below = preferBelow ? fitsBelow || above < topEdge : above < topEdge && fitsBelow
    const top = Math.max(topEdge, Math.min(below ? anchor.bottom + gap : above, bottomEdge - size.height))
    tooltip.style.left = `${left}px`
    tooltip.style.top = `${top}px`
    tooltip.dataset.placement = below ? 'below' : 'above'
    tooltip.style.setProperty('--popover-tooltip-arrow', `${Math.max(10, Math.min((anchor.left + anchor.right) / 2 - left - 4, size.width - 18))}px`)
  }
  const show = () => {
    if (tooltip.hidden || tooltip.matches(':popover-open')) return
    hideActiveTooltip?.()
    hideActiveTooltip = hide
    // The top layer escapes both the scroll area's clipping and the sticky headers.
    tooltip.showPopover()
    position()
    if (!tooltip.matches(':popover-open')) return
    listeners = new AbortController()
    const { signal } = listeners
    window.addEventListener('resize', position, { signal })
    document.addEventListener('scroll', position, { capture: true, passive: true, signal })
    document.addEventListener('keydown', (event) => { if (event.key === 'Escape') hide() }, { signal })
    document.addEventListener('pointerdown', (event) => { if (!button.contains(event.target as Node)) hide() }, { signal })
    const card = button.closest<HTMLElement>('.dock-card, .selected-object')!
    observer = new MutationObserver(() => {
      if (tooltip.hidden || !button.isConnected || !button.checkVisibility()) hide()
    })
    observer.observe(card, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] })
    resizeObserver = new ResizeObserver(position)
    resizeObserver.observe(card)
    resizeObserver.observe(tooltip)
  }
  button.addEventListener('pointerenter', (event) => {
    if (event.pointerType === 'touch' || !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return
    hovered = true
    show()
  })
  button.addEventListener('pointerleave', (event) => {
    if (event.pointerType === 'touch') return
    hovered = false
    if (document.activeElement !== button || (control && !control.matches(':focus-visible'))) hide()
  })
  const focusTarget = control ?? button
  focusTarget.addEventListener('focusin', (event) => { if (!usingTouchTooltips() && (!control || (event.target as Element).matches(':focus-visible'))) show() })
  focusTarget.addEventListener('focusout', () => { if (!hovered && !usingTouchTooltips()) hide() })
  registerTouchTooltip(button, { show, hide })
}
