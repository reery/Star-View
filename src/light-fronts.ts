import { Clock, Crosshair, Focus, MousePointer2, Orbit, Sparkles, ZoomIn, ZoomOut, createElement, type IconNode } from 'lucide'
import { Vector3 } from 'three'
import { displayMotionForStar, formatDistance, galacticToWorld, LIGHT_YEARS_PER_PARSEC, type DistanceUnit } from './astronomy'
import type { Star } from './catalog-model'
import { parallaxDistance } from './distance-comparison'
import { note, player, readouts, slider } from './glossary-widget'
import { loadStarDetails, starDetailsLoaded } from './selected-star-details'
import { TILE_ICON_SIZE, tile, tileGrid, tileHeading } from './tool-tiles'
import type { StarViewer } from './viewer'
import { motionTravelDistancePc } from './viewer-primitives'

/** Supernovae whose light people saw arrive; their remnants in the nebula overlay give position and distance. */
export const LIGHT_EVENTS = [
  { id: 'sn-1987a', name: 'SN 1987A', year: 1987.15, seen: '23 February 1987' },
  { id: 'keplers-supernova-remnant', name: 'Kepler’s supernova', year: 1604.77, seen: '9 October 1604' },
  { id: 'tychos-supernova-remnant', name: 'Tycho’s supernova', year: 1572.85, seen: 'early November 1572' },
  { id: 'pa-30', name: 'SN 1181 (Pa 30)', year: 1181.6, seen: 'early August 1181' },
  { id: 'crab-nebula', name: 'Crab supernova', year: 1054.5, seen: '4 July 1054' },
  { id: 'sn-1006', name: 'SN 1006', year: 1006.33, seen: 'spring 1006' },
] as const
const EARTH = 'earth'
/** A supernova imagined at the star selected when the event was chosen, going off today. */
const SELECTION = 'selection'
const FIRST_EARTH_YEAR = 1900
/** Years shown before an event's light arrived and after today. */
const MARGIN_YEARS = 100
/** The long range runs from the explosion to this many years after today. */
const LONG_RANGE_YEARS = 50_000
/** An imagined supernova shows this many years from today, or the long range with the magnifier. */
const SELECTION_YEARS = 10_000
const PLAY_SECONDS = 20
/** The last and next stars reached are named from those this bright in Earth's sky, whose names are well known. */
const BRIGHT_STAR_MAGNITUDE = 3

type Place = Pick<Star, 'x_pc' | 'y_pc' | 'z_pc'>
const scaled = (place: Place, factor: number): Place => ({ x_pc: place.x_pc * factor, y_pc: place.y_pc * factor, z_pc: place.z_pc * factor })
const ORIGIN: Place = { x_pc: 0, y_pc: 0, z_pc: 0 }

const distancePc = (one: Place, other: Place) => Math.hypot(one.x_pc - other.x_pc, one.y_pc - other.y_pc, one.z_pc - other.z_pc)

/** When light that reached the Sun in sunYear passes a place; sun is where the Sun was then. */
export function lightArrivalYear(sunYear: number, source: Place, place: Place, sun = ORIGIN): number {
  return sunYear + (distancePc(place, source) - distancePc(sun, source)) * LIGHT_YEARS_PER_PARSEC
}

/** The same for a place moving in a straight line from where it is today; yearly is its motion in parsecs. */
export function movingArrivalYear(sunYear: number, source: Place, place: Place, yearly: Place, today: number, sun = ORIGIN): number {
  let year = lightArrivalYear(sunYear, source, place, sun)
  // Stars are about a thousand times slower than light, so each pass leaves a thousandth of the error.
  for (let pass = 0; pass < 2; pass++) {
    const moved = scaled(yearly, year - today)
    year = lightArrivalYear(sunYear, source, { x_pc: place.x_pc + moved.x_pc, y_pc: place.y_pc + moved.y_pc, z_pc: place.z_pc + moved.z_pc }, sun)
  }
  return year
}

/** How far the arrival shifts with the errors of both distances, in years. */
export function lightArrivalError(source: Place, sourceError: number, place: Place, placeError: number): number {
  const year = lightArrivalYear(0, source, place)
  return Math.hypot(
    lightArrivalYear(0, scaled(source, 1 + sourceError), place) - year,
    lightArrivalYear(0, source, scaled(place, 1 + placeError)) - year,
  )
}

const STILL_SUN = { id: 'sun', vx_kms: 0, vy_kms: 0, vz_kms: 0, raw_astrometry: null }
/** Motion through the Galaxy in parsecs per year, as the map moves the object; objects of unknown motion rest. */
function yearlyMotion(star: Parameters<typeof displayMotionForStar>[0]): Place {
  const motion = displayMotionForStar(star, 'galactic')?.velocity.multiplyScalar(motionTravelDistancePc(1, 1))
  // From world axes back to galactic ones.
  return motion ? { x_pc: motion.x, y_pc: -motion.z, z_pc: motion.y } : ORIGIN
}

const plainYear = (year: number) => year < 10_000 ? String(year) : year.toLocaleString('en-US')
const yearText = (year: number) => year >= 1 ? plainYear(Math.floor(year)) : `${plainYear(1 - Math.floor(year))} BC`
const currentYear = () => {
  const date = new Date(), start = Date.UTC(date.getUTCFullYear(), 0)
  return date.getUTCFullYear() + (date.getTime() - start) / (Date.UTC(date.getUTCFullYear() + 1, 0) - start)
}

export interface LightFrontHost {
  /** The nebula overlay, which holds the remnants. */
  remnants: readonly Star[]
  stars(): readonly Star[]
  unit(): DistanceUnit
  select(star: Star): void
  /** Puts the stars where their motion through the Galaxy takes them this many years from now; null returns them to the app. */
  moveStars(years: number | null, playing: boolean): void
  /** Hands the camera to the tool for one move. */
  takeCamera(): void
}

export interface LightFrontTool {
  /** Follows the selection, and draws the front in the viewer while one is given. */
  sync(viewer: StarViewer | undefined, selected: Star | undefined): void
  reset(): void
}

export function initializeLightFronts(container: HTMLElement, signal: AbortSignal, host: LightFrontHost): LightFrontTool {
  const today = currentYear()
  let eventId: string = LIGHT_EVENTS[0].id
  let year = today
  let leftEarth = 1936
  let longRange = false
  let starsMove = true
  let playing = false
  let viewer: StarViewer | undefined
  let framed = false
  let selected: Star | undefined
  let source: Place = ORIGIN
  /** Where the Sun was when the light reached it, or left it for light from Earth. */
  let sunThen: Place = ORIGIN
  /** Relative error of the source's distance. */
  let sourceError = 0
  let remnant: Star | undefined
  /** The star of the imagined supernova. */
  let imagined: Star | undefined
  let sunYear = 0
  let direction = new Vector3(0, 1, 0)
  /** The bright stars in the order the light reaches them, and the map's stars they come from. */
  let arrivals: { star: Star; year: number }[] = []
  let arrivalsOf: readonly Star[] | undefined

  const grid = tileGrid(container)
  const eventTile = tile(grid, 'orbit-tool-group')
  const select = Object.assign(document.createElement('select'), { id: 'light-front-event' })
  for (const event of LIGHT_EVENTS) select.add(new Option(event.name, event.id))
  select.add(new Option('Light leaving Earth', EARTH))
  const imaginedOption = new Option('', SELECTION)
  const iconButton = (symbol: IconNode, label: string, onClick: () => void) => {
    const button = Object.assign(document.createElement('button'), { type: 'button', className: 'panel-lock quiet-button', title: label })
    button.setAttribute('aria-label', label)
    button.append(createElement(symbol, TILE_ICON_SIZE))
    button.addEventListener('click', onClick, { signal })
    return button
  }
  // The tile's corner holds its buttons.
  const corner = (heading: HTMLElement, ...buttons: HTMLElement[]) => {
    const group = heading.appendChild(Object.assign(document.createElement('div'), { className: 'light-front-buttons' }))
    group.append(...buttons)
  }
  const remnantButton = iconButton(MousePointer2, '', () => { if (remnant) host.select(remnant) })
  const selectionButton = iconButton(Crosshair, 'Use current selection', () => {
    if (!selected || selected.id === 'sun') return
    imagined = selected
    imaginedOption.text = selected.name
    if (!imaginedOption.parentElement) select.add(imaginedOption)
    chooseEvent(SELECTION)
  })
  corner(tileHeading(eventTile, Sparkles, Object.assign(document.createElement('label'), { htmlFor: select.id, textContent: 'Light from' })),
    selectionButton, remnantButton, iconButton(Focus, 'Show the front on the map', frame))
  eventTile.append(select)
  const seen = note(eventTile, '')
  const leftEarthSlider = slider(eventTile, { label: 'Left Earth in', min: FIRST_EARTH_YEAR, max: Math.floor(today), step: 1, value: leftEarth,
    format: (value) => String(Math.round(value)), signal, onInput: (value) => { leftEarth = Math.round(value); applyEvent() } })

  const frontTile = tile(grid, 'orbit-tool-group')
  const motionButton = iconButton(Orbit, 'Move the stars with the year', () => {
    starsMove = !starsMove
    if (!starsMove) host.moveStars(null, false)
    applyEvent()
  })
  const rangeButton = iconButton(ZoomOut, '', () => {
    longRange = !longRange
    applyEvent()
    frame()
  })
  const showOptions = () => {
    motionButton.setAttribute('aria-pressed', String(starsMove))
    rangeButton.title = eventId === SELECTION
      ? longRange ? 'Show the next 10,000 years' : 'Show the next 50,000 years'
      : longRange ? 'Show only the years around today' : 'Show the years from the start to 50,000 years ahead'
    rangeButton.setAttribute('aria-label', rangeButton.title)
    rangeButton.replaceChildren(createElement(longRange ? ZoomIn : ZoomOut, TILE_ICON_SIZE))
  }
  corner(tileHeading(frontTile, Clock, Object.assign(document.createElement('h3'), { textContent: 'Light front' })), motionButton, rangeButton)
  const timeline = frontTile.appendChild(Object.assign(document.createElement('div'), { className: 'orbit-tool-timeline' }))
  // The slider runs over a fraction of the event's span of years, which changes with the event.
  let first = 0
  let last = today + MARGIN_YEARS
  const pause = player(timeline, signal, (elapsedMs) => {
    year = year >= last ? first : Math.min(last, year + (last - first) * elapsedMs / (PLAY_SECONDS * 1000))
    yearSlider.set((year - first) / (last - first))
    render()
  }, 'light front', (next) => {
    playing = next
    render()
    // A minimized card keeps playing.
  }, () => viewer !== undefined)
  const yearSlider = slider(timeline, { label: 'Year', min: 0, max: 1, value: 0, format: () => yearText(year), signal, onInput: (value) => {
    year = first + (last - first) * value
    // The readout was formatted before the year moved.
    yearSlider.set(value)
    render()
  } })
  const [travelled] = readouts(frontTile, ['Distance', 'Last reached', 'Next'])
  // Both select their star, whose own line then gives the year.
  const [latest, next] = [...frontTile.querySelectorAll('dd')].slice(1).map((value) => {
    const button = value.appendChild(Object.assign(document.createElement('button'), { type: 'button', className: 'top-list-select' }))
    let shown: Star | undefined
    button.addEventListener('click', () => { if (shown) host.select(shown) }, { signal })
    return (star: Star | undefined) => {
      if (star === shown && button.textContent) return
      shown = star
      button.disabled = !star
      button.textContent = star?.name ?? 'None on the map'
    }
  })
  const selection = note(frontTile, '')
  note(container, 'On the map, the light has reached the orange stars but not yet the blue ones. Last reached and Next name stars of magnitude 3 or brighter. Click one for its year.')

  function applyEvent(): void {
    const event = LIGHT_EVENTS.find(({ id }) => id === eventId)
    const star = eventId === SELECTION ? imagined : undefined
    remnant = star ?? (event && host.remnants.find(({ id }) => id === event.id))
    const parallax = star && parallaxDistance(star, Math.hypot(star.x_pc, star.y_pc, star.z_pc))
    sourceError = remnant?.nebula ? (remnant.nebula.distance_error_pc ?? 0) / remnant.nebula.distance_pc
      : parallax?.adopted ? parallax.errorPc / parallax.parallaxPc : 0
    // The imagined light leaves today and meets the Sun where the Sun will be when it arrives.
    sunYear = star ? starsMove ? movingArrivalYear(today, star, ORIGIN, yearlyMotion(STILL_SUN), today, star) : lightArrivalYear(today, star, ORIGIN, star)
      : event?.year ?? leftEarth
    sunThen = starsMove ? scaled(yearlyMotion(STILL_SUN), sunYear - today) : ORIGIN
    source = remnant ?? sunThen
    direction = remnant ? galacticToWorld(sunThen).sub(galacticToWorld(remnant)).normalize() : new Vector3(0, 1, 0)
    seen.hidden = !event && !star
    remnantButton.hidden = !remnant
    remnantButton.title = star ? 'Select the star' : 'Select the remnant'
    remnantButton.setAttribute('aria-label', remnantButton.title)
    seen.textContent = event ? `Seen on Earth from ${event.seen}.` : star ? `Going off today, it would be seen on Earth in ${yearText(sunYear)}.` : ''
    leftEarthSlider.row.hidden = Boolean(event || star)
    select.value = eventId
    showOptions()
    first = star ? today : !event ? leftEarth : longRange ? explosionYear() : event.year - MARGIN_YEARS
    last = today + (longRange ? LONG_RANGE_YEARS : star ? SELECTION_YEARS : MARGIN_YEARS)
    year = Math.min(last, Math.max(first, year))
    yearSlider.set((year - first) / (last - first))
    arrivalsOf = undefined
    render()
  }

  /** When the light set out, as it took to reach the Sun. */
  const explosionYear = () => lightArrivalYear(sunYear, source, source, sunThen)

  function arrivalYear(star: Star): number {
    return starsMove ? movingArrivalYear(sunYear, source, star, yearlyMotion(star), today, sunThen) : lightArrivalYear(sunYear, source, star)
  }

  function orderArrivals(): void {
    const stars = host.stars()
    if (stars === arrivalsOf) return
    arrivalsOf = stars
    arrivals = stars.flatMap((star) => star.apparent_mag != null && star.apparent_mag <= BRIGHT_STAR_MAGNITUDE && star.id !== 'sun'
      && !star.nebula && !star.cluster && !star.galaxy && star !== imagined ? [{ star, year: arrivalYear(star) }] : [])
      .sort((one, other) => one.year - other.year)
  }

  /** The year the light reaches a star, with the error of both distances where the star's is known and they exceed a year. */
  function arrivalText(star: Star): string {
    const arrival = yearText(arrivalYear(star))
    const parallax = parallaxDistance(star, Math.hypot(star.x_pc, star.y_pc, star.z_pc))
    const error = parallax?.adopted ? lightArrivalError(source, sourceError, star, parallax.errorPc / parallax.parallaxPc) : 0
    return error >= 1 ? `${arrival} ± ${Math.round(error).toLocaleString('en-US')} years` : `about ${arrival}`
  }

  function selectionText(): string {
    if (!selected || selected.id === 'sun') return 'Select a star to see when the light reaches it.'
    if (selected.id === remnant?.id && eventId === SELECTION) return `In this simulation ${selected.name} explodes today. The bright white star marks the place.`
    if (selected.id === remnant?.id) {
      // No more digits than the distance supports.
      const step = 10 ** Math.max(1, Math.round(Math.log10(sourceError * (sunYear - explosionYear()) || 1)))
      return `The star exploded around ${yearText(Math.round(explosionYear() / step) * step + 1)}. The bright white star marks the place.`
    }
    const when = arrivalText(selected)
    return arrivalYear(selected) <= year ? `The light reached ${selected.name} in ${when}.` : `The light reaches ${selected.name} in ${when}.`
  }

  const travelPc = () => (year - sunYear) / LIGHT_YEARS_PER_PARSEC

  function render(): void {
    const travel = travelPc()
    const distance = formatDistance(Math.abs(travel), host.unit(), 1)
    travelled!(`${distance} ${eventId === EARTH ? 'from Earth' : travel < 0 ? 'before Earth' : 'past Earth'}`)
    orderArrivals()
    const index = arrivals.findIndex((arrival) => arrival.year > year)
    latest!(arrivals[(index < 0 ? arrivals.length : index) - 1]?.star)
    next!(arrivals[index]?.star)
    selection.textContent = selectionText()
    if (viewer && starsMove) host.moveStars(year - today, playing)
    viewer?.setLightFront({ source: galacticToWorld(source), direction, radiusPc: distancePc(source, sunThen) + travel, fromEarth: !remnant })
  }

  /** Looks at the Sun and the front from the side, a little from ahead of the light. */
  function frame(): void {
    if (!viewer) return
    framed = true
    host.takeCamera()
    const travel = travelPc()
    const sun = viewer.objectPosition('sun') ?? new Vector3()
    const up = new Vector3(0, 1, 0)
    const side = eventId === EARTH ? new Vector3(1, 0, 0) : new Vector3().crossVectors(direction, up).normalize()
    // The long range, and an imagined supernova, show the way from the explosion as well.
    const start = longRange || eventId === SELECTION ? -distancePc(source, sunThen) : 0
    const low = Math.min(start, travel), high = Math.max(0, travel)
    const target = eventId === EARTH ? galacticToWorld(source) : sun.clone().addScaledVector(direction, (low + high) / 2)
    const position = side.multiplyScalar(0.8).addScaledVector(direction, 0.4).addScaledVector(up, 0.4).normalize()
      .multiplyScalar(start < 0 ? 2 * (high - low) : 3.5 * Math.max(Math.abs(travel), 5)).add(target)
    viewer.setViewState({ position: position.toArray(), target: target.toArray(), home: false, observerRollRadians: 0 })
  }

  function chooseEvent(id: string): void {
    pause()
    eventId = id
    year = today
    applyEvent()
    frame()
  }
  select.addEventListener('change', () => chooseEvent(select.value), { signal })
  applyEvent()

  return {
    sync(nextViewer, star) {
      if (viewer !== nextViewer) viewer?.setLightFront(null)
      if (!nextViewer) host.moveStars(null, false)
      viewer = nextViewer
      selected = star
      selectionButton.disabled = !star || star.id === 'sun'
      // The map's records leave out the distance errors.
      if (viewer && star && !starDetailsLoaded(star)) void loadStarDetails(star).then(() => { if (star === imagined) applyEvent(); else if (star === selected) render() },
        (error: unknown) => console.error('Could not load source details.', error))
      if (!viewer) return pause()
      render()
      // The first front may lie outside the view.
      if (!framed) frame()
    },
    /** Keeps the chosen event. */
    reset() {
      pause()
      longRange = false
      starsMove = true
      leftEarth = 1936
      leftEarthSlider.set(leftEarth)
      year = today
      applyEvent()
    },
  }
}
