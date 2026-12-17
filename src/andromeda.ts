import type { DiskAppearance, DiskProfiles } from './galaxy-disk'

// Kirk et al. (2015), ApJ 798:58, Table 3 and Fig. 16, i = 77°. Our +u and +v
// point northeast and southeast, opposite their X and Y. Distances in kpc.
export const M31_RING = { u: 1.5, v: 0.3, radius: 10.3 }
export const M31_OUTER = { u: 0.3, v: 0.3, radius: 15.5 }
export const M31_PITCH = Math.tan(8.9 * Math.PI / 180)
export const M31_ARM = 6.6

// Relative display weights, not fluxes. GALEX traces young associations, Herschel
// the dusty rings, radio continuum the broad 10 kpc belt and nucleus. XMM sees
// central diffuse light and compact sources; Fermi-LAT a central excess.
const M31_PROFILES: DiskProfiles = {
  visible:         { central: 1,    disk: 1,    young: 1,    knots: 1,    field: 1 },
  ultraviolet:     { central: 0.16, disk: 0.15, young: 2.4,  knots: 3,    field: 0.06 },
  'near-infrared': { central: 1.1,  disk: 1.25, young: 0.22, knots: 0.12, field: 0.74 },
  'far-infrared':  { central: 0,    disk: 0,    young: 0.45, knots: 0.65, field: 0 },
  radio:           { central: 0,    disk: 0,    young: 0.35, knots: 0.45, field: 0 },
  'x-ray':         { central: 0.5,  disk: 0.04, young: 0.14, knots: 0,    field: 0 },
  gamma:           { central: 0,    disk: 0,    young: 0,    knots: 0,    field: 0 },
}

export const andromedaAppearance: DiskAppearance = {
  sizePc: [42_000, 42_000, 20_000],
  profiles: M31_PROFILES,
  layers: { radius: 21, gas: 0.07, stars: 0.42, step: 0.13 },
  volume: true,
  functions: `
    void gasAt(vec3 at, out float dust, out vec4 glow, out float mottle) {
      vec2 p = at.xy;
      float r = length(p);
      // Broad patterns lie in the plane; the clouds themselves are solid.
      float cloud = noiseAt(p * .127, .127);
      float fine = noiseAt(mat2(.44, .45, -.45, .44) * p, .63);
      // Broader fluctuations across the lanes break up long filaments.
      float veil = noiseAt(mat2(.71, .22, -.43, .33) * p, .83);
      vec3 q = at + .09 * vec3(fine, veil, cloud);
      float grain = clumpsAt(q, .13);
      float detail = clumpsAt(q.yzx + .03 * grain, .052);
      float flecks = clumpsAt(q.zxy + .02 * detail, .021);
      float warp = cloud * 1.75 + fine * .81 + grain * .24 + detail * .1 + veil * .44;
      float thickness = max(0., .8 + 1.45 * cloud + 1.8 * fine + 1.5 * grain + 1.3 * detail + .9 * flecks + .9 * veil);
      float ring = length(p - vec2(${M31_RING.u}, ${M31_RING.v})) - ${M31_RING.radius} + warp;
      float outer = length(p - vec2(${M31_OUTER.u}, ${M31_OUTER.v})) - ${M31_OUTER.radius} + warp;
      // Signed distance to the nearest of two logarithmic arms.
      float phase = log(max(.1, r) / ${M31_ARM}) / ${M31_PITCH} + atan(p.y, p.x + 1e-6);
      float arm = sin(phase) * r * ${M31_PITCH} + warp * .55;
      float arms = smoothstep(1.2, 4., r) * (1. - smoothstep(12., 20., r));
      float rim = 1. - smoothstep(18., 21., r);
      float belt = band(ring, 1.25);
      float young = (.36 * belt + .14 * band(outer, 1.) + .23 * arms * band(arm, .69)) * thickness;
      dust = (.85 * band(ring + .53, .57) + .48 * band(outer + .48, .52) + .48 * arms * band(arm, .39))
           * (.25 + 1.6 * thickness * thickness) * rim * (1. - .6 * smoothstep(9., 17., r));
      glow = vec4(young, belt, .85 * band(ring, 1.8) + .13 * band(outer, 1.5), belt * dust) * rim;
      mottle = .17 * cloud + .12 * fine + .06 * grain + .13 * veil;
    }
    vec2 starsAt(vec3 p) {
      float r = length(p.xy);
      float light = exp(-r / 5.3) * (1. - smoothstep(16., 21., r));
      // The second sum weighs the color by radius.
      return vec2(light, light * smoothstep(9., 19., r));
    }
  `,
  shader: `
    float b = length(closest);
    float front = smoothstep(-1., 1., depth);
    if (gamma) {
      float halo = opacity * .95 * ridge(b / 3.6) * front;
      gl_FragColor = vec4(mix(longColor, shortColor, halo) * halo, halo);
      return;
    }
    float bulge = (1.68 * exp(-b * .46) + 3.2 * exp(-b * 3.5)) * front;
    // Light on our side of the lanes remains visible. More of the
    // bulge lies behind the near half of the inclined dust disk.
    vec3 extinction = (visibleLight ? vec3(.41, .83, 1.11) : vec3(.83)) * 2.4 * (1. - exp(-.55 * dust)) * absorption;
    vec3 screen = exp(-extinction);
    float beyond = smoothstep(-2.5, 2.5, depth - lane);
    float warm = weights.x * bulge;
    float old = weights.y * 3.02 * stars.x * (1. + mottle);
    float blue = weights.z * glow.x;
    vec3 light;
    if (visibleLight) {
      vec3 center = mix(vec3(1.,.84,.69), vec3(1.,.58,.36), vivid);
      vec3 disk = mix(mix(vec3(1.,.87,.77), vec3(1.,.64,.48), vivid), vec3(.73,.81,1.), stars.y / max(stars.x, 1e-5));
      light = warm * center + old * disk + blue * mix(vec3(.74,.85,1.), vec3(.48,.66,1.), vivid);
    } else {
      if (farIR) {
        old = .37 * dust + .57 * glow.w + .53 * glow.y + .21 * stars.x;
        warm = .62 * exp(-b * 1.3) * front;
      }
      if (radio) {
        old = glow.z;
        warm = 1.5 * exp(-b * 1.35) * front;
      }
      light = (warm + old) * longColor + blue * shortColor;
    }
    // The young stars are mixed with the dust.
    vec3 mixed = (1. - screen) / max(extinction, 1e-3);
    if (dust * absorption < 1e-3) mixed = vec3(1.);
    vec3 transmission = (warm * mix(vec3(1.), screen, beyond) + old * mix(vec3(1.), screen, behind) + blue * mixed) / max(warm + old + blue, 1e-5);
  `,
}
