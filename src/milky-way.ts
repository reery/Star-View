import {
  BufferAttribute, BufferGeometry, Camera, Color, CustomBlending, DataTexture, DynamicDrawUsage, FloatType, InstancedBufferAttribute, InstancedBufferGeometry,
  LinearFilter, LinearMipmapLinearFilter, Matrix4, Mesh, OneFactor, OneMinusSrcAlphaFactor, PlaneGeometry, Points, ShaderMaterial, Vector3, WebGLRenderTarget, ZeroFactor,
  type WebGLRenderer,
} from 'three'
import { galacticToWorld, type StarColorMode } from './astronomy'
import type { Star } from './catalog-model'
import { atHalfResolution, createGalaxyDisk, diskRay, type DiskAppearance, type DiskProfiles } from './galaxy-disk'
import type { GalaxyComponent, MilkyWayModel } from './galaxy-layer'
import { ARMS, armRadius, GALACTIC_CENTER, R0_PC, SUN_HEIGHT_PC } from './milky-way-arms'
import { acquireVolumeNoise, nebulaVolumeNoise, seededRandom } from './nebula-layer'
import { GALAXY_BANDS, wavelengthBandColor } from './wavelength-vision'

const DEG = Math.PI / 180

// Display contrasts, following NASA's Multiwavelength Milky Way. The field
// includes luminous evolved stars. Knots trace young associations and H II.
const PROFILES: DiskProfiles = {
  visible:         { central: 1,    disk: 1,    young: 1,    knots: 1,    field: 1 },
  ultraviolet:     { central: .08,  disk: .1,   young: 1.7,  knots: 2,    field: .08 },
  'near-infrared': { central: 1.25, disk: 1.27, young: .15,  knots: .14,  field: 1.1 },
  'far-infrared':  { central: 0,    disk: 0,    young: .14,  knots: .8,   field: 0 },
  radio:           { central: .28,  disk: .43,  young: .21,  knots: .56,  field: 0 },
  'x-ray':         { central: .48,  disk: .09,  young: .08,  knots: .25,  field: .04 },
  gamma:           { central: .23,  disk: .14,  young: .08,  knots: .13,  field: 0 },
}

// Heliocentric Galactic pc, rounded from the nebula overlay. Surround the
// actual nebulae with associations, so their light survives the catalog fade.
const COMPLEXES = [
  [8103, 7601, 0], [3528, 4101, -38], [255, 1376, 24], [711, -2240, -26], [1097, -4302, -26], // W49A, W51, Cygnus X, Carina, RCW 49
  [1227, 128, -25], [1623, 495, 24], [-1271, -634, -50], [-1460, 1474, 33], [-1510, 1398, 33], // Lagoon, Eagle, Rosette, Heart, Soul
] as const

// The dark clouds that shape the Sun's sky: Galactic longitude and latitude (deg), distance, radius along
// and across the plane (pc), and optical depth. Places follow the molecular cloud overlay; the Cygnus Rift,
// beyond its reach, lies 600 to 800 pc away. Sizes and depths are display values.
const LOCAL_CLOUDS = [
  [356, 13, 145, 24, 11, 1.3], [1, 5, 156, 17, 5, 1.5], [338, 14, 165, 24, 11, .7], [343, 4, 187, 26, 7, .8], // Ophiuchus, Pipe, Lupus, Norma
  [27, 5, 250, 34, 12, 1.9], [20, 1, 230, 20, 6, .8], [45, 7, 229, 30, 9, 1.1], [46, -1, 392, 40, 10, 1.1], // Serpens–Aquila Rift
  [62, 3, 500, 62, 13, 1.2], [78, 1, 700, 78, 19, 1.6], [114, 12, 335, 46, 24, .6], // Vulpecula, Cygnus Rift, Cepheus
  [302, -1, 190, 13, 7, 2], [299, -14, 185, 15, 9, .7], [313, 4, 198, 22, 6, .9], [262, -6, 318, 30, 10, .6], // Coalsack, Chamaeleon, Circinus, Vela
  [171, -15, 147, 17, 9, 1.2], [159, -20, 293, 17, 10, .9], [206, -16, 400, 25, 17, .8], // Taurus, Perseus, Orion
] as const

const smoothstep = (from: number, to: number, value: number) => {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)))
  return t * t * (3 - 2 * t)
}

// The outer disk bends northward at l = 90° (Lemasle et al. 2022). Distances in pc.
const warp = (r: number, y: number) => -0.052 * y * smoothstep(9000, 16000, r)

const MAP_SIZE = 512
const MAP_KPC = 36

/** Tileable fractal noise from -1 to 1, as a lookup in cells of the arm map. */
function tiledNoise() {
  const random = seededRandom(0x6a1a)
  const tile = new Float32Array(MAP_SIZE * MAP_SIZE)
  for (const [cells, weight] of [[16, 0.42], [32, 0.3], [64, 0.18], [128, 0.1]] as const) {
    const lattice = Float32Array.from({ length: cells * cells }, () => random() * 2 - 1)
    const scale = cells / MAP_SIZE
    for (let y = 0; y < MAP_SIZE; y++) {
      const y0 = Math.floor(y * scale), v = smoothstep(0, 1, y * scale - y0)
      const top = y0 * cells, bottom = (y0 + 1) % cells * cells
      for (let x = 0; x < MAP_SIZE; x++) {
        const x0 = Math.floor(x * scale), x1 = (x0 + 1) % cells, u = smoothstep(0, 1, x * scale - x0)
        const a = lattice[top + x0]! + (lattice[top + x1]! - lattice[top + x0]!) * u
        const b = lattice[bottom + x0]! + (lattice[bottom + x1]! - lattice[bottom + x0]!) * u
        tile[y * MAP_SIZE + x]! += 1.9 * weight * (a + (b - a) * v)
      }
    }
  }
  return (x: number, y: number) => tile[(Math.round(y) & MAP_SIZE - 1) * MAP_SIZE + (Math.round(x) & MAP_SIZE - 1)]!
}

// The disk from above, once per session: young light, dust, the old stars' arms and H II regions.
// Differential rotation shears clouds into feathers along the arms, so the noise is averaged along them.
let sharedArmMap: DataTexture | undefined
function armMap(): DataTexture {
  if (sharedArmMap) return sharedArmMap
  const noise = tiledNoise()
  const radii = ARMS.map((arm) => Float32Array.from({ length: arm.drawn[1] - arm.drawn[0] + 2 }, (_, i) => armRadius(arm, arm.drawn[0] + i)))
  const data = new Uint8Array(4 * MAP_SIZE * MAP_SIZE)
  const texel = MAP_KPC / MAP_SIZE
  for (let row = 0, index = 0; row < MAP_SIZE; row++) {
    const y = (row + 0.5) * texel - MAP_KPC / 2
    for (let column = 0; column < MAP_SIZE; column++, index += 4) {
      const x = (column + 0.5) * texel - MAP_KPC / 2
      const r = Math.hypot(x, y)
      const rim = 1 - smoothstep(14, 17.5, r)
      if (rim === 0) continue
      const ux = x / r, uy = y / r
      let feather = 0, spur = 0
      for (let k = -4; k <= 4; k++) {
        // About 14° and 35° of pitch, trailing the rotation.
        feather += noise(column + k * 2.6 * (-.24 * ux - .97 * uy), row + k * 2.6 * (-.24 * uy + .97 * ux))
        spur += noise(row + k * 1.5 * (-.57 * uy + .82 * ux) + 97, column + k * 1.5 * (-.57 * ux - .82 * uy) + 211)
      }
      feather /= 5; spur /= 5.5
      const wander = .26 * noise(column * .4 + 31, row * .4 + 77) + .12 * feather
      const beta = Math.atan2(-y, x) / DEG
      let young = 0, lanes = 0, old = 0
      for (const [i, arm] of ARMS.entries()) {
        const [start, end] = arm.drawn
        for (let turn = beta + 360 * Math.ceil((start - beta) / 360); turn <= end; turn += 360) {
          const at = turn - start, whole = Math.floor(at)
          const path = radii[i]![whole]! + (radii[i]![whole + 1]! - radii[i]![whole]!) * (at - whole)
          const away = r - path - wander * Math.min(1, r / 6)
          if (Math.abs(away) > 2.6) continue
          const weight = Math.min(1, at / 30, (end - turn) / 30) * Math.sqrt(arm.strength)
          // Reid et al.: width 336 pc at the Sun, growing 36 pc per kpc.
          const width = Math.max(.24, .336 + .036 * (r - R0_PC / 1000))
          young += weight * Math.exp(-((away / (1.25 * width)) ** 2))
          // Gas piles up along the inner edge.
          lanes += weight * Math.exp(-(((away + .85 * width) / (.8 * width)) ** 2))
          old += weight * Math.exp(-((away / (2.4 * width)) ** 2))
        }
      }
      // The long bar lies at 29 degrees to the Sun–center line (Wegg et al. 2015). Two dust
      // lanes follow its leading edges into the central molecular zone.
      const along = .875 * x - .485 * y, across = .485 * x + .875 * y
      const lane = Math.exp(-(((across - .69 * along / (1 + Math.abs(along) / 1.15)) / (.2 + .06 * spur)) ** 2)) * (1 - smoothstep(3.2, 4.6, Math.abs(along)))
      const disk = smoothstep(2.6, 4.6, r) * Math.exp(-Math.max(0, r - 5) / 8.5) * rim
      const store = (channel: number, value: number) => { data[index + channel] = 255 * Math.min(1, Math.max(0, value)) }
      store(0, .62 * disk * (young * Math.exp(.62 * feather + .4 * spur) + .1 * Math.exp(feather)))
      store(1, .5 * (disk * (lanes * Math.exp(.7 * feather + .55 * spur) + .2 * Math.exp(1.3 * spur + .6 * feather))
        + .42 * lane * Math.exp(.8 * feather) + .5 * Math.exp(-((r / .28) ** 2))))
      store(2, .5 * old * disk)
      store(3, disk * young * smoothstep(.35, 1.5, spur + .6 * feather))
    }
  }
  sharedArmMap = new DataTexture(data, MAP_SIZE, MAP_SIZE)
  sharedArmMap.magFilter = LinearFilter
  sharedArmMap.minFilter = LinearMipmapLinearFilter
  sharedArmMap.generateMipmaps = true
  sharedArmMap.needsUpdate = true
  return sharedArmMap
}

// Individual lights that the marched glow cannot resolve: stars of the disk and bulge, young
// clusters along the arms and H II regions. Positions in disk pc fit in signed 16 bits,
// radii, intensities and populations in bytes.
function lightGeometry(nucleus: Vector3) {
  const random = seededRandom(0x6a1a)
  const scatter = () => (random() + random() + random() - 1.5) * 2
  const FIELD = 0, YOUNG = 1, HII = 2
  const fieldCount = 30000, nearCount = 26000, centralCount = 14000, armCount = 9000
  const count = fieldCount + nearCount + centralCount + armCount + COMPLEXES.length * 64
  const positions = new Int16Array(3 * count)
  const properties = new Uint8Array(3 * count)
  let index = 0
  function add(x: number, y: number, z: number, radius: number, strength: number, population: number) {
    positions.set([x, y, z], index)
    properties.set([radius, Math.min(255, strength * 255), population], index)
    index += 3
  }
  for (let i = 0; i < fieldCount; i++) {
    const angle = random() * Math.PI * 2
    const r = 15000 * random() ** .72
    const y = r * Math.sin(angle)
    add(r * Math.cos(angle), y, warp(r, y) + scatter() * (random() < .2 ? 700 : 240), 4 + random() ** 3 * 12,
      (.24 + random() ** 7 * .76) * Math.exp(-r / 14000), FIELD)
  }
  // Small enough to vanish from outside, these dust the Sun's sky with faint stars beyond the catalogs.
  for (let i = 0; i < nearCount; i++) {
    const angle = random() * Math.PI * 2
    const r = 300 + 3700 * random() ** .7
    add(R0_PC + r * Math.cos(angle), r * Math.sin(angle), scatter() * (200 + .16 * r), 1 + random() * 2, .08 + random() ** 7 * .5, random() < .7 ? FIELD : YOUNG)
  }
  for (let i = 0; i < centralCount; i++) {
    const along = scatter() * 1510, across = scatter() * 620
    add(.875 * along + .485 * across + nucleus.x * 1000, -.485 * along + .875 * across + nucleus.y * 1000,
      scatter() * 505 + nucleus.z * 1000, 3 + random() * 5, .1 + .36 * random() ** 4, FIELD)
  }
  // Clusters gather in associations of nine along the arms.
  let site = [0, 0, 0], power = 0, ionized = false
  for (let i = 0; i < armCount; i++) {
    if (i % 9 === 0) {
      const arm = ARMS[Math.floor(random() * ARMS.length)]!
      const beta = arm.drawn[0] + random() * (arm.drawn[1] - arm.drawn[0])
      const r = armRadius(arm, beta) * 1000 + scatter() * 420
      const y = -r * Math.sin(beta * DEG)
      site = [r * Math.cos(beta * DEG), y, warp(r, y) + scatter() * 60]
      power = Math.sqrt(arm.strength) * (.25 + .75 * random() ** 2) * Math.exp(-Math.max(0, r - 5200) / 9000)
      ionized = random() < .3
    }
    add(site[0]! + scatter() * 90, site[1]! + scatter() * 90, site[2]! + scatter() * 35,
      ionized && i % 3 === 0 ? 14 + random() * 22 : 4 + random() ** 3 * 14, power * (.1 + .6 * random() ** 2), ionized && i % 3 === 0 ? HII : YOUNG)
  }
  for (const [x, y, z] of COMPLEXES) {
    for (let j = 0; j < 64; j++) {
      const width = j === 0 ? 0 : 6 + random() * 57
      add(R0_PC - x + scatter() * width, -y + scatter() * width, SUN_HEIGHT_PC + z + scatter() * width,
        4 + 13 * random(), .06 + .2 * random(), j % 3 ? YOUNG : HII)
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(positions, 3))
  geometry.setAttribute('light', new BufferAttribute(properties, 3))
  return geometry
}

function milkyWayLights(mode: StarColorMode, nucleus: Vector3): GalaxyComponent {
  const uniforms = {
    opacity: { value: 1 }, height: { value: 1 },
    colors: { value: [new Color(), new Color(), new Color()] as const },
    extinction: { value: 1 },
  }
  const material = new ShaderMaterial({
    uniforms, transparent: true, premultipliedAlpha: true, depthWrite: false, toneMapped: false,
    vertexShader: `
      attribute vec3 light;
      uniform float height, opacity, extinction;
      uniform vec3 colors[3];
      varying vec4 tint;
      void main() {
        vec4 at = modelViewMatrix * vec4(position, 1.);
        gl_Position = projectionMatrix * at;
        float span = projectionMatrix[1][1] * light.x / max(1., -at.z);
        float diameter = height * span;
        gl_PointSize = clamp(diameter, 2.2, light.z == 2. ? 9. : 3.4);
        // The marched glow takes over up close, and fine lights merge into it far away.
        float alpha = light.y / 255. * opacity * min(1., diameter * diameter * .16) * (light.z == 2. ? 1. - smoothstep(.005, .02, span) : 1. - smoothstep(.02, .07, span));
        // Dim each light by the dust layer between it and the camera.
        float eyeZ = -dot(modelViewMatrix[2].xyz, modelViewMatrix[3].xyz);
        float rise = position.z - eyeZ;
        float column = abs(rise) < 1. ? 1. - pow(tanh(eyeZ / 90.), 2.) : 90. * (tanh(position.z / 90.) - tanh(eyeZ / 90.)) / rise;
        alpha *= 2.6 * exp(-.0009 * extinction * column * length(at.xyz));
        vec3 color = colors[int(light.z)];
        if (alpha < .002 || color.r + color.g + color.b == 0.) gl_Position = vec4(2., 2., 2., 1.);
        tint = vec4(color, .6 * max(max(color.r, color.g), color.b)) * alpha;
      }
    `,
    fragmentShader: `
      varying vec4 tint;
      void main() {
        vec2 p = gl_PointCoord * 2. - 1.;
        gl_FragColor = tint * max(0., 1.05 * exp(-3. * dot(p, p)) - .05);
      }
    `,
  })
  const geometry = lightGeometry(nucleus)
  const mesh = new Points(geometry, material)
  let band: keyof DiskProfiles = 'visible'
  function recolor() {
    const [field, young, knots] = uniforms.colors.value
    const profile = PROFILES[band]
    if (band === 'visible') {
      const vivid = mode === 'exaggerated'
      field.setRGB(1, .9, vivid ? .69 : .8)
      young.setRGB(vivid ? .55 : .7, vivid ? .69 : .8, 1)
      knots.setRGB(1, vivid ? .28 : .48, vivid ? .46 : .58)
    } else {
      wavelengthBandColor(band, 1, field).convertLinearToSRGB()
      wavelengthBandColor(band, 0, young).convertLinearToSRGB()
      knots.copy(young)
    }
    field.multiplyScalar(profile.field)
    young.multiplyScalar(profile.young)
    knots.multiplyScalar(profile.knots)
    uniforms.extinction.value = GALAXY_BANDS[band].dust
  }
  recolor()
  return {
    mesh,
    setVisible(shown) { mesh.visible = !!shown[0] },
    setOpacity(value) { uniforms.opacity.value = value },
    setViewportHeight(value) { uniforms.height.value = value },
    updateDetail(camera) {
      // Skip the lights once even the nearest have merged into the glow.
      const distance = mesh.position.distanceTo(camera.position) - 18000
      const pixels = uniforms.height.value * camera.projectionMatrix.elements[5]!
      geometry.setDrawRange(0, distance > 165 * pixels ? 0 : Infinity)
    },
    setBand(value) { band = value; recolor() },
    setColorMode(value) { mode = value; recolor() },
    dispose() { geometry.dispose(); material.dispose() },
  }
}

// Dust patches and glowing wisps are objects of their own: each keeps its place, size and painted shape, so it
// looks the same however the camera moves. Four numbers place one (disk kpc and radius) and four describe it
// (picture, flatness, strength, and the turn of its picture in the plane; the sign of the strength marks glow).
const PICTURES = 8
const PICTURE_SIZE = 512
const DUST_COUNT = 11000
const WISP_COUNT = 7000
const CLUMP_COUNT = 9

function cloudObjects() {
  const random = seededRandom(0x6a1a)
  const scatter = () => (random() + random() + random() - 1.5) * 2
  const map = armMap().image.data as Uint8Array
  const total = DUST_COUNT + WISP_COUNT + LOCAL_CLOUDS.length * CLUMP_COUNT
  const width = 256
  const data = new Float32Array(width * Math.ceil(2 * total / width) * 4)
  const positions = new Float32Array(3 * total)
  let index = 0
  function add(x: number, y: number, z: number, radius: number, flatness: number, strength: number) {
    positions.set([x, y, z], 3 * index)
    // Along the arms, which trail the rotation by some 12 degrees.
    const turn = -Math.atan2(-x - 0.21 * y, y - 0.21 * x)
    data.set([x, y, z, radius, Math.floor(random() * PICTURES) + (random() < 0.5 ? 0.5 : 0), flatness, strength, turn + (random() - 0.5) * 0.9], 8 * index++)
  }
  // Patches gather where the arm map holds dust, and wisps where it holds young stars.
  function place(channel: number): [number, number, number] {
    for (;;) {
      const x = (random() * 2 - 1) * 16.5, y = (random() * 2 - 1) * 16.5
      const texel = 4 * (Math.floor((y / MAP_KPC + 0.5) * MAP_SIZE) * MAP_SIZE + Math.floor((x / MAP_KPC + 0.5) * MAP_SIZE)) + channel
      if (random() < (map[texel]! / 255 * 1.5) ** 1.8) return [x, y, warp(Math.hypot(x, y) * 1000, y * 1000) / 1000]
    }
  }
  for (let i = 0; i < DUST_COUNT; i++) {
    const [x, y, z] = place(1)
    const radius = 0.1 + 0.32 * random() ** 2
    // The Sun sits in a cavity with little dust.
    const cavity = smoothstep(0.5, 1.5, Math.hypot(x - R0_PC / 1000, y))
    add(x, y, z + scatter() * 0.07, radius, 0.5 + 0.3 * random(), (0.22 + 0.95 * random() ** 1.5) * cavity + 1e-4)
  }
  for (let i = 0; i < WISP_COUNT; i++) {
    const [x, y, z] = place(0)
    add(x, y, z + scatter() * 0.045, 0.14 + 0.34 * random() ** 2, 0.45 + 0.3 * random(), -(0.5 + random()))
  }
  for (const [l, b, distance, wide, high, depth] of LOCAL_CLOUDS) {
    const flat = distance * Math.cos(b * DEG)
    for (let i = 0; i < CLUMP_COUNT; i++) {
      add((R0_PC - flat * Math.cos(l * DEG) + scatter() * wide * 1.1) / 1000, (-flat * Math.sin(l * DEG) + scatter() * wide * 1.1) / 1000,
        (SUN_HEIGHT_PC + distance * Math.sin(b * DEG) + scatter() * high * 0.5) / 1000, wide * (0.6 + 1.1 * random()) / 1000, Math.min(1, 1.2 * high / wide), (0.16 + 0.34 * random()) * depth)
    }
  }
  const texture = new DataTexture(data, width, data.length / width / 4)
  texture.type = FloatType
  texture.needsUpdate = true
  return { total, positions, texture }
}

/** Farthest first, by a counting sort over the logarithm of distance. */
function sortFarthestFirst(positions: Float32Array, eye: Vector3, order: Float32Array, keys: Uint16Array, counts: Uint32Array) {
  counts.fill(0)
  for (let i = 0; i < keys.length; i++) {
    const x = positions[3 * i]! - eye.x, y = positions[3 * i + 1]! - eye.y, z = positions[3 * i + 2]! - eye.z
    const key = Math.max(0, Math.min(counts.length - 2, Math.floor((14 - Math.log2(x * x + y * y + z * z + 1e-4)) * 2340)))
    keys[i] = key
    counts[key + 1]!++
  }
  for (let i = 1; i < counts.length; i++) counts[i]! += counts[i - 1]!
  for (let i = 0; i < keys.length; i++) order[counts[keys[i]!]!++] = i
}

// The smooth light of the Galaxy along a ray, with the haze between its clouds, up to a stop and in all.
const smoothLight = `
  uniform vec3 nucleus;
  uniform sampler2D armMap;
  const mat2 barFrame = mat2(.87462, .48481, -.48481, .87462);
  const vec3 SUN = vec3(${R0_PC / 1000}, 0., ${SUN_HEIGHT_PC / 1000});
  // Scale heights of the gas, the thin and the thick stellar disk, kpc.
  const vec3 HEIGHTS = vec3(.06, .3, .95);
  const float NEAR = .25;
  // Share of each layer below a height, with density (1 + z²)^-1.5.
  vec3 below(float z) { vec3 x = z / HEIGHTS; return x * inversesqrt(1. + x * x); }
  // Height above the disk, which bends at its rim.
  float overDisk(vec3 p) { return p.z + .052 * p.y * smoothstep(9., 16., length(p.xy)); }
  ${diskRay(17.2)}
  vec3 reddening, young, oldInner, oldOuter, ionized;
  float gasGlow, core;
  void mixPalette() {
    reddening = absorption * (visibleLight ? vec3(.85, 1., 1.15) : vec3(1.));
    young = visibleLight ? mix(vec3(.74, .85, 1.), vec3(.56, .72, 1.), vivid) : shortColor;
    oldInner = visibleLight ? mix(vec3(1., .88, .75), vec3(1., .78, .55), vivid) : longColor;
    oldOuter = visibleLight ? mix(vec3(.96, .95, .95), vec3(.88, .91, 1.), vivid) : longColor;
    ionized = visibleLight ? mix(vec3(1., .55, .62), vec3(1., .34, .47), vivid) : shortColor;
    // Seen from inside, the old stars look paler, as in photographs of the sky. Within the plane itself, the light of
    // countless ordinary stars also outshines the blue ones.
    if (visibleLight) {
      oldInner = mix(mix(oldInner, vec3(1., .9, .77), .75 * immersed), vec3(1., .84, .62), .6 * within);
      young = mix(young, vec3(1., .84, .66), .6 * within);
      ionized = mix(ionized, vec3(1., .66, .5), .6 * within);
      oldOuter = mix(oldOuter, vec3(1., .84, .62), .75 * within);
    }
    gasGlow = farIR ? 1.5 : radio ? .8 : gamma ? .9 : 0.;
  }
  vec3 lightAlong(vec3 dir, float stop, float pixel, const int steps, out vec3 front, out vec3 transmission, out vec3 clear) {
    vec3 origin = eye - nucleus;
    float along = -dot(origin, dir);
    float b = length(origin + dir * along);
    // Project the thin bar and thicker, peanut-shaped inner bulge in their own frames.
    vec3 axis = vec3(3.95, .63, .24);
    vec3 p = vec3(barFrame * origin.xy, origin.z) / axis;
    vec3 d = normalize(vec3(barFrame * dir.xy, dir.z) / axis);
    vec3 hit = p - d * dot(p, d);
    float longBar = exp(-hit.x * hit.x * hit.x * hit.x - dot(hit.yz, hit.yz));
    vec3 scale = axis / vec3(1.46, .71, .58);
    p *= scale;
    d = normalize(d * scale);
    hit = p - d * dot(p, d);
    float waist = (abs(hit.x) - .32 - .46 * abs(hit.z)) / .74;
    hit.z /= 1. + .42 * exp(-waist * waist);
    core = 2.4 * exp(-b * 5.) + .9 * exp(-b * 1.55);
    float warm = weights.x * (core + 2.9 * exp(-length(hit)) + 1.1 * longBar + .034 * exp(-b / 4.1));
    vec3 light = front = vec3(0.);
    transmission = clear = vec3(1.);
    // The bulge's light lies around its closest point. Skip the part behind the camera.
    float unseen = smoothstep(along - 1.6, along + 1.6, 0.), passed = unseen;
    vec2 range = crossing(dir, 3.4);
    if (range.y > range.x) {
      float flatness = sqrt(1. - dir.z * dir.z);
      float apart = smoothstep(1., 6., length(eye - SUN));
      float growth = log((range.y + NEAR) / (range.x + NEAR)) / float(steps);
      float s0 = range.x, h0 = overDisk(eye + dir * s0);
      passed = smoothstep(along - 1.6, along + 1.6, s0);
      light = warm * (passed - unseen) * oldInner;
      for (int i = 0; i < steps; i++) {
        float s1 = (range.x + NEAR) * exp(growth * float(i + 1)) - NEAR;
        float size = s1 - s0, s = .5 * (s0 + s1);
        // Heights at both ends of a step join it to its neighbors exactly, also where the disk is warped. Otherwise
        // light would be missing or doubled between them, as ripples that travel during a zoom.
        float h1 = overDisk(eye + dir * s1), climb = h1 - h0;
        vec3 parts = below(.5 * (h0 + h1));
        parts = abs(climb) < .008 ? size * (1. - parts * parts) * sqrt(1. - parts * parts)
          : (below(h1) - below(h0)) * HEIGHTS * size / climb;
        // A step across a whole layer sees what lies where the ray crosses the plane.
        float crossed = s0 + size * clamp(abs(climb) < 1e-5 ? .5 : -h0 / climb, 0., 1.);
        vec2 stars = eye.xy + dir.xy * mix(s, crossed, smoothstep(.5, 2., abs(climb) / HEIGHTS.y));
        vec2 dusty = eye.xy + dir.xy * mix(s, crossed, smoothstep(.5, 2., abs(climb) / HEIGHTS.x));
        float r = length(stars);
        // Thin out before the edge of the marched space.
        parts *= (1. - smoothstep(1., 3.2, abs(.5 * (h0 + h1)))) * (1. - smoothstep(12.5, 17., r));
        vec4 gas = textureLod(armMap, dusty / ${MAP_KPC}. + .5, log2(max(max(1.3 * s * pixel, .4 * min(size, HEIGHTS.x * 3. / max(abs(dir.z), 1e-3)) * flatness) * ${(MAP_SIZE / MAP_KPC).toFixed(3)}, 1.)));
        float sunward = length(dusty - SUN.xy);
        float dust = 2.4 * gas.g * smoothstep(.15, 1.3, sunward), depth = dust * parts.x;
        // Nearby stars are single points, not a glow.
        float merged = s * s / (s * s + .35), lit = mix(.12 + .88 * smoothstep(.3, 3., sunward), 1., apart);
        vec3 block = exp(-reddening * depth), tint = transmission * (.5 + .5 * block);
        float next = smoothstep(along - 1.6, along + 1.6, s1);
        vec3 oldLight = weights.y * merged * exp(-r / 3.6) * mix(oldInner, oldOuter, smoothstep(3., 11., r));
        vec2 oldLayers = vec2(1.5 * (1. + 1.9 * gas.b), .26);
        vec3 gasLight = weights.z * merged * mix(1., s * s / (s * s + 2.2), within) * lit * (4.6 * gas.r * young + 2. * gas.a * ionized) + gasGlow * dust * longColor;
        light += tint * (warm * (next - passed) * oldInner + oldLight * dot(oldLayers, parts.yz) + gasLight * parts.x);
        if (stop > s0) {
          // Each layer's light lies where the ray crosses it, not evenly along a step that can span kiloparsecs. Spread
          // evenly, a cloud got back all or none of the light around it as the steps moved with the camera.
          float cut = min(stop, s1);
          vec3 shares = cut == s1 ? vec3(1.) : abs(climb) < .008 ? vec3((cut - s0) / size)
            : clamp((below(overDisk(eye + dir * cut)) - below(h0)) / (below(h1) - below(h0) + sign(climb) * 1e-6), 0., 1.);
          front += tint * (warm * (smoothstep(along - 1.6, along + 1.6, cut) - passed) * oldInner + oldLight * dot(oldLayers, parts.yz * shares.yz) + gasLight * parts.x * shares.x);
          clear *= exp(-reddening * depth * shares.x);
        }
        transmission *= block;
        passed = next;
        s0 = s1;
        h0 = h1;
      }
    }
    vec3 rest = transmission * warm * (1. - passed) * oldInner;
    front += rest * smoothstep(along - 1.6, along + 1.6, stop) * step(range.y, stop);
    return light + rest;
  }
`

const uniformNames = 'uniform float vivid, absorption, immersed, within; uniform bool visibleLight, farIR, radio, xray, gamma; uniform vec3 weights, shortColor, longColor;'

/** Optical depth of a cloud picture's thickest dust, and the least that is drawn. */
const THICKEST = '6.', THINNEST = '.004'

function cloudLayer(shared: Record<string, { value: unknown }>) {
  const noise = acquireVolumeNoise()
  const pictures = new WebGLRenderTarget(PICTURE_SIZE * 4, PICTURE_SIZE * 2, {
    depthBuffer: false, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, generateMipmaps: true,
  })
  pictures.texture.anisotropy = 4
  // Each picture holds a cloud's depth, its wisps of light, and how light from above falls on it.
  const painter = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
    uniforms: { volumeMap: { value: noise.volumeMap }, packedMap: { value: noise.packedMap } }, depthTest: false, depthWrite: false, toneMapped: false,
    vertexShader: 'varying vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: `
      varying vec2 at;
      ${nebulaVolumeNoise}
      const mat3 turn = mat3(.64, .48, -.6, -.6, .8, 0., .48, .36, .8);
      // Each level is turned and pushed along by the last, in three independent directions so that it swirls.
      vec2 turbulence(vec3 p, float size) {
        float total = 0., broad = 0., strength = 1.;
        for (int i = 0; i < 7; i++) {
          p = turn * p;
          vec3 level = field(p / (32. * size) + float(i) * .37).rgb;
          total += strength * level.r;
          if (i == 0) broad = total;
          p += .45 * size * level.gbr;
          size *= .42;
          strength *= .72;
        }
        return vec2(total, total - broad);
      }
      void main() {
        vec2 cell = vec2(4., 2.) * at;
        vec2 p = fract(cell) * 2. - 1.;
        vec3 q = vec3(p * .34, 3.7 * (floor(cell.x) + 4. * floor(cell.y)));
        vec2 folds = turbulence(q, .24);
        float r2 = dot(p, p);
        // The edge lies in the noise itself, so it frays instead of ending in a circle.
        float edge = 3.4 * r2 * r2, rim = 1. - smoothstep(.72, .98, r2);
        float depth = exp(7. * folds.x - .35 - edge) * rim;
        float wisps = exp(3. * folds.y - 1.8 * folds.x - 2.6 * r2) * rim;
        float relief = exp(2.6 * (folds.x - turbulence(q + vec3(.012, .05, 0.), .24).x));
        gl_FragColor = vec4(min(1., depth / 6.), min(1., wisps / 3.), clamp(relief, 0., 3.) / 3., 1.);
      }
    `,
  }))
  painter.frustumCulled = false
  const { total, positions, texture } = cloudObjects()
  const geometry = new InstancedBufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3))
  geometry.setIndex([0, 1, 2, 0, 2, 3])
  const order = new InstancedBufferAttribute(new Float32Array(total), 1)
  order.setUsage(DynamicDrawUsage)
  geometry.setAttribute('order', order)
  geometry.instanceCount = total
  const material = new ShaderMaterial({
    uniforms: { ...shared, objects: { value: texture }, pictures: { value: pictures.texture } },
    transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
    // Color gains light and loses what the cloud hides. Alpha keeps the share of light still let through.
    blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneMinusSrcAlphaFactor,
    vertexShader: `
      ${uniformNames}
      uniform highp sampler2D objects;
      attribute float order;
      vec3 eye;
      ${smoothLight}
      varying vec4 spots; // in the upright and in the lying picture
      flat varying vec4 parts; // strength of the upright and of the lying picture, their mix, and 1 for dust
      flat varying vec2 cell; // middle of the picture among all
      varying vec3 front, behind, shine;
      void main() {
        eye = -modelViewMatrix[3].xyz * mat3(modelViewMatrix) * .001;
        int index = int(order) * 2;
        ivec2 size = textureSize(objects, 0);
        vec4 place = texelFetch(objects, ivec2(index % size.x, index / size.x), 0);
        vec4 look = texelFetch(objects, ivec2((index + 1) % size.x, (index + 1) / size.x), 0);
        vec3 view = place.xyz - eye;
        float s = length(view), radius = place.w;
        view /= s;
        // Upright from the side, spread out in the plane from above.
        float lying = smoothstep(.3, .62, abs(view.z));
        vec3 right = normalize(vec3(view.y, -view.x, 0.) + vec3(1e-5, 0., 0.)), up = cross(right, view);
        float height = mix(look.y, max(abs(view.z), look.y), step(1e-3, lying));
        vec3 offset = radius * (position.x * right + position.y * height * up);
        vec2 upright = position.xy * vec2(1., height / look.y);
        // Where the ray meets the cloud's lying picture. Shear draws clouds out along the arms.
        vec2 lie = vec2(0.);
        if (lying > 0.) {
          float c = cos(look.w), s = sin(look.w);
          lie = mat2(c, s, -s, c) * ((offset.xy - view.xy / view.z * offset.z) / radius) * vec2(1., 1.75);
        }
        vec4 at = modelViewMatrix * vec4((place.xyz + offset) * 1000., 1.);
        gl_Position = projectionMatrix * at;
        // Let go of a cloud before the camera enters it.
        float strength = smoothstep(1., 2.8, s / radius) * smoothstep(0., 1., (17. - length(place.xy)) * 2.);
        // Within the plane, the nearest dust would hide everything beyond. The Sun's own clouds are small and stay.
        if (look.z > 0.) strength *= mix(1., .62 * mix(1., smoothstep(.2, 2.4, s), smoothstep(.06, .12, radius)), within);
        // Skip the light behind clouds that lie wholly outside the view.
        vec4 middle = projectionMatrix * modelViewMatrix * vec4(place.xyz * 1000., 1.);
        vec2 zoom = vec2(projectionMatrix[0][0], projectionMatrix[1][1]), shift = 1. + abs(projectionMatrix[2].xy);
        bool outside = any(greaterThan(abs(middle.xy), middle.w + 1420. * radius * sqrt(zoom * zoom + shift * shift)));
        if (outside || -at.z < 0. || strength <= 0. || (look.z < 0. ? weights.z == 0. : absorption == 0. && !farIR && !radio && !gamma)) {
          gl_Position = vec4(2., 2., 2., 1.);
          return;
        }
        vec4 gas = textureLod(armMap, place.xy / ${MAP_KPC}. + .5, 1.);
        // From above, stray clouds between the lanes would look like specks.
        float lane = .7 * mix(.25, 1., smoothstep(.08, .36, gas.g));
        // An upright wisp covers more of the view than its foreshortened picture. Seen low over the disk from outside,
        // those piled up into a bright front that swept through the Galaxy as the camera tilted. Give each the light
        // of its lying picture instead, growing toward edge-on like the glow's column. Within the plane, as before.
        float rise = abs(view.z), cover = min(1., max(rise, .1) / (1.75 * look.y));
        float column = mix(max(1., min(1.6, .7 / sqrt(rise + .13)) / .81), 1., within);
        float uprightLight = mix(cover, 1., within);
        // The same for dust, or a wave of darker clouds swept through the disk as their pictures turned during a zoom.
        // Below the turn, where only the upright picture shows, it darkens again toward edge-on.
        lane *= column;
        float uprightDust = mix(lane * mix(cover, 1., 1. - smoothstep(.1, .3, rise)), .55, within);
        // Dust too thin for the fragment shader to draw anywhere, such as most of it around the Sun, need not be painted.
        if (look.z > 0. && ${THICKEST} * look.z * strength * max(uprightDust, lying > 0. ? lane : 0.) < ${THINNEST}) {
          gl_Position = vec4(2., 2., 2., 1.);
          return;
        }
        mixPalette();
        vec3 ray = normalize(place.xyz + offset - eye), through, clear;
        vec3 all = lightAlong(ray, s, .001, 12, front, through, clear);
        behind = max(all - front, 0.);
        // Wisps shine in the color of their surroundings. Dust scatters a little of the starlight around it.
        shine = look.z < 0. ? clear * weights.z * mix(1., .85 * smoothstep(.5, 3.2, s), within) * mix(.12 + .88 * smoothstep(.4, 3., length(place.xy - SUN.xy)), 1., smoothstep(1., 6., length(eye - SUN))) * (.42 * gas.r * young + .13 * gas.a * ionized)
          : clear * (gasGlow > 0. ? gasGlow * .4 * longColor : visibleLight ? mix(.15, .04, immersed) * (exp(-length(place.xy) / 4.5) * oldInner + .5 * gas.b * young) : vec3(0.));
        if (look.z < 0.) {
          shine *= column;
          // Nor do wisps too faint for the display, even many together.
          float brightest = 3. * -look.z * strength * max(shine.r, max(shine.g, shine.b)) * max(uprightLight, lying);
          if (brightest < .0005) gl_Position = vec4(2., 2., 2., 1.);
        }
        // Dozens of clouds cover each pixel, so whatever is the same or even across a cloud is worked out here.
        bool dust = look.z > 0.;
        strength *= (dust ? ${THICKEST} : 3.) * abs(look.z);
        parts = vec4(strength * (1. - lying) * (dust ? uprightDust : uprightLight), strength * lying * (dust ? lane : 1.), lying, dust);
        shine *= dust ? visibleLight ? 3. : 1. : .5;
        behind *= .3;
        float number = floor(look.x);
        cell = vec2(mod(number, 4.), floor(number / 4.)) + .5;
        spots = vec4(upright, lie);
        if (fract(look.x) > .25) spots.xz = -spots.xz;
      }
    `,
    fragmentShader: `
      uniform sampler2D pictures;
      uniform float absorption;
      uniform bool visibleLight;
      varying vec4 spots;
      flat varying vec4 parts;
      flat varying vec2 cell;
      varying vec3 front, behind, shine;
      vec3 picture(vec2 p) { return texture(pictures, (cell + clamp(.5 * p, -.496, .496)) / vec2(4., 2.)).rgb; }
      void main() {
        // Most clouds show one of their pictures only. Leave the other unread, and the empty corners undrawn.
        bool stands = parts.z < 1. && dot(spots.xy, spots.xy) <= 1., lies = parts.z > 0. && dot(spots.zw, spots.zw) <= 1.;
        if (!stands && !lies) discard;
        // Read before the circle cuts it off, or its edge would take the wrong level.
        vec3 standing = parts.z < 1. ? picture(spots.xy) : vec3(0.), lying = parts.z > 0. ? picture(spots.zw) : vec3(0.);
        if (!stands) standing = vec3(0.);
        if (!lies) lying = vec3(0.);
        float relief = mix(standing.b, lying.b, parts.z);
        if (parts.w == 0.) {
          gl_FragColor = vec4(shine * (standing.g * parts.x + lying.g * parts.y) * (1. + 3. * relief), 0.);
          return;
        }
        float depth = standing.r * parts.x + lying.r * parts.y;
        if (depth < ${THINNEST}) discard;
        vec3 block = exp(-(visibleLight ? vec3(.86, 1., 1.16) : vec3(1.)) * absorption * depth);
        float hidden = 1. - block.g;
        // One alpha dims all colors alike. Make up for what the dust lets through in red and takes in blue.
        gl_FragColor = vec4(front * hidden + behind * (block - block.g) + shine * (visibleLight ? hidden * relief : depth), hidden);
      }
    `,
  })
  const mesh = new Mesh(geometry, material)
  mesh.frustumCulled = false
  mesh.renderOrder = 1
  const keys = new Uint16Array(total), counts = new Uint32Array(65_536), eye = new Vector3(), sortedFrom = new Vector3(Infinity)
  const flat = new Camera()
  let drawn = false
  return {
    mesh,
    prepare(renderer: WebGLRenderer, again: boolean, camera: Camera) {
      mesh.worldToLocal(eye.setFromMatrixPosition(camera.matrixWorld)).multiplyScalar(0.001)
      if (!(eye.distanceTo(sortedFrom) < 0.004)) {
        sortFarthestFirst(positions, eye, order.array as Float32Array, keys, counts)
        order.needsUpdate = true
        sortedFrom.copy(eye)
      }
      const reach = Math.hypot(0.35 * (eye.x - R0_PC / 1000), 0.35 * eye.y, eye.z)
      const rim = Math.hypot(eye.x, eye.y)
      shared.immersed!.value = (1 - smoothstep(0.15, 2.4, reach)) * (1 - smoothstep(11, 16, rim))
      // Toward the dim rim, the eye takes in more of the faint sky.
      const within = (1 - smoothstep(0.09, 0.3, Math.abs(eye.z))) * (1 - smoothstep(14, 17, rim))
      shared.within!.value = within
      shared.lift!.value = 1 + 0.7 * within * smoothstep(8.4, 10.2, rim)
      shared.central!.value = (1 - smoothstep(1.5, 8, eye.length())) ** 2
      if (drawn && !again) return
      const previousTarget = renderer.getRenderTarget(), { frame } = renderer.info.render
      renderer.setRenderTarget(pictures)
      renderer.render(painter, flat)
      renderer.setRenderTarget(previousTarget)
      // The viewer's compile pass goes through here without drawing.
      drawn = renderer.info.render.frame !== frame
    },
    dispose() {
      for (const item of [pictures, painter.geometry, painter.material, geometry, material, texture]) item.dispose()
      noise.release()
    },
  }
}

// The arms retain Reid's R0. Anchor the nuclear region to the catalog's Sgr A*
// (GRAVITY 2022), about 127 pc farther away. Weights are relative display
// contrasts, following NASA's Multiwavelength Milky Way, not measured flux.
export function milkyWayAppearance(nucleus: Vector3): DiskAppearance {
  return {
    sizePc: [36_000, 36_000, 26_000],
    profiles: PROFILES,
    volume: true,
    linear: true,
    contents: cloudLayer,
    uniforms: { nucleus: { value: nucleus }, armMap: { value: armMap() }, immersed: { value: 0 }, within: { value: 0 }, lift: { value: 1 }, central: { value: 0 } },
    functions: `
      uniform float immersed, within;
      ${smoothLight}
      // Project each lobe along the actual sightline. The X-ray shells
      // enclose the more sharply bounded gamma-ray Fermi bubbles.
      float lobe(vec3 origin, vec3 dir, float side) {
        vec3 axes = xray ? vec3(5., 5., 5.9) : vec3(2.9, 2.9, 4.1);
        vec3 p = (origin - vec3(0., 0., side * axes.z * .95)) / axes;
        vec3 d = normalize(dir / axes);
        float t = -dot(p, d);
        vec3 closestPoint = p + d * t;
        float folds = density(closestPoint * .21 + side * .14);
        float filaments = density(closestPoint.zxy * .77 + folds * .045);
        float b = length(closestPoint) + .073 * folds + .031 * filaments;
        float front = smoothstep(-.7, .7, t);
        return front * (1. + .65 * folds + .49 * filaments) *
          (xray ? .17 * ridge((b - .91) / .13) + .08 * ridge(b) : .22 * (1. - smoothstep(.83, 1.04, b)));
      }
    `,
    shader: `
      mixPalette();
      vec3 front, transmission, clear;
      vec3 light = lightAlong(dir, 1e6, length(fwidth(dir)), 24, front, transmission, clear);
      if (radio || farIR) light += 1.2 * core * longColor;
      if (gamma || xray) light += (lobe(eye - nucleus, dir, 1.) + lobe(eye - nucleus, dir, -1.)) * longColor;
    `,
    // Inside the disk, keep the sky between the star clouds dark for the catalog stars.
    // By its brightness alone, as a curve for each color would tint the dim haze violet.
    // Around the nucleus, the bulge shines from all sides. Hold it at a deep gold instead of white.
    tone: `float level = dot(light, vec3(.3, .5, .2));
        light *= mix(mix(vec3(.85 / (1. + .9 * central * level)), 1.5 * light / (level * level + 14.), central), visibleLight ? lift * mix(.47 * light / (light + .28), vec3(.55 * level / (level + .24)), within) : vec3(farIR || radio || gamma ? .45 : weights.x > 1. ? .38 : 1.3), immersed);`,
  }
}

/** The Milky Way: a marched glow with its clouds, and single lights. */
export function createMilkyWay(mode: StarColorMode, galaxies: readonly Star[]): MilkyWayModel {
  // +u points toward the Sun, +v toward l = 270°, +w toward Galactic north.
  const home = galaxies.find(({ id }) => id === 'milky-way')
  const frame: [Vector3, Vector3, Vector3] = [new Vector3(-1, 0, 0), new Vector3(0, 0, 1), new Vector3(0, 1, 0)]
  const offset = home ? galacticToWorld(home).sub(GALACTIC_CENTER) : new Vector3()
  const nucleus = new Vector3().fromArray(frame.map((axis) => axis.dot(offset) / 1000))
  const disk = createGalaxyDisk(frame, new Matrix4(), mode, milkyWayAppearance(nucleus))
  disk.mesh.position.copy(GALACTIC_CENTER)
  const glow = atHalfResolution(disk)
  const lights = milkyWayLights(mode, nucleus)
  lights.mesh.position.copy(GALACTIC_CENTER)
  lights.mesh.quaternion.copy(disk.mesh.quaternion)
  return { glow, layers: [glow, lights] }
}
