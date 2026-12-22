import {
  BackSide, BoxGeometry, Color, CustomBlending, Data3DTexture, LinearFilter, LinearMipmapLinearFilter, LinearMipmapNearestFilter, Mesh, MinEquation, OneFactor,
  OneMinusSrcAlphaFactor, OneMinusSrcColorFactor, ShaderMaterial, Texture, Vector2, Vector3, Vector4, ZeroFactor, type IUniform,
} from 'three'
import type { Star } from './catalog-model'
import { MOLECULAR_CLOUD_BANDS, WAVELENGTH_BANDS, wavelengthBandColor, type WavelengthBandId } from './wavelength-vision'

// Nebulae drawn like the galaxies: each ray gathers light from one fixed volume of simulated gas, instead of blending
// thousands of puffs. scripts/author-nebula-traces.py prepares the images it follows, scripts/author-nebula-gas.py the gas.
interface VolumeFile {
  /** Width of the images. */
  field_arcmin: number
  /** Lifts a nebula that would look too faint. */
  gain?: number
  sources: string[]
  /** Cells along each side, half the width and the center (arcmin; depth 0 if left out), the strongest light and dust, and the steps through it (96 if left out). */
  gas: { size: number; half: number; north: number; east: number; depth?: number; light: number; dust: number; steps?: number
    /** Place (north, longitude, depth) around which the cells are packed more tightly, and the radius where they widen. */
    focus?: [number, number, number, number]
  }
}
/** The cells of the gas, and a picture that scales the dust's glow to the measured warm dust. */
interface NebulaVolume extends VolumeFile { warm: ImageBitmap; cells: Uint8Array<ArrayBuffer> }

const files = import.meta.glob<VolumeFile>('./data/nebula-volumes/*.json', { eager: true, import: 'default' })
const images = import.meta.glob<string>('./data/nebula-volumes/*.webp', { eager: true, query: '?url&no-inline', import: 'default' })
const path = (id: string) => `./data/nebula-volumes/${id}`
/** Each volume takes about 60 MB. Safari on phones closes pages that hold many, so touch devices keep only a few. */
export const MOST_VOLUMES = globalThis.matchMedia?.('(hover: none) and (pointer: coarse)').matches ? 4 : Infinity
const loaded = new Map<string, NebulaVolume>()
const loading = new Map<string, Promise<void>>()

export const hasNebulaVolume = (id: string) => `${path(id)}.json` in files
export const nebulaVolume = (id: string) => loaded.get(id)

// The opening view, as seen from the Sun, fits the nebula: its radius, and its center's offsets toward north and increasing longitude (arcmin).
const frames: Record<string, readonly [number, number, number]> = {
  'lagoon-nebula': [31, 0, 7],
  'trifid-nebula': [9, 2.5, -1.5],
  'omega-nebula': [14, -5.5, 7],
  'carina-nebula': [38, -5, 2],
  'rosette-nebula': [44, -1.2, -12.5],
  'north-america-nebula': [102, 4, -4],
  'california-nebula': [90, -16, -8],
  'heart-nebula': [65, 5.5, 10.6],
  'soul-nebula': [58, 8.0, 17.0],
  'tarantula-nebula': [12.5, -1, 1.5],
  'helix-nebula': [7, 0.1, 0.3],
  'orion-nebula': [15.5, -2.3, 0.6],
  'lambda-orionis-nebula': [225, 30, 40],
  'pleiades-nebula': [40, -2, -3],
  'barnards-loop': [460, 65, 0],
  'cygnus-x': [165, 0, 5],
  'sh-2-27': [330, 5, 5],
  'spica-nebula': [480, -10, 0],
  'sh-2-7': [165, 5, 25],
  'sh-2-1': [95, 18, -12],
  'abell-35': [9, 0, 1],
  'dumbbell-nebula': [4.5, 0, 0],
  'iris-nebula': [7.5, 0, 0],
  'witch-head-nebula': [135, 10, 25],
  'messier-78': [9.5, 0, 0],
  'running-man-nebula': [9, 0, 0],
  'veil-nebula': [92, 5, 12],
  'ic-63': [7.5, 3, 3.5],
  'ic-59': [14, 2.5, 1.5],
  'sh-2-174': [12, -1, 4],
  'flaming-star-nebula': [50, -13, -8],
  'sh-2-9': [56, -4, -8],
  'sh-2-277': [33, -21, 5],
  'eagle-nebula': [16, -1, -1],
}

export const LOOP_ID = 'barnards-loop'

/** Radius of a nebula's opening view and its center in local line-of-sight, north and east offsets, in pc. */
export function nebulaFrame(star: Star) {
  const [radius, north, east] = frames[star.id]!.map((arcmin) => star.nebula!.distance_pc * Math.tan(arcmin / 60 * Math.PI / 180))
  return { radius: radius!, center: new Vector3(0, north, -east!) }
}

/** Distance of the opening view in frame radii, on the map and the card. The gas widens with depth as seen from there, as it was simulated. */
export const VIEW_DISTANCE = 4.3

// Clusters that lie beside the nebula's catalogued center: NGC 2244, HD 164492, NGC 6530, Trumpler 14 and 16, NGC 6618,
// R136, the young stars in LDN 935, Cygnus OB2, NGC 2024 and NGC 6611 (offsets toward north and increasing longitude, arcmin).
const CLUSTER_OFFSETS: Record<string, readonly [number, number]> = {
  'rosette-nebula': [-2.9, -11.4], 'trifid-nebula': [2, -5.2], 'lagoon-nebula': [-6, 5], 'carina-nebula': [2, -5],
  'omega-nebula': [-0.5, 3.5], 'tarantula-nebula': [0.7, 0.8], 'north-america-nebula': [5, -35],
  'cygnus-x': [-12, 43], 'sh-2-277': [-8.3, -5.9], 'eagle-nebula': [1.6, -1.5],
}
/** Passing or widely scattered stars light these, not a cluster of their own (what the card says about their X-rays); the Pleiades are in the catalog. */
const clusterless: Record<string, string> = {
  'california-nebula': 'Xi Persei lights this gas from outside. It has no young cluster of its own to shine in X-rays.',
  [LOOP_ID]: 'The stars of Orion that light this shell are drawn on their own. It has no young cluster to shine in X-rays.',
  'sh-2-27': 'The runaway star Zeta Ophiuchi lights this gas and is drawn on its own. It has no young cluster to shine in X-rays.',
  'spica-nebula': 'Spica lights this gas and is drawn on its own. It has no young cluster to shine in X-rays.',
  'sh-2-7': 'Delta Scorpii lights this gas and is drawn on its own. It has no young cluster to shine in X-rays.',
  'sh-2-1': 'Pi Scorpii lights this gas and is drawn on its own. It has no young cluster to shine in X-rays.',
  'sh-2-9': 'Sigma Scorpii lights this gas and is drawn on its own. It has no young cluster to shine in X-rays.',
  'ic-63': 'Gamma Cassiopeiae lights this gas and is drawn on its own. It has no young cluster to shine in X-rays.',
  'flaming-star-nebula': 'The runaway star AE Aurigae lights this gas and is drawn on its own. It has no young cluster to shine in X-rays.',
  'sh-2-174': 'A single hot white dwarf lights this gas. It has no young cluster to shine in X-rays.',
  'abell-35': 'A single hot white dwarf lights this gas. It has no young cluster to shine in X-rays.',
}
export const hasCluster = (star: Star) => star.type === 'hii_region' && !(star.id in clusterless)

/** Offsets of a nebula's young cluster toward north and increasing longitude, in pc, if it lies beside the center. */
export function clusterOffset(star: Star): [number, number] | undefined {
  const [north, east] = (CLUSTER_OFFSETS[star.id] ?? []).map((arcmin) => star.nebula!.distance_pc * Math.tan(arcmin / 60 * Math.PI / 180))
  return north === undefined ? undefined : [north, east!]
}

async function download(id: string, kind: 'warm' | 'gas' | 'smoke'): Promise<Blob> {
  const response = await fetch(images[`${path(id)}.${kind}.webp`]!)
  if (!response.ok) throw new Error(`Could not load a nebula picture (${response.status}).`)
  return response.blob()
}

// Brightnesses are data, so no color profile may change them.
const decode = (picture: Blob) => createImageBitmap(picture, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })

let unpacking: Promise<unknown> = Promise.resolve()

/** Light and, in alpha, dust of every cell, from pictures that hold the slices of the depth side by side. */
async function gasCells(id: string, size: number): Promise<Uint8Array<ArrayBuffer>> {
  const [light, dust] = await Promise.all([download(id, 'gas'), download(id, 'smoke')])
  // One nebula after the other: unpacked together, the first would be ready only with the last, and all decoded pictures would fill the memory.
  const cells = unpacking.then(() => unpack([[light, [0, 1, 2]], [dust, [3]]], size))
  unpacking = cells.catch(() => {})
  return cells
}

async function unpack(pictures: readonly (readonly [Blob, readonly number[]])[], size: number): Promise<Uint8Array<ArrayBuffer>> {
  const cells = new Uint8Array(4 * size ** 3)
  for (const [picture, channels] of pictures) {
    const slices = await decode(picture)
    const canvas = document.createElement('canvas')
    canvas.width = slices.width
    canvas.height = size
    const context = canvas.getContext('2d', { willReadFrequently: true })!
    const columns = slices.width / size
    for (let first = 0; first < size; first += columns) {
      context.drawImage(slices, 0, first / columns * size, slices.width, size, 0, 0, slices.width, size)
      const { data } = context.getImageData(0, 0, slices.width, size)
      // Let frames through between the rows.
      await new Promise((resolve) => setTimeout(resolve))
      for (let depth = 0; depth < columns; depth++) for (let row = 0; row < size; row++) {
        let from = 4 * (row * slices.width + depth * size)
        let to = 4 * ((first + depth) * size + row) * size
        for (let column = 0; column < size; column++, from += 4, to += 4) for (const channel of channels) cells[to + channel] = data[from + channel % 3]!
      }
    }
    slices.close()
  }
  return cells
}

/** Loads a nebula's pictures once. A failed download can be retried. */
export function loadNebulaVolume(id: string): Promise<void> {
  let request = loading.get(id)
  if (!request) {
    const file = files[`${path(id)}.json`]!
    request = Promise.all([download(id, 'warm').then(decode), gasCells(id, file.gas.size)]).then(([warm, cells]) => {
      loaded.set(id, { ...file, warm, cells })
      if (loaded.size <= MOST_VOLUMES) return
      const [oldest] = loaded.keys()
      loaded.delete(oldest!)
      loading.delete(oldest!)
    })
    request.catch(() => loading.delete(id))
    loading.set(id, request)
  }
  return request
}

// Blended like NASA's multi-wavelength composites: X-rays violet, the visible gas in its own colors, warm dust orange.
const compositeColors: Partial<Record<WavelengthBandId, number>> = {
  'x-ray': 0x2c2499, ultraviolet: 0x050a14, 'near-infrared': 0x34220a, 'far-infrared': 0xffa650, radio: 0x080404,
}

const notes: Partial<Record<WavelengthBandId, string>> = {
  ultraviolet: 'Estimated from the visible gas. Dust blocks more ultraviolet light.',
  'near-infrared': 'Dust turns nearly transparent and the hidden gas shows through. Estimated from the gas and 12 μm images.',
  'far-infrared': 'Glowing dust. Its pattern comes from the WISE map at 12 μm.',
  radio: 'Ionized gas shines through the dust. Estimated from the visible gas.',
  'x-ray': 'Hot gas and young stars. Their positions are illustrative.',
}

/** Shocked gas, whose bands shine for other reasons than a nebula lit by stars. */
const remnantNotes: Partial<Record<WavelengthBandId, string>> = {
  'x-ray': 'Hot gas behind the blast wave. Estimated from the visible shell.',
  ultraviolet: 'Shocked gas. Estimated from the visible shell.',
  visible: 'Simulated sheets of shocked gas, which look like threads where seen edge on. Where they shine follows real images.',
  'near-infrared': 'Shocked gas, much fainter than in visible light. Estimated from the visible shell.',
  radio: 'Fast electrons spiraling in magnetic fields. Estimated from the visible shell.',
}

/** What the card says about a band of a simulated nebula. */
export function volumeNote(star: Star, band: WavelengthBandId): string | undefined {
  if (star.id === 'cygnus-x' && band === 'visible') return 'Simulated gas as it would look without the dust of the Cygnus Rift in front. Its broad light follows a radio map. Threads and depth are illustrative.'
  if (star.id === 'cygnus-x' && band === 'radio') return 'Ionized gas shines through the dust. Its broad pattern comes from the Planck map at 70 GHz.'
  if (star.type === 'supernova_remnant') return remnantNotes[band] ?? notes[band]
  if (star.id === 'witch-head-nebula' && band === 'visible') return 'Simulated dust in the blue of Rigel’s scattered light. Its shape follows the WISE map at 12 μm. Threads and depth are illustrative.'
  if (band === 'visible') return `Simulated ${star.type === 'reflection_nebula' ? 'dust' : 'gas'} whose broad light and colors follow real images. Threads and depth are illustrative.`
  if (star.type === 'reflection_nebula' && (band === 'radio' || band === 'x-ray')) return `This cool dust only reflects starlight. It hardly shines in ${band === 'radio' ? 'radio waves' : 'X-rays'}.`
  if (band === 'x-ray' && star.type === 'planetary_nebula') return 'X-rays come from the hot white dwarf at the center.'
  if (band === 'x-ray' && star.id in clusterless) return clusterless[star.id]
  if (star.id === 'spica-nebula' && band === 'near-infrared') return 'Dust turns nearly transparent and the hidden gas shows through. Estimated from the gas.'
  if (star.id === 'spica-nebula' && band === 'far-infrared') return 'Glowing dust. Its pattern comes from the Planck map at 857 GHz.'
  return notes[band]
}

/** How strongly a band shows the gas, warm dust, and the hot core. */
const BANDS: Partial<Record<WavelengthBandId, readonly [number, number, number]>> = {
  'x-ray': [0, 0, 1], 'near-infrared': [0.5, 0.6, 0], 'far-infrared': [0, 1.3, 0],
}

const volumeColors = () => ({
  /** Share of the gas in its own colors. */
  photo: { value: 1 },
  /** Whether the band shows the gas and the warm dust at all. */
  lit: { value: true }, dusty: { value: false },
  gasShort: { value: new Color(0) }, gasLong: { value: new Color(0) }, warmColor: { value: new Color(0) }, coreColor: { value: new Color(0) },
})

function setVolumeBand(colors: ReturnType<typeof volumeColors>, remnant: boolean, view: WavelengthBandId | 'composite', telescope?: boolean): void {
  const { photo, lit, dusty, gasShort, gasLong, warmColor, coreColor } = colors
  photo.value = view === 'visible' || view === 'composite' ? 1 : 0
  for (const color of [gasShort, gasLong, warmColor, coreColor]) color.value.set(0)
  for (const { id } of WAVELENGTH_BANDS) {
    if (id === 'visible' || (view !== 'composite' && view !== id)) continue
    // A blast wave heats its own shell.
    const [gas, warm, core] = remnant && id === 'x-ray' ? [0.8, 0, 1] : BANDS[id] ?? [1, 0, 0]
    const short = view === 'composite' ? new Color(compositeColors[id] ?? 0) : wavelengthBandColor(id, 0, new Color(), telescope)
    const long = view === 'composite' ? short : wavelengthBandColor(id, 1, new Color(), telescope)
    gasShort.value.add(short.clone().multiplyScalar(gas))
    gasLong.value.add(long.clone().multiplyScalar(gas))
    warmColor.value.add(short.clone().lerp(long, 0.5).multiplyScalar(warm))
    coreColor.value.add(short.clone().multiplyScalar(core))
  }
  lit.value = photo.value + gasShort.value.r + gasShort.value.g + gasShort.value.b > 0
  dusty.value = warmColor.value.r + warmColor.value.g + warmColor.value.b > 0
}

// Local coordinates are depth, north and west in units of the largest semi-axis.
const marchShader = `
      uniform sampler2D warmMap;
      uniform sampler3D gasMap;
      uniform vec4 core;
      uniform vec4 gasBox; // center (north, west), half the width, cells along it
      uniform float gasDepth; // of its center
      uniform vec2 gasPeak; // strongest light and dust
      uniform float widening, absorption, exposure, photo;
      uniform bool lit, dusty;
      uniform vec3 gasShort, gasLong, warmColor, coreColor;
      varying vec3 eye, ray, viewAxis;
      #ifdef FOCUS
        uniform vec4 focus; // place in the box and radius
        uniform vec3 focusStart, focusSpan;
      #endif

      // The hot white dwarf, with a soft halo that keeps it visible at any size, or the hot gas that fills a cavity.
      float starAt(float miss) {
        return core.w > 0. ? .35 * exp(-miss / (core.w * core.w)) : 1.5 * exp(-miss / 4e-4) + .18 * exp(-miss / 5e-3);
      }

      /**
       * Optical depth of the gas in rgb and of the warm dust along the view ray; at: the distance where the light begins. Every cell
       * glows and dims what lies behind it. The view changes nothing but the way through it.
       */
      vec4 march(out float at, out float star, out vec3 through) {
        vec3 dir = normalize(ray);
        vec3 miss = eye - core.xyz;
        miss -= dir * dot(miss, dir);
        star = starAt(dot(miss, miss));
        at = 1e3;
        through = vec3(1.);
        vec3 center = vec3(gasDepth, gasBox.xy), e = (eye - center) / gasBox.z;
        float along = -dot(e, dir), chord = 1.1 - dot(e, e) + along * along;
        if (chord <= 0. || along + sqrt(chord) <= 0.) return vec4(0.);
        chord = sqrt(chord);
        float from = max(0., along - chord), to = along + chord;
        float count = ceil((to - from) * float(STEPS) * .5), size = (to - from) / count;
        // Steps stagger between pixels, or they would show as contours.
        float stagger = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))), s = from + size * stagger;
        float pixel = length(fwidth(dir));
        vec4 light = vec4(0.);
        #ifdef FOCUS
          float even = size;
          s = from;
        #endif
        for (int i = 0; i < MOST_STEPS; i++) {
          if (s > to || through.g < .015) break;
          vec3 p = e + dir * s;
          // The gas widens with depth, as it was simulated.
          p.yz /= 1. + widening * (gasDepth + gasBox.z * p.x);
          #ifdef FOCUS
            // Equal steps across the cells: short ones where they are packed.
            vec3 aside = (p - focus.xyz) / focus.w, packing = 2. / (focusSpan * focus.w * sqrt(1. + aside * aside));
            size = even / length(dir * packing);
            if (i == 0) { s += size * stagger; continue; }
            vec4 cell = textureLod(gasMap, ((asinh(aside) - focusStart) / focusSpan).zyx, log2(max(FINEST, s * pixel * gasBox.w * max(packing.x, max(packing.y, packing.z)))));
          #else
            vec4 cell = textureLod(gasMap, .5 + .5 * p.zyx, log2(max(FINEST, s * pixel * gasBox.w)));
          #endif
          cell *= cell;
          float dust = cell.a * gasPeak.y * size;
          #ifndef DUST
            #ifdef FOCUS
              cell.rgb *= size / even;
            #endif
            if (lit) light.rgb += through * cell.rgb;
            if (dusty) {
              float steer = textureLod(warmMap, .5 + .5 * vec2(p.z, -p.y), 0.).r;
              light.a += dust * 4. * steer * steer;
            }
          #endif
          through *= exp(-absorption * dust * vec3(.62, .85, 1.15));
          // Gathered light is as smooth as the gas; single cells would make this depth flicker between pixels.
          if (at > 1e2 && max(light.r, max(light.g, light.b)) * gasPeak.x * EVEN > .02) at = s * gasBox.z;
          s += size;
        }
        #ifdef FOCUS
          size = even;
        #endif
        light.rgb *= gasPeak.x * size;
        return light;
      }
      /** Optical depth in the band's colors. */
      vec3 gasColumn(out float at, out float open) {
        float star;
        vec3 through;
        vec4 light = march(at, star, through);
        open = through.g;
        float brightest = max(light.r, max(light.g, light.b));
        return exposure * (light.rgb * photo + mix(gasLong, gasShort, smoothstep(.1, 1.2, brightest)) * brightest + warmColor * light.a + coreColor * star);
      }
`

const vertexShader = `
      varying vec3 eye, ray, viewAxis;
      void main() {
        // The model matrix holds a rotation and one scale.
        mat3 turn = mat3(modelViewMatrix);
        eye = -(modelViewMatrix[3].xyz * turn) / dot(turn[0], turn[0]);
        ray = position - eye;
        viewAxis = vec3(0., 0., -1.) * turn;
        vec4 at = modelViewMatrix * vec4(position, 1.);
        gl_Position = projectionMatrix * at;
        #ifdef CARD
          // The card's camera is orthographic, with nearer gas drawn larger.
          gl_Position.w = -at.z / length(cameraPosition);
          gl_Position.z = 0.;
        #endif
      }
`

/** Uniforms that find the packed cells of a focused volume; scripts/author-nebula-gas.py spaces them the same way. */
function packing({ half, north, east, depth = 0 }: VolumeFile['gas'], [toNorth, toEast, toDepth, radius]: [number, number, number, number]) {
  const at = new Vector3(toDepth - depth, toNorth - north, east - toEast).divideScalar(half)
  const [low, high] = [-1, 1].map((end) => new Vector3(...at.toArray().map((place) => Math.asinh((end - place) * half / radius)) as [number, number, number])) as [Vector3, Vector3]
  return { focus: { value: new Vector4(at.x, at.y, at.z, radius / half) }, focusStart: { value: low }, focusSpan: { value: high.sub(low) } }
}

/** A ray across packed cells takes more steps, as it bends through them. */
const marchSteps = (steps: number, focused: boolean) => ({ STEPS: steps, MOST_STEPS: focused ? 2 * steps : steps + 8, EVEN: focused ? 'even' : 'size', ...(focused && { FOCUS: '' }) })

/** A nebula's box, whose rays gather its light; the map and the card write that light differently. */
function volumeMesh(star: Star, extra: Record<string, IUniform>, output: string, card: boolean) {
  const { gas, gain = 1, field_arcmin, warm, cells } = loaded.get(star.id)!
  // Lengths are in units of the largest semi-axis.
  const axis = Math.max(...star.nebula!.shape.semi_axes_pc)
  const arcmin = star.nebula!.distance_pc * Math.PI / 10800 / axis
  // The gas lies beside the center of the images.
  const extent = 2.5 * Math.tan(field_arcmin / 120 * Math.PI / 180) * star.nebula!.distance_pc / axis
  const warmMap = new Texture(warm)
  warmMap.flipY = false
  warmMap.minFilter = LinearMipmapLinearFilter
  warmMap.needsUpdate = true
  const gasMap = new Data3DTexture(cells, gas.size, gas.size, gas.size)
  gasMap.magFilter = LinearFilter
  // Blending two mip levels would double the cost of every step.
  gasMap.minFilter = LinearMipmapNearestFilter
  gasMap.generateMipmaps = true
  gasMap.needsUpdate = true
  const colors = volumeColors()
  const { radius, center } = nebulaFrame(star)
  // Hot gas around the young stars, or inside a remnant.
  const [north, east] = clusterOffset(star) ?? [center.y, -center.z]
  const core = star.type === 'planetary_nebula' ? new Vector4(0, 0, 0, 0) : hasCluster(star) || star.type === 'supernova_remnant' ? new Vector4(0, north / axis, -east / axis, (hasCluster(star) ? 0.4 : 0.6) * radius / axis) : new Vector4(0, 1e3, 0, 1)
  const packed = gas.focus && packing(gas, gas.focus)
  const exposure = { value: gain }
  const absorption = { value: 1 }
  const mesh = new Mesh(new BoxGeometry(extent, extent, extent), new ShaderMaterial({
    uniforms: {
      ...extra, ...colors, exposure, absorption, core: { value: core }, widening: { value: axis / (VIEW_DISTANCE * radius) },
      warmMap: { value: warmMap }, gasMap: { value: gasMap }, gasDepth: { value: (gas.depth ?? 0) * arcmin }, gasPeak: { value: new Vector2(gas.light, gas.dust) },
      gasBox: { value: new Vector4(gas.north, -gas.east, gas.half).multiplyScalar(arcmin).setW(gas.size / 2) }, ...packed,
    },
    defines: { ...marchSteps(gas.steps ?? 96, !!packed), FINEST: '1.', ...(card && { CARD: '' }) },
    vertexShader, fragmentShader: marchShader + output,
    // Back faces bound the rays from inside the gas as well.
    side: BackSide, transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
    blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcColorFactor,
    // The map's targets keep the nearest depth in alpha.
    ...(card ? { blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor } : { blendSrcAlpha: OneFactor, blendDstAlpha: OneMinusSrcAlphaFactor, blendEquationAlpha: MinEquation }),
  }))
  mesh.frustumCulled = false
  return {
    mesh,
    setExposure(value: number) { exposure.value = value * gain },
    /** `telescope` colors a band as its telescope's images do; the default follows the app's setting. */
    setBand(view: WavelengthBandId | 'composite', telescope?: boolean) {
      setVolumeBand(colors, star.type === 'supernova_remnant', view, telescope)
      absorption.value = MOLECULAR_CLOUD_BANDS[view === 'composite' ? 'visible' : view].absorption
    },
    dispose() {
      warmMap.dispose()
      gasMap.dispose()
      mesh.geometry.dispose()
      mesh.material.dispose()
    },
  }
}
export type VolumeMesh = ReturnType<typeof volumeMesh>

/** A volume's dust alone, in fewer and coarser steps. Drawn before its light, it dims the nebulae behind it. */
function dustMesh({ mesh }: VolumeMesh): Mesh<BoxGeometry, ShaderMaterial> {
  const { uniforms } = mesh.material
  const dust = new Mesh(mesh.geometry, new ShaderMaterial({
    uniforms, defines: { ...marchSteps(48, 'focus' in uniforms), FINEST: '2.', DUST: '' },
    vertexShader, fragmentShader: `${marchShader}
      layout(location = 1) out vec4 distantLight;
      layout(location = 2) out vec4 highlights;
      void main() {
        float at, star;
        vec3 through;
        march(at, star, through);
        // Zero alpha keeps the depths.
        gl_FragColor = distantLight = highlights = vec4(1. - through, 0.);
      }
`,
    side: BackSide, transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
    blending: CustomBlending, blendSrc: ZeroFactor, blendDst: OneMinusSrcColorFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
  }))
  dust.frustumCulled = dust.matrixAutoUpdate = dust.visible = false
  return dust
}

/** The volume in the nebula layer's half-resolution targets. `alphaScale` and `resolveGas` are the layer's uniforms. */
export function createMapVolume(
  star: Star, { center, lineOfSight, major }: { center: Vector3; lineOfSight: Vector3; major: Vector3 },
  shared: { alphaScale: IUniform; resolveGas: IUniform }, depthRange: number, depthScale: number,
): VolumeMesh & { dust?: Mesh } {
  const axis = Math.max(...star.nebula!.shape.semi_axes_pc)
  const volume = volumeMesh(star, { ...shared, unitPc: { value: axis } }, `
      layout(location = 1) out vec4 distantLight;
      layout(location = 2) out vec4 highlights;
      uniform float alphaScale, unitPc;
      uniform bool resolveGas;
      void main() {
        float at, open;
        vec3 optical = alphaScale * gasColumn(at, open);
        // The composite shows resolved gas at about half its depth, which keeps highlights from burning out.
        if (resolveGas) optical *= 1.9;
        float brightest = max(optical.r, max(optical.g, optical.b));
        // Distances along the ray become depths along the camera's axis.
        float depth = at * unitPc * dot(normalize(ray), normalize(viewAxis)) / ${depthRange.toFixed(1)};
        gl_FragColor = vec4(1. - exp(-optical * (resolveGas ? 1. / ${depthScale.toFixed(1)} : 1.)), brightest > .002 ? depth : 1.);
        distantLight = vec4(0., 0., 0., 1.);
        highlights = vec4(smoothstep(0., .12, brightest), 0., 0., open); // Lanes also hide what lies behind the nebula.
        // The composite takes the Loop's share back out where denser gas outshines it.
        ${star.id === LOOP_ID ? 'highlights.rgb = resolveGas ? vec3(0., gl_FragColor.rb) : vec3(0.);' : ''}
      }
`, false)
  volume.mesh.matrixAutoUpdate = false
  volume.mesh.matrix.makeBasis(lineOfSight, major, lineOfSight.clone().cross(major)).scale(new Vector3(axis, axis, axis)).setPosition(center)
  // Barnard's Loop and shocked gas hold too little dust to hide anything.
  if (star.id === LOOP_ID || star.type === 'supernova_remnant') return volume
  const dust = dustMesh(volume)
  dust.matrix.copy(volume.mesh.matrix)
  return { ...volume, dust, dispose() { volume.dispose(); dust.material.dispose() } }
}

/** The volume in the extent card's scene, in pc around the nebula's center. */
export function createCardVolume(star: Star): VolumeMesh {
  const volume = volumeMesh(star, {}, `
      void main() {
        float at, open;
        gl_FragColor = vec4(1. - exp(-gasColumn(at, open)), 1.);
      }
`, true)
  volume.mesh.scale.setScalar(Math.max(...star.nebula!.shape.semi_axes_pc))
  return volume
}
