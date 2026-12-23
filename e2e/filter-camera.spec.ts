import { expect, test, type Page } from '@playwright/test'
import type { ViewerViewState } from '../src/viewer'
import { openFilter, openViewer, zoomViewer } from './support'

async function cameraState(page: Page): Promise<ViewerViewState> {
  await expect(page.locator('#scene-status')).toBeHidden()
  await expect(page.locator('#scene')).toHaveAttribute('data-ready', 'true')
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
  // Use the app's saved-view serialization to inspect the actual camera without a test hook.
  return page.evaluate(() => {
    const input = document.querySelector<HTMLInputElement>('#save-view-name')!
    input.value = 'Camera regression'
    document.querySelector<HTMLFormElement>('#save-view-form')!.requestSubmit()
    const saved = JSON.parse(localStorage.getItem('star-view-saved-views')!)
    return saved[0].settings.viewState
  })
}

function expectCamera(actual: ViewerViewState, expected: ViewerViewState) {
  for (const key of ['position', 'target'] as const) {
    actual[key].forEach((value, axis) => expect(value, `${key}[${axis}]`).toBeCloseTo(expected[key][axis]!, 8))
  }
  expect(actual.observerRollRadians).toBeCloseTo(expected.observerRollRadians, 8)
  expect(actual.observerZoom).toBe(expected.observerZoom)
}

for (const name of ['paint', 'preferences', 'filter', 'top-lists'] as const) {
  test(`locking the ${name} card moves the view center left without moving the camera`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await openViewer(page)
    if (name === 'paint' || name === 'top-lists') {
      await page.locator('#discover-toggle').click()
      await page.locator(`#${name}-toggle`).click()
    } else await page.locator(`#${name}-toggle`).click()
    await expect(page.locator(`#${name}-panel`)).toBeVisible()
    const labels = () => page.evaluate(async () => {
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
      return Object.fromEntries([...document.querySelectorAll<HTMLElement>('.star-label')]
        .filter((label) => label.checkVisibility() && label.textContent)
        .map((label) => [label.textContent, label.getBoundingClientRect().x]))
    })
    const medianShift = (from: Record<string, number>, to: Record<string, number>) => {
      const shifts = Object.keys(from).filter((key) => key in to).map((key) => to[key]! - from[key]!).sort((a, b) => a - b)
      expect(shifts.length).toBeGreaterThan(2)
      return shifts[shifts.length >> 1]!
    }
    const before = await labels()
    const camera = await cameraState(page)
    await page.locator(`#${name}-lock`).click()
    await expect.poll(async () => medianShift(before, await labels())).toBeLessThan(-20)
    expectCamera(await cameraState(page), camera)
    await page.locator(`#${name}-lock`).click()
    await expect.poll(async () => Math.abs(medianShift(before, await labels()))).toBeLessThan(2)
  })
}

test('text along the bottom hides while a card covers it @mobile', async ({ page }) => {
  await openViewer(page)
  const caption = page.locator('.visibility-observer')
  await expect(caption).toBeVisible()
  for (const name of ['filter', 'objects', 'preferences', 'info']) {
    await page.locator(`#${name}-toggle`).click()
    await expect(caption, name).toBeHidden()
    await page.locator(`#${name}-close`).click()
    await expect(caption, name).toBeVisible()
  }
})

test('selecting an object in Top lists locks the card', async ({ page }) => {
  await openViewer(page)
  await page.locator('#discover-toggle').click()
  await page.locator('#top-lists-toggle').click()
  const lock = page.locator('#top-lists-lock')
  await expect(lock).toHaveAttribute('aria-pressed', 'false')
  for (const row of [0, 1]) {
    await page.locator('.top-list-select').nth(row).click()
    await expect(lock).toHaveAttribute('aria-pressed', 'true')
  }
})

for (const mode of ['overview', 'manual', 'observer'] as const) {
  test(`filter changes preserve the ${mode} camera @mobile`, async ({ page }) => {
    await openViewer(page)
    if (mode === 'manual') {
      await page.locator('#front-view').evaluate((button: HTMLButtonElement) => button.click())
      await zoomViewer(page, 'in')
    } else if (mode === 'observer') {
      await page.locator('#observer-view').click()
      await page.locator('#observer-roll-counterclockwise').click()
      await zoomViewer(page, 'in')
    }
    const initial = await cameraState(page)
    expect(initial.home).toBe(mode === 'overview')
    await openFilter(page)

    const changes: [string, () => Promise<unknown>][] = [
      ['distance limit', () => page.locator('#object-distance-limit').fill('8')],
      ['magnitude limit', () => page.locator('#magnitude-limit').fill('4')],
      ['subtype', async () => {
        // Keyboard input also reaches controls behind the floating observer card on mobile.
        await page.locator('.filter-dropdown summary').press('Space')
        const subtype = page.locator('input[data-filter-key="brown_dwarf"]')
        await expect(subtype).toBeChecked()
        await subtype.press('Space')
        await expect(subtype).not.toBeChecked()
        await page.locator('.filter-dropdown summary').press('Space')
      }],
      ['catalog', () => page.locator('#catalog-range').fill('1')],
      ['constellation stars on', () => page.locator('#show-western-constellation-stars').check()],
      ['constellation stars off', () => page.locator('#show-western-constellation-stars').uncheck()],
      // Turning a category off disables its tile, including the catalog controls above.
      ['category off', () => page.locator('#category-compact_objects').uncheck()],
      ['category on', () => page.locator('#category-compact_objects').check()],
      ['show all in category', () => page.locator('[data-enable-category="stellar_remnants"]').click()],
      ['overlay on', () => page.locator('#category-interstellar_medium').check()],
      ['overlay off', () => page.locator('#category-interstellar_medium').uncheck()],
      ['reset filters', () => page.locator('#filter-reset').click()],
    ]
    for (const [name, change] of changes) {
      await test.step(name, async () => {
        await change()
        expectCamera(await cameraState(page), initial)
      })
    }
  })
}
