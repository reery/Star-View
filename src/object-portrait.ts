import { OrthographicCamera, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from 'three'
import { galacticToWorld } from './astronomy'
import type { Star, StarClusterObjectType } from './catalog-model'
import { createLocalGalaxyLayers, skyFrame, type GalaxyComponent } from './galaxy-layer'
import { createPuffLayer, nebulaBasis, puffSource, seededRandom } from './nebula-layer'
import { createNebulaLayer } from './nebula-map'
import { createCardVolume, hasNebulaVolume, loadGas, nebulaFrame, VIEW_DISTANCE } from './nebula-volume'
import { clusterStarPuffs, starClusterGlowPuffs } from './star-cluster-layer'
import { GIANT_TIP, asGlow, horizontalBranch, type FieldStar } from './telescope-targets'

const SIZE = 640
/** Gray of the brightest parts, of 255: a glow in the dark never looks white. */
const PEAK = 180

export interface ObjectPortrait {
  /** PNG data URL of a glow on nothing, north up and east left, scaled so every object's brightest parts are equally bright. */
  href: string
  /** Width and height on the sky in arcminutes. */
  width: number
}

function closeRenderer(renderer: WebGLRenderer): void {
  renderer.dispose()
  // Browsers allow only a few WebGL contexts at a time; this one is done.
  renderer.forceContextLoss()
}

let photographing: Promise<unknown> = Promise.resolve()

/** The map's own model of a nebula, a galaxy or a dense star cluster's glow, photographed once from Earth; null without a model. */
export async function portraitFromEarth(object: Star): Promise<ObjectPortrait | null> {
  if (!object.nebula || !hasNebulaVolume(object.id)) return modelPortrait(object)
  // One after the other, as each holds a WebGL context while its gas loads.
  const portrait = photographing.then(() => gasPortrait(object))
  photographing = portrait.catch(() => {})
  return portrait
}

/** Simulated gas, seen as it was simulated: from the Sun's side, a few radii away. */
async function gasPortrait(object: Star): Promise<ObjectPortrait> {
  const { radius, center } = nebulaFrame(object)
  const reach = Math.hypot(center.y, center.z) + 1.3 * radius
  const { lineOfSight, major } = nebulaBasis(galacticToWorld(object), new Vector3(), 0)
  const north = skyFrame(object.nebula!)[1]
  // The volume's axes are depth, Galactic north and west.
  const up = new Vector3(0, north.dot(major), north.dot(lineOfSight.cross(major))).normalize()
  const camera = new OrthographicCamera(-reach, reach, reach, -reach, 0.01 * radius, 2 * VIEW_DISTANCE * radius)
  camera.position.set(-VIEW_DISTANCE * radius, 0, 0)
  camera.up.copy(up)
  camera.lookAt(0, 0, 0)
  camera.updateMatrixWorld()
  const renderer = new WebGLRenderer({ powerPreference: 'low-power' })
  const volume = createCardVolume(object)
  try {
    renderer.setSize(SIZE, SIZE, false)
    const gas = await loadGas(renderer, object.id, 1, new AbortController().signal)
    volume.setGas(gas)
    volume.setBand('visible')
    volume.setPixels(SIZE * volume.half / reach, 1)
    volume.mesh.position.copy(center).negate()
    renderer.render(new Scene().add(volume.mesh), camera)
    // The camera faces the middle of the gas; the picture is centered on the nebula's catalogued place.
    const aside = center.clone().applyQuaternion(camera.quaternion.clone().invert()).multiplyScalar(SIZE / 2 / reach)
    const href = develop(renderer.domElement, aside.x, -aside.y)
    gas.dispose()
    return { href, width: 2 * reach / object.nebula!.distance_pc * 180 * 60 / Math.PI }
  } finally {
    volume.dispose()
    closeRenderer(renderer)
  }
}

function modelPortrait(object: Star): ObjectPortrait | null {
  const details = object.nebula ?? object.galaxy ?? object.cluster
  if (!details) return null
  const center = galacticToWorld(object)
  const distance = center.length()
  // The Sun is the map's origin, and from this far Earth's own orbit makes no difference.
  const earth = new Vector3()
  let layers: GalaxyComponent[]
  if (object.nebula) layers = [createNebulaLayer([object], earth, 'real', 'portrait')]
  else if (object.cluster) {
    layers = [createPuffLayer([puffSource(starClusterGlowPuffs(object.id, object.type as StarClusterObjectType, object.cluster))], 'real', { maxScreenFraction: 0.25 })]
    // Its puffs are stored relative to the center.
    layers[0]!.mesh.position.copy(center)
  } else layers = createLocalGalaxyLayers(object, 'real')
  if (layers.length === 0) return null
  // Puffs reach a little past the shape they fill.
  const reach = object.nebula ? 1.3 * Math.max(...object.nebula.shape.semi_axes_pc.slice(1))
    : object.cluster ? 6 * object.cluster.half_member_radius_pc : 1.05 * object.galaxy!.model_radius_pc
  const half = reach / distance

  const camera = new PerspectiveCamera(2 * Math.atan(half) * 180 / Math.PI, 1, distance * 0.05, distance * 3)
  camera.up.copy(skyFrame(details)[1])
  camera.lookAt(center)
  camera.updateMatrixWorld()
  const scene = new Scene()
  const renderer = new WebGLRenderer({ powerPreference: 'low-power' })
  try {
    renderer.setSize(SIZE, SIZE, false)
    layers.forEach((layer, index) => {
      // Full strength: how bright the object looks under a given sky is the caller's part.
      layer.setMinimumExposure?.(1)
      layer.setViewportHeight?.(SIZE)
      layer.setVisible([true])
      layer.mesh.renderOrder = index
      scene.add(layer.mesh)
      layer.renderOffscreen?.(renderer, camera)
      layer.updateDetail?.(camera)
    })
    renderer.render(scene, camera)
    return { href: develop(renderer.domElement), width: 2 * half * 180 * 60 / Math.PI }
  } finally {
    for (const layer of layers) layer.dispose()
    closeRenderer(renderer)
  }
}

/** The picture, moved by some pixels, as a glow, its brightest parts at the same strength for every object, fading out toward the frame. */
function develop(source: HTMLCanvasElement, right = 0, down = 0): string {
  const canvas = Object.assign(document.createElement('canvas'), { width: SIZE, height: SIZE })
  const context = canvas.getContext('2d')!
  context.drawImage(source, right, down)
  const pixels = context.getImageData(0, 0, SIZE, SIZE)
  const { data } = pixels
  const histogram = new Uint32Array(256)
  for (let index = 0; index < data.length; index += 4) {
    // Equal weights: the model's red stands for light whose brightness was measured, not for what the eye makes of red.
    const gray = (data[index]! + data[index + 1]! + data[index + 2]!) / 3
    data[index] = data[index + 1] = data[index + 2] = gray
    histogram[Math.round(gray)]!++
  }
  let white = 255
  for (let brighter = 0; white > 1 && brighter < SIZE * SIZE * 0.002; white--) brighter += histogram[white]!
  for (let index = 0; index < data.length; index += 4) {
    const x = index / 4 % SIZE, y = Math.floor(index / 4 / SIZE)
    const edge = Math.hypot(x / SIZE * 2 - 1, y / SIZE * 2 - 1)
    asGlow(data, index, PEAK / white * Math.min(1, Math.max(0, (1 - edge) / 0.12)))
  }
  context.putImageData(pixels, 0, 0)
  return canvas.toDataURL()
}

/** Absolute V magnitudes of main-sequence stars by mass in solar masses, after Pecaut & Mamajek (2013), rounded. */
const MAIN_SEQUENCE = [[0.15, 14.9], [0.2, 13.7], [0.3, 12], [0.4, 10.6], [0.5, 9.3], [0.7, 7.4], [0.85, 6], [1, 4.8], [1.25, 3.8], [1.5, 2.9], [2, 1.7], [3, -0.2], [5, -1.1], [8, -2.2], [12, -3.2], [20, -4.2], [60, -5.7]] as const

function mainSequenceMagnitude(mass: number): number {
  const upper = Math.max(1, MAIN_SEQUENCE.findIndex(([entry]) => entry >= mass))
  const [low, high] = [MAIN_SEQUENCE[upper - 1]!, MAIN_SEQUENCE[upper]!]
  return low[1] + (high[1] - low[1]) * Math.log(mass / low[0]) / Math.log(high[0] / low[0])
}

function mainSequenceMass(magnitude: number): number {
  const upper = MAIN_SEQUENCE.findIndex(([, entry]) => entry <= magnitude)
  if (upper === -1) return MAIN_SEQUENCE.at(-1)![0]
  if (upper === 0) return MAIN_SEQUENCE[0][0]
  const [low, high] = [MAIN_SEQUENCE[upper - 1]!, MAIN_SEQUENCE[upper]!]
  return low[0] * (high[0] / low[0]) ** ((magnitude - low[1]) / (high[1] - low[1]))
}

/** Gaia members are counted down to about this magnitude. */
const FAINTEST_MEMBER = 20

/**
 * A cluster's stars at the places the map's model gives them. Their magnitudes follow from its distance: giants around
 * the measured horizontal branch of a globular cluster, or main-sequence stars up to the mass an open cluster's age
 * leaves, with a few giants in older clusters, without the dimming of dust. Within a factor of about two, the counts match
 * the Tycho-2 stars down to magnitude 11 around the Pleiades, the Beehive Cluster, Messier 67 and NGC 3532.
 */
export function clusterStars(object: Star): FieldStar[] {
  const details = object.cluster!
  const type = object.type as StarClusterObjectType
  const toArcminutes = 180 * 60 / Math.PI / details.distance_pc
  const branch = horizontalBranch(object.id)
  const random = seededRandom(details.distance_pc)
  const { count, centers } = branch === undefined ? starClusterGlowPuffs(object.id, type, details) : clusterStarPuffs(object.id, type, details)
  let magnitudes: number[]
  if (branch !== undefined) {
    // Giants grow more common toward the branch, by about 0.35 dex per magnitude.
    const span = 10 ** (0.35 * (GIANT_TIP + 1.5)) - 1
    magnitudes = Array.from({ length: count }, () => branch - GIANT_TIP + Math.log10(1 + random() * span) / 0.35)
  } else {
    const heaviest = Math.min(60, Math.max(1.25, (10_000 / details.age_myr) ** 0.4))
    const modulus = 5 * Math.log10(details.distance_pc / 10)
    // Salpeter's mass function; the map holds a place for only the brightest few hundred.
    const [lightest, steep] = [mainSequenceMass(FAINTEST_MEMBER - modulus) ** -1.35, heaviest ** -1.35]
    const members = details.members_within_tidal_radius ?? count
    const giants = details.age_myr > 100 ? Math.round(members * (0.001 + 0.02 * Math.min(1, details.age_myr / 4000))) : 0
    magnitudes = Array.from({ length: members }, (_, index) =>
      modulus + (index < giants ? -0.3 + 3.3 * random() : mainSequenceMagnitude((lightest + random() * (steep - lightest)) ** (-1 / 1.35)))).sort((first, second) => first - second).slice(0, count)
  }
  return magnitudes.map((magnitude, index) => [centers[index * 3]! * toArcminutes, centers[index * 3 + 1]! * toArcminutes, magnitude])
}
