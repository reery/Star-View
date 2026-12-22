import { Vector3 } from 'three'
import { LIGHT_YEARS_PER_PARSEC } from './astronomy'
import { eclipticVectorToWorld } from './earth-orbit'
import { significant } from './format'
import { clamp, reducedMotion, svgNode } from './glossary-widget'
import { MAS_IN_RADIANS } from './parallax-model'
import { AU_PER_PARSEC } from './star-systems'
import type { SkyPhoto, StarViewer } from './viewer'

type Project = Parameters<NonNullable<Parameters<StarViewer['setOverlay']>[0]>>[0]
type Point = { x: number; y: number }

const pole = eclipticVectorToWorld(new Vector3(0, 0, 1)).normalize()
/** The widest enlarged orbit at which nearer stars still stay out of the way; farther stars are magnified first. */
const WIDE_ORBIT_PC = 3, MAX_MAGNIFICATION = 6
/** A star's image in Gaia, and one of its detector's pixels, in milliarcseconds. */
const GAIA_BLUR = 100, GAIA_PIXEL = 58.9
const BLUE = '#79d4ff', AMBER = '#ffc282'

export interface SkyState {
  /** Stand on Earth, or look at the Sun, the orbit and the star from the side. */
  from: 'earth' | 'outside'
  /** The two photos can be taken and measured. */
  measuring: boolean
  name: string
  color: string
  months: readonly [string, string]
  parallaxMas: number
  /** The star's disc and the telescope's error, as shares of half the jump. */
  disc: number
  fuzz: number
  /** The measured distance and its range in light-years, once the photos are taken. */
  measured: { ly: number; nearestLy: number; farthestLy: number; gap: string; checked: boolean } | null
}

/** A bar with a tick at each end, reaching half its length to either side of x. */
export const ruler = (x: number, y: number, half: number, stroke: string, tick = 5, width = 1.6) =>
  svgNode('path', { d: `M${x - half} ${y}h${2 * half}M${x - half} ${y - tick}v${2 * tick}M${x + half} ${y - tick}v${2 * tick}`, fill: 'none', stroke, 'stroke-width': width })

/**
 * Shows parallax in the real map: the observer steps around an enlarged orbit of Earth while looking at one star.
 * While Earth moves, only onTurn runs, on every frame; onChange follows a new photo or measurement.
 */
export function createParallaxSky(scene: HTMLElement, signal: AbortSignal, card: () => DOMRect | null, onTurn: () => void, onChange: () => void) {
  const layer = Object.assign(document.createElement('div'), { className: 'parallax-sky', hidden: true })
  const frameCanvas = Object.assign(document.createElement('canvas'), { className: 'parallax-frame' })
  const svg = svgNode('svg', { 'aria-hidden': 'true' }), front = svgNode('svg', { 'aria-hidden': 'true', class: 'is-front' })
  const names = Object.assign(document.createElement('div'), { className: 'parallax-names' })
  layer.append(svg, frameCanvas, front, names)
  /** Each frame can be dragged, or moved with the arrow keys, off whatever it covers. Its place is kept as a shift from where it starts. */
  const movable = (label: string, round: boolean) => {
    const grip = Object.assign(document.createElement('button'), { type: 'button', className: `parallax-mover${round ? ' is-round' : ''}`, hidden: true, title: 'Drag to move' })
    grip.setAttribute('aria-label', label)
    const shift = { x: 0, y: 0 }, box = { left: 0, top: 0, width: 0, height: 0 }
    const move = (x: number, y: number) => {
      shift.x += x
      shift.y += y
      viewer?.setOverlay(draw)
    }
    let last: Point | null = null
    grip.addEventListener('pointerdown', (event) => {
      if (event.button) return
      grip.setPointerCapture(event.pointerId)
      last = { x: event.clientX, y: event.clientY }
    }, { signal })
    grip.addEventListener('pointermove', (event) => {
      if (!last || !grip.hasPointerCapture(event.pointerId)) return
      move(event.clientX - last.x, event.clientY - last.y)
      last = { x: event.clientX, y: event.clientY }
    }, { signal })
    grip.addEventListener('lostpointercapture', () => { last = null }, { signal })
    grip.addEventListener('keydown', (event) => {
      const [x, y] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key] ?? [0, 0]
      if (!x && !y) return
      event.preventDefault()
      move(x! * 16, y! * 16)
    }, { signal })
    layer.append(grip)
    return {
      grip,
      box,
      /** Keeps the frame in the scene and in reach, clear of the cards and the toolbar, and returns where it stands. */
      place(left: number, top: number, width: number, height: number) {
        const right = area.sceneWidth - width - 70, bottom = area.sceneHeight - height - 8
        let x = clamp(left + shift.x, 8, right), y = clamp(top + shift.y, 8, bottom)
        for (const edges of area.cards) {
          if (x + width <= edges.left || x >= edges.right || y + height <= edges.top || y >= edges.bottom) continue
          // Out by the shortest way that stays in the scene.
          const ways = [[edges.left - width - 6, y], [edges.right + 6, y], [x, edges.top - height - 6], [x, edges.bottom + 6]] as const
          const [nearX, nearY] = ways.filter(([wayX, wayY]) => wayX >= 8 && wayX <= right && wayY >= 8 && wayY <= bottom)
            .sort((a, b) => Math.hypot(a[0] - x, a[1] - y) - Math.hypot(b[0] - x, b[1] - y))[0] ?? [x, y]
          x = nearX
          y = nearY
        }
        shift.x = x - left
        shift.y = y - top
        Object.assign(box, { left: x, top: y, width, height })
        Object.assign(grip.style, { left: `${x}px`, top: `${y}px`, width: `${width}px`, height: `${height}px` })
        return box
      },
    }
  }
  const scope = movable('Move the telescope frame', true), album = movable('Move the photos', false)
  scene.after(layer)

  let viewer: StarViewer | undefined, state: SkyState | undefined, starId = ''
  const position = new Vector3(), direction = new Vector3(), right = new Vector3(), up = new Vector3(), forward = new Vector3(), offset = new Vector3(), point = new Vector3()
  let distance = 1, radius = 0.1, magnification = 1
  /** Earth's place on its orbit: 0 is the right end as seen here, π the left end. */
  let phase = Math.PI, frame = 0, request = 0
  /** From Earth the first photo lies over the live sky; from outside both lie in a frame. */
  let shots: SkyPhoto[] = []
  /** The lines as shares of half the jump, while photos taken before wait to be taken again. */
  let kept: [number, number] | null = null
  /** Where the measuring lines stand, as tangents from the middle of the view. */
  let lines: [number, number] = [-0.1, 0.1]
  let savedView: ReturnType<StarViewer['getViewState']> | undefined, savedStar = ''
  /** Where the photos are measured: the middle between the two images, and the pixels per tangent there. */
  let surface = { x: 0, y: 0, scale: 1 }

  const earthAt = (angle: number, size: number, out = new Vector3()) => out.copy(right).multiplyScalar(Math.cos(angle) * size).addScaledVector(forward, Math.sin(angle) * size)
  const halfJump = () => radius / distance
  /** How many times larger than in reality the jump appears: the orbit is drawn wider, and the view is magnified. */
  const enlarged = () => significant(radius * AU_PER_PARSEC * magnification, 2)
  /** The scene, the cards over it, and the part that this card leaves free. */
  function measureArea() {
    const box = scene.getBoundingClientRect(), covered = card()
    const narrow = box.width <= 720
    const cards = [document.getElementById('selected-object-card')?.getBoundingClientRect(), covered].flatMap((rect) => rect?.width
      ? [{ left: rect.left - box.left, right: rect.right - box.left, top: rect.top - box.top, bottom: rect.bottom - box.top }] : [])
    return {
      narrow, cards, sceneWidth: scene.clientWidth, sceneHeight: scene.clientHeight, total: box.height,
      width: narrow ? box.width * 0.78 : covered ? covered.left - box.left : box.width,
      height: narrow && covered && covered.top - box.top > 160 ? covered.top - box.top : box.height,
    }
  }
  /** Measured once before each drawing; measuring between changes to the page would lay it out again each time. */
  let area = measureArea()

  const handles = ([0, 1] as const).map((index) => {
    const handle = Object.assign(document.createElement('button'), { type: 'button', className: 'parallax-handle', textContent: '↔', hidden: true })
    for (const [key, value] of Object.entries({ role: 'slider', 'aria-label': index ? 'Second measuring line' : 'First measuring line', 'aria-valuemin': '-100', 'aria-valuemax': '100' })) handle.setAttribute(key, value)
    const move = (x: number) => {
      lines[index] = (clamp(x, 24, scene.clientWidth - 24) - surface.x) / surface.scale
      onChange()
    }
    let grab = 0
    handle.addEventListener('pointerdown', (event) => {
      if (event.button) return
      handle.setPointerCapture(event.pointerId)
      grab = surface.x + lines[index] * surface.scale - event.clientX
    }, { signal })
    handle.addEventListener('pointermove', (event) => { if (handle.hasPointerCapture(event.pointerId)) move(event.clientX + grab) }, { signal })
    handle.addEventListener('keydown', (event) => {
      const step = event.key === 'ArrowRight' || event.key === 'ArrowUp' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowDown' ? -1 : 0
      if (!step) return
      event.preventDefault()
      move(surface.x + lines[index] * surface.scale + step * (event.shiftKey ? 10 : 1))
    }, { signal })
    layer.append(handle)
    return handle
  })

  const line = (a: Point | null, b: Point | null, stroke: string, dash = '', width = 1.5): SVGElement[] =>
    a && b ? [svgNode('line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y, stroke, 'stroke-width': width, 'stroke-dasharray': dash || 'none' })] : []
  const disc = (x: number, y: number, r: number, attributes: Record<string, string | number>) => svgNode('circle', { cx: x, cy: y, r, ...attributes })
  const trail = (list: (Point | null)[], stroke: string): SVGElement[] => list.every(Boolean)
    ? [svgNode('polygon', { points: list.map((at) => `${at!.x.toFixed(1)},${at!.y.toFixed(1)}`).join(' '), fill: 'none', stroke, 'stroke-dasharray': '3 4' })] : []
  const turns = Array.from({ length: 48 }, (_, index) => index / 24 * Math.PI)
  /** The lesson's names stand in front of the map's. */
  function name(text: string, x: number, y: number, className = ''): void {
    const label = Object.assign(document.createElement('span'), { textContent: text, className })
    label.style.left = `${x}px`
    label.style.top = `${y}px`
    names.append(label)
  }

  /** The two images with their names, and the lines that measure them; y reaches above and below the images. */
  function drawMeasure(reach: number): SVGElement[] {
    const { x, y, scale } = surface, half = halfJump() * scale, nodes: SVGElement[] = []
    const size = state!.disc * half, fuzz = Math.min(2000, state!.fuzz * half), narrow = half < 90
    const { left, top, width, height } = album.box, [edge, bottom] = state!.from === 'earth' ? [0, area.height] : [left, top + height]
    // Below its circle, or at the circle's left edge when the view ends before.
    const nameCircle = (text: string, center: number, r: number, shift: number) => y + r + 28 < bottom ? name(text, center, y + r + 18)
      : name(text, Math.max(edge + 8, center - r + 6), y + shift, 'is-left')
    if (size > 10) nameCircle('Star’s disc', x + half, size, 0)
    if (fuzz > 5) nameCircle('Telescope’s error', x - half, fuzz, 26)
    const circles = svgNode('g', {})
    nodes.push(circles)
    if (state!.from === 'outside') {
      // The circles end with the photos.
      const clip = svgNode('clipPath', { id: 'parallax-photos' })
      clip.append(svgNode('rect', { x: left, y: top, width, height, rx: 8 }))
      nodes.push(clip)
      circles.setAttribute('clip-path', 'url(#parallax-photos)')
    }
    for (const [side, month] of [[-1, 1], [1, 0]] as const) {
      if (size > 10) circles.append(disc(x + side * half, y, size, { fill: state!.color, 'fill-opacity': 0.06, stroke: state!.color, 'stroke-opacity': 0.6 }))
      if (fuzz > 5) circles.append(disc(x + side * half, y, fuzz, { fill: state!.color, 'fill-opacity': 0.22 }))
      name(narrow ? state!.months[month] : `${state!.name} in ${state!.months[month]}`, x + side * half, y - reach * 0.36)
    }
    const [first, second] = lines.map((tangent) => x + tangent * scale) as [number, number]
    nodes.push(...line({ x: first, y: y - reach * 0.45 }, { x: first, y: y + reach }, AMBER), ...line({ x: second, y: y - reach }, { x: second, y: y + reach * 0.45 }, AMBER), ...line({ x: first, y: y + reach * 0.34 }, { x: second, y: y + reach * 0.34 }, AMBER, '3 3', 1))
    if (state!.measured) name(`Gap: ${state!.measured.gap}`, (first + second) / 2, y + reach * 0.34, 'is-value')
    ;[[first, y + reach], [second, y - reach]].forEach(([left, top], index) => {
      handles[index]!.style.left = `${left}px`
      handles[index]!.style.top = `${top}px`
      handles[index]!.setAttribute('aria-valuenow', String(Math.round(lines[index]! / halfJump() * 50)))
    })
    return nodes
  }

  /** The star as Gaia sees it with Earth on its real orbit: the true jump beside the true blur, on the detector's pixels. */
  function drawTelescope(star: Point, focal: number): SVGElement[] {
    const { narrow, height, sceneWidth } = area, r = narrow ? 50 : 78, spot = scope.place(narrow ? 14 : 28, height - (narrow ? 12 : 92) - 2 * r, 2 * r, 2 * r), x = spot.left + r, y = spot.top + r
    const parallax = state!.parallaxMas, scale = r / Math.max(parallax * 1.5, GAIA_BLUR * 0.85)
    const tilt = forward.dot(up), at = (angle: number) => ({ x: x - Math.cos(angle) * parallax * scale, y: y + Math.sin(angle) * tilt * parallax * scale })
    const now = at(phase), blur = GAIA_BLUR / 2 * scale, pixel = GAIA_PIXEL * scale
    const clip = svgNode('clipPath', { id: 'parallax-scope' }), view = svgNode('g', { 'clip-path': 'url(#parallax-scope)' })
    clip.append(disc(x, y, r, {}))
    let grid = ''
    for (let at = (0.5 - Math.ceil(r / pixel)) * pixel; pixel > 5 && at < r; at += pixel) grid += `M${x + at} ${y - r}v${2 * r}M${x - r} ${y + at}h${2 * r}`
    view.append(svgNode('path', { d: grid, stroke: '#ffffff22' }))
    for (const [size, opacity] of [[1.5, 0.1], [1, 0.25], [0.6, 0.45], [0.25, 0.7]] as const) view.append(disc(now.x, now.y, Math.max(1.5, blur * size), { fill: state!.color, 'fill-opacity': opacity }))
    view.append(...trail(turns.map(at), AMBER), ...line({ x: now.x - 7, y: now.y }, { x: now.x + 7, y: now.y }, '#06121c'), ...line({ x: now.x, y: now.y - 7 }, { x: now.x, y: now.y + 7 }, '#06121c'))
    // Compared with the unmagnified sky.
    const times = significant(scale / (focal / magnification * MAS_IN_RADIANS), 2)
    const reach = Math.hypot(star.x - x, star.y - y)
    // The caption stands above the frame, or beside it on a phone, and changes sides near the edges.
    const flipped = narrow ? x > sceneWidth / 2 : x - r + 420 > sceneWidth, side = flipped ? 'is-right' : 'is-left'
    const captionX = narrow ? x + (flipped ? -r - 8 : r + 8) : flipped ? x + r : x - r, captionY = narrow ? y - 18 : y - r < 60 ? y + r + 16 : y - r - 34
    name('The real jump, seen by Gaia', captionX, captionY, `${side} is-value`)
    name(narrow ? `Only magnified, ${times} times` : `Real orbit, only magnified: ${times} times. Squares are Gaia’s pixels.`, captionX, captionY + (narrow ? 22 : 20), side)
    return [...line({ x: x + (star.x - x) / reach * r, y: y + (star.y - y) / reach * r }, { x: star.x - (star.x - x) / reach * 18, y: star.y - (star.y - y) / reach * 18 }, `${BLUE}66`), clip, disc(x, y, r, { fill: '#05080c' }), view, disc(x, y, r, { fill: 'none', stroke: BLUE, 'stroke-width': 2 })]
  }

  function drawFromEarth(project: Project): void {
    const far = project(point.copy(direction).multiplyScalar(1e6)), side = project(point.copy(direction).add(right).multiplyScalar(1e6)), now = project(position)
    if (!far || !side || !now) return
    const focal = Math.hypot(side.x - far.x, side.y - far.y), half = halfJump() * focal
    surface = { ...far, scale: focal }
    if (state!.measuring && shots.length === 2) return front.replaceChildren(...drawMeasure(area.narrow ? 100 : 130))
    // Where the star stands through the year: the same shift as seen from each of Earth's places.
    const year = turns.map((angle) => project(earthAt(angle, radius, point).negate().add(offset).add(position)))
    svg.replaceChildren(...trail(year, BLUE), ruler(far.x, far.y + 62, half, AMBER, 6, 1.5))
    if (state!.measuring) return
    name(`Jump: ${masText(2 * state!.parallaxMas)}, shown ${enlarged()} times larger`, far.x, far.y + (area.narrow ? -70 : 84))
    front.replaceChildren(...drawTelescope(now, focal))
  }

  function drawFromOutside(project: Project): void {
    const size = distance * 0.12, sun = project(point.set(0, 0, 0)), measured = state!.measuring && shots.length === 2 ? state!.measured : null
    const along = (pc: number) => project(point.copy(direction).multiplyScalar(pc))
    const crossing = measured ? measured.ly / LIGHT_YEARS_PER_PARSEC : distance
    const nodes: SVGElement[] = trail(turns.map((angle) => project(earthAt(angle, size, point))), BLUE)
    const ends: readonly (readonly [number, string])[] = measured ? [[Math.PI, `Earth in ${state!.months[0]}`], [0, `Earth in ${state!.months[1]}`]] : [[phase, 'Earth']]
    if (measured) nodes.push(...line(along(measured.nearestLy / LIGHT_YEARS_PER_PARSEC), along(Math.min(measured.farthestLy / LIGHT_YEARS_PER_PARSEC, distance * 2)), AMBER, '', 9).map((band) => { band.setAttribute('stroke-opacity', '0.4'); return band }))
    const front2: SVGElement[] = state!.measuring ? drawFrame() : []
    // The frame covers what lies behind it.
    const { left, top, width, height } = album.box, clear = (at: Point) => !state!.measuring || at.x < left || at.x > left + width || at.y < top || at.y > top + height
    for (const [angle, label] of ends) {
      const earth = earthAt(angle, size), start = project(earth)
      // The line of sight runs on past the star to the far background.
      nodes.push(...line(start, project(point.copy(direction).multiplyScalar(crossing).sub(earth).multiplyScalar(1.3).add(earth)), measured ? AMBER : BLUE))
      if (!start || !clear(start)) continue
      front2.push(disc(start.x, start.y, 6, { fill: '#2f8fd6', stroke: '#bfe6ff' }))
      name(label, start.x, start.y + (sun && start.y < sun.y ? -20 : 20))
    }
    if (sun && clear(sun)) {
      front2.push(disc(sun.x, sun.y, 5, { fill: '#ffd76a' }))
      // From far away the map hides the faint Sun and its name.
      if (!scene.querySelector('.map-anchor[data-star-id="sun"][data-map-visible="true"]')) name('Sun', sun.x, sun.y + 18)
    }
    const mark = measured && along(crossing), star = project(position)
    if (mark && clear(mark)) {
      front2.push(disc(mark.x, mark.y, 12, { fill: 'none', stroke: AMBER, 'stroke-width': 2 }))
      name(area.narrow ? 'Your answer' : 'Your answer: the lines cross here', mark.x, mark.y + 28, 'is-value')
    }
    svg.replaceChildren(...nodes)
    if (star && !state!.measuring) front2.push(...drawTelescope(star, shotFocal()))
    front.replaceChildren(...front2)
  }

  /** Pixels per tangent in the unmagnified view from Earth, times the magnification used there. */
  const shotFocal = () => area.sceneHeight / 2 / Math.tan(22 * Math.PI / 180) * magnification

  /** From outside, the photos of the sky lie in a frame above the map and are measured there. */
  function drawFrame(): SVGElement[] {
    const width = Math.min(440, area.width - 44), height = area.narrow ? 118 : 176, { left, top } = album.place(area.narrow ? 14 : 28, area.narrow ? 138 : 168, width, height)
    const ratio = Math.min(devicePixelRatio, 2), focal = shots[0]?.focal ?? 1, zoom = width * 0.25 / (halfJump() * focal)
    Object.assign(frameCanvas.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` })
    surface = { x: left + width / 2, y: top + height / 2, scale: focal * zoom }
    const key = `${width} ${height} ${shots.length}`
    if (frameCanvas.dataset.key !== key) {
      frameCanvas.dataset.key = key
      frameCanvas.width = width * ratio
      frameCanvas.height = height * ratio
      const context = frameCanvas.getContext('2d')!
      context.fillStyle = '#05080c'
      context.fillRect(0, 0, frameCanvas.width, frameCanvas.height)
      context.globalCompositeOperation = 'lighten'
      for (const { image, middle } of shots) {
        const density = image.width / area.sceneWidth, wide = width / zoom, high = height / zoom
        context.drawImage(image, (middle.x - wide / 2) * density, (middle.y - high / 2) * density, wide * density, high * density, 0, 0, frameCanvas.width, frameCanvas.height)
      }
    }
    name(shots.length === 2 ? 'Your two photos, laid on top of each other' : shots.length ? `First photo, ${state!.months[0]}` : 'Your photos will appear here', left, top < 30 ? top + height + 14 : top - 14, 'is-left')
    return shots.length === 2 ? drawMeasure(height / 2 - (area.narrow ? 4 : 10)) : []
  }

  function draw(project: Project): void {
    if (!state) return
    area = measureArea()
    names.replaceChildren()
    svg.replaceChildren()
    front.replaceChildren()
    if (state.from === 'earth') drawFromEarth(project)
    else drawFromOutside(project)
    const measuring = state.measuring && shots.length === 2
    handles.forEach((handle) => { handle.hidden = !measuring || !!state!.measured?.checked })
    if (shots[0]) shots[0].image.hidden = state.from !== 'earth' || !state.measuring
    frameCanvas.hidden = album.grip.hidden = state.from !== 'outside' || !state.measuring
    layer.classList.toggle('is-naming', measuring && state.from === 'earth')
    // Set once per frame: hiding a frame, however briefly, would drop its focus.
    scope.grip.hidden = state.measuring
  }

  function place(): void {
    if (!viewer || !state) return
    area = measureArea()
    const zoomed = area.total / 2 / Math.tan(22 * Math.PI / 180)
    const tangent = Math.min(area.width * 0.24, area.height * 0.3, 190) / zoomed
    magnification = clamp(distance * tangent / WIDE_ORBIT_PC, 1, MAX_MAGNIFICATION)
    radius = distance * tangent / magnification
    if (state.from === 'earth') {
      viewer.setObserverView(true, 'sun', 0, true)
      viewer.setMapGuidesVisible(false)
      viewer.faceObserver(direction, up, magnification)
      viewer.setControlsEnabled(false)
      step(phase)
    } else {
      viewer.setControlsEnabled(true)
      viewer.setMapGuidesVisible(true)
      viewer.setObserverView(false, undefined, 0, true)
      // Look onto the triangle from beside the orbit, a little above it.
      const side = up.clone().addScaledVector(right, 0.35).addScaledVector(direction, -0.2).normalize()
      const center = direction.clone().multiplyScalar(distance * 0.55)
      const reach = distance * 0.62 * zoomed / (0.42 * Math.min(area.width, area.height))
      // The photos' frame covers the upper part of the view, so the scene moves below it.
      if (state.measuring) center.addScaledVector(new Vector3(0, 1, 0).projectOnPlane(side).normalize(), (area.narrow ? 75 : 110) * reach / zoomed)
      viewer.setViewState({ position: center.clone().addScaledVector(side, reach).toArray(), target: center.toArray(), home: false, observerRollRadians: 0 })
    }
  }

  function step(angle: number): void {
    phase = angle
    earthAt(phase, radius, offset)
    if (state?.from === 'earth') viewer?.stepObserver(offset)
    else viewer?.setOverlay(draw)
    onTurn()
  }

  function stop(): void {
    cancelAnimationFrame(frame)
    frame = 0
    request++
  }

  /** Swings Earth by an angle; without an end it goes around until stopped. */
  function swing(angle: number, duration: number, done?: () => void): void {
    stop()
    const from = phase
    const finish = () => { frame = 0; step(from + angle); done?.() }
    if (reducedMotion()) return finish()
    let start: number | undefined
    const tick = (now: number) => {
      if (signal.aborted || !viewer) return
      const progress = (now - (start ??= now)) / duration
      if (done && progress >= 1) return finish()
      step(from + angle * (done ? progress * progress * (3 - 2 * progress) : progress))
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    onTurn()
  }

  function clearPhotos(): void {
    shots[0]?.image.remove()
    shots = []
    // The frame may still show them.
    frameCanvas.dataset.key = ''
  }

  /** Drops both photos, but remembers the measurement for when they are taken again. */
  function keepMeasurement(): void {
    if (shots.length === 2) kept = [lines[0] / halfJump(), lines[1] / halfJump()]
    clearPhotos()
  }

  function develop(photos: SkyPhoto[]): void {
    shots = photos
    photos[0]!.image.hidden = true
    layer.prepend(photos[0]!.image)
  }

  /** Takes both photos again without the trip, with the lines where they stood on them. */
  function retakePhotos([first, second]: [number, number]): void {
    stop()
    const current = request
    lines = [first * halfJump(), second * halfJump()]
    // The live sky is the second photo.
    step(0)
    void Promise.all([photograph(Math.PI), photograph(0)]).then((photos) => {
      if (current !== request || signal.aborted) return
      kept = null
      develop(photos)
      onChange()
    })
  }

  const photograph = (angle: number) => viewer!.photograph({ offset: earthAt(angle, radius), direction: direction.clone(), up: up.clone(), magnification })

  /** One photo from each side of the Sun, with the trip between them. It works from both viewpoints. */
  async function takePhotos(): Promise<void> {
    if (!viewer) return
    stop()
    const current = request
    clearPhotos()
    kept = null
    step(Math.PI)
    onChange()
    const first = await photograph(Math.PI)
    if (current !== request || signal.aborted) return
    develop([first])
    const width = halfJump()
    lines = [-width * 1.5, width * 1.5]
    swing(Math.PI, 2200, () => {
      const arrived = request
      void photograph(0).then((second) => {
        if (arrived !== request || signal.aborted) return
        shots = [first, second]
        onChange()
      })
    })
    onChange()
  }

  // Dragging the sky swings Earth instead of turning the view, so the star follows the pointer.
  let drag: { id: number; x: number; phase: number } | null = null
  scene.addEventListener('pointerdown', (event) => {
    if (state?.from !== 'earth' || state.measuring && (kept || shots.length) || event.button || !event.isPrimary) return
    stop()
    onTurn()
    drag = { id: event.pointerId, x: event.clientX, phase }
  }, { signal })
  window.addEventListener('pointermove', (event) => { if (drag?.id === event.pointerId) step(drag.phase + (event.clientX - drag.x) / Math.max(60, halfJump() * surface.scale)) }, { signal })
  for (const type of ['pointerup', 'pointercancel'] as const) window.addEventListener(type, () => { drag = null }, { signal })
  let size = ''
  const resize = new ResizeObserver(() => {
    const next = `${scene.clientWidth}x${scene.clientHeight}`
    if (next === size) return
    size = next
    if (!state) return
    stop()
    keepMeasurement()
    place()
    if (state.measuring && kept) retakePhotos(kept)
    onChange()
  })
  resize.observe(scene)
  signal.addEventListener('abort', () => { stop(); resize.disconnect() }, { once: true })

  return {
    /** Shows a star from this viewer, or only updates what is drawn. */
    show(next: StarViewer, id: string, nextState: SkyState): void {
      const entering = viewer !== next, opening = nextState.measuring && (entering || !state?.measuring), moved = entering || starId !== id || state?.from !== nextState.from
      if (entering) {
        viewer = next
        savedView = next.getViewState()
        savedStar = id
      }
      if (entering || starId !== id) {
        stop()
        starId = id
        position.copy(next.objectPosition(id)!)
        distance = position.length()
        direction.copy(position).divideScalar(distance)
        right.crossVectors(direction, pole)
        if (right.lengthSq() < 1e-6) right.set(1, 0, 0).cross(direction)
        right.normalize()
        up.crossVectors(right, direction).normalize()
        forward.crossVectors(pole, right).normalize()
        phase = Math.PI
      }
      if (!nextState.measuring && state?.measuring) {
        stop()
        keepMeasurement()
      }
      state = nextState
      layer.hidden = false
      if (moved) place()
      if (opening && kept) retakePhotos(kept)
      next.setOverlay(draw)
    },
    /** Forgets the measurement, before another star is shown. */
    forget(): void {
      stop()
      clearPhotos()
      kept = null
    },
    /** Gives the map back as it was, centered on the star if asked or if another one is selected now. */
    end(center: boolean): void {
      if (!viewer) return
      const leaving = viewer, id = starId
      viewer = undefined
      state = undefined
      drag = null
      stop()
      keepMeasurement()
      layer.hidden = true
      leaving.setOverlay(null)
      leaving.setControlsEnabled(true)
      leaving.setMapGuidesVisible(true)
      leaving.setObserverView(false, undefined, 0, false)
      if (savedView) leaving.setViewState(savedView)
      if (center || id !== savedStar) leaving.select(id)
    },
    takePhotos: () => { void takePhotos() },
    halfYear: () => swing(Math.PI, 1800, () => {}),
    /** Goes around the Sun until pressed again. */
    toggleOrbit: () => { if (frame) { stop(); onTurn() } else swing(2 * Math.PI, 9000) },
    setMonth: (months: number) => { stop(); step(Math.PI + months / 6 * Math.PI) },
    /** Months since the start, up to and including a whole year. */
    get month() {
      const months = (phase / Math.PI - 1) * 6, rest = (months % 12 + 12) % 12
      return months > 1 && rest < 1e-6 ? 12 : rest
    },
    get moving() { return frame !== 0 },
    get photos() { return kept ? 2 : shots.length },
    /** The gap between the lines as a share of the star's whole jump. */
    get gap() { return Math.max(1e-4, Math.abs(lines[1] - lines[0])) / (2 * halfJump()) },
  }
}

export const masText = (mas: number) => `${mas < 1 ? Number(mas.toPrecision(2)) : Number(mas.toPrecision(3)).toLocaleString('en-US')} mas`
