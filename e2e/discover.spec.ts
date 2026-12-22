import { expect, test, type Page } from '@playwright/test'
import { openSpecs, openViewer } from './support'

async function openDiscoverCard(page: Page, mobile: boolean, name: string) {
  const discover = page.getByRole('button', { name: 'Explore', exact: true })
  if (mobile) await discover.tap()
  else await discover.hover()
  await page.getByRole('button', { name, exact: true }).click()
}

async function openConstellations(page: Page, mobile: boolean) {
  await openDiscoverCard(page, mobile, 'Constellations')
  await expect(page.locator('#discover-constellation-chart > svg')).toBeVisible()
}

test('Explore maximizes only height and magnifies the constellation overview @mobile', async ({ page, isMobile }, testInfo) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await openViewer(page)
  await openConstellations(page, isMobile)
  const panel = page.locator('#constellations-panel')
  // The card opens maximized; restore the compact card before measuring it.
  await page.getByRole('button', { name: 'Minimize constellations card height', exact: true }).click()
  const initial = (await panel.boundingBox())!
  const chartFits = () => page.locator('#discover-constellation-chart').evaluate((chart) => {
    const detail = document.getElementById('constellations-detail')!.getBoundingClientRect()
    const frame = chart.getBoundingClientRect()
    return frame.top >= detail.top && frame.bottom <= detail.bottom + 1
      && Math.abs(frame.width - detail.width) <= 1
  })
  await expect.poll(chartFits).toBe(true)
  await panel.screenshot({ path: testInfo.outputPath('constellations-compact.png') })
  if (!isMobile) {
    expect(initial.width).toBe(560)
    await page.setViewportSize({ width: 1440, height: 640 })
    await expect.poll(chartFits).toBe(true)
    await page.setViewportSize({ width: 1440, height: 900 })
    await expect.poll(chartFits).toBe(true)
  }
  const navigation = (await page.locator('#constellations-terms').boundingBox())!
  if (!isMobile) {
    expect(navigation.width).toBeLessThan(160)
    const wrapped = await page.locator('#constellations-terms button').evaluateAll((buttons) => buttons.filter((button) => {
      const range = document.createRange()
      range.selectNodeContents(button)
      return range.getBoundingClientRect().height > parseFloat(getComputedStyle(button).lineHeight) + 1
    }).map((button) => button.textContent))
    expect(wrapped).toEqual([])
  }
  await page.getByRole('button', { name: 'Maximize constellations card height', exact: true }).click()
  const minimize = page.getByRole('button', { name: 'Minimize constellations card height', exact: true })
  await expect(minimize).toBeVisible()
  const expanded = (await panel.boundingBox())!
  expect(expanded.height).toBeGreaterThan(initial.height)
  expect(expanded.width).toBeCloseTo(initial.width)
  expect(expanded.x).toBeCloseTo(initial.x)
  expect(expanded.y).toBeGreaterThanOrEqual(0)
  if (!isMobile) {
    const stats = (await page.locator('#discover-constellation-visible-months-value').boundingBox())!
    expect(stats.y + stats.height).toBeLessThan(expanded.y + expanded.height)
  }
  const diagram = page.locator('#discover-constellation-chart > svg')
  const lineLength = () => diagram.locator('.constellation-line').first().evaluate((node) => {
    const line = node as SVGLineElement
    return Math.hypot(line.x2.baseVal.value - line.x1.baseVal.value, line.y2.baseVal.value - line.y1.baseVal.value)
  })
  const overviewLength = await lineLength()
  const magnifier = page.getByRole('button', { name: 'Magnify constellation', exact: true })
  await magnifier.click()
  await expect(magnifier).toHaveAttribute('aria-pressed', 'true')
  expect(await lineLength()).toBeCloseTo(overviewLength * 1.75)
  await expect(diagram.locator('.constellation-neighbor')).toHaveCount(0)
  await magnifier.click()
  await expect(magnifier).toHaveAttribute('aria-pressed', 'false')
  expect(await lineLength()).toBeCloseTo(overviewLength)
  await panel.screenshot({ path: testInfo.outputPath('constellations-maximized.png') })
  await minimize.click()
  await expect(page.getByRole('button', { name: 'Maximize constellations card height', exact: true })).toBeVisible()
  expect((await panel.boundingBox())!.height).toBeCloseTo(initial.height)
  await expect.poll(chartFits).toBe(true)
  expect(errors).toEqual([])
})

test('Explore cards open with their default layouts until a choice is saved @mobile', async ({ page, isMobile }, testInfo) => {
  await openViewer(page)
  const dock = page.locator('#control-dock')
  const constellations = page.locator('#constellations-panel')
  await expect(dock).toHaveAttribute('data-graphs-compact', '')
  await expect(constellations).toHaveClass(/is-maximized/)
  await expect(page.locator('#graphs-sidebar')).toHaveAttribute('aria-expanded', 'false')
  await expect(page.locator('#top-lists-sidebar')).toHaveAttribute('aria-expanded', 'false')
  await expect(page.locator('#constellations-sidebar')).toHaveAttribute('aria-expanded', 'true')
  for (const [name, card] of [['Graphs', 'graphs'], ['Top lists', 'top-lists'], ['Constellations', 'constellations']] as const) {
    await page.mouse.move(5, 5)
    await openDiscoverCard(page, isMobile, name)
    await expect(page.locator(`#${card}-panel`)).toBeVisible()
    if (card === 'graphs' && !isMobile) expect((await page.locator('#graphs-panel').boundingBox())!.width).toBe(440)
    await page.locator(`#${card}-panel`).screenshot({ path: testInfo.outputPath(`${card}-default.png`) })
  }

  await page.evaluate(() => {
    for (const key of ['graphs-compact', 'graphs-sidebar-collapsed', 'top-lists-sidebar-collapsed', 'constellations-maximized']) localStorage.setItem(`star-view-${key}`, 'false')
  })
  await page.reload()
  await expect(page.locator('#scene')).toHaveAttribute('data-ready', 'true')
  await expect(dock).not.toHaveAttribute('data-graphs-compact', '')
  await expect(constellations).not.toHaveClass(/is-maximized/)
  await expect(page.locator('#graphs-sidebar')).toHaveAttribute('aria-expanded', 'true')
  await expect(page.locator('#top-lists-sidebar')).toHaveAttribute('aria-expanded', 'true')
})

test('Explore toggles its flyout on repeated touch taps @mobile', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Touch flyout')
  await openViewer(page)
  const discover = page.locator('#discover-toggle')
  const option = page.locator('#constellations-toggle')
  await discover.tap()
  await expect(option).toBeVisible()
  await discover.tap()
  await expect(option).toBeHidden()
  // Choosing a card retracts the flyout; the next tap reopens it.
  await discover.tap()
  await option.tap()
  await expect(page.locator('#constellations-panel')).toBeVisible()
  await expect(option).toBeHidden()
  await discover.tap()
  await expect(option).toBeVisible()
  await discover.tap()
  await expect(option).toBeHidden()
})

test('Explore browses all constellations with shared charts and selection @mobile', async ({ page, isMobile }, testInfo) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  const charts: string[] = []
  page.on('request', (request) => {
    if (/\/(?:canis-major|orion|ursa-major)-[^/]+\.js/.test(request.url())) charts.push(request.url())
  })
  await openViewer(page)
  expect(charts).toHaveLength(0)
  const discover = page.locator('#discover-toggle')
  await expect(discover).toBeEnabled()
  const discoverBox = (await discover.boundingBox())!
  const motionBox = (await page.locator('#filter-toggle').boundingBox())!
  expect(discoverBox.y + discoverBox.height).toBeLessThan(motionBox.y)
  if (!isMobile) {
    await discover.focus()
    await discover.press('Enter')
    await expect(page.locator('#constellations-panel')).toBeHidden()
    await discover.press('Tab')
    await expect(page.locator('#top-lists-toggle')).toBeFocused()
    await page.locator('#top-lists-toggle').evaluate((button) => button.blur())
    await page.mouse.move(5, 5)
  }
  await openConstellations(page, isMobile)
  await expect(page.locator('#constellations-terms button')).toHaveCount(88)
  await expect(page.locator('#discover-constellation-heading')).toHaveText('Canis Major')
  await expect(page.locator('#star-name')).toHaveText('Sirius')
  const optionBox = (await page.locator('#constellations-toggle').boundingBox())!
  expect(optionBox.x + optionBox.width).toBeLessThanOrEqual(discoverBox.x)
  const search = page.getByRole('searchbox', { name: 'Search constellations' })
  await search.fill('Orion')
  await expect(page.locator('#constellations-terms button')).toHaveCount(1)
  await expect(page.locator('#discover-constellation-chart > svg')).toHaveAttribute('aria-label', 'Orion')
  await expect(page.locator('#star-name')).toHaveText('Sirius')
  await search.fill('no matching constellation')
  await expect(page.locator('#constellations-empty')).toBeVisible()
  await expect(page.locator('#constellations-detail')).toBeHidden()
  await search.fill('Ursa')
  await expect(page.locator('#constellations-terms button')).toHaveCount(2)
  await page.locator('#constellations-terms').getByRole('button', { name: 'Ursa Minor', exact: true }).click()
  await expect(page.locator('#discover-constellation-chart > svg')).toHaveAttribute('aria-label', 'Ursa Minor')
  await page.locator('#discover-constellation-latitude').selectOption('-30')
  await expect.poll(() => page.evaluate(() => localStorage.getItem('star-view-constellation-latitude'))).toBe('-30')
  await page.locator('#discover-constellation-heading').scrollIntoViewIfNeeded()
  await page.locator('#constellations-panel').screenshot({ path: testInfo.outputPath('constellations-browser.png') })
  const bounds = (await page.locator('#constellations-panel').boundingBox())!
  expect(bounds.x).toBeGreaterThanOrEqual(0)
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(page.viewportSize()!.width)
  await page.locator('#discover-constellation-chart .constellation-star').first().click()
  await expect(page.locator('#star-name')).not.toHaveText('Sirius')
  await expect(page.locator('#constellations-panel')).toBeVisible()
  await page.locator('#constellations-close').click()
  await expect(page.locator('#constellations-panel')).toBeHidden()
  await expect(page.locator('#discover-toggle')).toBeFocused()
  expect(errors).toEqual([])
})

test('Explore and an object constellation card keep independent charts and unique IDs', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Side by side desktop cards')
  await openViewer(page)
  await openSpecs(page)
  await page.locator('#constellation-toggle').click()
  await expect(page.locator('#constellation-chart > svg')).toBeVisible()
  await openConstellations(page, false)
  await page.getByRole('searchbox', { name: 'Search constellations' }).fill('Orion')
  await expect(page.locator('#discover-constellation-chart > svg')).toHaveAttribute('aria-label', 'Orion')
  await expect(page.locator('#constellation-heading')).toHaveText('Canis Major')
  await page.locator('#constellation-magnify').click()
  await expect(page.locator('#constellation-magnify')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('#discover-constellation-chart > svg')).toHaveAttribute('aria-label', 'Orion')
  const duplicates = await page.evaluate(() => {
    const ids = [...document.querySelectorAll('[id]')].map((element) => element.id)
    return ids.filter((id, index) => ids.indexOf(id) !== index)
  })
  expect(duplicates).toEqual([])
  await page.locator('#constellations-close').click()
  await openConstellations(page, false)
  await expect(page.locator('#discover-constellation-heading')).toHaveText('Orion')
})

test('Explore recovers from a failed chart and ignores an obsolete chart request', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Network lifecycle coverage')
  await openViewer(page)
  await openConstellations(page, false)
  const search = page.getByRole('searchbox', { name: 'Search constellations' })
  await page.route(/\/orion-[^/]+\.js$/, (route) => route.abort())
  await search.fill('Orion')
  await expect(page.locator('#constellations-detail [role="alert"]')).toBeVisible()
  await search.fill('Canis Major')
  await expect(page.locator('#constellations-detail [role="alert"]')).toHaveCount(0)
  await expect(page.locator('#discover-constellation-chart > svg')).toHaveAttribute('aria-label', 'Canis Major')
  let release!: () => void
  const pending = new Promise<void>((resolve) => { release = resolve })
  await page.route(/\/ursa-major-[^/]+\.js$/, async (route) => { await pending; await route.continue() })
  await search.fill('Ursa Major')
  await expect(page.locator('#constellations-detail')).toHaveAttribute('aria-busy', 'true')
  await search.fill('Canis Major')
  release()
  await expect(page.locator('#constellations-detail')).not.toHaveAttribute('aria-busy')
  await expect(page.locator('#discover-constellation-chart > svg')).toHaveAttribute('aria-label', 'Canis Major')
})

test.describe('Parallax under the production security policy', () => {
  test.use({ bypassCSP: false })

  test('a second press on the same spot stops the trip around the Sun @mobile', async ({ page, isMobile }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await openViewer(page)
    await openDiscoverCard(page, isMobile, 'Insights')
    await page.getByRole('menuitem', { name: 'Parallax' }).click()
    const card = page.locator('#insights-parallax'), orbit = card.getByRole('button', { name: 'Go around the Sun' })
    await expect(page.locator('.parallax-sky')).toContainText('Jump: 761 mas')
    await expect(page.locator('#scene-status')).toBeHidden()
    await orbit.scrollIntoViewIfNeeded()
    const box = (await orbit.boundingBox())!, x = box.x + box.width * 0.85, y = box.y + box.height / 2
    await page.mouse.click(x, y)
    await expect(card.getByRole('button', { name: 'Stop', exact: true })).toBeVisible()
    await page.mouse.click(x, y, { delay: 90 })
    await expect(orbit).toBeVisible()
    // So does a press on the sky.
    await page.mouse.click(x, y)
    await expect(card.getByRole('button', { name: 'Stop', exact: true })).toBeVisible()
    await page.mouse.click(120, isMobile ? 330 : 300)
    await expect(orbit).toBeVisible()
  })

  test('Parallax moves the real sky, measures a star on it and gives the map back @mobile', async ({ page, isMobile }) => {
    const errors: string[] = []
    page.on('console', (message) => { if (message.text().includes('Content Security Policy')) errors.push(message.text()) })
    await openViewer(page)
    const scene = page.locator('#scene'), panel = page.locator('#insights-panel'), card = page.locator('#insights-parallax')
    await openDiscoverCard(page, isMobile, 'Insights')
    await page.getByRole('menuitem', { name: 'Parallax' }).click()
    // The lesson looks out from the Sun, with the star's real jump on the sky.
    await expect(page.locator('.parallax-sky')).toContainText('Jump: 761 mas')
    await expect(page.locator('.parallax-sky')).toContainText('The real jump, seen by Gaia')
    // Touching the map keeps the lesson open.
    await page.mouse.click(120, isMobile ? 330 : 300)
    await expect(panel).toBeVisible()
    await expect(page.locator('#scene-status')).toBeHidden()
    await expect(scene).toHaveAttribute('data-observer-view', 'true')
    const x = async () => (await page.locator('.map-anchor.is-selected').boundingBox())!.x
    await expect(page.locator('.map-anchor.is-selected')).toBeVisible()
    // With reduced motion there is no trip to play.
    await expect(card.getByRole('button', { name: 'Go around the Sun' })).toBeHidden()
    const start = await x()
    await card.getByRole('button', { name: 'Half a year later' }).click()
    await expect.poll(async () => start - await x()).toBeGreaterThan(100)
    // The slider reaches the end of the year and stays there.
    const months = card.getByRole('slider', { name: 'Earth’s trip around the Sun' })
    await months.press('End')
    await expect(months).toHaveValue('12')
    await expect(months).toHaveAttribute('aria-valuetext', '12 months')

    // The frame can be moved off whatever it covers.
    const frame = page.getByRole('button', { name: 'Move the telescope frame' })
    const before = (await frame.boundingBox())!
    await frame.focus()
    for (let press = 0; press < 3; press++) await page.keyboard.press('ArrowUp')
    await expect.poll(async () => before.y - (await frame.boundingBox())!.y).toBe(48)

    await card.getByRole('button', { name: 'Measure', exact: true }).click()
    await card.getByRole('button', { name: 'Take two photos, half a year apart' }).click()
    const first = page.getByRole('slider', { name: 'First measuring line' }), second = page.getByRole('slider', { name: 'Second measuring line' })
    await expect(first).toBeVisible()
    // The lines' values are percentages of the star's whole jump, so the two images stand at -50 and 50.
    for (const [line, key, goal] of [[first, 'ArrowRight', -50], [second, 'ArrowLeft', 50]] as const) {
      await line.focus()
      for (let press = 0; press < 150 && Math.abs(Number(await line.getAttribute('aria-valuenow')) - goal) > 0; press++) await page.keyboard.press(key)
    }
    await card.getByRole('button', { name: 'Check my answer' }).click()
    await expect(card).toContainText('You measured the distance to a star')
    await expect(card).toContainText('The catalog says 8.6 light-years')
    await expect(card).toContainText(/3,262 ÷ 3[78]\d = 8\.[4-7] light-years/)
    await card.getByRole('button', { name: 'From outside' }).click()
    await expect(page.locator('.parallax-sky')).toContainText('Your answer')
    await expect(scene).toHaveAttribute('data-observer-view', 'false')
    // The photos can be taken and measured from outside too.
    await card.getByRole('button', { name: 'Take new photos' }).click()
    await expect(first).toBeVisible()
    await expect(page.locator('.parallax-frame')).toBeVisible()
    await first.press('Shift+ArrowRight')
    const placed = await first.getAttribute('aria-valuenow')

    await card.getByRole('button', { name: 'What is a mas?' }).click()
    await expect(card).toContainText('1 mas is a person on the Moon')
    await expect(card).toContainText('the Golden Gate Bridge')
    await expect(page.locator('.parallax-sky')).toBeHidden()
    // Reading on does not lose the measurement.
    await card.getByRole('button', { name: 'Measure', exact: true }).click()
    await expect(first).toBeVisible()
    await expect(first).toHaveAttribute('aria-valuenow', placed!)
    await expect(card).toContainText('Now measure the jump')
    await card.getByRole('button', { name: 'What is a mas?' }).click()
    expect(await card.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true)
    await card.getByRole('button', { name: 'How can anyone measure that?' }).click()
    await expect(card).toContainText('a coin on the Moon')
    await expect(card).toContainText('Apart, and both places are clear')
    for (const [topic, text] of [['Backdrop', 'What you would measure'], ['Other ways', '2.8 million light-years away'], ['What’s next', 'New Horizons']] as const) {
      await card.getByRole('button', { name: topic }).click()
      await expect(card).toContainText(text)
    }
    // The pages stay in reach however far the card is scrolled.
    await card.evaluate((element) => { element.scrollTop = element.scrollHeight })
    await expect(card.getByRole('button', { name: 'Move', exact: true })).toBeInViewport()

    // Minimizing gives the map back and leaves the insight active; closing ends it.
    await card.getByRole('button', { name: 'Move', exact: true }).click()
    await expect(scene).toHaveAttribute('data-observer-view', 'true')
    await panel.getByRole('button', { name: 'Minimize Parallax card' }).click()
    await expect(scene).toHaveAttribute('data-observer-view', 'false')
    await page.getByRole('button', { name: 'Parallax active' }).click()
    await expect(scene).toHaveAttribute('data-observer-view', 'true')
    await panel.getByRole('button', { name: 'Close Parallax card' }).click()
    await expect(page.locator('#insights-active')).toBeHidden()
    await expect(page.locator('#scene-status')).toBeHidden()
    await expect(scene).not.toHaveAttribute('data-observer-view', 'true')
    await expect(page.locator('#star-name')).toHaveText('Sirius')
    expect(errors).toEqual([])
  })
})
