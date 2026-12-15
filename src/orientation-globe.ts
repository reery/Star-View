import { Quaternion, Vector3 } from 'three'
import { skyGridDirection, type SkyGridMode } from './sky-grid'
import { svgNode } from './spectral-chart'

/** Globe radius in SVG units; the drawing is centered on 0, 0. */
const RADIUS = 46
const MERIDIAN_STEP_DEG = 45
const PARALLELS_DEG = [-45, 45]
/** Pole letters sit just outside the surface. */
const POLE_LABEL_DISTANCE = 1.16
const GALACTIC_CENTER = skyGridDirection('galactic', 0, 0)

/**
 * A small globe of sky directions that turns with the camera. A dot on its surface marks the direction of the selected object
 * from the origin, and a faint arrow from the center points to the galactic center.
 */
export function createOrientationGlobe(host: HTMLElement) {
  const svg = svgNode('svg', { viewBox: '-50 -50 100 100', 'aria-hidden': 'true' })
  const path = (className: string) => svgNode('path', { class: className })
  const back = path('globe-line is-far')
  const front = path('globe-line')
  const equator = path('globe-line is-equator')
  const dot = svgNode('circle', { class: 'globe-dot', r: 3.4 })
  const arrow = path('globe-arrow')
  // The celestial poles, labeled in the equatorial frame only.
  const poles = ([['N', 90], ['S', -90]] as const).map(([text, latitude]) => ({
    label: svgNode('text', { class: 'globe-pole', dy: '0.35em' }, text),
    direction: skyGridDirection('equatorial', 0, latitude),
  }))
  svg.append(svgNode('circle', { class: 'globe-sphere', r: RADIUS }), back, front, equator, arrow, ...poles.map(({ label }) => label), dot)
  host.append(svg)

  let curves: Vector3[][] = []
  let equatorCurve: Vector3[] = []
  let orientation: Quaternion | null = null
  let selected: Vector3 | null = null
  const drawnOrientation = new Quaternion()
  let linesDirty = true
  const right = new Vector3()
  const up = new Vector3()
  const toward = new Vector3()
  const point = new Vector3()
  const place = (direction: Vector3) => `${(direction.dot(right) * RADIUS).toFixed(1)} ${(-direction.dot(up) * RADIUS).toFixed(1)}`

  /** Path data for a curve's runs on the near or far side of the globe. */
  function sideRuns(directions: readonly Vector3[], near: boolean): string {
    let d = '', open = false
    for (const direction of directions) {
      const shown = direction.dot(toward) >= 0 === near
      if (shown) d += `${open ? 'L' : 'M'}${place(direction)}`
      open = shown
    }
    return d
  }
  /** The open head matches the arrows of the Direction of motion graph, and like theirs is left out when the arrow points almost along the view. */
  function arrowPath(): string {
    const x = GALACTIC_CENTER.dot(right) * RADIUS, y = -GALACTIC_CENTER.dot(up) * RADIUS
    const length = Math.hypot(x, y)
    const shaft = `M0 0L${x.toFixed(1)} ${y.toFixed(1)}`
    if (length < 8) return shaft
    const ux = x / length, uy = y / length
    return `${shaft}M${(x - 6 * ux - 3.4 * uy).toFixed(1)} ${(y - 6 * uy + 3.4 * ux).toFixed(1)}L${x.toFixed(1)} ${y.toFixed(1)}L${(x - 6 * ux + 3.4 * uy).toFixed(1)} ${(y - 6 * uy - 3.4 * ux).toFixed(1)}`
  }

  function draw(): void {
    if (host.hidden || !orientation) return
    if (linesDirty || !drawnOrientation.equals(orientation)) {
      linesDirty = false
      drawnOrientation.copy(orientation)
      right.set(1, 0, 0).applyQuaternion(orientation)
      up.set(0, 1, 0).applyQuaternion(orientation)
      toward.set(0, 0, 1).applyQuaternion(orientation)
      front.setAttribute('d', curves.map((curve) => sideRuns(curve, true)).join(''))
      back.setAttribute('d', [...curves, equatorCurve].map((curve) => sideRuns(curve, false)).join(''))
      equator.setAttribute('d', sideRuns(equatorCurve, true))
      arrow.setAttribute('d', arrowPath())
      for (const { label, direction } of poles) {
        label.setAttribute('transform', `translate(${place(point.copy(direction).multiplyScalar(POLE_LABEL_DISTANCE))})`)
        const depth = direction.dot(toward)
        label.classList.toggle('is-far', depth < 0)
        // Looking almost along the axis, the far letter would collide with the near one.
        label.style.visibility = depth < -0.98 ? 'hidden' : ''
      }
    }
    dot.toggleAttribute('hidden', !selected)
    if (!selected) return
    // The origin itself has no direction and stays at the center.
    point.copy(selected).normalize()
    dot.setAttribute('transform', `translate(${place(point)})`)
    dot.classList.toggle('is-far', point.dot(toward) < -1e-6)
  }

  return {
    setMode(mode: SkyGridMode): void {
      host.hidden = mode === 'off'
      if (mode === 'off') return
      for (const { label } of poles) label.toggleAttribute('hidden', mode !== 'equatorial')
      const steps = (from: number, to: number, at: (degrees: number) => Vector3) => Array.from({ length: (to - from) / 10 + 1 }, (_, index) => at(from + index * 10))
      const parallel = (latitude: number) => steps(0, 360, (longitude) => skyGridDirection(mode, longitude, latitude))
      curves = PARALLELS_DEG.map(parallel)
      for (let longitude = 0; longitude < 360; longitude += MERIDIAN_STEP_DEG) curves.push(steps(-90, 90, (latitude) => skyGridDirection(mode, longitude, latitude)))
      equatorCurve = parallel(0)
      linesDirty = true
      draw()
    },
    /** Draws the dot like the object's dot in lists: its map color, with a black center for a black hole. */
    setObject(color: string, blackHole: boolean): void {
      dot.style.color = color
      dot.classList.toggle('is-black-hole', blackHole)
    },
    /** Takes the live camera orientation and the selected object's offset from the origin, on each drawn frame. */
    update(nextOrientation: Quaternion, nextSelected: Vector3 | null): void {
      orientation = nextOrientation
      selected = nextSelected
      draw()
    },
  }
}
