import type { DiskAppearance, DiskProfiles } from './galaxy-disk'

// Distances fall toward the northeast: young stars there are nearer and those in
// the southwest farther (Jacyszyn-Dobrzeniecka et al. 2016). Depth in pc per pc
// northeast; the slope is illustrative, within the 10 kpc spanned by eclipsing binaries.
const SLOPE = -1.5
export const smcDepth = (east: number, north: number) => SLOPE * (east + north) * Math.SQRT1_2

// H II regions east and north of the catalog center in pc at 62.44 kpc (SIMBAD),
// with a display radius and strength. Their depths follow the young stars.
export const NGC346 = [527, 703] as const
// The brightest X-ray source, a neutron star feeding on a supergiant in the Wing.
const SMC_X1 = [1887, -766] as const
export const SMC_REGIONS = [
  [895, 803, 85, 0.5], // NGC 371
  [947, 847, 60, 0.45], // N76
  [1049, 864, 60, 0.5], // N78
  [1298, 865, 62, 0.4], // N80
  [-367, -348, 60, 0.4], // N19
  [-363, -488, 62, 0.4], // N12 and N22
  [-572, -609, 42, 0.3], // N13
  [-533, -295, 52, 0.35], // NGC 249 and NGC 261
  [-174, 0, 70, 0.22], // N36 and N37
  [-2, 230, 48, 0.18], // N50
  [-9, -664, 38, 0.2], // N51
  [449, 194, 34, 0.2], // N63
  [1643, -576, 62, 0.55], // N83
  [1707, -497, 64, 0.5], // N84
  [2473, -514, 30, 0.45], // N88
  [2828, -1016, 48, 0.5], // NGC 602 (N90)
] as const

// Display weights, not fluxes. The central component is the old spheroid.
// Swift SUMaC and Herschel HERITAGE trace the young stars and the dust,
// XMM-Newton mostly X-ray binaries, and Fermi-LAT a smooth glow 3° across.
const SMC_PROFILES: DiskProfiles = {
  visible:         { central: 1,    disk: 1,    young: 1,    knots: 1,    field: 1 },
  ultraviolet:     { central: 0.1,  disk: 0.9,  young: 2.2,  knots: 2.8,  field: 0.12 },
  'near-infrared': { central: 1.7,  disk: 0.55, young: 0.2,  knots: 0.16, field: 1.1 },
  'far-infrared':  { central: 0,    disk: 0,    young: 0.4,  knots: 0.5,  field: 0 },
  radio:           { central: 0,    disk: 0,    young: 0.3,  knots: 0.45, field: 0 },
  'x-ray':         { central: 0,    disk: 0,    young: 0.12, knots: 0,    field: 0 },
  gamma:           { central: 0,    disk: 0,    young: 0,    knots: 0,    field: 0 },
}

const float = (value: number) => value.toFixed(3)
const site = ([east, north]: readonly [number, number, ...number[]]) =>
  `vec3(${float(east / 1000)}, ${float(north / 1000)}, ${float(smcDepth(east, north) / 1000)})`

export const smcAppearance: DiskAppearance = {
  // Sky axes: east, north and away from the Sun.
  sizePc: [9_000, 8_000, 13_000],
  profiles: SMC_PROFILES,
  volume: true,
  functions: `
    // Light of an ellipsoidal Gaussian along the whole ray, 1 through its center along z.
    float cloud(vec3 origin, vec3 along, vec3 center, vec3 size) {
      vec3 o = (origin - center) / size;
      vec3 v = along / size;
      float a = dot(v, v);
      float b = dot(o, v);
      return exp(b * b / a - dot(o, o)) / (size.z * sqrt(a)) * smoothstep(-1.2, 1.2, -b / sqrt(a));
    }
    float blob(vec3 p, vec3 center, vec3 size) {
      p = (p - center) / size;
      return exp(-dot(p, p));
    }
    // Turn the sky axes so x runs northeast along the bar.
    vec3 bar(vec3 p) { return vec3((p.x + p.y) * .7071, (p.x - p.y) * .7071, p.z); }
    // An H II region in three dimensions: distance of its center from the ray.
    float region(vec3 center, float radius, vec3 dir, out vec3 offset) {
      vec3 toCenter = center - eye;
      float along = dot(toCenter, dir);
      offset = dir * along - toCenter;
      return length(offset) / radius + 9. * (1. - smoothstep(-.1, .2, along));
    }
  `,
  shader: `
    // Slide the young, inclined layer back into the plane of the sky.
    vec3 origin = bar(eye);
    vec3 along = bar(dir);
    origin.z -= ${float(SLOPE)} * origin.x;
    along.z -= ${float(SLOPE)} * along.x;

    // RR Lyrae stars form a smooth ellipsoid, 1 : 1.10 : 2.13 and longest along
    // our line of sight (Jacyszyn-Dobrzeniecka et al. 2017).
    float old = .5 * cloud(eye, dir, vec3(.12, -.04, 0.), vec3(.95, 1.04, 2.02))
              + .3 * cloud(eye, dir, vec3(.12, -.04, 0.), vec3(1.7, 1.87, 3.62));
    float wing = .2 * cloud(origin, along, vec3(.98, 1.8, 0.), vec3(.5, .85, .5));

    // March through the gas and young stars, so their clouds keep
    // their shape from every side. The spacing follows the body.
    vec3 o = (origin - vec3(.22, .12, 0.)) / vec3(1.3, 1.05, 1.15);
    vec3 v = along / vec3(1.3, 1.05, 1.15);
    float reach = 1.75 / length(v);
    float middle = -dot(o, v) / dot(v, v);
    const int STEPS = 18;
    float span = 2. * reach / float(STEPS);
    float young = 0., seen = 0., dust = 0., haze = 0., lit = 0.;
    for (int i = 0; i < STEPS; i++) {
      float at = middle - reach + (float(i) + .5) * span;
      vec3 p = origin + along * at;
      vec4 broad = field(p * .083 + .37);
      vec3 q = p + .14 * broad.rgb;
      float mid = density(q * .19 + .13 * broad.gbr);
      float small = density(q * .41 + .21 * broad.brg);
      float clumps = max(0., 1. + 1.7 * broad.r + 2.2 * mid + 1.6 * small);
      float bright = .8 * blob(q, vec3(-.1, -.06, 0.), vec3(.78, .34, .62))
                   + .5 * blob(q, vec3(-.6, 0., .1), vec3(.4, .42, .6))
                   + .38 * blob(q, vec3(1.02, .1, -.1), vec3(.42, .55, .62));
      float diffuse = .42 * blob(q, vec3(.5, .42, 0.), vec3(1., .85, .95));
      float inside = smoothstep(0., .25, at) * span;
      float gas = (bright + .6 * diffuse) * max(0., .16 + 2.6 * mid + 2.4 * small + 1.3 * broad.g) * inside;
      // The bar's dust lies in front of most of its stars.
      float through = exp(-.8 * dust * absorption);
      dust += gas;
      float stars = (bright + diffuse) * clumps * inside;
      young += stars;
      seen += stars * through;
      haze += diffuse * inside;
      lit += bright * clumps * clumps * inside;
    }
    vec3 redden = visibleLight ? vec3(.3, .43, .54) : vec3(.5);
    vec3 transmission = exp(-redden * min(1.5, dust) * absorption);

    vec3 offset;
    float hydrogen = 0., hot = 0.;
    ${SMC_REGIONS.map((region) => `hydrogen += ${float(region[3])} * ridge(region(${site(region)}, ${float(region[2] / 1000)}, dir, offset));`).join('\n    ')}
    hydrogen *= .5;
    // NGC 346 in N66, the brightest star-forming region.
    float d = region(${site(NGC346)}, .105, dir, offset);
    float near = ridge(d / 1.25);
    if (near > .002) {
      vec3 folds = field(offset * .7 + .2).rgb;
      float wisps = density(offset * 1.2 + .1 * folds) + .6 * density(offset * 2.6 + .1 * folds);
      hydrogen += near * max(0., .55 + 2.6 * wisps + .8 * folds.r) + .4 * ridge((d - .62 + .7 * folds.g) / .2);
      hot = ridge(d / .42);
    }

    vec3 light;
    float associations = weights.z * (lit * .42 + .6 * hot + .12 * hydrogen);
    if (visibleLight) {
      light = weights.x * .95 * old * mix(vec3(.93, .94, .98), vec3(.94, .88, .84), vivid)
            + weights.y * (.5 * seen + wing) * mix(vec3(.6, .78, 1.08), vec3(.42, .64, 1.1), vivid)
            + associations * mix(vec3(.5, .74, 1.1), vec3(.34, .58, 1.1), vivid)
            + hydrogen * mix(vec3(.86, .33, .41), vec3(1.46, .21, .33), vivid);
    } else {
      float diffuse = weights.x * old + weights.y * (.5 * seen + wing);
      if (farIR) {
        diffuse = .95 * dust + .12 * haze + .3 * wing;
        associations += 1.1 * hydrogen + .8 * hot;
      }
      if (radio) {
        diffuse = .42 * haze + .28 * young + .12 * wing;
        associations += 1.2 * hydrogen + .9 * hot;
      }
      if (xray) {
        diffuse = .13 * young + .06 * haze;
        associations += .3 * hot + 1.4 * ridge(region(${site(SMC_X1)}, .035, dir, offset));
      }
      if (gamma) {
        diffuse = .5 * cloud(eye, dir, vec3(.3, 0., 0.), vec3(1.25, 1.2, 2.2));
        associations = .3 * cloud(eye, dir, vec3(.35, .25, 0.), vec3(.7, .6, 1.2));
      }
      light = diffuse * longColor + associations * shortColor;
    }
  `,
}
