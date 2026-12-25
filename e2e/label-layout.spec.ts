import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { PNG } from 'pngjs'
import { Vector3 } from 'three'
import { galacticToWorld } from '../src/astronomy'
import { parseStarCatalog } from '../src/catalog'
import { arrowIntersectsRect, motionArrows, openFilter, openPreferences, openViewer, selectCatalog, showMotionArrows, zoomViewer } from './support'

test('refreshes the rendered distance texture when selecting a distant cluster star', { tag: '@mobile' }, async ({ page }) => {
  const textureErrors: string[] = []
  page.on('console', (message) => {
    if (/texSubImage2D|texStorage2D|GL_INVALID_VALUE/.test(message.text())) textureErrors.push(message.text())
  })
  await openViewer(page)
  await openFilter(page)
  await page.getByRole('switch', { name: 'Western constellation stars', exact: true }).check()
  await expect(page.locator('#scene-status')).toBeHidden()
  await page.getByLabel('Object visibility distance', { exact: true }).fill('22')
  await expect(page.locator('.distance-label')).toHaveText('8.57 ly')
  // Let the initial Sirius texture reach the GPU before changing its dimensions.
  await page.evaluate(() => new Promise(requestAnimationFrame))
  await page.getByRole('button', { name: 'Objects', exact: true }).click()
  await page.getByLabel('Search objects').fill('HD 93194')
  await page.getByRole('button', { name: 'Select HD 93194', exact: true }).click()
  await page.getByRole('button', { name: 'Objects', exact: true }).click()
  await page.getByRole('button', { name: 'Reset view', exact: true }).click()
  await expect(page.locator('.distance-label')).toHaveText('478.84 ly')
  await expect(page.locator('#star-distance')).toHaveText('478.84 ly')
  await openPreferences(page)
  await page.getByLabel('pc', { exact: true }).check()
  await expect(page.locator('.distance-label')).toHaveText('146.81 pc')
  await page.getByLabel('ly', { exact: true }).check()
  await page.getByRole('button', { name: 'Preferences', exact: true }).click()
  await page.getByRole('button', { name: 'Objects', exact: true }).click()
  await page.getByLabel('Search objects').fill('Sirius')
  await page.getByRole('button', { name: 'Select Sirius A', exact: true }).click()
  await expect(page.locator('.distance-label')).toHaveText('8.57 ly')
  await page.evaluate(() => new Promise(requestAnimationFrame))
  expect(textureErrors).toEqual([])
})

test('shows selected Dschubba component names from the Sun without individual visual magnitudes', async ({ page }, testInfo) => {
  await openViewer(page)
  await openFilter(page)
  await page.getByRole('switch', { name: 'Western constellation stars', exact: true }).check()
  await expect(page.locator('#scene-status')).toBeHidden()
  await page.getByLabel('Object visibility distance', { exact: true }).fill('22')
  await page.getByRole('button', { name: 'Filter', exact: true }).click()
  await page.getByRole('button', { name: 'Objects', exact: true }).click()
  await page.getByLabel('Search objects').fill('Sun')
  await page.getByRole('button', { name: 'Select Sun', exact: true }).click()
  await page.getByRole('button', { name: 'Objects', exact: true }).click()
  await page.getByRole('button', { name: 'Observe from Sun', exact: true }).click()
  await expect(page.locator('#scene')).toHaveAttribute('data-observer-view', 'true')
  await expect(page.locator('#visibility-base')).toHaveText('Sun')

  await page.getByRole('button', { name: 'Objects', exact: true }).click()
  await page.getByLabel('Search objects').fill('Dschubba')
  await page.getByRole('button', { name: 'Select Dschubba A', exact: true }).click()
  await page.getByRole('button', { name: 'Objects', exact: true }).click()

  for (const [id, name] of [['hip-78401', 'Dschubba A'], ['orb6-16003-2237-a-b-b', 'Dschubba B']] as const) {
    await page.locator(`#star-components [data-component-id="${id}"]`).click()
    await expect(page.locator('#inspector')).toHaveAttribute('data-selected-star', id)
    await page.evaluate(() => new Promise(requestAnimationFrame))
    const label = page.locator(`[data-star-id="${id}"].is-selected .star-label`)
    await expect(label).toBeVisible()
    await expect(label).toHaveText(name)
    await expect(label).toBeInViewport()
    expect(await label.evaluate((element: HTMLElement) => {
      element.style.pointerEvents = 'auto'
      const bounds = element.getBoundingClientRect()
      const hit = document.elementFromPoint(bounds.left + bounds.width / 2, bounds.top + bounds.height / 2)
      element.style.removeProperty('pointer-events')
      return hit === element
    }), `${name} is clear of control panels`).toBe(true)
    await expect(page.locator('#visibility-base')).toHaveText('Sun')
  }
  // Pull the sky down until the selected star is out of sight.
  const selectedAnchor = page.locator('[data-star-id="orb6-16003-2237-a-b-b"].is-selected')
  await expect(async () => {
    await page.mouse.move(700, 200)
    await page.mouse.down()
    await page.mouse.move(700, 600, { steps: 4 })
    await page.mouse.up()
    await expect(selectedAnchor).toHaveClass(/is-clipped/, { timeout: 500 })
  }).toPass({ timeout: 10_000 })
  await openPreferences(page)
  await page.locator('#label-limit').fill('140')
  await page.getByRole('button', { name: 'Preferences', exact: true }).click()
  const offscreenLabel = page.locator('[data-star-id="orb6-16003-2237-a-b-b"].is-clipped .star-label')
  await expect(offscreenLabel).toBeVisible()
  await page.evaluate(() => new Promise(requestAnimationFrame))
  // Preferences replaced the observer card; its indicator brings it back.
  await page.locator('#observer-active').click()
  await page.evaluate(() => new Promise(requestAnimationFrame))
  // An arrow points to the star, and the name stays at the scene edge, just above the observer card.
  await expect(selectedAnchor).toHaveAttribute('data-arrow', /left|right/)
  const card = (await page.locator('#observer-panel').boundingBox())!
  const gapAboveCard = async () => {
    const bounds = (await offscreenLabel.boundingBox())!
    return card.y - bounds.y - bounds.height
  }
  await expect.poll(gapAboveCard).toBeGreaterThan(0)
  expect(await gapAboveCard()).toBeLessThan(30)
  const steadyBounds = await offscreenLabel.boundingBox()
  for (let frame = 0; frame < 8; frame++) {
    // Queue a fresh ordinary layout without changing the camera direction.
    await page.getByRole('button', { name: 'Reset view roll', exact: true }).click()
    await page.evaluate(() => new Promise(requestAnimationFrame))
    await expect(offscreenLabel).toBeVisible()
    expect(await offscreenLabel.boundingBox(), `offscreen name jumps at frame ${frame}`).toEqual(steadyBounds)
  }
  await page.screenshot({ path: testInfo.outputPath('sun-observer-dschubba-b.png') })

  // The explicit zero-label preference still hides the selected name.
  await openPreferences(page)
  await page.locator('#label-limit').fill('0')
  await expect(page.locator('[data-star-id="orb6-16003-2237-a-b-b"] .star-label')).toBeHidden()
})

test('keeps the selected name in front even at collisions and scene edges', { tag: '@mobile' }, async ({ page }) => {
  await openViewer(page)
  await page.getByRole('button', { name: 'Objects', exact: true }).click()
  await page.getByRole('button', { name: 'Select Sun', exact: true }).click()
  await page.getByRole('button', { name: 'Objects', exact: true }).click()
  await page.getByRole('button', { name: 'Reset view', exact: true }).click()
  const label = page.locator('[data-star-id="sun"] .star-label')
  await expect(label).toBeVisible()
  await expect(label).toHaveText('Sun')
  await expect(label).toHaveCSS('font-weight', '600')
  await expect(label).toHaveCSS('text-decoration-line', 'underline')
  await expect(label).toHaveCSS('text-decoration-color', 'rgb(255, 204, 79)')
  await expect(page.locator('[data-star-id="sun"] .selection-ring')).toHaveCSS('border-top-color', 'rgb(255, 204, 79)')
  await expect.poll(() => page.locator('#inspector').evaluate((element) => element.style.getPropertyValue('--selected-star-color').replace(/\s/g, ''))).toBe('rgb(255,204,79)')
  await expect(label.locator('..')).toHaveCSS('z-index', '1')
  await label.evaluate((element) => {
    const bounds = element.getBoundingClientRect()
    const scene = document.querySelector('.scene-wrap')!
    const sceneBounds = scene.getBoundingClientRect()
    const obstacle = document.createElement('div')
    obstacle.id = 'test-label-obstacle'
    obstacle.dataset.sceneObstacle = ''
    Object.assign(obstacle.style, { position: 'absolute', left: `${bounds.left - sceneBounds.left}px`, top: `${bounds.top - sceneBounds.top}px`, width: `${bounds.width}px`, height: `${bounds.height}px`, background: 'red' })
    scene.append(obstacle)
  })
  await page.evaluate(() => new Promise(requestAnimationFrame))
  await expect(label).toBeVisible()
  expect(await label.evaluate((element) => {
    element.style.pointerEvents = 'auto'
    const bounds = element.getBoundingClientRect()
    const foreground = document.elementFromPoint(bounds.left + bounds.width / 2, bounds.top + bounds.height / 2) === element
    element.style.removeProperty('pointer-events')
    document.getElementById('test-label-obstacle')!.remove()
    return foreground
  })).toBe(true)
  const bounds = (await page.locator('#scene canvas').boundingBox())!
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height * 0.7)
  await page.mouse.down({ button: 'right' })
  await page.mouse.move(bounds.x + bounds.width * 2, bounds.y + bounds.height * 0.7, { steps: 12 })
  await page.mouse.up({ button: 'right' })
  await expect(page.locator('.map-anchor[data-star-id=\"sun\"]')).toHaveClass(/is-clipped/)
  await expect(label).toBeVisible()
  await expect(page.locator('[data-star-id="sun"] .selection-ring')).toBeHidden()
  const textBounds = (await label.boundingBox())!
  expect(textBounds.x).toBeGreaterThanOrEqual(bounds.x)
  expect(textBounds.x + textBounds.width).toBeLessThanOrEqual(bounds.x + bounds.width)
  expect(textBounds.y).toBeGreaterThanOrEqual(bounds.y)
  expect(textBounds.y + textBounds.height).toBeLessThanOrEqual(bounds.y + bounds.height)
  await page.getByRole('button', { name: 'Reset view', exact: true }).click()
  await expect(label).toBeVisible()
})

test('keeps front-camera names stable when the selected star leaves the camera view', { tag: '@mobile' }, async ({ page, isMobile }, testInfo) => {
  await openViewer(page)
  await openPreferences(page)
  await page.locator('#label-limit').fill(isMobile ? '80' : '140')
  await openFilter(page)
  await selectCatalog(page, 'nearest-1000')
  await page.getByLabel('V magnitude limit', { exact: true }).fill('25')
  await page.getByRole('button', { name: 'Objects', exact: true }).click()
  await page.getByRole('button', { name: 'Select Sun', exact: true }).evaluate((button: HTMLButtonElement) => button.click())
  await page.getByRole('button', { name: 'Objects', exact: true }).click()
  await page.getByRole('button', { name: 'Reset view', exact: true }).click()

  const foregroundName = page.locator('[data-star-id="cns5-5794"] .star-label')
  for (let click = 1; click <= 24; click++) {
    await zoomViewer(page, 'in')
    if (click < 18) continue
    await page.evaluate(() => new Promise(requestAnimationFrame))
    expect(await foregroundName.isVisible(), `front name hidden after zoom step ${click}`).toBe(true)
  }

  const canvas = page.locator('#scene canvas')
  const bounds = (await canvas.boundingBox())!
  const start = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height * 0.6 }
  const rotationDistance = isMobile ? 12 : 55
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  for (let step = 1; step <= 12; step++) {
    await page.mouse.move(start.x + rotationDistance * step / 12, start.y)
    await page.evaluate(() => new Promise(requestAnimationFrame))
    expect(await foregroundName.isVisible(), `front name hidden during rotation step ${step}`).toBe(true)
  }
  await page.mouse.up()

  const selectedAnchor = page.locator('.map-anchor[data-star-id=\"sun\"]')
  const selectedName = selectedAnchor.locator('.star-label')
  if (!await selectedAnchor.evaluate((element) => element.classList.contains('is-clipped'))) {
    await page.mouse.move(start.x, start.y)
    await page.mouse.down({ button: 'right' })
    await page.mouse.move(start.x + bounds.width * 1.5, start.y, { steps: 12 })
    await page.mouse.up({ button: 'right' })
  }
  await expect(selectedAnchor).toHaveClass(/is-clipped/)
  await expect(selectedName).toBeVisible()
  await expect(foregroundName).toBeVisible()
  const placement = await page.evaluate(() => {
    const scene = document.querySelector<HTMLElement>('.scene-wrap')!.getBoundingClientRect()
    const selected = document.querySelector<HTMLElement>('[data-star-id="sun"] .star-label')!.getBoundingClientRect()
    const foreground = document.querySelector<HTMLElement>('[data-star-id="cns5-5794"] .star-label')!.getBoundingClientRect()
    const visibleClippedOrdinary = [...document.querySelectorAll<HTMLElement>('.map-anchor.is-clipped')]
      .filter((anchor) => !anchor.classList.contains('is-selected') && anchor.querySelector<HTMLElement>('.star-label')?.checkVisibility())
      .map((anchor) => anchor.dataset.starId)
    return {
      selectedInsideScene: selected.left >= scene.left && selected.right <= scene.right && selected.top >= scene.top && selected.bottom <= scene.bottom,
      labelsOverlap: selected.left < foreground.right && selected.right > foreground.left && selected.top < foreground.bottom && selected.bottom > foreground.top,
      visibleClippedOrdinary,
    }
  })
  expect(placement).toEqual({ selectedInsideScene: true, labelsOverlap: false, visibleClippedOrdinary: [] })
  await page.screenshot({ path: testInfo.outputPath('behind-camera-labels.png'), fullPage: true })
})

test('keeps the Sirius name visible behind the Sun in the nearest-1000 view', async ({ page, isMobile }, testInfo) => {
  test.skip(isMobile, 'The supplied clear-space composition is a desktop viewport regression.')
  await openViewer(page)
  await showMotionArrows(page)
  await openPreferences(page)
  await page.locator('#label-limit').fill('140')
  await openFilter(page)
  await selectCatalog(page, 'nearest-1000')
  await page.getByLabel('V magnitude limit', { exact: true }).fill('25')
  await page.getByRole('button', { name: 'Objects', exact: true }).click()
  await page.getByRole('button', { name: 'Select Sun', exact: true }).evaluate((button: HTMLButtonElement) => button.click())
  await page.getByRole('button', { name: 'Objects', exact: true }).click()
  // The nearest-1000 home view also frames distant overlay objects; zoom in to the local composition.
  await zoomViewer(page, 'in', 4)

  const canvas = page.locator('#scene canvas')
  const bounds = (await canvas.boundingBox())!
  const start = { x: bounds.x + bounds.width * 0.45, y: bounds.y + bounds.height * 0.58 }
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(start.x - 100, start.y, { steps: 8 })
  await page.mouse.up()

  const siriusAnchor = page.locator('.map-anchor[data-star-id=\"sirius-a\"]')
  const siriusName = siriusAnchor.locator('.star-label')
  await expect(siriusAnchor).toBeVisible()
  await expect(siriusName).toBeVisible()
  await expect.poll(async () => (await motionArrows(page)).some((arrow) => arrow.id === 'sirius-a')).toBe(true)

  const rotationStart = { x: start.x - 100, y: start.y }
  await page.mouse.move(rotationStart.x, rotationStart.y)
  await page.mouse.down()
  for (let step = 1; step <= 10; step++) {
    await page.mouse.move(rotationStart.x - step * 2, rotationStart.y - step)
    await page.evaluate(() => new Promise(requestAnimationFrame))
    expect(await siriusName.isVisible(), `Sirius name hidden during rotation step ${step}`).toBe(true)
    const arrow = (await motionArrows(page)).find((candidate) => candidate.id === 'sirius-a')!
    expect(arrowIntersectsRect(arrow, (await siriusName.boundingBox())!), `Sirius name overlaps its arrow during rotation step ${step}`).toBe(false)
  }
  await page.mouse.up()
  await page.screenshot({ path: testInfo.outputPath('sun-sirius-label.png'), fullPage: true })
})

test('keeps star names steady and the distance centered behind only the selected name during rotation', { tag: '@mobile' }, async ({ page }) => {
  await openViewer(page)
  await expect(page.locator('.distance-label').locator('..')).toHaveCSS('z-index', '0')
  const bounds = (await page.locator('#scene canvas').boundingBox())!
  await page.mouse.move(bounds.x + bounds.width * 0.4, bounds.y + bounds.height * 0.7)
  await page.mouse.down()
  for (let step = 0; step <= 12; step++) {
    await page.mouse.move(bounds.x + bounds.width * 0.4 + step * 8, bounds.y + bounds.height * 0.7 - step * 3)
    const labels = await page.evaluate(async () => {
      await new Promise(requestAnimationFrame)
      const endpoints = ['sun', 'sirius-a'].map((id) => document.querySelector<HTMLElement>(`[data-star-id="${id}"]`)!.getBoundingClientRect())
      return [...document.querySelectorAll<HTMLElement>('.star-label, .distance-label')]
        .filter((label) => label.checkVisibility())
        .map((label) => {
          const text = label.getBoundingClientRect()
          const anchor = label.parentElement!.getBoundingClientRect()
          const distance = label.matches('.distance-label')
          const midpointOffset = distance ? Math.hypot(
            text.left + text.width / 2 - (endpoints[0]!.left + endpoints[1]!.left) / 2,
            text.top + text.height / 2 - (endpoints[0]!.top + endpoints[1]!.top) / 2,
          ) : 0
          const placement = Math.abs(text.left - anchor.right - 22) < 1 ? 'right'
            : Math.abs(text.right - anchor.left + 22) < 1 ? 'left'
              : Math.abs(text.top - anchor.bottom - 22) < 1 ? 'below'
                : Math.abs(text.bottom - anchor.top + 22) < 1 ? 'above'
                  : 'foreground'
          return { distance, midpointOffset, placement }
        })
    })
    expect(labels.length).toBeGreaterThan(0)
    expect(labels.some((label) => label.distance)).toBe(true)
    for (const label of labels) {
      if (label.distance) expect(label.midpointOffset).toBeLessThan(1)
      else expect(['right', 'left', 'below', 'above', 'foreground']).toContain(label.placement)
    }
  }
  await page.mouse.up()
})

test('centers the distance label on the midpoint of the Sun line', async ({ page }) => {
  await openViewer(page)
  await page.getByRole('button', { name: 'Objects', exact: true }).click()
  await page.getByRole('button', { name: 'Select Sirius A', exact: true }).click()
  const labelOffset = () => page.evaluate(async () => {
    await new Promise(requestAnimationFrame)
    const point = (id: string) => document.querySelector<HTMLElement>(`[data-star-id="${id}"]`)?.getBoundingClientRect()
    const sun = point('sun')
    const sirius = point('sirius-a')
    const label = document.querySelector<HTMLElement>('.distance-label')!.getBoundingClientRect()
    if (!sun || !sirius) return Infinity
    return Math.hypot(label.left + label.width / 2 - (sun.left + sirius.left) / 2, label.top + label.height / 2 - (sun.top + sirius.top) / 2)
  })
  expect(await labelOffset(), 'distance label center to line midpoint').toBeLessThan(1)
})

test('leaves out the distance label where it would cover the path’s ends', { tag: '@mobile' }, async ({ page }, testInfo) => {
  // Halos are drawn only by Exaggerated stars; the default Realistic style has none.
  await page.addInitScript(() => localStorage.setItem('star-view-star-style', 'exaggerated'))
  await openViewer(page)
  await page.getByRole('button', { name: 'Saved views', exact: true }).click()
  await page.getByRole('searchbox', { name: 'View name' }).fill('Depth test')
  await page.getByRole('button', { name: 'Save current view', exact: true }).click()
  const stars = parseStarCatalog(readFileSync('src/data/stars.csv', 'utf8'))
  const sun = galacticToWorld(stars.find((star) => star.id === 'sun')!)
  const sirius = galacticToWorld(stars.find((star) => star.id === 'sirius-a')!)
  const midpoint = sun.clone().lerp(sirius, 0.5)
  const direction = sirius.clone().sub(sun).normalize()
  const side = new Vector3().crossVectors(new Vector3(0, 1, 0), direction).normalize()
  const viewport = (await page.locator('#scene canvas').boundingBox())!
  const focalLength = viewport.height / (2 * Math.tan(22 * Math.PI / 180))
  // Seen almost end on, both cores would lie under the label, but far enough apart to sample independently.
  const sideOffset = 24 * 36 / (focalLength * sun.distanceTo(sirius))
  const views = [-1, 1].map((sign) => ({
    name: sign < 0 ? 'Sun foreground' : 'Sirius foreground',
    position: midpoint.clone().addScaledVector(direction, sign * 6).addScaledVector(side, sideOffset).toArray(),
    target: midpoint.toArray(),
  }))
  await page.evaluate((views) => {
    const template = JSON.parse(localStorage.getItem('star-view-saved-views')!)[0]
    localStorage.setItem('star-view-saved-views', JSON.stringify(views.map((view, index) => ({
      ...template, id: `depth-${index}`, name: view.name,
      settings: {
        ...template.settings, earthOrbitMode: 'off', milkyWayVisible: false,
        motionArrowsVisible: false, gridVisible: false,
        viewState: { position: view.position, target: view.target, home: false, observerRollRadians: 0 },
      },
    }))))
  }, views)
  await openViewer(page)
  await page.addStyleTag({ content: '.star-label { visibility: hidden; } .selection-ring { display: none !important; }' })
  for (const view of views) {
    const toggle = page.getByRole('button', { name: 'Saved views', exact: true })
    if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.click()
    await page.getByRole('row', { name: `Saved view ${view.name}`, exact: true }).click()
    await page.getByRole('menuitem', { name: `Load '${view.name}'`, exact: true }).click()
    await expect(page.locator('#saved-views-status')).toHaveText(`Loaded “${view.name}”`)
    if (await toggle.getAttribute('aria-expanded') === 'true') await toggle.click()
    await page.evaluate(() => new Promise(requestAnimationFrame))
    const positions = await page.evaluate(() => Object.fromEntries(['sun', 'sirius-a'].map((id) => {
      const point = document.querySelector<HTMLElement>(`[data-star-id="${id}"]`)!.getBoundingClientRect()
      return [id, { x: point.left, y: point.top }]
    })))
    await expect(page.locator('.distance-label')).toBeHidden()
    const png = PNG.sync.read(await page.screenshot({ scale: 'css', path: testInfo.outputPath(`${view.name}.png`) }))
    const blueAtCore = (id: string) => {
      const point = positions[id]!
      let blue = 0
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const offset = ((Math.round(point.y) + dy) * png.width + Math.round(point.x) + dx) * 4
        blue = Math.max(blue, png.data[offset + 2]!)
      }
      return blue
    }
    for (const id of ['sun', 'sirius-a']) expect(blueAtCore(id), `${id} is not covered`).toBeGreaterThan(210)
  }
})
