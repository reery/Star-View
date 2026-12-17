import './style.css'
import './theme-glass.css'
import { fetchEarly } from './json-data'
import { createLoadError } from './load-recovery'

fetchEarly(document.querySelector<HTMLMetaElement>('meta[name="startup-data"]')?.content.split(' ') ?? [])

// The page starts in the Glass theme; a saved Classic choice applies before the app loads, so the look never flips.
try { if (localStorage.getItem('star-view-theme') === 'classic') delete document.documentElement.dataset.theme } catch {}

// Keep recovery independent of Three.js and the app's static dependency graph:
// a missing startup chunk otherwise prevents main.ts from executing at all.
async function start(): Promise<void> {
  const status = document.getElementById('scene-status')!
  status.textContent = 'Loading…'
  status.classList.add('is-loading')
  try {
    await import('./main')
  } catch (error) {
    console.error('Could not start Star View.', error)
    status.hidden = false
    status.classList.remove('is-loading')
    status.replaceChildren(createLoadError('Star View', () => { void start() }))
  }
}

void start()
