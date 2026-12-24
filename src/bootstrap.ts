import './style.css'
import './theme-glass.css'
import { fetchEarly } from './json-data'
import { createLoadError, refreshAppFiles } from './load-recovery'

fetchEarly(document.querySelector<HTMLMetaElement>('meta[name="startup-data"]')?.content.split(' ') ?? [])

// The page starts in the Glass theme; a saved Classic choice applies before the app loads, so the look never flips.
try { if (localStorage.getItem('star-view-theme') === 'classic') delete document.documentElement.dataset.theme } catch {}

const REPAIR_KEY = 'star-view-start-repair'

/** Once per failed start, downloads the app's files again and reloads. Returns whether the page is reloading. */
async function repairStart(): Promise<boolean> {
  try {
    if (sessionStorage.getItem(REPAIR_KEY) !== null) return false
    await refreshAppFiles()
    sessionStorage.setItem(REPAIR_KEY, 'true')
    window.location.reload()
    return true
  } catch {
    return false
  }
}

// Keep recovery independent of Three.js and the app's static dependency graph:
// a missing startup chunk otherwise prevents main.ts from executing at all.
async function start(): Promise<void> {
  const status = document.getElementById('scene-status')!
  status.textContent = 'Loading…'
  status.classList.add('is-loading')
  try {
    await import('./main')
    try { sessionStorage.removeItem(REPAIR_KEY) } catch {}
  } catch (error) {
    console.error('Could not start Star View.', error)
    if (await repairStart()) return
    status.hidden = false
    status.classList.remove('is-loading')
    status.replaceChildren(createLoadError('Star View', () => { void start() }, error))
  }
}

void start()
