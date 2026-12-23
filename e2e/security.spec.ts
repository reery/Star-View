import { expect, test } from '@playwright/test'
import { openViewer, openMotion } from './support'

test.use({ bypassCSP: false })

test('runs under the strict production content security policy without violations', async ({ page }) => {
  const violations: string[] = []
  await page.exposeFunction('reportCspViolation', (violation: string) => violations.push(violation))
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (event) => {
      (window as unknown as { reportCspViolation(value: string): void }).reportCspViolation(`${event.violatedDirective} ${event.blockedURI}`)
    })
  })
  await openViewer(page)
  const policy = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content')
  expect(policy).toContain("style-src 'self';")
  expect(policy).toContain("require-trusted-types-for 'script'")
  await page.locator('#object-specs-toggle').click()
  await page.locator('#mass-toggle').click()
  await expect(page.locator('#mass-card')).toBeVisible()
  await page.locator('#mass-close').click()
  await openMotion(page)
  await expect(page.locator('.time-markers i').last()).toHaveCSS('left', /px$/)
  await page.getByRole('button', { name: 'Objects', exact: true }).click()
  await page.getByLabel('Search objects').fill('Sun')
  await page.getByRole('button', { name: 'Select Sun', exact: true }).click()
  await page.locator('#object-system-toggle').click()
  await page.locator('.planet-row[data-planet-id="saturn"]').click()
  await expect(page.locator('#planet-globe')).toHaveAttribute('data-texture-ready', 'true')
  expect(violations).toEqual([])
})

test('starts the cloud worker under the production content security policy', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('star-view-saved-filter', JSON.stringify({
    version: 1, catalogId: 'nearest-5000', showAlwaysBright: false, showWesternConstellationStars: true, showNakedEyeStars: true, showNotableDistantStars: true,
    filterCategories: ['interstellar_medium'], filterSubtypes: ['sun', 'star', 'molecular_cloud'], magnitudeLimit: 30, hideFainterObjects: false, objectDistanceLimitLy: null,
  })))
  const worker = page.waitForEvent('worker')
  await page.goto('/')
  expect((await worker).url()).toContain('cloud-cells.worker')
  await expect(page.locator('#scene')).toHaveAttribute('data-ready', 'true', { timeout: 30_000 })
})
