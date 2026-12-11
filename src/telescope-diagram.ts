import { number, svgNode, text } from './glossary-widget'
import { EYE_PUPIL_MM, type TelescopeSetup } from './telescope-optics'

/** How a telescope is built: a lens, a mirror with the eyepiece at its side, or two mirrors folded into a short tube. */
export type TelescopeKind = 'refractor' | 'reflector' | 'compact'
/** The named parts, each of which the card explains in a tooltip. */
export type TelescopePart = 'main' | 'small' | 'eyepiece' | 'eye'

/** Eyepiece, beam and eye share this scale in drawing units per millimetre, so the beam compares with the pupil. */
const EYE_SCALE = 3.2
/** Rays are drawn up to this many times steeper than they are; the drawing would otherwise be a thin line. */
const STEEPER = 2.4
const STEEPEST = 0.3
/** Where a Barlow lens sits before the focus. */
const BARLOW = 14
const EYE_RADIUS = 12 * EYE_SCALE
const PUPIL = EYE_PUPIL_MM / 2 * EYE_SCALE
const IRIS = 25
/** Telescopes with a wide opening for their length get a shorter tube, so the drawing fits. */
const HIGHEST_HALF = 44

type Point = readonly [x: number, y: number]
const polygon = (points: readonly Point[], className: string) =>
  svgNode('path', { d: `M${points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join('L')}Z`, class: className })
const line = (d: string, className: string) => svgNode('path', { d, class: className })

const BADGE_RADIUS = 8
/** A line to the part a name belongs to, ending in a dot on it. It starts at the edge of the name's badge, if it has one. */
function pointer([x, y]: Point, [toX, toY]: Point, gap = BADGE_RADIUS): SVGElement[] {
  const start = gap / Math.hypot(toX - x, toY - y)
  return [line(`M${x + (toX - x) * start},${y + (toY - y) * start}L${toX},${toY}`, 'telescope-pointer'), svgNode('circle', { cx: toX, cy: toY, r: 2, class: 'gw-point' })]
}

/** A name with its number, on an invisible surface wide enough to hit. */
function named(name: string, x: number, y: number, step?: number): SVGElement[] {
  return [svgNode('rect', { x: x - 11, y: y - 12, width: 28 + 7 * name.length, height: 24, fill: 'transparent' }),
    ...step ? [svgNode('circle', { cx: x, cy: y, r: BADGE_RADIUS, class: 'telescope-badge' }), text(String(step), x, y + 4, 'middle', 'planet-diagram-label telescope-badge-number')] : [],
    text(name, step ? x + 13 : x, y + 4, 'start', 'planet-diagram-label gw-strong telescope-name')]
}

/** Centimetres below a metre, metres above. */
const realLength = (millimetres: number, digits = 3) => millimetres < 995 ? `${number(millimetres / 10, digits)} cm` : `${number(millimetres / 1000, digits)} m`
/** Tubes of compact telescopes are about twice as long as they are wide. */
const COMPACT_TUBE = 2.1

/** Starlight through the telescope and the eyepiece into the eye. Its parts respond to the setup, but their sizes are not to one scale. The drawing is 440 units wide and only as high as it needs to be. */
export function telescopeDiagram(setup: TelescopeSetup, build: TelescopeKind, exitBeam: number): { nodes: SVGElement[]; names: Partial<Record<TelescopePart, SVGElement[]>>; height: number; kind: TelescopeKind } {
  const { aperture, focalLength, eyepiece, barlow } = setup
  // Compact telescopes have long focal ratios; a fast one is built as an ordinary reflector.
  const kind = build === 'compact' && focalLength < 6 * aperture ? 'reflector' : build
  const trueSlope = aperture / (2 * focalLength)
  const steeper = Math.min(STEEPER, STEEPEST / trueSlope)
  const slope = steeper * trueSlope
  // A longer focal length draws a longer tube, though not in proportion.
  const length = Math.min(100 + 60 * Math.log10(focalLength / 300), HIGHEST_HALF / slope)
  const half = slope * length

  // From the focus on, everything lies along one line, drawn to the right.
  const beam = exitBeam / 2 * EYE_SCALE
  const focus = BARLOW * (barlow - 1)
  const lens = focus + eyepiece * EYE_SCALE / steeper
  const pupil = lens + 28
  const eye = pupil + 9 * EYE_SCALE
  const barrel = Math.max(beam, 10) + 4
  const barrelStart = barlow > 1 ? -BARLOW - 6 : -9
  const tail = svgNode('g')
  const inside = Math.min(beam, PUPIL)
  tail.append(
    line(`M${barrelStart},${-barrel}H${lens - 4}V${-barrel - 4}H${lens + 6}V${barrel + 4}H${lens - 4}V${barrel}H${barrelStart}Z`, 'telescope-body'),
    svgNode('circle', { cx: eye, r: EYE_RADIUS, class: 'telescope-eye' }),
    line(`M${pupil - 1},${-IRIS}Q${pupil - 21},0 ${pupil - 1},${IRIS}`, 'telescope-eye'),
    polygon([[-BARLOW, -slope * BARLOW], [focus, 0], [lens, beam], [pupil, beam], [pupil, -beam], [lens, -beam], [focus, 0], [-BARLOW, slope * BARLOW]], 'telescope-beam is-center'),
    polygon([[pupil, -inside], [eye + EYE_RADIUS, 0], [pupil, inside]], 'telescope-beam is-center'),
    // Light beside the pupil falls on the iris and is lost.
    ...beam > PUPIL ? [-1, 1].map((side) => polygon([[lens, side * PUPIL], [pupil, side * PUPIL], [pupil, side * beam], [lens, side * beam]], 'telescope-unused')) : [],
    line(`M${pupil},${-IRIS}V${-PUPIL}M${pupil},${PUPIL}V${IRIS}`, 'telescope-iris'),
    line(`M${lens},${-barrel + 1}Q${lens + 7},0 ${lens},${barrel - 1}Q${lens - 7},0 ${lens},${-barrel + 1}Z`, 'telescope-lens'),
    ...barlow > 1 ? [line(`M${-BARLOW - 3},${-barrel + 2}Q${-BARLOW},0 ${-BARLOW - 3},${barrel - 2}H${-BARLOW + 3}Q${-BARLOW},0 ${-BARLOW + 3},${-barrel + 2}Z`, 'telescope-lens')] : [],
    svgNode('circle', { cx: focus, r: 2.5, class: 'gw-marker-solid' }),
  )

  const label = (content: string, x: number, y: number, anchor: 'start' | 'middle' | 'end' = 'start') => text(content, x, y, anchor, 'planet-diagram-label')
  const across = (from: number, to: number, y: number) => line(`M${from},${y - 4}v8M${from},${y}H${to}M${to},${y - 4}v8`, 'telescope-dimension')
  const along = (from: number, to: number, x: number) => line(`M${x - 4},${from}h8M${x},${from}V${to}M${x - 4},${to}h8`, 'telescope-dimension')
  const wideText = realLength(aperture)
  const longText = realLength(kind === 'compact' ? COMPACT_TUBE * aperture : focalLength, 2)
  // The eyepiece's focal length runs from the image to the lens; millimetres, as printed on every eyepiece.
  const eyepieceText = `${number(eyepiece)} mm`
  tail.append(across(focus, lens, -barrel - 10), label(eyepieceText, Math.max(2, (focus + lens) / 2 - 3 * eyepieceText.length), -barrel - 17))
  const nameBelow = EYE_RADIUS + 11, nameAbove = EYE_RADIUS + 13
  /** Places the eyepiece and the eye to the right of the focus and names them. */
  const viewer = (x: number, y: number, nameFrom = 0) => {
    tail.setAttribute('transform', `translate(${x} ${y})`)
    const name = Math.max(nameFrom, x + lens - 34)
    return {
      eyepiece: [...pointer([name, y + nameBelow], [x + (barrelStart + lens) / 2, y + barrel - 2]), ...named(barlow > 1 ? 'Eyepiece and Barlow' : 'Eyepiece', name, y + nameBelow, 2)],
      eye: named('Your eye', x + eye - 28, y - nameAbove, 3),
    }
  }

  if (kind === 'reflector') {
    // Pointed at the sky: the light falls down the tube, and the flat mirror sends the last part of its path out of the side.
    const axis = 146, mirror = 184
    const tube = 118 + 34 * Math.log10(focalLength / 300)
    // The eyepiece sits low enough for the eye and its name to fit above it.
    const wide = slope * tube, turned = Math.max(wide + 14, tube - mirror + nameAbove + 11)
    const flat = mirror - (tube - turned), focusX = axis + turned
    const meets = (side: number) => side * slope * turned / (1 - side * slope)
    const [near, far] = [meets(-1), meets(1)]
    const opening = barrel + 2, front = Math.min(mirror - tube, flat - opening - 6)
    const left = axis - wide - 4, right = axis + wide + 4
    return { kind, height: mirror + 32, nodes: [
      line(`M${right},${front}V${flat - opening}M${right},${flat + opening}V${mirror + 12}H${left}V${front}`, 'telescope-body telescope-tube'),
      polygon([[axis - wide, 2], [axis - wide, mirror], [axis + wide, mirror], [axis + wide, 2]], 'telescope-beam is-center'),
      polygon([[axis - wide, mirror], [axis - far, flat + far], [axis - near, flat + near], [axis + wide, mirror]], 'telescope-beam is-center'),
      polygon([[axis - far, flat + far], [focusX - BARLOW, flat + slope * BARLOW], [focusX - BARLOW, flat - slope * BARLOW], [axis - near, flat + near]], 'telescope-beam is-center'),
      line(`M${axis - wide},${mirror}Q${axis},${mirror + 10} ${axis + wide},${mirror}`, 'telescope-mirror'),
      line(`M${axis - far - 3},${flat + far + 3}L${axis + far + 3},${flat - far - 3}`, 'telescope-mirror'),
      line(`M${axis},4V22M${axis - 5},16L${axis},22L${axis + 5},16`, 'telescope-arrow'),
      label('Light', right + 6, 13),
      along(front, mirror + 12, left - 12), label(longText, left - 19, mirror - 20, 'end'),
      across(axis - wide, axis + wide, mirror + 24), label(wideText, axis + wide + 9, mirror + 28),
      tail,
    ], names: {
      main: [...pointer([right + 16, mirror + 2], [axis + wide - 5, mirror + 2]), ...named('Main mirror', right + 16, mirror + 2, 1)],
      small: [...pointer([left - 19, flat + 3], [axis - far, flat + far], 0), svgNode('rect', { x: left - 92, y: flat - 14, width: 76, height: 34, fill: 'transparent' }),
        ...['Small flat', 'mirror'].map((content, index) => text(content, left - 22, flat + 14 * index, 'end', 'planet-diagram-label gw-strong telescope-name'))],
      ...viewer(focusX, flat, right + 16),
    } }
  }

  // The arrow marks where the light comes in.
  const light = (to: number, axis: number, height: number) => [
    polygon([[16, axis - height], [to, axis - height], [to, axis + height], [16, axis + height]], 'telescope-beam is-center'),
    line(`M21,${axis}H45M39,${axis - 5}L45,${axis}L39,${axis + 5}`, 'telescope-arrow'),
    label('Light', 16, axis - height - 5),
    along(axis - height, axis + height, 6), label(wideText, 1, axis + height + 16),
  ]
  if (kind === 'compact') {
    // The small mirror sits at the front and sends the light back through a hole in the main mirror.
    const front = 80
    const height = 40 + 12 * Math.log10(aperture / 50)
    const mirror = front + 2.6 * height
    const focusX = mirror + 30, smallAt = front + 8
    const smallHalf = slope * (focusX - smallAt)
    const axis = Math.max(height + 32, nameAbove + 12), names = axis + Math.max(height + 15, nameBelow + 16)
    return { kind, height: names + 12, nodes: [
      line(`M${front},${axis - height - 4}H${mirror + 10}V${axis - barrel - 2}H${focusX - 6}M${front},${axis + height + 4}H${mirror + 10}V${axis + barrel + 2}H${focusX - 6}`, 'telescope-body telescope-tube'),
      ...light(mirror, axis, height),
      polygon([[mirror, axis - height], [smallAt, axis - smallHalf], [smallAt, axis + smallHalf], [mirror, axis + height]], 'telescope-beam is-center'),
      polygon([[smallAt, axis - smallHalf], [focusX - BARLOW, axis - slope * BARLOW], [focusX - BARLOW, axis + slope * BARLOW], [smallAt, axis + smallHalf]], 'telescope-beam is-center'),
      line(`M${mirror},${axis - height}Q${mirror + 6},${axis - height / 2} ${mirror + 6},${axis - barrel}M${mirror},${axis + height}Q${mirror + 6},${axis + height / 2} ${mirror + 6},${axis + barrel}`, 'telescope-mirror'),
      line(`M${smallAt},${axis - smallHalf - 2}Q${smallAt + 4},${axis} ${smallAt},${axis + smallHalf + 2}`, 'telescope-mirror'),
      across(front, mirror + 10, axis - height - 14), label(longText, (front + mirror + 10) / 2, axis - height - 20, 'middle'),
      tail,
    ], names: {
      main: [...pointer([mirror - 22, names], [mirror + 1, axis + height - 5]), ...named('Main mirror', mirror - 22, names, 1)],
      small: [...pointer([front + 8, names - 7], [smallAt + 1, axis + smallHalf - 2], 0), ...named('Small mirror', front - 22, names)],
      ...viewer(focusX, axis),
    } }
  }

  const front = 64, focusX = front + length
  const narrows = focusX - 30
  const axis = Math.max(half + 32, nameAbove + 12)
  return { kind, height: axis + Math.max(half + 32, nameBelow + 12), nodes: [
    line([-1, 1].map((side) => `M${front - 6},${axis + side * (half + 4)}H${narrows}V${axis + side * (barrel + 2)}H${focusX - 4}`).join(''), 'telescope-body telescope-tube'),
    ...light(front, axis, half),
    polygon([[front, axis - half], [focusX - BARLOW, axis - slope * BARLOW], [focusX - BARLOW, axis + slope * BARLOW], [front, axis + half]], 'telescope-beam is-center'),
    line(`M${front},${axis - half - 1}Q${front + 9},${axis} ${front},${axis + half + 1}Q${front - 9},${axis} ${front},${axis - half - 1}Z`, 'telescope-lens'),
    across(front - 6, focusX - 4, axis - half - 14), label(longText, (front + focusX) / 2 - 5, axis - half - 20, 'middle'),
    tail,
  ], names: {
    main: [...pointer([front + 2, axis + half + 20], [front, axis + half - 3]), ...named('Main lens', front + 2, axis + half + 20, 1)],
    ...viewer(focusX, axis),
  } }
}
