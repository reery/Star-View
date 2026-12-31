import { Vector2, Vector4 } from 'three'
import type { DiskAppearance, DiskProfiles } from './galaxy-disk'
import mappedRegions from './data/galaxy-regions.json'

const mapUrls = import.meta.glob<string>('./assets/galaxy-maps/*.avif', { query: '?url&no-inline', import: 'default', eager: true })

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
  /** Height of a mapped disk's bulge relative to its width. */
  flat?: number
  /** How much of a mapped disk's starlight its dust hides when seen from the side, from half (0) to nearly all (1). */
  mixed?: number
  bar: number
  dust: number
  burst?: number
  wind?: number
  /** Brightness of the H II regions relative to the usual. */
  ionized?: number
  /** Share of the outflow's light in loops of expanding shells rather than streamers. */
  shells?: number
  jet?: boolean
  /** Arms of gas driven by the nucleus: places toward the east and north, in model radii. */
  gasArms?: [east: number, north: number][][]
  regions: number[][]
  /** Draws the disk from its measured map (scripts/author-galaxy-maps.py); its regions are measured too, with their brightness. */
  mapped?: boolean
  /** The disk recedes toward the position angle minus 90°, rather than plus. */
  flipped?: boolean
  /** Brightness of a mapped disk's old and young stars relative to the usual. */
  light?: [old: number, young: number]
  /** A merging pair: its map is drawn out around the bodies and has a fourth panel for glowing hydrogen. */
  merger?: boolean
  /** A thick disk, for galaxies seen from the side. */
  thick?: boolean
}

type MappedId = keyof typeof mappedRegions
const mapped = (id: MappedId, shape: Omit<Structure, 'regions' | 'mapped' | 'bar'>): Structure => ({ ...shape, bar: 1, mapped: true, regions: mappedRegions[id] })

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
  'ic-342': mapped('ic-342', { bulge: .8, reach: .3, dust: .9, light: [.6, .8] }),
  'ngc-2403': mapped('ngc-2403', { bulge: .12, reach: .4, dust: .8 }),
  'black-eye-galaxy': mapped('black-eye-galaxy', { bulge: 2.6, reach: .7, dust: 3.4, light: [1.7, .5] }),
  'messier-94': mapped('messier-94', { bulge: 2.6, reach: .5, dust: .4, light: [1.2, 1.3] }),
  'messier-83': mapped('messier-83', { bulge: 1.4, reach: .35, dust: 1.3 }),
  'pinwheel-galaxy': mapped('pinwheel-galaxy', { bulge: .6, reach: .4, dust: .9 }),
  'whale-galaxy': mapped('whale-galaxy', { bulge: .1, reach: .5, dust: 1.5, thick: true, wind: .7 }),
  'whirlpool-galaxy': mapped('whirlpool-galaxy', { bulge: 1.6, reach: .4, dust: 1.5 }),
  'ngc-5195': mapped('ngc-5195', { bulge: 1.6, reach: .7, dust: .5, light: [1.5, .06] }),
  'messier-106': mapped('messier-106', { bulge: 1.8, reach: .5, dust: 1.05, flipped: true,
    // Traced on the LOFAR Two-metre Sky Survey (DR2) at 144 MHz; Chandra shows the same arms in X-rays.
    gasArms: [
      [[0, 0], [-.03, .09], [-.11, .17], [-.22, .19], [-.33, .13], [-.4, 0], [-.38, -.1]],
      [[0, 0], [.04, -.08], [.15, -.15], [.27, -.1], [.4, 0], [.47, .1]],
    ] }),
  'fireworks-galaxy': mapped('fireworks-galaxy', { bulge: .7, reach: .3, dust: 1.2 }),
  'sunflower-galaxy': mapped('sunflower-galaxy', { bulge: 1.6, reach: .4, dust: 1.3, flipped: true }),
  'ngc-6744': mapped('ngc-6744', { bulge: 1.5, reach: .35, dust: .8 }),
  'sombrero-galaxy': mapped('sombrero-galaxy', { bulge: 2.3, reach: .95, flat: .62, mixed: .6, dust: 1.5, light: [2.4, .1], flipped: true }),
  'messier-74': mapped('messier-74', { bulge: 1, reach: .3, dust: .9, flipped: true }),
  'ngc-891': mapped('ngc-891', { bulge: 1.7, reach: .3, flat: .65, mixed: 1, dust: 2.6, light: [2.2, .3], thick: true }),
  'messier-66': mapped('messier-66', { bulge: 1.5, reach: .35, dust: 1.5 }),
  'messier-65': mapped('messier-65', { bulge: 1.8, reach: .4, dust: 1.2, light: [1.3, .5] }),
  'ngc-3628': mapped('ngc-3628', { bulge: 1.3, reach: .35, flat: .65, mixed: 1, dust: 2.4, light: [1.8, .35], thick: true, flipped: true }),
  'needle-galaxy': mapped('needle-galaxy', { bulge: 3, reach: .3, flat: .75, mixed: 1, dust: 1.6, light: [2, .35], thick: true }),
  'antennae-galaxies': mapped('antennae-galaxies', { merger: true, bulge: 0, dust: 1.5, light: [.8, .75] }),
  'ngc-1365': mapped('ngc-1365', { bulge: 2, reach: .25, dust: 1.4, light: [1.3, 1] }),
  'ngc-1300': mapped('ngc-1300', { bulge: 1.8, reach: .28, dust: .8, light: [1.4, .8] }),
  'ngc-1532': mapped('ngc-1532', { bulge: 1.8, reach: .25, dust: 1.6, light: [1.6, .7], flipped: true }),
  'ngc-1097': mapped('ngc-1097', { bulge: 1.7, reach: .28, dust: 1.2, light: [1.2, .9], flipped: true }),
  'ngc-1433': mapped('ngc-1433', { bulge: 2.2, reach: .3, dust: .8, light: [1.4, .8] }),
  'ngc-1427a': mapped('ngc-1427a', { bulge: 0, dust: .08, light: [.6, .8], ionized: .4 }),
  'messier-58': mapped('messier-58', { bulge: 1.8, reach: .35, dust: .8, light: [1.2, .7] }),
  'messier-61': mapped('messier-61', { bulge: 1.1, reach: .25, dust: 1.1 }),
  'messier-88': mapped('messier-88', { bulge: 1.5, reach: .35, dust: 1.4 }),
  'messier-90': mapped('messier-90', { bulge: 1.6, reach: .35, dust: 1.5, light: [1.3, .5] }),
  'messier-91': mapped('messier-91', { bulge: 1.8, reach: .35, dust: .6, light: [1.2, .7], flipped: true }),
  'messier-95': mapped('messier-95', { bulge: 1.8, reach: .3, dust: .6, light: [1.1, .8], flipped: true }),
  'messier-96': mapped('messier-96', { bulge: 2.2, reach: .4, dust: 1, light: [1.2, .7], flipped: true }),
  'messier-98': mapped('messier-98', { bulge: 1.2, reach: .3, dust: 1.4 }),
  'messier-99': mapped('messier-99', { bulge: 1.1, reach: .3, dust: 1.1, flipped: true }),
  'messier-108': mapped('messier-108', { bulge: .3, reach: .3, dust: 1.6 }),
  'messier-109': mapped('messier-109', { bulge: 1.5, reach: .35, dust: .8, light: [1.1, .8], flipped: true }),
  'ngc-4945': mapped('ngc-4945', { bulge: .7, reach: .3, dust: 2.6, flipped: true }),
  'circinus-galaxy': mapped('circinus-galaxy', { bulge: 1.4, reach: .4, dust: .6, light: [.9, .9], ionized: .5, flipped: true }),
  'ngc-1313': mapped('ngc-1313', { bulge: .15, reach: .4, dust: .5 }),
  'ngc-247': mapped('ngc-247', { bulge: .3, reach: .25, dust: .6 }),
  'ngc-7793': mapped('ngc-7793', { bulge: .3, reach: .25, dust: .8, flipped: true }),
  'ngc-4449': mapped('ngc-4449', { bulge: .2, reach: .5, dust: .6 }),
  'ngc-4214': mapped('ngc-4214', { bulge: .25, reach: .4, dust: .4 }),
  'ngc-4236': mapped('ngc-4236', { bulge: .1, reach: .4, dust: .3 }),
  'ngc-4244': mapped('ngc-4244', { bulge: .2, reach: .2, flat: .7, mixed: .6, dust: .7, light: [1.4, .5] }),
  'ngc-3109': mapped('ngc-3109', { bulge: 0, dust: .15, light: [1, .5], ionized: .4, flipped: true }),
  'sextans-a': mapped('sextans-a', { bulge: 0, dust: .05, light: [.5, .3], ionized: .4 }),
  'sextans-b': mapped('sextans-b', { bulge: 0, dust: .08, light: [.6, .25], ionized: .4 }),
  'pegasus-dwarf': mapped('pegasus-dwarf', { bulge: 0, dust: .08, light: [.4, .1], ionized: .03 }),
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

// The map holds three panels: old stars, young stars and dust, each (light / 4) ^ (1 / 2.5) within 1.1 radii.
// They are shown with their contrast compressed, as photographs of galaxies are. The volume noise breaks up
// whatever is finer than the map's texels.
const mappedFunctions = (thick: boolean) => `
      uniform sampler2D structureMap;
      uniform vec2 shares;
      float panel(vec2 p, float index) {
        vec2 at = p / 22. + .5;
        if (min(at.x, at.y) <= 0. || max(at.x, at.y) >= 1.) return 0.;
        at.x = (clamp(at.x, .01, .99) + index) / 3.;
        return 3.4 * pow(textureLod(structureMap, at, clamp(log2(.7 * footprint / 22. * float(textureSize(structureMap, 0).y)), 0., 6.)).r, 2.15);
      }
      void gasAt(vec3 p, out float dust, out vec4 glow, out float mottle) {
        vec2 uv = p.xy + offset;
        float fine = noiseAt(uv * .63, .63);
        float cloud = clumpsAt(p + .13 * fine, .15);
        float grain = clumpsAt(p.yzx + .08 * cloud, .045);
        // Sharper maps leave less for the noise to break up, except in the height of a thick disk.
        float coarse = ${thick ? '1.' : 'min(1., 256. / float(textureSize(structureMap, 0).y))'};
        vec2 at = p.xy + .16 * coarse * coarse * vec2(cloud + .5 * grain, fine - .5 * grain);
        float patches = max(0., 1. + coarse * (1.1*fine + 1.7*cloud + 1.5*grain));
        float lanes = panel(at, 2.);
        float young = 1.5 * shares.y * panel(at, 1.) * (.3 + .7*patches);
        // Dense lanes stand out against the thin dust between them.
        // Nuclei shine at 8 µm through star formation and hot dust more than through its amount.
        dust = structure.w * .9 * lanes * sqrt(lanes) * (.3 + .7*patches*patches) * (1. - .85*exp(-1.3*dot(p.xy,p.xy)));
${thick ? `        // Clouds wide enough to survive the long view along the disk ruffle its lane.
        // They are flat, so steps that climb past them from above would make them shimmer.
        vec2 ruffle = vec2(4.5, 3.5) * (1. - smoothstep(.15, .55, climb / vec2(.15, .056)));
        dust *= exp(structure.x * (ruffle.x * clumpsAt(p * vec3(.4, .4, 3.), .45) + ruffle.y * clumpsAt(p.yxz * vec3(.5, .5, 8.), .45)));
` : ''}        glow = vec4(young, .5*lanes*exp(-1.4*length(p.xy)), lanes*(.5 + .5*patches), .5*dust);
        mottle = .22*fine + .26*cloud + .18*grain;
      }
      vec2 starsAt(vec3 p) {
        float old = .75 * shares.x * panel(p.xy, 0.);${thick ? '\n        old *= 1. - structure.x * smoothstep(.45, 1.1, abs(p.z));' : ''}
        float young = .4 * shares.y * panel(p.xy, 1.);
        return vec2(old, old * young / (old + young + 1e-4));
      }
`

// A merging pair's map holds four panels, two by two. The middle .15 of its reach takes .66 of its width (MERGER_ZOOM in
// scripts/author-galaxy-maps.py). Its detail is measured down to about 25 pc, so noise only roughens what is finer.
const mergerFunctions = `
      uniform sampler2D structureMap;
      uniform vec2 shares;
      float panel(vec2 p, vec2 index) {
        vec2 x = p / 11.;
        vec2 away = abs(x);
        if (max(away.x, away.y) >= 1.) return 0.;
        vec2 at = .5 + .5 * sign(x) * (min(away, .15) * 4.4 + max(away - .15, 0.) * .4);
        float slope = max(away.x, away.y) < .15 ? 4.4 : .4;
        float lod = log2(.7 * slope * footprint / 44. * float(textureSize(structureMap, 0).y));
        return 3.4 * pow(textureLod(structureMap, (clamp(at, .005, .995) + index) / 2., clamp(lod, 0., 5.)).r, 2.15);
      }
      void gasAt(vec3 p, out float dust, out vec4 glow, out float mottle) {
        float cloud = clumpsAt(p.yzx, .045);
        float grain = clumpsAt(p, .012);
        vec2 at = p.xy + .006 * vec2(cloud, grain);
        float patches = max(0., 1. + .5*cloud + 1.1*grain);
        float lanes = panel(at, vec2(0., 1.));
        float hydrogen = panel(at, vec2(1.));
        // Newborn stars clear the dust in front of them.
        dust = structure.w * lanes * sqrt(lanes) * (.3 + .7*patches*patches) * (1. - .9*min(1., 1.5*hydrogen));
        glow = vec4(1.5 * shares.y * panel(at, vec2(1., 0.)) * (.5 + .5*patches), .3*lanes, hydrogen * (.4 + .6*patches), .5*dust);
        mottle = .1*cloud + .15*grain;
      }
      vec2 starsAt(vec3 p) {
        float old = .75 * shares.x * panel(p.xy, vec2(0.));
        float young = .4 * shares.y * panel(p.xy, vec2(1., 0.));
        return vec2(old, old * young / (old + young + 1e-4));
      }
`

export function nearbyAppearance(id: string, radius: number, structure: Structure): DiskAppearance {
  const { pitch = 0, scatter = .2, bulge = 0, reach = 1, flat = 1, mixed = 0, bar, dust, burst = 0, jet = false, merger = false, thick = !pitch && !structure.mapped } = structure
  // Ten model units from center to edge lets the disks share two shader programs,
  // even though their physical scales differ by a factor of 20. Spiral disks are
  // thin enough for their dust lanes to hide most of the starlight behind them;
  // dwarf and irregular disks are thick.
  return {
    sizePc: [2.4 * radius, 2.4 * radius, 2.4 * radius], unitPc: radius / 10,
    profiles, volume: true, layers: { radius: 11, gas: thick ? .19 : merger ? .003 : structure.mapped ? .05 : .1, stars: thick ? .58 : merger ? .15 : .3, step: .22, ...(merger && { core: { reach: .5, edge: .06 } }) },
    structureMap: structure.mapped ? mapUrls[`./assets/galaxy-maps/${id}.avif`] : undefined,
    uniforms: {
      structure: { value: new Vector4(structure.mapped ? mixed : pitch, bulge, structure.mapped ? flat : bar, dust) },
      activity: { value: new Vector4(burst, Number(jet), scatter, reach) },
      highEnergy: { value: jet || id === 'messier-82' || id === 'sculptor-galaxy' },
      ...(structure.mapped && { shares: { value: new Vector2(...structure.light ?? [1, 1]) } }),
      offset: { value: new Vector2(id.charCodeAt(0), id.charCodeAt(id.length - 1)) },
    },
    functions: `
      uniform vec4 structure;
      uniform vec4 activity;
      uniform vec2 offset;
      uniform bool highEnergy;
      ${merger ? mergerFunctions : structure.mapped ? mappedFunctions(thick) : `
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
      }`}
    `,
    shader: `
${structure.mapped ? `
      // A flattened bulge is a sphere in a frame stretched along the disk's axis.
      vec3 squash = vec3(1., 1., 1. / structure.z);
      vec3 along = normalize(dir * squash);
      float b = length(eye * squash - along * dot(eye * squash, along));` : `
      float b = length(closest);`}
      float front = smoothstep(-1.,1.,depth);
      float spheroid = structure.y * (exp(-b*.56/activity.w)*(1.-smoothstep(6.,11.,b)) + 1.8*exp(-b*3.4/activity.w));
      if (activity.y > 0.) spheroid += .75 * exp(-b*.45) * (1.-smoothstep(7.,11.,b));
      float old = weights.y * stars.x * (activity.y > 0. ? .15 : 2.6) * max(.05,1.+mottle${structure.mapped ? '*smoothstep(.02,.35,abs(dir.z))' : ''});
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
${merger ? '      // Supernovae and young stars heat gas around the star-forming regions until it shines in X-rays.\n      if (xray) young += .45 * glow.z + .12 * stars.x;\n' : ''}      if (gamma && highEnergy) warm = front * exp(-b*1.35);
      vec3 extinction = (visibleLight ? vec3(.54,.87,1.15) : vec3(.85)) * absorption * 3.2*(1.-exp(-.65*dust));
      vec3 screen = exp(-extinction);
      vec3 center = mix(vec3(${structure.mapped ? '1.,.85,.64' : '1.,.9,.78'}),vec3(${merger ? '1.,.8,.58' : '1.,.62,.38'}),vivid);
      vec3 blue = mix(vec3(${structure.mapped ? '.52,.73,1.' : '.71,.84,1.'}),vec3(.39,.61,1.),vivid);
      // Late-type disks with little bulge are blue-white throughout, as in the plates.
      float late = 1. - smoothstep(.1,.6,structure.y);
      vec3 body = mix(center,blue,min(1.,${merger ? '.35*' : 'mix(.36,.45,late)+.6*'}stars.y/max(1e-5,stars.x)));
      vec3 light = visibleLight ? warm*center + old*body + young*blue : (warm+old)*longColor + young*shortColor;
${structure.mapped ? `
      light *= 1.35;
      // Hydrogen glows pink where young stars and dense gas meet.
      ${merger ? '// The glow levels off and outshines the starlight around it, so its color never burns out to white.\n      if (visibleLight) light *= 1. - .72 * (1. - exp(-1.2 * glow.z));\n      ' : ''}if (visibleLight) light += ${merger ? '(1. - exp(-.7 * glow.z))' : '.5 * min(1.4, young * glow.z)'} * mix(vec3(1.,${merger ? '.3,.5' : '.4,.52'}),vec3(1.,${merger ? '.2,.46' : '.16,.25'}),vivid);` : ''}
      // Wider than the lane's step jitter at grazing angles, which would otherwise flicker.
      float behindCore = ${structure.mapped ? 'smoothstep(-1.2,1.2,depth-lane)' : 'smoothstep(-4.,4.,depth-lane)'};
${structure.mapped ? `      // Along the disk, dust lies among the stars instead of in front of half of them.
      float sideways = ${merger ? '.8' : 'structure.x * (1. - smoothstep(.03, .25, abs(dir.z)))'};
` : ''}      vec3 transmission = mix(vec3(1.),screen,(warm*behindCore+old*${structure.mapped ? 'mix(behind,.95,sideways)+mix(.4,.9,sideways)' : 'behind+.64'}*young)/max(1e-5,warm+old+young));
    `,
  }
}
