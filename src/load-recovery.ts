import { deleteBrowserData } from './browser-data'

/**
 * Downloads the app's files again past the browser cache. They are cached for a year without a check,
 * so a plain reload keeps reusing one that was stored damaged. Rejects without a connection.
 */
export async function refreshAppFiles(): Promise<void> {
  const files = performance.getEntriesByType('resource').map(({ name }) => name)
    .filter((url) => url.startsWith(`${location.origin}/assets/`) && /\.(?:js|css|json)$/.test(url))
  const signal = AbortSignal.timeout(20_000)
  await Promise.all([location.href, ...new Set(files)].map(async (url) => (await fetch(url, { cache: 'reload', signal })).arrayBuffer()))
}

/** A failed app start also passes its error, which adds the reason and a reset of the stored data. */
export function createLoadError(label: string, retry: () => void, startError?: unknown): HTMLElement {
  const panel = document.createElement('span')
  panel.className = 'load-recovery'
  panel.setAttribute('role', 'alert')
  const message = document.createElement('span')
  message.textContent = `Could not load ${label}.`
  const hint = document.createElement('span')
  hint.textContent = 'Check your connection and retry, or reload the app to get the latest version.'
  const actions = document.createElement('span')
  actions.className = 'load-recovery-actions browser-data-actions'
  const addButton = (title: string, action: (button: HTMLButtonElement) => void, once = true) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = title
    button.addEventListener('click', () => action(button), { once })
    actions.append(button)
    return button
  }
  const reload = () => {
    actions.querySelectorAll('button').forEach((button) => { button.disabled = true })
    hint.textContent = 'Downloading the app again…'
    void refreshAppFiles().catch(() => {}).then(() => window.location.reload())
  }
  if (startError !== undefined) {
    message.textContent += ` (${startError instanceof Error ? startError.message : String(startError)})`
    let confirmed = false
    addButton('Reset', (button) => {
      if (confirmed) {
        try { deleteBrowserData() } catch {}
        reload()
        return
      }
      confirmed = true
      button.textContent = 'Delete data'
      hint.textContent = 'This deletes your saved views and all settings in this browser, then starts Star View from scratch.'
    }, false).className = 'load-recovery-reset'
  }
  addButton('Retry', retry)
  addButton('Reload app', reload)
  panel.append(message, hint, actions)
  return panel
}

interface LoadOptions {
  label: string
  retry(): void
  isCurrent?(): boolean
  onChange?(): void
  focusTarget?: HTMLElement
  keepContent?: boolean
  /** Skip the timed loading message; the caller hides the wait itself. */
  silent?: boolean
}

const requests = new WeakMap<HTMLElement, object>()

export function clearLoadRecovery(target: HTMLElement): void {
  requests.delete(target)
  target.querySelector(':scope > .load-recovery')?.remove()
  if (target.classList.contains('load-state')) target.classList.remove('load-state')
  target.removeAttribute('aria-busy')
}

/** Keep static card markup intact, and ignore requests superseded or closed while loading. */
export async function loadWithRecovery<T>(
  target: HTMLElement,
  load: () => Promise<T>,
  options: LoadOptions,
): Promise<{ value: T } | undefined> {
  const request = {}
  requests.set(target, request)
  const isCurrent = () => requests.get(target) === request && target.isConnected
    && !target.closest('[hidden]') && (options.isCurrent?.() ?? true)
  if (!isCurrent()) return
  const previous = target.querySelector<HTMLElement>(':scope > .load-recovery')
  const restoreFocus = previous?.contains(document.activeElement) ?? false
  previous?.remove()
  let loading: HTMLElement | undefined
  const showLoading = () => {
    if (loading || !isCurrent()) return
    loading = document.createElement('p')
    loading.className = 'load-recovery'
    loading.setAttribute('role', 'status')
    loading.tabIndex = -1
    loading.textContent = 'Loading…'
    if (!options.keepContent) target.classList.add('load-state')
    target.prepend(loading)
    if (restoreFocus) loading.focus({ preventScroll: true })
    options.onChange?.()
  }
  target.setAttribute('aria-busy', 'true')
  // Cached modules resolve before this timer, avoiding layout work on ordinary re-renders.
  const timer = options.silent ? undefined : window.setTimeout(showLoading, 150)
  if (restoreFocus) showLoading()
  try {
    const value = await load()
    if (!isCurrent()) return
    loading?.remove()
    target.classList.remove('load-state')
    if (restoreFocus) options.focusTarget?.focus({ preventScroll: true })
    return { value }
  } catch {
    if (!isCurrent()) return
    const error = createLoadError(options.label, options.retry)
    if (!options.keepContent) target.classList.add('load-state')
    if (loading) loading.replaceWith(error)
    else target.prepend(error)
    options.onChange?.()
    if (restoreFocus) error.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true })
  } finally {
    window.clearTimeout(timer)
    if (requests.get(target) === request) {
      target.removeAttribute('aria-busy')
      if (loading) options.onChange?.()
    }
  }
}
