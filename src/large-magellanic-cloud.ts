import type { DiskAppearance, DiskProfiles } from './galaxy-disk'

// East and north of the catalog center in pc at 49.59 kpc. Tarantula uses
// the same 3D position as the selectable nebula. N11 (04h56m, −66°24′),
// N44 (ESO eso1125a), N159 and LMC 4 (SIMBAD) have approximate disk depths.
export const TARANTULA = [1160, 544, -17] as const
export const N11 = [-2383, 2768] as const
export const N44 = [-117, 1574] as const
export const N159 = [1212, -44] as const
export const LMC4 = [722, 2660] as const

// Display weights, not fluxes. The central component is the stellar bar.
// VMC XXXIV (2019), Swift/UVOT and Herschel HERITAGE separate the older
// population, OB associations and the dust around them.
const LMC_PROFILES: DiskProfiles = {
  visible:         { central: 1,    disk: 1,    young: 1,    knots: 1,    field: 1 },
  ultraviolet:     { central: 0.14, disk: 0.13, young: 2.45, knots: 3,    field: 0.13 },
  'near-infrared': { central: 1.25, disk: 1.25, young: 0.21, knots: 0.16, field: 0.79 },
  'far-infrared':  { central: 0,    disk: 0,    young: 0.28, knots: 0.55, field: 0 },
  radio:           { central: 0,    disk: 0,    young: 0.2,  knots: 0.55, field: 0 },
  'x-ray':         { central: 0,    disk: 0,    young: 0.12, knots: 0,    field: 0 },
  gamma:           { central: 0,    disk: 0,    young: 0,    knots: 0,    field: 0 },
}

export const lmcAppearance: DiskAppearance = {
  sizePc: [12_000, 12_000, 5_000],
  profiles: LMC_PROFILES,
  layers: { radius: 5.6, gas: 0.055, stars: 0.4, step: 0.12 },
  volume: true,
  functions: `
    // The inclined plane projected back onto the original sky axes in kpc.
    vec2 onSky(vec2 p) { return mat2(diskToSky) * p; }
    void gasAt(vec3 at, out float dust, out vec4 glow, out float mottle) {
      vec2 p = onSky(at.xy);
      // Distort each successive octave to avoid repeating the same dust patches.
      vec2 flow = p + .126 * sin(mat2(1.7,-.9,.65,1.56) * p);
      float broad = noiseAt(flow * .31, .31);
      float clouds = noiseAt(mat2(.62,.49,-.49,.62) * flow + .26 * broad, .8);
      // Broad patterns lie in the plane; the clouds themselves are solid.
      vec3 solid = at + .07 * vec3(clouds, broad, clouds);
      float fine = .6 * clumpsAt(solid, .15) + .8 * clumpsAt(solid.yzx, .06);
      float grain = clumpsAt(solid.yzx + .02 * fine, .028);
      float flecks = clumpsAt(solid.zxy + .01 * grain, .012);
      float rim = 1. - smoothstep(3.35, 5.55, length(at.xy) + .75 * broad);
      float warp = .68 * broad + .32 * clouds + .095 * fine + .023 * grain;
      float gas = max(0., .8 + 1.35 * broad + 1.9 * clouds + 2.1 * fine + 1.5 * grain + 1. * flecks);
      vec2 q = p + vec2(warp, .42 * clouds - .24 * broad + .07 * fine);
      // The northwestern star clouds reach out to N11 in uneven patches.
      vec2 spur = q - vec2(-1.73, 1.97);
      float northwest = ridge((spur.x + .55 * spur.y) / .64) * ridge(spur.y / 1.34);
      float north = smoothstep(-.2, .92, p.y);
      float arm = band(length((q - vec2(-.35,.04)) * vec2(1.,.92)) - 1.61, .52) * north;
      float west = ridge(length((q - vec2(-1.85,.61)) * vec2(1.12,1.58)));
      float east = ridge(length((q - vec2(1.67,-.63)) * vec2(1.55,1.1)));
      float south = ridge(length((q - vec2(.55,-1.38)) * vec2(.82,1.74)));
      float ridgeSouth = band(q.x - 1.25, .31) * ridge((p.y + .43) / 1.12);
      // A broken rim around the ~1 kpc cavity of supergiant shell LMC 4.
      vec2 cavity = mix(p,q,.76) - vec2(${LMC4}) * .001;
      float shell = band(length(cavity) - .51, .2) * smoothstep(-.26,.28, clouds + .42*fine - .64*cavity.y);
      float n11 = ridge(length(mix(p,q,.57) - vec2(${N11}) * .001) / .23);
      float n44 = ridge(length(mix(p,q,.53) - vec2(${N44}) * .001) / .21);
      float n159 = ridge(length(mix(p,q,.56) - vec2(${N159}) * .001) / .24);
      float sites = .56*n11 + .45*n44 + .6*n159 + .13*shell;
      float young = .37*arm + .52*west + .48*east + .22*ridgeSouth + .41*northwest + .17*south + .12*shell;
      dust = ((.65*arm + 1.5*ridgeSouth + .06 + .35*northwest + .14*east + .16*south) * gas*gas + .42*sites*gas) * rim;
      glow = vec4(young * gas, sites, sites * gas, ridgeSouth) * rim;
      mottle = .56*broad + .48*clouds + .33*fine + .24*grain;
    }
    // The old field and the flat-ended bar at PA 110 degrees, south of the
    // asymmetric disk center. They fill a much thicker volume than the gas.
    vec2 starsAt(vec3 at) {
      vec2 p = onSky(at.xy);
      const vec2 axis = vec2(.93969, -.34202);
      float rim = 1. - smoothstep(3.35, 5.55, length(at.xy));
      float x = dot(p, axis) / 1.78;
      float y = dot(p, vec2(-axis.y, axis.x)) + .065 * sin(4. * x);
      float bar = ridge(x*x) * band(y, .49 - .1 * min(1., x*x));
      return vec2(exp(-length((p - vec2(-.18, .52)) * vec2(.94, 1.07)) / 1.5), bar) * rim;
    }
  `,
  shader: `
    // 30 Doradus has its own catalog depth. Follow the sightline through the
    // complex so its light stays centered on the selectable object in orbit.
    vec3 toDor = vec3(${TARANTULA}) * .001 - diskToSky * eye;
    vec3 sight = diskToSky * dir;
    float along = dot(toDor, sight);
    float d = length(sight * along - toDor);
    float nearby = smoothstep(-.1, .2, along);
    float dor = ridge(d / .245) * nearby;
    float core = dor * ridge(d / .058);
    float hydrogen = 0., shroud = 0.;
    if (dor > .01) {
      // Filaments and dust around the cluster, solid from every side.
      footprint = max(0., along) * pixel;
      for (int i = 0; i < 7; i++) {
        vec3 at = sight * (along + (float(i) - 3.) * .07) - toDor;
        float folds = clumpsAt(at, .075);
        float wisps = folds + .8 * clumpsAt(at.yzx + .03 * folds, .03) + .6 * clumpsAt(at.zxy, .012);
        float r = length(at) + .09 * folds + .03 * wisps;
        float filaments = max(0., .5 + 1.9 * wisps);
        hydrogen += ridge(r / .19) * filaments * filaments + .5 * ridge((r - .13) / .03);
        shroud += ridge((r - .18) / .045) * max(0., .6 + 1.6 * wisps);
      }
      hydrogen *= .33 * nearby;
      shroud *= .25 * nearby * (1. - .85 * ridge(d / .1));
    }
    float sites = glow.y;
    hydrogen += glow.z;
    vec3 extinction = absorption * (visibleLight ? vec3(.38,.67,.95) : vec3(.66));
    float old = weights.y * stars.x * (1.77 + mottle);
    float central = weights.x * stars.y * (1.34 + mottle);
    float blue = weights.z * (glow.x + .56*sites + .23*dor + 1.9*core);
    vec3 light;
    float hidden = ((old + central) * behind + .6 * (blue + hydrogen)) / max(old + central + blue + hydrogen, 1e-5);
    if (visibleLight) {
      light = old * mix(vec3(.88,.9,1.), vec3(.72,.79,1.), vivid)
            + central * mix(vec3(1.,.92,.8), vec3(1.,.87,.76), vivid)
            + blue * mix(vec3(.69,.83,1.), vec3(.42,.64,1.), vivid)
            + hydrogen * mix(vec3(.84,.34,.41), vec3(1.46,.21,.33), vivid);
    } else {
      float diffuse = old + central;
      if (farIR) {
        diffuse = 1.23*(dust + shroud) + .21*glow.x;
        blue += .94*hydrogen + core;
      }
      // ATCA 20 cm maps are dominated by 30 Dor and extended eastern emission.
      if (radio) {
        diffuse = .39*stars.x + .32*glow.x + .34*glow.w;
        blue += .94*hydrogen + .82*dor + core;
      }
      // eROSITA sees the southeastern X-ray spur, Fermi-LAT a broader
      // diffuse component with a strong excess around 30 Dor.
      if (xray) {
        diffuse = .38*glow.x + .33*glow.z + .46*glow.w;
        blue += .75*dor + .54*core;
      }
      if (gamma) {
        diffuse = .6*stars.x;
        blue = 1.12*ridge(d / .57) * smoothstep(-.2,.3,along);
      }
      light = diffuse * longColor + blue * shortColor;
    }
    vec3 transmission = mix(vec3(1.), exp(-2.3 * (1. - exp(-.6 * dust)) * extinction), hidden) * exp(-.8 * shroud * extinction);
  `,
}
