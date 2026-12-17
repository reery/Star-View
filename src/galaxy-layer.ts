import { Color, Group, Matrix4, Sphere, Vector3, type Camera, type ColorRepresentation, type Mesh, type Points } from 'three'
import { galacticToWorld, type StarColorMode } from './astronomy'
import { ICRS_TO_GALACTIC_ROWS, type GalaxyDetails, type Star } from './catalog-model'
import { createPuffLayer, gaussian, seededRandom, type NebulaLayer, type PuffInstances, type PuffSource } from './nebula-layer'
import { andromedaAppearance, M31_ARM, M31_OUTER, M31_PITCH, M31_RING } from './andromeda'
import { dwarfAppearance, dwarfStars } from './dwarf-galaxies'
import { createGalaxyDisk, type DiskAppearance, type OffscreenGalaxy } from './galaxy-disk'
import { lmcAppearance, LMC4, N11, N44, N159, TARANTULA } from './large-magellanic-cloud'
import { GALACTIC_CENTER } from './milky-way-arms'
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

// The Local Group galaxies near the Milky Way, each generated from its published geometry: the disk's tilt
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
  emission: number
  dust: number
  /** Noise features about this many pc across. */
  featurePc: number
  disk?: { frame: ReturnType<typeof tiltedDisk>; appearance: DiskAppearance }
  /** Bands that show the puffs; all but gamma rays without it. */
  lit?(band: WavelengthBandId): boolean
  /** Puffs to draw at a share of the view height, for single stars that must not widen into a haze when thinned. */
  budget?: PuffSource['budget']
  sampleEmission(random: Random, band: WavelengthBandId): PuffSample
  sampleDust(random: Random): PuffSample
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
    emission: 12_000, dust: 0, featurePc: 220,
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
    sampleDust: () => { throw new Error('Andromeda dust is drawn with the disk.') },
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
    emission: 11_000, dust: 0, featurePc: 110,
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
    sampleDust: () => { throw new Error('Triangulum dust is drawn with the disk.') },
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
    emission: 10_400, dust: 0, featurePc: 95,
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
    sampleDust: () => { throw new Error('LMC dust is drawn with the disk.') },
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
    emission: 10_400, dust: 0, featurePc: 95,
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
    sampleDust: () => { throw new Error('SMC dust is drawn with its glow.') },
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
type GalaxyModelSource = Pick<Star, 'id'> & { galaxy: Pick<GalaxyDetails, 'ra_deg' | 'dec_deg' | 'model_radius_pc' | 'palette' | 'spheroid'> }

function dwarfModel(galaxy: GalaxyModelSource): GalaxyModel {
  const { half_light_radius_pc: halfLight } = galaxy.galaxy.spheroid!
  const { bodies, shares, blue: blueShare, clusters, gain } = dwarfStars(galaxy)
  const appearance = dwarfAppearance(galaxy)
  const blue = color('#c9dcff'), vividBlue = color('#86b0ff')
  const red = color('#ffd9b0'), vividRed = color('#ffb066')
  const clusterSize = Math.min(12, 0.02 * halfLight)
  // Fainter galaxies show fewer bright stars, but never none.
  const shine = Math.min(1, 2.2 * Math.sqrt(gain))
  return {
    emission: DWARF_STARS, dust: 0, featurePc: 2 * halfLight,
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
        const size = halfLight * (0.004 + 0.008 * random())
        const bright = shine * (0.08 + 0.92 * random() ** 4)
        return hot ? sample(at, size, knots * bright, blue, vividBlue) : sample(at, size, field * bright, red, vividRed)
      }
    },
    sampleDust: () => { throw new Error('Dwarf galaxy dust is drawn with the smooth light.') },
  }
}

function galaxyModel(galaxy: GalaxyModelSource): GalaxyModel | undefined {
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
export function generateLocalGalaxyPuffs(galaxy: GalaxyModelSource, kind: 'emission' | 'dust', limit?: number, band: WavelengthBandId = 'visible'): PuffInstances {
  const model = galaxyModel(galaxy)
  if (!model) throw new Error(`No galaxy model: ${galaxy.id}`)
  return modelPuffs(galaxy, model, kind, limit ?? model[kind], band)
}

function modelPuffs(galaxy: GalaxyModelSource, model: GalaxyModel, kind: 'emission' | 'dust', limit: number, band: WavelengthBandId): PuffInstances {
  const count = Math.min(model[kind], limit)
  const random = seededRandom([...galaxy.id].reduce((hash, character) => Math.imul(hash ^ character.charCodeAt(0), 16777619), kind === 'dust' ? 0x9e37 : 0x811c))
  const [east, north, away] = skyFrame(galaxy.galaxy)
  const buffer = puffBuffer(count, 1 / model.featurePc)
  const position = new Vector3()
  for (let index = 0; index < count; index++) {
    const { at, radius, alpha, real, vivid } = kind === 'dust' ? model.sampleDust(random) : model.sampleEmission(random, band)
    position.copy(east).multiplyScalar(at[0]).addScaledVector(north, at[1]).addScaledVector(away, at[2])
    buffer.add([position.x, position.y, position.z], radius, alpha, real, vivid)
  }
  return buffer.puffs
}

function localGalaxySource(galaxy: Star & { galaxy: GalaxyDetails }, kind: 'emission' | 'dust', model: GalaxyModel): PuffSource {
  const radius = galaxy.galaxy.model_radius_pc
  let puffs: PuffInstances | null = null
  let variant: WavelengthBandId = 'visible'
  return {
    count: model[kind],
    budget: model.budget,
    exposure: model.disk ? (_, band) => Number(model.lit?.(band) ?? band !== 'gamma') : undefined,
    extent: { center: galacticToWorld(galaxy), semiAxes: [radius, radius] },
    instances(limit, band = 'visible') {
      // Generated only as far as the view has needed it.
      const next = model.disk ? band : 'visible'
      if (!puffs || puffs.count < limit || variant !== next) puffs = modelPuffs(galaxy, model, kind, limit, next)
      variant = next
      return puffs
    },
  }
}

export type GalaxyComponent = { mesh: Mesh | Points } & Pick<NebulaLayer, 'setVisible' | 'setBand' | 'setColorMode' | 'setOpacity' | 'dispose'>
  & Partial<Pick<NebulaLayer, 'setViewportHeight' | 'updateDetail' | 'renderOffscreen' | 'setMinimumExposure'>>

/** A galaxy's starlight and, where its model has any, its dust, placed at its center; none without a model. */
export function createLocalGalaxyLayers(galaxy: Star, mode: StarColorMode): GalaxyComponent[] {
  if (!galaxy.galaxy) return []
  const source = galaxy as Star & { galaxy: GalaxyDetails }
  const model = galaxyModel(source)
  if (!model) return []
  const center = galacticToWorld(galaxy)
  const layers: GalaxyComponent[] = (['emission', 'dust'] as const).filter((kind) => model[kind] > 0).map((kind) => {
    const layer = createPuffLayer([localGalaxySource(source, kind, model)], mode, { absorb: kind === 'dust', maxScreenFraction: 0.25 })
    // Puffs are stored relative to the center, which keeps them precise millions of light-years out.
    layer.mesh.position.copy(center)
    // The shared quad alone has no useful bounds. Include the outskirts
    // and the sprites around them so offscreen neighbors can be culled.
    layer.mesh.geometry.boundingSphere = new Sphere(new Vector3(), 3 * source.galaxy.model_radius_pc)
    layer.mesh.frustumCulled = true
    return layer
  })
  if (model.disk) {
    const { frame, appearance } = model.disk
    const basis = new Matrix4().makeBasis(
      new Vector3(...frame.toSky(1, 0, 0)), new Vector3(...frame.toSky(0, 1, 0)), new Vector3(...frame.toSky(0, 0, 1)),
    )
    const disk = createGalaxyDisk(skyFrame(galaxy.galaxy), basis, mode, appearance)
    disk.mesh.position.copy(center)
    layers.push(disk)
  }
  return layers
}

export interface GalaxyLayer extends Pick<OffscreenGalaxy, 'renderOffscreen' | 'invalidate'> {
  group: Group
  /** The Milky Way model and the other galaxies fade on their own schedules. */
  setOpacity(milkyWay: number, others: number): void
  setColorMode(mode: StarColorMode): void
  /** Weighs each galaxy's starlight and dust for the band. */
  setBand(band: WavelengthBandId): void
  setViewportHeight(pixels: number): void
  /** Picks each galaxy's detail for the camera and draws the farther galaxies first, so nearer dust dims them. */
  update(camera: Camera): void
  dispose(): void
}

/** One version of the Milky Way. A glow drawn offscreen is rendered ahead of the frame. */
export interface MilkyWayModel { glow?: OffscreenGalaxy; layers: GalaxyComponent[] }

export function createGalaxyLayer(mode: StarColorMode, galaxies: readonly Star[], { glow, layers: homeLayers }: MilkyWayModel): GalaxyLayer {
  const milkyWay = { center: GALACTIC_CENTER, layers: homeLayers }
  const others = galaxies.flatMap((galaxy) => {
    const layers = createLocalGalaxyLayers(galaxy, mode)
    return layers.length > 0 ? [{ center: galacticToWorld(galaxy), layers }] : []
  })
  const all = [milkyWay, ...others]
  const renderOrderStep = 0.8 / all.length
  const group = new Group()
  for (const { layers } of all) {
    for (const layer of layers) {
      layer.setVisible([true])
      group.add(layer.mesh)
    }
  }
  const eachLayer = (action: (layer: GalaxyComponent) => void) => all.forEach(({ layers }) => layers.forEach(action))
  const cameraPosition = new Vector3()
  return {
    group,
    renderOffscreen: (renderer, camera) => glow?.renderOffscreen(renderer, camera),
    invalidate: () => glow?.invalidate(),
    setOpacity(milkyWayOpacity, otherOpacity) {
      group.visible = milkyWayOpacity > 0 || (others.length > 0 && otherOpacity > 0)
      for (const layer of milkyWay.layers) {
        // Puff layers show and hide themselves by what they have to draw.
        if (glow) layer.mesh.visible = milkyWayOpacity > 0
        layer.setOpacity(milkyWayOpacity)
      }
      for (const { layers } of others) for (const layer of layers) layer.setOpacity(otherOpacity)
    },
    setColorMode(next) {
      eachLayer((layer) => layer.setColorMode(next))
    },
    setBand(band) {
      if (glow) for (const layer of milkyWay.layers) layer.setBand(band)
      // Each puff galaxy's layers are its starlight, then its dust.
      const { emission, dust } = GALAXY_BANDS[band]
      for (const { layers } of glow ? others : all) layers.forEach((layer, index) => layer.setBand(band, index === 0 ? emission : dust))
    },
    setViewportHeight(pixels) {
      eachLayer((layer) => layer.setViewportHeight?.(pixels))
    },
    update(camera) {
      if (!group.visible) return
      cameraPosition.setFromMatrixPosition(camera.matrixWorld)
      // Above the panorama (-1) and below the sky grid, star marks and labels (1 and up); each galaxy's dust right after its light.
      ;[...all].sort((first, second) => second.center.distanceToSquared(cameraPosition) - first.center.distanceToSquared(cameraPosition))
        .forEach(({ layers }, rank) => layers.forEach((layer, index) => { layer.mesh.renderOrder = -0.9 + renderOrderStep * (rank + 0.5 * index) }))
      for (const { layers } of all) for (const layer of layers) layer.updateDetail?.(camera)
    },
    dispose() {
      eachLayer((layer) => layer.dispose())
    },
  }
}
