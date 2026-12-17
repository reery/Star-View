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
