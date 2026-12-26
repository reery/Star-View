import { expect, type Page } from '@playwright/test'
import type { PNG } from 'pngjs'
import type { MotionArrowSnapshot } from '../src/viewer'
import { MOTION_ARROW_HEAD_PX, MOTION_ARROW_STROKE_PX, MOTION_ARROW_TAIL_OFFSET_PX } from '../src/viewer-primitives'
import { readFileSync } from 'node:fs'
import legacyStarIds from '../src/data/legacy-star-ids.json' with { type: 'json' }

/** Objects a catalog ships: its authored rows plus the reviewed companions generation adds. */
export function shippedObjectCount(catalogId: string): number {
  return JSON.parse(readFileSync(new URL('../src/data/generated/startup-index.json', import.meta.url), 'utf8')).catalogObjectCounts[catalogId]
}

export function shippedOverlayCount(overlayId: string): number {
  return JSON.parse(readFileSync(new URL(`../src/data/generated/overlays/${overlayId}.json`, import.meta.url), 'utf8')).objects.length
}

/** A catalog's list total: its rows plus the galaxies, which load with the Galaxies switch that starts on. */
export function listedObjectCount(catalogId: string): number {
  return shippedObjectCount(catalogId) + shippedOverlayCount('galaxies')
}

const defaultCatalogIds = new Set(readFileSync(new URL('../src/data/stars.csv', import.meta.url), 'utf8').split('\n').slice(1).map((line) => line.split(',')[1]))
/** Runtime ID of a retired bright-stars record with the default catalog and the constellation overlay loaded. */
export function landmarkStarId(id: string): string {
  return defaultCatalogIds.has(id) ? id : ({ ...legacyStarIds.ids, ...legacyStarIds.sharedIds } as Record<string, string>)[id] ?? id
}

export type { MotionArrowSnapshot }

/** On a first visit the welcome appears 30 seconds after the page opens. Needs `page.clock.install()` before the page loads. */
export async function awaitWelcome(page: Page): Promise<void> {
  await expect(page.locator('#scene')).toHaveAttribute('data-ready', 'true')
  await expect(page.locator('#welcome-tile')).toBeHidden()
  // The tile pointing at Filter comes first, unless tips are off.
  const tipsOff = await page.evaluate(() => { try { return localStorage.getItem('star-view-tips') === 'off' } catch { return false } })
  if (!tipsOff) await page.locator('.tutorial-tile').getByRole('button', { name: 'Okay' }).click()
  await page.clock.fastForward(30_000)
  await expect(page.locator('#welcome-tile')).toBeVisible()
}

type Point = { x: number; y: number }
type Segment = readonly [number, number, number, number]

export async function motionArrows(page: Page): Promise<MotionArrowSnapshot[]> {
  // Arrow instances are rebuilt with each rendered frame.
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())))
  return page.locator('.projected-labels').evaluate((layer) =>
    (layer as HTMLElement & { motionArrowSnapshot(): MotionArrowSnapshot[] }).motionArrowSnapshot())
}

function segmentDistance(x: number, y: number, [startX, startY, endX, endY]: Segment): number {
  const segmentX = endX - startX
  const segmentY = endY - startY
  const lengthSquared = segmentX ** 2 + segmentY ** 2
  const along = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, ((x - startX) * segmentX + (y - startY) * segmentY) / lengthSquared))
  return Math.hypot(x - startX - segmentX * along, y - startY - segmentY * along)
}

// Shaft, then both arrowhead strokes, relative to origin (for example the canvas box).
function arrowSegments(arrow: MotionArrowSnapshot, origin: Point): Segment[] {
  const directionX = (arrow.tailX - arrow.x) / MOTION_ARROW_TAIL_OFFSET_PX
  const directionY = (arrow.tailY - arrow.y) / MOTION_ARROW_TAIL_OFFSET_PX
  const tipX = arrow.tipX - origin.x
  const tipY = arrow.tipY - origin.y
  const backX = tipX - directionX * MOTION_ARROW_HEAD_PX
  const backY = tipY - directionY * MOTION_ARROW_HEAD_PX
  const sideX = -directionY * MOTION_ARROW_HEAD_PX
  const sideY = directionX * MOTION_ARROW_HEAD_PX
  return [
    [arrow.tailX - origin.x, arrow.tailY - origin.y, tipX, tipY],
    [tipX, tipY, backX + sideX, backY + sideY],
    [tipX, tipY, backX - sideX, backY - sideY],
  ]
}

// True for points (CSS px relative to origin) that an arrow stroke or its antialiasing may touch.
export function arrowPixelMask(arrows: readonly MotionArrowSnapshot[], origin: Point, margin = 1.5) {
  const reach = MOTION_ARROW_STROKE_PX / 2 + margin
  const segments = arrows.flatMap((arrow) => arrowSegments(arrow, origin))
  return (x: number, y: number) => segments.some((segment) => segmentDistance(x, y, segment) <= reach)
}

function segmentsDistance(first: Segment, second: Segment): number {
  const [ax, ay, bx, by] = first
  const [cx, cy, dx, dy] = second
  const side = (px: number, py: number, qx: number, qy: number, rx: number, ry: number) => (qx - px) * (ry - py) - (qy - py) * (rx - px)
  if (side(ax, ay, bx, by, cx, cy) * side(ax, ay, bx, by, dx, dy) < 0 && side(cx, cy, dx, dy, ax, ay) * side(cx, cy, dx, dy, bx, by) < 0) return 0
  return Math.min(segmentDistance(ax, ay, second), segmentDistance(bx, by, second), segmentDistance(cx, cy, first), segmentDistance(dx, dy, first))
}

export function arrowIntersectsRect(arrow: MotionArrowSnapshot, rect: { x: number; y: number; width: number; height: number }, margin = 1.5) {
  const reach = MOTION_ARROW_STROKE_PX / 2 + margin
  const left = rect.x
  const right = rect.x + rect.width
  const top = rect.y
  const bottom = rect.y + rect.height
  const edges: Segment[] = [
    [left, top, right, top], [right, top, right, bottom],
    [right, bottom, left, bottom], [left, bottom, left, top],
  ]
  const inside = (x: number, y: number) => x >= left - reach && x <= right + reach && y >= top - reach && y <= bottom + reach
  return arrowSegments(arrow, { x: 0, y: 0 }).some((segment) =>
    inside(segment[0], segment[1]) || inside(segment[2], segment[3]) ||
    edges.some((edge) => segmentsDistance(segment, edge) <= reach))
}

// Arrows whose first 60 CSS px keep `gap` from other arrows, dots and canvas edges.
// Long physical vectors can continue offscreen; the local shaft is sufficient for pixel QA.
export function isolatedArrows(arrows: readonly MotionArrowSnapshot[], canvas: Point & { width: number; height: number }, gap = 4.5) {
  const origin = { x: 0, y: 0 }
  return arrows.filter((arrow) => {
    const directionX = (arrow.tailX - arrow.x) / MOTION_ARROW_TAIL_OFFSET_PX
    const directionY = (arrow.tailY - arrow.y) / MOTION_ARROW_TAIL_OFFSET_PX
    const sampleLength = Math.min(60, arrow.length)
    const shaft: Segment = [arrow.tailX, arrow.tailY, arrow.tailX + directionX * sampleLength, arrow.tailY + directionY * sampleLength]
    const sampleLeft = Math.min(shaft[0], shaft[2])
    const sampleRight = Math.max(shaft[0], shaft[2])
    const sampleTop = Math.min(shaft[1], shaft[3])
    const sampleBottom = Math.max(shaft[1], shaft[3])
    return sampleLeft > canvas.x + 8 && sampleRight < canvas.x + canvas.width - 8 &&
      sampleTop > canvas.y + 8 && sampleBottom < canvas.y + canvas.height - 8 &&
      arrows.every((other) => other === arrow || (
        segmentDistance(other.x, other.y, shaft) > MOTION_ARROW_TAIL_OFFSET_PX + gap &&
        arrowSegments(other, origin).every((segment) => segmentsDistance(segment, shaft) > gap)))
  })
}

// Samples a CSS-scale canvas screenshot along an arrow's shaft body, against the local background beside it.
export function measureArrowShaft(image: PNG, arrow: MotionArrowSnapshot, origin: Point) {
  const [shaft, ...arms] = arrowSegments(arrow, origin)
  const [tailX, tailY] = shaft!
  const directionX = (arrow.tailX - arrow.x) / MOTION_ARROW_TAIL_OFFSET_PX
  const directionY = (arrow.tailY - arrow.y) / MOTION_ARROW_TAIL_OFFSET_PX
  // Beyond this point the arrowhead strokes approach the centerline.
  const end = Math.min(arrow.length - 2.2, 60)
  const sampleTipX = tailX + directionX * end
  const sampleTipY = tailY + directionY * end
  const centerline: { along: number; value: number }[] = []
  const body: { along: number; value: number }[] = []
  const background: { along: number; value: number }[] = []
  for (let pixelY = Math.floor(Math.min(tailY, sampleTipY) - 4); pixelY <= Math.ceil(Math.max(tailY, sampleTipY) + 4); pixelY++) {
    for (let pixelX = Math.floor(Math.min(tailX, sampleTipX) - 4); pixelX <= Math.ceil(Math.max(tailX, sampleTipX) + 4); pixelX++) {
      if (pixelX < 0 || pixelY < 0 || pixelX >= image.width || pixelY >= image.height) continue
      const offsetX = pixelX + 0.5 - tailX
      const offsetY = pixelY + 0.5 - tailY
      const along = offsetX * directionX + offsetY * directionY
      const across = Math.abs(offsetY * directionX - offsetX * directionY)
      if (along < 2 || along > end) continue
      const offset = (pixelY * image.width + pixelX) * 4
      const sample = { along, value: image.data[offset]! + image.data[offset + 1]! + image.data[offset + 2]! }
      if (across <= 0.4) centerline.push(sample)
      if (across <= 2.2) body.push(sample)
      else if (across >= 2.6 && across <= 3.6 && arms.every((arm) => segmentDistance(pixelX + 0.5, pixelY + 0.5, arm) > 1.6)) background.push(sample)
    }
  }
  const contrast = ({ along, value }: { along: number; value: number }) => {
    const near = background.filter((sample) => Math.abs(sample.along - along) <= 1.5)
    return near.length === 0 ? NaN : value - near.reduce((sum, sample) => sum + sample.value, 0) / near.length
  }
  const centerContrast = centerline.map(contrast).filter(Number.isFinite)
  const peak = Math.max(...centerContrast)
  // Occluded or unresolved shafts carry no stroke information.
  if (!(peak > 60)) return { samples: 0, gaps: 0, strokeWidth: NaN }
  return {
    samples: centerContrast.length,
    gaps: centerContrast.filter((value) => value < peak / 2).length,
    strokeWidth: body.map(contrast).filter(Number.isFinite)
      .reduce((sum, value) => sum + Math.max(0, Math.min(1, value / peak)), 0) / (end - 2),
  }
}

export async function starPoint(page: Page, id: string) {
  const anchor = page.locator(`.map-anchor[data-star-id="${id}"]`)
  await expect(anchor).toBeVisible()
  // Camera changes render on the next frame; sample the updated anchor before
  // using its coordinates for screenshots or pointer input.
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())))
  return anchor.evaluate((element) => {
    const rectangle = element.getBoundingClientRect()
    return { x: rectangle.left, y: rectangle.top }
  })
}

export async function openViewer(page: Page) {
  await page.goto('/')
  await expect(page.locator('#scene')).toHaveAttribute('data-ready', 'true')
  await expect(page.locator('#scene-status')).toBeHidden()
  await expect(page.locator('#star-name')).toHaveText('Sirius')
  await page.evaluate(() => document.fonts.ready)
  await starPoint(page, 'sirius-a')
}

/** Motion arrows start off; switches them on without opening the preferences card over the scene. */
export async function showMotionArrows(page: Page) {
  await page.locator('#motion-arrows-visible').evaluate((input: HTMLInputElement) => {
    if (!input.checked) input.click()
  })
}

// The saved-views toolbar replaced the discrete zoom buttons. A wheel delta of
// about 512 matches the old button's 1.3x OrbitControls dolly step.
export async function zoomViewer(page: Page, direction: 'in' | 'out', steps = 1) {
  const canvas = page.locator('#scene canvas')
  const bounds = await canvas.boundingBox()
  if (!bounds) throw new Error('Viewer canvas is not visible.')
  const touch = await page.evaluate(() => navigator.maxTouchPoints > 0)
  if (touch) {
    const session = await page.context().newCDPSession(page)
    const centerX = bounds.x + bounds.width / 2
    const centerY = bounds.y + bounds.height * 0.6
    const touches = (spread: number) => [
      { x: centerX - spread, y: centerY, id: 0 },
      { x: centerX + spread, y: centerY, id: 1 },
    ]
    const startSpread = direction === 'in' ? 20 : 26
    const endSpread = direction === 'in' ? 26 : 20
    for (let step = 0; step < steps; step++) {
      await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: touches(startSpread) })
      await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: touches(endSpread) })
      await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    }
    await session.detach()
  } else {
    await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2)
    await page.mouse.wheel(0, (direction === 'in' ? -512 : 512) * steps)
  }
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
}

/** Stellar motion opens from the Explore menu. */
export async function openMotion(page: Page) {
  await page.locator('#discover-toggle').click()
  await page.locator('#motion-toggle').click()
}

export async function openPreferences(page: Page) {
  const button = page.getByRole('button', { name: 'Preferences', exact: true })
  if (await button.getAttribute('aria-expanded') === 'false') await button.click()
}

export async function openFilter(page: Page) {
  const button = page.getByRole('button', { name: 'Filter', exact: true })
  if (await button.getAttribute('aria-expanded') === 'false') await button.click()
}

// The selected-object card starts collapsed; its header centre can hit component buttons.
export async function openSpecs(page: Page) {
  if (!await page.locator('#object-specs').isVisible()) await page.locator('#object-specs-toggle').click()
  await expect(page.locator('#object-specs')).toBeVisible()
}

const CATALOG_STOPS = ['nearest-neighbors', 'nearest-100', 'nearest-1000'] as const
export type CatalogStop = typeof CATALOG_STOPS[number]

// The catalog slider switches on `change`; Playwright's range fill dispatches input and change.
/** Selects an object through the Objects search, closing the list unless asked to keep it open. */
export async function selectObject(page: Page, name: string, { keepListOpen = false, showSpecs = false } = {}) {
  const objects = page.getByRole('button', { name: 'Objects', exact: true })
  if (await objects.getAttribute('aria-expanded') !== 'true') await objects.click()
  await page.getByLabel('Search objects').fill(name)
  await page.getByRole('button', { name: `Select ${name}`, exact: true }).click()
  if (!keepListOpen) await objects.click()
  if (showSpecs) await openSpecs(page)
}

export async function selectCatalog(page: Page, id: CatalogStop | string) {
  const index = CATALOG_STOPS.indexOf(id as CatalogStop)
  if (index < 0) throw new Error(`Not a catalog slider stop: ${id}`)
  await openFilter(page)
  await page.getByLabel('Nearest objects', { exact: true }).fill(String(index))
}

export async function hideMilkyWay(page: Page) {
  const toggle = page.locator('#milky-way-visible')
  if (await toggle.isChecked()) await toggle.evaluate((element) => (element as HTMLInputElement).click())
  await expect(page.locator('#scene')).toHaveAttribute('data-milky-way-visible', 'false')
}

export async function hideEarthOrbit(page: Page) {
  await openPreferences(page)
  await page.getByLabel('Earth’s orbit', { exact: true }).fill('0')
  await expect(page.locator('#scene')).toHaveAttribute('data-earth-orbit-visible', 'false')
}
