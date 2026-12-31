import { describe, expect, it, vi } from 'vitest'
import { createGalaxyLayer, createLocalGalaxyLayers, generateLocalGalaxyPuffs, skyFrame, tiltedDisk } from './galaxy-layer'
import { createGalaxyDisk } from './galaxy-disk'
import { createMilkyWay, milkyWayAppearance } from './milky-way'
import { ARMS, armRadius, galactocentricToWorld } from './milky-way-arms'
import { TARANTULA } from './large-magellanic-cloud'
import nebulae from './data/overlays/nebulae/objects.json'
import { distanceFade } from './milky-way-layer'
import { parseGalaxyOverlayManifest, parseGalaxyOverlayPayload } from './galaxy-overlay-model'
import { isObjectMapVisible, maxOrbitDistancePc } from './viewer-primitives'
import { galacticToWorld, LIGHT_YEARS_PER_PARSEC } from './astronomy'
import { ICRS_TO_GALACTIC_ROWS } from './catalog-model'
import { Matrix4, PerspectiveCamera, Vector3, type BufferGeometry, type Points, type Mesh, type Scene, type Texture, type ShaderMaterial, type Vector2, type WebGLRenderer } from 'three'
import { GALAXY_BANDS, WAVELENGTH_BANDS, type WavelengthBandId } from './wavelength-vision'
import manifestRaw from './data/overlays/galaxies/manifest.json?raw'
import payloadRaw from './data/overlays/galaxies/objects.json?raw'

const arm = (name: string) => ARMS.find((candidate) => candidate.name === name)!

describe('Galaxy model', () => {
  it('places the Sun at the origin and the Galactic Center toward l = 0°', () => {
    expect(galactocentricToWorld(8150, 0, 5.5).map((value) => Math.abs(value))).toEqual([0, 0, 0])
    expect(galactocentricToWorld(0, 0, 0)).toEqual([8150, -5.5, -0])
    // Increasing azimuth follows Galactic rotation, toward l = 90° (world -z).
    expect(galactocentricToWorld(8150, 10, 0)[2]).toBeLessThan(0)
  })

  it('follows the published arm fits and puts the Sun on the Local Arm’s inner edge', () => {
    for (const { kink, radius, ...rest } of ARMS) expect(armRadius({ kink, radius, ...rest }, kink)).toBeCloseTo(radius, 10)
    const local = armRadius(arm('Local'), 0)
    expect(local - 8.15).toBeGreaterThan(0.2)
    expect(local - 8.15).toBeLessThan(0.5)
    expect(armRadius(arm('Sagittarius–Carina'), 0)).toBeLessThan(8.15)
    expect(armRadius(arm('Perseus'), 0)).toBeGreaterThan(local)
  })

  it('continues Norma across the far side into the Outer arm', () => {
    expect(armRadius(arm('Norma'), -289)).toBeCloseTo(armRadius(arm('Outer'), 71), 1)
  })
})

describe('Milky Way distance fade', () => {
  it('eases from 0 to 1 across the range on a logarithmic scale', () => {
    const range = [1000, 10_000] as const
    expect(distanceFade(500, range)).toBe(0)
    expect(distanceFade(1000, range)).toBe(0)
    expect(distanceFade(Math.sqrt(1000 * 10_000), range)).toBeCloseTo(0.5, 10)
    expect(distanceFade(10_000, range)).toBe(1)
    expect(distanceFade(50_000, range)).toBe(1)
  })
})

describe('Nearby galaxies', () => {
  const manifest = parseGalaxyOverlayManifest(manifestRaw)
  const galaxies = parseGalaxyOverlayPayload(JSON.parse(payloadRaw), manifest)
  const galaxy = (id: string) => galaxies.find((candidate) => candidate.id === id)!

  it('rebuilds the same lights within the Milky Way disk', () => {
    const home = galaxy('milky-way')
    const first = createGalaxyLayer('real', [home], createMilkyWay('real', [home]))
    const second = createGalaxyLayer('exaggerated', [home], createMilkyWay('exaggerated', [home]))
    try {
      const a = (first.group.children[1] as Points).geometry
      const b = (second.group.children[1] as Points).geometry
      for (const key of ['position', 'light']) {
        const data = a.getAttribute(key).array
        const other = b.getAttribute(key).array
        expect(data.length).toBe(other.length)
        expect(data.every((value, i) => value === other[i])).toBe(true)
      }
      const positions = a.getAttribute('position')
      const properties = a.getAttribute('light')
      let maxRadius = 0, maxHeight = 0, minSize = Infinity
      for (let i = 0; i < positions.count; i++) {
        maxRadius = Math.max(maxRadius, Math.hypot(positions.getX(i), positions.getY(i)))
        maxHeight = Math.max(maxHeight, Math.abs(positions.getZ(i)))
        minSize = Math.min(minSize, properties.getX(i))
      }
      expect(maxRadius).toBeLessThan(20_000)
      expect(maxHeight).toBeLessThan(3000)
      expect(minSize).toBeGreaterThan(0)
    } finally {
      first.dispose()
      second.dispose()
    }
  })

  it('keeps the Milky Way aligned to the Sun, nucleus and H II regions across orbits and bands', () => {
    const home = galaxy('milky-way')
    const layer = createGalaxyLayer('real', [home], createMilkyWay('real', [home]))
    try {
      expect(layer.group.children).toHaveLength(2)
      // The marched disk draws ahead of the frame; the group holds its composite.
      const glow = layer.group.children[0] as Mesh<BufferGeometry, ShaderMaterial>
      const drawn = new Set<Scene>()
      let draws = 0, painted = 0
      const info = { render: { frame: 0 } }
      const renderer = {
        info, getRenderTarget: () => null, setRenderTarget() {}, getClearColor() {}, getClearAlpha: () => 0, setClearColor() {},
        getDrawingBufferSize: (size: Vector2) => size.set(1080, 720),
        render(scene: Scene) { info.render.frame++; if ((scene as Partial<Scene>).isScene) { drawn.add(scene); draws++ } else painted++ },
      } as unknown as WebGLRenderer
      const still = new PerspectiveCamera()
      layer.renderOffscreen(renderer, still)
      // First the marched light, then its picture with the dust and wisps over it, in the same place.
      const [light, whole] = [...drawn]
      const mesh = light!.children[0] as Mesh<BufferGeometry, ShaderMaterial>
      mesh.updateMatrixWorld()
      expect(whole!.children[1]!.matrixWorld.equals(mesh.matrixWorld)).toBe(true)
      // A resting view reuses its last drawing until the galaxy changes.
      layer.renderOffscreen(renderer, still)
      expect(draws).toBe(2)
      layer.setBand('radio')
      layer.renderOffscreen(renderer, still)
      expect(draws).toBe(4)
      still.position.x = 1
      still.updateMatrixWorld()
      layer.renderOffscreen(renderer, still)
      expect(draws).toBe(6)
      // The clouds are painted once, and again only after a lost context.
      expect(painted).toBe(1)
      layer.invalidate()
      layer.renderOffscreen(renderer, still)
      expect(painted).toBe(2)
      const { uniforms } = mesh.material
      const nucleus = (uniforms.nucleus!.value as Vector3).clone().multiplyScalar(1000)
      expect(mesh.localToWorld(nucleus).distanceTo(galacticToWorld(home))).toBeLessThan(.001)
      expect(mesh.localToWorld(new Vector3(8150, 0, 5.5)).length()).toBeLessThan(.001)
      const clouds = layer.group.children[1] as Points<BufferGeometry, ShaderMaterial>
      const positions = clouds.geometry.getAttribute('position')
      const properties = clouds.geometry.getAttribute('light')
      expect(positions.array).toBeInstanceOf(Int16Array)
      const camera = new PerspectiveCamera(35, 1.5, 1, 6e6)
      layer.setViewportHeight(720)
      layer.setOpacity(0, 0)
      expect(glow.visible || clouds.visible).toBe(false)
      layer.setOpacity(.5, 0)
      for (const [i, { id }] of WAVELENGTH_BANDS.entries()) {
        camera.position.setFromSphericalCoords(7000, 1.4 + i * .05, i)
        camera.lookAt(0, 0, 0)
        camera.updateMatrixWorld()
        layer.update(camera)
        layer.setBand(id)
        expect(glow.visible && clouds.visible).toBe(true)
        expect(clouds.geometry.getAttribute('position')).toBe(positions)
        expect(clouds.geometry.getAttribute('light')).toBe(properties)
        expect(uniforms.absorption!.value).toBe(GALAXY_BANDS[id].dust)
        expect(clouds.material.uniforms.extinction!.value).toBe(GALAXY_BANDS[id].dust)
        expect(glow.material.uniforms.opacity!.value).toBe(.5)
        expect(clouds.material.uniforms.opacity!.value).toBe(.5)
      }
      const point = new Vector3()
      for (const id of ['w49a', 'w51', 'cygnus-x', 'carina-nebula', 'rcw-49', 'lagoon-nebula', 'eagle-nebula', 'rosette-nebula', 'heart-nebula', 'soul-nebula']) {
        const site = nebulae.objects.find((object) => object.id === id)!
        const at = clouds.worldToLocal(galacticToWorld(site))
        let nearest = Infinity
        for (let i = 0; i < positions.count; i++) {
          if (properties.getZ(i) === 2) nearest = Math.min(nearest, point.fromBufferAttribute(positions, i).distanceTo(at))
        }
        expect(nearest, id).toBeLessThan(1.6)
      }
      expect(clouds.geometry.drawRange.count).toBeGreaterThanOrEqual(positions.count)
      camera.position.set(1e6, 0, 0)
      camera.updateMatrixWorld()
      layer.update(camera)
      expect(clouds.geometry.drawRange.count).toBe(0)
    } finally {
      layer.dispose()
    }
  })

  it('shares disk noise across galaxies and releases it after the last viewer', () => {
    const home = createGalaxyDisk([new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1)], new Matrix4(), 'real', milkyWayAppearance(new Vector3()))
    const neighbors = createLocalGalaxyLayers(galaxy('andromeda-galaxy'), 'real')
    const disk = home.mesh as Mesh<BufferGeometry, ShaderMaterial>
    const other = neighbors[1]!.mesh as Mesh<BufferGeometry, ShaderMaterial>
    const volume = disk.material.uniforms.volumeMap!.value as Texture
    let freed = 0
    volume.addEventListener('dispose', () => freed++)
    expect(other.material.uniforms.volumeMap!.value).toBe(volume)
    home.dispose()
    expect(freed).toBe(0)
    neighbors.forEach((neighbor) => neighbor.dispose())
    expect(freed).toBe(1)
  })

  it('places each galaxy at its reviewed center and distance', () => {
    expect(galaxies.map(({ id }) => id)).toEqual(['milky-way', 'large-magellanic-cloud', 'small-magellanic-cloud', 'andromeda-galaxy', 'triangulum-galaxy',
      'sagittarius-dwarf-galaxy', 'fornax-dwarf-galaxy', 'sculptor-dwarf-galaxy', 'draco-dwarf-galaxy', 'ursa-minor-dwarf-galaxy', 'carina-dwarf-galaxy',
      'sextans-dwarf-galaxy', 'leo-i-dwarf-galaxy', 'leo-ii-dwarf-galaxy', 'messier-32', 'messier-110', 'ngc-185', 'ngc-147', 'phoenix-dwarf', 'antlia-ii', 'crater-ii',
      'barnards-galaxy', 'ic-10', 'ic-1613', 'wlm', 'leo-a', 'leo-t', 'segue-1', 'reticulum-ii',
      'ngc-300', 'ngc-55', 'ngc-1569', 'messier-81', 'messier-82', 'centaurus-a', 'sculptor-galaxy',
      'ic-342', 'ngc-2403', 'black-eye-galaxy', 'messier-94', 'messier-83', 'pinwheel-galaxy', 'whale-galaxy', 'whirlpool-galaxy', 'ngc-5195', 'messier-106',
      'fireworks-galaxy', 'sunflower-galaxy', 'ngc-6744', 'sombrero-galaxy', 'messier-74', 'ngc-891', 'messier-66', 'messier-65', 'ngc-3628', 'needle-galaxy',
      'messier-58', 'messier-61', 'messier-88', 'messier-90', 'messier-91', 'messier-95', 'messier-96', 'messier-98', 'messier-99', 'messier-108', 'messier-109',
      'ngc-4945', 'circinus-galaxy', 'ngc-1313', 'ngc-247', 'ngc-7793', 'ngc-4449', 'ngc-4214', 'ngc-4236', 'ngc-4244', 'ngc-3109', 'sextans-a', 'sextans-b', 'pegasus-dwarf', 'ngc-1365', 'ngc-1300', 'ngc-1532', 'ngc-1097', 'ngc-1433', 'ngc-1427a', 'antennae-galaxies',
      'messier-49', 'messier-59', 'messier-60', 'messier-85', 'messier-84', 'messier-86', 'messier-87', 'messier-89', 'messier-105', 'ngc-1399', 'ngc-1404', 'ngc-1380', 'ngc-1316', 'ngc-1395', 'spindle-galaxy'])
    // Sagittarius A* lies just below the plane toward l = 0°; Andromeda at l = 121.2°, b = −21.6°.
    const center = galaxy('milky-way')
    expect(Math.hypot(center.x_pc, center.y_pc, center.z_pc)).toBeCloseTo(8277, 0)
    const andromeda = galaxy('andromeda-galaxy')
    expect((Math.atan2(andromeda.y_pc, andromeda.x_pc) * 180 / Math.PI + 360) % 360).toBeCloseTo(121.17, 1)
    expect(Math.asin(andromeda.z_pc / andromeda.galaxy!.distance_pc) * 180 / Math.PI).toBeCloseTo(-21.57, 1)
  })

  it('distinguishes integrated light, enclosed mass and central black holes', () => {
    const nearby = galaxies.slice(21)
    expect(nearby.every((star) => star.absolute_mag === null)).toBe(true)
    // Measurements of NGC 3109's light contradict each other; NGC 1427A has none in RC3.
    expect(nearby.filter((star) => !Number.isFinite(star.galaxy!.population?.absolute_v)).map((star) => star.id)).toEqual(['ngc-3109', 'ngc-1427a'])
    expect(nearby.filter((star) => star.galaxy!.half_light_diameter).map((star) => star.id))
      .toEqual(['wlm', 'leo-a', 'leo-t', 'segue-1', 'reticulum-ii'])
    expect(galaxy('leo-t').galaxy!.total_mass?.scope).toContain('half-light')
    expect(galaxy('messier-81').galaxy!.black_hole_mass?.value_solar).toBe(47_800_000)
    expect(galaxy('messier-81').galaxy!.total_mass).toBeUndefined()
    expect(galaxy('messier-87').galaxy!.galaxy_group?.name).toBe('Virgo Cluster')
    // Catalogs list Messier 61 only as a possible member of the Virgo Cluster.
    expect(galaxy('messier-61').galaxy!.galaxy_group?.name).toBe('M61 Group')
    expect(galaxy('milky-way').galaxy!.galaxy_group?.name).toBe('Local Group')
    expect(galaxy('sextans-a').galaxy!.galaxy_group).toBeUndefined()
    expect(galaxy('centaurus-a').galaxy!.radial_velocity_error_kms).toBeNull()
    expect(galaxies.filter((star) => star.galaxy!.nova_rate)).toHaveLength(15)
    expect(galaxy('andromeda-galaxy').galaxy!.nova_rate).toMatchObject({ per_year: 40, lower_error: 4, upper_error: 5 })
    expect(galaxy('milky-way').galaxy!.nova_rate?.per_year).toEqual([26, 48])
  })

  it('keeps the Centaurus A jets in the same place in radio and X-rays and out of visible light', () => {
    const target = galaxy('centaurus-a') as Parameters<typeof generateLocalGalaxyPuffs>[0]
    const [optical, radio, xray] = (['visible', 'radio', 'x-ray'] as const)
      .map((band) => generateLocalGalaxyPuffs(target, 512, band))
    expect(radio!.centers).toEqual(xray!.centers)
    expect(radio!.centers).toEqual(optical!.centers)
    let jet = 0, lobes = 0
    for (let i = 1; i < radio!.shapes.length; i += 4) {
      if (optical!.shapes[i] === 0 && radio!.shapes[i]! > 0) {
        if (xray!.shapes[i]! > 0) jet++
        else lobes++
      }
    }
    expect(jet).toBeGreaterThan(0)
    expect(lobes).toBeGreaterThan(0)
  })

  it('rejects a position that disagrees with the center and distance', () => {
    const payload = JSON.parse(payloadRaw)
    payload.objects[1].x_pc += 100
    expect(() => parseGalaxyOverlayPayload(payload, manifest)).toThrow(/position/)
  })

  it('tilts a disk by its inclination, with the far side receding', () => {
    const disk = tiltedDisk(60, 0, 90)
    // The line of nodes runs north and stays in the sky plane.
    expect(disk.toSky(1000, 0, 0).map((value) => Math.round(value))).toEqual([0, 1000, 0])
    // Toward the far side (east), the disk is foreshortened by cos i and recedes by sin i.
    const [east, north, depth] = disk.toSky(0, 1000, 0)
    expect(east).toBeCloseTo(500, 6)
    expect(north).toBeCloseTo(0, 6)
    expect(depth).toBeCloseTo(866.03, 1)
    expect(disk.fromSky(500, 300)).toEqual([300, expect.closeTo(1000, 6)])
  })

  it('generates each model as a deterministic prefix, so any detail level is an unbiased subset', () => {
    for (const id of galaxies.slice(1).map((galaxy) => galaxy.id)) {
      const target = galaxy(id) as Parameters<typeof generateLocalGalaxyPuffs>[0]
      const coarse = generateLocalGalaxyPuffs(target, 64)
      const fine = generateLocalGalaxyPuffs(target)
      expect(fine.centers.subarray(0, 64 * 3), id).toEqual(coarse.centers)
      expect(fine.shapes.every(Number.isFinite), id).toBe(true)
      // The culling sphere includes the corners of the rendered quads.
      let reach = 0
      for (let index = 0; index < fine.count; index++) {
        const offset = Math.hypot(...fine.centers.subarray(index * 3, index * 3 + 3))
        reach = Math.max(reach, offset + Math.SQRT2 * fine.shapes[index * 4]!)
      }
      const layers = createLocalGalaxyLayers(galaxy(id), 'real')
      try {
        expect(layers[0]!.mesh.frustumCulled, id).toBe(true)
        expect(layers[0]!.mesh.geometry.boundingSphere!.radius, id).toBeGreaterThanOrEqual(reach)
      } finally {
        layers.forEach((layer) => layer.dispose())
      }
    }
  })

  it.each(['andromeda-galaxy', 'large-magellanic-cloud', 'small-magellanic-cloud', 'triangulum-galaxy',
    ...galaxies.filter((star) => star.galaxy?.disk).map((star) => star.id)])('keeps star-forming regions fixed across bands and separates them from the old field in %s', (id) => {
    const target = galaxy(id) as Parameters<typeof generateLocalGalaxyPuffs>[0]
    const optical = generateLocalGalaxyPuffs(target, 512)
    const uv = generateLocalGalaxyPuffs(target, 512, 'ultraviolet')
    const ir = generateLocalGalaxyPuffs(target, 512, 'far-infrared')
    expect(uv.centers).toEqual(optical.centers)
    expect(ir.centers).toEqual(optical.centers)
    let field = 0
    for (let i = 1; i < optical.shapes.length; i += 4) {
      // The wind is visible in hydrogen, the jet and the Whale Galaxy's halo in radio and X-rays.
      if ((id === 'centaurus-a' || id === 'whale-galaxy') && optical.shapes[i] === 0) {
        expect(uv.shapes[i]).toBe(0)
        expect(ir.shapes[i]).toBe(0)
        continue
      }
      if (ir.shapes[i] === 0) {
        field++
        expect(uv.shapes[i]!).toBeLessThan(optical.shapes[i]!)
      } else {
        expect(uv.shapes[i]!).toBeGreaterThan(optical.shapes[i]!)
      }
    }
    expect(field).toBeGreaterThan(0)
    expect(field).toBeLessThan(optical.count)
  })

  it.each([
    { id: 'andromeda-galaxy', nodes: 38, inclination: 77 },
    { id: 'large-magellanic-cloud', nodes: 122.5, inclination: 34.7 },
    { id: 'triangulum-galaxy', nodes: 22, inclination: 54 },
    // Modeled in the sky frame: no tilted plane.
    { id: 'small-magellanic-cloud', nodes: 90, inclination: 0 },
  ])('keeps the $id disk aligned with its knots and visible without them in gamma rays', ({ id, nodes, inclination }) => {
    const target = galaxy(id)
    const layers = createLocalGalaxyLayers(target, 'real')
    try {
      expect(layers).toHaveLength(2)
      const knots = layers[0]!, disk = layers[1]!
      expect(disk.mesh.position).toEqual(knots.mesh.position)
      const [east, north, away] = skyFrame(target.galaxy!)
      const major = new Vector3(1, 0, 0).applyQuaternion(disk.mesh.quaternion)
      const far = new Vector3(0, 1, 0).applyQuaternion(disk.mesh.quaternion)
      expect(Math.atan2(major.dot(east), major.dot(north)) * 180 / Math.PI).toBeCloseTo(nodes)
      expect(Math.asin(far.dot(away)) * 180 / Math.PI).toBeCloseTo(inclination)
      for (const layer of layers) {
        layer.setVisible([true])
        layer.setBand('gamma')
      }
      expect(knots.mesh.visible).toBe(false)
      expect(disk.mesh.visible).toBe(true)
      knots.setBand('visible')
      expect(knots.mesh.visible).toBe(true)
    } finally {
      layers.forEach((layer) => layer.dispose())
    }
  })

  it('centers the 30 Doradus complex on the selectable Tarantula Nebula in three dimensions', () => {
    const cloud = galaxy('large-magellanic-cloud')
    const nebula = nebulae.objects.find(({ id }) => id === 'tarantula-nebula')!
    const offset = galacticToWorld(nebula).sub(galacticToWorld(cloud))
    const [east, north, away] = skyFrame(cloud.galaxy!)
    const modeled = east.multiplyScalar(TARANTULA[0]).addScaledVector(north, TARANTULA[1]).addScaledVector(away, TARANTULA[2])
    expect(modeled.distanceTo(offset)).toBeLessThan(1)
  })

  it('draws a dwarf’s stars in its published half-light ellipse', () => {
    const sculptor = galaxy('sculptor-dwarf-galaxy') as Parameters<typeof generateLocalGalaxyPuffs>[0]
    const { half_light_radius_pc: scale, ellipticity, position_angle_deg: angle } = sculptor.galaxy.spheroid!
    const puffs = generateLocalGalaxyPuffs(sculptor)
    // Undo the sky frame: world offsets back to east and north, then onto the long and short axes.
    const alpha = sculptor.galaxy.ra_deg * Math.PI / 180
    const delta = sculptor.galaxy.dec_deg * Math.PI / 180
    const toWorld = (equatorial: number[]) => {
      const [x, y, z] = [0, 1, 2].map((row) => [0, 1, 2].reduce((sum, column) => sum + ICRS_TO_GALACTIC_ROWS[row]![column]! * equatorial[column]!, 0))
      return galacticToWorld({ x_pc: x!, y_pc: y!, z_pc: z! })
    }
    const east = toWorld([-Math.sin(alpha), Math.cos(alpha), 0])
    const north = toWorld([-Math.sin(delta) * Math.cos(alpha), -Math.sin(delta) * Math.sin(alpha), Math.cos(delta)])
    const [along, across] = [[] as number[], [] as number[]]
    for (let index = 0; index < puffs.count; index++) {
      const point = new Vector3(...puffs.centers.subarray(index * 3, index * 3 + 3))
      const [e, n] = [point.dot(east), point.dot(north)]
      along.push(Math.abs(e * Math.sin(angle * Math.PI / 180) + n * Math.cos(angle * Math.PI / 180)))
      across.push(Math.abs(e * Math.cos(angle * Math.PI / 180) - n * Math.sin(angle * Math.PI / 180)))
    }
    const median = (values: number[]) => values.sort((first, second) => first - second)[values.length >> 1]!
    // A Plummer profile cut at three scale radii has a median offset along one axis of 0.49 scale radii.
    expect(median(along) / scale).toBeCloseTo(0.49, 1)
    expect(median(across) / median(along)).toBeCloseTo(1 - ellipticity, 1)
  })

  it('lights each dwarf only where telescopes have seen it', () => {
    const shown = (id: string, band: WavelengthBandId) => {
      const [stars, glow] = createLocalGalaxyLayers(galaxy(id), 'real')
      try {
        stars!.setVisible([true])
        stars!.setBand(band)
        // Every dwarf of a kind shares one program: smooth, with clouds, with dust lanes or with the jet of Messier 87.
        const { fragmentShader, uniforms } = (glow!.mesh as Mesh<BufferGeometry, ShaderMaterial>).material
        return { stars: stars!.mesh.visible, fragmentShader, uniforms }
      } finally {
        stars!.dispose()
        glow!.dispose()
      }
    }
    const dwarfs = galaxies.filter(({ galaxy: details }) => details!.spheroid).map(({ id }) => id)
    expect(dwarfs).toHaveLength(34)
    expect(new Set(dwarfs.map((id) => shown(id, 'visible').fragmentShader)).size).toBe(4)
    for (const band of ['ultraviolet', 'visible', 'near-infrared'] as const) expect(shown('draco-dwarf-galaxy', band).stars, band).toBe(true)
    for (const band of ['far-infrared', 'radio', 'x-ray', 'gamma'] as const) expect(shown('draco-dwarf-galaxy', band).stars, band).toBe(false)
    // Only these hold dust, and only Sagittarius glows in gamma rays as a whole.
    expect(dwarfs.filter((id) => 'cloudPlace' in shown(id, 'visible').uniforms)).toEqual(['messier-110', 'ngc-185', 'messier-84', 'ngc-1380', 'ngc-1316'])
    expect(dwarfs.filter((id) => 'jetAxis' in shown(id, 'visible').uniforms)).toEqual(['messier-87'])
    expect(dwarfs.filter((id) => (shown(id, 'gamma').uniforms.diffuse!.value as Vector3).y > 0)).toEqual(['sagittarius-dwarf-galaxy'])
  })

  it('shows galaxies with the Galaxies filter at any distance limit', () => {
    const andromeda = galaxy('andromeda-galaxy')
    expect(isObjectMapVisible(andromeda, new Set(['star']), null, 'sun', 2.5e6, 100, true)).toBe(true)
    expect(isObjectMapVisible(andromeda, new Set(['star']), null, 'sun', 2.5e6, 100, false)).toBe(false)
    expect(isObjectMapVisible(andromeda, new Set(['star']), andromeda.id, 'sun', 2.5e6, 100, false)).toBe(true)
  })

  it('draws a galaxy in the detail its width on screen needs, and the widest disk at half resolution', () => {
    const home = galaxy('milky-way'), target = galaxy('messier-81')
    const layer = createGalaxyLayer('real', [home, target], createMilkyWay('real', [home]))
    try {
      layer.setViewportHeight(900)
      layer.setOpacity(1, 0)
      const center = galacticToWorld(target)
      const radius = target.galaxy!.model_radius_pc
      const camera = new PerspectiveCamera(44, 1.6, 1, 1e9)
      // Radii away, the disk is 2 × 1114 / distance pixels wide.
      const view = (distance: number) => {
        camera.position.copy(center).add(new Vector3(0, 0, distance * radius))
        camera.lookAt(center)
        camera.updateMatrixWorld()
        layer.update(camera)
        const parts = layer.group.children.filter((child) => child.position.equals(center)) as Mesh[]
        const shown = (disk: boolean) => parts.some((part) => part.visible && (part.geometry.type === 'BoxGeometry') === disk)
        return { disk: shown(true), knots: shown(false), parts: parts.length }
      }
      expect(view(2000)).toEqual({ disk: false, knots: false, parts: 2 })
      // Too narrow for its model, it is a dot.
      expect(view(200)).toEqual({ disk: false, knots: false, parts: 2 })
      expect(view(50)).toEqual({ disk: true, knots: true, parts: 2 })
      // Up close the pass holds the disk, and returns it when the galaxy narrows again.
      expect(view(3)).toEqual({ disk: false, knots: true, parts: 1 })
      expect(view(50).parts).toBe(2)
    } finally {
      layer.dispose()
    }
  })

  it('gives models to the widest galaxies of a crowd alone, draws the rest as dots at once, and frees unseen maps', async () => {
    const source = galaxy('messier-83'), home = galaxy('milky-way')
    const radius = source.galaxy!.model_radius_pc
    const crowd = Array.from({ length: 60 }, (_, index) => ({ ...source, y_pc: source.y_pc + index * radius / 4 }))
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, blob: async () => ({}) })))
    vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 4, height: 4, close() {} })))
    const layer = createGalaxyLayer('real', [home, ...crowd], createMilkyWay('real', [home]))
    try {
      layer.setViewportHeight(900)
      layer.setOpacity(1, 0)
      const camera = new PerspectiveCamera(44, 1.6, 1, 1e9)
      const look = (target: Vector3, distance: number) => {
        camera.position.copy(target).add(new Vector3(0, distance * radius, 0))
        camera.up.set(0, 0, 1)
        camera.lookAt(target)
        camera.updateMatrixWorld()
        layer.update(camera)
      }
      const disks = () => (layer.group.children as Mesh<BufferGeometry, ShaderMaterial>[]).filter((child) => child.geometry.type === 'BoxGeometry' && child.material.uniforms.structureMap)
      const shown = () => disks().filter((disk) => disk.visible).length
      const maps = () => disks().filter((disk) => disk.material.uniforms.structureMap!.value).length
      const wait = () => new Promise((resolve) => setTimeout(resolve))
      const middle = galacticToWorld(crowd[30]!)
      look(middle, 1000)
      expect(shown()).toBe(0)
      expect(fetch).not.toHaveBeenCalled()
      look(middle, 40)
      expect(shown()).toBeGreaterThan(0)
      expect(shown()).toBeLessThanOrEqual(24)
      await wait()
      expect(maps()).toBe(shown())
      // Seen from the other end, others are the widest; the maps kept stay within the budget.
      for (const index of [0, 59]) {
        look(galacticToWorld(crowd[index]!), 12)
        await wait()
        layer.update(camera)
        expect(maps()).toBeLessThanOrEqual(24)
      }
    } finally {
      layer.dispose()
      vi.unstubAllGlobals()
    }
  })

  it('reaches beyond the furthest galaxy only with galaxies shown and no distance limit', () => {
    expect(maxOrbitDistancePc(Infinity, true) * LIGHT_YEARS_PER_PARSEC).toBeCloseTo(95_000_000)
    expect(maxOrbitDistancePc(1000, true)).toBe(maxOrbitDistancePc(1000))
    expect(maxOrbitDistancePc(Infinity)).toBe(maxOrbitDistancePc(1000))
  })
})
