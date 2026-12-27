import andromedaPhoto from './assets/galaxies/andromeda-galaxy.avif?url&no-inline'
import moonMap from './assets/moons/moon-surface-map.jpg'
import jupiterMap from './assets/radius-comparison/jupiter-map.webp'
import type { Star } from './catalog-model'
import { objectSkyPosition, projectConstellationPosition, type SkyPosition } from './constellations'
import { svgNode } from './glossary-widget'
import { hasNebulaVolume, nebulaFrame } from './nebula-volume'
import type { ObjectPortrait } from './object-portrait'

/** A star at x and y arcminutes from the middle of the view, with its magnitude. */
export type FieldStar = readonly [x: number, y: number, magnitude: number]

/** Things to look at, drawn in arcminutes around the middle of the view with north up and east left. */
export interface TelescopeTarget {
  id: string
  name: string
  /** Widest extent in arcminutes; 0 for a single star. */
  size: number
  /** Bright enough that only a very narrow beam dims it. */
  bright?: boolean
  /** Mean surface brightness in magnitudes per square arcsecond, for what must stand out from the sky. */
  surface?: number
  /** Stars as x, y in arcminutes and magnitude; they stay points at any magnification. */
  stars?: readonly FieldStar[]
  color?: string
  /** A pair's separation in arcseconds. */
  separation?: number
  /** Smallest detail of the picture in arcseconds, below which a closer look shows only its pixels. */
  detail?: number
  mount?(group: SVGGElement): void
  source?: { text: string; url: string }
  /** Drawn from the map's 3D model. */
  modelled?: boolean
  /** Its fixed place among the stars; the Moon and planets have none. */
  sky?: SkyPosition
  /** The map object, left out of the stars around it. */
  objectId?: string
  /** A star cluster, whose size is the width holding half of its stars or light. */
  cluster?: {
    halfOf: 'stars' | 'light'
    /** Stars placed by the map's model; only those fainter than the catalogs reach stand in for an open cluster's. */
    members?(): Promise<FieldStar[]>
    /** Magnitude of a globular cluster's brightest stars. */
    brightest?: number
    /** Dust in front swallows nearly all its visible light. */
    hidden?: boolean
  }
}

const arcminutes = (kilometres: number, distance: number) => Math.atan(kilometres / distance) * 180 / Math.PI * 60
export const MOON_SIZE = arcminutes(3474.8, 384_400)
// Near their closest approaches to Earth.
const JUPITER_SIZE = arcminutes(142_984, 629_000_000)
const SATURN_SIZE = arcminutes(120_536, 1_280_000_000)
const RING_RADII = { outer: 136_775, division: [122_170, 117_580], inner: 91_975, inmost: 74_658, globe: 60_268 } as const
const RINGS_WIDTH = RING_RADII.outer / RING_RADII.globe

const discs = new Map<string, Promise<string>>()
/** The hemisphere of a surface map that faces the viewer, drawn as a full disc. */
function disc(url: string, size: number, limbDarkening: number): Promise<string> {
  let result = discs.get(url)
  if (!result) {
    result = (async () => {
      const image = new Image()
      image.src = url
      await image.decode()
      const width = Math.min(2048, image.naturalWidth), height = width / 2
      const canvas = Object.assign(document.createElement('canvas'), { width, height })
      const context = canvas.getContext('2d', { willReadFrequently: true })!
      context.drawImage(image, 0, 0, width, height)
      const map = context.getImageData(0, 0, width, height).data
      const output = new ImageData(size, size)
      for (let row = 0; row < size; row++) {
        for (let column = 0; column < size; column++) {
          // Just beyond the edge too, so the clipped limb has no dark fringe.
          let x = (column + 0.5) / size * 2 - 1, y = 1 - (row + 0.5) / size * 2
          const radius = Math.hypot(x, y)
          if (radius > 0.999) { x *= 0.999 / radius; y *= 0.999 / radius }
          const z = Math.sqrt(1 - x * x - y * y)
          const u = Math.floor((Math.atan2(x, z) / (2 * Math.PI) + 0.5) * width) % width
          const v = Math.min(height - 1, Math.floor((0.5 - Math.asin(y) / Math.PI) * height))
          const from = (v * width + u) * 4, to = (row * size + column) * 4
          const light = z ** limbDarkening
          for (let channel = 0; channel < 3; channel++) output.data[to + channel] = map[from + channel]! * light
          output.data[to + 3] = 255
        }
      }
      canvas.width = canvas.height = size
      context.putImageData(output, 0, 0)
      return canvas.toDataURL('image/jpeg', 0.9)
    })()
    result.catch(() => discs.delete(url))
    discs.set(url, result)
  }
  return result
}

let clips = 0
function mountDisc(group: SVGGElement, url: string, diameter: number, flattening: number, limbDarkening: number): void {
  const radius = diameter / 2, height = radius * (1 - flattening)
  const id = `telescope-disc-${clips++}`
  const clip = svgNode('clipPath', { id })
  clip.append(svgNode('ellipse', { rx: radius, ry: height }))
  const image = svgNode('image', { x: -radius, y: -height, width: diameter, height: height * 2, preserveAspectRatio: 'none', 'clip-path': `url(#${id})` })
  group.append(clip, image)
  void disc(url, 768, limbDarkening).then((href) => image.setAttribute('href', href), () => {
    image.replaceWith(svgNode('ellipse', { rx: radius, ry: height, class: 'telescope-plain-disc' }))
  })
}

/** Saturn drawn from its measured radii, its rings tipped 20° toward the viewer. */
function mountSaturn(group: SVGGElement): void {
  const radius = SATURN_SIZE / 2
  const { outer, division, inner, inmost, globe } = RING_RADII
  const tilt = Math.sin(20 * Math.PI / 180)
  const rings = (front: boolean) => {
    const id = `telescope-disc-${clips++}`
    const clip = svgNode('clipPath', { id })
    clip.append(svgNode('rect', { x: -3, y: front ? 0 : -3, width: 6, height: 3 }))
    const half = svgNode('g', { 'clip-path': `url(#${id})` })
    const squashed = svgNode('g', { transform: `scale(1 ${tilt})` })
    for (const [from, to, color] of [[outer, division[0], '#a89a7c'], [division[1], inner, '#d9c9a0'], [inner, inmost, '#5e564699']] as const) {
      squashed.append(svgNode('circle', { r: (from + to) / 2 / globe, fill: 'none', stroke: color, 'stroke-width': (from - to) / globe }))
    }
    half.append(squashed)
    return [clip, half]
  }
  const scaled = svgNode('g', { transform: `scale(${radius})` })
  const bands = svgNode('linearGradient', { id: `telescope-disc-${clips++}`, x1: 0, y1: 0, x2: 0, y2: 1 })
  for (const [offset, color] of [[0, '#8f8260'], [0.18, '#c9b585'], [0.34, '#b79f6d'], [0.46, '#ecdcae'], [0.58, '#d9c08a'], [0.75, '#c3ab78'], [1, '#85775a']] as const) {
    bands.append(svgNode('stop', { offset, 'stop-color': color }))
  }
  scaled.append(bands, ...rings(false), svgNode('ellipse', { rx: 1, ry: 0.913, fill: `url(#${bands.id})` }), ...rings(true))
  group.append(scaled)
}

// The photo's scale follows from M 32 and M 110, 24′ and 36.5′ from the galaxy's center.
const ANDROMEDA = { scale: 0.435, width: 600, height: 394, center: [307, 202] } as const
/** Turns a pixel on black into light of that strength, nearly colorless as the eye sees faint light, which adds to whatever lies behind it. */
export function asGlow(data: Uint8ClampedArray, index: number, strength: number): void {
  const gray = 0.213 * data[index]! + 0.715 * data[index + 1]! + 0.072 * data[index + 2]!
  const brightest = Math.max(data[index]!, data[index + 1]!, data[index + 2]!)
  const alpha = gray + 0.15 * (brightest - gray)
  for (let channel = index; channel < index + 3; channel++) data[channel] = alpha > 0 ? 255 * (gray + 0.15 * (data[channel]! - gray)) / alpha : 0
  data[index + 3] = alpha * strength
}

let andromeda: Promise<string> | undefined
/** The photo as a glow that fades out at its edges. Done once: Safari redraws live filters and masks too slowly to follow a slider. */
function grayAndromeda(): Promise<string> {
  andromeda ??= (async () => {
    const image = new Image()
    image.src = andromedaPhoto
    await image.decode()
    const { width, height } = ANDROMEDA
    const canvas = Object.assign(document.createElement('canvas'), { width, height })
    const context = canvas.getContext('2d')!
    context.drawImage(image, 0, 0, width, height)
    const pixels = context.getImageData(0, 0, width, height)
    const { data } = pixels
    for (let index = 0; index < data.length; index += 4) {
      const x = index / 4 % width, y = Math.floor(index / 4 / width)
      const edge = Math.hypot(x / width * 2 - 1, y / height * 2 - 1)
      asGlow(data, index, Math.min(1, Math.max(0, (1 - edge) / 0.45)))
    }
    context.putImageData(pixels, 0, 0)
    return canvas.toDataURL()
  })()
  andromeda.catch(() => { andromeda = undefined })
  return andromeda
}

function mountAndromeda(group: SVGGElement): void {
  const { scale, width, height, center } = ANDROMEDA
  const image = svgNode('image', { x: -center[0] * scale, y: -center[1] * scale, width: width * scale, height: height * scale })
  group.append(image)
  // Without the photo, the view stays an empty sky.
  void grayAndromeda().then((href) => image.setAttribute('href', href), () => {})
}

/** Stars brighter than magnitude 10 within 1.3° of the cluster's center: x and y in arcminutes, V magnitude (SIMBAD, 2026-12-11). */
const PLEIADES = '-6.6,0.9,2.9 -29.6,4.0,3.6 29.1,0.4,3.7 16.0,-14.9,3.9 9.2,10.3,4.2 24.5,-20.8,4.3 -29.9,-1.0,5.1 -18.5,41.9,5.5 30.0,-10.2,5.5 25.0,-43.2,5.6 14.9,-26.1,5.8 -37.4,24.5,6.2 -4.8,0.2,6.3 13.0,-24.5,6.4 -26.7,15.8,6.5 -15.1,-52.1,6.5 -32.3,-15.7,6.6 -40.7,16.3,6.8 -6.7,-10.1,6.8 0.1,-24.0,6.8 16.4,58.4,6.9 -53.1,9.5,6.9 -20.5,-13.5,7.0 -3.9,23.6,7.0 -4.8,19.0,7.0 18.7,-12.9,7.2 -5.6,12.3,7.3 7.5,-8.1,7.3 -47.3,-22.5,7.5 -40.2,-13.7,7.5 -31.1,-16.6,7.5 44.6,-57.6,7.5 10.5,-4.6,7.6 -5.5,-28.1,7.7 -8.5,30.7,7.8 -6.1,26.5,7.8 15.6,4.9,7.9 45.4,28.3,8.0 -33.3,-7.7,8.0 21.4,5.1,8.0 13.7,-76.7,8.1 40.9,-26.2,8.1 10.0,-4.2,8.1 5.9,29.8,8.1 25.1,-21.9,8.1 -36.9,46.7,8.1 -30.2,14.0,8.2 35.1,-16.5,8.2 -5.3,71.9,8.2 44.8,-15.3,8.2 -4.4,-1.1,8.3 -10.6,-75.9,8.3 -0.8,-42.0,8.3 -1.0,7.5,8.4 -23.9,51.6,8.4 -16.8,-11.9,8.4 22.4,54.9,8.4 -19.5,-72.2,8.6 19.5,-20.6,8.6 10.9,59.5,8.7 25.9,-8.6,8.7 -3.8,-0.5,8.7 -6.0,-32.4,8.7 -6.0,-32.3,8.8 10.0,-4.2,8.8 -60.8,-23.9,8.8 36.2,-45.3,8.8 -9.6,34.6,8.9 26.3,25.0,9.0 -3.7,-70.4,9.0 29.6,51.1,9.0 22.5,-48.1,9.0 -30.0,51.2,9.0 -21.6,-3.7,9.1 -5.5,12.3,9.1 35.7,-0.8,9.1 -35.0,44.4,9.1 -39.8,-5.9,9.1 -44.5,-32.8,9.2 -17.4,-65.7,9.2 -57.1,-28.4,9.3 4.7,1.0,9.3 10.0,-4.2,9.3 -70.3,32.0,9.4 4.6,60.6,9.4 -55.7,41.5,9.4 -36.7,63.9,9.4 5.0,72.0,9.4 -15.3,-1.3,9.4 17.9,-10.1,9.4 55.7,-22.4,9.5 -30.3,42.7,9.5 -24.3,35.7,9.5 75.4,19.1,9.5 51.7,23.8,9.5 41.4,14.2,9.6 17.7,-47.2,9.6 30.2,31.8,9.6 45.2,31.5,9.6 -2.3,-9.4,9.6 -2.3,20.2,9.6 -12.9,55.7,9.6 -37.8,-7.5,9.6 13.7,-55.9,9.7 -2.5,-71.5,9.7 24.4,59.8,9.8 21.7,-46.0,9.8 -12.0,10.7,9.9 6.3,-45.0,9.9 -12.2,-60.6,9.9 -40.5,10.0,9.9 18.1,-30.4,9.9 -34.9,-30.6,9.9 12.4,54.1,9.9 -39.7,35.4,9.9 16.4,58.3,10.0 2.2,52.8,10.0 -12.6,41.0,10.0 31.6,-41.9,10.0 5.1,19.9,10.0 1.8,54.6,10.0 12.3,-52.4,10.0'
/** Where the measured stars end and the field's estimated ones begin. */
export const PLEIADES_LIMIT = 10

const MOON: TelescopeTarget = {
  id: 'moon', name: 'Moon', size: MOON_SIZE, bright: true, detail: 2.9, mount: (group) => mountDisc(group, moonMap, MOON_SIZE, 0, 0.1),
  source: { text: 'Moon map: NASA SVS', url: 'https://svs.gsfc.nasa.gov/4720/' },
}

export const TELESCOPE_TARGETS: readonly TelescopeTarget[] = [
  MOON,
  { id: 'jupiter', name: 'Jupiter', size: JUPITER_SIZE, bright: true, mount: (group) => mountDisc(group, jupiterMap, JUPITER_SIZE, 0.065, 0.45),
    source: { text: 'Jupiter map: NASA, ESA, A. Simon, M. H. Wong', url: 'https://science.nasa.gov/asset/hubble/jupiter-global-map-2019/' } },
  { id: 'saturn', name: 'Saturn', size: SATURN_SIZE * RINGS_WIDTH, bright: true, mount: mountSaturn },
  // Magnitudes and separation as seen from Earth; the separation follows the catalog's orbit (ORB6, CIA2022d) to 2026.9.
  { id: 'castor', name: 'Castor (double star)', sky: { ra_deg: 113.6495, dec_deg: 31.8883 }, size: 5.77 / 60, separation: 5.77, color: '#dfe8ff',
    stars: [[-0.02, 0.0436, 1.9], [0.02, -0.0436, 3.0]], source: { text: 'Orbit: ORB6', url: 'https://www.astro.gsu.edu/wds/orb6/orb6orbits.html' } },
  { id: 'pleiades', name: 'Pleiades (star cluster)', sky: { ra_deg: 56.75, dec_deg: 24.12 }, size: 110, color: '#dbe6ff',
    stars: PLEIADES.split(' ').map((star) => star.split(',').map(Number) as [number, number, number]),
    source: { text: 'Star positions: SIMBAD', url: 'https://simbad.cds.unistra.fr/simbad/' } },
  { id: 'andromeda', name: 'Andromeda Galaxy', sky: { ra_deg: 10.6847, dec_deg: 41.269 }, size: 190, surface: 22.2, mount: mountAndromeda,
    source: { text: 'Photo: Adam Evans, CC BY 2.0', url: 'https://commons.wikimedia.org/wiki/File:Andromeda_Galaxy_(with_h-alpha).jpg' } },
]

/** Mean visual surface brightness, in magnitudes per square arcsecond, from total V magnitudes (RC3, de Vaucouleurs et al. 1991) over the catalog's apparent size. */
const GALAXY_SURFACE: Record<string, number> = { 'large-magellanic-cloud': 22.9, 'small-magellanic-cloud': 22.8, 'triangulum-galaxy': 23 }

const portraits = new Map<string, Promise<ObjectPortrait | null>>()
function portrait(object: Star): Promise<ObjectPortrait | null> {
  let result = portraits.get(object.id)
  if (!result) {
    result = import('./object-portrait').then(({ portraitFromEarth }) => portraitFromEarth(object))
    result.catch(() => portraits.delete(object.id))
    portraits.set(object.id, result)
  }
  return result
}

function mountPortrait(group: SVGGElement, object: Star, fallback?: () => SVGElement): void {
  const picture = svgNode('g')
  group.append(picture)
  const instead = () => { if (fallback) picture.append(fallback()) }
  void portrait(object).then((drawn) => {
    if (drawn) picture.append(svgNode('image', { href: drawn.href, x: -drawn.width / 2, y: -drawn.width / 2, width: drawn.width, height: drawn.width }))
    else instead()
  }, instead)
}

/** Horizontal-branch V magnitudes of globular clusters: Harris (1996, 2010 edition). */
const HORIZONTAL_BRANCH: Record<string, number> = {
  '47-tucanae': 14.06, 'omega-centauri': 14.51, 'messier-4': 13.45, 'messier-13': 14.9, 'terzan-5': 22.26,
  'messier-22': 14.15, 'messier-15': 15.83, 'messier-3': 15.64, 'messier-5': 15.07, 'messier-12': 14.6,
  'messier-14': 17.3, 'messier-68': 15.68, 'messier-92': 15.1, 'messier-107': 15.7, 'ngc-2808': 16.22,
  'ngc-3201': 14.76, 'ngc-4833': 15.6, 'ngc-6397': 12.87, 'ngc-6752': 13.7,
  'messier-10': 14.65, 'messier-30': 15.1, 'messier-54': 18.16, 'messier-71': 14.48, 'messier-80': 16.1,
  'ngc-2419': 20.31, 'palomar-5': 17.51,
}
/** Integrated V magnitudes the catalog lacks: SIMBAD, rounded. */
const CLUSTER_LIGHT: Record<string, number> = { 'ngc-3603': 9.1, r136: 9.5 }
/** A globular cluster's brightest red giants outshine its horizontal branch by about this much in V. */
export const GIANT_TIP = 2.8

function clusterTarget(object: Star & { cluster: NonNullable<Star['cluster']> }): TelescopeTarget {
  // The Pleiades have measured stars down to magnitude 10.
  if (object.id === 'pleiades') return { ...TELESCOPE_TARGETS.find(({ id }) => id === 'pleiades')!, id: 'selected' }
  const { half_member_radius_pc: radius, distance_pc: distance } = object.cluster
  const size = 2 * arcminutes(radius, distance)
  const base = { id: 'selected', name: object.name, size, sky: objectSkyPosition(object)!, objectId: object.id, modelled: true }
  const members = () => import('./object-portrait').then(({ clusterStars }) => clusterStars(object))
  if (object.type === 'open_cluster') return { ...base, cluster: { halfOf: 'stars', members } }
  const total = object.cluster.apparent_v ?? CLUSTER_LIGHT[object.id], branch = HORIZONTAL_BRANCH[object.id]
  if (total === undefined) return { ...base, modelled: false, cluster: { halfOf: 'light', hidden: true } }
  // Half of the light falls within the half-light radius.
  const surface = total + 2.5 * Math.log10(2 * Math.PI * (size * 30) ** 2)
  return {
    ...base, surface, mount: (group) => mountPortrait(group, object),
    cluster: { halfOf: 'light', ...branch !== undefined && { members, brightest: branch - GIANT_TIP } },
  }
}

/** Magnitude of a globular cluster's horizontal branch. */
export const horizontalBranch = (id: string) => HORIZONTAL_BRANCH[id]

const WIDEST_FIELD_DEG = 6
const WIDEST_FIELD_TAN = Math.tan(WIDEST_FIELD_DEG * Math.PI / 180)

/** The stars of a collection around a place in the sky, as far out as any view reaches. */
export function starsAround({ sky, objectId }: TelescopeTarget, stars: readonly Star[]): FieldStar[] {
  if (!sky) return []
  return stars.flatMap((star): FieldStar[] => {
    if (star.id === objectId || star.id === 'sun' || typeof star.apparent_mag !== 'number') return []
    const place = objectSkyPosition(star)
    // A quick look at the declination spares most stars the projection.
    if (!place || Math.abs(place.dec_deg - sky.dec_deg) > WIDEST_FIELD_DEG) return []
    const point = projectConstellationPosition(place, sky)
    if (!point || Math.hypot(point.x, point.y) > WIDEST_FIELD_TAN) return []
    return [[point.x * 180 * 60 / Math.PI, point.y * 180 * 60 / Math.PI, star.apparent_mag]]
  })
}

/** A nebula, galaxy or star cluster of the map, drawn from its 3D model as seen from Earth. */
export function modelTarget(object: Star): TelescopeTarget | null {
  if (object.cluster) return clusterTarget({ ...object, cluster: object.cluster })
  const degrees = object.galaxy?.angular_size_deg
  const size = object.nebula?.angular_size_arcmin ?? (degrees ? [degrees[0] * 60, degrees[1] * 60] as const : null)
  if (!size) return null
  // The Andromeda Galaxy has a photo.
  if (object.id === 'andromeda-galaxy') return { ...TELESCOPE_TARGETS.find(({ id }) => id === 'andromeda')!, id: 'selected' }
  const surface = object.nebula?.surface_brightness_mag_arcsec2 ?? object.galaxy?.spheroid?.surface_brightness_v ?? GALAXY_SURFACE[object.id]
  const outline = () => svgNode('ellipse', { rx: size[0] / 2, ry: size[1] / 2, class: 'telescope-outline', 'vector-effect': 'non-scaling-stroke' })
  // The map models only the brightest part of a few wide nebulae, such as the Eagle Nebula; what is drawn counts.
  const { nebula } = object
  const radius = !nebula ? Infinity : hasNebulaVolume(object.id) ? nebulaFrame(object).radius : nebula.shape.mask ? Math.max(...nebula.shape.semi_axes_pc.slice(1)) : Infinity
  const modelled = nebula ? 2 * arcminutes(radius, nebula.distance_pc) : Infinity
  return {
    id: 'selected', name: object.name, modelled: true, sky: objectSkyPosition(object)!, objectId: object.id, size: Math.min(modelled, Math.max(...size)), ...surface !== undefined && { surface },
    // Without a model or WebGL, its size alone.
    mount: (group) => mountPortrait(group, object, outline),
  }
}
