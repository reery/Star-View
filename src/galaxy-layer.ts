import { Color, Frustum, Group, Matrix4, PerspectiveCamera, Sphere, Vector3, type Camera, type ColorRepresentation, type Mesh, type Points } from 'three'
import { galacticToWorld, type StarColorMode } from './astronomy'
import { ICRS_TO_GALACTIC_ROWS, type GalaxyDetails, type Star } from './catalog-model'
import { seededRandom } from './math'
import { createPuffLayer, gaussian, type NebulaLayer, type PuffInstances, type PuffSource } from './nebula-layer'
import { andromedaAppearance, M31_ARM, M31_OUTER, M31_PITCH, M31_RING } from './andromeda'
import { nearbyAppearance, nearbyStructures } from './nearby-galaxies'
import { dwarfAppearance, dwarfStars } from './dwarf-galaxies'
import { createGalaxyGlows } from './galaxy-glow'
import { createCloseDiskPass, createGalaxyDisk, GALACTIC_CENTER, type DiskAppearance, type OffscreenGalaxy } from './galaxy-disk'
import { lmcAppearance, LMC4, N11, N44, N159, TARANTULA } from './large-magellanic-cloud'
import { distanceFade, resolvedShare } from './milky-way-layer'
import { NGC346, SMC_REGIONS, smcAppearance, smcDepth } from './small-magellanic-cloud'
import { M33_ARM, M33_NAMED, M33_PITCH, M33_REGIONS, NGC604, triangulumAppearance } from './triangulum'
import { GALAXY_BANDS, type WavelengthBandId } from './wavelength-vision'

const DEG = Math.PI / 180

export function puffBuffer(count: number, noiseScale: number) {
  const puffs: PuffInstances = {
    count,
    centers: new Float32Array(count * 3),
    shapes: new Float32Array(count * 4),
    realColors: new Float32Array(count * 3),
    vividColors: new Float32Array(count * 3),
  }
  let index = 0
  const real = new Color()
  const vivid = new Color()
  return {
    puffs,
    add(position: readonly [number, number, number], radius: number, alpha: number, realColor: ColorRepresentation, vividColor: ColorRepresentation) {
      puffs.centers.set(position, index * 3)
      puffs.shapes.set([radius, alpha, noiseScale, 0.37], index * 4)
      puffs.realColors.set(real.set(realColor).toArray(), index * 3)
      puffs.vividColors.set(vivid.set(vividColor).toArray(), index * 3)
      index++
    },
  }
}

// Nearby galaxies, generated in their individual sky frames: the disk's tilt
// and orientation on the sky, scale lengths, and its best-known features at their measured sky offsets.
// Puffs are produced in a sky frame centered on the galaxy, in pc: east, north and depth away from the Sun.

type Vec3 = [number, number, number]
type Random = () => number

/** A disk seen at inclination `inclination` (0 = face-on) with its line of nodes at position angle `nodes`. */
export function tiltedDisk(inclinationDeg: number, nodesDeg: number, farSideDeg: number) {
  const cosI = Math.cos(inclinationDeg * DEG)
  const sinI = Math.sin(inclinationDeg * DEG)
  // Position angles run from north through east.
  const major: Vec3 = [Math.sin(nodesDeg * DEG), Math.cos(nodesDeg * DEG), 0]
  const far: Vec3 = [Math.sin(farSideDeg * DEG), Math.cos(farSideDeg * DEG), 0]
  // In the disk plane, toward the far side: foreshortened on the sky and receding.
  const inPlane: Vec3 = [far[0] * cosI, far[1] * cosI, sinI]
  const normal: Vec3 = [
    major[1] * inPlane[2] - major[2] * inPlane[1],
    major[2] * inPlane[0] - major[0] * inPlane[2],
    major[0] * inPlane[1] - major[1] * inPlane[0],
  ]
  return {
    /** Sky-frame point of disk coordinates: u along the line of nodes, v in the plane, w along the normal. */
    toSky(u: number, v: number, w: number): Vec3 {
      return [0, 1, 2].map((axis) => u * major[axis]! + v * inPlane[axis]! + w * normal[axis]!) as Vec3
    },
    /** Disk coordinates of the disk point seen at a sky offset (east, north). */
    fromSky(east: number, north: number): [number, number] {
      return [east * major[0] + north * major[1], (east * far[0] + north * far[1]) / cosI]
    },
  }
}

/** A radius drawn from an exponential disk of scale length `scale`, as a surface density. */
function exponentialRadius(random: Random, scale: number, limit: number): number {
  for (;;) {
    const radius = -scale * Math.log((1 - random()) * (1 - random()))
    if (radius <= limit) return radius
  }
}

/** A point along a sky-frame polyline (east, north), uniform in length. */
function polylinePoint(random: Random, points: readonly (readonly [number, number])[]): [number, number] {
  const lengths = points.slice(1).map((point, index) => Math.hypot(point[0] - points[index]![0], point[1] - points[index]![1]))
  let pick = random() * lengths.reduce((sum, length) => sum + length, 0)
  let index = 0
  while (pick > lengths[index]! && index < lengths.length - 1) pick -= lengths[index++]!
  const t = Math.min(1, pick / lengths[index]!)
  const [from, to] = [points[index]!, points[index + 1]!]
  return [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t]
}

interface PuffSample { at: Vec3; radius: number; alpha: number; real: Color; vivid: Color }
interface GalaxyModel {
  /** How many puffs draw its stars and glowing gas; its dust is drawn with the disk. */
  emission: number
  /** Noise features about this many pc across. */
  featurePc: number
  disk: { frame: ReturnType<typeof tiltedDisk>; appearance: DiskAppearance }
  /** Bands that show the puffs; all but gamma rays without it. */
  lit?(band: WavelengthBandId): boolean
  /** Puffs to draw at a share of the view height, for single stars that must not widen into a haze when thinned. */
  budget?: PuffSource['budget']
  sampleEmission(random: Random, band: WavelengthBandId): PuffSample
}

const color = (hex: string) => new Color(hex)
const pickOne = <T>(random: Random, items: readonly T[]): T => items[Math.floor(random() * items.length)]!

/** Places fixed for every prefix, such as star-forming complexes: H II regions cluster in them as in photographs. */
function fixedPlaces<T>(seed: number, count: number, place: (random: Random) => T): T[] {
  const random = seededRandom(seed)
  return Array.from({ length: count }, () => place(random))
}

const sample = (at: Vec3, radius: number, alpha: number, real: Color, vivid: Color): PuffSample =>
  ({ at, radius, alpha, real, vivid })

// Andromeda: i = 77°, long axis at PA 38°, nearer on the northwest side (the far side lies at PA 128°).
const andromedaDisk = tiltedDisk(77, 38, 128)

// Resolve young associations, their H II regions and a sprinkling of compact
// sources in front of the smooth light. The positions within the lanes are illustrative.
function andromedaModel(): GalaxyModel {
  const blue = color('#c9deff'), vividBlue = color('#89b0ff')
  const warm = color('#fff4e2'), white = color('#ffffff')
  const red = color('#ff9191'), vividRed = color('#ff2418')
  const ringPoint = (random: Random, ring: typeof M31_RING): [number, number] => {
    const angle = random() * Math.PI * 2
    return [ring.u + ring.radius * Math.cos(angle), ring.v + ring.radius * Math.sin(angle)]
  }
  const lane = (random: Random): [number, number] => {
    const choice = random()
    if (choice < 0.72) return ringPoint(random, choice < 0.57 ? M31_RING : M31_OUTER)
    const radius = 4 + 14 * random()
    const angle = -Math.log(radius / M31_ARM) / M31_PITCH + (random() < 0.5 ? 0 : Math.PI)
    return [radius * Math.cos(angle), radius * Math.sin(angle)]
  }
  const regions = fixedPlaces(0x3131, 195, lane)
  return {
    emission: 12_000, featurePc: 220,
    disk: { frame: andromedaDisk, appearance: andromedaAppearance },
    sampleEmission(random, band) {
      const { knots, field } = andromedaAppearance.profiles[band]
      if (band === 'x-ray') {
        // A sparse population of luminous binaries, concentrated in the bulge.
        const radius = exponentialRadius(random, random() < 0.6 ? 1300 : 5100, 20_000)
        const angle = random() * 2 * Math.PI
        const at = andromedaDisk.toSky(radius * Math.cos(angle), radius * Math.sin(angle), gaussian(random) * 520)
        return sample(at, 52, 3 * random() ** 24, white, white)
      }
      if (random() < 0.32) {
        const radius = exponentialRadius(random, 5300, 20_000)
        const angle = random() * 2 * Math.PI
        const at = andromedaDisk.toSky(radius * Math.cos(angle), radius * Math.sin(angle), gaussian(random) * 460)
        const tint = random() < 0.55 ? warm : white
        return sample(at, 9 + 17 * random(), field * (0.12 + random() ** 4), tint, tint)
      }
      const clustered = random() < 0.55
      const [u, v] = clustered ? regions[Math.floor(random() * regions.length)]! : lane(random)
      const hydrogen = clustered && random() < 0.33
      const width = hydrogen ? 56 : clustered ? 170 : 530
      const at = andromedaDisk.toSky(u * 1000 + gaussian(random) * width, v * 1000 + gaussian(random) * width, gaussian(random) * (hydrogen ? 31 : 90))
      if (hydrogen) return sample(at, 22 + 52 * random(), knots * (0.08 + 0.42 * random() ** 2), red, vividRed)
      if (random() < 0.48) return sample(at, 12 + 19 * random(), knots * (0.24 + 0.8 * random() ** 4), blue, vividBlue)
      return sample(at, 90 + 170 * random(), 0.052 * knots, blue, vividBlue)
    },
  }
}

// Triangulum: i = 54°, long axis at PA 22°, nearer in the west: its trailing arms and receding south set the tilt.
const triangulumDisk = tiltedDisk(54, 22, 112)

function triangulumModel(): GalaxyModel {
  const blue = color('#c4dcff'), vividBlue = color('#80adff')
  const red = color('#ff8c9c'), vividRed = color('#ff2f49')
  const warm = color('#ffe6c4'), white = color('#fffaff')
  const armPoint = (random: Random): [number, number] => {
    // Stars follow the gas: mostly the two main arms, then the fragments between them.
    const radius = 0.7 + 6.2 * Math.sqrt(random())
    const arm = Math.floor(random() * 2) * Math.PI + (random() < 0.68 ? 0 : Math.PI / 2)
    const angle = arm + Math.log(radius / M33_ARM) / M33_PITCH + gaussian(random) * (0.1 + 0.09 * radius)
    return [radius * Math.cos(angle), radius * Math.sin(angle)]
  }
  const associations = fixedPlaces(0x3333, 260, (random) => ({ at: random() < 0.4 ? pickOne(random, M33_REGIONS) : armPoint(random), width: 50 + 150 * random() }))
  // Gas gathers in uneven clumps around the stars of each region.
  const clumps = fixedPlaces(0x3334, 190, (random) => {
    const choice = random()
    const [u, v, size] = choice < 0.13 ? [...NGC604, 0.15] as const : choice < 0.45 ? pickOne(random, M33_NAMED) : [...pickOne(random, M33_REGIONS), 0.08] as const
    const offset = () => gaussian(random) * size * 0.62
    return { at: [u + offset(), v + offset()] as const, width: 1000 * size * (0.12 + 0.32 * random()) }
  })
  return {
    emission: 11_000, featurePc: 110,
    disk: { frame: triangulumDisk, appearance: triangulumAppearance },
    sampleEmission(random, band) {
      const { field, knots } = triangulumAppearance.profiles[band]
      const choice = random()
      if (choice < 0.36) {
        const radius = exponentialRadius(random, 1700, 8400)
        const angle = random() * 2 * Math.PI
        const at = triangulumDisk.toSky(radius * Math.cos(angle), radius * Math.sin(angle), gaussian(random) * 210)
        const tint = random() < 0.5 ? warm : white
        if (band === 'x-ray') return sample(at, 30, 3 * random() ** 24, white, white)
        return sample(at, 5 + 10 * random(), field * (0.08 + 0.6 * random() ** 4), tint, tint)
      }
      const named = choice > 0.68
      const hydrogen = random() < (named ? 0.8 : 0.2)
      const { at: [u, v], width } = pickOne(random, named ? clumps : associations)
      const at = triangulumDisk.toSky(u * 1000 + gaussian(random) * width, v * 1000 + gaussian(random) * width, gaussian(random) * Math.min(width, 60))
      if (band === 'x-ray') return sample(at, 28, 3 * random() ** 26, white, white)
      if (hydrogen) return sample(at, 10 + 36 * random(), knots * (0.06 + 0.3 * random() ** 3), red, vividRed)
      if (random() < 0.64) return sample(at, 6 + 12 * random(), knots * (0.15 + 0.85 * random() ** 4), blue, vividBlue)
      return sample(at, 45 + 90 * random(), 0.024 * knots, blue, vividBlue)
    },
  }
}

// van der Marel & Cioni (2001): i = 34.7°, nodes at PA 122.5°, northeast nearer.
function largeMagellanicModel(): GalaxyModel {
  const frame = tiltedDisk(34.7, 122.5, 212.5)
  const blue = color('#c4ddff'), vividBlue = color('#81aeff')
  const red = color('#ff9ca5'), vividRed = color('#ff3145')
  const warm = color('#ffe4bb'), white = color('#fffaff')
  // Projected northern arm and the ridge running south from 30 Dor.
  const arm = [[TARANTULA[0], TARANTULA[1]], [800, 1300], N44, [-900, 1600], [-1600, 1000], [-1900, 200]] as const
  const regions = fixedPlaces(0x1111, 108, (random): readonly [number, number] => {
    const choice = random()
    if (choice < 0.31) return polylinePoint(random, arm)
    if (choice < 0.46) return polylinePoint(random, [N11, [-1700, 1700], [-1230, 475]])
    if (choice < 0.57) {
      const angle = random() * Math.PI * 1.55 + 2.24
      const radius = 510 + gaussian(random) * 82
      return [LMC4[0] + radius * Math.cos(angle), LMC4[1] + radius * Math.sin(angle)]
    }
    if (choice < 0.72) return [1250 + gaussian(random) * 170, -1300 * random()]
    return [gaussian(random) * 1150, gaussian(random) * 980 + 390]
  })
  const onDisk = (east: number, north: number, height: number) => frame.toSky(...frame.fromSky(east, north), height)
  return {
    emission: 10_400, featurePc: 95,
    disk: { frame, appearance: lmcAppearance },
    sampleEmission(random, band) {
      const { field, knots } = lmcAppearance.profiles[band]
      const choice = random()
      if (choice < 0.46) {
        const radius = exponentialRadius(random, 1500, 4350)
        const angle = random() * 2 * Math.PI
        const at = onDisk(radius * Math.cos(angle), 400 + radius * Math.sin(angle), gaussian(random) * 195)
        const tint = random() < 0.48 ? warm : white
        if (band === 'x-ray') return sample(at, 19, 3 * random() ** 36, white, white)
        return sample(at, 3 + 7 * random(), field * (0.09 + 0.66 * random() ** 4), tint, tint)
      }
      const hydrogen = random() < 0.29
      let at: Vec3
      if (choice < 0.56) {
        const width = 25 + 96 * random()
        at = TARANTULA.map((value) => value + gaussian(random) * width) as Vec3
      } else {
        const [e, n] = choice < 0.584 ? N11 : choice < 0.607 ? N44 : choice < 0.635 ? N159
          : regions[Math.floor(random() * regions.length)]!
        const width = hydrogen ? 46 : 157
        at = onDisk(e + gaussian(random) * width, n + gaussian(random) * width, gaussian(random) * (hydrogen ? 28 : 62))
      }
      if (band === 'x-ray') return sample(at, 14, 4 * random() ** 35, white, white)
      if (hydrogen) return sample(at, 8 + 27 * random(), knots * (0.045 + 0.23 * random() ** 3), red, vividRed)
      if (random() < 0.63) return sample(at, 4 + 9 * random(), knots * (0.17 + 0.91 * random() ** 4), blue, vividBlue)
      return sample(at, 29 + 55 * random(), 0.037 * knots, blue, vividBlue)
    },
  }
}

// East, north and away from the Sun, for galaxies without a disk.
const skyPlane = tiltedDisk(0, 90, 0)

// Small Magellanic Cloud: no disk but a deep, irregular body, so its glow is modeled in the sky frame itself.
// Offsets are in pc at 62.44 kpc, where one degree is 1,090 pc.
function smallMagellanicModel(): GalaxyModel {
  const blue = color('#c4ddff'), vividBlue = color('#81aeff')
  const red = color('#ff9ca5'), vividRed = color('#ff3145')
  const warm = color('#ffe4bb'), white = color('#fffaff')
  // A point of the young, inclined layer: along the bar (northeast), across it (southeast) and in depth.
  const layer = (along: number, across: number, depth: number): Vec3 => {
    const east = (along + across) * Math.SQRT1_2
    const north = (along - across) * Math.SQRT1_2
    return [east, north, smcDepth(east, north) + depth]
  }
  const wing = [[1150, -330], [1680, -540], [2473, -700], [2828, -1016]] as const
  const associations = (random: Random): Vec3 => {
    const choice = random()
    if (choice < 0.42) return layer(-100 + gaussian(random) * 560, -40 + gaussian(random) * 230, gaussian(random) * 430)
    if (choice < 0.68) return layer(1000 + gaussian(random) * 330, 120 + gaussian(random) * 400, gaussian(random) * 430)
    if (choice < 0.86) return layer(450 + gaussian(random) * 650, 480 + gaussian(random) * 480, gaussian(random) * 600)
    const [east, north] = polylinePoint(random, wing)
    const [e, n] = [east + gaussian(random) * 110, north + gaussian(random) * 90]
    return [e, n, smcDepth(e, n) + gaussian(random) * 220]
  }
  const regions = fixedPlaces(0x2222, 120, (random) => ({ at: associations(random), width: 60 + 130 * random() }))
  // Gas gathers in uneven clumps around the stars of each named region.
  const clumps = fixedPlaces(0x2223, 150, (random) => {
    const [e, n, size] = random() < 0.2 ? [...NGC346, 100] as const : SMC_REGIONS[Math.floor(random() * SMC_REGIONS.length)]!
    const offset = () => gaussian(random) * size * 0.62
    return { at: [e + offset(), n + offset(), smcDepth(e, n) + offset()] as Vec3, width: size * (0.1 + 0.3 * random()) }
  })
  return {
    emission: 10_400, featurePc: 95,
    disk: { frame: skyPlane, appearance: smcAppearance },
    sampleEmission(random, band) {
      const { field, knots } = smcAppearance.profiles[band]
      const choice = random()
      if (choice < 0.42) {
        const radius = exponentialRadius(random, 850, 3000)
        const angle = random() * 2 * Math.PI
        const at: Vec3 = [120 + radius * Math.cos(angle), -40 + 1.1 * radius * Math.sin(angle), gaussian(random) * 1500]
        const tint = random() < 0.48 ? warm : white
        if (band === 'x-ray') return sample(at, 14, 0, white, white)
        return sample(at, 3 + 7 * random(), field * (0.09 + 0.6 * random() ** 4), tint, tint)
      }
      const named = choice > 0.84
      const hydrogen = random() < (named ? 0.72 : 0.16)
      const { at: place, width } = named ? clumps[Math.floor(random() * clumps.length)]! : regions[Math.floor(random() * regions.length)]!
      const spread = named || !hydrogen ? width : 38
      const at = place.map((value) => value + gaussian(random) * spread) as Vec3
      // Be/X-ray binaries follow the young stars.
      if (band === 'x-ray') return sample(at, 14, 4 * random() ** 35, white, white)
      if (hydrogen) return sample(at, 7 + 24 * random(), knots * (0.045 + 0.23 * random() ** 3), red, vividRed)
      if (random() < 0.63) return sample(at, 4 + 8 * random(), knots * (0.14 + 0.85 * random() ** 4), blue, vividBlue)
      return sample(at, 29 + 55 * random(), 0.03 * knots, blue, vividBlue)
    },
  }
}

const LOCAL_GROUP_MODELS: Record<string, () => GalaxyModel> = {
  'large-magellanic-cloud': largeMagellanicModel,
  'small-magellanic-cloud': smallMagellanicModel,
  'andromeda-galaxy': andromedaModel,
  'triangulum-galaxy': triangulumModel,
}

// Dwarf spheroidal and dwarf elliptical galaxies: smooth light in the published shape, and the stars telescopes resolve
// in it. Red giants follow the light; horizontal-branch stars, hot and blue, reach slightly farther out.
const DWARF_STARS = 5000
type GalaxyModelSource = Pick<Star, 'id'> & { galaxy: Pick<GalaxyDetails, 'ra_deg' | 'dec_deg' | 'model_radius_pc' | 'distance_pc' | 'palette' | 'spheroid' | 'disk'> }

function dwarfModel(galaxy: GalaxyModelSource): GalaxyModel {
  const { half_light_radius_pc: halfLight } = galaxy.galaxy.spheroid!
  const { bodies, shares, blue: blueShare, clusters, gain, grain } = dwarfStars(galaxy)
  const appearance = dwarfAppearance(galaxy)
  const blue = color('#c9dcff'), vividBlue = color('#86b0ff')
  const red = color('#ffd9b0'), vividRed = color('#ffb066')
  const clusterSize = Math.min(12, 0.02 * halfLight)
  // Fainter galaxies show fewer bright stars, but never none.
  const shine = Math.min(1, 2.2 * Math.sqrt(gain))
  return {
    emission: DWARF_STARS, featurePc: 2 * halfLight,
    disk: { frame: skyPlane, appearance },
    lit: (band) => appearance.profiles[band].field > 0,
    budget: (diameter) => diameter < 0.03 ? 160 : diameter < 0.12 ? 1250 : DWARF_STARS,
    sampleEmission(random, band) {
      const { knots, field } = appearance.profiles[band]
      if (clusters.length > 0 && random() < 0.012 * clusters.length) {
        const [east, north] = pickOne(random, clusters)
        const spread = clusterSize * 1.6 * random()
        const offset = () => gaussian(random) * spread
        return sample([east + offset(), north + offset(), offset()], clusterSize * (0.15 + 0.2 * random()), field * 0.4, red, vividRed)
      }
      for (;;) {
        const pick = random()
        const { kind, center, axes, sizes } = bodies[Math.max(0, shares.findIndex((share) => pick <= share))]!
        const hot = random() < (kind === 'young' ? 0.8 : blueShare)
        const radius = (hot ? 1.1 : 0.97) / Math.sqrt(random() ** (-2 / 3) - 1)
        const z = 2 * random() - 1
        const phi = 2 * Math.PI * random()
        const across = radius * Math.sqrt(1 - z * z)
        const along = [across * Math.cos(phi) * sizes[0], across * Math.sin(phi) * sizes[1], radius * z * sizes[2]]
        const at = center.map((value, axis) => value + axes.reduce((sum, direction, index) => sum + direction[axis]! * along[index]!, 0)) as Vec3
        if (!(Math.hypot(...at) <= galaxy.galaxy.model_radius_pc)) continue
        const size = grain * halfLight * (0.004 + 0.008 * random())
        const bright = shine * (0.08 + 0.92 * random() ** 4)
        return hot ? sample(at, size, knots * bright, blue, vividBlue) : sample(at, size, field * bright, red, vividRed)
      }
    },
  }
}

function nearbyModel(id: string, radius: number, distance: number, disk: NonNullable<GalaxyDetails['disk']>): GalaxyModel {
  const windRed = color('#e8502e')
  const shape = nearbyStructures[id]!
  const { pitch, scatter = .2, bar, regions, burst = 0, wind = 0, shells = 0, ionized = 1, jet, mapped, flipped, gasArms, merger } = shape
  const frame = tiltedDisk(disk.inclination_deg, disk.position_angle_deg, disk.position_angle_deg + (flipped ? -90 : 90))
  const appearance = nearbyAppearance(id, radius, shape)
  const blue = color('#cee2ff'), vividBlue = color('#8fbaff')
  const red = color('#ff8c9c'), vividRed = color('#ff2f49'), warm = color('#fff0d9')
  // Telescopes resolve the brightest stars of the nearest galaxies into a fine grain;
  // farther out the same stars merge into the smooth light.
  const grain = Math.min(1, Math.max(.2, 9e5 / distance))
  // Regions crowded into a small part of a mapped disk share the light that spreads over a whole one.
  const crowded = mapped ? (shape.light?.[1] ?? 1) * Math.min(1, (Math.hypot(...regions.map(([x, y]) => Math.hypot(x!, y!))) / Math.sqrt(regions.length) / .45) ** 2) : 1
  // Each streamline keeps its own bend and reach along its full length.
  const streams = fixedPlaces(0x505 + radius, wind ? 120 : 0, (random) => ({
    angle: 2 * Math.PI * random(), flare: .3 + .4 * random(),
    bend: .18 * gaussian(random), reach: .12 + .5 * random(),
  }))
  // Arcs of shells blown by the starburst: a center, radius, axis and the part of the circle that shows.
  const loops = fixedPlaces(0x5e1 + radius, shells ? 46 : 0, (random) => {
    const tilt = Math.acos(2 * random() - 1), turn = 2 * Math.PI * random()
    return {
      center: [.15 * gaussian(random), .1 * gaussian(random), .1 * gaussian(random)] as Vec3, size: .12 + .3 * random() ** 1.5,
      axis: [Math.sin(tilt) * Math.cos(turn), Math.sin(tilt) * Math.sin(turn), Math.cos(tilt)] as Vec3,
      start: 2 * Math.PI * random(), arc: 1 + 2.6 * random(),
    }
  })
  // Young complexes: in spirals along the arms, loosening outward; in irregulars scattered
  // through the body. H II regions gather in the named complexes, as in the photographs.
  const associations = fixedPlaces(0x711 + radius, pitch ? 240 : mapped ? 400 : 96, (random) => {
    if (mapped) {
      // Brighter measured regions hold more stars and gas.
      let region = pickOne(random, regions)
      for (let i = 0; i < 2; i++) {
        const other = pickOne(random, regions)
        if (random() * (other[2]! + region[2]!) < other[2]!) region = other
      }
      return { at: region, named: random() < .6 }
    }
    if (regions.length && random() < (pitch ? .045 : .38)) return { at: pickOne(random, regions), named: true }
    // Starburst spirals form stars from the nucleus out; irregular starbursts are concentrated toward the center.
    const r = pitch ? .14 + .8 * random() ** (burst ? 1 : .5) : (.11 + .82 * random()) / (1 + burst)
    const theta = pitch ? -Math.log(r / .6) / pitch + (random() < .5 ? 0 : Math.PI) + scatter * (.4 + r) * gaussian(random) : 2 * Math.PI * random()
    return { at: [r * Math.cos(theta), bar * r * Math.sin(theta)] as [number, number], named: false }
  })
  return {
    emission: wind || gasArms ? 18_000 : pitch || jet || mapped ? 12_000 : 7600, featurePc: radius * .026,
    disk: { frame, appearance },
    lit: (band) => band !== 'gamma' || !!jet,
    sampleEmission(random, band) {
      const { field, knots } = appearance.profiles[band]
      const at = (u: number, v: number, w: number) => frame.toSky(radius * u, radius * v, radius * w)
      const pick = random()
      // Frayed conical walls with narrow strands rising out of the central starburst, or the
      // loops of its shells. Centaurus A instead has a collimated jet and two broad inner radio lobes.
      // Mapped galaxies show theirs only in radio waves and X-rays; it is too faint in visible light.
      const unseen = mapped && band !== 'radio' && band !== 'x-ray'
      const outflow = jet ? .24 : .48 * wind
      if (gasArms && random() < .33) {
        const west = random() < .6
        const arm = gasArms[west ? 0 : 1]!
        const along = random() ** .8 * (arm.length - 1)
        const from = arm[Math.floor(along)]!, to = arm[Math.floor(along) + 1]!
        const mix = along % 1
        // The western arm fans out into a plume south of its ridge.
        const fan = west && random() < .6 ? random() * Math.min(1, along / 2) : 0
        const [east, north] = [0, 1].map((k) => {
          const ridge = from[k]! * (1 - mix) + to[k]! * mix
          return ridge + fan * ([-.2, -.08][k]! - ridge) + (.01 + .006 * along) * gaussian(random)
        }) as [number, number]
        // They leave the disk's plane outward, so they recede less steeply than it does.
        const far = (disk.position_angle_deg + (flipped ? -90 : 90)) * DEG
        const away = .75 * Math.tan(disk.inclination_deg * DEG) * (east * Math.sin(far) + north * Math.cos(far))
        const alpha = (band === 'visible' ? .0025 : unseen ? 0 : band === 'radio' ? .045 : .035) * (1 - along / arm.length) ** .7 * (fan ? .6 : 1)
        return sample([radius * east, radius * north, radius * away], radius * (.016 + .02 * random()), alpha, windRed, vividRed)
      }
      if (pick < outflow) {
        const height = random()
        const side = random() < .5 ? -1 : 1
        if (jet) {
          const lobe = height > .4 && random() < .72
          const width = lobe ? .085 * Math.sin((height - .4) * 5) : .004 + .014 * height
          const bend = lobe ? side * .14 * Math.sin(5 * height) : .009 * Math.sin(13 * height)
          const gas = at(bend + width * gaussian(random), width * gaussian(random), height * side)
          const bright = band === 'radio' || band === 'x-ray' || band === 'gamma'
          const intensity = lobe ? (band === 'radio' ? .023 : 0) : bright ? .13 : 0
          return sample(gas, radius * (lobe ? .075 : .014), intensity * (side > 0 ? .54 : 1), blue, vividBlue)
        }
        const alpha = unseen ? 0 : band === 'visible' ? .032 : band === 'x-ray' ? .16 : band === 'radio' ? .06 : 0
        if (random() < shells) {
          const { center, size, axis, start, arc } = pickOne(random, loops)
          // Two directions across the axis span the loop's plane.
          const across = Math.abs(axis[2]) < .9 ? [axis[1], -axis[0], 0] : [0, axis[2], -axis[1]]
          const scale = Math.hypot(...across)
          const first = across.map((value) => value / scale) as Vec3
          const second: Vec3 = [axis[1] * first[2] - axis[2] * first[1], axis[2] * first[0] - axis[0] * first[2], axis[0] * first[1] - axis[1] * first[0]]
          const angle = start + arc * random()
          const ring = size * (1 + .05 * gaussian(random))
          const point = [0, 1, 2].map((k) => center[k]! + ring * (Math.cos(angle) * first[k]! + Math.sin(angle) * second[k]!)) as Vec3
          return sample(at(...point), radius * (.006 + .01 * random()), alpha * 3 * (1 - .6 * height), windRed, vividRed)
        }
        const stream = pickOne(random, streams)
        const z = .025 + height * stream.reach
        const theta = stream.angle + side * (.4 * z + .25 * Math.sin(z * 9 + stream.angle))
        const width = (.16 + z * stream.flare + .006 * gaussian(random)) * (mapped ? Math.sqrt(random()) : 1)
        const gas = at((width * Math.cos(theta) + stream.bend * z * z) * wind, width * Math.sin(theta) * wind, z * side * wind)
        const haze = mapped || random() < .55
        return sample(gas, radius * (haze ? .06 : .008 + .016 * z), alpha * wind * wind * (mapped ? .04 : haze ? .16 : .6) * (1 - height), windRed, vividRed)
      }
      // Starbursts put more of their light in young complexes.
      if (pick < (jet ? .95 : outflow + (1 - outflow) * (burst ? .35 : .49))) {
        // A merging pair's stars gather around its star-forming regions rather than one center.
        const place = merger ? pickOne(random, regions) : undefined
        const r = exponentialRadius(random, merger ? .006 : .23, 1)
        const angle = random() * Math.PI * 2
        const pos = at((place?.[0] ?? 0) + r * Math.cos(angle), (place?.[1] ?? 0) + r * Math.sin(angle) * bar, gaussian(random) * (jet ? .22 : merger ? .008 : .043))
        // A pair's radius spans its tails, so its stars would come out too large.
        return sample(pos, radius * (merger ? .3 : 1) * (.001 + .0015 * random()), field * grain * (.1 + .9 * random() ** 4), warm, warm)
      }
      const { at: [x, y], named } = pickOne(random, associations)
      const core = random() < .4 * burst
      const hydrogen = random() < (core || named ? mapped ? .5 : .3 : pitch ? .2 + .3 * burst : .06)
      // Complexes and their H II regions have about the same size in pc in every galaxy, smaller only in the smallest dwarfs.
      const pc = Math.min(1, radius / 2000)
      const spread = core ? .064 * radius : (hydrogen ? 45 : 140) * pc
      const u = (core ? 0 : x! * radius) + spread * gaussian(random)
      const v = (core ? 0 : y! * radius) + spread * gaussian(random)
      const pos = frame.toSky(u, v, gaussian(random) * (mapped ? Math.min(spread, .012 * radius) : .012 * radius))
      if (hydrogen) return sample(pos, (12 + 50 * random()) * (1 + .8 * burst) * pc, crowded * (mapped ? 1.5 : 1) * knots * ionized * (.06 + .3 * random() ** 3), red, vividRed)
      if (random() < .7) return sample(pos, 4 + 10 * random(), crowded * knots * (.18 + .8 * random() ** 4), blue, vividBlue)
      return sample(pos, (50 + 120 * random()) * pc, crowded * knots * .015, blue, vividBlue)
    },
  }
}

function galaxyModel(galaxy: GalaxyModelSource): GalaxyModel | undefined {
  if (galaxy.galaxy.disk) return nearbyModel(galaxy.id, galaxy.galaxy.model_radius_pc, galaxy.galaxy.distance_pc, galaxy.galaxy.disk)
  return galaxy.galaxy.spheroid ? dwarfModel(galaxy) : LOCAL_GROUP_MODELS[galaxy.id]?.()
}

/** World directions of east, north and away from the Sun at a galaxy's center. */
export function skyFrame(details: Pick<GalaxyDetails, 'ra_deg' | 'dec_deg'>): [Vector3, Vector3, Vector3] {
  const toWorld = (equatorial: Vec3) => {
    const [x, y, z] = ICRS_TO_GALACTIC_ROWS.map((row) => row[0] * equatorial[0] + row[1] * equatorial[1] + row[2] * equatorial[2])
    return galacticToWorld({ x_pc: x!, y_pc: y!, z_pc: z! })
  }
  const alpha = details.ra_deg * DEG
  const delta = details.dec_deg * DEG
  return [
    toWorld([-Math.sin(alpha), Math.cos(alpha), 0]),
    toWorld([-Math.sin(delta) * Math.cos(alpha), -Math.sin(delta) * Math.sin(alpha), Math.cos(delta)]),
    toWorld([Math.cos(delta) * Math.cos(alpha), Math.cos(delta) * Math.sin(alpha), Math.sin(delta)]),
  ]
}

/** The first `limit` puffs of one galaxy, relative to its center in world axes; every larger limit yields the same prefix. */
export function generateLocalGalaxyPuffs(galaxy: GalaxyModelSource, limit?: number, band: WavelengthBandId = 'visible'): PuffInstances {
  const model = galaxyModel(galaxy)
  if (!model) throw new Error(`No galaxy model: ${galaxy.id}`)
  return modelPuffs(galaxy, model, limit ?? model.emission, band)
}

function modelPuffs(galaxy: GalaxyModelSource, model: GalaxyModel, limit: number, band: WavelengthBandId): PuffInstances {
  const count = Math.min(model.emission, limit)
  const random = seededRandom([...galaxy.id].reduce((hash, character) => Math.imul(hash ^ character.charCodeAt(0), 16777619), 0x811c))
  const [east, north, away] = skyFrame(galaxy.galaxy)
  const buffer = puffBuffer(count, 1 / model.featurePc)
  const position = new Vector3()
  for (let index = 0; index < count; index++) {
    const { at, radius, alpha, real, vivid } = model.sampleEmission(random, band)
    position.copy(east).multiplyScalar(at[0]).addScaledVector(north, at[1]).addScaledVector(away, at[2])
    buffer.add([position.x, position.y, position.z], radius, alpha, real, vivid)
  }
  return buffer.puffs
}

function localGalaxySource(galaxy: Star & { galaxy: GalaxyDetails }, model: GalaxyModel): PuffSource {
  const radius = galaxy.galaxy.model_radius_pc
  let puffs: PuffInstances | null = null
  let variant: WavelengthBandId = 'visible'
  return {
    count: model.emission,
    budget: model.budget,
    exposure: (_, band) => Number(model.lit?.(band) ?? band !== 'gamma'),
    extent: { center: galacticToWorld(galaxy), semiAxes: [radius, radius] },
    instances(limit, band = 'visible') {
      // Generated only as far as the view has needed it.
      if (!puffs || puffs.count < limit || variant !== band) puffs = modelPuffs(galaxy, model, limit, band)
      variant = band
      return puffs
    },
  }
}

export type GalaxyComponent = { mesh: Mesh | Points } & Pick<NebulaLayer, 'setVisible' | 'setBand' | 'setColorMode' | 'setOpacity' | 'dispose'>
  & Partial<Pick<NebulaLayer, 'setViewportHeight' | 'updateDetail' | 'renderOffscreen' | 'setMinimumExposure'>>

/** A galaxy's stars and gas, then its disk with the dust, placed at its center; none without a model. */
export function createLocalGalaxyLayers(galaxy: Star, mode: StarColorMode): GalaxyComponent[] {
  if (!galaxy.galaxy) return []
  const source = galaxy as Star & { galaxy: GalaxyDetails }
  const model = galaxyModel(source)
  if (!model) return []
  return localGalaxyParts(source, model, mode).layers
}

function localGalaxyParts(source: Star & { galaxy: GalaxyDetails }, model: GalaxyModel, mode: StarColorMode) {
  const center = galacticToWorld(source)
  const puffs = createPuffLayer([localGalaxySource(source, model)], mode, { maxScreenFraction: 0.25 })
  // Puffs are stored relative to the center, which keeps them precise millions of light-years out.
  puffs.mesh.position.copy(center)
  // The shared quad alone has no useful bounds. Include the outskirts
  // and the sprites around them so offscreen neighbors can be culled.
  puffs.mesh.geometry.boundingSphere = new Sphere(new Vector3(), 3 * source.galaxy.model_radius_pc)
  puffs.mesh.frustumCulled = true
  const { frame, appearance } = model.disk
  const basis = new Matrix4().makeBasis(
    new Vector3(...frame.toSky(1, 0, 0)), new Vector3(...frame.toSky(0, 1, 0)), new Vector3(...frame.toSky(0, 0, 1)),
  )
  const disk = createGalaxyDisk(skyFrame(source.galaxy), basis, mode, appearance)
  disk.mesh.position.copy(center)
  return { puffs, disk, layers: [puffs, disk] }
}

// Level of detail by width on screen, in device pixels. Narrow galaxies are dots of light drawn together; the
// model takes over across this range, and its structure map loads at the start of it.
const MODEL_PX = 20
const MODEL_FADE = 1.6
// In a crowded view only this many of the widest get their model. The range moves up to the next one's width,
// so galaxies still pass smoothly from one to the other.
const MOST_MODELS = 24
/** Structure maps kept in graphics memory, up to 4 MB each. Beyond these, the ones unseen for longest are freed. */
const MOST_MAPS = 24
// Within the Milky Way galaxies glow at their own size, as in the night sky. From outside (pc from its center) they
// grow into dots that can always be found.
const MARKED_PC: [number, number] = [15_000, 40_000]
// Within it, one narrower than about a pixel does not show.
const SHOWN_PX: [number, number] = [1.5, 3]
// The widest disk on screen is drawn at half resolution from this width, and back at full resolution below the lower one.
const CLOSE_PX = [240, 320] as const

export interface GalaxyLayer extends Pick<OffscreenGalaxy, 'renderOffscreen' | 'invalidate'> {
  group: Group
  /** Takes effect for the galaxies other than the Milky Way with the next update. Near the Sun, those the panorama
   * cannot resolve add their resolved share of the last opacity as they grow on screen. */
  setOpacity(opacity: number, resolved: number): void
  setColorMode(mode: StarColorMode): void
  /** Weighs each galaxy's starlight and dust for the band. */
  setBand(band: WavelengthBandId): void
  setViewportHeight(pixels: number, pixelRatio?: number): void
  /** Picks each galaxy's detail for the camera and draws the farther galaxies first, so nearer dust dims them. */
  update(camera: Camera): void
  dispose(): void
}

/** The Milky Way. Its glow is drawn offscreen, ahead of the frame. */
export interface MilkyWayModel { glow: OffscreenGalaxy; layers: GalaxyComponent[] }

/** A galaxy's light in each band relative to visible light, for its dot. */
const bandBrightness = ({ profiles, uniforms }: DiskAppearance) => (band: WavelengthBandId) => {
  const { central, disk, young } = profiles[band]
  return band === 'gamma' && uniforms?.highEnergy?.value ? 1 : central + disk + young
}

/** `onLoad` asks for a frame once a galaxy's structure map has loaded. */
export function createGalaxyLayer(mode: StarColorMode, galaxies: readonly Star[], { glow, layers: homeLayers }: MilkyWayModel, onLoad = () => {}): GalaxyLayer {
  const milkyWay = { center: GALACTIC_CENTER, layers: homeLayers }
  const others = galaxies.flatMap((galaxy) => {
    const source = galaxy as Star & { galaxy: GalaxyDetails }
    const model = galaxy.galaxy && galaxyModel(source)
    if (!model) return []
    const { puffs, disk, layers } = localGalaxyParts(source, model, mode)
    // `light` is the opacity last applied to the model; every layer starts shown.
    return [{ center: galacticToWorld(galaxy), radius: galaxy.galaxy!.model_radius_pc, layers, puffs, disk, share: 0, width: 0, light: 1, bounds: new Sphere(galacticToWorld(galaxy), 3 * galaxy.galaxy!.model_radius_pc), inView: false, seen: 0,
      palette: galaxy.galaxy!.palette, brightness: bandBrightness(model.disk.appearance) }]
  })
  const close = createCloseDiskPass()
  // The Milky Way's dot comes after the others'. Its model stays, however small.
  const home = galaxies.flatMap(({ id, galaxy }) => id === 'milky-way' && galaxy
    ? [{ center: GALACTIC_CENTER, radius: galaxy.model_radius_pc, palette: galaxy.palette, brightness: () => 1 }] : [])
  const glows = createGalaxyGlows([...others, ...home], mode)
  const all = [milkyWay, ...others]
  const renderOrderStep = 0.8 / all.length
  const group = new Group()
  for (const { layers } of all) {
    for (const layer of layers) {
      layer.setVisible([true])
      group.add(layer.mesh)
    }
  }
  if (others.length > 0) group.add(close.mesh, glows.points)
  const eachLayer = (action: (layer: GalaxyComponent) => void) => all.forEach(({ layers }) => layers.forEach(action))
  const cameraPosition = new Vector3()
  const frustum = new Frustum(), viewProjection = new Matrix4()
  // Around the whole model. Its glow and clouds are skipped while it is out of view, but only once they were drawn, so that
  // their programs are ready when it comes into view.
  const homeBounds = new Sphere(GALACTIC_CENTER, 30_000)
  glow.mesh.geometry.boundingSphere = homeBounds
  glow.mesh.frustumCulled = true
  let homeInView = true, homeDrawn = false
  let shownOpacity = 0, homeWidth = 0, resolvedOpacity = 0, viewportHeight = 1, pixelRatio = 1, marked = 0, modelPx = MODEL_PX, updates = 0
  const refresh = () => {
    close.invalidate()
    onLoad()
  }
  // Layers with nothing to show are not drawn at all.
  function fade(layers: readonly GalaxyComponent[], opacity: number, previous: number): void {
    for (const layer of layers) {
      if (opacity > 0 !== previous > 0) layer.setVisible([opacity > 0])
      layer.setOpacity(opacity)
    }
  }
  function showOthers(): void {
    others.forEach((other, index) => {
      const opacity = shownOpacity + resolvedOpacity * other.share
      const model = other.inView ? distanceFade(other.width, [modelPx, MODEL_FADE * modelPx]) : 0
      const light = opacity * model
      const { map } = other.disk
      if (light > 0) {
        other.seen = updates
        map?.load(refresh)
      }
      // The dot stays until the map is there.
      const dot = map && !map.loaded ? 1 : 1 - model
      const own = distanceFade(other.width, SHOWN_PX)
      glows.set(index, other.width, other.inView ? opacity * dot * (own + (1 - own) * marked) : 0, marked, pixelRatio)
      if (light === other.light) return
      fade(other.layers, light, other.light)
      if (close.disk === other.disk.mesh) close.invalidate()
      other.light = light
    })
    if (home.length > 0) glows.set(others.length, homeWidth, shownOpacity * marked * (1 - distanceFade(homeWidth, [MODEL_PX, MODEL_FADE * MODEL_PX])), marked, pixelRatio)
    glows.commit()
  }
  function releaseMaps(): void {
    const loaded = others.filter(({ disk }) => disk.map?.loaded)
    if (loaded.length <= MOST_MAPS) return
    loaded.sort((first, second) => first.seen - second.seen)
    for (const { disk, light } of loaded.slice(0, loaded.length - MOST_MAPS)) if (light === 0) disk.map!.release()
  }
  return {
    group,
    renderOffscreen(renderer, camera) {
      const { frame } = renderer.info.render
      if (homeInView || !homeDrawn) glow.renderOffscreen(renderer, camera)
      homeDrawn ||= renderer.info.render.frame !== frame
      close.render(renderer, camera)
    },
    invalidate() {
      glow.invalidate()
      homeDrawn = false
      close.invalidate()
      // A lost context takes the maps with it, and their decoded images are gone.
      for (const { disk } of others) disk.map?.release()
    },
    setOpacity(opacity, resolved) {
      shownOpacity = opacity
      resolvedOpacity = resolved
      group.visible = opacity > 0 || (others.length > 0 && resolved > 0)
      for (const layer of milkyWay.layers) {
        layer.mesh.visible = opacity > 0
        layer.setOpacity(opacity)
      }
    },
    setColorMode(next) {
      eachLayer((layer) => layer.setColorMode(next))
      glows.setColorMode(next)
      close.invalidate()
    },
    setBand(band) {
      for (const layer of milkyWay.layers) layer.setBand(band)
      // Each puff galaxy's layers are its starlight, then its dust.
      const { emission, dust } = GALAXY_BANDS[band]
      for (const { layers } of others) layers.forEach((layer, index) => layer.setBand(band, index === 0 ? emission : dust))
      glows.setBand(band)
      close.invalidate()
    },
    setViewportHeight(pixels, ratio = 1) {
      viewportHeight = pixels
      pixelRatio = ratio
      eachLayer((layer) => layer.setViewportHeight?.(pixels))
    },
    update(camera) {
      if (!group.visible) return
      cameraPosition.setFromMatrixPosition(camera.matrixWorld)
      const pixelsPerRadian = camera.projectionMatrix.elements[5]! * viewportHeight / 2
      frustum.setFromProjectionMatrix(viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem, camera.reversedDepth)
      homeInView = frustum.intersectsSphere(homeBounds)
      let widest: (typeof others)[number] | undefined
      for (const other of others) {
        const distance = other.center.distanceTo(cameraPosition)
        if (resolvedOpacity > 0) other.share = resolvedShare(other.radius, distance, pixelsPerRadian, camera instanceof PerspectiveCamera ? camera.zoom : 1)
        other.width = distance > other.radius ? 2 * other.radius / distance * pixelsPerRadian : Infinity
        other.inView = frustum.intersectsSphere(other.bounds)
        if (other.inView && (!widest || other.width > widest.width)) widest = other
      }
      const widths = others.filter(({ inView, width }) => inView && width > MODEL_PX).map(({ width }) => width)
      modelPx = widths.length > MOST_MODELS ? widths.sort((first, second) => second - first)[MOST_MODELS]! : MODEL_PX
      const homeDistance = cameraPosition.distanceTo(GALACTIC_CENTER)
      marked = distanceFade(homeDistance, MARKED_PC)
      homeWidth = home.length > 0 ? 2 * home[0]!.radius / homeDistance * pixelsPerRadian : 0
      updates++
      showOthers()
      releaseMaps()
      // The pass keeps its disk until it narrows past the lower width or another grows past it.
      const held = others.find((other) => other.disk.mesh === close.disk)
      const keep = held && held.light > 0 && held.width >= CLOSE_PX[0] && held.width >= widest!.width
      close.hold(keep ? held.disk.mesh : widest && widest.light > 0 && widest.width >= CLOSE_PX[1] ? widest.disk.mesh : null)
      // Above the panorama (-1) and below the sky grid, star marks and labels (1 and up); each galaxy's dust right after its light.
      ;[...all].sort((first, second) => second.center.distanceToSquared(cameraPosition) - first.center.distanceToSquared(cameraPosition))
        .forEach(({ layers }, rank) => layers.forEach((layer, index) => { layer.mesh.renderOrder = -0.9 + renderOrderStep * (rank + 0.5 * index) }))
      close.mesh.renderOrder = close.disk?.renderOrder ?? 0
      for (const layer of milkyWay.layers) layer.updateDetail?.(camera)
      for (const { light, puffs } of others) if (light > 0) puffs.updateDetail(camera)
    },
    dispose() {
      close.dispose()
      glows.dispose()
      group.remove(close.mesh, glows.points)
      eachLayer((layer) => layer.dispose())
    },
  }
}
