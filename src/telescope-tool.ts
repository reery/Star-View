import { Aperture, CloudMoon, Focus, MoonStar, Sun, Telescope, ZoomIn, type IconNode } from 'lucide'
import { starDisplayColor, type StarColorMode } from './astronomy'
import type { Star } from './catalog-model'
import { objectSkyPosition } from './constellations'
import { choices, clamp, drawing, glossaryLabel, note, number, slider, svgNode, text } from './glossary-widget'
import { finiteMagnitude } from './magnitude-properties'
import { seededRandom } from './nebula-layer'
import { attachPopoverTooltip } from './popover-tooltips'
import { telescopeDiagram, type TelescopeKind, type TelescopePart } from './telescope-diagram'
import { APERTURE_RANGE, EYEPIECE_RANGE, EYE_PUPIL_MM, FIELD_RANGE, FOCAL_RANGE, buildable, combinedBlur, dawesLimit, highestUsefulMagnification, limitingMagnitude, opticsOf, skyBrightness, starDensity, type TelescopeSetup, completeTo } from './telescope-optics'
import { MOON_SIZE, PLEIADES_LIMIT, TELESCOPE_TARGETS, modelTarget, starsAround, type FieldStar, type TelescopeTarget } from './telescope-targets'
import { tile, tileGrid, tileHeading } from './tool-tiles'

const TELESCOPES = [
  ['70-700', '70 mm refractor', 70, 700, 'refractor'],
  ['80-400', '80 mm travel refractor', 80, 400, 'refractor'],
  ['130-650', '130 mm reflector', 130, 650, 'reflector'],
  ['150-1200', '150 mm reflector', 150, 1200, 'reflector'],
  ['200-1200', '200 mm Dobsonian', 200, 1200, 'reflector'],
  ['203-2032', '203 mm Schmidt–Cassegrain', 203, 2032, 'compact'],
  ['300-1500', '300 mm Dobsonian', 300, 1500, 'reflector'],
] as const
const DEFAULT_TELESCOPE = TELESCOPES[2]

/** Faintest star seen without a telescope; dark skies match the app's naked-eye limit. */
const SKIES = { city: { name: 'City', limit: 4 }, suburbs: { name: 'Suburbs', limit: 5 }, dark: { name: 'Dark', limit: 6 } } as const
/** Blur of the air in arcseconds, in the calmer moments an observer waits for. */
const AIRS = { steady: { name: 'Steady', blur: 0.5 }, average: { name: 'Average', blur: 1 }, unsteady: { name: 'Unsteady', blur: 2 } } as const

/** An eyepiece from the side: the wide eye end above the barrel that slides into the telescope. */
const EyepieceIcon: IconNode = [['path', { d: 'M7 3h10l2 4v5H5V7Z' }], ['path', { d: 'M8 12v9h8v-9' }], ['path', { d: 'M5 8h14' }], ['path', { d: 'M8 17h8' }]]

/** Drawing units per degree as the eye sees it in the eyepiece, so a wider eyepiece is a wider circle. */
const VIEW_SCALE = 4
const VIEW = { x: 272, y: 0 }
/** A patch of sky eight degrees wide, where the Moon is a small disc. The ring in it is what the telescope shows. */
const NAKED_EYE = { x: 44, y: 0, radius: 42, scale: 10.5 }
/** The view is drawn far smaller than it looks in the eyepiece, which would hide its blur; drawn this much stronger, it shows. */
const VIEW_BLUR = 3
/** Part of the eyepiece view, enlarged until its blur shows. */
const CLOSE_UP = { x: 42, y: 40, radius: 38, scale: 18 }
/** The close-up's widest radius in arcminutes, at the lowest magnification the sliders allow. */
const CLOSE_UP_REACH = CLOSE_UP.radius / CLOSE_UP.scale * 60 * EYEPIECE_RANGE[1] / FOCAL_RANGE[0]
const FIELD_STARS = { radius: 4.5, limit: 12.5, deepRadius: 1.5, deepLimit: 15.5 }

function angle(degrees: number): string {
  if (degrees >= 1) return `${number(degrees)}°`
  return degrees * 60 >= 1 ? `${number(degrees * 60)}′` : `${number(degrees * 3600)}″`
}

const percent = (fraction: number) => `${number(fraction * 100, 2)}%`

let fieldStars: FieldStar[] | undefined
/** Stars scattered at random, as many as the sky holds on average at each brightness. */
function scatteredStars(): FieldStar[] {
  if (fieldStars) return fieldStars
  const random = seededRandom(0x5c09e)
  const stars: FieldStar[] = []
  const scatter = (radius: number, from: number, to: number) => {
    const brighter = starDensity(from), area = Math.PI * radius ** 2
    const count = Math.round(area * (starDensity(to) - brighter))
    const steps = Array.from({ length: 61 }, (_, index) => from + (to - from) * index / 60)
    const densities = steps.map(starDensity)
    for (let index = 0; index < count; index++) {
      const density = brighter + (index + random()) / area
      const step = Math.max(1, densities.findIndex((stepDensity) => stepDensity >= density))
      const low = densities[step - 1]!, high = densities[step]!
      const distance = radius * 60 * Math.sqrt(random()), direction = 2 * Math.PI * random()
      stars.push([distance * Math.cos(direction), distance * Math.sin(direction), steps[step - 1]! + (to - from) / 60 * (density - low) / (high - low)])
    }
  }
  scatter(FIELD_STARS.radius, 5, FIELD_STARS.limit)
  scatter(FIELD_STARS.deepRadius, FIELD_STARS.limit, FIELD_STARS.deepLimit)
  return fieldStars = stars
}

/** A round window on the sky. Its target keeps its nodes, so a moving slider only rescales them. */
function skyWindow(svg: SVGSVGElement, id: string, center: { x: number; y: number }) {
  const clip = svgNode('clipPath', { id })
  const opening = svgNode('circle')
  clip.append(opening)
  const root = svgNode('g', { transform: `translate(${center.x} ${center.y})` })
  const content = svgNode('g', { 'clip-path': `url(#${id})` })
  const glow = svgNode('circle', { class: 'telescope-sky-glow' })
  const stars = svgNode('g')
  // The blur applies after the target is scaled, in drawing units.
  const blurred = svgNode('g')
  const target = svgNode('g')
  const rim = svgNode('circle', { class: 'telescope-rim' })
  blurred.append(target)
  content.append(svgNode('circle', { r: 170, class: 'telescope-sky' }), glow, stars, blurred)
  root.append(clip, content, rim)
  svg.append(root)
  return { root, opening, glow, stars, blurred, target, rim, content }
}
type SkyWindow = ReturnType<typeof skyWindow>

/** The stars a window shows: the target's own and those around it. */
interface StarField { own: readonly FieldStar[]; background: readonly FieldStar[] }

export interface TelescopeToolHost {
  selectedObject(): Star | undefined
  /** Every star of the app's catalogs, fetched when a view first needs them. */
  skyStars(): Promise<readonly Star[]>
  colorMode(): StarColorMode
}

/** A catalog object the tool can show: a star by its brightness from Earth, or an object with a measured size in the sky. */
function targetForObject(star: Star | undefined, color: string): TelescopeTarget | null {
  // A telescope must never be pointed at the Sun without a solar filter.
  if (!star || star.id === 'sun') return null
  const modelled = modelTarget(star)
  if (modelled) return modelled
  return finiteMagnitude(star.apparent_mag) ? { id: 'selected', name: star.name, sky: objectSkyPosition(star)!, objectId: star.id, size: 0, color, stars: [[0, 0, star.apparent_mag]] } : null
}

export function initializeTelescopeTool(container: HTMLElement, signal: AbortSignal, host: TelescopeToolHost): { open(): void; reset(): void } {
  const defaults = (): TelescopeSetup => ({ aperture: DEFAULT_TELESCOPE[2], focalLength: DEFAULT_TELESCOPE[3], eyepiece: 25, apparentField: 52, barlow: 1 })
  let setup = defaults()
  /** A setup of one's own keeps the build of the telescope it started from. */
  let kind: TelescopeKind = DEFAULT_TELESCOPE[4]
  let sky: keyof typeof SKIES = 'suburbs'
  let air: keyof typeof AIRS = 'average'
  let target: TelescopeTarget = TELESCOPE_TARGETS[0]!
  let selected: TelescopeTarget | null = null
  /** The map object the selected target was made for. */
  let selectedFor: string | undefined
  /** The sky the naked-eye view was last drawn for; null once its target changes. */
  let nakedSky: keyof typeof SKIES | null = null
  /** The setup and sky the results were last drawn for; empty once the target or its stars change. */
  let drawnResults = ''
  /** The stars around the target: real ones as far as the catalogs reach, scattered ones beyond. */
  let background: readonly FieldStar[] = []
  /** The catalogs' stars and the magnitude down to which they cover the sky. */
  let catalogStars: { stars: readonly Star[]; reach: number } | undefined
  /** What the close-up shows: the middle of the view, or a star field's brightest star where the middle may be empty. */
  let closeUpStars: Pick<StarField, 'own' | 'background'> & { onStar: boolean } = { own: [], background: [], onStar: false }
  /** The sky's brightness in magnitudes per square arcsecond, set by each render. */
  let skySurface = 0

  const element = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string) => Object.assign(document.createElement(tag), { className })
  const title = (content: string) => Object.assign(document.createElement('h3'), { textContent: content })

  const pictures = container.appendChild(element('div', 'telescope-tool-pictures'))
  const controls = tileGrid(container)
  controls.classList.add('telescope-tool-controls')

  // What to look at, and the view through the eyepiece.
  const lookAt = pictures.appendChild(element('div', 'telescope-tool-target'))
  const targetSelect = Object.assign(document.createElement('select'), { id: 'telescope-tool-target' })
  tileHeading(lookAt, MoonStar, Object.assign(document.createElement('label'), { htmlFor: targetSelect.id, textContent: 'Look at' }))
  lookAt.append(targetSelect)
  const verdict = pictures.appendChild(element('p', 'telescope-tool-verdict'))
  const view = drawing(pictures.appendChild(element('div', 'telescope-tool-view')), 168, 'A patch of sky without a telescope, and the part of it the telescope shows, as seen through the eyepiece', 440)
  // In the dark the eye makes out only about 10′, so a galaxy is a smudge without a telescope.
  const nightVision = svgNode('filter', { id: 'telescope-night-vision', filterUnits: 'userSpaceOnUse', x: -90, y: -90, width: 180, height: 180 })
  nightVision.append(svgNode('feGaussianBlur', { stdDeviation: 10 / 60 * NAKED_EYE.scale / 2 }))
  const viewBlur = svgNode('feGaussianBlur', { stdDeviation: 0 })
  const viewBlurFilter = svgNode('filter', { id: 'telescope-view-blur', filterUnits: 'userSpaceOnUse', x: -170, y: -170, width: 340, height: 340 })
  viewBlurFilter.append(viewBlur)
  view.append(nightVision, viewBlurFilter)
  const nakedEye = skyWindow(view, 'telescope-naked-eye', NAKED_EYE)
  const eyepieceView = skyWindow(view, 'telescope-view', VIEW)
  const patch = svgNode('circle', { class: 'telescope-patch' })
  nakedEye.content.append(patch)
  const guides = [svgNode('line', { class: 'gw-guide' }), svgNode('line', { class: 'gw-guide' })]
  const nakedTitle = text('Unaided eye', NAKED_EYE.x, NAKED_EYE.y - NAKED_EYE.radius - 7, 'middle', 'planet-diagram-label gw-strong')
  const viewTitle = text('', VIEW.x, 0, 'middle', 'planet-diagram-label gw-strong')
  const fieldLabel = text('', VIEW.x, 0, 'middle', 'planet-diagram-label')
  view.append(...guides, viewTitle, nakedTitle, fieldLabel,
    text(`${2 * NAKED_EYE.radius / NAKED_EYE.scale}° of sky`, NAKED_EYE.x, NAKED_EYE.y + NAKED_EYE.radius + 15, 'middle', 'planet-diagram-label'))

  // How the light gets from the star to the eye.
  const pathPart = pictures.appendChild(element('div', 'telescope-tool-path'))
  const path = drawing(pathPart, 160, 'Starlight entering the telescope, focused into the eyepiece and from there into the eye', 440)
  const pathLayer = svgNode('g')
  path.append(pathLayer)
  // The named parts stay in place, so an open tooltip survives a moving slider.
  path.setAttribute('role', 'group')
  const part = (id: TelescopePart) => {
    const group = svgNode('g', { class: 'telescope-part', tabindex: 0, role: 'button' })
    const tooltip = Object.assign(element('span', 'tooltip mass-metric-tooltip'), { id: `telescope-part-${id}` })
    tooltip.setAttribute('role', 'tooltip')
    path.append(group)
    pathPart.append(tooltip)
    // The tooltip uses nothing that only an HTML element has.
    attachPopoverTooltip(group as Element as HTMLElement, tooltip, 'below')
    return (name: string, nodes: readonly SVGElement[] | undefined, explanation: string) => {
      group.setAttribute('visibility', nodes ? 'visible' : 'hidden')
      group.setAttribute('aria-label', name)
      group.replaceChildren(...nodes ?? [])
      tooltip.textContent = explanation
    }
  }
  const parts = { main: part('main'), small: part('small'), eyepiece: part('eyepiece'), eye: part('eye') }
  /** The app's dotted underline for explained words; Safari draws a text decoration in a drawing solid. Measured together, so the drawing is laid out once. */
  const underlineNames = () => {
    const words = [...path.querySelectorAll<SVGTextElement>('.telescope-name')].map((word) => [word, word.getBBox()] as const)
    for (const [word, { x, y, width, height }] of words) word.after(svgNode('path', { d: `M${x},${y + height}h${width}`, class: 'telescope-underline' }))
  }

  // The parts to play with.
  const telescopeTile = tile(controls, 'orbit-tool-group')
  const telescopeSelect = Object.assign(document.createElement('select'), { id: 'telescope-tool-telescope' })
  tileHeading(telescopeTile, Telescope, Object.assign(document.createElement('label'), { htmlFor: telescopeSelect.id, textContent: 'Telescope' }))
  telescopeSelect.append(Object.assign(document.createElement('option'), { value: '', textContent: 'Custom', hidden: true, disabled: true }),
    ...TELESCOPES.map(([value, name, , focalLength]) => Object.assign(document.createElement('option'), { value, textContent: `${name}, ${focalLength.toLocaleString('en-US')} mm` })))
  telescopeTile.append(telescopeSelect)
  const length = (value: number) => `${number(value)} millimetres`
  const setupSlider = (tileHost: HTMLElement, key: keyof TelescopeSetup, label: string, term: string, range: readonly [number, number], log: boolean, unit: string, format = length) =>
    slider(tileHost, { label, term, min: range[0], max: range[1], log, value: setup[key], unit, format, signal, onInput: (value) => change(key, value) })
  const eyepieceTile = tile(controls, 'orbit-tool-group')
  tileHeading(eyepieceTile, EyepieceIcon, glossaryLabel(title('Eyepiece'), 'eyepiece'))
  const sliders = {
    aperture: setupSlider(telescopeTile, 'aperture', 'Aperture', 'aperture', APERTURE_RANGE, true, 'mm'),
    focalLength: setupSlider(telescopeTile, 'focalLength', 'Focal length', 'focal-length', FOCAL_RANGE, true, 'mm'),
    eyepiece: setupSlider(eyepieceTile, 'eyepiece', 'Focal length', 'focal-length', EYEPIECE_RANGE, true, 'mm'),
    apparentField: setupSlider(eyepieceTile, 'apparentField', 'Apparent field', 'field-of-view', FIELD_RANGE, false, '°', (value) => `${number(value)} degrees`),
  }
  const setBarlow = choices(eyepieceTile, 'Barlow lens', [['1', 'No Barlow'], ['2', '2× Barlow'], ['3', '3× Barlow']], '1', signal, (value) => change('barlow', Number(value)))
  const skyTile = tile(controls, 'orbit-tool-group')
  tileHeading(skyTile, CloudMoon, title('Sky and air'))
  const entries = <T extends string>(options: Record<T, { name: string }>) => (Object.keys(options) as T[]).map((key) => [key, options[key].name] as const)
  const caption = (content: string, term: string) => skyTile.append(glossaryLabel(Object.assign(element('span', 'telescope-tool-caption'), { textContent: content }), term))
  caption('Darkness of the sky', 'light-pollution')
  const setSky = choices(skyTile, 'Sky darkness', entries(SKIES), sky, signal, (value) => { sky = value; render() })
  caption('Steadiness of the air', 'seeing')
  const setAir = choices(skyTile, 'Steadiness of the air', entries(AIRS), air, signal, (value) => { air = value; render() })

  /** Text that stays out of the way until asked for. */
  const foldedText = (host: HTMLElement, summary: string) => {
    const details = host.appendChild(document.createElement('details'))
    details.append(Object.assign(document.createElement('summary'), { textContent: summary }))
    return details
  }

  // One small picture for each result, with the sum behind it.
  const results = tileGrid(container)
  const result = (icon: IconNode, name: string, term: string, label: string) => {
    const host = tile(results, 'orbit-tool-group telescope-tool-result')
    const heading = tileHeading(host, icon, glossaryLabel(title(name), term))
    const value = heading.appendChild(element('output', 'telescope-tool-value'))
    const svg = drawing(host, 80, label, 220)
    const layer = svgNode('g')
    svg.append(layer)
    const sum = note(foldedText(host, 'What this means'), '')
    return { svg, show(shown: string, explanation: string, nodes: readonly SVGElement[]) {
      value.textContent = shown
      sum.textContent = explanation
      layer.replaceChildren(...nodes)
    } }
  }
  const { show: showMagnification } = result(ZoomIn, 'Magnification', 'magnification', 'The magnification on a scale with its useful range')
  const { show: showLight } = result(Aperture, 'Light', 'aperture', 'The telescope’s opening and your pupil at the same scale')
  const { show: showBrightness } = result(Sun, 'Brightness', 'exit-pupil', 'The beam leaving the eyepiece and your pupil at the same scale')
  const { svg: detailView, show: showDetail } = result(Focus, 'Finest detail', 'resolving-power', 'Part of the view enlarged, beside the blur of the telescope, of the air and of both together')
  const blur = svgNode('feGaussianBlur', { stdDeviation: 0 })
  const blurFilter = svgNode('filter', { id: 'telescope-blur', filterUnits: 'userSpaceOnUse', x: -60, y: -60, width: 120, height: 120 })
  blurFilter.append(blur)
  // A star's spot falls off like a bell curve, to half its brightness half a blur width from the middle.
  const spot = svgNode('radialGradient', { id: 'telescope-spot' })
  const spotStops = [0, 0.25, 0.5, 0.75, 1].map((offset) => svgNode('stop', { offset, 'stop-opacity': offset === 1 ? 0 : (0.5 ** (4 * offset ** 2)).toFixed(2) }))
  spot.append(...spotStops)
  // Safari ignores CSS filter functions inside a drawing, so this one is a filter element too.
  const soft = svgNode('filter', { id: 'telescope-soft' })
  soft.append(svgNode('feGaussianBlur', { stdDeviation: 1 }))
  detailView.append(blurFilter, spot, soft)
  const closeUp = skyWindow(detailView, 'telescope-close-up', CLOSE_UP)
  const closeUpNote = ['Map detail', 'ends here'].map((line, index) => text(line, 0, index * 14, 'middle', 'planet-diagram-label'))
  closeUp.root.append(...closeUpNote)

  const credit = note(foldedText(container, 'About the model'), '')

  function change(key: keyof TelescopeSetup, value: number): void {
    setup = buildable({ ...setup, [key]: value }, key)
    if (key === 'aperture' || key === 'focalLength') telescopeSelect.value = ''
    syncSliders(key)
    render()
  }

  function syncSliders(except?: keyof TelescopeSetup): void {
    for (const [key, control] of Object.entries(sliders) as [keyof TelescopeSetup, ReturnType<typeof slider>][]) {
      if (key !== except && control.value() !== setup[key]) control.set(setup[key])
    }
  }

  telescopeSelect.addEventListener('change', () => {
    const chosen = TELESCOPES.find(([value]) => value === telescopeSelect.value)
    if (!chosen) return
    setup = buildable({ ...setup, aperture: chosen[2], focalLength: chosen[3] }, 'aperture')
    kind = chosen[4]
    syncSliders()
    render()
  }, { signal })
  targetSelect.addEventListener('change', () => {
    const chosen = targetSelect.value === 'selected' ? selected : TELESCOPE_TARGETS.find(({ id }) => id === targetSelect.value)
    if (chosen) showTarget(chosen)
  }, { signal })

  function showTarget(next: TelescopeTarget): void {
    target = next
    targetSelect.value = target.id
    for (const window of [eyepieceView, closeUp, nakedEye]) {
      window.target.replaceChildren()
      target.mount?.(window.target)
    }
    // A faint glow has no edges to blur, and Safari is slow to blur one this large.
    if (target.surface === undefined) closeUp.blurred.setAttribute('filter', 'url(#telescope-blur)')
    else closeUp.blurred.removeAttribute('filter')
    if (target.surface !== undefined) nakedEye.blurred.setAttribute('filter', 'url(#telescope-night-vision)')
    else nakedEye.blurred.removeAttribute('filter')
    for (const stop of spotStops) stop.setAttribute('stop-color', target.color ?? '#fff')
    const link = target.source && Object.assign(document.createElement('a'), { href: target.source.url, target: '_blank', rel: 'noreferrer', textContent: target.source.text })
    credit.replaceChildren('Simplified: perfect optics and a 7 mm pupil. The telescope is drawn with a larger eyepiece and eye, and its length is typical for its type. The blur in the view is drawn three times stronger so that it shows at this size. Background stars come from the app’s catalogs where the place in the sky is fixed; fainter ones are placed at random, in realistic numbers.', target.cluster?.members ? ` The places and magnitudes of ${target.name}’s ${target.cluster.halfOf === 'stars' ? 'fainter ' : ''}stars come from a model, not from measurements.`
      : target.modelled ? ` ${target.name} is drawn from the map’s 3D model as seen from Earth.` : '', ...link ? [' ', link, '.'] : [])
    showBackground()
  }

  function showBackground(members: readonly FieldStar[] = []): void {
    const shown = target
    // The Moon's glare drowns the stars around it. A planet wanders, so its stars are never the same.
    if (!target.sky) background = target.id === 'moon' ? [] : scatteredStars()
    else {
      const reach = catalogStars?.reach ?? 0
      // The Pleiades bring their own stars, complete to a fainter limit within their field.
      const own = target.stars && target.stars.length > 2 ? 78 : 0
      const beyond = own ? PLEIADES_LIMIT : reach
      background = [
        ...starsAround(target, catalogStars?.stars ?? []).filter(([x, y]) => Math.hypot(x, y) > own),
        ...scatteredStars().filter(([, , magnitude]) => magnitude > beyond),
        // An open cluster's bright stars are in the catalogs.
        ...target.cluster?.halfOf === 'stars' ? members.filter(([, , magnitude]) => magnitude > reach) : members,
      ]
      if (!catalogStars) {
        void host.skyStars().then((stars) => {
          catalogStars ??= { stars, reach: completeTo(stars.flatMap(({ apparent_mag }) => finiteMagnitude(apparent_mag) ? [apparent_mag] : [])) }
          if (target === shown) showBackground(members)
        }, () => {})
      }
      if (members.length === 0) {
        void target.cluster?.members?.().then((found) => { if (target === shown) showBackground(found) }, () => {})
      }
    }
    closeUpStars = aroundBrightest()
    nakedSky = null
    drawnResults = ''
    render()
  }

  function aroundBrightest(): typeof closeUpStars {
    const own = target.stars ?? []
    // A picture or a pair belongs in the middle; so does a single star.
    const field = !target.mount && target.separation === undefined && target.size > 0
      ? [...own, ...background].filter(([x, y]) => Math.hypot(x, y) < target.size / 2) : []
    const [atX, atY] = field.reduce<FieldStar>((brightest, star) => star[2] < brightest[2] ? star : brightest, [0, 0, Infinity])
    const near = (stars: readonly FieldStar[]) => stars.flatMap(([x, y, magnitude]): FieldStar[] =>
      Math.hypot(x - atX, y - atY) < CLOSE_UP_REACH ? [[x - atX, y - atY, magnitude]] : [])
    return { own: near(own), background: near(background), onStar: field.length > 0 }
  }

  const dots = (stars: readonly FieldStar[], perArcminute: number, radius: number, limit: number, color: string, widest = Infinity, scale = 1): SVGPathElement[] => {
    // One path per step of brightness keeps thousands of stars cheap.
    const steps: string[] = []
    for (const [x, y, magnitude] of stars) {
      if (magnitude > limit || Math.hypot(x, y) * perArcminute > radius) continue
      const step = Math.min(9, Math.floor(limit - magnitude))
      steps[step] = `${steps[step] ?? ''}M${(x * perArcminute).toFixed(1)},${(y * perArcminute).toFixed(1)}h0`
    }
    return steps.flatMap((d, step) => d ? [svgNode('path', { d, class: 'telescope-stars', stroke: color, 'stroke-width': Math.min(widest, (0.7 + step ** 2 * 0.045) * scale), 'stroke-opacity': Math.min(1, 0.45 + step * 0.16) })] : [])
  }

  function renderWindow(window: SkyWindow, { own, background }: StarField, radius: number, perArcminute: number, limit: number, surfaceBrightness: number, beam: number, blurUnits = 0, starScale = 1): void {
    for (const circle of [window.opening, window.rim, window.glow]) circle.setAttribute('r', radius.toFixed(2))
    const skyLight = 10 ** (-0.4 * (skySurface - 17))
    window.glow.setAttribute('opacity', (0.35 * (skyLight * surfaceBrightness) ** 0.4).toFixed(3))
    // Stars blur into spots; their drawn size grows only once the blur is wider than the dot.
    const spots = blurUnits > 2.2 ? own.filter(([x, y, magnitude]) => magnitude <= limit && Math.hypot(x, y) * perArcminute < radius + blurUnits) : []
    window.stars.replaceChildren(...dots(background, perArcminute, radius, limit, '#e8e4dc'),
      ...spots.length ? spots.map(([x, y, magnitude]) => svgNode('circle', { cx: x * perArcminute, cy: y * perArcminute, r: blurUnits, fill: 'url(#telescope-spot)', opacity: clamp((limit - magnitude) / 5, 0.35, 1) }))
        // A pair the eye can tell apart keeps a gap between its dots.
        : dots(own, perArcminute, radius, limit, target.color ?? '#fff', target.separation ? Math.max(1.4, target.separation / 60 * perArcminute * 0.7) : undefined, starScale))
    window.target.setAttribute('transform', `scale(${perArcminute})`)
    const dim = target.bright ? clamp(beam ** 0.8, 0.3, 1) : target.surface === undefined ? 0.8 : extendedOpacity(target.surface, surfaceBrightness)
    window.target.setAttribute('opacity', dim.toFixed(3))
    // Too small to show a disc, a planet looks like a bright star.
    if (target.bright && target.size * perArcminute < 2) window.stars.append(svgNode('circle', { r: 1.8, class: 'telescope-point' }))
  }

  /** Light of a faint surface against that of the sky around it; magnification dims both alike. */
  const contrast = (surface: number) => 10 ** (-0.4 * (surface - skySurface))

  /** How strongly a faint surface shows: the eye follows its share of the light in the view and the view's overall brightness. */
  function extendedOpacity(surface: number, surfaceBrightness: number): number {
    const ratio = contrast(surface)
    // Near the limit of what stands out from the sky, a glow vanishes quickly.
    return clamp(2 * Math.sqrt(ratio / (1 + ratio)) * Math.min(1, ratio / 0.08) * surfaceBrightness ** 0.3, 0.04, 1)
  }

  function render(): void {
    const optics = opticsOf(setup)
    const { magnification, trueField, exitBeam, usedAperture, surfaceBrightness } = optics
    const nakedLimit = SKIES[sky].limit
    skySurface = skyBrightness(nakedLimit)
    const limit = limitingMagnitude(usedAperture, nakedLimit)
    const blurArcsec = combinedBlur(setup.aperture, AIRS[air].blur)

    const perArcminute = magnification * VIEW_SCALE / 60
    const radius = setup.apparentField / 2 * VIEW_SCALE
    const viewBlurUnits = blurArcsec / 60 * perArcminute
    const field = { own: target.stars ?? [], background }
    renderWindow(eyepieceView, field, radius, perArcminute, limit, surfaceBrightness, exitBeam, viewBlurUnits)
    // Only discs and surfaces are blurred more strongly; a double star that splits must look split.
    const drawnBlur = viewBlurUnits * VIEW_BLUR / 2.355
    viewBlur.setAttribute('stdDeviation', drawnBlur.toFixed(2))
    if (drawnBlur > 0.2 && target.surface === undefined) eyepieceView.blurred.setAttribute('filter', 'url(#telescope-view-blur)')
    else eyepieceView.blurred.removeAttribute('filter')
    // No slider changes what the naked eye sees.
    if (nakedSky !== sky) renderWindow(nakedEye, field, NAKED_EYE.radius, NAKED_EYE.scale / 60, nakedLimit, 1, EYE_PUPIL_MM, 0, 1.3)
    nakedSky = sky
    // Never so small that the ring hides what it marks.
    const patchRadius = clamp(trueField / 2 * NAKED_EYE.scale, 5, NAKED_EYE.radius)
    patch.setAttribute('r', patchRadius.toFixed(2))
    // The lines that touch both circles: the ring opens up into the whole view.
    const distance = VIEW.x - NAKED_EYE.x
    const sine = (radius - patchRadius) / distance, cosine = Math.sqrt(1 - sine ** 2)
    guides.forEach((guide, index) => {
      const side = index ? 1 : -1
      for (const [key, value] of Object.entries({ x1: NAKED_EYE.x - patchRadius * sine, y1: NAKED_EYE.y + side * patchRadius * cosine, x2: VIEW.x - radius * sine, y2: VIEW.y + side * radius * cosine })) guide.setAttribute(key, value.toFixed(2))
    })

    viewTitle.textContent = `Eyepiece · ${number(magnification)}×`
    // Only as high as the view, always the larger circle, and its label.
    const reach = radius + 3
    viewTitle.setAttribute('y', String(-reach - 4))
    view.setAttribute('viewBox', `0 ${(-reach - 18).toFixed(1)} 440 ${(2 * reach + 35).toFixed(1)}`)
    fieldLabel.setAttribute('y', (VIEW.y + radius + 15).toFixed(2))
    fieldLabel.textContent = `${angle(trueField)} of sky, ${angle(setup.apparentField)} wide to your eye`

    verdict.textContent = describeTarget(limit, magnification, trueField * 60, blurArcsec)
    renderPath(optics)
    // A wider eyepiece shows more sky, but changes none of the results.
    const { aperture, focalLength, eyepiece, barlow } = setup
    const key = `${aperture} ${focalLength} ${eyepiece} ${barlow} ${sky} ${air}`
    if (key === drawnResults) return
    drawnResults = key
    renderCloseUp(optics, limit, blurArcsec)
    renderResults(optics, limit, blurArcsec)
  }

  function renderCloseUp({ magnification, surfaceBrightness, exitBeam }: ReturnType<typeof opticsOf>, limit: number, blurArcsec: number): void {
    const perArcminute = magnification * CLOSE_UP.scale / 60
    const blurUnits = blurArcsec / 60 * perArcminute
    const pixelated = target.detail !== undefined && target.detail / 60 * perArcminute > 2.4
    renderWindow(closeUp, closeUpStars, CLOSE_UP.radius, perArcminute, limit, surfaceBrightness, exitBeam, blurUnits)
    blur.setAttribute('stdDeviation', (blurUnits / 2.355).toFixed(2))
    closeUp.target.setAttribute('visibility', pixelated ? 'hidden' : 'visible')
    for (const line of closeUpNote) line.setAttribute('visibility', pixelated ? 'visible' : 'hidden')
  }

  const targetName = () => target.name.split(' (')[0]!.replace(/^(?=Moon$|Pleiades$|.*(?:Nebula|Galaxy|Cluster|Cloud|Remnant|Loop|Ring)$)/, 'The ')

  function describeTarget(limit: number, magnification: number, field: number, blurArcsec: number): string {
    const name = targetName()
    const span = name === 'The Pleiades' ? 'span' : 'spans'
    if (target.separation !== undefined) {
      const apart = target.separation * magnification / 60
      const told = `${target.name.split(' (')[0]}’s two stars are ${number(target.separation)}″ apart. Magnified ${number(magnification)}×, that is ${number(apart)}′`
      if (target.separation < blurArcsec) return `${told}, but the blur of ${number(blurArcsec, 2)}″ melts them into one.`
      return apart < 4 ? `${told}: still too tight for the eye, which needs about 4′.` : `${told}: wide enough for the eye to see two.`
    }
    if (target.cluster?.hidden) return `${name} lies behind so much dust that hardly any of its visible light gets through. To the eye it stays dark, or nearly so, in any of these telescopes.`
    if (target.size === 0) {
      const magnitude = target.stars![0]![2], shown = number(magnitude).replace('-', '−')
      return magnitude <= limit ? `${target.name} has magnitude ${shown}. This telescope reaches ${limit.toFixed(1)} under this sky, so the star shows.`
        : `${target.name} has magnitude ${shown}, too faint for this telescope, which reaches ${limit.toFixed(1)} under this sky.`
    }
    // A glow this much fainter than the sky is lost in it.
    if (target.surface !== undefined && contrast(target.surface) < 0.05) return `${name} ${span} ${angle(target.size / 60)}, but its glow is on average only ${percent(contrast(target.surface))} as bright as this sky. At most its brightest parts show.`
    if (target.cluster) {
      const { halfOf, brightest } = target.cluster
      const part = `Half of the ${halfOf} of ${name.replace(/^The /, 'the ')} ${halfOf === 'stars' ? 'lie' : 'lies'} within ${angle(target.size / 60)}`
      if (target.size > field) return `${part}, more than the ${angle(field / 60)} this view holds. A lower magnification shows more of it.`
      return `${part}. Magnified ${number(magnification)}×, that looks ${angle(target.size / 60 * magnification)} wide.${brightest === undefined ? ''
        : brightest < limit ? ' Its brightest stars show as single points.' : ' Its stars are too faint to see one by one, so it stays a soft glow.'}`
    }
    if (target.size > field) return `${name} ${span} ${angle(target.size / 60)}, more than the ${angle(field / 60)} this view holds. A lower magnification shows more of it.`
    return `${name} ${span} ${angle(target.size / 60)}. Magnified ${number(magnification)}×, ${span === 'span' ? 'they look' : 'it looks'} ${angle(target.size / 60 * magnification)} wide${target.id === 'moon' ? '' : `, ${number(target.size * magnification / MOON_SIZE, 2)} times as wide as the Moon without a telescope`}.${
      target.bright && magnification > highestUsefulMagnification(blurArcsec) ? ' Its blur grows with it, so nothing more shows.' : ''}`
  }

  /** The setup the drawing of the light's path was last made for; nothing else changes it. */
  let drawnPath = ''
  function renderPath({ magnification, effectiveFocalLength, exitBeam }: ReturnType<typeof opticsOf>): void {
    const { aperture, focalLength, eyepiece, barlow } = setup
    const key = `${aperture} ${focalLength} ${eyepiece} ${barlow} ${kind}`
    if (key === drawnPath) return
    drawnPath = key
    const { nodes, names, height, kind: shown } = telescopeDiagram(setup, kind, exitBeam)
    pathLayer.replaceChildren(...nodes)
    path.setAttribute('viewBox', `0 0 440 ${height.toFixed(1)}`)
    const focused = `${number(effectiveFocalLength)} mm`
    const mainName = shown === 'refractor' ? 'Main lens' : 'Main mirror'
    parts.main(mainName, names.main, `Gathers the light and focuses it into a small image after ${number(setup.focalLength)} mm, its focal length. The orange dot marks the image.`)
    parts.small('Small mirror', names.small, shown === 'reflector' ? 'Sends the light out of the side of the tube, so you can look in without blocking the view.'
      : 'Sends the light back through a hole in the main mirror, so a long focal length fits into a short tube.')
    parts.eyepiece('Eyepiece', names.eyepiece, `${setup.barlow > 1 ? `The Barlow lens makes the telescope’s ${number(setup.focalLength)} mm act like ${focused}. ` : ''}The eyepiece is a magnifying glass for the small image. It lets you see it from ${number(setup.eyepiece)} mm, not ${focused}: ${number(magnification)}× closer. This focal length is the distance from the image to the lens, not the size of the eyepiece itself.`)
    parts.eye('Your eye', names.eye, exitBeam > EYE_PUPIL_MM ? `The light leaves the eyepiece as a beam ${number(exitBeam, 2)} mm wide, but your pupil takes in only ${EYE_PUPIL_MM} mm. The red part is lost.`
      : `The light leaves the eyepiece as a beam ${number(exitBeam, 2)} mm wide and enters your pupil, which opens to ${EYE_PUPIL_MM} mm in the dark.`)
    underlineNames()
  }

  function renderResults({ magnification, effectiveFocalLength, exitBeam, usedAperture, lightGrasp, surfaceBrightness }: ReturnType<typeof opticsOf>, limit: number, blurArcsec: number): void {
    const label = (content: string, x: number, y: number, anchor: 'start' | 'middle' | 'end' = 'middle') => text(content, x, y, anchor, 'planet-diagram-label')
    const circle = (x: number, y: number, r: number, className: string) => svgNode('circle', { cx: x, cy: y, r: Math.max(0.6, r).toFixed(2), class: className })

    // A logarithmic scale from 1× to 2,000×.
    const at = (value: number) => 6 + 208 * Math.log(clamp(value, 1, 2000)) / Math.log(2000)
    const lowest = setup.aperture / EYE_PUPIL_MM, highest = highestUsefulMagnification(blurArcsec)
    const band = (from: number, to: number, className: string, title: string) => {
      const node = svgNode('rect', { x: from, y: 34, width: Math.max(0, to - from), height: 10, class: className })
      node.append(svgNode('title', {}, title))
      return node
    }
    const marker = at(magnification)
    showMagnification(`${number(magnification)}×`,
      `${number(effectiveFocalLength)} mm ÷ ${number(setup.eyepiece)} mm. ${magnification < lowest ? `Below ${number(lowest, 2)}×, the beam is wider than your pupil and light is lost.`
        : magnification > highest ? `Above ${number(highest, 2)}×, the view gets bigger and dimmer but shows nothing more.` : `Useful from ${number(lowest, 2)}× to ${number(highest, 2)}× with this aperture and air.`}`, [
        band(6, at(lowest), 'telescope-band is-lossy', 'Beam wider than the pupil'), band(at(lowest), at(highest), 'telescope-band is-useful', 'Useful magnification'), band(at(highest), 214, 'telescope-band is-empty', 'No more detail'),
        label(`${number(lowest, 2)}×`, at(lowest), 60), label(`${number(highest, 2)}×`, at(highest), 60),
        svgNode('path', { d: `M${marker},30l-5,-9h10Z`, class: 'gw-marker-solid' }), svgNode('path', { d: `M${marker},30v18`, class: 'gw-marker' }),
      ])

    // The largest aperture fills the tile, so every opening and the pupil share one scale.
    const perMillimetre = 76 / APERTURE_RANGE[1]
    const open = setup.aperture / 2 * perMillimetre, used = usedAperture / 2 * perMillimetre
    showLight(`${number(lightGrasp)}×`, `(${number(usedAperture)} ÷ ${EYE_PUPIL_MM})² times the light your pupil takes in. Faintest star: magnitude ${limit.toFixed(1)}, instead of ${SKIES[sky].limit}.${
      usedAperture < setup.aperture * 0.995 ? ` Only ${number(usedAperture)} mm of the aperture reach your eye.` : ''}`, [
      ...used < open * 0.995 ? [circle(64, 40, open, 'telescope-unused')] : [], circle(64, 40, used, 'telescope-used'),
      label(`${number(setup.aperture)} mm`, 112, 24, 'start'), label('Your pupil', 112, 56, 'start'), circle(170, 52.5, EYE_PUPIL_MM / 2 * perMillimetre, 'telescope-used'),
    ])

    // The widest beam, from the widest aperture at the fastest focal ratio, still fits.
    const beamScale = 5.8
    const beam = exitBeam / 2 * beamScale, pupil = EYE_PUPIL_MM / 2 * beamScale
    showBrightness(percent(surfaceBrightness), `${number(setup.aperture)} mm ÷ ${number(magnification)} = a beam ${number(exitBeam, 2)} mm wide. ${exitBeam >= EYE_PUPIL_MM
      ? 'It fills your pupil, so nebulae and the sky look as bright as without a telescope: it makes them bigger, never brighter.'
      : `It covers ${percent(surfaceBrightness)} of your pupil, so nebulae and the sky look ${percent(surfaceBrightness)} as bright as without a telescope, spread over a bigger image. Stars stay points and keep all their light.`}`, [
      ...beam > pupil ? [circle(64, 40, beam, 'telescope-unused')] : [], circle(64, 40, Math.min(beam, pupil), 'telescope-used'), circle(64, 40, pupil, 'gw-reference'),
      label('Beam', 134, 35, 'start'), label('Pupil', 134, 53, 'start'),
      circle(124, 31, 4, 'telescope-used'), circle(124, 49, 4, 'gw-reference'),
    ])

    // The widest blur, of the smallest telescope in unsteady air, still fits its row.
    const arcsecond = 8
    const own = dawesLimit(setup.aperture), airBlur = AIRS[air].blur
    const blob = (y: number, size: number, className: string, name: string) => {
      const spot = circle(108, y, size / 2 * arcsecond, `telescope-blob ${className}`)
      spot.setAttribute('filter', 'url(#telescope-soft)')
      return [spot, label(`${name} ${number(size, 2)}″`, 128, y + 4, 'start')]
    }
    // How many blur spots fit across a disc or glow says what the arcseconds mean for it; star fields have the verdict.
    const across = target.size > 0 && !target.stars && !target.cluster && target.separation === undefined
      ? ` ${targetName()} spans ${angle(target.size / 60)}, about ${number(target.size * 60 / blurArcsec)} spots across.` : ''
    showDetail(`${number(blurArcsec, 2)}″`, `${closeUpStars.onStar ? 'The brightest star' : 'The middle of the view'}, enlarged. Each point of light blurs into a spot: ${number(own, 2)}″ from the telescope, ${
      number(airBlur, 2)}″ from the air, ${number(blurArcsec, 2)}″ together. Smaller spots show finer detail.${across} ${
      own < airBlur ? 'Here the air sets the limit.' : 'Here a wider telescope would show finer detail.'}`, [
      ...blob(14, own, 'is-center', 'Telescope'), ...blob(40, airBlur, 'is-edge', 'Air'), ...blob(66, blurArcsec, 'is-both', 'Both'),
    ])
  }

  function renderTargets(): void {
    const object = host.selectedObject()
    selectedFor = object?.id
    selected = targetForObject(object, object ? starDisplayColor(object, host.colorMode()).getStyle() : '#fff')
    const option = ({ id, name }: TelescopeTarget) => Object.assign(document.createElement('option'), { value: id, textContent: name })
    const group = Object.assign(document.createElement('optgroup'), { label: 'Selected object' })
    if (selected) group.append(option(selected))
    targetSelect.replaceChildren(...TELESCOPE_TARGETS.map(option), ...selected ? [group] : [])
    if (target.id !== 'selected') targetSelect.value = target.id
    else showTarget(selected ?? TELESCOPE_TARGETS[0]!)
  }
  // The map's selection can change while the card stays open.
  for (const event of ['pointerdown', 'focus']) targetSelect.addEventListener(event, () => { if (host.selectedObject()?.id !== selectedFor) renderTargets() }, { signal })

  const reset = () => {
    setup = defaults()
    telescopeSelect.value = DEFAULT_TELESCOPE[0]
    kind = DEFAULT_TELESCOPE[4]
    sky = 'suburbs'
    air = 'average'
    setSky(sky)
    setAir(air)
    setBarlow('1')
    syncSliders()
    render()
  }
  // Every control starts at the defaults a reset returns to.
  telescopeSelect.value = DEFAULT_TELESCOPE[0]
  renderTargets()
  showTarget(target)
  return { reset, open: renderTargets }
}
