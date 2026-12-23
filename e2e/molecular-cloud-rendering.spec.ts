import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, test } from '@playwright/test'
import { build } from 'vite'
import { PNG } from 'pngjs'
import { parseStarCatalog, type Star } from '../src/catalog'
import { sampleCloud } from '../src/cloud-extent'
import { galacticToWorld, type StarColorMode } from '../src/astronomy'
import type { CloudRenderOptions, ViewerRenderOptions } from './fixtures/molecular-cloud-rendering'

const cloud = JSON.parse(readFileSync(new URL('../src/data/overlays/molecular-clouds/objects.json', import.meta.url), 'utf8')).objects
  .find((row: { id: string }) => row.id === 'cahlon-cloud-22')
let fixtureScript: string
const fixtureAssets = new Map<string, Buffer>()
const sun = parseStarCatalog(readFileSync(new URL('../src/data/stars.csv', import.meta.url), 'utf8')).find((star) => star.id === 'sun')!
const landmarks = parseStarCatalog(readFileSync(new URL('../catalog-work/bright-stars/retired-catalog/stars.csv', import.meta.url), 'utf8'))
const nebulae: Star[] = JSON.parse(readFileSync(new URL('../src/data/overlays/nebulae/objects.json', import.meta.url), 'utf8')).objects
const clouds: Star[] = JSON.parse(readFileSync(new URL('../src/data/overlays/molecular-clouds/objects.json', import.meta.url), 'utf8')).objects

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.route('**/__cloud-rendering', (route) => route.fulfill({
    contentType: 'text/html', body: '<meta name="viewport" content="width=device-width, initial-scale=1"><script type="module" src="/__cloud-rendering.js"></script>',
  }))
  await page.route('**/__cloud-rendering.js', (route) => route.fulfill({ contentType: 'text/javascript', body: fixtureScript }))
  // The cells of the simulated nebulae.
  await page.route('**/*.webp', (route) => {
    const body = fixtureAssets.get(new URL(route.request().url()).pathname.split('/').at(-1)!)
    return body ? route.fulfill({ contentType: 'image/webp', body }) : route.abort()
  })
  await page.route('**/*.worker*.js', (route) => {
    const body = fixtureAssets.get(new URL(route.request().url()).pathname.split('/').at(-1)!)
    return body ? route.fulfill({ contentType: 'text/javascript', body }) : route.abort()
  })
  await page.goto('/__cloud-rendering')
  await page.waitForFunction(() => 'renderCloud' in window)
})

test.beforeAll(async () => {
  const result = await build({
    configFile: false, logLevel: 'error',
    build: {
      write: false, minify: false,
      lib: { entry: fileURLToPath(new URL('./fixtures/molecular-cloud-rendering.ts', import.meta.url)), formats: ['es'] },
      rollupOptions: { output: { inlineDynamicImports: true } },
    },
  })
  const output = Array.isArray(result) ? result[0] : result
  if (!output || !('output' in output)) throw new Error('Expected a cloud-rendering fixture bundle.')
  const bundle = output.output.find((output) => output.type === 'chunk')
  if (!bundle || bundle.type !== 'chunk') throw new Error('Missing cloud-rendering fixture bundle.')
  fixtureScript = bundle.code
  for (const asset of output.output) if (asset.type === 'asset') fixtureAssets.set(asset.fileName.split('/').at(-1)!, Buffer.from(asset.source))
})

test('dense clouds darken the sky and gently dim overlapping catalog sources', async ({ page }) => {
  // Compiles its shaders for each of some hundred pictures.
  test.slow()
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()) })
  const render = (options: Omit<CloudRenderOptions, 'cloud'>) => page.evaluate((input) =>
    (window as unknown as { renderCloud(options: CloudRenderOptions): Promise<number[]> }).renderCloud(input), { ...options, cloud })

  for (const mode of ['real', 'exaggerated'] as const) {
    const empty = await render({ samples: 0, mode })
    const diffuse = await render({ samples: 1, mode })
    const dense = await render({ samples: 16, mode })
    const densest = await render({ samples: 64, mode })
    expect(diffuse[0]).toBeLessThan(empty[0]!)
    expect(dense[0]).toBeLessThan(diffuse[0]! - 50)
    expect(densest[0]).toBeLessThan(dense[0]!)
    // The highlight of a selected cloud is faint.
    expect(Math.abs((await render({ samples: 16, mode, selected: true }))[0]! - dense[0]!)).toBeLessThan(5)
    const reduced = await render({ samples: 16, mode, powerSaving: true })
    expect(Math.abs(reduced[0]! - dense[0]!)).toBeLessThan(15)

    const black = await render({ samples: 64, mode, blackSky: true })
    // Only a trace of scattered light.
    expect(Math.max(...black.slice(0, 3))).toBeLessThan(5)
    expect(black[3]).toBeGreaterThan(180)

    const foreground = await render({ samples: 0, mode, source: 'foreground' })
    expect(await render({ samples: 64, mode, source: 'foreground' })).toEqual(foreground)
    for (const source of ['halo', 'nebula'] as const) {
      for (const sourceBrightness of [1, 0.02]) {
        const options = { mode, source, sourceBrightness, sourceDepth: 'foreground' as const, blackSky: true }
        const clear = await render({ ...options, samples: 0 })
        const behind = await render({ ...options, samples: 64 })
        // The light adds to the trace that the dust behind it scatters.
        for (let channel = 0; channel < 3; channel++) {
          expect(behind[channel]).toBeGreaterThanOrEqual(clear[channel]!)
          expect(behind[channel]).toBeLessThan(clear[channel]! + 5)
        }
      }
    }

    for (const source of ['background', 'halo', 'nebula'] as const) {
      for (const sourceBrightness of [1, 0.02]) {
        const options = { mode, source, sourceBrightness, blackSky: true }
        const clear = await render({ ...options, samples: 0 })
        const obscured = await render({ ...options, samples: 16 })
        const dense = await render({ ...options, samples: 64 })
        // Additive light joins the trace that the dust scatters. Only the source's own light is dimmed.
        const [trace, denseTrace] = source === 'background' ? [[0, 0, 0], [0, 0, 0]]
          : [await render({ samples: 16, mode, blackSky: true }), await render({ samples: 64, mode, blackSky: true })]
        for (let channel = 0; channel < 3; channel++) {
          const own = obscured[channel]! - trace![channel]!, denseOwn = dense[channel]! - denseTrace![channel]!
          expect(own).toBeLessThan(clear[channel]! * 0.95)
          expect(denseOwn).toBeLessThanOrEqual(own)
          // The 30% cap can round down to the adjacent framebuffer byte, of the sum and of the trace.
          expect(denseOwn).toBeGreaterThanOrEqual(Math.floor(clear[channel]! * 0.7) - 1)
        }
        expect(Math.abs((await render({ ...options, samples: 16, selected: true }))[0]! - obscured[0]!)).toBeLessThan(5)
        const reduced = await render({ ...options, samples: 16, powerSaving: true })
        // Longer steps through the dust keep its visible attenuation within two percent.
        expect(Math.abs(reduced[0]! - obscured[0]!)).toBeLessThan(clear[0]! * 0.02 + 1)
        expect(await render({ ...options, samples: 64, cloudOffsetPc: 10 })).toEqual(clear)
      }
    }
  }
  expect(errors).toEqual([])
})

function regionLight(image: PNG, point: { x: number; y: number }, radius: number) {
  let light = 0
  for (let y = Math.max(0, Math.floor(point.y - radius)); y < Math.min(image.height, point.y + radius); y++) {
    for (let x = Math.max(0, Math.floor(point.x - radius)); x < Math.min(image.width, point.x + radius); x++) {
      if (Math.hypot(x - point.x, y - point.y) > radius) continue
      const offset = (y * image.width + x) * 4
      light += image.data[offset]! + image.data[offset + 1]! + image.data[offset + 2]!
    }
  }
  return light
}

test('respects foreground and background star depth through the actual dense Taurus cloud samples', { tag: '@mobile' }, async ({ page }, testInfo) => {
  const puffs = sampleCloud(cloud)
  // Choose the densest source-backed sightline, rather than stacking artificial
  // samples at one position or assuming a catalog star lies behind the cloud.
  let bestPoint = 0
  let bestDensity = 0
  for (let candidate = 0; candidate < puffs.count; candidate++) {
    const offset = candidate * 3
    const direction = Array.from(puffs.centers.slice(offset, offset + 3))
    const length = Math.hypot(...direction)
    const [dx, dy, dz] = direction.map((value) => value / length) as [number, number, number]
    let density = 0
    for (let index = 0; index < puffs.count; index++) {
      const x = puffs.centers[index * 3]!
      const y = puffs.centers[index * 3 + 1]!
      const z = puffs.centers[index * 3 + 2]!
      const depth = x * dx + y * dy + z * dz
      const r2 = Math.max(0, x * x + y * y + z * z - depth * depth) / puffs.shapes[index * 2]! ** 2
      if (r2 < 1) density += puffs.shapes[index * 2 + 1]! * (1 - r2) ** 1.65
    }
    if (density > bestDensity) { bestDensity = density; bestPoint = candidate }
  }
  const source: Star = {
    ...landmarks.find((star) => star.id === 'bright-alnilam')!,
    id: 'taurus-background-star',
    x_pc: puffs.centers[bestPoint * 3]! * 2,
    y_pc: -puffs.centers[bestPoint * 3 + 2]! * 2,
    z_pc: puffs.centers[bestPoint * 3 + 1]! * 2,
    absolute_mag: -5,
  }
  for (const mode of ['real', 'exaggerated'] as const) {
    for (const powerSaving of [false, true]) {
      const render = (showClouds: boolean) => page.evaluate((input) =>
        (window as unknown as { renderViewer(options: ViewerRenderOptions): Promise<Record<string, { x: number; y: number }>> }).renderViewer(input),
      { stars: [sun, source, cloud], targetId: source.id, observerView: true, mode, showClouds, powerSaving } satisfies ViewerRenderOptions)
      const points = await render(false)
      const capture = async (dust: string) => PNG.sync.read(await page.locator('div canvas').screenshot({
        scale: 'css', path: testInfo.outputPath(`taurus-${mode}-${powerSaving ? 'reduced' : 'full'}-${dust}.png`),
      }))
      const clear = await capture('clear')
      await render(true)
      const dusty = await capture('dusty')
      const ratio = regionLight(dusty, points[source.id]!, 12) / regionLight(clear, points[source.id]!, 12)
      expect(ratio).toBeLessThan(0.9)
      expect(ratio).toBeGreaterThan(0.7)
    }
  }

  const foreground: Star = {
    ...source, id: 'taurus-foreground-star',
    x_pc: source.x_pc / 4, y_pc: source.y_pc / 4, z_pc: source.z_pc / 4,
  }
  for (const mode of ['real', 'exaggerated'] as const) {
    for (const observerView of [false, true]) {
      const render = (showClouds: boolean) => page.evaluate((input) =>
        (window as unknown as { renderViewer(options: ViewerRenderOptions): Promise<Record<string, { x: number; y: number }>> }).renderViewer(input),
      { stars: [sun, foreground, cloud], targetId: foreground.id, observerView, mode, showClouds } satisfies ViewerRenderOptions)
      const points = await render(false)
      const capture = async (dust: string) => PNG.sync.read(await page.locator('div canvas').screenshot({
        scale: 'css', path: testInfo.outputPath(`taurus-foreground-${mode}-${observerView ? 'sky' : 'map'}-${dust}.png`),
      }))
      const clear = await capture('clear')
      await render(true)
      const dusty = await capture('dusty')
      // Include the complete stellar halo, beyond the depth-writing core. The
      // intermediate color capture may round up; no channel may become dimmer.
      const point = points[foreground.id]!
      let maxDimming = 0
      for (let y = Math.floor(point.y - 40); y < point.y + 40; y++) {
        for (let x = Math.floor(point.x - 40); x < point.x + 40; x++) {
          if (Math.hypot(x - point.x, y - point.y) > 40) continue
          const offset = (y * clear.width + x) * 4
          for (let channel = 0; channel < 3; channel++) {
            maxDimming = Math.max(maxDimming, clear.data[offset + channel]! - dusty.data[offset + channel]!)
          }
        }
      }
      expect(maxDimming).toBe(0)
    }
  }
})

for (const observerView of [false, true]) test(`keeps Orion emission and belt stars visible with its molecular clouds ${observerView ? 'in Observer view' : 'on the map'}`, { tag: '@mobile' }, async ({ page }, testInfo) => {
  const stars = [sun, ...landmarks.filter((star) => star.constellation === 'Orion'), ...nebulae, ...clouds]
  const render = (options: Omit<ViewerRenderOptions, 'stars' | 'targetId'>) => page.evaluate((input) =>
    (window as unknown as { renderViewer(options: ViewerRenderOptions): Promise<Record<string, { x: number; y: number }>> }).renderViewer(input),
  { ...options, stars, targetId: 'orion-nebula' })
  const screenshot = (name: string) => page.locator('div canvas').screenshot({
    scale: 'css', style: '.projected-labels, .projected-axes { visibility: hidden !important; }', path: testInfo.outputPath(name),
  }).then((buffer) => PNG.sync.read(buffer))
  for (const mode of ['real', 'exaggerated'] as const) {
    const points = await render({ mode, observerView, showClouds: false })
    const clear = await screenshot(`orion-${observerView ? 'sky' : 'map'}-${mode}-clear.png`)
    await render({ mode, observerView, showClouds: true })
    const dusty = await screenshot(`orion-${observerView ? 'sky' : 'map'}-${mode}.png`)
    const nebulaLight = regionLight(dusty, points['orion-nebula']!, 18)
    expect(nebulaLight).toBeGreaterThan(2500)
    // Dense dust may visibly attenuate emitting gas and stars, but its
    // capped absorption must preserve at least 70% of their displayed light.
    expect(nebulaLight).toBeGreaterThan(regionLight(clear, points['orion-nebula']!, 18) * 0.7)
    for (const id of ['bright-mintaka', 'bright-alnitak', 'bright-alnilam']) {
      const light = regionLight(dusty, points[id]!, 24)
      expect(light).toBeGreaterThan(1000)
      expect(light).toBeGreaterThan(regionLight(clear, points[id]!, 24) * 0.7)
    }
  }
})

test('shows Orion in other wavelength bands: glowing dust, clearing dust and vanishing starlight', async ({ page }, testInfo) => {
  const stars = [sun, ...landmarks.filter((star) => star.constellation === 'Orion'), ...nebulae, ...clouds]
  const images: Record<string, PNG> = {}
  let points: Record<string, { x: number; y: number }> = {}
  for (const wavelengthBand of ['visible', 'x-ray', 'near-infrared', 'far-infrared'] as const) {
    points = await page.evaluate((input) =>
      (window as unknown as { renderViewer(options: ViewerRenderOptions): Promise<Record<string, { x: number; y: number }>> }).renderViewer(input),
    { stars, targetId: 'orion-nebula', observerView: false, mode: 'real', showClouds: true, wavelengthBand } satisfies ViewerRenderOptions)
    images[wavelengthBand] = PNG.sync.read(await page.locator('div canvas').screenshot({
      scale: 'css', style: '.projected-labels, .projected-axes { visibility: hidden !important; }', path: testInfo.outputPath(`orion-${wavelengthBand}.png`),
    }))
  }
  const total = (image: PNG) => regionLight(image, { x: image.width / 2, y: image.height / 2 }, Math.hypot(image.width, image.height))
  // Cold dust in the Orion clouds glows in the far infrared.
  expect(total(images['far-infrared']!)).toBeGreaterThan(total(images.visible!) * 1.5)
  // Hot belt stars keep shining in the near infrared but leave the X-ray sky, as does the H II region's light.
  for (const id of ['bright-mintaka', 'bright-alnitak', 'bright-alnilam']) {
    expect(regionLight(images['near-infrared']!, points[id]!, 24)).toBeGreaterThan(1000)
    expect(regionLight(images['x-ray']!, points[id]!, 24)).toBeLessThan(regionLight(images.visible!, points[id]!, 24) * 0.2)
  }
  expect(regionLight(images['x-ray']!, points['orion-nebula']!, 18)).toBeLessThan(regionLight(images.visible!, points['orion-nebula']!, 18) * 0.5)
})

test('uses apparent brightness once in both views while retaining map zoom restraint', async ({ page }, testInfo) => {
  const landmark = landmarks.find((star) => star.id === 'bright-alnilam')!
  const lights: number[][] = []
  for (const [distance, magnitude] of [[20, 2], [600, 2], [600, 6]] as const) {
    const star: Star = {
      ...landmark, id: 'equal-brightness-source', x_pc: -distance, y_pc: 0, z_pc: 0,
      absolute_mag: magnitude - 5 * (Math.log10(distance) - 1),
    }
    const modeLights: number[] = []
    for (const observerView of [false, true]) {
      // Keep the camera at the Sun with the same direction and no overview
      // dimming. The map's minimum orbit radius is 0.08 pc.
      const points = await page.evaluate((input) =>
        (window as unknown as { renderViewer(options: ViewerRenderOptions): Promise<Record<string, { x: number; y: number }>> }).renderViewer(input),
      { stars: [sun, star], targetId: star.id, observerView, orbitDistancePc: 0.08, mode: 'real', showClouds: false } satisfies ViewerRenderOptions)
      const image = PNG.sync.read(await page.locator('div canvas').screenshot({
        scale: 'css', path: testInfo.outputPath(`star-${distance}pc-mag${magnitude}-${observerView ? 'observer' : 'map'}.png`),
      }))
      modeLights.push(regionLight(image, points[star.id]!, 40))
    }
    lights.push(modeLights)
  }
  const [near, distant, faint] = lights as [number[], number[], number[]]
  // Equal apparent magnitudes must render equally, even at different distances.
  expect(distant[0]! / near[0]!).toBeGreaterThan(0.98)
  expect(distant[0]! / near[0]!).toBeLessThan(1.02)
  expect(distant[1]! / near[1]!).toBeGreaterThan(0.98)
  expect(distant[1]! / near[1]!).toBeLessThan(1.02)
  expect(distant[0]! / distant[1]!).toBeGreaterThan(0.98)
  expect(distant[0]! / distant[1]!).toBeLessThan(1.02)
  expect(distant[1]!).toBeGreaterThan(3000)
  expect(faint[0]!).toBeLessThan(distant[0]! * 0.5)
  expect(faint[1]!).toBeLessThan(distant[1]! * 0.5)

  const star: Star = { ...landmark, id: 'overview-source', x_pc: -600, y_pc: 0, z_pc: 0,
    absolute_mag: 2 - 5 * (Math.log10(600) - 1) }
  const points = await page.evaluate((input) =>
    (window as unknown as { renderViewer(options: ViewerRenderOptions): Promise<Record<string, { x: number; y: number }>> }).renderViewer(input),
  { stars: [sun, star], targetId: star.id, observerView: false, targetDistancePc: 1200, hideSun: true,
    mode: 'real', showClouds: false } satisfies ViewerRenderOptions)
  const overview = PNG.sync.read(await page.locator('div canvas').screenshot({
    scale: 'css', path: testInfo.outputPath('star-map-zoomed-out.png'),
  }))
  expect(regionLight(overview, points[star.id]!, 40)).toBeLessThan(distant[0]! * 0.5)
})

test('keeps selected point objects clear at close and overview zoom and restores their normal appearance', { tag: '@mobile' }, async ({ page }, testInfo) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  const dwarf: Star = { ...sun, id: 'faint-dwarf', name: 'Faint dwarf', x_pc: -10,
    temperature_k: 2930, spectral_type: 'M5.5Ve', absolute_mag: 15.5 }
  const select = (id: string | null) => page.evaluate((id) =>
    (window as unknown as { selectViewer(id: string | null): Promise<void> }).selectViewer(id), id)
  const capture = async (name: string) => PNG.sync.read(await page.locator('div canvas').screenshot({
    scale: 'css', style: '.projected-labels, .projected-axes { visibility: hidden !important; }',
    path: testInfo.outputPath(`${name}.png`),
  }))
  for (const mode of ['real', 'exaggerated'] as const) {
    for (const target of [sun, dwarf]) {
      for (const distance of [20, 2000]) {
        const name = `selected-${target.id}-${mode}-${distance}pc`
        const points = await page.evaluate((options) =>
          (window as unknown as { renderViewer(options: ViewerRenderOptions): Promise<Record<string, { x: number; y: number }>> }).renderViewer(options),
        { stars: [sun, dwarf], targetId: target.id, selectedId: target.id, cameraOffsetPc: [0, 0, distance],
          observerView: false, mode, showClouds: false } satisfies ViewerRenderOptions)
        await select(null)
        const normal = regionLight(await capture(`${name}-normal`), points[target.id]!, 40)
        await select(target.id)
        const selected = await capture(name)
        const selectedLight = regionLight(selected, points[target.id]!, 40)
        expect(selectedLight).toBeGreaterThan(20_000)
        expect(selectedLight).toBeGreaterThan(normal * 2)
        await select(null)
        const restored = regionLight(await capture(`${name}-restored`), points[target.id]!, 40)
        expect(restored).toBe(normal)
      }
    }
  }
  expect(errors).toEqual([])
})

test('highlights a selected faint star in Observer view without retaining the highlight after deselection', async ({ page }, testInfo) => {
  const faint: Star = { ...sun, id: 'faint-observer-source', name: 'Faint source', x_pc: -10, absolute_mag: 15.5 }
  const points = await page.evaluate((options) =>
    (window as unknown as { renderViewer(options: ViewerRenderOptions): Promise<Record<string, { x: number; y: number }>> }).renderViewer(options),
  { stars: [sun, faint], targetId: faint.id, observerView: true, mode: 'real', showClouds: false } satisfies ViewerRenderOptions)
  const capture = async (name: string) => regionLight(PNG.sync.read(await page.locator('div canvas').screenshot({
    scale: 'css', style: '.projected-labels, .projected-axes { visibility: hidden !important; }',
    path: testInfo.outputPath(`${name}.png`),
  })), points[faint.id]!, 40)
  const normal = await capture('observer-faint-normal')
  await page.evaluate((id) => (window as unknown as { selectViewer(id: string | null): Promise<void> }).selectViewer(id), faint.id)
  const selected = await capture('observer-faint-selected')
  expect(selected).toBeGreaterThan(20_000)
  expect(selected).toBeGreaterThan(normal * 2)
  await page.evaluate(() => (window as unknown as { selectViewer(id: string | null): Promise<void> }).selectViewer(null))
  expect(await capture('observer-faint-restored')).toBe(normal)
})

test('matches Earth-chart brightness for Heka A and the Orion belt from the Sun in both views', async ({ page }, testInfo) => {
  const components: Star[] = JSON.parse(readFileSync(new URL('../src/data/stellar-companions.json', import.meta.url), 'utf8')).stars
  const ids = ['hip-26207', 'bright-alnitak', 'bright-mintaka', 'bright-alnilam']
  const stars = [sun, ...components.filter((star) => ids.includes(star.id)),
    { ...landmarks.find((star) => star.id === 'bright-alnilam')!, apparent_mag: 1.69 }]
  for (const mode of ['real', 'exaggerated'] as const) {
    for (const observerView of [false, true]) {
      const points = await page.evaluate((input) =>
        (window as unknown as { renderViewer(options: ViewerRenderOptions): Promise<Record<string, { x: number; y: number }>> }).renderViewer(input),
      { stars, targetId: 'bright-alnilam', observerView, mode, showClouds: false } satisfies ViewerRenderOptions)
      const view = PNG.sync.read(await page.locator('div canvas').screenshot({
        scale: 'css', path: testInfo.outputPath(`orion-components-${observerView ? 'observer' : 'map'}-${mode}.png`),
      }))
      await page.evaluate(({ stars, points, mode }) =>
        (window as unknown as { renderEarthChart(stars: Star[], points: Record<string, { x: number; y: number }>, mode: StarColorMode): void })
          .renderEarthChart(stars, points, mode), { stars, points, mode })
      const chart = PNG.sync.read(await page.locator('#earth-chart').screenshot({
        scale: 'css', path: testInfo.outputPath(`orion-components-earth-chart-${observerView ? 'observer' : 'map'}-${mode}.png`),
      }))
      for (const id of ids) {
        const viewLight = regionLight(view, points[id]!, 40)
        const chartLight = regionLight(chart, points[id]!, 40)
        expect(viewLight, id).toBeGreaterThan(1000)
        expect(viewLight / chartLight, id).toBeGreaterThan(0.95)
        expect(viewLight / chartLight, id).toBeLessThan(1.05)
      }
    }
  }
})

test('lets Barnard’s Loop show through the transparent outskirts of Orion', async ({ page }, testInfo) => {
  const orion = nebulae.find((star) => star.id === 'orion-nebula')!
  const loop = nebulae.find((star) => star.id === 'barnards-loop')!
  // Hold the camera fixed when Orion is absent by targeting a faint point at its center.
  const target = { ...sun, id: 'target', type: 'star' as const, absolute_mag: 40,
    x_pc: orion.x_pc, y_pc: orion.y_pc, z_pc: orion.z_pc }
  const render = async (stars: Star[], name: string) => {
    await page.evaluate((input) =>
      (window as unknown as { renderViewer(options: ViewerRenderOptions): Promise<unknown> }).renderViewer(input),
    { stars: [sun, target, ...stars], targetId: target.id, cameraOffsetPc: [-14.7, -9.3, -3.45],
      mode: 'exaggerated', observerView: false, showClouds: false } satisfies ViewerRenderOptions)
    return PNG.sync.read(await page.locator('div canvas').screenshot({
      scale: 'css', style: '.projected-labels, .projected-axes { visibility: hidden !important; }',
      path: testInfo.outputPath(name + '.png'),
    })).data
  }
  const background = await render([loop], 'loop')
  const foreground = await render([orion], 'orion')
  const both = await render([loop, orion], 'overlap')
  // Dust can darken the Loop. A transparent gas sample must never brighten it.
  let excess = 0
  for (let i = 0; i < both.length; i += 4) {
    if (foreground[i]! + foreground[i + 1]! + foreground[i + 2]! <= 1) {
      excess = Math.max(excess, both[i]! - background[i]!)
    }
  }
  expect(excess).toBeLessThanOrEqual(3)
})

test('keeps foreground stars visible through the projected Orion core', { tag: '@mobile' }, async ({ page }, testInfo) => {
  const orion = nebulae.find((star) => star.id === 'orion-nebula')!
  // Look across the bowl. Move the same star to either side without changing its sky position.
  const render = async (offsetPc: number) => {
    const source = {
      ...landmarks.find((star) => star.id === 'bright-alnilam')!,
      x_pc: orion.x_pc + offsetPc, y_pc: orion.y_pc, z_pc: orion.z_pc,
    }
    const points = await page.evaluate((input) =>
      (window as unknown as { renderViewer(options: ViewerRenderOptions): Promise<Record<string, { x: number; y: number }>> }).renderViewer(input),
    { stars: offsetPc ? [sun, orion, source] : [sun, orion], targetId: orion.id, cameraOffsetPc: [-19, 0, 0],
      mode: 'exaggerated', starStyle: 'realistic', observerView: false, showClouds: false } satisfies ViewerRenderOptions)
    const image = PNG.sync.read(await page.locator('div canvas').screenshot({
      scale: 'css', style: '.projected-labels, .projected-axes { visibility: hidden !important; }',
      path: testInfo.outputPath(`orion-depth-${offsetPc}.png`),
    }))
    const center = points[orion.id]!
    if (!offsetPc) {
      // The bright center should retain color instead of saturating all channels together.
      const pixel = (Math.floor(center.y) * image.width + Math.floor(center.x)) * 4
      const rgb = image.data.subarray(pixel, pixel + 3)
      expect(Math.max(...rgb) - Math.min(...rgb)).toBeGreaterThan(10)
    }
    return regionLight(image, center, 4)
  }
  const gas = await render(0)
  expect(gas).toBeGreaterThan(3000)
  // In front, the star is nearly pure white. Behind, it shines through the glowing gas, but the dust dims it.
  const front = await render(-6)
  expect(front).toBeGreaterThan(gas * 1.4)
  expect(await render(6)).toBeLessThan(front * 0.9)
})

test('keeps the Flame’s dust behind foreground Orion emission', { tag: '@mobile' }, async ({ page }, testInfo) => {
  const orion = nebulae.find((star) => star.id === 'orion-nebula')!
  const flame = nebulae.find((star) => star.id === 'sh-2-277')!
  const offset = galacticToWorld(orion).sub(galacticToWorld(flame)).setLength(14)
  const render = async (stars: Star[], name: string) => {
    await page.evaluate((input) =>
      (window as unknown as { renderViewer(options: ViewerRenderOptions): Promise<unknown> }).renderViewer(input),
    { stars, targetId: orion.id, cameraOffsetPc: offset.toArray(),
      mode: 'exaggerated', observerView: false, showClouds: false } satisfies ViewerRenderOptions)
    return PNG.sync.read(await page.locator('div canvas').screenshot({
      scale: 'css', style: '.projected-labels, .projected-axes { visibility: hidden !important; }',
      path: testInfo.outputPath(name + '.png'),
    })).data
  }
  const foreground = await render([sun, orion], 'orion')
  const both = await render([sun, orion, flame], 'orion-in-front-of-flame')
  // Background emission can add red light, but its dust must not subtract Orion’s.
  let loss = 0
  let gain = 0
  for (let i = 0; i < both.length; i += 4) {
    loss = Math.max(loss, foreground[i]! - both[i]!)
    gain = Math.max(gain, both[i]! - foreground[i]!)
  }
  expect(gain).toBeGreaterThan(10)
  expect(loss).toBeLessThanOrEqual(3)
})

test('keeps NGC 2023 blue in front of the Flame dust and emission', async ({ page }) => {
  const reflection = nebulae.find((star) => star.id === 'ngc-2023')!
  const flame = nebulae.find((star) => star.id === 'sh-2-277')!
  // Look straight through the reflection at the bright Flame core.
  const offset = galacticToWorld(reflection).sub(galacticToWorld(flame)).setLength(8)
  const blueExcess = async (stars: Star[]) => {
    await page.evaluate((input) =>
      (window as unknown as { renderViewer(options: ViewerRenderOptions): Promise<unknown> }).renderViewer(input),
    { stars, targetId: reflection.id, cameraOffsetPc: offset.toArray(),
      mode: 'exaggerated', observerView: false, showClouds: false } satisfies ViewerRenderOptions)
    const image = PNG.sync.read(await page.locator('div canvas').screenshot({ scale: 'css' }))
    const { width, height, data } = image
    let excess = 0
    for (let y = -15; y <= 15; y++) {
      for (let x = -15; x <= 15; x++) {
        const i = 4 * ((Math.floor(height / 2) + y) * width + Math.floor(width / 2) + x)
        excess += data[i + 2]! - data[i]!
      }
    }
    return excess
  }
  const isolated = await blueExcess([sun, reflection])
  expect(isolated).toBeGreaterThan(0)
  expect(await blueExcess([sun, flame, reflection])).toBeGreaterThan(0.25 * isolated)
})

test('renders a continuous long-exposure nebula with a bright core and faint wings', { tag: '@mobile' }, async ({ page }, testInfo) => {
  const orion = nebulae.find((star) => star.id === 'orion-nebula')!
  const render = (powerSaving: boolean) => page.evaluate((input) =>
    (window as unknown as { renderViewer(options: ViewerRenderOptions): Promise<Record<string, { x: number; y: number }>> }).renderViewer(input),
  { stars: [sun, orion], targetId: orion.id, observerView: false, mode: 'real', showClouds: false, targetDistancePc: 11, powerSaving } satisfies ViewerRenderOptions)
  const points = await render(false)
  const canvas = page.locator('div canvas')
  const image = PNG.sync.read(await canvas.screenshot({
    scale: 'css', style: '.projected-labels, .projected-axes { visibility: hidden !important; }', path: testInfo.outputPath('orion-long-exposure.png'),
  }))
  const center = points[orion.id]!
  const scale = image.height / 900
  const innerRadius = 25 * scale
  const outerRadius = 180 * scale
  const core = regionLight(image, center, innerRadius) / (Math.PI * innerRadius ** 2)
  const wings = (regionLight(image, center, outerRadius) - regionLight(image, center, 130 * scale))
    / (Math.PI * (outerRadius ** 2 - (130 * scale) ** 2))
  expect(core).toBeGreaterThan(wings * 2)
  expect(wings).toBeGreaterThan(15)

  // Adjacent-pixel variation catches the isolated bright flecks that made
  // the old emitting volume look granular, without relying on a pixel golden.
  let variation = 0
  let light = 0
  let litCore = 0
  let corePixels = 0
  let clippedPixels = 0
  const radius = 120 * scale
  for (let y = Math.floor(center.y - radius); y < center.y + radius; y++) {
    for (let x = Math.floor(center.x - radius); x < center.x + radius; x++) {
      const distance = Math.hypot(x - center.x, y - center.y)
      if (distance > radius) continue
      const offset = (y * image.width + x) * 4
      const value = image.data[offset]! + image.data[offset + 1]! + image.data[offset + 2]!
      const next = image.data[offset + 4]! + image.data[offset + 5]! + image.data[offset + 6]!
      variation += Math.abs(next - value)
      light += value
      if (image.data[offset]! >= 250 && image.data[offset + 1]! >= 250 && image.data[offset + 2]! >= 250) clippedPixels++
      if (distance < 35 * scale) {
        corePixels++
        if (value > 45) litCore++
      }
    }
  }
  expect(variation / light).toBeLessThan(0.08)
  expect(litCore / corePixels).toBeGreaterThan(0.95)
  expect(clippedPixels / (Math.PI * radius ** 2)).toBeLessThan(0.01)

  await render(true)
  const reduced = PNG.sync.read(await canvas.screenshot({ scale: 'css' }))
  const ratio = regionLight(reduced, center, radius) / regionLight(image, center, radius)
  expect(ratio).toBeGreaterThan(0.7)
  expect(ratio).toBeLessThan(1.3)
})
