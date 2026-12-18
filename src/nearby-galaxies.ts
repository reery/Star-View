import { Vector2, Vector4 } from 'three'
import type { DiskAppearance, DiskProfiles } from './galaxy-disk'

// Illustrative fits to the optical morphology in the ESO and Hubble plates credited
// in galaxy-info.json. Offsets are fractions of the optical model radius, along
// the line of nodes and across the disk. Knots mark complexes, not individual stars.
interface Structure {
  pitch?: number
  /** Spread of the young complexes about the arms, in radians at the edge. Flocculent disks have more. */
  scatter?: number
  bulge?: number
  /** Size of the bulge relative to the usual one. */
  reach?: number
  bar: number
  dust: number
  burst?: number
  wind?: number
  /** Brightness of the H II regions relative to the usual. */
  ionized?: number
  /** Share of the outflow's light in loops of expanding shells rather than streamers. */
  shells?: number
  jet?: boolean
  regions: [number, number][]
}

export const nearbyStructures: Record<string, Structure> = {
  'barnards-galaxy': { bar: .62, dust: .15, regions: [[.69,.2],[.62,-.09],[.51,-.24],[.24,.12],[-.16,-.15],[-.47,.05]] },
  'ic-10': { ionized: .5, bar: .74, dust: .72, burst: .9, regions: [[.32,.19],[.24,.15],[.12,.27],[-.24,-.3],[-.41,.03]] },
  'ic-1613': { bar: .78, dust: .025, regions: [[.48,-.23],[.55,-.11],[.38,-.31],[-.2,.04],[-.49,.12]] },
  wlm: { ionized: .5, bar: .64, dust: .11, regions: [[.24,.14],[.16,-.12],[.41,.13],[-.12,.25]] },
  'leo-a': { ionized: .3, bar: .59, dust: .035, regions: [[-.34,.06],[-.14,.12],[.21,-.08],[.46,-.15]] },
  'ngc-300': { pitch: .38, scatter: .5, bulge: .22, bar: 1, dust: .42, regions: [[-.56,.26],[.33,.52],[.19,-.45]] },
  'ngc-55': { bar: .61, dust: .52, burst: .34, regions: [[-.65,.24],[-.4,-.14],[.08,.12],[.23,-.15],[.38,.05]] },
  'ngc-1569': { bar: .63, dust: .76, burst: 1.2, wind: .76, shells: .7, regions: [[-.08,.03],[.04,-.04]] },
  'messier-81': { pitch: .29, scatter: .16, bulge: 1.9, reach: 1.4, bar: 1, dust: .94, regions: [] },
  'messier-82': { bar: .81, dust: 1.65, burst: 1.45, wind: 1, regions: [[-.16,.06],[.12,-.1],[.05,.14]] },
  'centaurus-a': { bar: 1, dust: 2.8, bulge: 2.5, jet: true, regions: [[-.3,.14],[.21,-.09]] },
  'sculptor-galaxy': { pitch: .34, scatter: .3, bulge: .57, bar: .87, dust: 2.2, burst: 1, wind: .39, regions: [[.21,.04],[-.18,-.06]] },
}

// Display weights. Old stars, young associations, heated dust and hot gas
// share geometry across bands. Only the active nucleus and bright starbursts
// below have a gamma component.
const profiles: DiskProfiles = {
  visible:         { central: 1, disk: 1, young: 1, knots: 1, field: 1 },
  ultraviolet:     { central: .08, disk: .12, young: 2.1, knots: 2.6, field: .08 },
  'near-infrared': { central: 1.2, disk: 1.3, young: .24, knots: .14, field: .8 },
  'far-infrared':  { central: 0, disk: 0, young: .25, knots: .5, field: 0 },
  radio:           { central: 0, disk: 0, young: .3, knots: .45, field: 0 },
  'x-ray':         { central: .32, disk: .015, young: .13, knots: .16, field: 0 },
  gamma:           { central: 0, disk: 0, young: 0, knots: 0, field: 0 },
}

export function nearbyAppearance(id: string, radius: number, structure: Structure): DiskAppearance {
  const { pitch = 0, scatter = .2, bulge = 0, reach = 1, bar, dust, burst = 0, jet = false } = structure
  // Ten model units from center to edge lets the disks share two shader programs,
  // even though their physical scales differ by a factor of 20. Spiral disks are
  // thin enough for their dust lanes to hide most of the starlight behind them;
  // dwarf and irregular disks are thick.
  return {
    sizePc: [2.4 * radius, 2.4 * radius, 2.4 * radius], unitPc: radius / 10,
    profiles, volume: true, layers: { radius: 11, gas: pitch ? .1 : .19, stars: pitch ? .3 : .58, step: .22 },
    uniforms: {
      structure: { value: new Vector4(pitch, bulge, bar, dust) },
      activity: { value: new Vector4(burst, Number(jet), scatter, reach) },
      highEnergy: { value: jet || id === 'messier-82' || id === 'sculptor-galaxy' },
      offset: { value: new Vector2(id.charCodeAt(0), id.charCodeAt(id.length - 1)) },
    },
    functions: `
      uniform vec4 structure;
      uniform vec4 activity;
      uniform vec2 offset;
      uniform bool highEnergy;
      float radiusAt(vec2 p) {
        return length(vec2(p.x, (p.y + .42 * sin(p.x * .64) * (1. - structure.z)) / structure.z));
      }
      float spiral(vec2 p, float r) {
        float a = atan(p.y, p.x + 1e-6) + log(max(.1,r)/6.) / max(.1,structure.x);
        return sin(a) * r * structure.x;
      }
      void gasAt(vec3 p, out float dust, out vec4 glow, out float mottle) {
        vec2 uv = p.xy + offset;
        float broad = noiseAt(uv * .145, .145);
        float fine = noiseAt(uv * .63, .63);
        float cloud = clumpsAt(p + .13 * broad, .15);
        float grain = clumpsAt(p.yzx + .08 * cloud, .045);
        float warp = broad * 1.8 + fine * .75 + .38 * cloud + .2 * grain;
        float r = radiusAt(p.xy);
        float rim = 1. - smoothstep(6.5,10.6,r);
        float patches = max(0., .77 + 1.6*broad + 1.4*fine + 1.9*cloud + 1.25*grain);
        // Flocculent disks break their arms into short, scattered segments.
        float arm = spiral(p.xy,r) + (.55 + 2.*activity.z) * warp;
        // Lanes stop short of the nucleus, where a logarithmic spiral would wind into rings.
        float lane = structure.x > 0. ? band(arm+.29,.31)*smoothstep(.8+structure.y,3.+1.5*structure.y,r) : band(p.y+.55*warp,1.3);
        float knots = structure.x > 0. ? band(arm,.6)*smoothstep(1.,3.,r) : .5*exp(-r*.3);
        if (activity.y > 0.) {
          // The dust disk bends in opposite directions on either side of the nucleus.
          lane = band(p.y - .85*sin(.62*p.x) + .48*warp,1.5);
          knots = .6*lane;
          rim *= 1. - smoothstep(4.,7.5,r);
        }
        float core = activity.x * exp(-.85*r);
        // Bulges are nearly clear of dust; Centaurus A's lies in its lane alone.
        dust = structure.w * (.12*(1.-activity.y)/(1.+structure.y) + lane + 1.6*core) * (.22 + 1.35*patches*patches) * rim;
        float young = (.36*knots + .77*core) * patches;
        glow = vec4(young, core, knots, dust*young)*rim;
        mottle = (.25*broad + .18*fine + .16*cloud + .1*grain) * (structure.x > 0. ? 1. : 2.);
      }
      vec2 starsAt(vec3 p) {
        float r = radiusAt(p.xy);
        float envelope = exp(-.34*r) * (1. - smoothstep(7.,10.7,r));
        if (structure.x > 0.) envelope *= .78 + .62*band(spiral(p.xy,r),.85);
        return vec2(envelope, envelope*smoothstep(1.,7.,r));
      }
    `,
    shader: `
      float b = length(closest);
      float front = smoothstep(-1.,1.,depth);
      float spheroid = structure.y * (exp(-b*.56/activity.w)*(1.-smoothstep(6.,11.,b)) + 1.8*exp(-b*3.4/activity.w));
      if (activity.y > 0.) spheroid += .75 * exp(-b*.45) * (1.-smoothstep(7.,11.,b));
      float old = weights.y * stars.x * (activity.y > 0. ? .15 : 2.6) * max(.05,1.+mottle);
      float warm = weights.x * spheroid * front;
      float young = weights.z * glow.x;
      if (farIR) {
        old = .66*dust + .24*glow.w;
        warm = glow.y;
      }
      if (radio) {
        old = .46*glow.z + .1*stars.x;
        warm = glow.y + activity.y*front*exp(-b*4.);
      }
      if (gamma && highEnergy) warm = front * exp(-b*1.35);
      vec3 extinction = (visibleLight ? vec3(.54,.87,1.15) : vec3(.85)) * absorption * 3.2*(1.-exp(-.65*dust));
      vec3 screen = exp(-extinction);
      vec3 center = mix(vec3(1.,.9,.78),vec3(1.,.62,.38),vivid);
      vec3 blue = mix(vec3(.71,.84,1.),vec3(.39,.61,1.),vivid);
      // Late-type disks with little bulge are blue-white throughout, as in the plates.
      float late = 1. - smoothstep(.1,.6,structure.y);
      vec3 body = mix(center,blue,min(1.,mix(.36,.45,late)+.6*stars.y/max(1e-5,stars.x)));
      vec3 light = visibleLight ? warm*center + old*body + young*blue : (warm+old)*longColor + young*shortColor;
      // Wider than the lane's step jitter at grazing angles, which would otherwise flicker.
      float behindCore = smoothstep(-4.,4.,depth-lane);
      vec3 transmission = mix(vec3(1.),screen,(warm*behindCore+old*behind+.64*young)/max(1e-5,warm+old+young));
    `,
  }
}
