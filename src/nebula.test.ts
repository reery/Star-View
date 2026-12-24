import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { PerspectiveCamera, Vector3 } from 'three'
import manifestRaw from './data/overlays/nebulae/manifest.json?raw'
import payloadRaw from './data/overlays/nebulae/objects.json?raw'
import compactPayloadRaw from './data/overlays/compact-remnants/objects.json?raw'
import objectLinks from './data/object-links.json'
import compactInfo from './data/compact-object-info.json'
import { equatorialToGalacticPc, type Star } from './catalog-model'
import { galacticToWorld, LIGHT_YEARS_PER_PARSEC, starDisplayColor } from './astronomy'
import { decodeNebulaMask, parseNebulaOverlayManifest, parseNebulaOverlayPayload } from './nebula-overlay-model'
import { detailPuffCount, nebulaBasis, packNebulaInstances, puffSource, seededRandom } from './nebula-layer'
import { createNebulaLayer, generateNebulaPuffs, nebulaExposure, nebulaPuffSource } from './nebula-map'
import far from './data/nebula-far/far.json'
import { hasNebulaVolume, nebulaFrame } from './nebula-volume'
import { nebulaObjects } from './nebula-objects'
import { nebulaReferenceInBand, shownInBand, WAVELENGTH_BANDS } from './wavelength-vision'

const stellarOutflows = [
  'ring-nebula', 'twin-jet-nebula', 'red-rectangle-nebula', 'cats-eye-nebula', 'egg-nebula',
  'wr-104-pinwheel', 'ant-nebula', 'crescent-nebula', 'ngc-2392', 'butterfly-nebula',
  'calabash-nebula', 'homunculus-nebula', 'hourglass-nebula', 'thors-helmet',
  'm1-67', 'stingray-nebula', 'v838-monocerotis-light-echo', 'pistol-nebula',
]
const manifest = parseNebulaOverlayManifest(manifestRaw)
const nebulae = parseNebulaOverlayPayload(JSON.parse(payloadRaw), manifest)
const byId = (id: string) => nebulae.find((nebula) => nebula.id === id)!
const sun = new Vector3()

// Each puff's offsets (pc) along the line of sight, major and minor axes. The nebula moves to 1 pc along its line of sight,
// which keeps its shape, so the float32 centers keep the offsets precise.
function localOffsets(star: Star, generate: (near: Star) => { count: number; centers: Float32Array }): [number, number, number][] {
  const scale = 1 / Math.hypot(star.x_pc, star.y_pc, star.z_pc)
  const near = { ...star, x_pc: star.x_pc * scale, y_pc: star.y_pc * scale, z_pc: star.z_pc * scale }
  const center = galacticToWorld(near)
  const { lineOfSight, major, minor } = nebulaBasis(center, sun, star.nebula!.shape.position_angle_deg)
  const { count, centers } = generate(near)
  const offset = new Vector3()
  return Array.from({ length: count }, (_, index): [number, number, number] => {
    offset.fromArray(centers, index * 3).sub(center)
    return [offset.dot(lineOfSight), offset.dot(major), offset.dot(minor)]
  })
}

function payloadWith(change: (object: Record<string, any>) => void) {
  const payload = JSON.parse(payloadRaw)
  change(payload.objects[1])
  return payload
}

describe('nebula overlay data', () => {
  it('validates the bundled showcase and census records', () => {
    expect(nebulae.slice(0, 2).map((nebula) => [nebula.id, nebula.type])).toEqual([
      ['pleiades-nebula', 'reflection_nebula'],
      ['orion-nebula', 'hii_region'],
    ])
    expect(nebulae).toHaveLength(156)
    expect(manifest.counts).toEqual({ reflection_nebula: 65, hii_region: 43, planetary_nebula: 28, supernova_remnant: 20 })
    expect(byId('sh-2-216').type).toBe('planetary_nebula')
  })

  it('links illuminating stars to records of their catalogs', () => {
    const catalogIds = (catalog: string) => new Set(readFileSync(new URL(`./data/catalogs/${catalog}/stars.csv`, import.meta.url), 'utf8')
      .split('\n').slice(1).map((line) => line.split(',')[1]))
    const links = nebulae.flatMap((nebula) => nebula.nebula!.illuminating_star_links ?? [])
    expect(links.length).toBeGreaterThan(30)
    for (const link of links) expect(catalogIds(link.catalog).has(link.id), `${link.name} in ${link.catalog}`).toBe(true)
    expect(byId('pleiades-nebula').nebula!.illuminating_star_links!.map((link) => link.name)).toEqual(['Merope', 'Alcyone', 'Electra', 'Maia'])
    expect(() => parseNebulaOverlayPayload(payloadWith((object) => { object.nebula.illuminating_star_links = [{ catalog: 'naked-eye-stars', id: 'hip-1', name: 'Not in the text' }] }), manifest)).toThrow(/row/)
  })

  it('draws Barnard’s Loop as an H-alpha shell at the center of its bubble', () => {
    const loop = byId('barnards-loop')
    expect(loop).toMatchObject({ type: 'hii_region', constellation: 'Orion' })
    expect(loop.nebula).toMatchObject({ distance_pc: 354, distance_error_pc: null, angular_size_arcmin: [1200, 1200] })
    expect(loop.nebula!.shape.kind).toBe('shell')
    expect(loop.nebula!.shape.mask).toBeDefined()
  })

  it('keeps every census nebula within 1 sigma of 2000 ly and at least 5 arcmin across', () => {
    const cutoffPc = 2000 / LIGHT_YEARS_PER_PARSEC
    // Showcases, the remnants of supernovae with recorded dates, the most important far nebulae and landmark H II regions lie beyond the census.
    const showcases = [...stellarOutflows, 'cone-nebula', 'elephants-trunk-nebula', 'bubble-nebula', 'cats-paw-nebula', 'lobster-nebula', 'ngc-3603-nebula', 'southern-ring-nebula', 'owl-nebula', 'little-dumbbell-nebula', 'saturn-nebula',
      'southern-crab-nebula', 'sher-25-nebula', 'orion-nebula', 'crab-nebula', 'rcw-86', 'rx-j1713-3946', 'sn-1006', 'pa-30', 'tychos-supernova-remnant',
      'keplers-supernova-remnant', 'cassiopeia-a', 'sn-1987a', 'lagoon-nebula', 'trifid-nebula', 'eagle-nebula', 'omega-nebula',
      'rosette-nebula', 'carina-nebula', 'north-america-nebula', 'veil-nebula', 'tarantula-nebula', 'simeis-147', 'ic-443', 'puppis-a', 'w44',
      'g1-9p0-3', 'w50', '3c-58', 'w49a', 'w51', 'cygnus-x', 'rcw-49', 'heart-nebula', 'soul-nebula', 'sh-2-106']
    for (const nebula of nebulae.filter((candidate) => !showcases.includes(candidate.id))) {
      const { distance_pc, distance_error_pc, angular_size_arcmin } = nebula.nebula!
      expect(distance_pc - (distance_error_pc ?? 0), nebula.id).toBeLessThanOrEqual(cutoffPc)
      expect(Math.max(...angular_size_arcmin), nebula.id).toBeGreaterThanOrEqual(5)
    }
  })

  it('places the nebulae at their Galactic directions and adopted distances', () => {
    const orion = byId('orion-nebula')
    const pleiades = byId('pleiades-nebula')
    const galactic = (star: Star) => ({
      l: (Math.atan2(star.y_pc, star.x_pc) * 180 / Math.PI + 360) % 360,
      b: Math.asin(star.z_pc / Math.hypot(star.x_pc, star.y_pc, star.z_pc)) * 180 / Math.PI,
      distance: Math.hypot(star.x_pc, star.y_pc, star.z_pc),
    })
    expect(galactic(orion).l).toBeCloseTo(209.01, 1)
    expect(galactic(orion).b).toBeCloseTo(-19.38, 1)
    expect(galactic(orion).distance).toBeCloseTo(388, 3)
    expect(galactic(pleiades).l).toBeCloseTo(166.46, 1)
    expect(galactic(pleiades).b).toBeCloseTo(-23.53, 1)
    expect(galactic(pleiades).distance).toBeCloseTo(135.74, 3)
  })

  it('rejects positions that disagree with RA, Dec and distance', () => {
    expect(() => parseNebulaOverlayPayload(payloadWith((object) => { object.x_pc += 0.5 }), manifest)).toThrow(/position/)
    const shifted = payloadWith((object) => {
      object.nebula.distance_pc = 400
      Object.assign(object, equatorialToGalacticPc(object.nebula.ra_deg, object.nebula.dec_deg, 400))
    })
    expect(parseNebulaOverlayPayload(shifted, manifest)[1]!.nebula!.distance_pc).toBe(400)
  })

  it('rejects malformed palettes, shapes and type counts', () => {
    expect(() => parseNebulaOverlayPayload(payloadWith((object) => { object.nebula.palette.real = ['red'] }), manifest)).toThrow(/row/)
    expect(() => parseNebulaOverlayPayload(payloadWith((object) => { object.nebula.shape.kind = 'torus' }), manifest)).toThrow(/row/)
    expect(() => parseNebulaOverlayPayload(payloadWith((object) => { object.nebula.source_url = 'http://example.com' }), manifest)).toThrow(/row/)
    expect(() => parseNebulaOverlayPayload(payloadWith((object) => { object.type = 'reflection_nebula' }), manifest)).toThrow(/counts/)
  })

  it('rejects malformed H-alpha masks', () => {
    const masked = JSON.parse(payloadRaw).objects.findIndex((object: Record<string, any>) => object.nebula.shape.mask)
    const withMask = (change: (shape: Record<string, any>) => void) => {
      const payload = JSON.parse(payloadRaw)
      change(payload.objects[masked].nebula.shape)
      return payload
    }
    expect(() => parseNebulaOverlayPayload(withMask((shape) => { shape.mask.size = [3, 3] }), manifest)).toThrow(/row/)
    expect(() => parseNebulaOverlayPayload(withMask((shape) => { shape.position_angle_deg = 10 }), manifest)).toThrow(/row/)
    expect(() => parseNebulaOverlayPayload(withMask((shape) => { shape.kind = 'blister' }), manifest)).toThrow(/row/)
    expect(() => parseNebulaOverlayPayload(withMask((shape) => { shape.mask.values = 'not base64!' }), manifest)).toThrow(/row/)
  })

  it('uses palette colors for both color modes', () => {
    const orion = byId('orion-nebula')
    expect(starDisplayColor(orion, 'real').getHexString()).toBe('e7a5b0')
    expect(starDisplayColor(orion, 'exaggerated').getHexString()).toBe('ff4fa6')
  })
})

it('links the nebulae and their stars to Wikipedia in the selected-object Links row', () => {
  const links = objectLinks.objects as Record<string, { wikipedia?: string }>
  for (const id of [...stellarOutflows, 'southern-crab-nebula', 'sher-25-nebula', 'helix-nebula', 'wr-7', 'wr-104-a', 'wr-104-b', 'wr-124', 'wr-136',
    'eta-carinae-a', 'eta-carinae-b', 'sher-25', 'pistol-star', 'v838-monocerotis', 'v838-monocerotis-component-b']) {
    expect(links[id]?.wikipedia, id).toBeTruthy()
  }
  expect(links['hourglass-nebula']?.wikipedia).toBe('Engraved Hourglass Nebula')
})

describe('modeled extent object labels', () => {
  it('disables empty models and defers loading a linked pulsar until labels are enabled', async () => {
    const loads: string[] = []
    const load = async (id: string) => {
      loads.push(id)
      return JSON.parse(compactPayloadRaw).objects as Star[]
    }
    expect(nebulaObjects(byId('veil-nebula'), nebulae, load)).toBeNull()
    const resolve = nebulaObjects(byId('crab-nebula'), nebulae, load)
    expect(loads).toEqual([])
    const objects = await resolve!()
    expect(loads).toEqual(['compact-remnants'])
    expect(objects.map((o) => o.name)).toEqual(['Crab Pulsar'])
  })

  it('maps pillar tips and sky positions into the same local axes as the card', async () => {
    const objects = (id: string) => nebulaObjects(byId(id), [], async () => [])!()
    const eagle = await objects('eagle-nebula')
    const [north, east, depth] = byId('eagle-nebula').nebula!.shape.pillars!.columns[0]!.points.at(-1)!
    expect(eagle.find((o) => o.name === 'Pillar 1')!.position.toArray()).toEqual([depth, north, -east])
    const [a, b] = await objects('w51')
    expect(a!.position.z).toBeLessThan(0)
    expect(b!.position.z).toBe(-a!.position.z)
    const [iris] = await objects('iris-nebula')
    expect(iris!.name).toBe('HD 200775')
    expect(iris!.position.length()).toBeLessThan(0.01)
  })
})

describe('simulated nebulae', () => {
  it('holds the gas of each nebula around its opening view, inside the images it follows', () => {
    const files = import.meta.glob<{ field_arcmin: number; gas: { size: number; half: number; north: number; east: number; box: [number, number][] } }>('./data/nebula-volumes/*.json', { eager: true, import: 'default' })
    // Every nebula has a place in the distant view.
    expect(far.ids).toEqual(Object.keys(files).map((file) => file.slice(file.lastIndexOf('/') + 1, -5)).sort())
    expect(Object.keys(files)).toHaveLength(152)
    for (const [path, { gas, field_arcmin }] of Object.entries(files)) {
      const id = path.split('/').at(-1)!.replace('.json', '')
      const star = byId(id)
      const { radius, center } = nebulaFrame(star)
      const arcmin = star.nebula!.distance_pc * Math.PI / 10800
      // The volume holds the middle of the opening view and lies within the photographed field.
      expect(Math.hypot(gas.north * arcmin - center.y, -gas.east * arcmin - center.z), id).toBeLessThan(0.35 * radius)
      expect(gas.half * arcmin, id).toBeGreaterThan(radius)
      expect(gas.half, id).toBeLessThanOrEqual(field_arcmin / 2)
      expect(gas.box.flat().every((cell) => cell % 4 === 0 && cell >= 0 && cell <= gas.size), id).toBe(true)
      // Slices fill whole rows of the picture.
      expect(gas.size % 12).toBe(0)
    }
  })

  it('gives H II regions of simulated gas young stars, but not those that lone or scattered stars light, or the Helix', () => {
    for (const id of ['orion-nebula', 'lambda-orionis-nebula', 'carina-nebula', 'lagoon-nebula', 'trifid-nebula', 'omega-nebula', 'tarantula-nebula', 'north-america-nebula', 'rosette-nebula', 'heart-nebula', 'soul-nebula', 'cygnus-x', 'sh-2-277', 'eagle-nebula', 'sh-2-64', 'w51', 'rcw-49', 'sh-2-106', 'w49a', 'cone-nebula', 'elephants-trunk-nebula', 'cats-paw-nebula', 'lobster-nebula', 'ngc-3603-nebula']) {
      const star = byId(id)
      expect(hasNebulaVolume(id), id).toBe(true)
      expect(nebulaPuffSource(star, sun).cluster!.centers.every(Number.isFinite), id).toBe(true)
    }
    // Xi Persei lights the California Nebula from outside, the scattered stars of Orion Barnard’s Loop, and single stars, pairs or a cluster drawn on its own the others.
    for (const id of ['helix-nebula', 'dumbbell-nebula', 'ring-nebula', 'cats-eye-nebula', 'pleiades-nebula', 'ic-4604', 'ic-4606', 'iris-nebula', 'witch-head-nebula', 'messier-78', 'running-man-nebula', 'veil-nebula', 'ic-443', 'simeis-147', 'california-nebula', 'barnards-loop', 'sh-2-27', 'spica-nebula', 'sh-2-7', 'sh-2-1', 'abell-35', 'ic-59', 'ic-63', 'sh-2-9', 'sh-2-174', 'flaming-star-nebula', 'crescent-nebula', 'thors-helmet', 'sh-2-126', 'southern-crab-nebula', 'sher-25-nebula', 'homunculus-nebula', 'm1-67', 'pistol-nebula', 'hinds-variable-nebula', 'ic-4592', 'ic-4591', 'ic-4812', 'ngc-6726', 'ic-4605', 'ic-4601', 'ic-4603', 'vdb-27', 'vdb-111', 'vdb-127', 'ic-1287', 'medusa-nebula', 'butterfly-nebula', 'ant-nebula', 'ngc-2392', 'cassiopeia-a', 'ngc-1333', 'ngc-2023', 'ngc-2071', 'twin-jet-nebula', 'hourglass-nebula', 'egg-nebula', 'red-rectangle-nebula', 'calabash-nebula', 'stingray-nebula', 'toby-jug-nebula', 'ic-348', 'tychos-supernova-remnant', 'keplers-supernova-remnant', 'sn-1006', 'sn-1987a', 'puppis-a', 'vela-supernova-remnant', 'w44', 'w50', '3c-58', 'rcw-86', 'rx-j1713-3946', 'pa-30', 'v838-monocerotis-light-echo', 'wr-104-pinwheel', 'ngc-1360', 'vdb-152', 'vdb-141', 'abell-31', 'abell-7', 'sh-2-216', 'mwp-1', 'sh-2-68', 'ic-432', 'ic-435', 'ic-426', 'vdb-1', 'vdb-16', 'vdb-24', 'vdb-31', 'vdb-37', 'vdb-149', 'vdb-150', 'lbn-472', 'vdb-50', 'vdb-38', 'vdb-49', 'vdb-26', 'vdb-29', 'vdb-42', 'ic-420', 'ced-184', 'vdb-4', 'vdb-7', 'vdb-9', 'vdb-18', 'vdb-25', 'vdb-101', 'vdb-109', 'vdb-129', 'vdb-134', 'vdb-138', 'vdb-151', 'vdb-156', 'vdbh-7', 'abell-36', 'puwe-1', 'wede-1', 'pfp-1', 'iswe-1', 'lotr-5', 'tk-1', 'bubble-nebula', 'southern-ring-nebula', 'owl-nebula', 'little-dumbbell-nebula', 'saturn-nebula']) expect(nebulaPuffSource(byId(id), sun).cluster, id).toBeUndefined()
  })
})

describe('nebula puff volumes', () => {
  it('keeps the stellar outflows available in all seven bands and distinguishes reference shapes', () => {
    for (const id of stellarOutflows) {
      const nebula = byId(id)
      for (const { id: band } of WAVELENGTH_BANDS) {
        expect(shownInBand(nebula, band), `${id} in ${band}`).toBe(true)
      }
      expect(nebulaReferenceInBand(nebula, 'visible')).toBe(false)
      expect(nebulaReferenceInBand(nebula, 'gamma')).toBe(true)
    }
    expect(nebulaReferenceInBand(byId('pistol-nebula'), 'radio')).toBe(false)
    expect(nebulaReferenceInBand(byId('egg-nebula'), 'radio')).toBe(true)
    expect(shownInBand(byId('pleiades-nebula'), 'gamma')).toBe(false)
  })

  it('builds an orthonormal sky basis around the line of sight', () => {
    const center = galacticToWorld(byId('orion-nebula'))
    const basis = nebulaBasis(center, sun, 30)
    for (const axis of [basis.lineOfSight, basis.major, basis.minor]) expect(axis.length()).toBeCloseTo(1, 10)
    expect(basis.lineOfSight.dot(basis.major)).toBeCloseTo(0, 10)
    expect(basis.lineOfSight.dot(basis.minor)).toBeCloseTo(0, 10)
    expect(basis.major.dot(basis.minor)).toBeCloseTo(0, 10)
    expect(basis.lineOfSight.dot(center.clone().normalize())).toBeCloseTo(1, 10)
  })

  it('is deterministic for a seed', () => {
    const random = seededRandom(7)
    const again = seededRandom(7)
    expect(Array.from({ length: 5 }, random)).toEqual(Array.from({ length: 5 }, again))
    const first = generateNebulaPuffs(byId('crab-nebula'), sun)
    const second = generateNebulaPuffs(byId('crab-nebula'), sun)
    expect(second.centers).toEqual(first.centers)
    expect(second.shapes).toEqual(first.shapes)
  })

  it('links each supernova remnant to a neutron star or black hole in the compact-object overlay', () => {
    // The app titles these objects by their Info article names, then by their preferred designations (B names for pre-1993 pulsars).
    const names = JSON.parse(readFileSync(new URL('./data/object-designations.json', import.meta.url), 'utf8')).objects as Record<string, { name: string }>
    const compact = new Map((JSON.parse(compactPayloadRaw).objects as Star[]).map((star) =>
      [star.id, compactInfo.articles[star.id as keyof typeof compactInfo.articles]?.name ?? names[star.id]?.name ?? star.name]))
    const remnants = nebulae.filter((nebula) => nebula.type === 'supernova_remnant')
    expect(remnants.map(({ id }) => id)).toEqual(['vela-supernova-remnant', 'monogem-ring', 'hoinga', 'crab-nebula', 'rcw-86', 'rx-j1713-3946', 'sn-1006', 'pa-30',
      'tychos-supernova-remnant', 'keplers-supernova-remnant', 'cassiopeia-a', 'sn-1987a', 'veil-nebula', 'simeis-147', 'ic-443', 'puppis-a', 'w44', 'g1-9p0-3',
      'w50', '3c-58'])
    for (const { id, nebula } of remnants) {
      for (const star of [nebula!.remnant!.neutron_star, nebula!.remnant!.black_hole]) if (star) expect(compact.get(star.id), id).toBe(star.name)
    }
    expect(byId('w50').nebula!.remnant).toMatchObject({ neutron_star: null, black_hole: { id: 'ss-433' } })
    // A remnant links either a neutron star or a black hole, never both.
    const crabWith = (blackHole: unknown) => {
      const payload = JSON.parse(payloadRaw)
      payload.objects.find((object: Star) => object.id === 'crab-nebula').nebula.remnant.black_hole = blackHole
      return payload
    }
    expect(() => parseNebulaOverlayPayload(crabWith({ id: 'ss-433', name: 'SS 433' }), manifest)).toThrow(/Invalid nebula payload row/)
    expect(() => parseNebulaOverlayPayload(crabWith(undefined), manifest)).not.toThrow()
    expect(() => parseNebulaOverlayPayload(payloadWith((object) => { object.nebula.remnant = remnants[0]!.nebula!.remnant }), manifest)).toThrow(/Invalid nebula payload row/)
  })

  it('labels the Horsehead on the near side of IC 434 at its observed sky position', async () => {
    const flame = byId('sh-2-277')
    const center = galacticToWorld(flame)
    const { lineOfSight, major, minor } = nebulaBasis(center, sun, 0)
    // ESA/Hubble heic1307a, projected at the catalog distance.
    const sky = galacticToWorld(equatorialToGalacticPc(85.254125, -2.453311, flame.nebula!.distance_pc)).sub(center)
    const north = sky.dot(major)
    const east = sky.dot(minor)
    const landmarks = await nebulaObjects(flame, [], async () => [])!()
    const label = landmarks.find(({ name }) => name.includes('Horsehead'))!.position
    expect(label.y).toBeCloseTo(north, 1)
    expect(-label.z).toBeCloseTo(east, 1)
    expect(label.x).toBeLessThan(sky.dot(lineOfSight))
  })

  it('restores close detail after a distant view or Power Saving, and never draws puffs for simulated gas', () => {
    const flame = byId('sh-2-277')
    // A nebula without simulated gas of its own, put beside the Flame.
    const puffs = { ...byId('abell-36'), id: 'puffs-only', x_pc: flame.x_pc, y_pc: flame.y_pc, z_pc: flame.z_pc }
    const layer = createNebulaLayer([flame, puffs], sun, 'real')
    const total = puffs.nebula!.puff_count
    const camera = new PerspectiveCamera(44, 1, 0.01, 1000)
    const center = galacticToWorld(flame)
    layer.setViewportHeight(360)
    const count = (distance: number) => {
      camera.position.copy(center).addScaledVector(center.clone().normalize(), -distance)
      camera.lookAt(center)
      camera.updateMatrixWorld()
      layer.updateDetail(camera)
      return layer.instanceCount()
    }
    try {
      layer.setVisible([true, true])
      expect(count(16)).toBe(total)
      expect(count(400)).toBeLessThan(total)
      expect(count(16)).toBe(total)
      layer.setLevelOfDetail(0.5)
      expect(count(16)).toBeLessThan(total)
      layer.setLevelOfDetail(1)
      expect(count(16)).toBe(total)
      layer.setVisible([true, false])
      expect(count(16)).toBe(0)
    } finally {
      layer.dispose()
    }
  })

  it('keeps the Eagle’s measured pillars and rejects a column of one point', () => {
    const { pillars, dust, mask } = byId('eagle-nebula').nebula!.shape
    expect(pillars!.columns.map(({ name }) => name)).toEqual(['Pillar 1', 'Pillar 2', 'Pillar 3', 'Pillar 3 arm', 'Spire', 'Base'])
    expect(dust!.size).toEqual(mask!.size)
    const malformed = JSON.parse(payloadRaw)
    malformed.objects.find((object: Star) => object.id === 'eagle-nebula').nebula.shape.pillars.columns[0].points = [[0, 0, 0, 0.1]]
    expect(() => parseNebulaOverlayPayload(malformed, manifest)).toThrow(/Invalid nebula payload row: eagle-nebula/)
  })

  it('draws remnant filaments as thin threads on the shell surface', () => {
    const remnant = byId('monogem-ring')
    const [depth, major, minor] = remnant.nebula!.shape.semi_axes_pc
    const puffs = generateNebulaPuffs(remnant, sun)
    const local = localOffsets(remnant, (near) => generateNebulaPuffs(near, sun))
    const planetary = byId('sh-2-216')
    const shell = generateNebulaPuffs(planetary, sun)
    let oxygen = 0
    for (let index = 0; index < puffs.count; index++) {
      const [d, u, v] = local[index]!
      expect(Math.hypot(d! / depth, u! / major, v! / minor)).toBeGreaterThan(0.9)
      if (puffs.vividColors[index * 3 + 1]! > puffs.vividColors[index * 3]!) oxygen++
    }
    // A teal [O III] sheath accompanies the red hydrogen threads.
    expect(oxygen / puffs.count).toBeGreaterThan(0.25)
    expect(oxygen / puffs.count).toBeLessThan(0.4)
    // Threads are much thinner than the soft puffs of a filled shell of the same puff budget.
    expect(puffs.shapes[0]! / major).toBeLessThan(0.5 * shell.shapes[0]! / planetary.nebula!.shape.semi_axes_pc[1])
  })

  it('draws the Crab Nebula in X-rays as its compact pulsar wind nebula core', () => {
    const crab = byId('crab-nebula')
    const [depth, major, minor] = crab.nebula!.shape.semi_axes_pc
    const xRays = localOffsets(crab, (near) => generateNebulaPuffs(near, sun, undefined, 'x-ray'))
    expect(xRays).toHaveLength(crab.nebula!.puff_count)
    for (const [d, u, v] of xRays) {
      expect(Math.hypot(d! / depth, u! / major, v! / minor)).toBeLessThanOrEqual(0.4 + 1e-6)
    }
    // Bands without a shape of their own keep the visible-light model.
    expect(generateNebulaPuffs(crab, sun, 64, 'ultraviolet').centers).toEqual(generateNebulaPuffs(crab, sun, 64).centers)
  })

  it('samples the planetary nebula as a hollow shell', () => {
    const shell = byId('sh-2-216')
    expect(shell.nebula!.shape.kind).toBe('shell')
    const [depth, major, minor] = shell.nebula!.shape.semi_axes_pc
    for (const [d, u, v] of localOffsets(shell, (near) => generateNebulaPuffs(near, sun))) {
      const radius = Math.hypot(d! / depth, u! / major, v! / minor)
      expect(radius).toBeGreaterThanOrEqual(0.8 - 1e-6)
      expect(radius).toBeLessThanOrEqual(1 + 1e-6)
    }
  })

  it('places measured Crab filaments inside a smooth synchrotron body', () => {
    const crab = byId('crab-nebula')
    const { semi_axes_pc: [depth, major, minor], points } = crab.nebula!.shape
    const measured = decodeNebulaMask(points!).length / 4
    const puffs = generateNebulaPuffs(crab, sun)
    const local = localOffsets(crab, (near) => generateNebulaPuffs(near, sun))
    expect(puffs.count).toBe(crab.nebula!.puff_count)
    const body: number[] = []
    for (let index = 0; index < puffs.count; index++) {
      const [d, u, v] = local[index]!
      expect(Math.abs(d!)).toBeLessThanOrEqual(depth + 1e-6)
      expect(Math.abs(u!)).toBeLessThanOrEqual(major + 1e-6)
      expect(Math.abs(v!)).toBeLessThanOrEqual(minor + 1e-6)
      if (puffs.shapes[index * 4]! > 2 * points!.radius_pc) body.push(index)
    }
    expect(body).toHaveLength(puffs.count - measured)
    // Body puffs are spread through the order, so a level-of-detail prefix keeps the glow.
    expect(body.filter((index) => index < puffs.count / 2).length).toBeCloseTo(body.length / 2, -1)
    const withPoints = (change: (shape: Record<string, any>) => void) => {
      const payload = JSON.parse(payloadRaw)
      change(payload.objects.find((object: Record<string, any>) => object.id === 'crab-nebula').nebula.shape)
      return payload
    }
    expect(parseNebulaOverlayPayload(withPoints(() => {}), manifest)).toHaveLength(nebulae.length)
    expect(() => parseNebulaOverlayPayload(withPoints((shape) => { shape.kind = 'shell' }), manifest)).toThrow(/row/)
    expect(() => parseNebulaOverlayPayload(withPoints((shape) => { shape.points.values = 'AAA=' }), manifest)).toThrow(/row/)
  })

  it('packs drawn nebulae as level-of-detail prefixes with widened puffs', () => {
    const sources = nebulae.filter(({ id }) => !hasNebulaVolume(id)).map((nebula) => generateNebulaPuffs(nebula, sun))
    const capacity = sources.reduce((sum, puffs) => sum + puffs.count, 0)
    const target = {
      centers: new Float32Array(capacity * 3),
      shapes: new Float32Array(capacity * 4),
      realColors: new Float32Array(capacity * 3),
      vividColors: new Float32Array(capacity * 3),
    }
    expect(packNebulaInstances(sources.map((puffs) => ({ puffs, count: puffs.count, radiusScale: 1, alphaScale: 1 })), target)).toBe(capacity)
    const [first, second] = sources as [typeof sources[0], typeof sources[0]]
    const half = Math.ceil(first.count / 2)
    expect(packNebulaInstances([
      { puffs: first, count: half, radiusScale: 2, alphaScale: 0.5 },
      { puffs: second, count: second.count, radiusScale: 1, alphaScale: 1 },
    ], target)).toBe(half + second.count)
    expect(target.shapes[0]).toBeCloseTo(2 * first.shapes[0]!)
    expect(target.shapes[1]).toBeCloseTo(0.5 * first.shapes[1]!)
    expect(target.shapes.subarray(2, 4)).toEqual(first.shapes.subarray(2, 4))
    expect(target.shapes.subarray(half * 4, half * 4 + 4)).toEqual(second.shapes.subarray(0, 4))
    // Sparse visibility must keep the original volume rows, including row zero.
    const seed = first.shapes[3]
    packNebulaInstances([
      { puffs: first, count: half, radiusScale: 2, alphaScale: 0.5, volumeIndex: 0 },
      { puffs: second, count: 1, radiusScale: 1, alphaScale: 1, volumeIndex: 17 },
    ], target)
    expect(target.shapes[half * 4 - 1]).toBe(0)
    expect(target.shapes[half * 4 + 3]).toBe(17)
    expect(first.shapes[3]).toBe(seed)
    expect(packNebulaInstances([], target)).toBe(0)
  })

  it('exposes every nebula by its surface brightness on one scale', () => {
    const exposure = (id: string) => nebulaExposure(byId(id).nebula!.surface_brightness_mag_arcsec2)
    expect(exposure('orion-nebula')).toBe(1)
    // The Orion Nebula outshines the faint lambda Orionis ring per patch of sky by an order of magnitude.
    expect(exposure('lambda-orionis-nebula')).toBeLessThan(exposure('orion-nebula') / 8)
    expect(exposure('california-nebula')).toBeGreaterThan(exposure('lambda-orionis-nebula'))
    // Each lift step (high brightness two, a telescope one) brightens fainter nebulae;
    // the Orion Nebula is already at full weight.
    const lifted = (id: string, lift: number) => nebulaExposure(byId(id).nebula!.surface_brightness_mag_arcsec2, lift)
    for (const lift of [1, 2, 3]) {
      expect(lifted('orion-nebula', lift)).toBe(1)
      expect(lifted('lambda-orionis-nebula', lift)).toBeGreaterThan(lifted('lambda-orionis-nebula', lift - 1))
      expect(lifted('vdb-27', lift)).toBeGreaterThan(lifted('vdb-27', lift - 1))
    }
    // Even the faintest stays faintly visible.
    expect(Math.min(...nebulae.map((nebula) => nebulaExposure(nebula.nebula!.surface_brightness_mag_arcsec2)))).toBeGreaterThan(0)
    // Measured values cite their catalogue; plate classes and hand estimates are flagged as estimated.
    expect(byId('orion-nebula').nebula!.surface_brightness_estimated).toBe(false)
    expect(byId('orion-nebula').nebula!.surface_brightness_source).toMatch(/Finkbeiner/)
    expect(byId('dumbbell-nebula').nebula!.surface_brightness_source).toMatch(/Strasbourg-ESO/)
    expect(byId('messier-78').nebula!.surface_brightness_estimated).toBe(true)
  })

  it('generates any prefix of a nebula identically', () => {
    for (const id of ['crab-nebula', 'monogem-ring', 'hoinga']) {
      const full = generateNebulaPuffs(byId(id), sun)
      const prefix = generateNebulaPuffs(byId(id), sun, 16)
      expect(prefix.count, id).toBe(16)
      expect(prefix.centers, id).toEqual(full.centers.subarray(0, 16 * 3))
      expect(prefix.shapes, id).toEqual(full.shapes.subarray(0, 16 * 4))
      expect(prefix.realColors, id).toEqual(full.realColors.subarray(0, 16 * 3))
    }
  })

  it('thins nebulae only while their widened puffs stay below the minimum kernel', () => {
    const source = { ...puffSource(generateNebulaPuffs(byId('crab-nebula'), sun)), extent: { center: sun, semiAxes: [1.8, 1.5] as const } }
    // A few pixels across: the coarsest prefix; large on screen: every puff.
    expect(detailPuffCount(source, 0.05, 0.1)).toBe(16)
    expect(detailPuffCount(source, 0.05, 100)).toBe(source.count)
    // Levels step by four from full detail, so zooming repacks rarely.
    const counts = [0.3, 0.6, 1.2, 2.4, 4.8].map((pixelsPerPc) => detailPuffCount(source, 0.05, pixelsPerPc))
    expect(counts.every((count, index) => index === 0 || count >= counts[index - 1]!)).toBe(true)
    for (const count of counts.filter((value) => value > 16 && value < source.count)) {
      expect([1, 4, 16, 64, 256].map((step) => Math.ceil(source.count / step))).toContain(count)
    }
    // Each drawn puff widened by √(full / drawn) stays at most the 1.5 px minimum kernel.
    for (const pixelsPerPc of [0.3, 1.2, 4.8]) {
      const count = detailPuffCount(source, 0.05, pixelsPerPc)
      if (count < source.count) expect(0.05 * Math.sqrt(source.count / count) * pixelsPerPc).toBeLessThanOrEqual(1.5)
    }
  })
})
