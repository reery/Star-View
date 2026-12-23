import { Box3, Vector3 } from 'three'
import { galacticToWorld } from './astronomy'
import { dustGeometry, type Star } from './catalog-model'
import { nebulaBasis } from './nebula-layer'

// Diffuse even where it stands out, and lit by fluorescence in the ultraviolet.
export const EOS_ID = 'eos-cloud'

// IC 2631 (ESO image eso1605a). A soft, unresolved patch of blue
// reflection around HD 97300, with illustrative intensity and falloff.
const ic2631 = new Vector3().setFromSphericalCoords(1, (90 + 14.901) * Math.PI / 180, (90 + 297.027) * Math.PI / 180)
// HR 5999 and HR 6000 illuminate Lupus III.
const lupusIII = new Vector3().setFromSphericalCoords(1, (90 - 9.385) * Math.PI / 180, (90 + 339.536) * Math.PI / 180)
export function reflectionWeight(direction: Vector3) {
  return Math.exp((Math.max(direction.dot(ic2631), direction.dot(lupusIII)) / direction.length() - 1) / 0.00004)
}

// Each Cahlon sample has three square-root stretched survey contrasts.
// Use the same weights on the map and in the rotating model.
export function cloudContrast(weights: string, index: number, tracer: number) {
  return parseInt(weights[3 * index + tracer]!, 16) / 15
}

/** A cloud's dust, as soft balls in world coordinates. */
export interface CloudSamples {
  count: number
  centers: Float32Array
  /** Per sample: radius in pc and opacity. */
  shapes: Float32Array
  /** Whether its samples carry the contrasts of survey maps. */
  surveyed: boolean
}

function hash32(value: number): number {
  value = Math.imul(value ^ value >>> 16, 0x21f0aaad)
  value = Math.imul(value ^ value >>> 15, 0x735a2d97)
  return (value ^ value >>> 15) >>> 0
}

function hashUnit(seed: number, index: number): number {
  return hash32(seed ^ Math.imul(index + 1, 0x9e3779b1)) / 0x100000000
}

export function sampleCloud(star: Star): CloudSamples {
  const cloud = dustGeometry(star)
  if (!cloud) throw new Error(`No dust geometry: ${star.id}`)
  const points = cloud.sample_points_pc
  const count = points.length / 3
  const centers = new Float32Array(count * 3)
  const shapes = new Float32Array(count * 2)
  const weights = cloud.survey_weights
  const densityContrast = cloud.peak_density_cm3 && cloud.mean_density_cm3
    ? Math.min(1, Math.log10(cloud.peak_density_cm3 / cloud.mean_density_cm3 + 1) / 1.5) : 0
  for (let index = 0; index < count; index++) {
    // Galactic (x, y, z) maps to Three.js world (x, z, -y).
    centers[index * 3] = points[index * 3]!
    centers[index * 3 + 1] = points[index * 3 + 2]!
    centers[index * 3 + 2] = -points[index * 3 + 1]!
    shapes[index * 2] = weights ? cloud.radius_pc ?? 1.65 : 1.65 + 1.25 * hashUnit(cloud.catalog_id + 0x51f15e, index) + 0.45 * densityContrast
    shapes[index * 2 + 1] = weights ? surveyOpacity(star.id, weights, index, 0) : cloud.opacity * (0.52 + 0.48 * hashUnit(cloud.catalog_id + 0xb5297a4d, index))
  }
  return { count, centers, shapes, surveyed: !!weights }
}

export function surveyOpacity(id: string, weights: string, index: number, tracer: number) {
  const contrast = cloudContrast(weights, index, tracer)
  // Eos is diffuse even where it stands out in the infrared.
  if (id === EOS_ID && tracer === 0) return 0.008 + 0.055 * contrast ** 2
  return tracer === 0 ? 0.03 + 0.45 * contrast ** 2 : 0.85 * contrast ** 2
}

/** Project the parent voxels onto local Galactic axes. For a region, take the
 * same cone through the cloud that the selection outline marks on the map. */
export function cloudExtent(star: Star, lookup: (id: string) => Star | undefined) {
  const region = star.dark_nebula
  const members = region?.members?.map((id) => lookup(id)!.molecular_cloud!)
  const parent = !members && !region?.geometry && region?.parent_cloud_id ? lookup(region.parent_cloud_id)?.molecular_cloud : undefined
  // Each member's samples are already shuffled. Interleave them in proportion
  // so the card's preview prefix covers the whole complex.
  const order = members?.flatMap((part, m) => Array.from({ length: part.sample_points_pc.length / 3 },
    (_, k) => [m, 3 * k, 3 * k / part.sample_points_pc.length] as const)).sort((a, b) => a[2] - b[2])
  const cloud = members && order ? {
    sample_points_pc: order.flatMap(([m, k]) => members[m]!.sample_points_pc.slice(k, k + 3)),
    survey_weights: order.map(([m, k]) => members[m]!.survey_weights!.slice(k, k + 3)).join(''),
    radius_pc: undefined,
  } : parent ?? dustGeometry(star)
  if (!cloud?.survey_weights || (parent && !parent.regions?.includes(star.id))) return
  const { lineOfSight, major, minor } = nebulaBasis(galacticToWorld(star), new Vector3(), 0)
  const local = (p: Vector3) => new Vector3(p.dot(lineOfSight), p.dot(major), -p.dot(minor))
  const cone = region ? Math.cos(region.angular_diameter_arcmin * Math.PI / 21600) : -1
  const points = cloud.sample_points_pc
  const positions: Vector3[] = []
  const indices: number[] = []
  const reflection: number[] = []
  const bounds = new Box3()
  const p = new Vector3()
  const walls = region?.geometry?.near_ir
  for (let i = 0; i < points.length; i += 3) {
    p.set(points[i]!, points[i + 2]!, -points[i + 1]!)
    if (parent && p.dot(lineOfSight) < cone * p.length()) continue
    const position = local(p)
    bounds.expandByPoint(position)
    positions.push(position)
    indices.push(i / 3)
    reflection.push(walls ? parseInt(walls[i / 3]!, 16) / 15 : reflectionWeight(p))
  }
  if (!indices.length) return
  const center = bounds.getCenter(p)
  for (const position of positions) position.sub(center)
  // Include the one-parsec cells, excluding the renderer’s soft edges.
  const radius = cloud.radius_pc ?? 1.65
  const size = bounds.getSize(new Vector3()).addScalar(cloud.radius_pc ?? 1)
  const labels = (region?.members ?? star.molecular_cloud?.regions ?? []).flatMap((id) => {
    const child = lookup(id)
    return child ? [{ name: child.name, position: local(galacticToWorld(child)).sub(center) }] : []
  })
  return { radius, positions, indices, reflection, weights: cloud.survey_weights, dimensions: [size.z, size.y, size.x], labels }
}

export type CloudExtent = NonNullable<ReturnType<typeof cloudExtent>>
