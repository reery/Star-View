/** Give touch input an explicit equivalent of the toolbar's hover flyouts. */
export function initializeToolbarTouch(toolbar: HTMLElement, signal: AbortSignal): () => void {
  let openGroup: HTMLElement | null = null
  let openingTouch: HTMLElement | null = null
  const originPin = toolbar.querySelector<HTMLElement>('#always-show-origin')!
  const dockRail = document.querySelector<HTMLElement>('.dock-rail')!
  const dockPosition = document.createComment('Dock rail position outside short landscape')
  dockRail.before(dockPosition)
  const rails = [toolbar, dockRail]
  const shortScreen = window.matchMedia('(max-height: 500px) and (orientation: landscape) and (pointer: coarse)')

  const positionOptions = () => {
    if (!shortScreen.matches) return
    for (const group of toolbar.querySelectorAll<HTMLElement>('[data-toolbar-flyout]')) {
      group.style.setProperty('--toolbar-options-top', `${group.getBoundingClientRect().top}px`)
    }
  }
  const syncScrolling = () => {
    if (shortScreen.matches) {
      if (dockRail.parentElement !== toolbar) {
        close()
        toolbar.append(dockRail)
      }
      toolbar.tabIndex = 0
    } else {
      if (dockRail.parentElement === toolbar) {
        close()
        dockPosition.after(dockRail)
        toolbar.scrollTop = 0
      }
      toolbar.removeAttribute('tabindex')
    }
    positionOptions()
  }

  const close = (blurFocus = true) => {
    if (!openGroup) return
    openGroup.removeAttribute('data-touch-open')
    originPin.removeAttribute('data-touch-named')
    // A second tap can focus a button. Release that focus so :focus-within
    // does not keep the flyout visible after an outside touch.
    if (blurFocus && document.activeElement instanceof HTMLElement && openGroup.contains(document.activeElement)) {
      document.activeElement.blur()
    }
    openGroup = null
  }

  toolbar.addEventListener('pointerdown', positionOptions, { capture: true, passive: true, signal })
  toolbar.addEventListener('focusin', positionOptions, { signal })
  toolbar.addEventListener('scroll', () => {
    if (!shortScreen.matches) return
    close()
    // Keep keyboard focus when scrolling brings its button into view.
    const focused = document.activeElement
    const group = focused instanceof HTMLElement ? focused.closest('[data-toolbar-flyout]') : null
    if (group && focused instanceof HTMLElement) {
      const anchor = group.getBoundingClientRect()
      const viewport = toolbar.getBoundingClientRect()
      if (anchor.bottom <= viewport.top || anchor.top >= viewport.bottom) focused.blur()
    }
    positionOptions()
  }, { passive: true, signal })
  window.addEventListener('resize', syncScrolling, { signal })
  shortScreen.addEventListener('change', syncScrolling, { signal })
  syncScrolling()

  document.addEventListener('pointerdown', (event) => {
    openingTouch = null
    const target = event.target instanceof Element ? event.target : null
    // A menu a flyout opens belongs to it, so pressing in the menu keeps the flyout out.
    const group = target?.closest<HTMLElement>('[data-toolbar-flyout]') ?? (target?.closest('[data-toolbar-menu]') ? openGroup : null)
    if (group !== openGroup) close()
    if (event.pointerType !== 'touch' || !group || !rails.some((rail) => rail.contains(group))) return
    if (group === openGroup) {
      // A trigger with no action of its own toggles its options, as hovering in and out does.
      const trigger = target!.closest('button')
      if (trigger === originPin && !originPin.hasAttribute('data-touch-named')) {
        // The pin's icon does not explain itself, so its first touch names it and the second presses it.
        originPin.setAttribute('data-touch-named', '')
        openingTouch = group
        return event.preventDefault()
      }
      if (trigger?.parentElement !== group) return
      // Info opens its card and retracts the options, which would otherwise stay over the card.
      if (trigger.id === 'info-toggle') {
        group.setAttribute('data-dismissed', '')
        return close()
      }
      if (trigger.getAttribute('aria-controls') !== group.querySelector('[data-toolbar-options]')?.id) return
      if (group.hasAttribute('data-dismissed')) group.removeAttribute('data-dismissed')
      else close()
    } else {
      if (!group.querySelector('button:not(:disabled)')) return
      openGroup = group
      group.removeAttribute('data-dismissed')
      group.setAttribute('data-touch-open', '')
    }
    openingTouch = group
    // The first touch only reveals the options; a subsequent tap performs
    // the primary action. Do not depend on mobile browsers focusing buttons.
    event.preventDefault()
  }, { capture: true, signal })

  document.addEventListener('click', (event) => {
    if (!openingTouch || !(event.target instanceof Node) || !openingTouch.contains(event.target)) return
    openingTouch = null
    event.preventDefault()
    event.stopImmediatePropagation()
  }, { capture: true, signal })

  document.addEventListener('pointercancel', () => {
    if (openingTouch) close()
    openingTouch = null
  }, { signal })

  document.addEventListener('keydown', (event) => {
    openingTouch = null
    if (event.key === 'Escape') close()
    if (event.key === 'Tab') close(false)
  }, { signal })
  return close
}
