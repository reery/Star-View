import {
  BackSide, BoxGeometry, Camera, Color, CustomBlending, LinearFilter, LinearMipmapLinearFilter, LinearMipmapNearestFilter, Mesh, MinEquation, NearestFilter,
  OneFactor, OneMinusSrcAlphaFactor, OneMinusSrcColorFactor, PlaneGeometry, ShaderMaterial, Texture, Vector2, Vector3, Vector4, WebGL3DRenderTarget, ZeroFactor,
  type IUniform, type WebGLRenderer,
} from 'three'
import far from './data/nebula-far/far.json'
import farRedUrl from './data/nebula-far/red.webp?url&no-inline'
import farGreenUrl from './data/nebula-far/green.webp?url&no-inline'
import farBlueUrl from './data/nebula-far/blue.webp?url&no-inline'
import farSmokeUrl from './data/nebula-far/smoke.webp?url&no-inline'
import farWarmUrl from './data/nebula-far/warm.webp?url&no-inline'
import type { Star } from './catalog-model'
import { endHdTrial, passHdTrial, startHdTrial } from './hd-guard'
import { HOMUNCULUS_ID, homunculusNotes } from './homunculus-nebula'
import type { CutPicture, PictureToCut } from './nebula-picture.worker'
import { startWorker } from './worker-scripts'
import { nebulaReferenceInBand, MOLECULAR_CLOUD_BANDS, WAVELENGTH_BANDS, wavelengthBandColor, type WavelengthBandId } from './wavelength-vision'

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
    /** The largest factor in the picture that turns its natural colors into invented ones. */
    invented?: number
    /** First and last cells of the part that holds gas, along depth, north and west. Only these are kept in memory and looked through. */
    box: [Span, Span, Span]
    /** Optical depth of the brighter parts seen from the Sun, for comparing nebulae. */
    shine: number
  }
}
type Span = [number, number]

const files = import.meta.glob<VolumeFile>('./data/nebula-volumes/*.json', { eager: true, import: 'default' })
const images = import.meta.glob<string>('./data/nebula-volumes/*.webp', { eager: true, query: '?url&no-inline', import: 'default' })
const path = (id: string) => `./data/nebula-volumes/${id}`

/** How bright a nebula's gas is before the map's exposure. */
export function storedShine(id: string): number {
  const { gain = 1, gas } = files[`${path(id)}.json`]!
  return gain * gas.shine
}

/** Safari on phones closes pages that take too much memory. */
const TOUCH = !!globalThis.matchMedia?.('(hover: none) and (pointer: coarse)').matches
// Finer cells of a few famous nebulae, for the card's HD button and the map; fewer of them on touch devices.
const hdFiles = import.meta.glob<VolumeFile['gas']>('./data/nebula-hd/*.json', { eager: true, import: 'default' })
const hdImages = import.meta.glob<string>('./data/nebula-hd/*.webp', { eager: true, query: '?url&no-inline', import: 'default' })
const hdPath = (id: string) => `./data/nebula-hd/${id}${TOUCH ? '-touch' : ''}`

/** How many of a nebula's usual cells each cell spans, along each side: all of them, half as many, or the finer ones. */
export const HD = 0.5
type Coarser = typeof HD | 1 | 2
export const hasHdVolume = (id: string) => `${hdPath(id)}.json` in hdFiles
const gasFile = (id: string, hd: boolean) => hd ? hdFiles[`${hdPath(id)}.json`]! : files[`${path(id)}.json`]!.gas

export const hasNebulaVolume = (id: string) => `${path(id)}.json` in files

const SN_1987A_ID = 'sn-1987a'
const CRAB_ID = 'crab-nebula'
const DOLPHIN_ID = 'dolphin-head-nebula'

// The opening view, as seen from the Sun, fits the nebula: its radius, and its center's offsets toward north and increasing longitude (arcmin).
const frames: Record<string, readonly [number, number, number]> = {
  'lagoon-nebula': [31, 0, 7],
  'trifid-nebula': [9, 2.5, -1.5],
  'omega-nebula': [14, -1.6, 1.16],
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
  'gum-nebula': [1050, 0, 0],
  'cygnus-x': [165, 0, 5],
  'sadr-region': [88, -14, -2],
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
  'crescent-nebula': [10, -0.3, -0.4],
  'thors-helmet': [8.5, -1, 0],
  'ic-443': [31, -2, 2],
  'simeis-147': [100, 4, 4],
  'cta-1': [72, 9, 3],
  'ic-4604': [52, 4, 2],
  'ic-4606': [68, 20, 22],
  'ring-nebula': [0.95, 0, 0],
  'cats-eye-nebula': [0.42, 0, 0],
  'sh-2-126': [175, 5, 15],
  'sh-2-64': [21, -2, 0],
  w51: [33, 3, -4],
  'rcw-49': [15.5, 0.5, 1],
  'sh-2-106': [1.6, 0, -0.1],
  'southern-crab-nebula': [0.78, 0, 0],
  'sher-25-nebula': [0.42, 0, 0],
  [HOMUNCULUS_ID]: [0.21, 0, 0],
  'm1-67': [1.05, 0, 0],
  'pistol-nebula': [0.39, 0.02, 0.06],
  w49a: [4.6, 0, 0],
  'hinds-variable-nebula': [7.8, 0, 1],
  'ic-4592': [72, 6, 8],
  'ic-4591': [10, 0, 0],
  'ic-4812': [10.5, 1, -0.5],
  'ngc-6726': [7, 0.2, 0.6],
  'ic-4605': [16, 4, -10],
  'ic-4601': [16, 3.5, 2],
  'ic-4603': [17, 4, -7.5],
  'vdb-27': [2.7, 0.8, -0.8],
  'vdb-111': [8, 0, 0],
  'vdb-127': [44, -4, 2],
  'ic-1287': [17, 7, -4],
  'medusa-nebula': [7.2, -0.2, -1.1],
  'butterfly-nebula': [2.2, 0.6, -0.1],
  'ant-nebula': [0.8, 0, 0],
  'ngc-2392': [0.42, 0, 0],
  'cassiopeia-a': [2.1, -0.04, 0.12],
  [CRAB_ID]: [3.1, 0, 0],
  'ngc-1333': [8, 3.6, -1.9],
  'ngc-2023': [4.6, 0, -0.2],
  'ngc-2071': [6, 0.1, 0.2],
  'twin-jet-nebula': [0.45, 0, 0],
  'hourglass-nebula': [0.155, 0, 0],
  'egg-nebula': [0.5, 0, 0.03],
  'red-rectangle-nebula': [0.2, 0, 0],
  'calabash-nebula': [0.45, -0.1, 0.08],
  'stingray-nebula': [0.0385, 0, 0],
  'toby-jug-nebula': [2.5, 0, 0],
  'ic-348': [8, -0.4, 1.3],
  'tychos-supernova-remnant': [4.7, -0.5, 0],
  'keplers-supernova-remnant': [2.3, -0.26, -0.16],
  'sn-1006': [17, -1, 0.5],
  [SN_1987A_ID]: [0.0435, 0, 0],
  'puppis-a': [27, -1, 1],
  'vela-supernova-remnant': [285, 10, -25],
  w44: [17.5, 0, 0],
  'gamma-cygni-remnant': [33, -2, 0],
  w28: [25, 1, 1],
  'rcw-103': [5.6, -0.6, -0.1],
  w50: [68, -2, 2],
  '3c-58': [5.3, 0.4, 0],
  'rcw-86': [24, 2, -1],
  'rx-j1713-3946': [34, 0, 0],
  hoinga: [145, 20, 4],
  'monogem-ring': [790, -140, 60],
  'g1-9p0-3': [1.1, -0.12, -0.03],
  'msh-15-52': [9, 1.4, 0.3],
  'pa-30': [1.65, 0, 0],
  'v838-monocerotis-light-echo': [1.08, 0.1, 0],
  'wr-104-pinwheel': [0.006, 0, 0],
  'ngc-1360': [4, 0, 0],
  'vdb-152': [10, 4, 4],
  'vdb-141': [8, 0.8, 1.6],
  'abell-31': [8.6, -0.2, 0],
  'abell-7': [7.8, 0.2, 0],
  'sh-2-216': [62, -10, -5],
  'mwp-1': [7.8, 0, 0.3],
  'sh-2-68': [7.2, 0, 3],
  'abell-36': [4.1, 0, 0],
  'puwe-1': [11.4, 0, 0],
  'wede-1': [10, -1, 0.2],
  'pfp-1': [10.4, 0, 0],
  'iswe-1': [7.7, 1.2, -1.8],
  'lotr-5': [6.6, 0, 0],
  'tk-1': [21, -1.4, -2.3],
  'cone-nebula': [23, -1, 0],
  'elephants-trunk-nebula': [84, 0, 10],
  'bubble-nebula': [6, -0.5, -0.5],
  'cats-paw-nebula': [16.5, -1, -5],
  'lobster-nebula': [36, -3, 2],
  'ngc-3603-nebula': [10.6, 1.2, 0.8],
  'southern-ring-nebula': [0.82, 0, 0],
  'owl-nebula': [1.8, 0, 0],
  'little-dumbbell-nebula': [1.85, 0, 0],
  'saturn-nebula': [0.46, 0, 0],
  'pacman-nebula': [20, 3, 2],
  'wizard-nebula': [17, 2, -3.5],
  'monkey-head-nebula': [22, 3, -2],
  'tadpole-nebula': [23.5, 2, -1],
  'running-chicken-nebula': [38, -4, 6],
  'seagull-nebula': [82, 14, -10],
  'cocoon-nebula': [6.4, 0.8, 0.8],
  'cave-nebula': [23.5, -5, 0],
  'skull-nebula': [2.4, 0, 0.25],
  'ngc-1491': [13.5, 1.5, 1.5],
  'ngc-3324': [12.5, 0.5, 3],
  'ngc-3576': [13, 2.5, -1],
  'ngc-6188': [38, -2, 0],
  'ngc-7822': [90, 8, 6],
  [DOLPHIN_ID]: [25, 2.5, -1],
  'g292-0p1-8': [5.3, -0.2, -0.3],
  'ic-432': [7, -0.8, 1.6],
  'ic-435': [5, -0.3, 0],
  'ic-426': [5.4, 0.3, 1.6],
  'vdb-1': [3.9, -0.5, -0.3],
  'vdb-16': [7.2, -0.8, -1.6],
  'vdb-24': [4.4, -1, -0.4],
  'vdb-31': [5.6, 0.3, 0.2],
  'vdb-37': [9.4, 1, -0.7],
  'vdb-149': [4.6, 0, 0.2],
  'vdb-150': [9.6, -1.6, -0.3],
  'lbn-472': [17, 7, -3.5],
  'vdb-50': [4, 0.3, 0.7],
  'vdb-38': [13, -1.5, 0.5],
  'vdb-49': [14.5, 0, -4],
  'vdb-26': [6, 0.4, 0],
  'vdb-29': [6.6, -2.6, -0.6],
  'vdb-42': [4.8, -0.8, -1],
  'ic-420': [5.5, -1.3, -1.6],
  'ced-184': [5.6, 0.8, 0.2],
  'vdb-4': [6.3, -1.2, 0.4],
  'vdb-7': [4, -0.2, 0.5],
  'vdb-9': [6.4, -1.6, 0.7],
  'vdb-18': [11.9, -1.6, 0.4],
  'vdb-25': [6.5, 0, -0.6],
  'vdb-101': [7.9, -0.6, 0.6],
  'vdb-109': [21, 2, 0.5],
  'vdb-129': [45, -30, 14],
  'vdb-134': [14.1, 0.5, 1],
  'vdb-156': [70, 20, 4],
  'vdb-138': [5.1, 0.2, -0.8],
  'vdb-151': [5.5, 3.2, 0],
  'vdbh-7': [8.5, -0.5, 0],
}

export const LOOP_ID = 'barnards-loop'
/** Planetary nebulae drawn dark in X-rays, and why. Chandra looked at the first two (Kastner et al. 2012). */
const xrayDark: Record<string, string> = {
  'ring-nebula': 'The Chandra telescope found no X-rays here.',
  'butterfly-nebula': 'The Chandra telescope found no X-rays here.',
  'twin-jet-nebula': 'No X-rays are known from this nebula.',
  'hourglass-nebula': 'No X-rays are known from this nebula.',
  'stingray-nebula': 'No X-rays are known from this nebula.',
  'southern-ring-nebula': 'The Chandra telescope found no X-rays here.',
  'owl-nebula': 'The Chandra telescope found no X-rays here.',
  'little-dumbbell-nebula': 'The Chandra telescope found no X-rays here.',
}
const M1_67_ID = 'm1-67'

/** Radius of a nebula's opening view and its center in local line-of-sight, north and east offsets, in pc. */
export function nebulaFrame(star: Star) {
  const [radius, north, east] = frames[star.id]!.map((arcmin) => star.nebula!.distance_pc * Math.tan(arcmin / 60 * Math.PI / 180))
  return { radius: radius!, center: new Vector3(0, north, -east!) }
}

/** Distance of the opening view in frame radii, on the map and the card. The gas widens with depth as seen from there, as it was simulated. */
export const VIEW_DISTANCE = 4.3

// Clusters that lie beside the nebula's catalogued center: NGC 2244, HD 164492, NGC 6530, Trumpler 14 and 16, NGC 6618,
// R136, the young stars in LDN 935, Cygnus OB2, NGC 2024, NGC 6611, Westerlund 2, W51 Main, the W40 cluster and the central cluster of W49A (offsets toward north and increasing longitude, arcmin).
// NGC 6910 lies in the Sadr Region. The last twelve: IC 1590, NGC 7380, the clusters of Sh 2-252, NGC 1893, Collinder 249, Canis Major R1, the cluster around BD+46 3474, Cepheus OB3b, the cluster around HD 92206, NGC 6193, Berkeley 59 and the hidden cluster of NGC 3576.
const CLUSTER_OFFSETS: Record<string, readonly [number, number]> = {
  'rosette-nebula': [-2.9, -11.4], 'trifid-nebula': [2, -5.2], 'lagoon-nebula': [-6, 5], 'carina-nebula': [2, -5],
  'omega-nebula': [3.4, -2.34], 'tarantula-nebula': [0.7, 0.8], 'north-america-nebula': [5, -35],
  'cygnus-x': [-12, 43], 'sadr-region': [11.2, 31.9], 'sh-2-277': [-8.3, -5.9], 'eagle-nebula': [1.6, -1.5],
  'rcw-49': [-0.2, -2.5], w51: [1.8, 11.4], 'sh-2-64': [-0.7, -1], w49a: [0.4, 0.05],
  'cone-nebula': [-2, 7], 'elephants-trunk-nebula': [0.5, -0.8], 'cats-paw-nebula': [-0.5, -2], 'lobster-nebula': [0, 0], 'ngc-3603-nebula': [-0.6, 1.5],
  'pacman-nebula': [3.8, 3.3], 'wizard-nebula': [4.2, -3.5], 'monkey-head-nebula': [0, -4], 'tadpole-nebula': [3, -1.4], 'running-chicken-nebula': [-11, 15],
  'seagull-nebula': [1.6, -46], 'cocoon-nebula': [1, 0.7], 'cave-nebula': [5, 0], 'ngc-3324': [-0.2, -0.3], 'ngc-6188': [-20.4, -3.1], 'ngc-7822': [-0.7, 5.8], 'ngc-3576': [-2.9, -1.2],
}
/** Passing or widely scattered stars light these, not a cluster of their own (what the card says about their X-rays); the Pleiades are in the catalog. */
const clusterless: Record<string, string> = {
  'california-nebula': 'Xi Persei lights this gas from outside. It has no young cluster of its own to shine in X-rays.',
  [LOOP_ID]: 'The stars of Orion that light this shell are drawn on their own. It has no young cluster to shine in X-rays.',
  'gum-nebula': 'Naos and Regor light this gas and are drawn on their own. It has no young cluster to shine in X-rays.',
  'sh-2-27': 'The runaway star Zeta Ophiuchi lights this gas and is drawn on its own. It has no young cluster to shine in X-rays.',
  'spica-nebula': 'Spica lights this gas and is drawn on its own. It has no young cluster to shine in X-rays.',
  'sh-2-7': 'Delta Scorpii lights this gas and is drawn on its own. It has no young cluster to shine in X-rays.',
  'sh-2-1': 'Pi Scorpii lights this gas and is drawn on its own. It has no young cluster to shine in X-rays.',
  'sh-2-9': 'Sigma Scorpii lights this gas and is drawn on its own. It has no young cluster to shine in X-rays.',
  'ic-63': 'Gamma Cassiopeiae lights this gas and is drawn on its own. It has no young cluster to shine in X-rays.',
  'flaming-star-nebula': 'The runaway star AE Aurigae lights this gas and is drawn on its own. It has no young cluster to shine in X-rays.',
  'sh-2-126': '10 Lacertae lights this gas and is drawn on its own. It has no young cluster to shine in X-rays.',
  'ngc-1491': 'BD+50 886 alone lights this gas and is drawn on its own. It has no young cluster to shine in X-rays.',
  'bubble-nebula': 'XMM-Newton found no hot gas inside the bubble. Only its star, not drawn here, shines in X-rays.',
  'southern-crab-nebula': 'A white dwarf beside a red giant lights this gas. It has no young cluster to shine in X-rays.',
  'sher-25-nebula': 'The blue supergiant Sher 25 shed this gas and is drawn on its own. It has no young cluster to shine in X-rays.',
  [M1_67_ID]: 'The Chandra telescope barely detected WR 124 itself. No X-rays are known from the gas it shed.',
  'pistol-nebula': 'The Pistol Star shed this gas and the hot stars of the Quintuplet cluster light it. They are drawn on their own.',
  'sh-2-174': 'A single hot white dwarf lights this gas. It has no young cluster to shine in X-rays.',
  'abell-35': 'A single hot white dwarf lights this gas. It has no young cluster to shine in X-rays.',
  [DOLPHIN_ID]: 'Gas at a million degrees just inside the shell, with little near the star, as XMM-Newton saw it. Its pattern is estimated from the visible gas.',
  'crescent-nebula': 'The fast wind of WR 136 fills this bubble with hot gas. How it spreads is estimated.',
  'thors-helmet': 'The fast wind of WR 7 fills this bubble with hot gas. How it spreads is estimated.',
}
export const hasCluster = (star: Star) => star.type === 'hii_region' && !(star.id in clusterless)

/** Offsets of a nebula's young cluster toward north and increasing longitude, in pc, if it lies beside the center. */
export function clusterOffset(star: Star): [number, number] | undefined {
  const [north, east] = (CLUSTER_OFFSETS[star.id] ?? []).map((arcmin) => star.nebula!.distance_pc * Math.tan(arcmin / 60 * Math.PI / 180))
  return north === undefined ? undefined : [north, east!]
}

/** Cells on the GPU. Places in a nebula's cube run from 0 to 1 toward west, north and depth. */
export interface Gas {
  /** Its measures: strongest light and dust, steps and the box that holds gas. */
  file: VolumeFile['gas']
  map: Texture
  /** Scales the dust's glow to the measured warm dust. */
  warm: Texture
  /** Along the whole cube. */
  cells: number
  /** Where the cube starts in the map, and how long it is there. */
  start: Vector3
  scale: Vector3
  /** The same in the warm picture. */
  warmArea: Vector4
  /** Keeps lookups out of the neighbors where nebulae share a map: half a cell, or -1. */
  edge: number
  dispose(): void
}

async function download(url: string, signal?: AbortSignal): Promise<Blob> {
  const response = await fetch(url, signal && { signal })
  if (!response.ok) throw new Error(`Could not load a nebula picture (${response.status}).`)
  return response.blob()
}

// Brightnesses are data, so no color profile may change them.
const EXACT: ImageBitmapOptions = { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }

function pictureTexture(minFilter: Texture['minFilter'], picture?: ImageBitmap): Texture {
  const texture = new Texture(picture)
  texture.flipY = false
  texture.generateMipmaps = minFilter === LinearMipmapLinearFilter
  texture.minFilter = minFilter
  if (minFilter === NearestFilter) texture.magFilter = NearestFilter
  texture.needsUpdate = !!picture
  return texture
}

/** Copies one slice of cells out of a row of slices that lie side by side. */
const slicer = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
  uniforms: { slices: { value: null }, slice: { value: new Vector2() }, start: { value: new Vector3() }, channels: { value: new Vector4() } },
  vertexShader: 'void main() { gl_Position = vec4(position.xy, 0., 1.); }',
  fragmentShader: `
      uniform sampler2D slices;
      uniform vec2 slice;
      uniform vec3 start; // column, row and slice
      uniform vec4 channels;
      void main() {
        ivec3 cell = ivec3(start) + ivec3(gl_FragCoord.xy, 0);
        vec3 value = texelFetch(slices, ivec2(cell.x + cell.z * int(slice.x), cell.y), 0).rgb;
        gl_FragColor = vec4(value, value.r) * channels;
      }
`,
  // Light and dust add up in empty cells.
  blending: CustomBlending, blendSrc: OneFactor, blendDst: OneFactor, blendSrcAlpha: OneFactor, blendDstAlpha: OneFactor,
  depthTest: false, depthWrite: false, toneMapped: false,
}))
slicer.frustumCulled = false
const slicerCamera = new Camera()

let cutter: Worker | undefined
let cuts = 0
const cutting = new Map<number, (cut: CutPicture) => void>()

/** The rows of slices in a picture, decoded in a worker. */
async function cutPicture(task: Omit<PictureToCut, 'id'>) {
  if (!cutter) {
    cutter = startWorker('nebulae')
    const reply = (cut: CutPicture) => {
      cutting.get(cut.id)?.(cut)
      cutting.delete(cut.id)
    }
    cutter.onmessage = ({ data }: MessageEvent<CutPicture>) => reply(data)
    // One that did not start answers nothing. The next picture tries a new one.
    cutter.onerror = () => {
      cutter = undefined
      for (const id of [...cutting.keys()]) reply({ id, error: 'The worker failed.' })
    }
  }
  const id = cuts++
  const cut = await new Promise<CutPicture>((resolve) => {
    cutting.set(id, resolve)
    cutter!.postMessage({ id, ...task } satisfies PictureToCut)
  })
  if ('error' in cut) throw new Error(`Could not decode a nebula picture: ${cut.error}`)
  return cut
}

/** Rows of slices that go to the GPU in one frame. */
const ROWS_PER_FRAME = 2

let unpacking: Promise<unknown> = Promise.resolve()

/**
 * Light and, in alpha, dust of the cells in the box, from pictures that hold the slices of the depth side by side. The light is one
 * picture or a gray one each for red, green and blue; the dust comes last. The GPU moves the
 * cells, a row of slices at a time, so frames get through and none of the cells takes up the page's own memory.
 */
function unpack(renderer: WebGLRenderer, pictures: readonly Blob[], [width, height]: readonly [number, number], box: VolumeFile['gas']['box'], signal: AbortSignal) {
  const work = async () => {
    signal.throwIfAborted()
    const [depth, rows, columns] = box.map(([first, last]) => last - first) as [number, number, number]
    const target = new WebGL3DRenderTarget(columns, rows, depth, {
      // Blending two mip levels would double the cost of every step.
      magFilter: LinearFilter, minFilter: LinearMipmapNearestFilter, generateMipmaps: false, depthBuffer: false,
    })
    const slices = pictureTexture(NearestFilter)
    const { uniforms } = slicer.material
    try {
      for (const [at, picture] of pictures.entries()) {
        const dust = at === pictures.length - 1
        const gray = pictures.length > 2
        const { across, rows } = await cutPicture({ picture, width, height, first: box[0][0], last: box[0][1] })
        try {
          for (const [index, row] of rows.entries()) {
            const first = (Math.floor(box[0][0] / across) + index) * across
            // Let frames through between the rows.
            if (index % ROWS_PER_FRAME === 0) await new Promise((resolve) => requestAnimationFrame(resolve))
            signal.throwIfAborted()
            slices.image = row
            slices.needsUpdate = true
            uniforms.slices!.value = slices
            uniforms.slice!.value.set(width, height)
            uniforms.channels!.value.set(...[0, 1, 2].map((color) => Number(!dust && (!gray || color === at))), Number(dust))
            const { autoClear } = renderer
            const previous = renderer.getRenderTarget()
            renderer.autoClear = false
            for (let slice = Math.max(first, box[0][0]); slice < Math.min(first + across, box[0][1]); slice++) {
              uniforms.start!.value.set(box[2][0], box[1][0], slice - first)
              // The last slice completes the cells, whose coarser levels follow.
              target.texture.generateMipmaps = dust && slice + 1 === box[0][1]
              renderer.setRenderTarget(target, slice - box[0][0])
              renderer.render(slicer, slicerCamera)
            }
            renderer.setRenderTarget(previous)
            renderer.autoClear = autoClear
          }
        } finally {
          for (const row of rows) row.close()
        }
      }
      return target
    } catch (error) {
      target.dispose()
      throw error
    } finally {
      slices.dispose()
    }
  }
  // One nebula after the other, as each decoded picture takes about 30 MB.
  const target = unpacking.then(work)
  unpacking = target.catch(() => {})
  return target
}

/** Bytes of a nebula's cells with their coarser levels. */
function gasBytes(id: string, coarser: number): number {
  const { box } = files[`${path(id)}.json`]!.gas
  return 4 * 8 / 7 * box.reduce((cells, [first, last]) => cells * (last - first) / coarser, 1)
}

/** One nebula's cells, all of them or with `coarser` 2 half as many along each side, from smaller pictures. `HD` takes its finer ones. */
export async function loadGas(renderer: WebGLRenderer, id: string, level: Coarser, signal: AbortSignal): Promise<Gas> {
  const hd = level === HD
  const coarser = hd ? 1 : level
  const file = gasFile(id, hd)
  const { size, box } = file
  const cells = (kind: string) => hd ? hdImages[`${hdPath(id)}.${kind}.webp`]! : images[`${path(id)}.${coarser === 2 ? 'half-' : ''}${kind}.webp`]!
  const [light, dust, warmth] = await Promise.all([cells('gas'), cells('smoke'), images[`${path(id)}.warm.webp`]!].map((url) => download(url, signal)))
  const gl = renderer.getContext()
  if (hd) while (gl.getError() !== gl.NO_ERROR); // Earlier ones are not its own.
  const target = await unpack(renderer, [light!, dust!], [size / coarser, size / coarser], box.map((span) => span.map((cell) => cell / coarser)) as typeof box, signal)
  if (hd && gl.getError() !== gl.NO_ERROR) {
    target.dispose()
    throw new Error('The graphics card has no room for the finest nebula.')
  }
  const warm = pictureTexture(LinearMipmapLinearFilter, await createImageBitmap(warmth!, EXACT))
  const [depth, north, west] = box.map(([first, last]) => ({ start: -first / (last - first), scale: size / (last - first) }))
  return {
    file, map: target.texture, warm, cells: size / coarser, edge: -1, warmArea: new Vector4(0, 0, 1, 1),
    start: new Vector3(west!.start, north!.start, depth!.start), scale: new Vector3(west!.scale, north!.scale, depth!.scale),
    dispose() {
      target.dispose()
      warm.dispose()
    },
  }
}

/** What the photographs behind some nebulae show in which color (from their publishers' filter tags; the Soul's names only the lines). */
const inventedColors: Record<string, string> = {
  'rosette-nebula': 'hydrogen in red, oxygen in green and sulfur in blue',
  'eagle-nebula': 'sulfur in red, hydrogen in green and oxygen in blue',
  'soul-nebula': 'hydrogen, sulfur and oxygen in colors of the photographer’s choice',
  'bubble-nebula': 'hydrogen in red, oxygen in yellow and sulfur in blue',
  'sh-2-106': 'infrared light in red and cyan and hydrogen in blue',
  'southern-crab-nebula': 'sulfur in red, nitrogen in orange, hydrogen in green and oxygen in blue',
  'ant-nebula': 'sulfur in red, nitrogen in green, hydrogen in blue and oxygen in purple',
  'twin-jet-nebula': 'neutral oxygen in red, nitrogen in green and ionized oxygen in blue',
  'hourglass-nebula': 'nitrogen in red, hydrogen in green and oxygen in blue',
  'calabash-nebula': 'infrared light in red and yellow and hydrogen in blue',
  'crab-nebula': 'ionized oxygen in red, sulfur in green and neutral oxygen in blue',
  'pistol-nebula': 'near-infrared light, with glowing hydrogen in magenta',
  'msh-15-52': 'X-rays, from low energies in red to high ones in blue',
  'rcw-103': 'X-rays, from low energies in red to high ones in blue',
  'g292-0p1-8': 'X-rays, from low energies in red to high ones in blue',
  [DOLPHIN_ID]: 'ionized oxygen in blue and hydrogen in red',
  'ngc-3324': 'light from orange to near-infrared, with short waves in blue and long ones in red (Roman Space Telescope)',
  'ngc-3576': 'sulfur in red, hydrogen in green and oxygen in blue',
  'ngc-6188': 'sulfur in red, hydrogen in green and oxygen in blue',
  'ngc-7822': 'sulfur in red, hydrogen in green and oxygen in blue',
}
export const hasInventedColors = (id: string) => id in inventedColors
export const inventedNote = (id: string) => `The colors of a published image: ${inventedColors[id]}.`

/** The small picture that turns a nebula's natural colors into the invented ones, line of sight by line of sight. */
export async function loadInventedColors(id: string, signal: AbortSignal): Promise<Texture> {
  return pictureTexture(LinearFilter, await createImageBitmap(await download(images[`${path(id)}.invented.webp`]!, signal), EXACT))
}

let farPictures: Promise<Blob[]> | undefined

/** Coarse cells of all nebulae in one map, for the distant view. */
async function loadFarGas(renderer: WebGLRenderer, signal: AbortSignal) {
  farPictures ??= Promise.all([farWarmUrl, farRedUrl, farGreenUrl, farBlueUrl, farSmokeUrl].map((url) => download(url)))
  farPictures.catch(() => { farPictures = undefined })
  const [warmth, ...pictures] = await farPictures
  const { cells, columns, ids } = far
  const rows = Math.ceil(ids.length / columns)
  const target = await unpack(renderer, pictures, [columns * cells, rows * cells], [[0, cells], [0, rows * cells], [0, columns * cells]], signal)
  const warm = pictureTexture(LinearFilter, await createImageBitmap(warmth!, EXACT))
  return {
    of(id: string): Gas {
      const index = ids.indexOf(id)
      const [column, row] = [index % columns / columns, Math.floor(index / columns) / rows]
      return {
        file: gasFile(id, false), map: target.texture, warm, cells, edge: 0.5 / cells, warmArea: new Vector4(column, row, 1 / columns, 1 / rows),
        start: new Vector3(column, row, 0), scale: new Vector3(1 / columns, 1 / rows, 1), dispose() {},
      }
    },
    dispose() {
      target.dispose()
      warm.dispose()
    },
  }
}

/** The most memory for the detailed cells of all nebulae on the map. Looking around near the Sun must not load them twice. */
const MOST_BYTES = TOUCH ? 64e6 : 320e6
/** All cells load a little before one of half as many would cover 1.4 pixels and show. */
const LOAD_AT = 1.25
/** Touch devices first give them only to nebulae where it would cover 3.6, or the view from the Sun would not fit in their memory. The others share what is left. */
const LOAD_FIRST_AT = TOUCH ? 0.39 : LOAD_AT
/** Pixels across a cube from which a nebula gets cells of its own. Smaller ones show no detail worth a load; 52 are about 70 CSS pixels on a Retina screen. */
const OWN_CELLS_FROM = 52
const RETRY_MS = 3000
/** Cells that a nebula has not needed for this long are given back. */
const UNUSED_MS = 60_000
/** The same for a nebula still on screen, which has become too small for them. Turning around does not bring that back. */
const SHRUNK_MS = 5000
/** New cells fade in over the old ones this long. */
const FADE_MS = 700
/** With the memory full, nebulae replace others only once the same ones have been on screen this long. Turning around would otherwise load them over and over. */
const SETTLE_MS = 400
/** Pixels across a cube, per finer cell, from which the nebula one is closest to gets those, and below which it gives them back at once. */
const HD_FROM = 1.5
const HD_UNTIL = 1.2
/** These lie inside each other, so one in finer cells would stand out from the other. They take them together. */
const HD_TOGETHER = ['cygnus-x', 'sadr-region']

/** Gives each volume the cells its size on screen needs, the selected one and then the largest first, as far as the memory reaches. */
export function createGasKeeper(volumes: readonly VolumeMesh[], loaded: () => void) {
  let events = new AbortController()
  let distant: Awaited<ReturnType<typeof loadFarGas>> | undefined
  let distantRequested = false
  let loading: { volume: VolumeMesh; coarser: Coarser; events: AbortController } | undefined
  const held = new Map<VolumeMesh, { gas: Gas; coarser: Coarser; bytes: number; unusedSince?: number }>()
  /** The volumes on screen, and since when they have been the same. */
  let shown: VolumeMesh[] = []
  let shownSince = 0
  /** The cells that the last update asked for. */
  let needed: ReadonlyMap<VolumeMesh, Coarser> = new Map()
  let settling: ReturnType<typeof setTimeout> | undefined
  let releasing: ReturnType<typeof setTimeout> | undefined
  let releasingAt = Infinity
  /** Whether the last update asked for fewer cells to save time, which says nothing about sizes. */
  let sparing = false
  let complete = false
  let hd = false
  /** Their finer cells could not be loaded. */
  const failed = new Set<VolumeMesh>()

  function load(request: Promise<() => void>, signal: AbortSignal, ended: () => void): void {
    request.then((apply) => {
      if (signal.aborted) return
      ended()
      apply()
      loaded()
    }).catch(() => {
      // A later frame tries again.
      setTimeout(() => {
        if (signal.aborted) return
        ended()
        loaded()
      }, RETRY_MS)
    })
  }

  function release(volume: VolumeMesh, fades = false): void {
    const { gas, coarser } = held.get(volume)!
    held.delete(volume)
    if (coarser === HD && !hdActive()) endHdTrial()
    volume.setGas(distant?.of(volume.id) ?? null, fades ? () => gas.dispose() : undefined)
    if (!fades) gas.dispose()
  }

  /** When a nebula's cells count as unused. */
  const unusedAt = (volume: VolumeMesh) => (held.get(volume)?.unusedSince ?? Infinity) + (!sparing && shown.includes(volume) ? SHRUNK_MS : UNUSED_MS)
  const unused = (volume: VolumeMesh) => performance.now() >= unusedAt(volume)

  /** Notes which nebulae hold more cells than they need, and later gives those back. The map may stand still by then. */
  function noteUnused(wanted: ReadonlyMap<VolumeMesh, Coarser>): void {
    let next = Infinity
    for (const [volume, entry] of held) {
      if ((wanted.get(volume) ?? Infinity) <= entry.coarser) entry.unusedSince = undefined
      else {
        entry.unusedSince ??= performance.now()
        // Those that still need some cells and are due load fewer with the next frame, without a timer.
        if (!wanted.has(volume) || !unused(volume)) next = Math.min(next, unusedAt(volume))
      }
    }
    if (next >= releasingAt) return
    clearTimeout(releasing)
    releasingAt = next
    releasing = setTimeout(() => {
      releasingAt = Infinity
      for (const volume of [...held.keys()]) if (unused(volume) && !needed.has(volume)) release(volume, shown.includes(volume))
      loaded()
      noteUnused(needed)
    }, Math.max(0, next - performance.now()))
  }

  const hdActive = () => loading?.coarser === HD || [...held.values()].some(({ coarser }) => coarser === HD)

  function clear(): void {
    if (hdActive()) endHdTrial()
    clearTimeout(settling)
    clearTimeout(releasing)
    releasingAt = Infinity
    events.abort()
    loading?.events.abort()
    loading = undefined
    for (const { gas } of held.values()) gas.dispose()
    held.clear()
    distant?.dispose()
    distant = undefined
    distantRequested = false
    for (const volume of volumes) volume.setGas(null)
  }

  return {
    /** Whether everything the last update saw has all the cells it wants. */
    get complete() { return complete },
    /** Whether finer cells are loading or shown. */
    hdActive,
    /** Lets the nebula one is closest to take its finer cells, and its neighbor in `HD_TOGETHER`. */
    setHd(enabled: boolean): void {
      hd = enabled
      failed.clear()
    },
    /** `seen` are the volumes on screen and the selected one, with the pixels each cube covers. */
    update(renderer: WebGLRenderer, seen: readonly { volume: VolumeMesh; pixels: number }[], saving: boolean, selected: string | null): void {
      // Finer cells of what is out of sight go at once, as they take more memory than all others together.
      for (const [volume, { coarser }] of held) if (coarser === HD && !seen.some((other) => other.volume === volume)) release(volume)
      if (seen.length !== shown.length || seen.some(({ volume }, index) => volume !== shown[index])) {
        shown = seen.map(({ volume }) => volume)
        shownSince = performance.now()
      }
      sparing = saving
      complete = !seen.length
      if (complete) {
        noteUnused(needed = new Map())
        return
      }
      // Nebulae of about the same size must not keep taking the memory from each other.
      const weight = ({ volume, pixels }: { volume: VolumeMesh; pixels: number }) => volume.id === selected ? Infinity : pixels * (held.has(volume) ? 1.3 : 1)
      const wanted = new Map<VolumeMesh, Coarser>()
      let left = MOST_BYTES
      const order = [...seen].sort((a, b) => weight(b) - weight(a))
      const fine = hd && !saving ? order.filter(({ volume }) => hasHdVolume(volume.id) && !failed.has(volume)) : []
      const closest = fine.find(({ volume, pixels }) => pixels > gasFile(volume.id, true).size * (held.get(volume)?.coarser === HD ? HD_UNTIL : HD_FROM))?.volume
      const finest = new Set(fine.map(({ volume }) => volume).filter((volume) => volume === closest || (!!closest && HD_TOGETHER.includes(closest.id) && HD_TOGETHER.includes(volume.id))))
      if (loading?.coarser === HD && !finest.has(loading.volume)) {
        loading.events.abort()
        loading = undefined
        endHdTrial()
      }
      for (const { volume, pixels } of order) {
        if (finest.has(volume)) {
          // On top of the memory for the others.
          wanted.set(volume, HD)
          continue
        }
        if (pixels < OWN_CELLS_FROM && volume.id !== selected) continue
        const coarser = ([1, 2] as const).find((level) => (level === 2 || (!saving && Math.SQRT2 * pixels * LOAD_FIRST_AT > volume.cells)) && gasBytes(volume.id, level) <= left)
        if (!coarser) continue
        left -= gasBytes(volume.id, coarser)
        wanted.set(volume, coarser)
      }
      if (!saving) for (const { volume, pixels } of order) {
        if (wanted.get(volume) !== 2 || Math.SQRT2 * pixels * LOAD_AT <= volume.cells) continue
        const more = gasBytes(volume.id, 1) - gasBytes(volume.id, 2)
        if (more > left) continue
        left -= more
        wanted.set(volume, 1)
      }
      noteUnused(needed = wanted)
      const next = [...wanted].find(([volume, coarser]) => {
        const entry = held.get(volume), has = entry?.coarser
        return has === undefined || has > coarser || (has === HD && coarser !== HD) || (has < coarser && unused(volume))
      })
      const fading = seen.some(({ volume }) => volume.fading() > 0)
      if (fading) loaded()
      complete = !!distant && !next && !fading
      // Whoever selects a nebula waits for it, so it comes before the distant view and stops the load of any other.
      const urgent = next?.[0].id === selected
      const makingRoom = !!loading && (held.get(loading.volume)?.coarser ?? 2) < loading.coarser
      if (urgent ? loading?.volume === next![0] || makingRoom : loading || distantRequested) return
      if (!distant && !urgent) {
        const { signal } = events
        distantRequested = true
        load(loadFarGas(renderer, signal).then((gas) => {
          if (signal.aborted) gas.dispose()
          return () => {
            distant = gas
            for (const volume of volumes) if (!held.has(volume)) volume.setGas(gas.of(volume.id))
          }
        }), signal, () => { distantRequested = false })
        return
      }
      if (!next) return
      let [volume] = next
      // Half the cells are a sixth of the bytes, so the selected nebula shows with them first.
      // The finer ones come after all the usual cells.
      const usual = next[1] === HD && held.get(volume)?.coarser !== 1 ? 1 : next[1]
      let coarser = urgent && !held.has(volume) ? 2 : usual
      let bytes = coarser === HD ? 0 : gasBytes(volume.id, coarser)
      const heldBytes = () => [...held.values()].reduce((sum, { bytes }) => sum + bytes, 0)
      const wait = shownSince + SETTLE_MS - performance.now()
      if (!urgent && wait > 0 && (coarser === HD || heldBytes() + bytes > MOST_BYTES)) {
        clearTimeout(settling)
        settling = setTimeout(loaded, wait)
        return
      }
      // Make room before loading: first what is out of sight or small, then what has more cells than it needs.
      for (const [other] of [...held].filter(([other]) => !wanted.has(other))) {
        if (heldBytes() + bytes <= MOST_BYTES) break
        release(other)
      }
      if (heldBytes() + bytes > MOST_BYTES) {
        // It is on screen, so half its cells replace all of them first. Without any it would turn blurry.
        const spare = [...held].find(([other, { coarser }]) => other !== volume && coarser === 1 && wanted.get(other) === 2)
        if (spare) {
          volume = spare[0]
          coarser = 2
          bytes = gasBytes(volume.id, 2)
        }
      }
      loading?.events.abort()
      loading = { volume, coarser, events: new AbortController() }
      const { signal } = loading.events
      if (coarser === HD) startHdTrial()
      load(loadGas(renderer, volume.id, coarser, signal).then(async (gas) => {
        // Cells that still fade in would jump if others took their place.
        for (let wait; !signal.aborted && (wait = volume.fading());) await new Promise((resolve) => setTimeout(resolve, wait))
        if (signal.aborted) gas.dispose()
        return () => {
          if (coarser === HD) passHdTrial()
          else if (held.get(volume)?.coarser === HD) endHdTrial()
          const last = held.get(volume)?.gas
          held.delete(volume)
          held.set(volume, { gas, coarser, bytes })
          volume.setGas(gas, () => last?.dispose())
        }
      }).catch((error: unknown) => {
        if (coarser === HD && !signal.aborted) {
          failed.add(volume)
          endHdTrial()
        }
        throw error
      }), signal, () => { loading = undefined })
    },
    /** Drops everything, as the graphics context was lost. The next update starts over. */
    reload(): void {
      clear()
      events = new AbortController()
    },
    dispose: clear,
  }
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

/** Remnants that hardly shine in visible light, or, like Vela, are lost there before brighter gas, follow a map of the band given here. */
const remnantMaps: Record<string, readonly [WavelengthBandId, string]> = {
  'tychos-supernova-remnant': ['x-ray', 'Chandra images'], 'keplers-supernova-remnant': ['x-ray', 'Chandra images'],
  'sn-1006': ['x-ray', 'the eROSITA X-ray map'], 'puppis-a': ['x-ray', 'the eROSITA X-ray map'],
  'vela-supernova-remnant': ['x-ray', 'the eROSITA X-ray map'],
  'rcw-86': ['x-ray', 'the eROSITA X-ray map'], 'rx-j1713-3946': ['x-ray', 'the eROSITA X-ray map'],
  hoinga: ['x-ray', 'the eROSITA X-ray map'], 'monogem-ring': ['x-ray', 'the eROSITA X-ray map'], 'g1-9p0-3': ['x-ray', 'a Chandra image'], 'msh-15-52': ['x-ray', 'a Chandra image'], 'g292-0p1-8': ['x-ray', 'a Chandra image'], 'rcw-103': ['x-ray', 'a Chandra image'],
  w44: ['radio', 'the THOR radio map at 1.4 GHz'], w50: ['radio', 'the LOFAR radio map at 144 MHz'], 'gamma-cygni-remnant': ['radio', 'the radio maps of the Canadian Galactic Plane Survey'], '3c-58': ['radio', 'the LOFAR radio map at 144 MHz'],
}

/** Its pulsar's fast particles light the Crab, not a blast wave. */
const crabNotes: Partial<Record<WavelengthBandId, string>> = {
  'x-ray': 'Fast particles near the pulsar. How they spread is estimated.',
  ultraviolet: 'Mostly the glow of fast electrons. Estimated from the visible nebula.',
  visible: 'Filaments measured in 3D around the blue glow of fast electrons. The finest threads are simulated. Colors are illustrative.',
  'near-infrared': 'The glow of fast electrons, with gas and dust in the filaments. Estimated from the visible nebula.',
  'far-infrared': 'Warm dust in the filaments. Estimated from the gas.',
  radio: 'Fast electrons spiraling in magnetic fields. Estimated from the visible nebula.',
}

/** Real filaments give their gas these colors in visible light. */
const redAndTeal = ['vela-supernova-remnant', 'monogem-ring']

function remnantNote(star: Star, band: WavelengthBandId): string | undefined {
  if (star.id === CRAB_ID) return crabNotes[band]
  const [mapped, map] = remnantMaps[star.id] ?? []
  const pulsarWind = star.id === '3c-58' || star.id === 'msh-15-52'
  if (star.id === 'msh-15-52' && band === mapped) return `Fast particles that the pulsar blows out, and hot debris at the fingertips. The broad pattern follows ${map}.`
  if (star.id === 'cassiopeia-a' && band === 'visible') return 'Simulated knots and sheets of the exploded star. Where they shine follows a Hubble image; their colors are illustrative.'
  if (star.id === SN_1987A_ID && band === 'visible') return 'Simulated rings that the star shed before it exploded. Their broad light and colors follow a Hubble image.'
  if (star.id === 'pa-30' && band === 'visible') return 'Simulated threads of glowing sulfur that point straight at the star. Their broad light follows a Gemini image.'
  if (star.id === 'pa-30' && band === 'near-infrared') return 'Glowing sulfur. Estimated from the visible threads.'
  if (star.id === 'pa-30' && band === 'radio') return 'No radio waves are known from this remnant.'
  if (star.id === 'msh-15-52' && band === 'radio') return 'Radio telescopes see faint filaments here, but neither the fingers nor the jet. They are not modeled.'
  if (star.id === 'monogem-ring' && band === 'radio') return 'This old remnant gives off almost no radio waves.'
  if (star.id === 'pa-30' && band === 'x-ray') return 'Hot gas around the star. How it spreads is estimated.'
  if (band === 'far-infrared' && dustLikeLight.includes(star.id)) return 'Glowing dust. Estimated from the gas.'
  if (redAndTeal.includes(star.id) && band === 'visible') return `Simulated gas in the red and teal of the real filaments. Its broad pattern follows ${map}, not visible light.`
  if ((redAndTeal.includes(star.id) || star.id === 'hoinga') && band === mapped) return `Hot gas behind the blast wave. The broad pattern follows ${map}.`
  if (map && band === 'visible') return `Simulated ${pulsarWind ? 'filaments' : 'gas'} in ${hasInventedColors(star.id) ? 'illustrative colors' : 'false color'}, as hardly any of it shines in visible light. Its broad pattern follows ${map}.`
  if (band === mapped) return `${band === 'radio' ? 'Fast electrons spiraling in magnetic fields.' : 'Hot gas and fast electrons behind the blast wave.'} The broad pattern follows ${map}.`
  if (pulsarWind && band !== 'far-infrared') return `Fast electrons that the pulsar blows out. Estimated from the ${mapped === 'x-ray' ? 'X-ray' : 'radio'} map.`
  if (map && band === 'near-infrared') return 'Shocked gas, faint at these wavelengths. Estimated from the simulated shell.'
  const note = remnantNotes[band] ?? notes[band]
  return map ? note?.replace('visible shell', 'simulated shell') : note
}

/** Where WISE is saturated or too coarse, and Herschel shows the dust. */
const herschelDust = ['sh-2-106', 'rcw-49', 'w49a', M1_67_ID, 'cats-paw-nebula', 'lobster-nebula', 'ngc-3603-nebula']
/** Too small or too bright for either map, or lost before brighter clouds; their dust follows their light. */
const dustLikeLight = ['gum-nebula', 'southern-crab-nebula', 'sher-25-nebula', 'pistol-nebula', 'hinds-variable-nebula', 'ngc-6726', 'vdb-27', 'ic-1287', 'butterfly-nebula', 'ant-nebula', 'ngc-2392', 'twin-jet-nebula', 'hourglass-nebula', 'egg-nebula', 'red-rectangle-nebula',
  'calabash-nebula', 'stingray-nebula', 'toby-jug-nebula', 'sn-1006', SN_1987A_ID, 'puppis-a', 'vela-supernova-remnant', 'w44', 'gamma-cygni-remnant', 'w28', 'rcw-103', 'w50', '3c-58',
  'rcw-86', 'rx-j1713-3946', 'hoinga', 'monogem-ring', 'g1-9p0-3', 'msh-15-52', 'g292-0p1-8', 'pa-30', 'v838-monocerotis-light-echo', 'wr-104-pinwheel', 'vdb-152', 'vdb-141',
  'abell-31', 'abell-7', 'sh-2-216', 'mwp-1', 'sh-2-68', 'abell-36', 'puwe-1', 'wede-1', 'pfp-1', 'iswe-1', 'lotr-5', 'tk-1', 'southern-ring-nebula', 'owl-nebula', 'little-dumbbell-nebula', 'saturn-nebula', 'skull-nebula', 'vdb-1', 'vdb-16', 'vdb-24', 'vdb-31', 'vdb-37', 'vdb-50', 'vdb-29', 'vdb-42', 'ic-420', 'ced-184',
  'vdb-4', 'vdb-7', 'vdb-25', 'vdb-151', 'vdbh-7']

/** Their images only set the broad light, not the colors. */
const ownColors = ['sadr-region', 'ngc-1360', 'sh-2-216', 'wede-1', 'pfp-1', 'iswe-1', 'lotr-5', 'owl-nebula', 'vdb-152', 'vdb-1', 'vdb-16', 'vdb-31', 'vdb-37', 'vdb-149', 'vdb-150',
  'vdb-50', 'vdb-49', 'vdb-26', 'vdb-29', 'vdb-42', 'ic-420', 'ced-184',
  'vdb-4', 'vdb-7', 'vdb-9', 'vdb-18', 'vdb-25', 'vdb-101', 'vdb-109', 'vdb-138', 'vdb-151', 'vdbh-7']

/** Too faint for the plates. They take their shape from the WISE map, and this light from their star. */
const dustMapped: Record<string, string> = {
  'vdb-127': 'orange light of Delta Sagittae', 'lbn-472': 'blue light of 6 Cephei', 'vdb-129': 'blue light of Theta Aquilae',
  'vdb-134': 'blue light of Omega-1 Cygni', 'vdb-156': 'pale blue light of Omicron Andromedae',
}

/** What the card says about a band of a simulated nebula. */
export function volumeNote(star: Star, band: WavelengthBandId): string | undefined {
  if (star.id === HOMUNCULUS_ID) return homunculusNotes[band]
  if (star.id === 'cygnus-x' && band === 'visible') return 'Simulated gas as it would look without the dust of the Cygnus Rift in front. Its broad light follows a radio map. Threads and depth are illustrative.'
  if (star.id === 'cygnus-x' && band === 'radio') return 'Ionized gas shines through the dust. Its broad pattern comes from the Planck map at 70 GHz.'
  if ((star.id === 'w51' || star.id === 'sh-2-64') && band === 'visible') return 'Simulated gas as it would look without the dust in front. Its broad light follows the WISE map at 12 μm. Threads and depth are illustrative.'
  if (star.id === 'w49a' && band === 'visible') return 'Simulated gas as it would look without the dust in front. Its broad light follows the Spitzer map at 8 μm. Threads and depth are illustrative.'
  if (star.id === 'pistol-nebula' && band === 'visible') return 'Simulated gas as it would look without the dust in front. Its broad light follows an infrared Hubble image. Threads and depth are illustrative.'
  if (star.type === 'supernova_remnant') return remnantNote(star, band)
  if (star.id === 'witch-head-nebula' && band === 'visible') return 'Simulated dust in the blue of Rigel’s scattered light. Its shape follows the WISE map at 12 μm. Threads and depth are illustrative.'
  if (star.id === 'wr-104-pinwheel' && band === 'visible') return 'Simulated dust in the spiral measured in infrared images. Its tilt, phase and clumps are illustrative.'
  if (star.id === 'tk-1' && band === 'visible') return 'Too faint for every image used here. The size and the brighter southeastern side are measured, the rest of this simulated gas is illustrative.'
  if (star.id === 'v838-monocerotis-light-echo' && band === 'visible') return 'The dust that the flash of 2002 had reached by early 2004. Its broad light and colors follow a Hubble image. Its folds are simulated.'
  if (star.id in dustMapped && band === 'visible') return `Simulated dust in the ${dustMapped[star.id]}. Its shape follows the WISE map at 12 μm. Threads and depth are illustrative.`
  if (star.id === 'vdb-38' && band === 'visible') return 'Simulated hydrogen and blue dust whose broad light and colors follow real images. Threads and depth are illustrative.'
  if (star.id === 'vdb-38' && band === 'radio') return notes.radio
  if (star.id === 'vdb-38' && band === 'x-ray') return 'HD 34989 lights this gas and is drawn on its own. It has no young cluster to shine in X-rays.'
  if ((ownColors.includes(star.id) || hasInventedColors(star.id)) && band === 'visible') return `Simulated ${star.type === 'reflection_nebula' ? 'dust' : 'gas'} whose broad light follows real images. Colors, threads and depth are illustrative.`
  if (band === 'visible') return `Simulated ${star.type === 'reflection_nebula' ? 'dust' : 'gas'} whose broad light and colors follow real images. Threads and depth are illustrative.`
  if (band === 'radio' && nebulaReferenceInBand(star, band)) return 'Reference shape only. No emission is modeled in this band.'
  if (star.type === 'reflection_nebula' && (band === 'radio' || band === 'x-ray')) return `This cool dust only reflects starlight. It hardly shines in ${band === 'radio' ? 'radio waves' : 'X-rays'}.`
  if (band === 'x-ray' && star.id in xrayDark) return xrayDark[star.id]
  if (band === 'x-ray' && ['cats-eye-nebula', 'ngc-2392', 'saturn-nebula'].includes(star.id)) return 'X-rays come from the central star. Hot gas in the inner bubble, not drawn here, shines as well.'
  if (band === 'x-ray' && star.id === 'ant-nebula') return 'X-rays come from the center. Hot gas in the inner lobes, not drawn here, shines as well.'
  if (band === 'x-ray' && star.type === 'planetary_nebula') return 'X-rays come from the hot white dwarf at the center.'
  if (band === 'x-ray' && star.id in clusterless) return clusterless[star.id]
  if (star.id === 'spica-nebula' && band === 'near-infrared') return 'Dust turns nearly transparent and the hidden gas shows through. Estimated from the gas.'
  if (dustLikeLight.includes(star.id) && (band === 'near-infrared' || band === 'far-infrared')) return `${band === 'far-infrared' ? 'Glowing dust.' : 'Dust turns nearly transparent and the hidden gas shows through.'} Estimated from the ${star.type === 'reflection_nebula' ? 'visible light' : 'gas'}.`
  if (herschelDust.includes(star.id) && band === 'far-infrared') return 'Glowing dust. Its pattern comes from Herschel images at 70 μm.'
  if (herschelDust.includes(star.id) && band === 'near-infrared') return notes[band]!.replace('12 μm', '70 μm')
  if (star.id === DOLPHIN_ID && band === 'near-infrared') return 'Very faint here. The 2MASS survey shows only its star. Estimated from the gas and 60 μm images.'
  if (star.id === DOLPHIN_ID && band === 'far-infrared') return 'Glowing dust. Its pattern comes from the IRAS map at 60 μm.'
  if (star.id === 'spica-nebula' && band === 'far-infrared') return 'Glowing dust. Its pattern comes from the Planck map at 857 GHz.'
  return notes[band]
}

/** How strongly a band shows the gas, warm dust, and the hot core. */
const BANDS: Partial<Record<WavelengthBandId, readonly [number, number, number]>> = {
  'x-ray': [0, 0, 1], 'near-infrared': [0.5, 0.6, 0], 'far-infrared': [0, 1.3, 0],
}
/** A blast wave heats its own shell. */
const REMNANT_BANDS: typeof BANDS = { ...BANDS, 'x-ray': [0.8, 0, 1] }
/** The hot gas of this bubble shines just inside its shell and leaves the middle dark (Toalá et al. 2012). */
const DOLPHIN_BANDS: typeof BANDS = { ...BANDS, 'x-ray': [0.8, 0, 0] }
/** Only the core of the Crab shines at the highest energies. */
const CRAB_BANDS: typeof BANDS = { ...BANDS, gamma: [0, 0, 3], 'x-ray': [0, 0, 3] }
/** The Homunculus reflects X-rays; its radio light comes from ionized gas near the stars (Duncan & White 2003). */
const HOMUNCULUS_BANDS: typeof BANDS = { ...BANDS, 'x-ray': [0.4, 0, 0], radio: [0, 0, 1] }

const volumeColors = () => ({
  /** Share of the gas in its own colors. */
  photo: { value: 1 },
  /** Whether the band shows the gas and the warm dust at all. */
  lit: { value: true }, dusty: { value: false },
  gasShort: { value: new Color(0) }, gasLong: { value: new Color(0) }, warmColor: { value: new Color(0) }, coreColor: { value: new Color(0) },
})

function setVolumeBand(colors: ReturnType<typeof volumeColors>, bands: typeof BANDS, view: WavelengthBandId | 'composite', telescope?: boolean): void {
  const { photo, lit, dusty, gasShort, gasLong, warmColor, coreColor } = colors
  photo.value = view === 'visible' || view === 'composite' ? 1 : 0
  for (const color of [gasShort, gasLong, warmColor, coreColor]) color.value.set(0)
  for (const { id } of WAVELENGTH_BANDS) {
    if (id === 'visible' || (view !== 'composite' && view !== id)) continue
    const [gas, warm, core] = bands[id] ?? [1, 0, 0]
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
      uniform vec3 gasStart, gasScale; // of the cube in the map
      uniform float gasEdge;
      // The cells before these, while the new ones fade in, and how much stronger their light and dust are stored.
      uniform sampler3D oldMap;
      uniform vec3 oldStart, oldScale;
      uniform vec4 oldCells; // edge, cells along the cube over those now, light, dust
      uniform float fresh; // share of the new cells
      uniform vec4 warmArea;
      uniform vec3 boxLow, boxHigh; // around the gas
      uniform float steps; // through the cube
      uniform float widening, absorption, exposure, alphaScale, photo;
      uniform float level; // of a faint nebula beside Barnard's Loop, or 1
      uniform bool lit, dusty, natural;
      uniform vec3 naturalColors[3];
      uniform vec3 gasShort, gasLong, warmColor, coreColor;
      #ifdef CARD
        uniform sampler2D inventedMap;
        uniform float invented; // its largest factor, or 0 for natural colors
      #endif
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
       * The cell at a place in the cube, from the level whose cells are as wide as this many of the finest. The steps of a ray take turns
       * between two levels, and between old and new cells, so one fades into the other without a second lookup.
       */
      vec4 cellAt(vec3 place, float width, int i, float stagger) {
        bool old = fresh < 1. && fract(.7548777 * float(i) + stagger) >= fresh;
        if (old) width *= oldCells.y;
        // Never fewer than six cells across a nebula, or its bright core would blur away.
        width = clamp(width, FINEST, max(FINEST, min(8., gasBox.w * (old ? oldCells.y : 1.) / 3.)));
        float level = floor(log2(width) + fract(.618034 * float(i))), edge = (old ? oldCells.x : gasEdge) * exp2(level);
        place = clamp(place, edge, 1. - edge);
        return old ? textureLod(oldMap, oldStart + place * oldScale, level) * oldCells.zzzw : textureLod(gasMap, gasStart + place * gasScale, level);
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
        // Only the part of the way that crosses the gas.
        vec3 a = (boxLow - e) / dir, b = (boxHigh - e) / dir, enter = min(a, b), leave = max(a, b);
        float from = max(max(0., along - chord), max(enter.x, max(enter.y, enter.z))), to = min(along + chord, min(leave.x, min(leave.y, leave.z)));
        if (to <= from) return vec4(0.);
        float count = ceil((to - from) * steps * SHARE), size = (to - from) / count;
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
            vec4 cell = cellAt(((asinh(aside) - focusStart) / focusSpan).zyx, s * pixel * gasBox.w * max(packing.x, max(packing.y, packing.z)), i, stagger);
          #else
            vec4 cell = cellAt(.5 + .5 * p.zyx, s * pixel * gasBox.w, i, stagger);
          #endif
          cell *= cell;
          float dust = cell.a * gasPeak.y * size;
          #ifndef DUST
            #ifdef FOCUS
              cell.rgb *= size / even;
            #endif
            #ifdef CARD
              if (invented > 0.) {
                vec3 factor = textureLod(inventedMap, clamp(.5 + .5 * vec2(p.z, -p.y), 0., 1.), 0.).rgb;
                cell.rgb *= invented * factor * factor;
              }
            #endif
            if (lit) light.rgb += through * cell.rgb;
            if (dusty) {
              float steer = textureLod(warmMap, warmArea.xy + clamp(.5 + .5 * vec2(p.z, -p.y), 0., 1.) * warmArea.zw, 0.).r;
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
      // As a short, unprocessed exposure shows it: the faint outskirts fall away beside the core, and the nebula's natural
      // colors tame the hues that long exposures through narrow filters bring out. The gas's own hue tells hydrogen from oxygen.
      vec3 naturally(vec3 optical) {
        float light = dot(optical, vec3(.3, .5, .2));
        vec3 own = optical / max(light, 1e-5);
        vec3 tint = mix(naturalColors[1], naturalColors[2], smoothstep(-.25, .35, min(own.g, own.b) - own.r));
        tint = mix(tint, naturalColors[0], smoothstep(.7, 2.8, light));
        return 1.15 * light * light / (light + .5) * mix(tint, own, .4);
      }
      /** Optical depth in the band's colors. */
      vec3 gasColumn(out float at, out float open) {
        float star;
        vec3 through;
        vec4 light = march(at, star, through);
        open = through.g;
        float brightest = max(light.r, max(light.g, light.b));
        float shown = exposure * alphaScale;
        vec3 seen = shown * photo * light.rgb;
        #ifdef CARD
          if (natural && invented == 0.) seen = naturally(seen);
        #else
          // Faint nebulae are dimmed already, so the short exposure must not dim them once more: the fainter, the longer it is.
          if (natural) seen = level * naturally(seen * (1.6 / level - .6));
        #endif
        return seen + shown * (mix(gasLong, gasShort, smoothstep(.1, 1.2, brightest)) * brightest + warmColor * light.a + coreColor * star);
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

/** Bounds of the filled cells, in half widths of the cube. The gas widens with depth. */
function gasBounds({ size, box }: VolumeFile['gas'], packed: ReturnType<typeof packing> | undefined, widen: (depth: number) => number) {
  const [low, high] = [0, 1].map((end) => new Vector3(...box.map((span, axis) => {
    const place = span[end]! / size
    if (!packed) return 2 * place - 1
    const { focus, focusStart, focusSpan } = packed
    return focus.value.getComponent(axis) + focus.value.w * Math.sinh(focusStart.value.getComponent(axis) + place * focusSpan.value.getComponent(axis))
  }) as [number, number, number])) as [Vector3, Vector3]
  const widths = [widen(low.x), widen(high.x)]
  for (const axis of ['y', 'z'] as const) {
    low[axis] = Math.min(...widths.map((width) => low[axis] * width))
    high[axis] = Math.max(...widths.map((width) => high[axis] * width))
  }
  return { boxLow: { value: low }, boxHigh: { value: high } }
}

/** `share` of the steps to take. A ray across packed cells takes more steps, as it bends through them. */
const marchDefines = (share: number, focused: boolean, steps = 96) => ({ SHARE: (share / 2).toFixed(3), MOST_STEPS: Math.max(200, 2 * steps), EVEN: focused ? 'even' : 'size', ...(focused && { FOCUS: '' }) })
/** The fewest steps through a nebula a few pixels wide. */
const LEAST_STEPS = 12
/** Pixels across a cube, whose gas fills about half of it, up to which it is neither drawn nor loaded, and from which it shows fully. */
const UNSEEN_PIXELS = 3
const CLEAR_PIXELS = 5

/** A nebula's natural colors as displayed, each equally bright: of its bright core, then the warmest and the coolest of them. */
function naturalColors(star: Star): Vector3[] {
  const colors = star.nebula!.palette.real.map((hex) => {
    const { r, g, b } = new Color(hex).convertLinearToSRGB()
    return new Vector3(r, g, b).divideScalar(0.3 * r + 0.5 * g + 0.2 * b)
  })
  const byWarmth = [...colors].sort((first, second) => second.x - first.x)
  return [colors[0]!, byWarmth[0]!, byWarmth.at(-1)!]
}

/** A nebula's box, whose rays gather its light; the map and the card write that light differently. */
function volumeMesh(star: Star, extra: Record<string, IUniform> & { alphaScale: IUniform; natural: IUniform }, output: string, card: boolean) {
  const { gain = 1, field_arcmin } = files[`${path(star.id)}.json`]!
  const gas = gasFile(star.id, false)
  // Lengths are in units of the largest semi-axis.
  const axis = Math.max(...star.nebula!.shape.semi_axes_pc)
  const arcmin = star.nebula!.distance_pc * Math.PI / 10800 / axis
  // The gas lies beside the center of the images.
  const extent = 2.5 * Math.tan(field_arcmin / 120 * Math.PI / 180) * star.nebula!.distance_pc / axis
  const colors = volumeColors()
  const { radius, center } = nebulaFrame(star)
  // Hot gas around the young stars, or inside a remnant or the bubble of a star's wind.
  const [north, east] = clusterOffset(star) ?? [center.y, -center.z]
  const { kind, semi_axes_pc: axes } = star.nebula!.shape
  // An X-ray map shows the hot gas itself, and SN 1987A shines in its rings.
  const hotShell = remnantMaps[star.id]?.[0] === 'x-ray' || star.id === SN_1987A_ID
  const core = star.type === 'planetary_nebula' && !(star.id in xrayDark) ? new Vector4(0, 0, 0, 0)
    : star.id === HOMUNCULUS_ID ? new Vector4(0, 0, 0, 0.2)
    : star.id === CRAB_ID ? new Vector4(0, 0, 0, 0.22 * radius / axis)
    : kind === 'wind-shell' && star.id !== M1_67_ID && star.id !== DOLPHIN_ID ? new Vector4(0, 0, 0, 0.45 * Math.min(...axes) / axis)
      : hasCluster(star) || (star.type === 'supernova_remnant' && !hotShell) ? new Vector4(0, north / axis, -east / axis, (hasCluster(star) ? 0.4 : 0.6) * radius / axis) : new Vector4(0, 1e3, 0, 1)
  const packed = gas.focus && packing(gas, gas.focus)
  const exposure = { value: gain }
  const absorption = { value: 1 }
  const steps = { value: gas.steps ?? 96 }
  const widening = axis / (VIEW_DISTANCE * radius)
  const half = gas.half * arcmin
  const depth = (gas.depth ?? 0) * arcmin
  const cells = {
    gasMap: { value: null as Texture | null }, warmMap: { value: null as Texture | null }, warmArea: { value: new Vector4() }, gasEdge: { value: -1 },
    oldMap: { value: null as Texture | null }, oldStart: { value: new Vector3() }, oldScale: { value: new Vector3() }, oldCells: { value: new Vector4() }, fresh: { value: 1 },
    gasStart: { value: new Vector3() }, gasScale: { value: new Vector3() }, gasBox: { value: new Vector4(gas.north * arcmin, -gas.east * arcmin, half, gas.size / 2) },
  }
  const gasPeak = { value: new Vector2(gas.light, gas.dust) }
  const inventedMap = { value: null as Texture | null }
  const invented = { value: 0 }
  const bounds = (file: VolumeFile['gas']) => gasBounds(file, packed, (place) => 1 + widening * (depth + half * place))
  const { boxLow, boxHigh } = bounds(gas)
  const mostSteps = hasHdVolume(star.id) ? gasFile(star.id, true).steps : gas.steps
  let held: Gas | null = null
  /** The cells that fade out, what frees them, and when the new ones were first drawn. */
  let old: Gas | null = null
  let retire: (() => void) | undefined
  let fading = 0
  let brightness = gain
  let opaqueness = 1
  let fade = 1
  function setBounds(files: VolumeFile['gas'][]) {
    const boxes = files.map(bounds)
    boxLow.value.copy(boxes[0]!.boxLow.value)
    boxHigh.value.copy(boxes[0]!.boxHigh.value)
    for (const box of boxes) {
      boxLow.value.min(box.boxLow.value)
      boxHigh.value.max(box.boxHigh.value)
    }
  }
  function endFade() {
    if (!old) return
    old = null
    cells.oldMap.value = null
    cells.fresh.value = 1
    if (held) setBounds([held.file])
    retire?.()
    retire = undefined
  }
  const mesh = new Mesh(new BoxGeometry(extent, extent, extent), new ShaderMaterial({
    uniforms: {
      ...extra, ...colors, ...cells, ...(card && { inventedMap, invented }), naturalColors: { value: naturalColors(star) }, exposure, absorption, steps, core: { value: core }, widening: { value: widening },
      gasDepth: { value: depth }, gasPeak, ...packed, boxLow, boxHigh,
    },
    defines: { ...marchDefines(1, !!packed, mostSteps), FINEST: '1.', ...(card && { CARD: '' }) },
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
    id: star.id,
    cells: gas.size,
    /** Half the width of the cube in pc. */
    half: half * axis,
    ready: () => held !== null,
    /** How long new cells still fade in, in ms. */
    fading: () => !old ? 0 : fading ? Math.max(0, fading + FADE_MS - performance.now()) : FADE_MS,
    /** Shows other cells. With `free`, which is called once the last ones are no longer needed, the new ones fade in. */
    setGas(next: Gas | null, free?: () => void) {
      endFade()
      const last = held
      held = next
      cells.gasMap.value = next?.map ?? null
      cells.warmMap.value = next?.warm ?? null
      if (next) {
        cells.gasStart.value.copy(next.start)
        cells.gasScale.value.copy(next.scale)
        cells.warmArea.value.copy(next.warmArea)
        cells.gasEdge.value = next.edge
        cells.gasBox.value.w = next.cells / 2
        // The finer cells have measures of their own.
        gasPeak.value.set(next.file.light, next.file.dust)
        setBounds([next.file])
      }
      // The card draws only on change, so its cells show at once.
      if (card || !next || !last || !free) {
        free?.()
        return
      }
      old = last
      retire = free
      fading = 0
      cells.fresh.value = 0
      cells.oldMap.value = last.map
      cells.oldStart.value.copy(last.start)
      cells.oldScale.value.copy(last.scale)
      // Cells hold square roots.
      cells.oldCells.value.set(last.edge, last.cells / next.cells, Math.sqrt(last.file.light / next.file.light), Math.sqrt(last.file.dust / next.file.dust))
      setBounds([next.file, last.file])
    },
    /**
     * Takes as many steps as the pixels across the cube and its cells can show, or a share of them. The last pixels fade out, or
     * they would flicker. Returns whether it is large enough to be seen.
     */
    setPixels(pixels: number, share: number): boolean {
      const stepsFor = ({ file, cells }: Gas) => Math.max(LEAST_STEPS, (file.steps ?? 96) * Math.min(1, pixels / file.size, 1.25 * cells / file.size) * share)
      if (old) {
        const now = performance.now()
        fading ||= now
        const part = (now - fading) / FADE_MS
        if (part < 1) cells.fresh.value = part * part * (3 - 2 * part)
        else endFade()
      }
      if (held) steps.value = old ? stepsFor(old) + (stepsFor(held) - stepsFor(old)) * cells.fresh.value : stepsFor(held)
      fade = Math.min(1, Math.max(0, (pixels - UNSEEN_PIXELS) / (CLEAR_PIXELS - UNSEEN_PIXELS)))
      exposure.value = brightness * fade
      absorption.value = opaqueness * fade
      return fade > 0
    },
    setExposure(value: number) {
      brightness = value * gain
      exposure.value = brightness * fade
    },
    /** Shows visible light in the invented colors of this picture (card only), or in natural ones without it. */
    setInvented(picture: Texture | null) {
      inventedMap.value = picture
      invented.value = picture ? gas.invented! : 0
    },
    /** `telescope` colors a band as its telescope's images do; the default follows the app's setting. */
    setBand(view: WavelengthBandId | 'composite', telescope?: boolean) {
      setVolumeBand(colors, star.id === CRAB_ID ? CRAB_BANDS : star.type === 'supernova_remnant' ? REMNANT_BANDS : star.id === HOMUNCULUS_ID ? HOMUNCULUS_BANDS : star.id === DOLPHIN_ID ? DOLPHIN_BANDS : BANDS, view, telescope)
      opaqueness = MOLECULAR_CLOUD_BANDS[view === 'composite' ? 'visible' : view].absorption
      absorption.value = opaqueness * fade
    },
    dispose() {
      endFade()
      mesh.geometry.dispose()
      mesh.material.dispose()
    },
  }
}
export type VolumeMesh = ReturnType<typeof volumeMesh>

/** A volume's dust alone, in half the steps and coarser cells. Drawn before its light, it dims the nebulae behind it. */
function dustMesh({ mesh }: VolumeMesh): Mesh<BoxGeometry, ShaderMaterial> {
  const { uniforms } = mesh.material
  const dust = new Mesh(mesh.geometry, new ShaderMaterial({
    uniforms, defines: { ...marchDefines(0.5, 'focus' in uniforms), FINEST: '2.', DUST: '' },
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

/** The volume in the nebula layer's half-resolution targets. `alphaScale`, `resolveGas` and `natural` are the layer's uniforms. */
export function createMapVolume(
  star: Star, { center, lineOfSight, major }: { center: Vector3; lineOfSight: Vector3; major: Vector3 },
  shared: { alphaScale: IUniform; resolveGas: IUniform; natural: IUniform }, depthRange: number, depthScale: number, level = 1,
): VolumeMesh & { dust?: Mesh } {
  const axis = Math.max(...star.nebula!.shape.semi_axes_pc)
  const volume = volumeMesh(star, { ...shared, level: { value: level }, unitPc: { value: axis } }, `
      layout(location = 1) out vec4 distantLight;
      layout(location = 2) out vec4 highlights;
      uniform float unitPc;
      uniform bool resolveGas;
      void main() {
        float at, open;
        vec3 optical = gasColumn(at, open);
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

/** The volume in the extent card's scene, in pc around the nebula's center. With `natural` on, its visible light is a short exposure. */
export function createCardVolume(star: Star, natural: IUniform = { value: false }): VolumeMesh {
  const volume = volumeMesh(star, { alphaScale: { value: 1 }, natural }, `
      void main() {
        float at, open;
        gl_FragColor = vec4(1. - exp(-gasColumn(at, open)), 1.);
      }
`, true)
  volume.mesh.scale.setScalar(Math.max(...star.nebula!.shape.semi_axes_pc))
  return volume
}
