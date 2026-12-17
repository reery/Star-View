import type { DiskAppearance, DiskProfiles } from './galaxy-disk'

// Disk coordinates in kpc at 840 kpc, i = 54°, long axis at PA 22°: u along it
// toward the northeast, v toward the far, southeastern side. H II regions from
// SIMBAD, with a display radius and strength.
export const NGC604 = [2.489, 2.258] as const
export const M33_NAMED = [
  [0.085, -1.732, 0.13, 0.9], // NGC 595
  [-0.948, -3.081, 0.09, 0.6], // NGC 592
  [-1.451, -5.337, 0.09, 0.6], // NGC 588
  [0.55, -3.835, 0.09, 0.55], // IC 131
  [3.194, -5.57, 0.07, 0.5], // IC 132
  [2.354, -4.984, 0.08, 0.55], // IC 133
  [-0.055, 2.423, 0.08, 0.4], // IC 135
  [-0.795, 2.989, 0.09, 0.45], // IC 136
  [-2.108, 0.292, 0.1, 0.45], // IC 137
  [1.386, -0.547, 0.09, 0.4], // IC 142
  [1.974, 0.578, 0.08, 0.35], // IC 143
] as const
// Unnamed regions, measured on the deprojected Kitt Peak photograph of the Info article.
export const M33_REGIONS = [
  [5.39, 0.31], [-4.25, -0.89], [-2.34, -5.76], [-2.8, -2.79], [1.44, 3.56], [-3.95, -4.45], [-2.84, -1.99],
  [-4.38, -3.47], [-3.51, -0.07], [-3.3, -1.48], [-1.9, -3.26], [-4.22, 1.79], [4.51, 2.45], [4.64, 0.47],
  [4.91, -3.84], [1.43, -4.55], [1.92, 3.16], [3, 4.92], [2.25, -2.83], [-1.88, -0.32], [-1.71, -3.8],
  [3.24, 0.25], [1.05, -1.31], [-1.82, -2.41], [3.64, -1.25], [-2.59, -3.25], [-0.06, -3.98], [-0.56, 2.5],
  [2.09, 0.06], [3.78, -2.57], [-2.52, 2.19], [-1.11, -5.95], [2.62, 0.9], [-1.3, 1.18], [4.35, -4.3],
  [-2.17, -4.68], [-3.34, -4.82], [-0.5, -1.88], [0.56, -3.48], [0.84, 0.93], [-2.03, -4.04],
] as const
// The two main arms on the same photograph: they cross the long axis 2 kpc
// northeast and southwest of the nucleus and open at about 32°.
export const M33_ARM = 2
export const M33_PITCH = 0.63

// Relative display weights, not fluxes. GALEX sees young stars far out, PHATTER
// (2023) a smooth old disk with a short bar, Herschel the knotted arms over a
// diffuse disk, and the VLA and Effelsberg the arms and star-forming regions.
const M33_PROFILES: DiskProfiles = {
  visible:         { central: 1,    disk: 1,    young: 1,    knots: 1,    field: 1 },
  ultraviolet:     { central: 0.12, disk: 0.16, young: 2.3,  knots: 2.8,  field: 0.1 },
  'near-infrared': { central: 1.9,  disk: 1.3,  young: 0.2,  knots: 0.14, field: 0.85 },
  'far-infrared':  { central: 0,    disk: 0,    young: 0.35, knots: 0.6,  field: 0 },
  radio:           { central: 0,    disk: 0,    young: 0.3,  knots: 0.5,  field: 0 },
  'x-ray':         { central: 0,    disk: 0,    young: 0.1,  knots: 0,    field: 0 },
  gamma:           { central: 0,    disk: 0,    young: 0,    knots: 0,    field: 0 },
}

const point = ([u, v]: readonly [number, number, ...number[]]) => `vec3(${u.toFixed(3)}, ${v.toFixed(3)}, 0.)`

export const triangulumAppearance: DiskAppearance = {
  sizePc: [18_000, 18_000, 7_000],
  profiles: M33_PROFILES,
  layers: { radius: 8.8, gas: 0.07, stars: 0.3, step: 0.11 },
  volume: true,
  functions: `
    void gasAt(vec3 at, out float dust, out vec4 glow, out float mottle) {
      vec2 p = at.xy;
      float r = length(p) + 1e-3;
      float turn = atan(p.y, p.x + 1e-6);
      float wind = turn - log(r / ${M33_ARM.toFixed(1)}) / ${M33_PITCH};
      float broad = noiseAt(p * .19 + .31, .19);
      float clouds = noiseAt(mat2(.53, .41, -.41, .53) * (p + .16 * sin(mat2(1.9, -1.1, .8, 1.7) * p)) + .3 * broad, .67);
      // Ragged fragments stretched along the winding give the flocculent look.
      // Whole turns of the angle keep the pattern seamless.
      float flakes = noiseAt(vec2(wind * .4774648 + .08 * broad, log(r) * .55 + .1 * clouds), .7 / r);
      vec3 q = at + .07 * vec3(clouds, broad, clouds);
      float fine = .7 * clumpsAt(q, .12) + .7 * clumpsAt(q.yzx, .05);
      float grain = clumpsAt(q.zxy + .02 * fine, .022);
      float flecks = clumpsAt(q.yzx + .01 * grain, .01);
      float ragged = .7 * broad + (.5 + .12 * r) * clouds + .22 * fine + .05 * grain;
      float gas = max(0., .72 + 1.1 * broad + 1.9 * clouds + 1.3 * flakes + 2.1 * fine + 1.5 * grain + flecks);
      // Signed distance to the nearest main arm, positive on its inner side.
      float arm = sin(wind) * r * ${M33_PITCH * 0.846} + ragged;
      // Beyond 4 kpc the arms dissolve into fragments.
      float order = 1. - .8 * smoothstep(2.6, 4.8, r + 2. * broad);
      float main = band(arm, .3 + .05 * r) * order * smoothstep(-.5, .06, flakes + .5 * clouds);
      float between = band(cos(wind + .35 * broad) * r * ${M33_PITCH * 0.846} + ragged, .24 + .03 * r) * smoothstep(-.12, .16, flakes);
      float scraps = smoothstep(-.02, .26, flakes + .6 * clouds + .25 * fine);
      float inner = smoothstep(.25, 1.3, r);
      float rim = 1. - smoothstep(5.6, 8.4, r + 1.6 * broad);
      float fall = exp(-r / 3.7) * rim;
      float young = (.95 * main + .32 * between + .36 * scraps + .12) * inner * fall * 1.5;
      dust = ((.95 * band(arm - .2, .17) * order + .34 * between + .5 * scraps) + .1) * mix(.2, 1., inner) * gas * gas * exp(-r / 3.2) * rim * 1.9;
      glow = vec4(young * gas, main * fall, (.35 + .3 * main) * exp(-r / 2.6) * rim, young);
      mottle = .34 * broad + .42 * clouds + .4 * flakes + .3 * fine + .16 * grain;
    }
    vec2 starsAt(vec3 at) {
      // Long steps average the peaked center and the bar over their length.
      float soft = .08 * stretch * stretch;
      float r = sqrt(dot(at.xy, at.xy) + soft) + 1e-3;
      // A bar about 1 kpc long amid an exponential disk of 1.6 kpc scale length.
      vec2 along = vec2(.94, .34);
      float bar = band(dot(at.xy, along), .55) * band(dot(at.xy, vec2(-along.y, along.x)), .24);
      float wind = atan(at.y, at.x + 1e-6) - log(r / ${M33_ARM.toFixed(1)}) / ${M33_PITCH};
      float arms = 1. + .3 * cos(2. * wind) * smoothstep(.5, 1.6, r) * (1. - smoothstep(3., 5., r)) / (1. + soft);
      return vec2(exp(-r / 1.6) * arms + .09 * exp(-r / 3.6), bar) * (1. - smoothstep(6., 8.6, r));
    }
    // An H II region in three dimensions: distance of its center from the ray.
    float region(vec3 center, float radius, vec3 dir) {
      vec3 toCenter = center - eye;
      float along = dot(toCenter, dir);
      return length(dir * along - toCenter) / radius + 9. * (1. - smoothstep(-.05, .1, along));
    }
  `,
  shader: `
    float b = length(closest);
    float front = smoothstep(-.3, .3, depth);
    float nucleus = (1.5 * exp(-b * 22.) + .3 * exp(-b * 4.5)) * front;
    float hydrogen = 0.;
    ${M33_NAMED.map((site) => `hydrogen += ${site[3].toFixed(2)} * ridge(region(${point(site)}, ${site[2].toFixed(2)}, dir));`).join('\n    ')}
    hydrogen *= .95;

    // NGC 604, some 460 pc across: gas walls around a hot, cleared heart.
    vec3 toward = ${point(NGC604)} - eye;
    float along = dot(toward, dir);
    float d = length(dir * along - toward);
    float nearby = smoothstep(-.1, .15, along);
    float giant = ridge(d / .24) * nearby;
    float hot = 0.;
    if (giant > .01) {
      footprint = max(0., along) * pixel;
      float walls = 0.;
      for (int i = 0; i < 7; i++) {
        vec3 at = dir * (along + (float(i) - 3.) * .065) - toward;
        float folds = clumpsAt(at, .07);
        float wisps = folds + .8 * clumpsAt(at.yzx + .03 * folds, .028) + .6 * clumpsAt(at.zxy, .011);
        float filaments = max(0., .55 + 1.9 * wisps);
        walls += ridge((length(at) + .1 * folds) / .17) * filaments * filaments;
      }
      hydrogen += .42 * walls * nearby;
      hot = giant * ridge(d / .06);
    }

    vec3 extinction = (visibleLight ? vec3(.44, .78, 1.08) : vec3(.76)) * 2.2 * (1. - exp(-.6 * dust)) * absorption;
    vec3 screen = exp(-extinction);
    float beyond = smoothstep(-.4, .4, depth - lane);
    float old = weights.y * 3. * stars.x * (1. + mottle);
    float central = weights.x * (.55 * stars.y + nucleus);
    float blue = weights.z * (glow.x + .3 * hydrogen + .9 * hot);
    vec3 light;
    float rest = 0.;
    if (visibleLight) {
      float outward = smoothstep(.8, 5., length(closest + dir * (lane - depth)));
      vec3 disk = mix(mix(vec3(1.,.9,.79), vec3(1.,.8,.61), vivid), mix(vec3(.8,.87,1.), vec3(.62,.75,1.), vivid), outward);
      light = old * disk + central * mix(vec3(1.,.91,.79), vec3(1.,.82,.62), vivid)
            + blue * mix(vec3(.64,.81,1.), vec3(.42,.63,1.), vivid)
            + hydrogen * mix(vec3(.9,.32,.42), vec3(1.46,.2,.34), vivid);
    } else {
      float diffuse = old + central;
      if (farIR) {
        diffuse = .75 * dust + .3 * glow.z + .25 * exp(-b * 2.2) * front;
        blue += 1.1 * hydrogen + .8 * hot;
      }
      // A smooth synchrotron disk inside 4 kpc, brighter arms, and H II regions.
      if (radio) {
        diffuse = .9 * glow.z + .55 * glow.y + .3 * glow.x;
        blue += 1.1 * hydrogen + .8 * hot;
      }
      // M33 X-8 beside the nucleus outshines everything else; X-7 is an eclipsing black hole.
      if (xray) {
        diffuse = .4 * glow.x + .34 * stars.x + .4 * hydrogen;
        blue = 4. * ridge(b / .13) * front + 1.6 * ridge(region(vec3(-2.012, -.235, 0.), .07, dir)) + .2 * hot;
      }
      // Fermi-LAT: one faint excess, centered northeast near NGC 604 (Xi et al. 2020).
      if (gamma) {
        diffuse = .34 * ridge(region(${point([1.9, 1.7])}, 2.6, dir));
        blue = 0.;
      }
      rest = max(0., diffuse - old - central);
      light = diffuse * longColor + blue * shortColor;
    }
    vec3 mixed = dust * absorption < 1e-3 ? vec3(1.) : (1. - screen) / max(extinction, 1e-3);
    if (visibleLight) rest = hydrogen;
    vec3 transmission = gamma ? vec3(1.)
      : (central * mix(vec3(1.), screen, beyond) + old * mix(vec3(1.), screen, behind) + (blue + rest + 1e-4) * mixed)
        / (central + old + blue + rest + 1e-4);
  `,
}
