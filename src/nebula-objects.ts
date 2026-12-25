import { Vector3, type OrthographicCamera } from 'three'
import { galacticToWorld, starDisplayColor } from './astronomy'
import { equatorialToGalacticPc, type Star } from './catalog-model'
import { overlaps, type LabelRect } from './label-layout'
import { FLAME_ID, flamePosition } from './flame-nebula'
import { nebulaBasis } from './nebula-layer'
import { svgNode } from './spectral-chart'
import { isCircumstellarNebula } from './wavelength-vision'

interface Landmark {
  name: string
  position: Vector3
  color?: string
  placement?: string
}

// SIMBAD 2MASS designations from catalog-work/object-designations/extended.csv
// (vdB illuminators), the Bajamar Star's designation in the nebula catalog, and SIMBAD
// for the last eight (HD 5005 has only a WISE designation there).
const skySources: Record<string, [string, string]> = {
  'ic-4603': ['HD 147889', '16252430-2427565'],
  'iris-nebula': ['HD 200775', '21013691+6809476'],
  'ngc-1333': ['BD+30 549', '03291977+3124572'],
  'ic-348': ['HD 281159', '03443419+3209462'],
  'ngc-2071': ['HD 290861', '05470791+0017559'],
  'north-america-nebula': ['Bajamar Star', '20555125+4352246'],
  'pacman-nebula': ['HD 5005', '00524928+5637386'],
  'wizard-nebula': ['DH Cephei', '22465410+5805033'],
  'monkey-head-nebula': ['HD 42088', '06093957+2029153'],
  'tadpole-nebula': ['HD 242908', '05222930+3330503'],
  'running-chicken-nebula': ['HD 101205', '11382038-6322219'],
  'seagull-nebula': ['HD 53367', '07042551-1027156'],
  'cocoon-nebula': ['BD+46 3474', '21532885+4715595'],
  'cave-nebula': ['HD 217086', '22564717+6243376'],
}

// The source of a central cavity or outflow is placed at the model origin.
const centralSources: Record<string, string> = {
  'trifid-nebula': 'HD 164492 A', 'sh-2-106': 'S106 IR', 'abell-35': 'LW Hydrae',
  'bubble-nebula': 'BD+60 2522', 'elephants-trunk-nebula': 'HD 206267',
  'rosette-nebula': 'NGC 2244', 'heart-nebula': 'IC 1805', 'soul-nebula': 'IC 1848',
}

const projected = 'Sky position projected at the nebula’s distance.'
const centered = 'Shown at the model center.'

function modelObjects(star: Star, center: Vector3): Landmark[] {
  const { shape, position_source, illuminating_stars, illuminating_star_links } = star.nebula!
  if (shape.pillars) {
    const local = ([north, east, depth]: [number, number, number, ...number[]]) => new Vector3(depth, north, -east)
    const result = [{ name: 'NGC 6611', position: local(shape.pillars.light_pc) }]
    for (const { name, points } of shape.pillars.columns) {
      if (name === 'Spire' || /^Pillar \d+$/.test(name)) result.push({ name, position: local(points.at(-1)!) })
    }
    return result
  }
  if (star.id === 'w51') {
    // The catalog places the origin midway between G49.5−0.4 and G49.1−0.4.
    const offset = center.length() * Math.tan(0.2 * Math.PI / 180)
    return ['W51A', 'W51B'].map((name, i) => ({ name, position: new Vector3(0, 0, i ? offset : -offset), placement: projected }))
  }
  const sky = skySources[star.id]
  if (sky) {
    const [name, id] = sky
    // JHHMMSSss±DDMMSSs encodes hundredths of a time second and tenths of an arcsecond.
    const ra = 15 * (Number(id.slice(0, 2)) + Number(id.slice(2, 4)) / 60 + Number(id.slice(4, 8)) / 360000)
    const dec = (id[8] === '-' ? -1 : 1) * (Number(id.slice(9, 11)) + Number(id.slice(11, 13)) / 60 + Number(id.slice(13)) / 36000)
    const direction = galacticToWorld(equatorialToGalacticPc(ra, dec, 1))
    const { lineOfSight, major, minor } = nebulaBasis(center, new Vector3(), 0)
    const scale = center.length() / direction.dot(lineOfSight)
    return [{ name, position: new Vector3(0, direction.dot(major) * scale, -direction.dot(minor) * scale), placement: projected }]
  }
  const central = centralSources[star.id]
  if (central || position_source.includes('(illuminating star)') ||
      (!illuminating_star_links?.length && (star.type === 'planetary_nebula' || isCircumstellarNebula(star)))) {
    return [{ name: central ?? illuminating_stars.split(' (')[0]!, position: new Vector3(), placement: centered }]
  }
  return []
}

/** Determine availability immediately. Resolve missing linked catalogs only on demand. */
export function nebulaObjects(star: Star, active: Star[], load: (catalog: string) => Promise<Star[]>) {
  const { shape, remnant, illuminating_star_links = [] } = star.nebula!
  const center = galacticToWorld(star)
  const modeled = modelObjects(star, center)
  if (modeled.length) return async () => modeled

  const links = [...illuminating_star_links]
  const compact = remnant?.neutron_star ?? remnant?.black_hole
  if (compact) links.push({ ...compact, catalog: 'compact-remnants' })
  if (remnant?.surviving_star) links.push(remnant.surviving_star)
  if (star.id === 'orion-nebula') {
    // The illuminating-star link covers C. Include the other three Trapezium primaries.
    for (const letter of ['a', 'b', 'd']) links.push({
      catalog: 'western-constellation-stars', id: 'trapezium-theta1-orionis-' + letter, name: 'theta1 Orionis ' + letter.toUpperCase(),
    })
  }
  if (star.id === 'ic-4592') links.push({ catalog: 'naked-eye-stars', id: 'hd-145502a', name: 'Nu Scorpii A' })
  const cluster = {
    'carina-nebula': 'trumpler-14', 'tarantula-nebula': 'r136', 'rcw-49': 'westerlund-2',
  }[star.id]
  if (cluster) links.push({ catalog: 'star-clusters', id: cluster, name: '' })

  // Supplement named sources with physically nearby objects in the active catalog.
  const radius = Math.max(...shape.semi_axes_pc)
  const nearby = links.length >= 4 ? [] : active.filter((s) => s.id !== star.id && (s.nebula || s.cluster || s.type === 'star' || s.type === 'pulsar') &&
    Math.abs(s.x_pc - star.x_pc) <= 1.2 * radius &&
    Math.hypot(s.x_pc - star.x_pc, s.y_pc - star.y_pc, s.z_pc - star.z_pc) <= 1.2 * radius)
  if (!links.length && !nearby.length) return null

  return async () => {
    // The card's axes are depth, Galactic north and negative east. The gas
    // already has its position angle applied, so don't rotate the stars again.
    const { lineOfSight, major, minor } = nebulaBasis(center, new Vector3(), 0)
    const objects: Landmark[] = star.id === FLAME_ID ? [
      { name: 'Horsehead (B33)', position: flamePosition(0, 0, -1.76) },
      { name: 'Flame (NGC 2024)', position: flamePosition(-4.14, -0.68, 0) },
      { name: 'IC 434', position: flamePosition(1, 0.3, 1.3) },
    ] : []
    function add(record: Star, linked: boolean, name = record.name) {
      const delta = galacticToWorld(record).sub(center)
      const position = new Vector3(delta.dot(lineOfSight), delta.dot(major), -delta.dot(minor))
      // Linked sources can have independent distances with errors larger than the cloud.
      const project = linked && Math.abs(position.x) > shape.semi_axes_pc[0]
      if (project) {
        position.multiplyScalar(center.length() / (center.length() + position.x))
        position.x = 0
      }
      if (!linked && objects.some((o) => o.name === name || o.position.distanceTo(position) < radius * 0.04)) return
      objects.push({ name, position, color: starDisplayColor(record, 'exaggerated').getStyle(), placement: project ? projected : undefined })
    }
    for (const { catalog, id, name } of links) {
      const record = active.find((s) => s.id === id) ?? (await load(catalog)).find((s) => s.id === id)
      if (record) add(record, true, name || record.name)
    }
    nearby.sort((a, b) => (a.apparent_mag ?? Infinity) - (b.apparent_mag ?? Infinity))
    for (const record of nearby) {
      if (objects.length >= 5) break
      if (!links.some((l) => l.id === record.id)) add(record, false)
    }
    return objects
  }
}

export function objectLabels(svg: SVGSVGElement, objects: Landmark[]) {
  const markers = objects.map(({ name, color, position }) => {
    const line = svgNode('path')
    const dot = svgNode('circle', { r: 3, color: color ?? '#a6dcff' })
    const label = svgNode('text', {}, name.replace('theta1 Orionis', 'θ¹ Orionis'))
    const group = svgNode('g')
    group.append(line, dot, label)
    svg.append(group)
    return { position, line, dot, label, group, width: label.getComputedTextLength(), x: 0, y: 0 }
  })
  const point = new Vector3()
  return (camera: OrthographicCamera, size: number) => {
    const occupied: LabelRect[] = []
    const visible = markers.filter((marker) => {
      // Match the puff shader's perspective divide, including zoom.
      point.copy(marker.position).applyMatrix4(camera.matrixWorldInverse)
      const w = -point.z / camera.position.length()
      point.applyMatrix4(camera.projectionMatrix)
      const x = marker.x = size * (1 + point.x / w) / 2
      const y = marker.y = size * (1 - point.y / w) / 2
      const inside = w > 0 && x > 3 && x < size - 3 && y > 3 && y < size - 3
      marker.group.style.display = inside ? '' : 'none'
      if (inside) occupied.push({ left: x - 5, right: x + 5, top: y - 5, bottom: y + 5 })
      return inside
    })
    if (!visible.length) return
    const midX = visible.reduce((sum, m) => sum + m.x, 0) / visible.length
    const midY = visible.reduce((sum, m) => sum + m.y, 0) / visible.length
    // Give the outermost points first choice of their outward-facing corners.
    const distance = (m: typeof visible[number]) => Math.hypot(m.x - midX, m.y - midY)
    visible.sort((a, b) => distance(b) - distance(a))
    const reach = Math.min(64, size * 0.18)
    for (const { x, y, width, dot, line, label } of visible) {
      dot.setAttribute('cx', String(x))
      dot.setAttribute('cy', String(y))
      // Fan out close pairs, keeping the scale bar and reset control clear.
      const dx = x >= midX ? 1 : -1
      const dy = y <= midY ? -1 : 1
      // Without a free slot, the label takes the last candidate.
      let box!: LabelRect
      placement: for (const distance of [reach, reach + 24, reach + 48, reach + 72]) {
        for (const side of [dx, -dx]) {
          const left = Math.max(10, Math.min(size - width - 10, x + (side > 0 ? reach : -width - reach)))
          for (const direction of [dy, -dy]) {
            const top = Math.max(8, Math.min(size - 60, y + direction * distance - 8))
            box = { left, right: left + width, top, bottom: top + 16 }
            if (!occupied.some((other) => overlaps(box, other))) break placement
          }
        }
      }
      occupied.push({ ...box, top: box.top - 5, bottom: box.bottom + 5 })
      const right = x < (box.left + box.right) / 2
      const endX = right ? box.left + 10 : box.right - 10
      const endY = box.top + (y > box.top ? 18 : -2)
      line.setAttribute('d', `M${x} ${y} L${endX + (right ? -12 : 12)} ${endY} H${endX}`)
      label.setAttribute('x', String(box.left))
      label.setAttribute('y', String(box.top + 12))
    }
  }
}
