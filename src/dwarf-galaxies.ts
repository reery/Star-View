import { Color, Matrix3, Vector3, Vector4 } from 'three'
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
  /** Globular clusters at their SIMBAD positions. */
  clusters?: readonly (readonly [number, number])[]
  /** Share of blue horizontal-branch and young stars among the resolved ones. */
  blue?: number
  gamma?: number
  xray?: number
}

// Sérsic profiles as sums of Plummer spheres, fitted from 0.03 to 6 half-light radii.
const EXPONENTIAL = [[0.233, 0.872], [1.07, 1.817]] as const
const SERSIC_1_4 = [[0.21, 2.294], [0.852, 0.899], [1.127, 0.979]] as const // NGC 147 (Crnojević et al. 2014)
const SERSIC_1_8 = [[0.12, 3.682], [0.487, 2.694], [1.491, 0.602]] as const // NGC 185 (Crnojević et al. 2014)
const DE_VAUCOULEURS = [[0.048, 25.485], [0.161, 8.652], [0.48, 2.325], [1.364, 0.387], [3.861, 0.03]] as const // M32 (Gil de Paz et al. 2005)

// Giant ellipticals, with their contrast compressed as in photographs that show their faint outskirts.
const GIANT = [[0.1, 7], [0.35, 3.4], [1, 1.5], [2.4, 0.4]] as const

const DWARFS: Record<string, DwarfDetails> = {
  'segue-1': { blue: .16 },
  'reticulum-ii': { blue: .32 },
  // A younger, colder population inside the diffuse old body (MUSE-Faint).
  'leo-t': { blue: .25, bodies: [{ kind: 'young', at: [0, 0], size: 78, ellipticity: .12, angle: 121, light: .68 }] },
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
  'messier-49': { profile: GIANT, blue: .04, xray: .1 },
  'messier-59': { profile: GIANT, blue: .04, xray: .01 },
  'messier-60': { profile: GIANT, blue: .04, xray: .1 },
  'messier-85': { profile: GIANT, blue: .06, xray: .02 },
  'messier-89': { profile: GIANT, blue: .04, xray: .05, points: [{ at: [0, 0, 0], radius: 20, radio: .5, xray: .5 }] },
  'messier-105': { profile: GIANT, blue: .04, xray: .01 },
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
  const { blue = 0.28, clusters = [] } = DWARFS[source.id] ?? {}
  const bodies = dwarfBodies(source)
  let total = 0
  const shares = bodies.map(({ light, sizes }) => total += light * sizes[0] * sizes[1])
  return { bodies, shares: shares.map((share) => share / total), blue, clusters, gain: dwarfGain(source) }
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

export function dwarfAppearance(source: DwarfSource): DiskAppearance {
  const { clouds = [], points = [], gamma = 0, xray = 0 } = DWARFS[source.id] ?? {}
  const { model_radius_pc, palette } = source.galaxy
  const bodies = dwarfBodies(source)
  const dusty = clouds.length > 0
  const limit = 1.6 * model_radius_pc
  const middle = clouds.reduce(([x, y], [east, north]) => [x + east / clouds.length, y + north / clouds.length], [0, 0]) as [number, number]
  const reach = Math.max(0, ...clouds.map(([east, north, radius]) => Math.hypot(east - middle[0], north - middle[1]) + 1.6 * radius))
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
      limit: { value: limit / 1000 },
      oldReal: { value: rgb(palette.real) },
      oldVivid: { value: rgb(palette.exaggerated) },
      pointPlace: { value: pad(points.map(({ at, radius }) => new Vector4(at[0] / 1000, at[1] / 1000, at[2] / 1000, radius / 1000)), MAX_POINTS, new Vector4(0, 0, 0, 1)) },
      pointLight: { value: pad(points.map(({ visible = 0, radio = 0, xray: hot = 0 }) => new Vector3(visible, radio, hot)), MAX_POINTS, new Vector3()) },
      diffuse: { value: new Vector3(xray, gamma, source.id === 'leo-t' ? .26 : 0) },
      ...(dusty && {
        cloudPlace: { value: pad(clouds.map(([east, north, radius, amount]) => new Vector4(east / 1000, north / 1000, radius / 1000, amount)), MAX_CLOUDS, new Vector4(0, 0, 1, 0)) },
        cloudReach: { value: new Vector4(middle[0] / 1000, middle[1] / 1000, 0, reach / 1000) },
      }),
    },
    functions: `
      uniform mat3 bodyShape[${MAX_BODIES}];
      uniform vec4 bodyPlace[${MAX_BODIES}];
      uniform vec3 bodyLight[${MAX_BODIES}];
      uniform int bodyCount;
      uniform float gain, limit;
      uniform vec3 oldReal, oldVivid;
      uniform vec4 pointPlace[${MAX_POINTS}];
      uniform vec3 pointLight[${MAX_POINTS}];
      uniform vec3 diffuse;
      uniform vec4 cloudPlace[${MAX_CLOUDS}];
      uniform vec4 cloudReach;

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
        const int STEPS = 20;
        float start = max(0., at - chord);
        float span = (at + chord - start) / float(STEPS);
        for (int i = 0; i < STEPS; i++) {
          float s = start + (float(i) + .5) * span;
          vec3 p = eye + dir * s;
          vec3 broad = field(p * 1.3 + .2).rgb;
          vec3 bent = p + .035 * broad;
          float shape = 0.;
          for (int k = 0; k < ${MAX_CLOUDS}; k++) {
            vec3 d = (bent - vec3(cloudPlace[k].xy, 0.)) / cloudPlace[k].z;
            shape += cloudPlace[k].w * exp(-dot(d, d));
          }
          if (shape < .004) continue;
          float fine = 1. - smoothstep(.004, .02, s * pixel);
          float wisps = density(p * 2.1 + .12 * broad) + fine * .75 * density(p * 5.3 + .2 * broad.gbr);
          float amount = shape * max(0., .3 + 3.4 * wisps + .9 * broad.g) * span;
          dust += amount;
          gas += shape * span;
          from += amount * s;
        }
        from /= max(dust, 1e-6);
      }
      dust *= 26.;
      gas *= 12.;` : ''}

      vec3 all, rest;
      starlight(dir, from, all, rest);
      // The outermost light fades before the box that carries the model ends.
      float edge = 1. - smoothstep(.72, .98, length(closest) / limit);
      vec3 stars = gain * edge * weights * all;
      float total = stars.x + stars.y + stars.z;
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

      vec3 light;
      if (visibleLight) {
        vec3 old = mix(oldReal, oldVivid, vivid);
        light = (stars.x + stars.y) * old + stars.z * mix(vec3(.62, .79, 1.06), vec3(.42, .64, 1.1), vivid) + spot * mix(vec3(1., .97, .92), old, .5);
      } else {
        float glow = stars.x + stars.y;
        if (farIR) glow = .55 * dust + .25 * gas;
        if (radio) glow = .5 * gas + .12 * dust + diffuse.z * edge * all.y;
        if (xray) glow = diffuse.x * edge * (all.x + all.y);
        if (gamma) glow = diffuse.y * edge * (all.x + all.y);
        light = glow * longColor + (stars.z + spot) * shortColor;
      }
      // Half a display step of grain hides the contour lines in the faintest glow.
      light += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) - .5) / 255. * step(.0005, light);
    `,
  }
}
