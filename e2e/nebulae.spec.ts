import { readFileSync } from 'node:fs'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { PNG } from 'pngjs'
import { LIGHT_YEARS_PER_PARSEC } from '../src/astronomy'
import { hideEarthOrbit, hideMilkyWay, openFilter, openPreferences, openViewer, selectObject, zoomViewer } from './support'

type NebulaRow = { type: string; nebula: { distance_pc: number; puff_count: number } }
const NEBULAE: NebulaRow[] = JSON.parse(readFileSync(new URL('../src/data/overlays/nebulae/objects.json', import.meta.url), 'utf8')).objects
const INTERSTELLAR = ['reflection_nebula', 'hii_region']
const DEFAULT_ROWS = 22
// Galaxies load with every catalog and count in it.
const GALAXIES: unknown[] = JSON.parse(readFileSync(new URL('../src/data/overlays/galaxies/objects.json', import.meta.url), 'utf8')).objects

function expectedPuffs(limitLy: number, types = INTERSTELLAR, fraction = 1) {
  return String(NEBULAE
    .filter((row) => types.includes(row.type) && row.nebula.distance_pc * LIGHT_YEARS_PER_PARSEC <= limitLy)
    .reduce((sum, row) => sum + Math.max(1, Math.ceil(row.nebula.puff_count * fraction)), 0))
}

async function nextFrames(page: Page, count = 2) {
  await page.evaluate((frames) => new Promise<void>((resolve) => {
    const step = (remaining: number) => remaining === 0 ? resolve() : requestAnimationFrame(() => step(remaining - 1))
    step(frames)
  }), count)
}

/** Simulated gas loads after the first frame that shows it. */
async function gasLoaded(page: Page) {
  await nextFrames(page)
  await expect(page.locator('.projected-labels')).toHaveAttribute('data-nebula-gas', 'ready')
}

/** The card draws its nebula only once the gas has loaded. */
async function cardDrawn(view: Locator) {
  await expect.poll(async () => nebulaPixels(PNG.sync.read(await view.screenshot())).count).toBeGreaterThan(1000)
}

async function enableNebulae(page: Page, distanceStep = '20') {
  await openFilter(page)
  await page.getByRole('switch', { name: 'Interstellar medium', exact: true }).check()
  // Keep this suite focused on the independently rendered luminous-nebula layer.
  const typeDropdown = page.locator('details.filter-dropdown')
  if (await typeDropdown.getAttribute('open') === null) await typeDropdown.locator('summary').click()
  await page.getByLabel('Molecular clouds', { exact: true }).uncheck()
  await page.getByLabel('Dark nebulae', { exact: true }).uncheck()
  await expect(page.locator('.projected-labels')).toHaveAttribute('data-nebula-puff-count', /\d+/)
  await page.getByLabel('Object visibility distance', { exact: true }).fill(distanceStep)
}

async function focusOrionNebula(page: Page) {
  await page.getByRole('button', { name: 'Objects', exact: true }).click()
  await page.getByLabel('Search objects').fill('Orion')
  await page.getByRole('button', { name: 'Select Orion Nebula', exact: true }).click()
  // Close the list first: on narrow screens it covers the canvas the pinch targets.
  await page.getByRole('button', { name: 'Objects', exact: true }).click()
  // The home view frames every visible nebula, so Orion starts small.
  await zoomViewer(page, 'in', 15)
  await gasLoaded(page)
}

function nebulaPixels(image: PNG) {
  let count = 0
  let saturation = 0
  let filtered = 0
  for (let offset = 0; offset < image.data.length; offset += 4) {
    const red = image.data[offset]!
    const green = image.data[offset + 1]!
    const blue = image.data[offset + 2]!
    // Pink/red emission dominates the Orion palette in both color modes.
    if (red + green + blue < 90 || red < blue) continue
    count++
    const max = Math.max(red, green, blue)
    saturation += (max - Math.min(red, green, blue)) / max
    // Orange and green come out only in long exposures through narrow filters.
    if (green > blue * 1.1) filtered++
  }
  return { count, saturation: count ? saturation / count : 0, filtered: count ? filtered / count : 0 }
}

test('loads nebulae on demand through the interstellar-medium category', async ({ page }) => {
  const nebulaRequests: string[] = []
  page.on('request', (request) => {
    if (/\/assets\/nebulae-[^/]+\.json$/.test(new URL(request.url()).pathname)) nebulaRequests.push(request.url())
  })
  await openViewer(page)
  expect(nebulaRequests).toHaveLength(0)
  await openFilter(page)
  await page.locator('details.filter-dropdown > summary').click()
  const hii = page.getByLabel('H II regions', { exact: true })
  const reflection = page.getByLabel('Reflection nebulae', { exact: true })
  await expect(hii).toBeDisabled()
  await enableNebulae(page, '14')
  await expect(page.locator('#catalog-count')).toHaveText(new RegExp(`/${DEFAULT_ROWS + GALAXIES.length + NEBULAE.length}$`))
  expect(nebulaRequests).toHaveLength(1)
  await expect(hii).toBeEnabled()
  const layer = page.locator('.projected-labels')
  // Nebulae follow the Sun-centered distance filter by their centers.
  await expect(layer).toHaveAttribute('data-nebula-puff-count', '0')
  await expect(page.locator('[data-star="orion-nebula"]')).toHaveCount(0)
  await page.getByLabel('Object visibility distance', { exact: true }).fill('18')
  await expect(layer).toHaveAttribute('data-nebula-puff-count', expectedPuffs(500))
  await page.getByLabel('Object visibility distance', { exact: true }).fill('20')
  await expect(layer).toHaveAttribute('data-nebula-puff-count', expectedPuffs(1500))
  await reflection.uncheck()
  await expect(layer).toHaveAttribute('data-nebula-puff-count', expectedPuffs(1500, ['hii_region']))
  await expect(reflection).not.toBeChecked()
  await reflection.check()
  // Planetary nebulae and supernova remnants share the overlay but live under Stellar remnants.
  await page.getByRole('switch', { name: 'Stellar remnants', exact: true }).check()
  await expect(layer).toHaveAttribute('data-nebula-puff-count', expectedPuffs(1500, [...INTERSTELLAR, 'planetary_nebula', 'supernova_remnant']))
  await page.getByRole('switch', { name: 'Stellar remnants', exact: true }).uncheck()
  expect(nebulaRequests).toHaveLength(1)

  await openPreferences(page)
  await page.getByRole('switch', { name: 'Power saving mode' }).check()
  await expect(layer).toHaveAttribute('data-nebula-puff-count', expectedPuffs(1500, INTERSTELLAR, 0.5))
  await page.getByRole('switch', { name: 'Power saving mode' }).uncheck()
  await expect(layer).toHaveAttribute('data-nebula-puff-count', expectedPuffs(1500))

  await page.getByRole('button', { name: 'Objects', exact: true }).click()
  await page.getByLabel('Search objects').fill('M42')
  await page.getByRole('button', { name: 'Select Orion Nebula', exact: true }).click()
  await expect(page.locator('#star-name')).toHaveText('Orion Nebula')
  await expect(page.locator('#object-type')).toHaveText('H II region')
  await expect(page.locator('#constellation')).toHaveText('Orion')
  await expect(page.locator('#distance-value')).toHaveText('1,265.49')
  await expect(page.locator('#object-designations')).toContainText('M42')
  await expect(page.locator('#object-designations')).toContainText('NGC 1976')
  await expect(page.locator('#object-designations')).toContainText('Sh 2-281')
  await expect(page.locator('#nebula-angular-size')).toHaveText('65\u2032 \u00d7 60\u2032')
  await expect(page.locator('#nebula-extent')).toHaveText('23.9 \u00d7 22.1 \u00d7 11.7 ly')
  await expect(page.locator('#nebula-source')).toHaveAttribute('href', 'https://doi.org/10.1086/317982')
  await expect(page.locator('.stellar-property:visible, #mass-row:visible, .compact-property:visible')).toHaveCount(0)
  await expect(page.locator('[data-star-id="orion-nebula"] .star-label')).toBeVisible()

  await openFilter(page)
  await page.getByRole('switch', { name: 'Interstellar medium', exact: true }).uncheck()
  await expect(page.locator('#catalog-count')).toHaveText(new RegExp(`/${DEFAULT_ROWS + GALAXIES.length}$`))
  await expect(layer).not.toHaveAttribute('data-nebula-puff-count')
  await expect(page.locator('#star-details')).toBeHidden()
})

test('explores modeled extent in 3D without changing the map wavelength', { tag: '@mobile' }, async ({ page }) => {
  await openViewer(page)
  await enableNebulae(page)
  await selectObject(page, 'Orion Nebula', { showSpecs: true })
  const toggle = page.locator('#nebula-toggle')
  await toggle.click()
  const card = page.locator('#nebula-card')
  const view = card.locator('canvas')
  await expect(card.locator('.nebula-dimensions dd')).toHaveText(['23.9 ly', '22.1 ly', '11.7 ly'])
  const pressed = (group: string) => page.locator(`#${group}-bands button[aria-pressed="true"]`)
  await expect(pressed('nebula')).toHaveAttribute('data-band', 'composite')
  const spectrum = card.locator('#nebula-spectrum')
  await expect(spectrum).toHaveAttribute('data-composite', '')
  const note = card.locator('#nebula-band-note')
  await expect(note).toBeHidden()
  const range = spectrum.locator('[data-current]')
  await expect(spectrum.locator('[data-band]')).toHaveCount(7)
  const radio = spectrum.locator('[data-band="radio"]')
  await expect(radio).toHaveCSS('box-shadow', 'none')
  const pixels = async () => nebulaPixels(PNG.sync.read(await view.screenshot())).count
  await view.focus()
  await cardDrawn(view)
  const front = await pixels()
  await view.press('ArrowRight')
  expect(await pixels()).not.toBe(front)
  await card.getByRole('button', { name: 'Gamma rays' }).click()
  await expect(note).toBeVisible()
  await expect(note).toContainText('Reference shape only')
  await expect(range).toHaveAttribute('data-band', 'gamma')
  await radio.click()
  await expect(radio).not.toHaveCSS('box-shadow', 'none')
  await expect(pressed('nebula')).toHaveAttribute('data-band', 'radio')
  await expect(range).toHaveAttribute('data-band', 'radio')
  await card.getByRole('button', { name: 'All wavelengths' }).click()
  await expect(range).toHaveCount(0)
  await expect(note).toBeHidden()
  await expect(radio).toHaveCSS('box-shadow', 'none')
  await expect(spectrum).toHaveAttribute('data-composite', '')
  await expect(pressed('wavelength')).toHaveAttribute('data-band', 'visible')
  // The card's visible light follows the Colors setting, also while it is open.
  const filtered = async () => nebulaPixels(PNG.sync.read(await view.screenshot())).filtered
  const colors = (mode: string) => page.locator(`#star-colors-${mode}`).evaluate((input: HTMLInputElement) => input.click())
  await card.getByRole('button', { name: 'Visible light' }).click()
  expect(await filtered()).toBeGreaterThan(0.4)
  await colors('real')
  expect(await filtered()).toBeLessThan(0.2)
  await colors('exaggerated')
  expect(await filtered()).toBeGreaterThan(0.4)
  await card.getByRole('button', { name: 'All wavelengths' }).click()
  const objects = card.getByRole('button', { name: 'Show nearby objects' })
  const labels = card.locator('#nebula-labels')
  await expect(objects).toHaveAttribute('aria-pressed', 'false')
  await expect(labels).toBeEmpty()
  await objects.click()
  await expect(labels.locator('text')).toHaveText(['θ¹ Orionis C', 'θ¹ Orionis A', 'θ¹ Orionis B', 'θ¹ Orionis D'])
  await expect(labels.locator('circle:visible')).toHaveCount(4)
  const leader = labels.locator('path').first()
  const before = await leader.getAttribute('d')
  await view.press('ArrowUp')
  await expect(leader).not.toHaveAttribute('d', before!)
  await card.getByRole('button', { name: 'Reset 3D view' }).click()
  await expect(objects).toHaveAttribute('aria-pressed', 'true')
  await objects.click()
  await expect(labels).toBeEmpty()
  await page.keyboard.press('Escape')
  await expect(card).toBeHidden()
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
})

test('enlarges the modeled extent and returns with Escape', async ({ page }) => {
  await openViewer(page)
  await enableNebulae(page)
  await selectObject(page, 'Orion Nebula', { showSpecs: true })
  await page.locator('#nebula-toggle').click()
  const card = page.locator('#nebula-card')
  const width = () => card.locator('#nebula-view').evaluate((el) => el.clientWidth)
  await expect(card.locator('.nebula-dimensions')).toBeVisible()
  const small = await width()
  await card.getByRole('button', { name: 'Larger view' }).click()
  await expect(card.locator('.nebula-dimensions')).toBeHidden()
  expect(await width()).toBeGreaterThan(small)
  await card.getByRole('button', { name: 'Gamma rays' }).click()
  await expect(card.locator('#nebula-band-note')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(card.locator('.nebula-dimensions')).toBeVisible()
  expect(await width()).toBe(small)
  await page.keyboard.press('Escape')
  await expect(card).toBeHidden()
})

test('greys out the magnifier without room for a larger view', { tag: '@mobile' }, async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openViewer(page)
  await enableNebulae(page)
  await selectObject(page, 'Orion Nebula', { showSpecs: true })
  await page.locator('#nebula-toggle').click()
  const magnifier = page.locator('#nebula-card').getByRole('button', { name: 'Larger view' })
  await expect(magnifier).toBeVisible()
  await expect(magnifier).toBeDisabled()
  await page.setViewportSize({ width: 1440, height: 900 })
  await expect(magnifier).toBeEnabled()
})

test('keeps the last Flame composite frame after rotation stops', { tag: '@mobile' }, async ({ page }) => {
  await openViewer(page)
  await enableNebulae(page)
  await selectObject(page, 'Flame Nebula and IC 434', { showSpecs: true })
  await page.locator('#nebula-toggle').click()
  const view = page.locator('#nebula-view')
  await expect(page.locator('#nebula-spectrum')).toHaveAttribute('data-composite', '')
  await cardDrawn(view)
  // Observe the actual draws so even a same-size resample after release is caught.
  const widths = await view.evaluate(async (canvas: HTMLCanvasElement) => {
    const gl = canvas.getContext('webgl2')!
    const clear = gl.clear
    const frames: number[] = []
    gl.clear = (mask) => {
      frames.push(canvas.width)
      clear.call(gl, mask)
    }
    const width = canvas.width
    try {
      canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }))
      await new Promise(requestAnimationFrame)
      await new Promise((resolve) => setTimeout(resolve, 350))
      return { frames, width }
    } finally {
      gl.clear = clear
    }
  })
  expect(widths.frames).toEqual([widths.width])
  await expect(page.locator('#nebula-spectrum')).toHaveAttribute('data-composite', '')
  await page.locator('#nebula-card').getByRole('button', { name: 'Visible light' }).click()
  await expect(view).toHaveJSProperty('width', Math.min(768, await view.evaluate((el) => Math.round(el.clientWidth * devicePixelRatio))))
})

test('draws all nebulae with a separate detail pass only in Exaggerated mode and sleeps when idle', { tag: '@mobile' }, async ({ page }, testInfo) => {
  await openViewer(page)
  await hideMilkyWay(page)
  // Refitting the home view can bring Earth's orbit (three draws) in or out of range.
  await hideEarthOrbit(page)
  await openPreferences(page)
  await page.getByRole('switch', { name: 'Motion arrows', exact: true }).uncheck()
  await openFilter(page)
  await enableNebulae(page)
  const layer = page.locator('.projected-labels')
  await expect(layer).toHaveAttribute('data-nebula-puff-count', expectedPuffs(1500))
  await zoomViewer(page, 'in')
  await gasLoaded(page)
  const withNebulae = Number(await layer.getAttribute('data-draw-calls'))
  await openFilter(page)
  await page.getByLabel('Object visibility distance', { exact: true }).fill('14')
  await expect(layer).toHaveAttribute('data-nebula-puff-count', '0')
  // No nebula is in this view, so only the layer's one composite goes, without the detail pass.
  await expect(layer).toHaveAttribute('data-draw-calls', String(withNebulae - 1))
  await page.getByLabel('Object visibility distance', { exact: true }).fill('20')
  await expect(layer).toHaveAttribute('data-draw-calls', String(withNebulae))

  await focusOrionNebula(page)
  const canvas = page.locator('#scene canvas')
  const hideOverlays = '.projected-labels, .projected-axes { visibility: hidden !important; }'
  const vividCalls = Number(await layer.getAttribute('data-draw-calls'))
  const vivid = PNG.sync.read(await canvas.screenshot({ scale: 'css', style: hideOverlays, path: testInfo.outputPath('orion-exaggerated.png') }))
  await openPreferences(page)
  await page.locator('#star-colors').getByRole('radio', { name: 'Realistic', exact: true }).check()
  await page.getByRole('button', { name: 'Preferences', exact: true }).click()
  await nextFrames(page)
  await expect(layer).toHaveAttribute('data-draw-calls', String(vividCalls - 1))
  const real = PNG.sync.read(await canvas.screenshot({ scale: 'css', style: hideOverlays, path: testInfo.outputPath('orion-real.png') }))
  const vividStats = nebulaPixels(vivid)
  const realStats = nebulaPixels(real)
  expect(vividStats.count).toBeGreaterThan(1500)
  expect(realStats.count).toBeGreaterThan(1500)
  // Realistic is a short exposure in natural colors: pink instead of orange and green, without the faint outskirts.
  expect(vividStats.filtered).toBeGreaterThan(0.4)
  expect(realStats.filtered).toBeLessThan(0.2)
  expect(realStats.count).toBeLessThan(vividStats.count * 0.8)

  const passes = Number(await layer.getAttribute('data-ordinary-layout-passes'))
  await page.waitForTimeout(500)
  expect(Number(await layer.getAttribute('data-ordinary-layout-passes'))).toBe(passes)
})

test('keeps the Orion Nebula visible with bright and constellation stars enabled', { tag: '@mobile' }, async ({ page }, testInfo) => {
  await openViewer(page)
  await hideMilkyWay(page)
  await openPreferences(page)
  await page.getByRole('switch', { name: 'Motion arrows', exact: true }).uncheck()
  await openFilter(page)
  await page.getByRole('switch', { name: 'Western constellation stars', exact: true }).check()
  await page.getByRole('switch', { name: 'Western constellation stars', exact: true }).check()
  await enableNebulae(page)
  await focusOrionNebula(page)

  const image = PNG.sync.read(await page.locator('#scene canvas').screenshot({
    scale: 'css',
    style: '.projected-labels, .projected-axes { visibility: hidden !important; }',
    path: testInfo.outputPath('orion-with-landmark-stars.png'),
  }))
  const stats = nebulaPixels(image)
  expect(stats.count).toBeGreaterThan(1500)
  expect(stats.saturation).toBeGreaterThan(0.25)
})

test('offers Info for nebulae and loads the local image only when opened', async ({ page }) => {
  const images: string[] = []
  page.on('request', (request) => { if (request.url().endsWith('.avif')) images.push(new URL(request.url()).pathname) })
  await page.goto('/')
  await expect(page.locator('#scene-status')).toBeHidden()
  await enableNebulae(page)
  await selectObject(page, 'Iris Nebula')
  await expect(page.locator('#object-info-toggle')).toBeEnabled()
  expect(images.filter((path) => path.includes('iris-nebula'))).toHaveLength(0)
  await page.locator('#object-info-toggle').click()
  const info = page.locator('#object-info')
  await expect(info.locator(':scope > p')).toContainText('Iris Nebula is a bright, flower-like reflection nebula')
  const image = info.locator('figure img')
  await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBe(600)
  expect(images.filter((path) => path.includes('iris-nebula')).length).toBeGreaterThan(0)
  await expect(info.locator('figcaption')).toContainText('CC BY 4.0')

  // A nebula with no informative photograph still has its article.
  await selectObject(page, 'vdB 156')
  await expect(info.locator(':scope > p')).toContainText('vdB 156 is a very large')
  await expect(info.locator('figure')).toHaveCount(0)
})
