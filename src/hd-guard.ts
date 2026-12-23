// The finest nebulae can take a browser down. A mark in storage while they are on trial tells the next start that they did.
const TRIAL_KEY = 'star-view-hd-nebulae-trial'
const TRIAL_MS = 10_000
let timer: ReturnType<typeof setTimeout> | undefined

/** Call before the finest cells load. */
export function startHdTrial(): void {
  clearTimeout(timer)
  try { localStorage.setItem(TRIAL_KEY, 'true') } catch {}
  // Leaving the page is no crash.
  globalThis.addEventListener?.('pagehide', endHdTrial, { once: true })
}

/** They are on screen: if the app still runs after a while, they passed. */
export function passHdTrial(): void {
  clearTimeout(timer)
  timer = setTimeout(endHdTrial, TRIAL_MS)
}

export function endHdTrial(): void {
  clearTimeout(timer)
  try { localStorage.removeItem(TRIAL_KEY) } catch {}
}

/** Whether the app ended during a trial. Clears the mark. */
export function hdTrialFailed(): boolean {
  try {
    const failed = localStorage.getItem(TRIAL_KEY) !== null
    localStorage.removeItem(TRIAL_KEY)
    return failed
  } catch {
    return false
  }
}
