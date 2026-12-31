import { Color, Matrix3, Vector2, Vector3, Vector4 } from 'three'
import type { GalaxyDetails, Star } from './catalog-model'
import type { DiskAppearance, DiskProfiles } from './galaxy-disk'

export type DwarfSource = Pick<Star, 'id'> & { galaxy: Pick<GalaxyDetails, 'model_radius_pc' | 'palette' | 'spheroid'> }
type Vec3 = [number, number, number]

// All offsets are in pc east and north of the galaxy's center at its catalog distance, and away from the Sun.
// Depths within a galaxy are unmeasured unless noted, so its details lie at the depth of its center.

/** One Plummer ellipsoid of stars. Sums of them follow every brightness profile and have exact integrals along a ray. */
interface DwarfBody {
  kind: 'old' | 'core' | 'young'
  center: Vec3
  /** Unit vectors along the long, the short and the third axis. */
  axes: [Vec3, Vec3, Vec3]
  sizes: Vec3
  /** Surface brightness seen through its center, relative to the galaxy's mean within the half-light radius. */
  light: number
}

/** A source too small to resolve: how bright it looks in visible light to near infrared, in radio and in X-rays. */
interface DwarfPoint { at: Vec3; radius: number; visible?: number; radio?: number; xray?: number }

interface DwarfDetails {
  /** Plummer scale and central light of each body, in half-light radii and mean brightness; one Plummer sphere if absent. */
  profile?: readonly (readonly [number, number])[]
  /** Turns the outer bodies, so tides twist the outskirts. */
  twist?: (scale: number) => { angle: number; ellipticity: number }
  /** Inclination of the long axis to the sky, its end at the position angle being the far one. */
  tilt?: number
  /** A round body seen from the side, as deep as it is long. */
  oblate?: true
  bodies?: readonly { kind: DwarfBody['kind']; at: readonly [number, number]; size: number; ellipticity: number; angle: number; light: number }[]
  points?: readonly DwarfPoint[]
  /** Dust and gas clouds: east, north, radius and density. */
  clouds?: readonly (readonly [number, number, number, number])[]
  /** Lanes of dust, as paths through places: east, north, away, radius and density. */
  lanes?: readonly (readonly (readonly [number, number, number, number, number])[])[]
  /** How many times wider the threads in the lanes are than those of Messier 84. */
  threads?: number
  /** Exposed so that details show inside the bright center, with globular clusters as fine points around it. */
  photographic?: true
  /** Globular clusters at their SIMBAD positions. */
  clusters?: readonly (readonly [number, number])[]
  /** Share of blue horizontal-branch and young stars among the resolved ones. */
  blue?: number
  gamma?: number
  xray?: number
  /** Diffuse radio glow of the whole body. */
  radio?: number
  jet?: DwarfJet
}

/** A jet from the center, drawn as a thin stream with brighter knots. */
interface DwarfJet {
  /** Position angle on the sky, and the angle between the jet and the direction to the Sun. */
  angle: number
  toward: number
  /** Length and width at the far end as seen from the Sun, in pc. */
  length: number
  width: number
  /** Place along the jet from 0 to 1, spread and brightness of each knot. */
  knots: readonly (readonly [number, number, number])[]
}

// Sérsic profiles as sums of Plummer spheres, fitted from 0.03 to 6 half-light radii.
const EXPONENTIAL = [[0.233, 0.872], [1.07, 1.817]] as const
const SERSIC_1_4 = [[0.21, 2.294], [0.852, 0.899], [1.127, 0.979]] as const // NGC 147 (Crnojević et al. 2014)
const SERSIC_1_8 = [[0.12, 3.682], [0.487, 2.694], [1.491, 0.602]] as const // NGC 185 (Crnojević et al. 2014)
const DE_VAUCOULEURS = [[0.048, 25.485], [0.161, 8.652], [0.48, 2.325], [1.364, 0.387], [3.861, 0.03]] as const // M32 (Gil de Paz et al. 2005)

// Giant ellipticals, with their contrast compressed as in photographs that show their faint outskirts.
const GIANT = [[0.1, 7], [0.35, 3.4], [1, 1.5], [2.4, 0.4]] as const

// M87 from its knots at 0.9″ (HST-1), 2.8″ (D), 5.9″ (E), 8.4″ (F), 12.4″ (A), 14.4″ (B), 17.8″ (C) and 21″ (G), at 81 pc each.
// It points within about 17° of us (Mertens et al. 2016), so it is far longer than it looks.
const M87_JET: DwarfJet = {
  angle: 290, toward: 17, length: 2000, width: 62,
  knots: [[.037, .012, .5], [.115, .025, .3], [.24, .025, .25], [.345, .03, .4], [.505, .026, 1.5], [.585, .04, .9], [.725, .035, .7], [.86, .07, .25]],
}

// The northern lane, on the near side, from east to west, then the one through the nucleus: pc east, north and away, radius and density.
const M84_LANES = [
  [[742, 227, -120, 95, 1], [499, 176, -200, 60, .8], [216, 188, -260, 42, .9], [-48, 140, -260, 38, .7], [-240, 78, -200, 42, .9], [-413, -40, -120, 48, 1]],
  [[237, 63, -40, 34, .9], [73, 44, -50, 30, .7], [-84, -29, -40, 32, .9]],
] as const

// The same for photographic exposures: with the sharp peak of light in the center, and a halo as bright as in the DESI Legacy Survey images.
const PHOTO_GIANT = [[0.03, 10], [0.1, 7], [0.35, 3.4], [1, 1.5], [2.6, 0.75]] as const

// On Hubble's image (opo0511a), whose right side is north, at 14 pc per pixel: the lane through the nucleus, the arc north of it and the larger patches around them.
const FORNAX_A_LANES = [
  [[980, -3080, -200, 260, .6], [1400, -1820, -300, 330, .8], [560, -700, -250, 200, 1], [0, 0, -150, 130, 1], [-210, 980, -250, 180, .9], [-1260, 2100, -300, 280, 1]],
  [[1680, 4900, -500, 200, .7], [0, 5250, -700, 200, .9], [-1400, 4970, -800, 260, 1], [-3220, 3920, -800, 280, 1], [-3920, 2660, -700, 220, .8]],
  [[2240, -3080, -100, 420, .45], [2380, -1260, -200, 380, .55]],
  [[-1260, -1640, -300, 230, .7], [-900, -1300, -300, 170, .6]],
  [[5040, -4200, 100, 380, .3], [4480, -3080, 0, 300, .35]],
  [[3080, 4480, -300, 280, .3], [1680, 4900, -500, 240, .6]],
] as const
// The small ring of dust that Hubble sees around the nucleus, steeply tilted along the galaxy; which side is nearer is illustrative.
const NGC_1380_RING = [Array.from({ length: 9 }, (_, index) => {
  const [along, across] = [350 * Math.cos(index * Math.PI / 4), 350 * Math.sin(index * Math.PI / 4)]
  const [east, north] = [along * Math.sin(.122) + .26 * across * Math.cos(.122), along * Math.cos(.122) - .26 * across * Math.sin(.122)]
  return [east, north, .966 * across, 45, .8] as const
})]

const DWARFS: Record<string, DwarfDetails> = {
  'segue-1': { blue: .16 },
  'reticulum-ii': { blue: .32 },
  // A younger, colder population inside the diffuse old body (MUSE-Faint).
  'leo-t': { blue: .25, radio: .26, bodies: [{ kind: 'young', at: [0, 0], size: 78, ellipticity: .12, angle: 121, light: .68 }] },
  // A prolate body whose eastern end is the far one, inclined 43° (del Pino et al. 2021). The cluster M54 sits in
  // its core. Its millisecond pulsars explain part of the Fermi bubbles' cocoon (Crocker et al. 2022).
  'sagittarius-dwarf-galaxy': {
    tilt: 43, clusters: [[-131, 32]], gamma: 0.2,
    points: [{ at: [-131, 32, 0], radius: 14, visible: 0.8, xray: 0.4 }],
  },
  // Stars younger than about a billion years crowd into two groups along an east–west line, across the old body
  // (Wang et al. 2019). XMM-Newton found X-ray sources near two of the six globular clusters (Nucita et al. 2013).
  'fornax-dwarf-galaxy': {
    bodies: [
      { kind: 'young', at: [150, 0], size: 230, ellipticity: 0.25, angle: 90, light: 0.85 },
      { kind: 'young', at: [-200, 60], size: 190, ellipticity: 0.2, angle: 90, light: 0.65 },
      { kind: 'young', at: [0, 0], size: 600, ellipticity: 0.18, angle: 47, light: 0.3 },
    ],
    clusters: [[-1460, 805], [-587, -750], [-41, 620], [126, -73], [1265, 1009], [119, 211]],
    points: [{ at: [-41, 620, 0], radius: 10, xray: 0.4 }, { at: [126, -73, 0], radius: 10, xray: 0.4 }],
    blue: 0.36,
  },
  // Its brightest X-ray sources proved to be quasars and galaxies far behind it (Arnason et al. 2019), so it stays dark there.
  'sculptor-dwarf-galaxy': { blue: 0.36 },
  // Draco C1, a white dwarf fed by a carbon star, is its one sure X-ray source (Saeedi et al. 2016).
  'draco-dwarf-galaxy': { blue: 0.18, points: [{ at: [-56, -121, 0], radius: 4, xray: 0.5 }] },
  // A second clump with 7% of the stars lies northeast on the long axis, perhaps a dissolved cluster (Kleyna et al. 2003).
  'ursa-minor-dwarf-galaxy': {
    blue: 0.46, bodies: [{ kind: 'old', at: [180, 150], size: 90, ellipticity: 0, angle: 0, light: 0.9 }],
  },
  'carina-dwarf-galaxy': { blue: 0.24 },
  'sextans-dwarf-galaxy': { blue: 0.28 },
  // The youngest of the Milky Way's spheroidal satellites: most of its stars formed within the last 6 billion years.
  'leo-i-dwarf-galaxy': { blue: 0.34 },
  'leo-ii-dwarf-galaxy': { blue: 0.2 },
  // Chandra resolves the nucleus and an X-ray binary beside it; unresolved binaries add a faint glow (Ho et al. 2003,
  // Revnivtsev et al. 2007). The VLA sees only the black hole (Yang et al. 2015).
  'messier-32': {
    profile: DE_VAUCOULEURS, blue: 0.12, xray: 0.02,
    points: [{ at: [0, 0, 0], radius: 3, radio: 0.5, xray: 0.6 }, { at: [31, -7, 0], radius: 3, xray: 1 }],
  },
  // Young stars surround the bright nucleus (Monaco et al. 2009). Herschel sees an S of dust through the center (De Looze
  // et al. 2012), drawn through the molecular clouds in SIMBAD. Tides of Andromeda twist the outskirts.
  'messier-110': {
    profile: EXPONENTIAL, blue: 0.22,
    twist: (scale) => ({ angle: scale > 1 ? 162 : 170, ellipticity: scale > 1 ? 0.46 : 0.36 }),
    bodies: [{ kind: 'young', at: [0, 0], size: 75, ellipticity: 0.2, angle: 170, light: 1.5 }],
    points: [{ at: [0, 0, 0], radius: 5, visible: 1.6 }],
    clouds: [[93, 174, 50, 1], [60, 95, 42, 0.8], [-43, 24, 42, 1], [-35, -90, 40, 0.6], [-21, -200, 48, 0.7], [-21, -316, 50, 0.9],
      [70, -260, 60, 0.8], [174, -195, 48, 0.8]],
    clusters: [[114, -182], [161, 430], [186, 230], [344, -169], [392, -1020], [446, -447]],
  },
  // Dust lies northwest of the center and in a shell to the south (De Looze et al. 2016), around the youngest stars.
  // A supernova remnant glows in radio, a nuclear source in X-rays (SIMBAD).
  'ngc-185': {
    profile: SERSIC_1_8, blue: 0.2,
    bodies: [{ kind: 'young', at: [5, 0], size: 70, ellipticity: 0.35, angle: 45, light: 1.6 }],
    points: [{ at: [-15, 3, 0], radius: 5, radio: 0.4 }, { at: [3, -16, 0], radius: 4, xray: 0.5 }],
    clouds: [[-50, 16, 26, 1.2], [-32, 42, 22, 0.8], [-58, -14, 18, 0.8], [8, -58, 26, 0.9], [42, -50, 26, 0.8], [66, -22, 26, 0.5], [105, 10, 60, 0.22]],
    clusters: [[-480, -298], [-310, -377], [182, -55], [445, 482], [483, 534], [534, 1], [640, 530], [806, -283]],
  },
  // Tides draw out its outskirts, turning them from northeast to north-northwest (Crnojević et al. 2014). Herschel and
  // radio telescopes find neither dust nor gas.
  'ngc-147': {
    profile: SERSIC_1_4, blue: 0.1,
    twist: (scale) => scale < 0.5 ? { angle: 38, ellipticity: 0.48 } : scale < 1 ? { angle: 34, ellipticity: 0.46 } : { angle: 20, ellipticity: 0.4 },
    bodies: [{ kind: 'old', at: [0, 0], size: 3600, ellipticity: 0.45, angle: 162, light: 0.05 }],
    points: [{ at: [21, 16, 0], radius: 5, visible: 0.4 }],
    clusters: [[126, -658], [70, -354], [120, 362], [-1748, 212], [-814, 372]],
  },
  // Young stars crowd into an east–west band across the old body, turned from its long axis (Martínez-Delgado et al. 1999).
  'phoenix-dwarf': { blue: .3, bodies: [{ kind: 'young', at: [-20, 10], size: 110, ellipticity: .4, angle: 95, light: .9 }] },
  'antlia-ii': { blue: .3 },
  'crater-ii': { blue: .3 },
  // Old stars alone. The most massive hold halos of hot gas that shine in X-rays.
  'messier-49': { profile: PHOTO_GIANT, photographic: true, blue: .04, xray: .1 },
  // Flatter in the center than in the halo, on DESI Legacy Survey images.
  'messier-59': {
    profile: PHOTO_GIANT, photographic: true, blue: .04, xray: .01,
    twist: (scale) => ({ angle: 163, ellipticity: scale < 2 ? .35 : .22 }),
  },
  'messier-60': { profile: PHOTO_GIANT, photographic: true, blue: .04, xray: .1 },
  'messier-85': { profile: PHOTO_GIANT, photographic: true, blue: .06, xray: .02 },
  // Isophotes measured on DESI Legacy Survey images: rounder toward the outside. The two dust lanes follow Hubble images, turned to
  // the published angles (Bower et al. 1997, Quillen & Bower 1999).
  'messier-84': {
    profile: PHOTO_GIANT, photographic: true, blue: .06, xray: .05,
    twist: (scale) => scale < 1 ? { angle: 125, ellipticity: .12 } : { angle: 135, ellipticity: .04 },
    points: [{ at: [0, 0, 0], radius: 20, visible: .6, radio: .6, xray: .5 }],
    lanes: M84_LANES,
  },
  // It stretches from an axis ratio of 0.75 near the center to 0.6 in the halo, on the same images.
  'messier-86': {
    profile: PHOTO_GIANT, photographic: true, blue: .06, xray: .07,
    twist: (scale) => scale < .3 ? { angle: 122, ellipticity: .22 } : scale < 2 ? { angle: 122, ellipticity: .31 } : { angle: 127, ellipticity: .45 },
  },
  // Round in the center, stretched in the halo, with about 15,000 globular clusters.
  'messier-87': {
    profile: PHOTO_GIANT, photographic: true, blue: .3, xray: .14, radio: .16, jet: M87_JET,
    twist: (scale) => scale < 1 ? { angle: 155, ellipticity: .05 } : scale < 2 ? { angle: 158, ellipticity: .14 } : { angle: 153, ellipticity: .26 },
    points: [{ at: [0, 0, 0], radius: 25, visible: 1, radio: 1, xray: 1 }],
  },
  'messier-89': { profile: PHOTO_GIANT, photographic: true, blue: .04, xray: .05, points: [{ at: [0, 0, 0], radius: 20, radio: .5, xray: .5 }] },
  'messier-105': { profile: PHOTO_GIANT, photographic: true, blue: .04, xray: .01 },
  // The heart of the Fornax Cluster, its neighbor inside the same hot gas, and the giant of the Eridanus Group.
  'ngc-1399': { profile: PHOTO_GIANT, photographic: true, blue: .25, xray: .14, points: [{ at: [0, 0, 0], radius: 20, radio: .5, xray: .3 }] },
  'ngc-1404': { profile: PHOTO_GIANT, photographic: true, blue: .05, xray: .06 },
  'ngc-1395': { profile: PHOTO_GIANT, photographic: true, blue: .15, xray: .06 },
  // A merger remnant. Its radio lobes lie far outside the stars and are not drawn.
  'ngc-1316': {
    profile: PHOTO_GIANT, photographic: true, blue: .1, xray: .05, lanes: FORNAX_A_LANES, threads: 5,
    points: [{ at: [0, 0, 0], radius: 20, visible: .5, radio: .7, xray: .4 }],
  },
  // A disk of old stars, seen nearly from the side, inside a rounder halo.
  'ngc-1380': {
    profile: PHOTO_GIANT, photographic: true, blue: .05, xray: .02, oblate: true, lanes: NGC_1380_RING,
    twist: (scale) => ({ angle: 7, ellipticity: scale < 2 ? .5 : .38 }),
  },
  // A thin disk of old stars, seen from the side, crosses the flattened halo. Gas falling toward the black hole glows in X-rays,
  // and its nucleus in radio (Wong et al. 2011, Wrobel & Nyland 2012).
  'spindle-galaxy': {
    profile: GIANT, blue: .04, xray: .02, oblate: true,
    bodies: [{ kind: 'old', at: [0, 0], size: 2900, ellipticity: .93, angle: 42, light: 2.6 }],
    points: [{ at: [0, 0, 0], radius: 20, radio: .5, xray: .5 }],
  },
}

// Display weights, not fluxes: core and old body, young stars, then blue and red resolved stars. Hot horizontal-branch
// and young stars lead in ultraviolet, red giants in near infrared. Old stars alone leave the other bands dark.
export const DWARF_PROFILES: DiskProfiles = {
  visible:         { central: 1,    disk: 1,    young: 1,   knots: 1,   field: 1 },
  ultraviolet:     { central: 0.2,  disk: 0.3,  young: 2.2, knots: 2.1, field: 0.04 },
  'near-infrared': { central: 1.25, disk: 1.15, young: 0.3, knots: 0.2, field: 1.45 },
  'far-infrared':  { central: 0,    disk: 0,    young: 0,   knots: 0,   field: 0 },
  radio:           { central: 0,    disk: 0,    young: 0,   knots: 0,   field: 0 },
  'x-ray':         { central: 0,    disk: 0,    young: 0,   knots: 0,   field: 0 },
  gamma:           { central: 0,    disk: 0,    young: 0,   knots: 0,   field: 0 },
}

const DEG = Math.PI / 180
const MAX_BODIES = 6
const MAX_POINTS = 2
const MAX_CLOUDS = 8
const MAX_LANES = 16
// Noise that shapes the dust, in tiles per kpc: 32 cells to a tile, so its finest threads are 1 / (32 × fine) kpc wide.
const CLOUD_NOISE = { coarse: 2.1, fine: 3.5 }
const LANE_NOISE = { coarse: 1.15, fine: 2 }
/**
 * Steps through dust, in kpc. They must stay shorter than half its finest thread: longer ones catch other threads from
 * every angle, and the dust changes while the camera turns (Messier 84, 2026-12-31). Always derive them from the noise.
 */
const dustStep = ({ fine }: { fine: number }) => 0.45 / (32 * fine)

function ellipsoid(kind: DwarfBody['kind'], center: Vec3, halfLight: number, ellipticity: number, angleDeg: number, light: number, tiltDeg = 0, oblate = false): DwarfBody {
  const [sin, cos] = [Math.sin(angleDeg * DEG), Math.cos(angleDeg * DEG)]
  const [rise, run] = [Math.sin(tiltDeg * DEG), Math.cos(tiltDeg * DEG)]
  const short = halfLight * (1 - ellipticity)
  // The sky shows the long axis foreshortened. Untilted, the unmeasured depth is the geometric mean of the sky axes.
  const long = Math.sqrt(halfLight ** 2 - (short * rise) ** 2) / run
  return {
    kind, center, light,
    axes: [[sin * run, cos * run, rise], [cos, -sin, 0], [-sin * rise, -cos * rise, run]],
    sizes: [long, short, oblate ? long : tiltDeg ? short : Math.sqrt(halfLight * short)],
  }
}

function dwarfBodies({ id, galaxy }: DwarfSource): DwarfBody[] {
  const { half_light_radius_pc: halfLight, ellipticity, position_angle_deg: angle } = galaxy.spheroid!
  const { profile = [[1, 2]], twist, tilt, oblate, bodies = [] } = DWARFS[id] ?? {}
  return [
    ...profile.map(([scale, light]) => {
      const shape = twist?.(scale) ?? { angle, ellipticity }
      return ellipsoid(scale < 0.3 ? 'core' : 'old', [0, 0, 0], scale * halfLight, shape.ellipticity, shape.angle, light, tilt, oblate)
    }),
    ...bodies.map(({ kind, at, size, light, ...shape }) => ellipsoid(kind, [...at, 0], size, shape.ellipticity, shape.angle, light, 0, oblate)),
  ]
}

// Lower surface brightness dims a model by 0.13 dex per magnitude instead of 0.4, so the 11 magnitudes
// from Messier 32 to the Sextans Dwarf all stay visible. Antlia II and Crater II, fainter still, show no dimmer than Segue 1.
const dwarfGain = ({ galaxy }: DwarfSource) => 0.42 * 10 ** (-0.13 * (Math.min(28.8, galaxy.spheroid!.surface_brightness_v) - 21))

/** The stars a dwarf's puffs are drawn from: its bodies by the light each holds, then its globular clusters. */
export function dwarfStars(source: DwarfSource) {
  const { blue = 0.28, clusters = [], photographic } = DWARFS[source.id] ?? {}
  const bodies = dwarfBodies(source)
  let total = 0
  const shares = bodies.map(({ light, sizes }) =>
    total += photographic && sizes[0] < .9 * source.galaxy.spheroid!.half_light_radius_pc ? 0 : light * sizes[0] * sizes[1])
  return { bodies, shares: shares.map((share) => share / total), blue, clusters, gain: dwarfGain(source), grain: photographic ? .42 : 1 }
}

const rgb = (hex: string) => {
  const { r, g, b } = new Color(hex).convertLinearToSRGB()
  return new Vector3(r, g, b)
}
/** Fills a fixed-length uniform array, so every dwarf shares one compiled shader. */
const pad = <T>(values: T[], length: number, empty: T): T[] => {
  if (values.length > length) throw new Error(`Dwarf model has more than ${length} parts.`)
  return [...values, ...Array.from({ length: length - values.length }, () => empty)]
}

function jetUniforms({ angle, toward, length, width, knots }: DwarfJet) {
  const [sin, cos, across, depth] = [Math.sin(angle * DEG), Math.cos(angle * DEG), Math.sin(toward * DEG), Math.cos(toward * DEG)]
  return {
    jetAxis: { value: new Vector3(sin * across, cos * across, -depth) },
    jetSide: { value: new Vector3(cos, -sin, 0) },
    jetSize: { value: new Vector2(length / across / 1000, width / 1000) },
    jetKnots: { value: knots.map((knot) => new Vector3(...knot)) },
  }
}

export function dwarfAppearance(source: DwarfSource): DiskAppearance {
  const { clouds = [], lanes = [], threads = 1, photographic, points = [], gamma = 0, xray = 0, radio = 0, jet } = DWARFS[source.id] ?? {}
  const { model_radius_pc, palette } = source.galaxy
  const bodies = dwarfBodies(source)
  const segments = lanes.flatMap((lane) => lane.slice(1).map((end, index) => [lane[index]!, end] as const))
  const dusty = clouds.length > 0 || segments.length > 0
  const noise = segments.length > 0 ? LANE_NOISE : CLOUD_NOISE
  const limit = (photographic ? 2.2 : 1.6) * model_radius_pc
  const middle = clouds.reduce(([x, y], [east, north]) => [x + east / clouds.length, y + north / clouds.length], [0, 0]) as [number, number]
  const reach = Math.max(0, ...clouds.map(([east, north, radius]) => Math.hypot(east - middle[0], north - middle[1]) + 1.6 * radius),
    ...lanes.flat().map(([east, north, away, radius]) => Math.hypot(east, north, away) + 2 * radius))
  return {
    sizePc: [2 * limit, 2 * limit, 2 * limit],
    profiles: DWARF_PROFILES,
    volume: dusty,
    uniforms: {
      // Sky offsets in kpc to units of each body's half-light axes.
      bodyShape: { value: pad(bodies.map(({ axes, sizes }) => new Matrix3().set(
        ...(axes.flatMap((axis, row) => axis.map((value) => 1000 * value / sizes[row]!)) as [number, number, number, number, number, number, number, number, number]),
      )), MAX_BODIES, new Matrix3()) },
      bodyPlace: { value: pad(bodies.map(({ center, axes, sizes }) => new Vector4(center[0] / 1000, center[1] / 1000, center[2] / 1000,
        // Depth along the line of sight from the Sun, where each body shows its given light.
        0.001 / Math.hypot(...axes.map((axis, row) => axis[2] / sizes[row]!)))), MAX_BODIES, new Vector4()) },
      // Light of the core, the old body and the young stars.
      bodyLight: { value: pad(bodies.map(({ kind, light }) => new Vector3(Number(kind === 'core'), Number(kind === 'old'), Number(kind === 'young')).multiplyScalar(light)), MAX_BODIES, new Vector3()) },
      bodyCount: { value: bodies.length },
      gain: { value: dwarfGain(source) },
      // Exposure, how strongly the brightest parts are held back, and where the outermost light starts to fade.
      film: { value: photographic ? new Vector3(1.3, .38, .3) : new Vector3(1, 0, .72) },
      limit: { value: limit / 1000 },
      oldReal: { value: rgb(palette.real) },
      oldVivid: { value: rgb(palette.exaggerated) },
      pointPlace: { value: pad(points.map(({ at, radius }) => new Vector4(at[0] / 1000, at[1] / 1000, at[2] / 1000, radius / 1000)), MAX_POINTS, new Vector4(0, 0, 0, 1)) },
      pointLight: { value: pad(points.map(({ visible = 0, radio = 0, xray: hot = 0 }) => new Vector3(visible, radio, hot)), MAX_POINTS, new Vector3()) },
      diffuse: { value: new Vector3(xray, gamma, radio) },
      ...(jet && jetUniforms(jet)),
      ...(dusty && {
        cloudPlace: { value: pad(clouds.map(([east, north, radius, amount]) => new Vector4(east / 1000, north / 1000, radius / 1000, amount)), MAX_CLOUDS, new Vector4(0, 0, 1, 0)) },
        ...(segments.length > 0 && {
          laneFrom: { value: pad(segments.map(([[east, north, away, radius]]) => new Vector4(east / 1000, north / 1000, away / 1000, radius / 1000)), MAX_LANES, new Vector4()) },
          laneTo: { value: pad(segments.map(([, [east, north, away, radius]]) => new Vector4(east / 1000, north / 1000, away / 1000, radius / 1000)), MAX_LANES, new Vector4()) },
          laneAmount: { value: pad(segments.map(([from, to]) => new Vector2(from[4], to[4])), MAX_LANES, new Vector2()) },
          laneCount: { value: segments.length },
          threads: { value: threads },
        }),
        cloudReach: { value: new Vector4(middle[0] / 1000, middle[1] / 1000, 0, reach / 1000) },
      }),
    },
    functions: `
      uniform mat3 bodyShape[${MAX_BODIES}];
      uniform vec4 bodyPlace[${MAX_BODIES}];
      uniform vec3 bodyLight[${MAX_BODIES}];
      uniform int bodyCount;
      uniform float gain, limit;
      uniform vec3 film;
      uniform vec3 oldReal, oldVivid;
      uniform vec4 pointPlace[${MAX_POINTS}];
      uniform vec3 pointLight[${MAX_POINTS}];
      uniform vec3 diffuse;
      uniform vec4 cloudPlace[${MAX_CLOUDS}];
      uniform vec4 cloudReach;
      ${segments.length > 0 ? `
      uniform vec4 laneFrom[${MAX_LANES}], laneTo[${MAX_LANES}];
      uniform vec2 laneAmount[${MAX_LANES}];
      uniform int laneCount;
      uniform float threads;
      // The densest lane at a point, so that joints between its pieces do not show, and the distance to the nearest one's edge.
      vec2 dustAt(vec3 p) {
        float shape = 0., gap = 1e3;
        for (int i = 0; i < ${MAX_LANES}; i++) {
          if (i >= laneCount) break;
          vec3 path = laneTo[i].xyz - laneFrom[i].xyz;
          float along = clamp(dot(p - laneFrom[i].xyz, path) / dot(path, path), 0., 1.);
          float wide = mix(laneFrom[i].w, laneTo[i].w, along);
          float away = length(p - laneFrom[i].xyz - path * along);
          shape = max(shape, mix(laneAmount[i].x, laneAmount[i].y, along) * exp(-away * away / (wide * wide)));
          gap = min(gap, away - 2.35 * wide);
        }
        return vec2(shape, gap);
      }` : dusty ? `
      const float threads = 1.;
      // The clouds at a point, and the distance to the nearest one's edge.
      vec2 dustAt(vec3 p) {
        float shape = 0., gap = 1e3;
        for (int k = 0; k < ${MAX_CLOUDS}; k++) {
          float away = length(p - vec3(cloudPlace[k].xy, 0.));
          shape += cloudPlace[k].w * exp(-away * away / (cloudPlace[k].z * cloudPlace[k].z));
          if (cloudPlace[k].w > 0.) gap = min(gap, away - 2.35 * cloudPlace[k].z);
        }
        return vec2(shape, gap);
      }` : ''}
      ${jet ? `
      uniform vec3 jetAxis, jetSide;
      uniform vec2 jetSize;
      uniform vec3 jetKnots[${jet.knots.length}];

      // Light of the jet where the ray passes closest to it.
      float jetLight(vec3 dir, float pixel) {
        float b = dot(dir, jetAxis);
        float slant = max(1e-3, 1. - b * b);
        float s = clamp((dot(jetAxis, eye) - b * dot(dir, eye)) / slant, 0., jetSize.x);
        float along = s / jetSize.x;
        // Past its brightest knot the stream begins to wind.
        float bend = 1.1 * jetSize.y * smoothstep(.55, .95, along);
        vec3 place = jetAxis * s + bend * (jetSide * sin(17. * along) + cross(jetAxis, jetSide) * cos(17. * along));
        float t = dot(place - eye, dir);
        if (t <= 0.) return 0.;
        float wide = jetSize.y * (.3 + .7 * along);
        float seen = length(vec2(wide, 1.2 * pixel * t));
        float amount = .13 * smoothstep(0., .04, along) * (1. - smoothstep(.7, 1., along));
        for (int i = 0; i < ${jet.knots.length}; i++) {
          float d = (along - jetKnots[i].x) / jetKnots[i].y;
          amount += jetKnots[i].z * exp(-d * d);
        }
        // Gamma rays come from close to the black hole.
        if (gamma) amount = exp(-30. * along);
        vec3 off = eye + dir * t - place;
        return amount * exp(-dot(off, off) / (seen * seen)) * sqrt(wide / seen) * min(3.4, inversesqrt(slant)) / 3.4;
      }` : ''}

      // Exact light of a Plummer sphere between a point on the ray and infinity, 1 through its whole center.
      float beyond(float t, float q) {
        return (2. - t * (3. * q + 2. * t * t) / pow(q + t * t, 1.5)) / (4. * q * q);
      }
      // All bodies along the ray: beyond the camera, and beyond a distance from it.
      void starlight(vec3 dir, float from, out vec3 all, out vec3 rest) {
        all = rest = vec3(0.);
        for (int i = 0; i < ${MAX_BODIES}; i++) {
          if (i >= bodyCount) break;
          vec3 o = bodyShape[i] * (eye - bodyPlace[i].xyz);
          vec3 v = bodyShape[i] * dir;
          float speed = length(v);
          v /= speed;
          float near = dot(o, v);
          vec3 c = o - v * near;
          float q = 1. + dot(c, c);
          // Depth of the body as seen along the ray, so a long sight line through it is brighter.
          vec3 light = bodyLight[i] / (speed * bodyPlace[i].w);
          all += light * beyond(near, q);
          rest += light * beyond(near + from * speed, q);
        }
      }
    `,
    shader: `
      float pixel = length(fwidth(dir));
      vec3 transmission = vec3(1.);
      float dust = 0., gas = 0., from = 0.;
      ${dusty ? `
      // March through the dust alone. It stays fixed in the galaxy, so it keeps its shape from every side.
      vec3 toDust = cloudReach.xyz - eye;
      float at = dot(toDust, dir);
      float chord = cloudReach.w * cloudReach.w - dot(toDust - dir * at, toDust - dir * at);
      if (chord > 0. && at + sqrt(chord) > 0.) {
        chord = sqrt(chord);
        float start = max(0., at - chord);
        // Leaps across the empty space, then takes steps finer than the dust's threads (see dustStep).
        float span = ${dustStep(noise).toFixed(5)} * threads;
        float s = start;
        for (int i = 0; i < 260; i++) {
          if (s > at + chord || dust > .3) break;
          vec3 p = eye + dir * s;
          // The bends below move the dust by less than this.
          float gap = dustAt(p).y - .06 * threads;
          if (gap > 0.) {
            s += max(gap, span);
            continue;
          }
          ${segments.length > 0 ? `// Threads run along the lanes.
          vec3 thread = p / threads * vec3(.45, 1., .8);
          vec3 broad = field(thread * 1.1 + .2).rgb;
          float shape = dustAt(p + .07 * threads * broad).x;` : `
          vec3 thread = p;
          vec3 broad = field(p * 1.3 + .2).rgb;
          float shape = dustAt(p + .035 * broad).x;`}
          float fine = 1. - smoothstep(.004, .02, s * pixel / threads);
          float wisps = density(thread * ${noise.coarse.toFixed(2)} + .12 * broad) + fine * .75 * density(thread * ${noise.fine.toFixed(2)} + .2 * broad.gbr);
          float amount = shape * max(0., .3 + 3.4 * wisps + .9 * broad.g) * span / threads;
          dust += amount;
          gas += shape * span / threads;
          from += amount * s;
          s += span;
        }
        from /= max(dust, 1e-6);
      }
      dust *= ${segments.length > 0 ? '42.' : '26.'};
      gas *= 12.;` : ''}

      vec3 all, rest;
      starlight(dir, from, all, rest);
      // The outermost light fades before the box that carries the model ends.
      float edge = 1. - smoothstep(film.z, .98, length(closest) / limit);
      vec3 stars = gain * edge * weights * all;
      float total = stars.x + stars.y + stars.z;
      stars *= film.x / (1. + film.y * total);
      ${dusty ? `
      // Dust dims only the stars behind it.
      float behind = gain * edge * dot(weights, rest) / max(total, 1e-5);
      if (total > 0.) transmission = 1. - behind * (1. - exp(-(visibleLight ? vec3(.62, .86, 1.1) : vec3(.8)) * dust * absorption));` : ''}

      float spot = 0.;
      for (int i = 0; i < ${MAX_POINTS}; i++) {
        vec3 toPoint = pointPlace[i].xyz - eye;
        float along = dot(toPoint, dir);
        // Never thinner than a pixel, and dimmer when widened to one.
        float wide = length(vec2(pointPlace[i].w, (radio || xray ? 2.2 : 1.2) * pixel * along));
        float away = length(toPoint - dir * along) / wide;
        float strength = radio ? pointLight[i].y : xray ? pointLight[i].z : gamma || farIR ? 0. : pointLight[i].x * weights.x;
        if (along > 0.) spot += strength * ridge(away) * pow(pointPlace[i].w / wide, radio || xray ? .25 : 1.);
      }

      ${jet ? 'float stream = jetLight(dir, pixel);' : ''}
      vec3 light;
      if (visibleLight) {
        vec3 old = mix(oldReal, oldVivid, vivid);
        light = (stars.x + stars.y) * old + stars.z * mix(vec3(.62, .79, 1.06), vec3(.42, .64, 1.1), vivid) + spot * mix(vec3(1., .97, .92), old, .5);
        ${jet ? 'light = mix(light, mix(vec3(.75, 1.2, 2.2), vec3(.5, 1.1, 2.5), vivid), min(1., 2. * stream));' : ''}
      } else {
        float glow = stars.x + stars.y;
        if (farIR) glow = .55 * dust + .25 * gas;
        if (radio) glow = .5 * gas + .12 * dust + diffuse.z * edge * all.y;
        if (xray) glow = diffuse.x * edge * (all.x + all.y);
        if (gamma) glow = diffuse.y * edge * (all.x + all.y);
        light = glow * longColor + (stars.z + spot${jet ? ' + stream' : ''}) * shortColor;
      }
      // Half a display step of grain hides the contour lines in the faintest glow.
      light += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) - .5) / 255. * step(.0005, light);
    `,
  }
}
