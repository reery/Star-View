import { Camera, Check, Play, Square, createElement, type IconNode } from 'lucide'
import type { Star } from './catalog-model'
import { clamp, svgNode } from './glossary-widget'
import { seededRandom } from './nebula-layer'
import { cepheidDistance, cepheidPower, coinDistanceKm, distanceAgainst, distanceOf, FAR_JUMP, isGiantProblem, jumpOf, landmarkFor, metersOnMoon, PARALLAX_STARS, parallaxSubject, photoMonths, placingSteps, TELESCOPES, telescopeError, widthInOrbits, type Landmark, type ParallaxStar, type TelescopeId } from './parallax-model'
import { createParallaxSky, masText } from './parallax-sky'
import { loadStarDetails } from './selected-star-details'
import type { StarViewer } from './viewer'
import './parallax.css'

type Page = 'move' | 'measure' | 'mas' | 'more'
type Topic = 'backdrop' | 'precision' | 'uncertainty' | 'methods' | 'next'

const WIDTH = 360, HEIGHT = 290, MIDDLE = 180
const PHOTO_SCALE = 0.156, LENS_SCALE = 7, EXAMPLE_LY = 500, LIGHT_YEARS_PER_PARSEC = 3.26156
const BLUE = '#79d4ff', WARM = '#ffe7c4', VIOLET = '#d7a6ff', MUTED = 'var(--muted)', INK = 'var(--ink)', ACCENT = 'var(--accent)'

const random = seededRandom(0x9a7a11)
const photoStars = Array.from({ length: 40 }, () => [random() * WIDTH, random() * HEIGHT] as const)
const scatter = Array.from({ length: 900 }, () => {
  const radius = Math.sqrt(-2 * Math.log(1 - random())), angle = 2 * Math.PI * random()
  return [radius * Math.cos(angle), radius * Math.sin(angle)] as const
})

const line = (x1: number, y1: number, x2: number, y2: number, stroke: string, dash = '', width = 1.6) =>
  svgNode('line', { x1, y1, x2, y2, stroke, 'stroke-width': width, 'stroke-dasharray': dash || 'none' })
const label = (content: string, x: number, y: number, anchor: 'start' | 'middle' | 'end' = 'middle', fill = INK) =>
  svgNode('text', { x, y, 'text-anchor': anchor, fill }, content)
const circle = (cx: number, cy: number, r: number, fill: string, opacity = 1) => svgNode('circle', { cx, cy, r, fill, opacity })
const path = (d: string, fill: string, stroke = 'none', width = 1) => svgNode('path', { d, fill, stroke, 'stroke-width': width })
/** Many round dots in one node. */
const points = (list: readonly (readonly [number, number])[], size: number, stroke = '#cdd8e2', opacity = 0.65) =>
  svgNode('path', { d: list.map(([x, y]) => `M${x.toFixed(1)} ${y.toFixed(1)}h0`).join(''), stroke, 'stroke-width': size, 'stroke-linecap': 'round', opacity })
const glow = (x: number, y: number, color: string, size = 5, opacity = 1) => {
  const group = svgNode('g', { opacity })
  group.append(circle(x, y, size * 2.6, color, 0.16), circle(x, y, size * 1.6, color, 0.3), circle(x, y, size, color))
  return group
}
const lightYears = (ly: number) => ly < 100 ? ly.toFixed(1).replace('.0', '') : ly < 1e4 ? (Math.round(ly / 10) * 10).toLocaleString('en-US')
  : ly < 1e6 ? (Math.round(ly / 1e3) * 1e3).toLocaleString('en-US') : ly < 1e9 ? `${Math.round(ly / 1e6)} million` : `${(ly / 1e9).toFixed(1)} billion`
const percent = (value: number) => value < 1 ? value.toPrecision(1) : value < 10 ? value.toFixed(1).replace('.0', '') : String(Math.round(value))
const times = (value: number) => Number(value.toPrecision(2)).toLocaleString('en-US')
const kilometers = (km: number) => km < 10 ? km.toFixed(1) : Number(km.toPrecision(km < 1000 ? 3 : 2)).toLocaleString('en-US', { maximumFractionDigits: 0 })
const tooDim = (value: number) => value < 1e6 ? Number(value.toPrecision(2)).toLocaleString('en-US') : `${Number((value / 1e6).toPrecision(2))} million`
const length = (meters: number) => meters < 1 ? `${Number((meters * 100).toPrecision(2))} cm` : meters < 1000 ? `${Number(meters.toPrecision(2))} m` : `${Number((meters / 1000).toPrecision(2))} km`
/** Compares a length on the Moon with the thing closest to it. */
function comparison(meters: number): string {
  const [, size, name] = landmarkFor(meters), ratio = meters / size
  return ratio > 0.8 && ratio < 1.25 ? `about as long as ${name}` : ratio >= 1.25 ? `${times(ratio)} times as long as ${name}` : `${Math.round(ratio * 100)}% as long as ${name}`
}

function add<K extends keyof HTMLElementTagNameMap>(host: HTMLElement, tag: K, className = '', content = ''): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), { className, textContent: content })
  if (node instanceof HTMLButtonElement) node.type = 'button'
  host.append(node)
  return node
}

/** Typical errors in milliarcseconds, from faint to strong in the chart, with a place for each name above its curve. */
const ERROR_CURVES = [['Ground', 10, '#4d6f84', 134, 46, 'middle'], ['Hipparcos', 1, '#5a8fae', 190, 28, 'middle'], ['Gaia, faintest', 0.4, '#69b1d8', 208, 46, 'start'], ['Gaia, best', 0.01, BLUE, 314, 28, 'middle']] as const
const METHODS = [['1. Yearly jump (parallax)', 1, 1.6e5], ['2. Pulsing stars', 300, 9.5e7], ['3. Exploding stars', 1e7, 1e10], ['4. Stretched light', 1e8, 1.35e10]] as const
/** Viewpoints for a wider step aside, as the width of the step in Earth–Sun distances. */
const BASELINES = [['earth', 'Earth’s orbit', 2], ['jupiter', 'Jupiter’s orbit', 10.4], ['horizons', 'New Horizons', 47.1]] as const
const uncertainty = (errorMas: number, ly: number) => 200 * errorMas / jumpOf(ly)
const errorX = (ly: number) => 44 + Math.log10(clamp(ly, 10, 1e6) / 10) / 5 * 300
const methodX = (ly: number) => 16 + Math.log10(clamp(ly, 1, 2e10)) / Math.log10(2e10) * 328


/** Simple shapes of one unit's length, standing on the ground. */
const SHAPES: Record<Landmark[0], readonly (readonly [string, string])[]> = {
  coin: [['M0-.5a.5.5 0 1 0 1 0a.5.5 0 1 0-1 0z', '#e7a05b'], ['M.1-.5a.4.4 0 1 0 .8 0a.4.4 0 1 0-.8 0z', '#c98243']],
  phone: [['M.04-.5H.96Q1-.5 1-.46V-.04Q1 0 .96 0H.04Q0 0 0-.04V-.46Q0-.5 .04-.5Z', '#5c6670'], ['M.07-.45H.93V-.05H.07Z', '#9cc4dd']],
  person: [['M0-.14a.09.09 0 1 0 .18 0a.09.09 0 1 0-.18 0z', '#f1ece2'], ['M.19-.24H.58V-.02H.19zM.58-.22H1V-.14H.58zM.58-.12H1V-.03H.58z', '#dcd6ca']],
  car: [['M0-.1Q0-.2 .12-.21L.28-.33H.66L.82-.21Q1-.2 1-.08V-.05H0Z', '#d9694f'], ['M.14-.06a.08.08 0 1 0 .16 0a.08.08 0 1 0-.16 0zM.7-.06a.08.08 0 1 0 .16 0a.08.08 0 1 0-.16 0z', '#22262a']],
  bus: [['M0-.26H1V-.03H0Z', '#e2b64a'], ['M.04-.22H.96V-.14H.04Z', '#52606b'], ['M.14-.03a.04.04 0 1 0 .08 0a.04.04 0 1 0-.08 0zM.76-.03a.04.04 0 1 0 .08 0a.04.04 0 1 0-.08 0z', '#22262a']],
  court: [['M0-.34H1V0H0Z', '#4d8a62'], ['M.02-.32H.98V-.3H.02zM.02-.04H.98V-.02H.02zM.02-.32H.04V-.02H.02zM.96-.32H.98V-.02H.96zM.49-.34H.51V0H.49zM.26-.18H.74V-.16H.26z', '#e8f0ea']],
  jet: [['M0-.12Q.03-.18 .14-.18H.86L.96-.34H1L.97-.14Q.9-.08 .8-.08H.12Q.02-.08 0-.12Z', '#e6ebf0'], ['M.4-.11H.56L.7 0H.62Z', '#aab6c0']],
  pitch: [['M0-.3H1V0H0Z', '#4f8f4a'], ['M.02-.28H.98V-.27H.02zM.02-.03H.98V-.02H.02zM.02-.28H.03V-.02H.02zM.97-.28H.98V-.02H.97zM.495-.28H.505V-.02H.495zM.02-.2H.12V-.19H.02zM.02-.11H.12V-.1H.02zM.88-.2H.98V-.19H.88zM.88-.11H.98V-.1H.88z', '#e8f0ea']],
  ship: [['M0-.07H1L.95 0H.06Z', '#33485c'], ['M.1-.16H.88V-.07H.1zM.2-.2H.7V-.16H.2z', '#eef2f5'], ['M.58-.25H.64V-.2H.58z', '#d9694f']],
  bridge: [['M0-.04H1V-.028H0zM.24-.11H.255V0H.24zM.745-.11H.76V0H.745z', '#d9583a'], ['M0-.04Q.16-.05 .247-.11Q.5 .02 .753-.11Q.84-.05 1-.04L1-.046Q.85-.058 .753-.118Q.5 .008 .247-.118Q.15-.058 0-.046Z', '#d9583a']],
}

const TOPICS: Record<Topic, { name: string; title: string; body: string; sources: readonly (readonly [string, string])[]; stepsTitle?: string; steps?: readonly (readonly [string, string])[]; facts: readonly (readonly [string, string])[] }> = {
  backdrop: {
    name: 'Backdrop', title: 'What stays still behind the star?',
    body: 'You see a star jump only against something behind it. If that backdrop jumps too, part of the jump is hidden and the star seems farther away than it is. Try it with a star whose real distance is 500 light-years: move the backdrop away and watch what you would measure.',
    facts: [
      ['What are far-away stars?', 'Ordinary stars. Only their distance sets them apart: they lie far behind the star you measure. They jump too, but so little that it hardly matters.'],
      ['How do we find them?', 'By comparing all the stars in the picture. Most hold still against each other, and a nearby one stands out. Being faint is a hint, not proof: a dim star can also be close. In 1838 Friedrich Bessel measured 61 Cygni against two other stars, and suspected that one of them jumped a little too.'],
      ['What works best?', 'Quasars, the blazing centers of distant galaxies, powered by giant black holes. They look like points, as stars do, but most are billions of light-years away. Their light gives them away: it is stretched by its long trip through growing space. Gaia checks its whole sky against about 1.6 million of them.'],
    ],
    sources: [['Gaia’s quasar frame', 'https://arxiv.org/abs/2204.12574'], ['The first star distances revisited', 'https://arxiv.org/abs/2009.11913'], ['Quasars', 'https://en.wikipedia.org/wiki/Quasar']],
  },
  precision: {
    name: 'Precision', title: 'How can anyone measure that?',
    body: 'No telescope sees a person on the Moon. But a star’s blurry image has a middle, and the middle can be found far more finely than the blur is wide. Gaia places a steady star to about 0.01 mas: a coin on the Moon. The picture shows a star that jumps 13.1 mas, as Betelgeuse does. Each circle shows where the star could be, half a year apart.',
    facts: [
      ['Why space, light and visits?', 'Air smears a star into a blur about 75 times as wide as Betelgeuse’s jump; in space the blur is about ten times smaller. Each bit of light lands somewhere in the blur, and thousands show where its middle is. Repeat visits cancel small errors. Gaia visited each star about 70 times in five years.'],
      ['Why is Betelgeuse still uncertain?', 'Its disc is more than three times as wide as its jump, and bright patches on it come and go. So its middle wanders, and a sharper telescope alone would not fix that. Gaia’s release of December 2026 lists it for the first time, but with no parallax.'],
    ],
    sources: [['Gaia’s fourth data release', 'https://arxiv.org/abs/2612.03167'], ['Betelgeuse’s distance', 'https://arxiv.org/abs/1706.06020'], ['How giants’ middles wander', 'https://arxiv.org/abs/2409.03422']],
  },
  uncertainty: {
    name: 'Limits', title: 'How far can we measure?',
    body: 'Twice as far away, the jump is half as big but the error stays the same, so the uncertainty in percent doubles. For a star seen well by Gaia it reaches 10% at about 33,000 light-years.',
    facts: [
      ['When does it get uncertain?', 'When a star is far, faint or huge. Far: the jump shrinks. Faint: less light, so the middle is harder to find; Gaia’s error for its faintest stars is about 40 times that for its best. Huge: a star wider than Earth’s orbit has a disc wider than its jump, however near it is.'],
      ['Where is the limit today?', 'In December 2026, Gaia’s team averaged the jumps of millions of stars to measure a neighboring galaxy, the Large Magellanic Cloud, to about 5%.'],
    ],
    sources: [['Gaia’s fourth data release', 'https://arxiv.org/abs/2612.03167'], ['The Large Magellanic Cloud’s parallax', 'https://arxiv.org/abs/2612.14073']],
  },
  methods: {
    name: 'Other ways', title: 'How do we measure galaxies?',
    body: 'In four steps. Each one teaches us the true power of something brighter, which we can then spot farther away. Move the distance to see which steps reach it.',
    steps: [
      ['1. The yearly jump', 'Parallax needs no guess about the star. It reaches stars across much of our galaxy, and it sets the scale for everything below.'],
      ['2. Pulsing stars', 'Some giant stars, the Cepheids, grow brighter and fainter like clockwork. Powerful ones take longer. Parallax gave us the distances of nearby ones, so we know how powerful each rhythm is. A star’s rhythm is like the watts printed on a light bulb. Find one in another galaxy, time it, and you know its true power. How dim it looks then tells how far away it is. Try it below.'],
      ['3. Exploding stars', 'One kind of supernova always reaches nearly the same power, billions of times that of the Sun. We know how much, because some went off in galaxies where Cepheids had already given the distance. They can be seen billions of light-years away.'],
      ['4. Stretched light', 'Space grows while light crosses it, and stretches the light. Supernovae showed how stretch and distance go together. So for the farthest galaxies, measuring the stretch is enough.'],
    ],
    facts: [
      ['What about radio telescopes?', 'They see the same yearly jump. They do not send signals to a star, they listen. Dishes far apart work as one giant telescope and see through dust. In 2017 they measured a star-forming cloud on the far side of the Milky Way, about 66,000 light-years away. Adding radio positions moved Betelgeuse from about 500 to 720 light-years.'],
      ['How sure are we?', 'Each step adds its own error. Dust on the way dims a star and makes it seem too far, so it must be corrected for. Astronomers check the steps against each other wherever they overlap. Today the first steps to other galaxies agree to a few percent.'],
    ],
    sources: [['Parallaxes of Cepheids', 'https://arxiv.org/abs/astro-ph/0612465'], ['Hubble’s star in Andromeda', 'https://arxiv.org/abs/1111.0262'], ['Cepheids and supernovae', 'https://arxiv.org/abs/2112.04510'], ['The far side of the Milky Way', 'https://arxiv.org/abs/1710.06489'], ['Betelgeuse by radio', 'https://arxiv.org/abs/1706.06020']],
  },
  next: {
    name: 'What’s next', title: 'What if we step farther aside?',
    body: 'The simplest way to a bigger jump is a wider step aside. In 2020 the New Horizons spacecraft, far beyond Pluto, photographed Proxima Centauri at the same time as telescopes on Earth. The star had jumped so far that you can see it by comparing the two pictures.',
    stepsTitle: 'Future projects',
    steps: [
      ['Since 2026: Rubin Observatory', 'From a mountain in Chile it films the whole southern sky for ten years. It will measure the jumps of nearby stars far too faint for Gaia, among them thousands of brown dwarfs.'],
      ['Since 2026: Roman Space Telescope', 'Launched on August 30, 2026. It sees as sharply as Hubble, but 200 times more sky at once, in infrared light that passes through dust.'],
      ['After 2030: Gaia’s last release', 'All ten and a half years of Gaia’s data together. Errors should shrink by about 30% compared with today’s release, so every star can be measured about 1.4 times as far away.'],
      ['2032: JASMINE', 'A Japanese space telescope for the crowded heart of the Milky Way, which dust hides from Gaia.'],
      ['About 2035: LISA', 'Three spacecraft, 2.5 million km apart, will feel ripples in space from merging black holes. The strength of the ripples gives the distance directly, without any of the steps before.'],
      ['2040s: GaiaNIR', 'A proposed successor to Gaia that would see through the dust of our galaxy. It is not approved yet.'],
    ],
    facts: [],
    sources: [['New Horizons’ parallaxes', 'https://arxiv.org/abs/2506.21666'], ['Rubin’s brown dwarfs', 'https://noirlab.edu/public/news/noirlab2417/'], ['Roman', 'https://www.stsci.edu/roman'], ['Gaia’s releases', 'https://www.cosmos.esa.int/web/gaia/release'], ['Gaia performance', 'https://www.cosmos.esa.int/web/gaia/science-performance'], ['JASMINE', 'https://www.isas.jaxa.jp/en/missions/spacecraft/future/jasmine.html'], ['LISA', 'https://www.esa.int/Science_Exploration/Space_Science/LISA_factsheet']],
  },
}

interface ParallaxHost {
  /** The map, over which the sky lesson draws. */
  scene: HTMLElement
  /** Selects an example star on the map, loading it if needed, or returns to a star that is on the map. */
  select(star: typeof PARALLAX_STARS[number] | string): void
  /** Called before the lesson takes the view, and after it has given it back. */
  take(): void
  release(): void
}

/** Builds the Parallax insight: a small card beside the map, which shows the lesson itself. */
export function initializeParallax(host: HTMLElement, signal: AbortSignal, app: ParallaxHost) {
  let page: Page = 'move', topic: Topic = 'backdrop', from: 'earth' | 'outside' = 'earth'
  let star: ParallaxStar | null = null, reason = '', objectId: string | null | undefined, loading = 0
  let viewer: StarViewer | undefined, live = false
  let telescope: TelescopeId = 'gaia', checked = false
  let masLy = 8.6, limitLy = 500, backdropLog = 3, rhythm = 31, faintness = 19.4
  let baseline: typeof BASELINES[number][0] = 'horizons'
  const observation = { space: true, light: 1e6, visits: 70, betelgeuse: false }

  const sky = createParallaxSky(app.scene, signal, () => {
    const box = host.closest('.dock-card')?.getBoundingClientRect()
    return box?.width ? box : null
  }, () => { if (live) render() })

  const toTop = () => { host.scrollTop = 0 }
  const choice = <T extends string>(controls: HTMLElement, name: string, options: readonly (readonly [T, string])[], set: (value: T) => void, className = 'unit-options') => {
    const group = add(controls, 'div', className)
    group.setAttribute('role', 'group')
    group.setAttribute('aria-label', name)
    const buttons = options.map(([value, option]) => {
      const button = add(group, 'button', '', option)
      button.addEventListener('click', () => set(value), { signal })
      return button
    })
    const sync = (value: T | null, available: (value: T) => boolean = () => true) => options.forEach(([option], index) => {
      buttons[index]!.setAttribute('aria-pressed', String(option === value))
      buttons[index]!.disabled = !available(option)
    })
    return Object.assign(sync, { group })
  }
  const range = (controls: HTMLElement, name: string, [min, max, step]: readonly [number, number, number], unit: () => string, set: (value: number) => void) => {
    const row = add(controls, 'label', 'range-filter'), heading = add(row, 'span', 'range-heading')
    add(heading, 'span', '', name)
    const output = add(heading, 'output')
    const input = Object.assign(document.createElement('input'), { type: 'range', min: String(min), max: String(max), step: String(step) })
    input.setAttribute('aria-label', name)
    row.append(input)
    input.addEventListener('input', () => { set(input.valueAsNumber); render() }, { signal })
    return Object.assign((value: number) => {
      if (document.activeElement !== input || Math.abs(input.valueAsNumber - value) > step) input.value = String(value)
      const text = unit()
      if (output.textContent !== text) {
        output.textContent = text
        input.setAttribute('aria-valuetext', text)
      }
    }, { row })
  }
  const withIcon = (button: HTMLButtonElement, shape: IconNode, text: string) => {
    if (button.textContent !== text) button.replaceChildren(createElement(shape, { width: 16, height: 16, 'stroke-width': 1.8, 'aria-hidden': 'true' }), text)
  }
  const actions = (controls: HTMLElement) => {
    const row = add(controls, 'div', 'glossary-widget-choices parallax-actions')
    return (onClick: () => void, text = '', className = '') => {
      const button = add(row, 'button', className, text)
      button.addEventListener('click', onClick, { signal })
      return button
    }
  }

  const syncPage = choice<Page>(host, 'Parallax pages', [['move', 'Move'], ['measure', 'Measure'], ['mas', 'What is a mas?'], ['more', 'More']], (next) => { page = next; from = 'earth'; toTop(); refresh() }, 'unit-options parallax-steps')
  const title = add(host, 'h3'), body = add(host, 'p')
  body.setAttribute('aria-live', 'polite')

  // The lesson on the map: these controls only steer it.
  const skyBox = add(host, 'div', 'parallax-box')
  const syncFrom = choice<'earth' | 'outside'>(skyBox, 'Viewpoint', [['earth', 'From Earth'], ['outside', 'From outside']], (next) => { from = next; refresh() })
  const syncMonth = range(skyBox, 'Earth’s trip around the Sun', [0, 12, 0.05], () => `${Math.round(sky.month) % 12} months`, (value) => sky.setMonth(value))
  const syncTelescope = choice<TelescopeId>(skyBox, 'Telescope', TELESCOPES, (next) => { telescope = next; checked = false; render() })
  const answer = add(skyBox, 'p', 'parallax-answer')
  const skyAction = actions(skyBox)
  const orbit = skyAction(() => sky.toggleOrbit(), '', 'parallax-orbit'), half = skyAction(() => sky.halfYear(), 'Half a year later')
  const photo = skyAction(() => { checked = false; render(); sky.takePhotos() })
  const check = skyAction(() => { checked = true; render() })
  withIcon(check, Check, 'Check my answer')
  const useSirius = add(host, 'button', 'parallax-example', 'Use Sirius instead')
  useSirius.addEventListener('click', () => app.select(PARALLAX_STARS[0]!), { signal })
  const facts = add(host, 'dl', 'glossary-widget-readouts parallax-facts')
  const fact = (name: string) => {
    const row = add(facts, 'div')
    add(row, 'dt', '', name)
    return add(row, 'dd')
  }
  const gapFact = fact('1. Gap between your lines'), halfFact = fact('2. Half of it is the parallax'), distanceFact = fact('3. Distance'), why = add(distanceFact.parentElement!, 'p', 'parallax-why')
  const jumpFact = fact('Real jump in half a year'), moonFact = fact('As big as, on the Moon'), widthFact = fact('Star, compared with Earth’s orbit')
  const thumb = add(host, 'details', 'parallax-notes')
  add(thumb, 'summary', '', 'Try it with your thumb')
  add(thumb, 'p', '', 'Hold up your thumb and close one eye, then the other. It jumps against the wall, because each eye looks from a slightly different place. The closer the thumb, the bigger the jump. Earth’s two places, half a year apart, work like your two eyes.')

  const drawing = add(host, 'div', 'parallax-pane'), svg = svgNode('svg', { role: 'img' })
  drawing.append(svg)
  const masBox = add(host, 'div', 'parallax-box')
  const masAnswer = add(masBox, 'p', 'parallax-answer')
  const syncMas = range(masBox, 'Distance', [0.6, 5, 0.01], () => `${lightYears(masLy)} light-years`, (value) => { masLy = 10 ** value })
  const masFacts = add(masBox, 'dl', 'glossary-widget-readouts parallax-facts')
  const masAction = actions(masBox)
  masAction(() => { page = 'more'; topic = 'precision'; toTop(); refresh() }, 'How can anyone measure that?')
  const back = masAction(() => { masLy = distanceOf(2 * star!.parallaxMas); render() })

  const moreBox = add(host, 'div', 'parallax-box')
  const syncTopic = choice<Topic>(moreBox, 'Topics', (Object.keys(TOPICS) as Topic[]).map((id) => [id, TOPICS[id].name] as const), (next) => { topic = next; toTop(); refresh() })
  // The topic's title and text stand between its tabs and its drawing.
  host.insertBefore(syncTopic.group, title)
  const moreAnswer = add(moreBox, 'p', 'parallax-answer')
  const syncBackdrop = range(moreBox, 'Backdrop', [2.82, 9.7, 0.02], () => `${lightYears(10 ** backdropLog)} light-years`, (value) => { backdropLog = value })
  const syncLimit = range(moreBox, 'Distance', [1, 10, 0.02], () => `${lightYears(limitLy)} light-years`, (value) => { limitLy = 10 ** value })
  const precision = add(moreBox, 'div', 'parallax-box')
  const syncSpace = choice<'ground' | 'space'>(precision, 'Where the telescope is', [['ground', 'On the ground'], ['space', 'In space']], (place) => { observation.space = place === 'space'; render() })
  const syncKind = choice<'steady' | 'betelgeuse'>(precision, 'Star to place', [['steady', 'Steady star'], ['betelgeuse', 'Betelgeuse']], (kind) => { observation.betelgeuse = kind === 'betelgeuse'; render() })
  const syncLight = range(precision, 'Light', [1, 6, 0.05], () => `${Number(observation.light.toPrecision(1)).toLocaleString('en-US')} bits`, (value) => { observation.light = 10 ** value })
  const syncVisits = range(precision, 'Visits', [1, 70, 1], () => String(observation.visits), (value) => { observation.visits = value })
  const moreFacts = add(moreBox, 'dl', 'glossary-widget-readouts parallax-facts')
  const topicNotes = add(moreBox, 'div', 'parallax-topics')
  // Trying out the second step: a pulsing star's rhythm and dimness give its distance.
  const cepheid = add(moreBox, 'div', 'parallax-box parallax-try')
  add(cepheid, 'h3', '', 'Try step 2: Pulsing stars')
  const syncStar = choice<'delta' | 'andromeda'>(cepheid, 'Pulsing star', [['delta', 'Delta Cephei'], ['andromeda', 'Hubble’s star in Andromeda']], (id) => { [rhythm, faintness] = id === 'delta' ? [5.4, 4] : [31, 19.4]; render() })
  const curve = add(cepheid, 'div', 'parallax-pane'), curveSvg = svgNode('svg', { viewBox: '0 0 360 112', role: 'img', 'aria-label': 'Brightness over 60 days' })
  curve.append(curveSvg)
  const syncRhythm = range(cepheid, 'One beat takes', [3, 60, 0.1], () => `${rhythm < 10 ? rhythm.toFixed(1) : Math.round(rhythm)} days`, (value) => { rhythm = value })
  const syncFaintness = range(cepheid, 'Dimness', [2, 27, 0.1], () => faintness <= 6 ? 'visible to the eye' : `${tooDim(10 ** (0.4 * (faintness - 6)))}× too dim to see`, (value) => { faintness = value })
  const cepheidFacts = add(cepheid, 'dl', 'glossary-widget-readouts parallax-facts')
  const cepheidNote = add(cepheid, 'p', '', 'The best value today is about 2.5 million. Dust on the way makes this star look too dim, and so too far.')
  const syncBaseline = choice<typeof BASELINES[number][0]>(moreBox, 'Two viewpoints', BASELINES.map(([id, name]) => [id, name] as const), (next) => { baseline = next; render() })
  // The baseline belongs to the introduction, above the projects.
  moreBox.insertBefore(syncBaseline.group, moreBox.firstChild)
  const rows = (list: HTMLElement, entries: readonly (readonly [string, string])[]) => {
    list.replaceChildren()
    list.hidden = !entries.length
    for (const [name, value] of entries) {
      const row = add(list, 'div')
      add(row, 'dt', '', name)
      add(row, 'dd', '', value)
    }
  }

  function drawUncertainty(): Node[] {
    const y = (value: number) => 246 - Math.min(value, 100) * 1.9, x = errorX(limitLy), inside = limitLy <= 1e6
    const nodes: Node[] = [0, 50, 100].flatMap((value) => [line(44, y(value), 344, y(value), '#ffffff24', '', 1), label(`${value}%`, 38, y(value) + 4, 'end', MUTED)])
    nodes.push(...[10, 1e3, 1e5].map((ly) => label(ly.toLocaleString('en-US'), errorX(ly), 264, 'middle', MUTED)), label('light-years', 344, 282, 'end', MUTED))
    for (const [name, mas, stroke, textX, textY, anchor] of ERROR_CURVES) {
      const end = Math.min(1e6, distanceOf(2 * mas)), start = 10
      const curve = Array.from({ length: 60 }, (_, index) => start * (end / start) ** (index / 59))
      nodes.push(svgNode('polyline', { points: curve.map((ly) => `${errorX(ly).toFixed(1)},${y(uncertainty(mas, ly)).toFixed(1)}`).join(' '), fill: 'none', stroke, 'stroke-width': 2 }),
        label(name, textX, textY, anchor))
      if (inside && uncertainty(mas, limitLy) <= 100) nodes.push(svgNode('circle', { cx: x, cy: y(uncertainty(mas, limitLy)), r: 4, fill: stroke, stroke: '#05080c', 'stroke-width': 2 }))
    }
    if (inside) nodes.unshift(line(x, 56, x, 246, WARM, '3 4', 1))
    else nodes.push(label('Too far for this chart', 44, 282, 'start', MUTED))
    return nodes
  }

  function drawMethods(): Node[] {
    const x = methodX(limitLy)
    return [line(x, 14, x, 262, WARM, '3 4', 1), ...METHODS.flatMap(([name, from, to], index) => {
      const y = 52 + index * 56, works = limitLy >= from && limitLy <= to, left = clamp(methodX(from), 16, 344)
      return [svgNode('rect', { x: left, y, width: methodX(to) - left, height: 9, rx: 4, fill: works ? ACCENT : '#ffffff30' }), label(name, index > 1 ? methodX(to) : left, y - 7, index > 1 ? 'end' : 'start', works ? INK : MUTED)]
    }), ...([[1, '1', 'start'], [1e3, '1,000', 'middle'], [1e6, '1 million', 'middle'], [1e9, '1 billion', 'middle']] as const).map(([ly, name, anchor]) => label(name, methodX(ly), 282, anchor, MUTED))]
  }

  function drawBackdrop(x: number, y: number, opacity = 1): Node {
    const ly = 10 ** backdropLog
    if (ly < 2e6 || ly >= 5e8) return glow(x, y, ly < 2e6 ? '#e8eef5' : VIOLET, 4, opacity)
    const galaxy = svgNode('g', { opacity, transform: `translate(${x} ${y}) rotate(-20)` })
    galaxy.append(svgNode('ellipse', { rx: 14, ry: 5.5, fill: '#b9a8e8', opacity: 0.35 }), svgNode('ellipse', { rx: 8, ry: 3.4, fill: '#d9cdf7', opacity: 0.7 }), circle(0, 0, 2, '#ffffff'))
    return galaxy
  }

  function drawBackdropView(): Node[] {
    const jump = jumpOf(EXAMPLE_LY) * 6.5, shared = jumpOf(10 ** backdropLog) * 6.5, ly = 10 ** backdropLog
    const ruler = (half: number, y: number) => [line(MIDDLE - half, y, MIDDLE + half, y, WARM), ...[-half, half].map((x) => line(MIDDLE + x, y - 5, MIDDLE + x, y + 5, WARM))]
    const name = ly < 1e5 ? 'A star in our galaxy' : ly < 2e6 ? 'The edge of our galaxy' : ly < 5e8 ? 'Another galaxy' : 'A quasar'
    return [points(photoStars, 1.6), label(`Jump of a star at ${EXAMPLE_LY} light-years`, MIDDLE, 34), glow(MIDDLE - jump, 60, WARM, 5, 0.6), glow(MIDDLE + jump, 60, WARM), ...ruler(jump, 80),
      label(`Jump of the backdrop: ${name.toLowerCase()}`, MIDDLE, 122), ...shared > 3 ? [drawBackdrop(MIDDLE - shared, 148, 0.6), drawBackdrop(MIDDLE + shared, 148), ...ruler(shared, 168)]
        : [drawBackdrop(MIDDLE, 148), label('Stands still', MIDDLE, 176, 'middle', MUTED)],
      label('What you can see is the difference:', MIDDLE, 212), line(MIDDLE - jump + shared, 230, MIDDLE + jump - shared, 230, BLUE, '', 4)]
  }

  /** One star's photo on the left; on the right its two places, half a year apart, each with the circle it could be in. */
  function drawTelescope(): Node[] {
    const { space, light, betelgeuse } = observation, { spread, total } = placingSteps(observation)
    const wide = spread * PHOTO_SCALE, x = 66, y = 150, lens = { x: 244, y: 140, r: 98 }, half = FAR_JUMP * LENS_SCALE / 2, size = clamp(total * LENS_SCALE, 3, 260)
    const clip = svgNode('clipPath', { id: 'parallax-lens' })
    clip.append(svgNode('circle', { cx: lens.x, cy: lens.y, r: lens.r }))
    const inside = svgNode('g', { 'clip-path': 'url(#parallax-lens)' })
    for (const [side, color] of [[-1, BLUE], [1, '#ffb27d']] as const) {
      const middle = lens.x + side * half
      // Betelgeuse's disc spans 44 mas.
      if (betelgeuse) inside.append(circle(middle, lens.y, 22 * LENS_SCALE, '#c8552f', 0.2))
      inside.append(svgNode('circle', { cx: middle, cy: lens.y, r: size, fill: color, 'fill-opacity': 0.28, stroke: color, 'stroke-width': 1.5 }), circle(middle, lens.y, 2.5, '#ffffff'))
    }
    const share = 100 * total / FAR_JUMP
    const state = share > 100 ? 'Lost: the circles are wider than the jump' : share > 50 ? 'The circles overlap: no clear jump' : share > 10 ? 'Apart, but their places are rough' : 'Apart, and both places are clear'
    const arrow = lens.y - Math.min(58, Math.max(26, size + 12))
    return [points(photoStars, 1.6), circle(x, y, wide * 2.2, '#ffb27d', 0.16), circle(x, y, wide * 1.2, '#ffb27d', 0.2),
      points(scatter.slice(0, Math.round(light)).map(([dx, dy]) => [x + dx * wide, y + dy * wide] as const), 2.2, '#ffe0c4', 0.8),
      svgNode('circle', { cx: x, cy: y, r: 8, fill: 'none', stroke: BLUE, 'stroke-width': 1.5 }), line(x + 7, y - 4, lens.x - lens.r * 0.9, lens.y - lens.r * 0.44, `${BLUE}88`), line(x + 7, y + 4, lens.x - lens.r * 0.9, lens.y + lens.r * 0.44, `${BLUE}88`),
      clip, circle(lens.x, lens.y, lens.r, '#0b1119'), inside, svgNode('circle', { cx: lens.x, cy: lens.y, r: lens.r, fill: 'none', stroke: BLUE, 'stroke-width': 2 }),
      line(lens.x - half, arrow, lens.x + half, arrow, WARM), ...[-half, half].map((dx) => line(lens.x + dx, arrow - 5, lens.x + dx, arrow + 5, WARM)), label('Jump 13.1 mas', lens.x, arrow - 10),
      label(`Each ±${masText(total)}`, lens.x, lens.y + Math.min(80, Math.max(30, size + 20))),
      label(space ? 'One photo, from space' : 'One photo, through air', 8, 22, 'start', MUTED), label(state, MIDDLE, 264), label(share > 100 ? 'No useful distance' : `Distance known to ±${percent(share)}%`, MIDDLE, 282, 'middle', ACCENT)]
  }

  /** Two months of a pulsing star: a quick rise and a slow fall, over and over. */
  function drawCurve(): Node[] {
    const beat = (day: number) => { const at = day / rhythm % 1; return at < 0.3 ? at / 0.3 : 1 - (at - 0.3) / 0.7 }
    const smooth = (value: number) => value * value * (3 - 2 * value)
    const days = Array.from({ length: 241 }, (_, index) => index / 4)
    return [svgNode('polyline', { points: days.map((day) => `${20 + day * 5.33},${(80 - 52 * smooth(beat(day))).toFixed(1)}`).join(' '), fill: 'none', stroke: WARM, 'stroke-width': 2 }),
      line(20, 88, 340, 88, MUTED, '', 1), label('Brighter and fainter, again and again', MIDDLE, 18), label('Day 0', 20, 105, 'start', MUTED), label('Day 60', 340, 105, 'end', MUTED)]
  }

  /** The two pictures of a star from viewpoints far apart, as wide as on a photo of the sky. */
  function drawBaseline(): Node[] {
    const own = star ?? PARALLAX_STARS[1]!, step = BASELINES.find(([id]) => id === baseline)![2], jump = own.parallaxMas * step
    // A frame of fixed width shows how much a wider step helps.
    const half = jump / (own.parallaxMas * 47.1) * 130
    return [points(photoStars.filter(([, y]) => y < 150), 1.8), glow(MIDDLE - half, 74, own.color, 5, 0.75), glow(MIDDLE + half, 74, own.color),
      line(MIDDLE - half, 100, MIDDLE + half, 100, WARM), ...[-half, half].map((dx) => line(MIDDLE + dx, 95, MIDDLE + dx, 105, WARM)), label(`${own.name} from both ends`, MIDDLE, 26), label(`Jump ${masText(jump)}`, MIDDLE, 126)]
  }

  /** The jump laid out on the Moon, beside the thing closest to it in length. */
  function drawMoon(): Node[] {
    const meters = metersOnMoon(jumpOf(masLy)), [id, size, name] = landmarkFor(meters), scale = 280 / Math.max(meters, size), ground = 168
    const shape = svgNode('g', { transform: `translate(${MIDDLE - size * scale / 2} ${ground}) scale(${size * scale})` })
    shape.append(...SHAPES[id].map(([d, fill]) => path(d, fill)))
    const half = meters * scale / 2, person = 1.86 * scale
    const nodes: Node[] = [points(photoStars.filter(([, y]) => y < 150), 1.4), circle(312, 34, 15, '#2f8fd6'), path('M303 28q8-9 15-3t-5 8-10-5M305 42q8-4 12 2l-6 4z', '#8fd28a'), label('Earth', 312, 64, 'middle', MUTED),
      path(`M0 ${ground - 3}Q90 ${ground - 9} 180 ${ground - 1}T360 ${ground - 4}V220H0Z`, '#8d8b86'), ...[[40, 190, 15], [128, 204, 10], [250, 194, 20], [335, 206, 9]].map(([x, y, r]) => svgNode('ellipse', { cx: x!, cy: y!, rx: r!, ry: r! * 0.28, fill: '#75736f' })),
      shape, line(MIDDLE - half, 78, MIDDLE + half, 78, BLUE, '', 2), ...[-half, half].map((x) => line(MIDDLE + x, 71, MIDDLE + x, 85, BLUE, '', 2)), label(`${masText(jumpOf(masLy))} = ${length(meters)}`, MIDDLE, 64, 'middle', INK), label(name.replace(/^./, (first) => first.toUpperCase()), MIDDLE, 187, 'middle', '#1c1d1f')]
    // Someone standing beside it, wherever a person is large enough to see.
    if (id !== 'person' && person > 5 && person < 70) {
      const astronaut = svgNode('g', { transform: `translate(${Math.max(14, MIDDLE - size * scale / 2 - person * 0.5)} ${ground}) scale(${person})` })
      astronaut.append(path('M-.12-.88a.12.12 0 1 0 .24 0a.12.12 0 1 0-.24 0zM-.16-.74H.16V-.36H-.16zM-.14-.36H-.02V0H-.14zM.02-.36H.14V0H.02z', '#f1ece2'))
      nodes.push(astronaut)
    }
    return nodes
  }

  /** What the measuring lines say, with the telescope's range; null before both photos are taken. */
  function measured() {
    if (!star || sky.photos < 2) return null
    const jump = 2 * star.parallaxMas * sky.gap, spread = 2 * telescopeError(star, telescope)!
    const pc = (mas: number) => distanceOf(mas) / LIGHT_YEARS_PER_PARSEC
    return { jump, gap: masText(jump), ly: distanceOf(jump), nearestLy: distanceOf(jump + spread), farthestLy: jump > spread ? distanceOf(jump - spread) : Infinity, pc: pc(jump), nearest: pc(jump + spread), farthest: jump > spread ? pc(jump - spread) : Infinity, checked }
  }

  function verdict(ly: number): readonly [string, string] {
    const real = distanceOf(2 * star!.parallaxMas), off = ly / real - 1, share = 100 * telescopeError(star!, telescope)! / star!.parallaxMas, missed = Math.round(Math.abs(off) * 100)
    const catalog = `The catalog says ${lightYears(real)} light-years${star!.errorMas ? `, give or take ${percent(100 * star!.errorMas / star!.parallaxMas)}%` : ', found by another method or without a stated error'}. `
    if (missed > Math.max(5, 2 * share)) return [off < 0 ? 'Your lines are too far apart' : 'Your lines are too close together', `${catalog}You were ${missed}% off. ${off < 0 ? 'A jump that looks too big puts the star too near.' : 'A jump that looks too small puts the star too far away.'}`]
    if (share > 50) return ['Too far for this telescope', `${catalog}Its error is about as large as the jump itself.`]
    if (isGiantProblem(star!)) return ['A giant is hard to pin down', `${catalog}Its disc is wider than its jump or close to it, and bright patches on it come and go, so its middle wanders. Even this telescope is uncertain by about ${percent(share)}%.`]
    return ['You measured the distance to a star', `${catalog}You were ${missed ? `${missed}% off` : 'spot on'}, with two photos and Earth’s orbit. Look from outside: your lines of sight cross at the star.`]
  }

  const widthNote = (width: number) => width >= 1 ? `${times(width)} times as wide, so its disc is wider than its jump, from any distance` : `${percent(100 * width)}% as wide, so its disc is ${percent(100 * width)}% as wide as its jump, from any distance`

  /** Starts, updates or ends the lesson on the map, then redraws the card. */
  function refresh(): void {
    const wanted = viewer && star && (page === 'move' || page === 'measure')
    if (wanted && !live) {
      live = true
      app.take()
    } else if (!wanted && live) {
      live = false
      // Reading on keeps the star in the middle of the map.
      sky.end(!!viewer && !!star)
      app.release()
    }
    render()
  }

  function render(): void {
    const onSky = page === 'move' || page === 'measure', result = page === 'measure' ? measured() : null
    if (live && viewer && star) {
      const error = telescopeError(star, telescope)
      sky.show(viewer, star.id, { from, measuring: page === 'measure', name: star.name, parallaxMas: star.parallaxMas, color: star.color, months: photoMonths(star), disc: widthInOrbits(star), fuzz: Math.SQRT2 * (error ?? 0) / star.parallaxMas, measured: result })
    }
    host.dataset.page = page
    syncPage(page)
    useSirius.hidden = !onSky || !!star || !reason
    const show = (nodes: Record<string, boolean>, elements: Record<string, HTMLElement>) => { for (const [key, value] of Object.entries(nodes)) elements[key]!.hidden = !value }
    const moving = sky.moving, photos = sky.photos
    show({ skyBox: onSky && !!star, facts: onSky && !!star, thumb: page === 'move', drawing: !onSky, masBox: page === 'mas', moreBox: page === 'more', topics: page === 'more' }, { skyBox, facts, thumb, drawing, masBox, moreBox, topics: syncTopic.group })

    let heading: string, content: string
    if (page === 'more') ({ title: heading, body: content } = TOPICS[topic])
    else if (page === 'mas') [heading, content] = ['1 mas is a person on the Moon', 'A milliarcsecond (mas) says how wide something looks. Seen from Earth, a person lying on the Moon is 1 mas long. The whole Moon is 1.9 million mas wide. Astronomers measure the jumps of stars in mas.']
    else if (!star) [heading, content] = ['Select a star', reason ? `${reason} Select a star on the map.` : 'Select a star on the map to begin.']
    else if (page === 'move') [heading, content] = from === 'earth'
      ? ['You are on Earth. Drag the sky.', `Dragging carries you around the Sun. Near stars slide past the far ones behind them, just as trees slide past hills when you walk. The nearer the star, the bigger its jump. This is parallax. The sky shows it much larger than it is; the round frame shows the real jump of ${star.name}, inside the blur of its image.`]
      : ['The same trip from outside', 'The line of sight runs from Earth past the star to the far background. As Earth goes around the Sun, the line swings, and the star seems to jump. Drag to look around.']
    else [heading, content] = result?.checked ? verdict(result.ly) : result
      ? ['Now measure the jump', `Both photos lie on top of each other: the far stars match, the near ones appear twice. Drag the two lines onto the two images of ${star.name}.`]
      : photos ? ['Half a year passes', 'The first photo stays on the sky while Earth moves to the other side of the Sun.'] : [`How far away is ${star.name}?`, 'Take a photo of the sky, wait half a year, and take another from the other side of the Sun. It works from both viewpoints.']
    title.textContent = heading
    if (body.textContent !== content) body.textContent = content

    if (onSky && star) {
      syncFrom(from)
      syncMonth(sky.month)
      show({ month: page === 'move', telescope: page === 'measure', orbit: page === 'move', half: page === 'move', photo: page === 'measure', check: page === 'measure' && !!result && !result.checked, answer: !!result },
        { month: syncMonth.row, telescope: syncTelescope.group, orbit, half, photo, check, answer })
      withIcon(orbit, moving ? Square : Play, moving ? 'Stop' : 'Go around the Sun')
      withIcon(photo, Camera, photos ? 'Take new photos' : 'Take two photos, half a year apart')
      photo.disabled = moving || photos === 1
      if (page === 'measure') syncTelescope(telescope, (id) => telescopeError(star!, id) !== null)
      if (result) {
        answer.replaceChildren()
        add(answer, 'strong', '', `${lightYears(result.ly)} light-years`)
        answer.append(result.farthestLy === Infinity ? ` or anything beyond ${lightYears(result.nearestLy)}` : lightYears(result.nearestLy) === lightYears(result.farthestLy) ? ' your measurement' : ` between ${lightYears(result.nearestLy)} and ${lightYears(result.farthestLy)}`)
      }
      const jump = 2 * star.parallaxMas, meters = metersOnMoon(jump), width = widthInOrbits(star), solved = page === 'move' || !!result?.checked
      for (const value of [gapFact, halfFact, distanceFact]) value.parentElement!.hidden = !result
      if (result) {
        gapFact.textContent = `${result.gap}, read from the photos’ scale`
        halfFact.textContent = `${masText(result.jump / 2)}, for one Earth–Sun distance instead of two`
        distanceFact.textContent = `3,262 ÷ ${masText(result.jump / 2).replace(' mas', '')} = ${lightYears(result.ly)} light-years`
        const wide = result.jump / 2, share = masText(wide).replace(' mas', '')
        why.textContent = `Where does 3,262 come from? From 3,262 light-years away, the distance from Earth to the Sun looks exactly 1 mas wide. From your star it looks ${share} mas wide${wide > 1.05 ? `, so the star must be ${share} times nearer` : wide < 0.95 ? ', so the star must be farther away' : ''}.`
      }
      // The real values would give the answer away.
      jumpFact.parentElement!.hidden = page === 'measure'
      moonFact.parentElement!.hidden = !solved
      facts.hidden = !result && !solved
      jumpFact.textContent = `${masText(jump)}. The catalog lists half, ${masText(star.parallaxMas)}, as its parallax.`
      moonFact.textContent = `${length(meters)}, ${comparison(meters)}`
      widthFact.parentElement!.hidden = !result || width < 0.1
      widthFact.textContent = widthNote(width)
    }
    if (page === 'mas') {
      const jump = jumpOf(masLy), meters = metersOnMoon(jump), own = star && Math.abs(masLy / distanceOf(2 * star.parallaxMas) - 1) < 0.01
      svg.setAttribute('viewBox', '0 0 360 200')
      svg.replaceChildren(...drawMoon())
      syncMas(Math.log10(masLy))
      masAnswer.replaceChildren()
      add(masAnswer, 'strong', '', masText(jump))
      masAnswer.append(' jump in half a year')
      rows(masFacts, [['On the Moon', `${length(meters)}, ${comparison(meters)}`], ['A coin looks this wide from', `${kilometers(coinDistanceKm(jump))} km away`]])
      // It keeps its place, so the card does not jump while the slider moves.
      back.hidden = !star
      back.classList.toggle('is-away', !!own)
      back.disabled = !!own
      back.textContent = star ? `Back to ${star.name}` : ''
    }
    if (page === 'more') renderTopic()
    svg.setAttribute('aria-label', heading)
  }

  function renderTopic(): void {
    syncTopic(topic)
    const best = uncertainty(0.01, limitLy), far = topic === 'uncertainty' || topic === 'methods'
    svg.setAttribute('viewBox', topic === 'backdrop' ? '0 0 360 246' : topic === 'next' ? '0 0 360 144' : `0 0 ${WIDTH} ${HEIGHT}`)
    svg.replaceChildren(...topic === 'backdrop' ? drawBackdropView() : topic === 'precision' ? drawTelescope() : topic === 'uncertainty' ? drawUncertainty() : topic === 'methods' ? drawMethods() : drawBaseline())
    syncBackdrop.row.hidden = topic !== 'backdrop'
    syncLimit.row.hidden = !far
    precision.hidden = topic !== 'precision'
    cepheid.hidden = topic !== 'methods'
    syncBaseline.group.hidden = topic !== 'next'
    syncBaseline(baseline)
    syncBackdrop(backdropLog)
    syncLimit(Math.log10(limitLy))
    syncSpace(observation.space ? 'space' : 'ground')
    syncKind(observation.betelgeuse ? 'betelgeuse' : 'steady')
    syncLight(Math.log10(observation.light))
    syncVisits(observation.visits)
    moreAnswer.hidden = topic !== 'uncertainty'
    moreAnswer.replaceChildren()
    if (topic === 'backdrop') {
      const seen = distanceAgainst(EXAMPLE_LY, 10 ** backdropLog), off = Math.round(100 * (seen / EXAMPLE_LY - 1))
      rows(moreFacts, [['Real distance of the star', `${EXAMPLE_LY} light-years`], ['What you would measure', off ? `${lightYears(seen)} light-years, ${off}% too far` : `${EXAMPLE_LY} light-years, just right`]])
    } else if (topic === 'precision') {
      const { blur, photo, averaged, total } = placingSteps(observation), { light, visits, betelgeuse } = observation
      rows(moreFacts, [['1. The star’s image is a blur', `${blur.toLocaleString('en-US')} mas wide`], ['2. Its middle, from one photo', `±${masText(photo)}, from ${Number(light.toPrecision(1)).toLocaleString('en-US')} bits of light`],
        ['3. Averaged over all visits', `±${masText(averaged)}, after ${visits} ${visits === 1 ? 'visit' : 'visits'}`], ...betelgeuse ? [['4. Betelgeuse’s middle wanders', `±${masText(total)} at best`] as const] : [],
        ['So its distance is known to', `${100 * total / FAR_JUMP > 100 ? 'nothing: the error exceeds the jump' : `±${percent(100 * total / FAR_JUMP)}% (${masText(total)} out of 13.1 mas)`}`]])
    } else if (topic === 'next') {
      const own = star ?? PARALLAX_STARS[1]!, [, name, step] = BASELINES.find(([id]) => id === baseline)!, jump = own.parallaxMas * step
      rows(moreFacts, [['Step aside', baseline === 'horizons' ? '47 Earth–Sun distances, from Earth to the spacecraft in 2020' : `${step} Earth–Sun distances, across ${name}`], [`Jump of ${own.name}`, baseline === 'earth' ? masText(jump) : `${baseline === 'horizons' ? 'up to ' : ''}${masText(jump)}, ${times(step / 2)} times as much as across Earth’s orbit`], ['As big as, on the Moon', length(metersOnMoon(jump))]])
    } else rows(moreFacts, [])
    if (topic === 'methods') {
      syncStar(Math.abs(rhythm - 5.4) < 0.01 && faintness === 4 ? 'delta' : Math.abs(rhythm - 31) < 0.01 && faintness === 19.4 ? 'andromeda' : null)
      cepheidNote.hidden = Math.abs(rhythm - 31) > 0.01 || faintness !== 19.4
      syncRhythm(rhythm)
      syncFaintness(faintness)
      curveSvg.replaceChildren(...drawCurve())
      rows(cepheidFacts, [['Its rhythm says how powerful it really is', `${Number(cepheidPower(rhythm).toPrecision(2)).toLocaleString('en-US')} times the Sun`], ['So to look this dim, it must be', `${cepheidDistance(rhythm, faintness) < 1e6 ? lightYears(cepheidDistance(rhythm, faintness)) : `${(cepheidDistance(rhythm, faintness) / 1e6).toFixed(1)} million`} light-years away`]])
    }
    if (topic === 'uncertainty') {
      add(moreAnswer, 'strong', '', best > 100 ? 'Too far for one star’s jump' : `±${percent(best)}%`)
      if (best <= 100) moreAnswer.append(` at ${lightYears(limitLy)} light-years, at best with Gaia`)
      if (star) {
        const errors = TELESCOPES.flatMap(([id, name]) => { const error = telescopeError(star!, id); return error === null ? [] : [[name, `±${percent(100 * error / star!.parallaxMas)}%`] as const] })
        rows(moreFacts, [...errors.map(([name, value]) => [`${star!.name} with ${name === 'Ground' ? 'a telescope on the ground' : name === 'Radio' ? 'radio telescopes' : name}`, value] as const), ...star.errorMas ? [[`${star.name} in the catalog`, `±${percent(100 * star.errorMas / star.parallaxMas)}%`] as const] : []])
      }
    }
    if (topicNotes.dataset.topic !== topic) renderNotes()
    if (topic === 'methods') METHODS.forEach(([, reachFrom, reachTo], index) => topicNotes.children[index]!.classList.toggle('is-reached', limitLy >= reachFrom && limitLy <= reachTo))
  }

  function renderNotes(): void {
    topicNotes.dataset.topic = topic
    topicNotes.replaceChildren()
    const { stepsTitle } = TOPICS[topic]
    if (stepsTitle) add(topicNotes, 'h3', 'card-subgroup-heading', stepsTitle)
    for (const [name, content] of TOPICS[topic].steps ?? []) {
      const box = add(topicNotes, 'section', 'parallax-step')
      add(box, 'h4', '', name)
      add(box, 'p', '', content)
    }
    for (const [name, content] of TOPICS[topic].facts) {
      const notes = add(topicNotes, 'details', 'parallax-notes')
      add(notes, 'summary', '', name)
      add(notes, 'p', '', content)
    }
    const sources = add(topicNotes, 'p', 'parallax-sources', 'Simplified. Sources: ')
    TOPICS[topic].sources.forEach(([name, href], index) => {
      if (index) sources.append(', ')
      Object.assign(add(sources, 'a', '', name), { href, target: '_blank', rel: 'noreferrer' })
    })
  }

  render()
  return {
    /** Follows the map: its selected object, and its viewer while the card is open and the map is ready. */
    async sync(next: Star | undefined, map: StarViewer | undefined): Promise<void> {
      // A new map or a closed card takes the view back before anything loads.
      if (live && (map !== viewer || !map)) {
        viewer = undefined
        refresh()
      }
      viewer = map
      // Nothing selected: the lesson goes on with its last star, or begins with Sirius.
      if (map && !next) {
        refresh()
        // The map is still clearing its selection; a new one made now would be cleared as well.
        const request = ++loading
        await Promise.resolve()
        if (request === loading && !signal.aborted) app.select(star ? star.id : PARALLAX_STARS[0]!)
        return
      }
      if (!map || objectId === (next?.id ?? null)) return refresh()
      const request = ++loading
      if (next) await loadStarDetails(next).catch(() => undefined)
      if (request !== loading || signal.aborted) return
      objectId = next?.id ?? null
      const subject = next ? parallaxSubject(next) : ''
      star = typeof subject === 'string' ? null : { ...subject, name: PARALLAX_STARS.find(({ parallaxMas, radiusSolar }) => Math.abs(parallaxMas / subject.parallaxMas - 1) < 1e-3 && Math.abs((radiusSolar ?? 0) / (subject.radiusSolar ?? 1) - 1) < 0.01)?.name ?? subject.name }
      reason = typeof subject === 'string' ? subject : ''
      checked = false
      if (star) {
        masLy = clamp(distanceOf(2 * star.parallaxMas), 4, 1e5)
        limitLy = Math.max(10, distanceOf(2 * star.parallaxMas))
        if (telescopeError(star, telescope) === null) telescope = (['gaia', 'hipparcos', 'ground', 'radio'] as const).find((id) => telescopeError(star!, id) !== null)!
      }
      refresh()
    },
  }
}
