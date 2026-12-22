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
import { createNebulaLayer, detailPuffCount, generateNebulaDust, generateNebulaPuffs, nebulaBasis, nebulaExposure, nebulaPuffSource, nebulaPuffVariant, packNebulaInstances, puffSource, seededRandom } from './nebula-layer'
import { hasNebulaVolume, nebulaFrame } from './nebula-volume'
import { nebulaObjects } from './nebula-objects'
import { nebulaReferenceInBand, shownInBand, WAVELENGTH_BANDS } from './wavelength-vision'

const stellarOutflows = [
  'ring-nebula', 'twin-jet-nebula', 'red-rectangle-nebula', 'cats-eye-nebula', 'egg-nebula',
  'wr-104-pinwheel', 'ant-nebula', 'crescent-nebula', 'ngc-2392', 'butterfly-nebula',
  'calabash-nebula', 'southern-crab-nebula', 'homunculus-nebula', 'hourglass-nebula', 'thors-helmet',
  'm1-67', 'stingray-nebula', 'v838-monocerotis-light-echo', 'sher-25-nebula', 'pistol-nebula',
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
    expect(nebulae).toHaveLength(146)
    expect(manifest.counts).toEqual({ reflection_nebula: 65, hii_region: 37, planetary_nebula: 24, supernova_remnant: 20 })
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
    const showcases = [...stellarOutflows, 'orion-nebula', 'crab-nebula', 'rcw-86', 'rx-j1713-3946', 'sn-1006', 'pa-30', 'tychos-supernova-remnant',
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
  for (const id of [...stellarOutflows, 'helix-nebula', 'wr-7', 'wr-104-a', 'wr-104-b', 'wr-124', 'wr-136',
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
    const files = import.meta.glob<{ field_arcmin: number; gas: { size: number; half: number; north: number; east: number } }>('./data/nebula-volumes/*.json', { eager: true, import: 'default' })
    expect(Object.keys(files)).toHaveLength(34)
    for (const [path, { gas, field_arcmin }] of Object.entries(files)) {
      const id = path.split('/').at(-1)!.replace('.json', '')
      const star = byId(id)
      const { radius, center } = nebulaFrame(star)
      const arcmin = star.nebula!.distance_pc * Math.PI / 10800
      // The volume holds the middle of the opening view and lies within the photographed field.
      expect(Math.hypot(gas.north * arcmin - center.y, -gas.east * arcmin - center.z), id).toBeLessThan(0.35 * radius)
      expect(gas.half * arcmin, id).toBeGreaterThan(radius)
      expect(gas.half, id).toBeLessThanOrEqual(field_arcmin / 2)
      // Slices fill whole rows of the picture.
      expect(gas.size % 12).toBe(0)
    }
  })

  it('gives H II regions of simulated gas young stars, but not those that lone or scattered stars light, or the Helix', () => {
    for (const id of ['orion-nebula', 'lambda-orionis-nebula', 'carina-nebula', 'lagoon-nebula', 'trifid-nebula', 'omega-nebula', 'tarantula-nebula', 'north-america-nebula', 'rosette-nebula', 'heart-nebula', 'soul-nebula', 'cygnus-x', 'sh-2-277', 'eagle-nebula']) {
      const star = byId(id)
      expect(hasNebulaVolume(id), id).toBe(true)
      expect(nebulaPuffSource(star, sun).cluster!.centers.every(Number.isFinite), id).toBe(true)
    }
    // Xi Persei lights the California Nebula from outside, the scattered stars of Orion Barnard’s Loop, and single stars the last ten.
    for (const id of ['helix-nebula', 'dumbbell-nebula', 'pleiades-nebula', 'iris-nebula', 'witch-head-nebula', 'messier-78', 'running-man-nebula', 'veil-nebula', 'california-nebula', 'barnards-loop', 'sh-2-27', 'spica-nebula', 'sh-2-7', 'sh-2-1', 'abell-35', 'ic-59', 'ic-63', 'sh-2-9', 'sh-2-174', 'flaming-star-nebula']) expect(nebulaPuffSource(byId(id), sun).cluster, id).toBeUndefined()
  })
})

describe('nebula puff volumes', () => {
  it('keeps the stellar outflows available in all seven bands and distinguishes reference shapes', () => {
    for (const id of [...stellarOutflows, 'helix-nebula']) {
      const nebula = byId(id)
      for (const { id: band } of WAVELENGTH_BANDS) {
        expect(shownInBand(nebula, band), `${id} in ${band}`).toBe(true)
        const puffs = generateNebulaPuffs(nebula, sun, 16, band)
        expect(puffs.count).toBe(16)
        expect(puffs.centers.every(Number.isFinite) && puffs.shapes.every(Number.isFinite)).toBe(true)
      }
      expect(nebulaReferenceInBand(nebula, 'visible')).toBe(false)
      expect(nebulaReferenceInBand(nebula, 'gamma')).toBe(true)
    }
    expect(nebulaReferenceInBand(byId('pistol-nebula'), 'radio')).toBe(false)
    expect(nebulaReferenceInBand(byId('egg-nebula'), 'radio')).toBe(true)
    expect(shownInBand(byId('pleiades-nebula'), 'gamma')).toBe(false)
  })

  it('tilts the southeast Homunculus lobe toward us and keeps each band inside the modeled extent', () => {
    const star = byId('homunculus-nebula')
    const [depth, major, minor] = star.nebula!.shape.semi_axes_pc
    const bands = WAVELENGTH_BANDS.filter(({ id }) => !nebulaReferenceInBand(star, id))
    expect(new Set(bands.map(({ id }) => nebulaPuffVariant(star, id))).size).toBe(6)
    for (const { id } of bands) {
      const points = localOffsets(star, (near) => generateNebulaPuffs(near, sun, undefined, id))
      expect(points.every(([d, u, v]) => Math.abs(d) <= depth && Math.abs(u) <= major && Math.abs(v) <= minor), id).toBe(true)
      const tips = points.filter(([, u]) => Math.abs(u) > 0.5 * major)
      expect(tips.every(([d, u]) => d * u < 0), id).toBe(true)
      expect(tips.some(([, u]) => u > 0) && tips.some(([, u]) => u < 0), id).toBe(true)
    }
  })

  it('separates the optical skirt, near-IR walls and compact radio source in the Homunculus', () => {
    const star = byId('homunculus-nebula')
    const points = (band: 'visible' | 'near-infrared' | 'radio') =>
      localOffsets(star, (near) => generateNebulaPuffs(near, sun, undefined, band))
    const tilt = 41 * Math.PI / 180
    const waist = ([d, u]: [number, number, number]) => Math.abs(u * Math.sin(tilt) - d * Math.cos(tilt)) < 0.003
    expect(points('visible').filter(waist).length).toBeGreaterThan(150)
    expect(points('near-infrared').some(waist)).toBe(false)
    const radio = points('radio')
    expect(radio.filter(([d, u, v]) => Math.hypot(d, u, v) < 0.022).length).toBeGreaterThan(0.75 * radio.length)
    const source = nebulaPuffSource(star, sun)
    expect(source.instances(128, 'gamma').centers).toEqual(source.instances(128, 'visible').centers)
  })

  it('keeps a hole in the Ring and places the light echo on an equal-delay surface', () => {
    const ring = byId('ring-nebula')
    const [, major, minor] = ring.nebula!.shape.semi_axes_pc
    const rim = localOffsets(ring, (near) => generateNebulaPuffs(near, sun))
    expect(Math.min(...rim.map(([, u, v]) => Math.hypot(u / major, v / minor)))).toBeGreaterThan(0.5)
    const echo = localOffsets(byId('v838-monocerotis-light-echo'), (near) => generateNebulaPuffs(near, sun))
    for (const [d, u, v] of echo) expect(Math.hypot(d, u, v) + d).toBeCloseTo(2 / LIGHT_YEARS_PER_PARSEC, 3)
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
    const first = generateNebulaPuffs(byId('orion-nebula'), sun)
    const second = generateNebulaPuffs(byId('orion-nebula'), sun)
    expect(second.centers).toEqual(first.centers)
    expect(second.shapes).toEqual(first.shapes)
  })

  it('keeps the Orion bowl inside its modeled extent and mostly behind its center', () => {
    const orion = byId('orion-nebula')
    const [depth, major, minor] = orion.nebula!.shape.semi_axes_pc
    const puffs = generateNebulaPuffs(orion, sun)
    const local = localOffsets(orion, (near) => generateNebulaPuffs(near, sun))
    let behind = 0
    for (let index = 0; index < puffs.count; index++) {
      const [d, u, v] = local[index]!
      expect(Math.hypot(d! / depth, u! / major, v! / minor)).toBeLessThan(1.5)
      if (d! > 0) behind++
    }
    expect(behind / puffs.count).toBeGreaterThan(0.75)
    const center = galacticToWorld(orion)
    const first = new Vector3().fromArray(puffs.centers, 0)
    expect(first.distanceTo(center)).toBeLessThan(Math.max(depth, major, minor) * 1.5)
  })

  it('puts the Fish’s Mouth in front of Orion and resolves different structures across the spectrum', () => {
    const orion = byId('orion-nebula')
    const source = nebulaPuffSource(orion, sun)
    const active = WAVELENGTH_BANDS.filter(({ id }) => source.exposure!(1, id) > 0)
    expect(source.exposure!(1, 'gamma')).toBe(0)
    expect(new Set(active.map(({ id }) => nebulaPuffVariant(orion, id))).size).toBe(6)

    // The tip of the dark bay lies east and slightly north of the Trapezium.
    const center = galacticToWorld(orion)
    const { major, minor } = nebulaBasis(center, sun, 0)
    const tip = galacticToWorld(equatorialToGalacticPc(83.85, -5.38, orion.nebula!.distance_pc)).sub(center)
    const north = tip.dot(major)
    const east = tip.dot(minor)
    const dust = localOffsets(orion, (star) => generateNebulaDust(star, sun))
    expect(dust.filter(([d, u, v]) => d < 0 && Math.hypot(u - north, v - east) < 0.12).length).toBeGreaterThan(100)

    const optical = source.instances(source.count, 'visible')
    const xRay = source.instances(source.count, 'x-ray')
    const infrared = source.instances(source.count, 'near-infrared')
    const compact = (puffs: typeof optical) => puffs.shapes.filter((r, i) => i % 4 === 0 && r < 0.035).length
    expect(compact(xRay)).toBe(xRay.count)
    expect(compact(infrared)).toBeGreaterThan(0.25 * infrared.count)
    expect(compact(optical)).toBeLessThan(0.05 * optical.count)
    expect(source.dust!.exposure!(1, 'far-infrared')).toBe(0)
    expect(source.dust!.exposure!(1, 'radio')).toBe(0)
    expect(source.instances(16, 'visible').centers).toEqual(optical.centers.subarray(0, 48))
  })

  it('places Pleiades dust in the configured line-of-sight sheets', () => {
    const pleiades = byId('pleiades-nebula')
    const { layer_offsets_pc: offsets, semi_axes_pc: [thickness] } = pleiades.nebula!.shape
    for (const [depth] of localOffsets(pleiades, (near) => generateNebulaPuffs(near, sun))) {
      expect(Math.min(...offsets.map((offset) => Math.abs(depth - offset)))).toBeLessThan(thickness * 5)
    }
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

  it('puts the Horsehead on the near side of IC 434 at its observed sky position', async () => {
    const flame = byId('sh-2-277')
    const center = galacticToWorld(flame)
    const { lineOfSight, major, minor } = nebulaBasis(center, sun, 0)
    // ESA/Hubble heic1307a, projected at the catalog distance.
    const sky = galacticToWorld(equatorialToGalacticPc(85.254125, -2.453311, flame.nebula!.distance_pc)).sub(center)
    const north = sky.dot(major)
    const east = sky.dot(minor)
    const nearby = ([, u, v]: [number, number, number]) => Math.hypot(u - north, v - east) < 0.23
    const head = localOffsets(flame, (star) => generateNebulaDust(star, sun)).filter(nearby)
    const front = localOffsets(flame, (star) => generateNebulaPuffs(star, sun)).filter(nearby)
    expect(head.length).toBeGreaterThan(200)
    expect(front.length).toBeGreaterThan(10)
    expect(head.filter(([d]) => d < 0).length).toBeGreaterThan(head.length * 0.9)
    expect(front.filter(([d]) => d > 0).length).toBeGreaterThan(front.length * 0.7)
    const landmarks = await nebulaObjects(flame, [], async () => [])!()
    const label = landmarks.find(({ name }) => name.includes('Horsehead'))!.position
    expect(label.y).toBeCloseTo(north, 1)
    expect(-label.z).toBeCloseTo(east, 1)
    expect(label.x).toBeLessThan(sky.dot(lineOfSight))
  })

  it('separates the Flame cluster from the optical front and keeps unsupported gamma emission dark', () => {
    const flame = byId('sh-2-277')
    const source = nebulaPuffSource(flame, sun)
    const active = WAVELENGTH_BANDS.filter(({ id }) => source.exposure!(1, id) > 0)
    expect(active).toHaveLength(6)
    expect(source.exposure!(1, 'gamma')).toBe(0)
    expect(new Set(active.map(({ id }) => nebulaPuffVariant(flame, id))).size).toBe(6)
    const xRay = localOffsets(flame, (star) => generateNebulaPuffs(star, sun, undefined, 'x-ray'))
    const optical = localOffsets(flame, (star) => generateNebulaPuffs(star, sun))
    const cluster = ([, u, v]: [number, number, number]) => Math.hypot(u + 0.73, v + 0.69) < 1
    expect(xRay.filter(cluster).length).toBeGreaterThan(0.8 * xRay.length)
    expect(optical.filter(cluster).length).toBeLessThan(0.4 * optical.length)
  })

  it('restores close detail after a distant view or Power Saving without dropping the foreground nebula', () => {
    const flame = byId('sh-2-277')
    const reflection = byId('ngc-2023')
    const layer = createNebulaLayer([flame, reflection], sun, 'real')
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
      // Seen from afar first, the Flame keeps its puffs while its gas loads.
      count(400)
      const full = count(16)
      expect(full).toBe(flame.nebula!.puff_count + reflection.nebula!.puff_count)
      expect(count(400)).toBeLessThan(full / 20)
      expect(count(16)).toBe(full)
      layer.setLevelOfDetail(0.5)
      expect(count(16)).toBeLessThan(full / 6)
      layer.setLevelOfDetail(1)
      expect(count(16)).toBe(full)
      layer.setVisible([false, true])
      expect(count(16)).toBe(reflection.nebula!.puff_count)
    } finally {
      layer.dispose()
    }
  })

  it('draws the Eagle’s pillars as lit, dusty columns along their measured axes', () => {
    const eagle = byId('eagle-nebula')
    const { pillars, dust, mask } = eagle.nebula!.shape
    expect(pillars!.columns.map(({ name }) => name)).toEqual(['Pillar 1', 'Pillar 2', 'Pillar 3', 'Pillar 3 arm', 'Spire', 'Base'])
    expect(dust!.size).toEqual(mask!.size)
    // Distance of a local point (line of sight, north, east) from the nearest column axis, in column radii.
    const reach = ([d, u, v]: number[]) => Math.min(...pillars!.columns.flatMap(({ points }) => points.slice(1).map((end, index) => {
      const [n0, e0, d0, r0] = points[index]!
      const [n1, e1, d1, r1] = end
      const along = [d1 - d0, n1 - n0, e1 - e0]
      const offset = [d! - d0, u! - n0, v! - e0]
      const t = Math.max(0, Math.min(1, offset.reduce((sum, value, axis) => sum + value * along[axis]!, 0) / along.reduce((sum, value) => sum + value * value, 0)))
      return Math.hypot(...offset.map((value, axis) => value - t * along[axis]!)) / (r0 + t * (r1 - r0))
    })))
    const puffs = localOffsets(eagle, (near) => generateNebulaPuffs(near, sun))
    const share = pillars!.rim_puffs / eagle.nebula!.puff_count
    let skins = 0
    for (let index = 0; index < puffs.length; index++) {
      if (Math.floor((index + 1) * share) === Math.floor(index * share)) continue
      skins++
      // The skin, or the haze just lifted off it.
      expect(reach(puffs[index]!)).toBeLessThan(2.2)
    }
    expect(skins).toBe(pillars!.rim_puffs)
    const absorbers = localOffsets(eagle, (near) => generateNebulaDust(near, sun))
    expect(absorbers).toHaveLength(dust!.puffs + pillars!.dust_puffs)
    const inside = absorbers.map((offsets) => reach(offsets) <= 0.86)
    expect(inside.filter(Boolean).length).toBeGreaterThanOrEqual(pillars!.dust_puffs)
    // A column needs at least two axis points.
    const malformed = JSON.parse(payloadRaw)
    malformed.objects.find((object: Star) => object.id === 'eagle-nebula').nebula.shape.pillars.columns[0].points = [[0, 0, 0, 0.1]]
    expect(() => parseNebulaOverlayPayload(malformed, manifest)).toThrow(/Invalid nebula payload row: eagle-nebula/)
  })

  it('keeps the Veil’s threads where the H-alpha map shows its shell, at the catalogued size', () => {
    const veil = byId('veil-nebula')
    const [, major] = veil.nebula!.shape.semi_axes_pc
    const [a, b] = veil.nebula!.angular_size_arcmin
    const radius = veil.nebula!.distance_pc * Math.tan(Math.sqrt(a * b) / 120 * Math.PI / 180)
    for (const [d, u, v] of localOffsets(veil, (near) => generateNebulaPuffs(near, sun))) {
      expect(Math.hypot(d!, u!, v!) / radius).toBeGreaterThan(0.9)
      expect(Math.hypot(u!, v!)).toBeLessThan(major)
    }
  })

  it('draws remnant filaments as thin threads on the shell surface', () => {
    const vela = byId('vela-supernova-remnant')
    const [depth, major, minor] = vela.nebula!.shape.semi_axes_pc
    const puffs = generateNebulaPuffs(vela, sun)
    const local = localOffsets(vela, (near) => generateNebulaPuffs(near, sun))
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

  it('places mask-shaped puffs where the H-alpha map is bright', () => {
    const lambda = byId('lambda-orionis-nebula')
    const { semi_axes_pc: [depth, major, minor], mask } = lambda.nebula!.shape
    const values = decodeNebulaMask(mask!)
    const [columns, rows] = mask!.size
    const puffs = generateNebulaPuffs(lambda, sun)
    expect(puffs.count).toBe(lambda.nebula!.puff_count)
    let dark = 0
    for (const [d, u, v] of localOffsets(lambda, (near) => generateNebulaPuffs(near, sun))) {
      expect(Math.abs(u!)).toBeLessThanOrEqual(major)
      expect(Math.abs(v!)).toBeLessThanOrEqual(minor)
      expect(Math.abs(d!)).toBeLessThanOrEqual(depth)
      const column = Math.min(columns - 1, Math.floor((v! / minor + 1) / 2 * columns))
      const row = Math.min(rows - 1, Math.floor((u! / major + 1) / 2 * rows))
      if (values[row * columns + column] === 0) dark++
    }
    expect(dark).toBe(0)
    // Kernels follow the mask pixel scale, not the uniform-volume overlap rule.
    const kernel = 2 * 2 * major / rows
    expect(puffs.shapes[0]).toBeGreaterThanOrEqual(0.9 * kernel)
    expect(puffs.shapes[0]).toBeLessThanOrEqual(1.1 * kernel)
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
    const sources = nebulae.map((nebula) => generateNebulaPuffs(nebula, sun))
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
    for (const id of ['crab-nebula', 'vela-supernova-remnant', 'orion-nebula', 'pleiades-nebula', 'sh-2-277', ...stellarOutflows]) {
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
