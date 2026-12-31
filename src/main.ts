import type { Quaternion } from 'three'
import { clearLoadRecovery, createLoadError, loadWithRecovery } from './load-recovery'
import { STREAM_EASING, STREAM_MS, streamWhenLoaded } from './content-stream'
import { ArrowLeft, ArrowLeftRight, ArrowRight, Atom, BookOpen, Box, Cake, ChartColumn, Clapperboard, ChartScatter, ChevronUp, FunnelX, ChevronsDownUp, ChevronsLeftRight, ChevronsRight, ChevronsRightLeft, ChevronsUpDown, CircleDashed, CircleDot, CircleHelp, Clock, Compass, Cone, Crosshair, Diameter, Earth, Ellipsis, Eye, Filter, Focus, Galaxy, Gauge, Globe, GraduationCap, Grid2X2, Lightbulb, List, ListChecks, ListFilter, Lock, Minus, Moon, MoveUpRight, Pin, Radio, Orbit, Paintbrush, Palette, PencilRuler, PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen, Pause, Play, Plus, Radius, Rotate3d, RotateCcw, Ruler, RotateCw, Save, SaveCheck, Info, Expand, Search, Copy, Settings2, Shapes, Sparkle, Sparkles, Sun, Telescope, Thermometer, Trophy, Weight, X, ArrowDown, ArrowUp, ChevronDown, LogIn, LogOut, Rocket, Trash2, createElement, type IconNode } from 'lucide'
import { ObserverOriginIcon, OriginIcon } from './origin-icon'
import { ConstellationIcon } from './constellation-icon'
import { createSpaceship, createSpaceshipGizmo, SPACESHIP_KEYS, SPACESHIP_LABELS, SPACESHIP_SPEEDS_LY_PER_S, type Spaceship, type SpaceshipBrightness, type SpaceshipKey, type SpaceshipLabels, type SpaceshipTelemetry } from './spaceship'
import { FIRST_BIRTH_YEAR, NEIGHBORHOOD_RADIUS_LY, NeighborhoodIcon, neighborhoodBounds } from './neighborhood'
import { InsightsIcon, ParallaxIcon } from './insights'
import { BUBBLE_OBJECT_TYPES, clusterHasCatalogMembers, COMPACT_OBJECT_TYPES, describeObject, isBubbleObject, isCompactObject, isGalaxyObject, isMolecularCloudObject, isNebulaObject, isStarClusterObject, MOLECULAR_CLOUD_OBJECT_TYPES, NEBULA_OBJECT_TYPES, STAR_CLUSTER_OBJECT_TYPES, type GalaxyDetails, type Star, type StarClusterDetails } from './catalog-model'
import { cloudExtent, type CloudExtent } from './cloud-extent'
import { catalogSelection, mergeCatalogStars } from './catalog-runtime'
import { catalogMeasurement, catalogSourceFor, withoutRepeatedSentences } from './catalog-source'
import { completeLoadedCompanions as completeCatalogCompanions } from './constellation-companions'
import { hipNumber, objectDesignations, objectHipNumbers } from './designations'
import { designationsAvailable, loadCatalogDesignations } from './catalog-designations'
import { completeCompanionRecords } from './companion-records'
import { bubbleOverlayManifest, compactOverlayManifest, galaxyOverlayManifest, loadBubbles, loadCompactRemnants, loadGalaxies, loadMolecularClouds, loadNebulae, loadStarClusters, molecularCloudOverlayManifest, nebulaOverlayManifest, starClusterOverlayManifest } from './overlays'
import { catalogs, catalogErrors } from './registry'
import legacyStarIds from './data/legacy-star-ids.json'
import { apparentVisualMagnitude, formatDistance, galacticToWorld, LIGHT_YEARS_PER_PARSEC, starDisplayColor, sunRelativeMetrics, type DistanceUnit, type GridScale, type MotionFrame, type StarColorMode } from './astronomy'
import { EARTH_ORBIT_MODES, earthOrbitDateForMode, earthOrbitModeLabel, isEarthOrbitMode, type EarthOrbitMode } from './earth-orbit'
import { isVisibilityConeMode, LATITUDE_STORAGE_KEY, latitudeLabel, observerLatitude, VISIBILITY_CONE_MODES, visibilityConeHours, visibilityConeModeLabel, type VisibilityConeMode } from './constellation-visibility'
import type { RenderSetup, RenderStats } from './render-stats'
import { CAMERA_FOV_DEG, LABEL_STYLES, MOTION_YEAR_OPTIONS, OBSERVER_ZOOMS, observerZoomOf, SHADERS, SIMULATION_YEAR_LIMIT, createStarViewer, type LabelStyle, type MotionYears, type ObserverZoom, type Shader, type ObserverFrame, type StarViewer, type ViewerViewState } from './viewer'
import { PRECESSION_YEAR_LIMIT } from './precession'
import { STAR_STYLES, type FaintStars, type StarBrightness, type StarStyle } from './star-appearance'
import { CONTEXT_MENU_HOLD_MS, isObjectMapVisible, mapVisibilityTier, NOWHERE, setText, yearlyMotionPc } from './viewer-primitives'
import { targetRenderFps } from './render-scheduling'
import { renderSelectedStarPreview } from './selected-star-preview'
import { COMPARISON_DETAIL_TOGGLES, initializeStarComparison } from './star-comparison'
import { radialVelocitySource, specValues, type SpecValue } from './spec-values'
import type { GraphOrbits } from './graphs'
import { clusterOrbit, isRetrograde, tripAhead, tripBehind } from './galactic-orbit'
import { GALACTIC_CENTER_ID, GALACTIC_CENTER_SYSTEM_ID } from './galactic-center-layer'
import { starInfoAvailable } from './star-info-availability'
import { hdTrialFailed } from './hd-guard'
import type { HrMagnitudeMode } from './hr-diagram'
import type { GlossaryTool } from './glossary'
import { parseInfoLinks } from './info-links'
import type { InfoInline } from './object-info-content'
import { hrCardAvailable, spectralReference } from './spectral-properties'
import { positionCardHeaderTooltips } from './card-header-tooltips'
import { EARTH_MASS_SOLAR, JUPITER_MASS_SOLAR, massCardAvailable } from './mass-properties'
import { luminosityCardAvailable } from './luminosity-properties'
import { MAGNITUDE_VISIBILITY_GUIDES, magnitudeBand, magnitudeCardAvailable, WAVELENGTH_MAGNITUDE_BANDS } from './magnitude-properties'
import { temperatureCardAvailable } from './temperature-properties'
import { constellationCardAvailable, loadConstellationByName, loadConstellationChart, type ConstellationChart } from './constellations'
import type { ConstellationFigures } from './constellation-figures-layer'
import type { RadiusReference } from './radius-comparison'
import { indexStarSystems, reviewedCompactSystems, type StarSystem } from './star-systems'
import { loadStellarOrbits, type BinaryPair } from './stellar-orbits'
import { loadPlanetarySystem, planetCountForStar, planetarySystemForStar, planetHostId } from './planetary-systems'
import { loadStarDetails, starDetailsLoaded } from './selected-star-details'
import { knownMass, massModel } from './stellar-mass'
import { objectLinksSeeAlso, renderObjectLinks } from './object-links'
import {
  availableFilterKeys, categoryAvailable, DEFAULT_FILTER_CATEGORIES, DEFAULT_FILTER_SUBTYPES, effectiveFilterKeys, FILTER_CATEGORIES, FILTER_KEYS,
  filterSummary, isFilterCategoryId, isFilterKey, restoredFilterCategories, restoredFilterSubtypes, type FilterCategoryId, type FilterKey,
} from './object-filter'
import { ObjectList, type ObjectListFilter } from './object-list'
import { SelectionHistory } from './selection-history'
import { HOME_TITLE, objectIdFromPath, objectPath, pageTitle, type ObjectPage, type ObjectPageAlias } from './object-page'
import { constellationPageTitle, constellationSlug, explorePath, exploreRouteFromPath } from './explore-page'
import { constellationCharts } from './data/constellations'
import { loadDataShardEntry } from './data-shards'
import { appendConstellationContent } from './constellation-card-content'
import { initializeToolbarTouch } from './toolbar-touch'
import { initializeHideUi } from './hide-ui'
import type { createDemoTour, DemoMode } from './demo-mode'
import { initializeTips, noteTipFeature } from './tips'
import { FOLD_CLOSE, FOLD_OPEN, initializeCardSwipes } from './card-swipe'
import { initializeTouchTooltips } from './touch-tooltips'
import { choiceButtons } from './choice-buttons'
import { attachPopoverTooltip } from './popover-tooltips'
import startupIndex from './data/generated/startup-index.json'
import { objectSubtypeDescription } from './object-subtype-info'
import { formatNumber, measurement, MISSING_VALUE, measuredValue, preciseMeasurement, quantity, scientificQuantity } from './format'
import { scientificPlanetValue } from './planet-value'
import { decodeSavedViewLink, encodeSavedViewLink, OBJECT_DISTANCE_STEPS_LY, readSavedViews, SAVED_VIEWS_STORAGE_KEY, type SavedView, type SavedViewSettings } from './saved-views'
import { skyGridDirection, type SkyGridMode } from './sky-grid'
import { createOrientationGlobe } from './orientation-globe'
import { browserDataSize, deleteBrowserData, exportBrowserData, importBrowserData } from './browser-data'
import { readSavedFilter, SAVED_FILTER_STORAGE_KEY, type SavedFilter } from './saved-filter'
import { DEFAULT_WAVELENGTH_BAND, isCircumstellarNebula, mapVisualMagnitude, nebulaDrawnAs, nebulaReferenceInBand, setTelescopeColors, TELESCOPE_COLORS, telescopeColorsEnabled, WAVELENGTH_BANDS, wavelengthBand, wavelengthBandGradient, WavelengthVisionIcon, type WavelengthBandId } from './wavelength-vision'
import { loadWavelengthBandData } from './wavelength-data'
import { DEFAULT_PAINT_CONTROLS, DEFAULT_PAINT_LEVEL, isPaintSettingId, PAINT_CHANNELS, PAINT_HISTOGRAM_BINS, PAINT_LEVEL_RANGE, PAINT_SETTINGS, paintLegend, starPainter, type FittedPaint, type PaintChannel, type PaintContext, type PaintControls, type PaintOptions, type PaintSettingId } from './star-paint'

function element<ElementType extends HTMLElement = HTMLElement>(id: string): ElementType {
  const found = document.getElementById(id)
  if (!found) throw new Error(`Missing interface element: ${id}`)
  return found as ElementType
}

function loadCardFeature<T>(id: string, label: string, load: () => Promise<T>, isCurrent?: () => boolean) {
  const card = element(`${id}-card`)
  const target = card.querySelector<HTMLElement>(':scope > .card-scroll-content') ?? card
  // A card that is just opening shows its frame at once and streams its content in once loaded, without a loading message.
  const opening = target.getAnimations().some((animation) => animation.pending)
  const loading = loadWithRecovery(target, load, {
    label,
    silent: opening,
    isCurrent: () => !events.signal.aborted && (isCurrent?.() ?? true),
    retry: () => {
      element(`${id}-close`).click()
      element(`${id}-toggle`).click()
    },
    focusTarget: element(`${id}-close`),
    onChange: syncObjectTypeLayout,
  })
  return opening ? streamWhenLoaded(target, loading) : loading
}

function text(id: string, value: string): void {
  const target = element(id)
  target.textContent = value
  target.classList.toggle('missing-value', value === MISSING_VALUE)
}

/** Timing values are long, so the uncertainty sits on its own quieter line below the measurement. */
function timingText(id: string, value: number | null, error: number | null, unit: string, suffix = ''): void {
  text(id, `${measuredValue(value, error, unit)}${suffix}`)
  if (value === null || error === null) return
  const uncertainty = document.createElement('small')
  uncertainty.textContent = ` ± ${preciseMeasurement(error, unit)}`
  element(id).append(uncertainty)
}

// Values with selection-specific markup stay in renderSelection; Specs owns the rest.
// The supernova remnant each neutron star or surviving star belongs to, keyed by that object's ID.
const remnantLinks: Readonly<Record<string, { id: string; name: string }>> = startupIndex.remnantLinks
const SPECS_OWNED_BY_SELECTION = new Set(['distance-toggle', 'known-planets', 'object-subtypes-empty'])

function showSpec(id: string, value: SpecValue): void {
  const target = element(id)
  target.textContent = value.text
  if (value.title) target.title = value.title
  else target.removeAttribute('title')
  target.classList.toggle('unresolved-measurement', Boolean(value.unresolved))
  target.classList.toggle('missing-value', value.text === MISSING_VALUE)
  if (value.label !== undefined) target.closest('.properties > div')!.querySelector('dt')!.textContent = value.label
}

const TOOLTIP_METRICS = ['distance', 'luminosity', 'mass', 'metallicity', 'radius', 'temperature'] as const

/** Values with a source scope, a model or a range explain themselves in a row tooltip instead of a native title. */
function specTooltip(metric: typeof TOOLTIP_METRICS[number], value: SpecValue, propertiesHidden = false, summary = value.title): void {
  const visible = Boolean(summary) && !propertiesHidden
  const id = `${metric}-source-tooltip`
  const row = element(`${metric}-row`)
  const cardDisabled = value.unresolved && element<HTMLButtonElement>(`${metric}-toggle`).disabled
  element(id).hidden = !visible
  text(id, visible ? `${summary}${cardDisabled ? ' The card is disabled.' : ''}` : '')
  row.tabIndex = visible ? 0 : -1
  if (visible) {
    row.setAttribute('aria-describedby', id)
    element(metric).removeAttribute('title')
  } else row.removeAttribute('aria-describedby')
}

function icon(id: string, shape: IconNode): void {
  element(id).replaceChildren(createElement(shape, { width: 20, height: 20, 'stroke-width': 1.7, 'aria-hidden': 'true' }))
}

appendConstellationContent(element('constellation-card'))
// The small card's header is full, so its magnifier sits in the chart's top-right corner, like a tool tile's buttons.
element('constellation-card').querySelector('[data-constellation-part="constellation-sky"]')!.prepend(element('constellation-magnify'))
element('constellation-chart').after(element('constellation-grid'))

for (const { id } of document.querySelectorAll('[id$="-lock-icon"]')) icon(id, Lock)
for (const { id } of document.querySelectorAll('[id$="-close-icon"]')) icon(id, X)
icon('discover-icon', Compass)
icon('constellations-icon', ConstellationIcon)
icon('insights-icon', InsightsIcon)
icon('insights-active-icon', InsightsIcon)
icon('neighborhood-icon', NeighborhoodIcon)
icon('neighborhood-active-icon', NeighborhoodIcon)
icon('neighborhood-clear-icon', FunnelX)
icon('neighborhood-birth-icon', Cake)
icon('tools-icon', PencilRuler)
icon('tools-menu-orbit-icon', Orbit)
icon('tools-menu-telescope-icon', Telescope)
icon('tools-menu-builder-icon', Sun)
icon('tools-menu-light-icon', Radio)
icon('light-active-icon', Radio)
icon('tools-minimize-icon', Minus)
icon('tools-reset-icon', RotateCcw)
icon('insights-minimize-icon', Minus)
icon('insights-menu-parallax-icon', ParallaxIcon)
icon('spaceship-icon', Rocket)
icon('spaceship-active-icon', Rocket)
icon('rotation-active-icon', Rotate3d)
icon('spaceship-clear-icon', Trash2)
icon('spaceship-help-icon', CircleHelp)
icon('spaceship-travelled-reset-icon', RotateCcw)
icon('spaceship-throttle-up-icon', ChevronUp)
icon('spaceship-throttle-down-icon', ChevronDown)
for (const [key, shape] of [['q', RotateCcw], ['w', ArrowUp], ['e', RotateCw], ['a', ArrowLeft], ['s', ArrowDown], ['d', ArrowRight]] as const) icon(`spaceship-key-${key}-icon`, shape)
const updateSpaceshipGizmo = createSpaceshipGizmo(element('spaceship-gizmo'))
icon('top-lists-icon', Trophy)
icon('top-lists-minimize-icon', Minus)
icon('top-lists-width-icon', ChevronsRightLeft)
icon('top-lists-active-icon', Trophy)
icon('top-lists-filter-icon', ListFilter)
icon('top-lists-highlight-icon', CircleDot)
icon('graphs-icon', ChartColumn)
icon('spectral-catalog-icon', ChartScatter)
icon('spectral-kiel-catalog-icon', ChartScatter)
icon('graphs-width-icon', ChevronsRightLeft)
icon('graphs-clear-icon', FunnelX)
icon('graphs-highlight-icon', CircleDot)
icon('graphs-exclude-filtered-icon', Filter)
icon('graph-filter-active-icon', ChartColumn)
icon('objects-filter-active-icon', ListFilter)
icon('paint-active-icon', Paintbrush)
icon('motion-active-icon', Clock)
icon('paint-icon', Paintbrush)
icon('paint-keep-size-icon', Expand)
icon('paint-reset-icon', RotateCcw)
icon('wavelength-icon', WavelengthVisionIcon)
icon('wavelength-active-icon', WavelengthVisionIcon)
icon('wavelength-boost-icon', Sparkles)
// A space telescope: tube, aft shroud, open aperture door and two solar panels.
icon('wavelength-telescope-icon', [
  ['rect', { x: '6', y: '9', width: '11', height: '6', rx: '1' }],
  ['path', { d: 'M6 10.5H3.5v3H6M17 9l3-3M11.5 6.5V9M11.5 15v2.5' }],
  ['rect', { x: '9.5', y: '1.5', width: '4', height: '5', rx: '0.5' }],
  ['rect', { x: '9.5', y: '17.5', width: '4', height: '5', rx: '0.5' }],
])
icon('constellations-search-icon', Search)
icon('constellations-maximize-icon', ChevronsUpDown)
icon('discover-constellation-magnify-icon', Search)
icon('discover-constellation-grid-icon', Globe)
icon('discover-constellation-sky-icon', Earth)
icon('discover-constellation-info-icon', BookOpen)
icon('discover-constellation-objects-icon', Shapes)
icon('reset-icon', Focus)
icon('rotation-icon', Rotate3d)
icon('hide-ui-icon', PanelRightClose)
icon('rotation-left-icon', Play)
icon('rotation-right-icon', Play)
icon('rotation-reset-icon', RotateCcw)
icon('rotation-faster-icon', Plus)
icon('rotation-slower-icon', Minus)
icon('grid-icon', Grid2X2)
icon('equatorial-grid-icon', Globe)
icon('galactic-grid-icon', Galaxy)
icon('views-icon', Save)
icon('copy-view-link-icon', Copy)
icon('save-view-icon', Save)
icon('selection-back-icon', ArrowLeft)
icon('selection-forward-icon', ArrowRight)
icon('set-origin-icon', OriginIcon)
icon('set-sun-origin-icon', Sun)
icon('go-to-origin-icon', Crosshair)
icon('always-show-origin-icon', Pin)
icon('observer-view-icon', Eye)
icon('observer-view-origin-icon', ObserverOriginIcon)
icon('observer-planets-icon', Orbit)
icon('observer-constellations-icon', ConstellationIcon)
icon('observer-cone-icon', Cone)
icon('observer-naked-eye-icon', Eye)
// A magnifier at 1×.
icon('observer-zoom-reset-icon', [
  ['circle', { cx: '11', cy: '11', r: '8' }],
  ['path', { d: 'm21 21-4.35-4.35M9.25 8.75 11.5 7.25v7.5' }],
])
icon('observer-exit-icon', LogOut)
icon('observer-active-icon', Eye)
icon('observer-roll-counterclockwise-icon', RotateCcw)
icon('observer-roll-reset-icon', Crosshair)
icon('observer-roll-clockwise-icon', RotateCw)
icon('filter-icon', Filter)
icon('preferences-icon', Settings2)
icon('objects-icon', List)
icon('glossary-icon', BookOpen)
icon('glossary-search-icon', Search)
icon('glossary-back-icon', ArrowLeft)
icon('info-icon', CircleHelp)
icon('info-brand-icon', Orbit)
icon('welcome-icon', Orbit)
icon('tutorial-icon', GraduationCap)
icon('tips-icon', Lightbulb)
icon('demo-icon', Clapperboard)
icon('demo-active-icon', Clapperboard)
icon('tip-icon', Lightbulb)
icon('filter-reset-icon', RotateCcw)
icon('filter-save-icon', Save)
icon('objects-expand-icon', ChevronsLeftRight)
icon('objects-filter-icon', ListFilter)
icon('objects-shrink-icon', ChevronsDownUp)
icon('objects-maximize-icon', ChevronsUpDown)
icon('motion-icon', Clock)
const detailCardClosers = {
  'object-type': closeObjectTypeCard,
  metallicity: closeMetallicityCard,
  radius: closeRadiusCard,
  spectral: closeSpectralCard,
  pulsar: closePulsarCard,
  nebula: closeNebulaCard,
  mass: closeMassCard,
  luminosity: closeLuminosityCard,
  temperature: closeTemperatureCard,
  magnitude: closeMagnitudeCard,
  constellation: closeConstellationCard,
  distance: closeDistanceCard,
  planet: closePlanetCard,
}
type DetailCardName = keyof typeof detailCardClosers
const detailCardNames = Object.keys(detailCardClosers) as DetailCardName[]
const lockedDetailCards = new Set<DetailCardName>()
icon('magnitude-absolute-icon', Sun)
for (const id of ['magnitude-extended-note-icon', 'magnitude-system-note-icon']) icon(id, Info)
icon('magnitude-apparent-icon', Eye)
icon('constellation-magnify-icon', Search)
icon('constellation-grid-icon', Globe)
icon('constellation-sky-icon', Earth)
icon('constellation-info-icon', BookOpen)
icon('constellation-objects-icon', Shapes)
icon('planet-specs-icon', List)
icon('planet-info-icon', BookOpen)
icon('planet-moons-icon', Moon)
icon('planet-earth-icon', Earth)
icon('planet-earth-plus-icon', Plus)
icon('planet-earth-minus-icon', Minus)
icon('planet-stats-icon', Ellipsis)
icon('time-play-icon', Play)
icon('time-now-icon', RotateCcw)
icon('distance-time-reset-icon', RotateCcw)
icon('time-follow-icon', Crosshair)
icon('time-slower-icon', Minus)
icon('time-faster-icon', Plus)
icon('object-specs-icon', List)
icon('object-info-icon', BookOpen)
icon('object-system-icon', Orbit)
icon('object-compare-icon', ArrowLeftRight)

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
const events = new AbortController()
initializeTouchTooltips(events.signal)
const closeToolbarFlyout = initializeToolbarTouch(document.querySelector<HTMLElement>('.scene-toolbar')!, events.signal)
/** Whether the selected object card was open when the detail cards were last placed. */
let detailLayoutOpen = element<HTMLDetailsElement>('object-card-details').open
for (const help of document.querySelectorAll<HTMLButtonElement>('#object-specs .mass-metric-copy > .mass-metric-help')) attachPopoverTooltip(help, help.nextElementSibling as HTMLElement)
for (const metric of TOOLTIP_METRICS) {
  const row = element(`${metric}-row`)
  attachPopoverTooltip(row, element(`${metric}-source-tooltip`), undefined, row, element(`${metric}-toggle`))
}
for (const help of document.querySelectorAll<HTMLElement>(':is(.preferences, .filter-section) .mass-metric-help')) {
  // Tooltips sit outside labels so their text stays out of the control's accessible name.
  const label = help.closest('label')
  attachPopoverTooltip(help, (label ?? help).nextElementSibling as HTMLElement, undefined, label?.control ?? undefined)
}
// The Spaceship card sits at the bottom of the screen, so its help rises above it.
attachPopoverTooltip(element<HTMLButtonElement>('spaceship-help'), element('spaceship-help-tooltip'), 'above')
let constellationBrowser: ReturnType<typeof import('./constellation-browser').initializeConstellationBrowser> | undefined
let topLists: ReturnType<typeof import('./top-lists').initializeTopLists> | undefined
let graphs: ReturnType<typeof import('./graphs').initializeGraphs> | undefined
const graphsExcludeFiltered = element('graphs-exclude-filtered')
const graphsHighlight = element('graphs-highlight')
// The direction globe in Graphs turns with the scene camera.
let cameraOrientation: Quaternion | undefined
let orbitTool: ReturnType<typeof import('./orbit-tool').initializeOrbitTool> | undefined
let telescopeTool: ReturnType<typeof import('./telescope-tool').initializeTelescopeTool> | undefined
let starBuilder: ReturnType<typeof import('./star-builder').initializeStarBuilder> | undefined
let parallaxTool: ReturnType<typeof import('./parallax').initializeParallax> | undefined
let parallaxActive = false
let telescopeStars: Promise<readonly Star[]> | undefined
/** The tool the Tools card shows. */
let lightFronts: import('./light-fronts').LightFrontTool | undefined
/** Light fronts set the stars' year while their card is open. */
let lightMovesStars = false
/** Minimized, the card is closed but its front stays on the map. */
let lightMinimized = false
let lightPlaying = false
let activeTool: 'orbit' | 'telescope' | 'builder' | 'light' = 'orbit'
let pendingOrbitPair: BinaryPair | undefined
// A glossary link opens Graphs or Top lists at this graph or list once the card has loaded.
let pendingGraphSection: string | undefined
let pendingTopList: string | undefined
let pendingConstellation: string | undefined
// The constellation the Constellations card shows.
let shownConstellation: string | undefined
let orbitToolSystems: Promise<ReadonlyMap<string, StarSystem>> | undefined
let graphFilter: ObjectListFilter | null = null
/** The Top lists filter, limiting the map to one list's objects, and its rings around them; its indicator also restores a minimized card. */
let topListFilter: ObjectListFilter | null = null
let topListRings: ((star: Star) => boolean) | null = null
let topListFilterRequest = 0
let topListsMinimized = false
/** The objects the Objects list shows, and while its filter is on, their ids and the map predicate limiting the 3D view to them. */
let listedObjects: readonly { star: Star }[] = []
let listedObjectIds: ReadonlySet<string> | null = null
let listedObjectsPredicate: ObjectListFilter | null = null
/** The filter the naked-eye view replaced, restored when it ends; null while the view is off. */
let nakedEyeRestoreFilter: SavedFilter | null = null
// Nebulae, clusters and galaxies carry no integrated magnitude, so the naked-eye view lists the ones a dark sky shows.
const NAKED_EYE_EXTENDED_IDS: ReadonlySet<string> = new Set([
  'orion-nebula', 'carina-nebula', 'lagoon-nebula',
  'hyades', 'pleiades', 'beehive-cluster', 'ngc-869', 'ngc-884', 'ngc-3532', 'jewel-box',
  'omega-centauri', '47-tucanae', 'messier-4', 'messier-13', 'messier-22', 'messier-5', 'ngc-6397', 'ngc-6752',
  'milky-way', 'large-magellanic-cloud', 'small-magellanic-cloud', 'andromeda-galaxy', 'triangulum-galaxy',
])
/** The Neighborhood keeps its center while active, so selecting a neighbor does not move it. */
let neighborhoodCenter: Star | null = null
/** Session-only: the ship survives catalog changes but is never saved in a view. */
let spaceship: Spaceship | null = null
let spaceshipSpeedLevel = 1
let spaceshipLabels: SpaceshipLabels = 'selected'
/** Whether the map rates brightness from the ship rather than the selected object. */
let spaceshipVisibility = true
let spaceshipBrightness: SpaceshipBrightness = 'realistic'
const spaceshipKeys = new Set<SpaceshipKey>()
/** Shift held: the ship flies at twice its top speed. */
let spaceshipBoost = false
/** Touch throttle from -1 (backward) to 1 (forward); it overrides W and S while held. */
let spaceshipThrottle = 0
let spaceshipTelemetry: SpaceshipTelemetry | null = null
let spaceshipStatsTime = -Infinity
let neighborhoodRadiusLy: number = NEIGHBORHOOD_RADIUS_LY.initial
let neighborhoodBirthYear: number | null = null
let neighborhoodFilter: ObjectListFilter | null = null
/** Yearly displacement in parsecs per object and motion frame, for Neighborhood membership at the simulated time. */
const neighborhoodMotions = { galactic: new WeakMap<Star, ReturnType<typeof galacticToWorld> | null>(), solar: new WeakMap<Star, ReturnType<typeof galacticToWorld> | null>() }
/** Farthest object of the chosen catalog from the Sun, so the Neighborhood can say where its coverage ends. */
let catalogReachLy = Infinity
let glossary: import('./glossary').GlossaryBrowser | undefined
let pendingGlossaryTerm: string | undefined
const paintSettings = new Map<PaintSettingId, number>()
/** Visible objects the paint is fitted to; null while nothing is painted. */
let paintStars: Star[] | null = null
/** Paint settings on their fixed linear scale instead of ranking the visible objects. */
const linearPaintSettings = new Set<PaintSettingId>()
/** Slider controls of the paint settings, at their defaults when absent. */
const paintControls = new Map<PaintSettingId, PaintControls>()
/** Channels each paint setting claims when enabled, both when absent. */
const paintChannels = new Map<PaintSettingId, readonly PaintChannel[]>()
const paintChannelsOf = (id: PaintSettingId) => paintChannels.get(id) ?? PAINT_CHANNELS
/** A setting's scale and slider controls where they differ from the defaults. */
function paintOptionsOf(id: PaintSettingId): PaintOptions {
  const { dimness, width, reversed } = paintControls.get(id) ?? DEFAULT_PAINT_CONTROLS
  return {
    ...linearPaintSettings.has(id) && { linear: true }, ...reversed && { reversed },
    ...dimness !== DEFAULT_PAINT_CONTROLS.dimness && { dimness }, ...width !== DEFAULT_PAINT_CONTROLS.width && { width },
  }
}
let paintZoomShrink = true
/** The part of the spectrum the map shows. */
let wavelengthBandId: WavelengthBandId = DEFAULT_WAVELENGTH_BAND
/** Whether the map shows the band with its measured values; false while they load or after a failed request. */
let wavelengthBandReady = true
/** Outside visible light, every source in the band shows regardless of the visibility filter. */
let wavelengthBoost = false
let viewer: StarViewer | undefined
let stars: Star[] = []
let starIndex = new Map<string, Star>()
const starById = (id: string | null | undefined): Star | undefined => id ? starIndex.get(id) : undefined
// Chart selections are explicit additions, independent of the overlay switches.
// Each system stays loaded only while it is selected, compared, anchored or the origin.
const constellationSelectedSystems = new Map<string, Star[]>()
// Listed objects the Top lists filter adds from catalogs the map has not loaded, while it is on.
const topListSystems = new Map<string, Star[]>()
let constellationSelectionRequest = 0
let starSystems: ReadonlyMap<string, StarSystem> = new Map()
let activeCatalogId = ''
// An /objects/<id> link selects that object once its catalog is loaded; the URL then follows the selection.
const routedObjectId = objectIdFromPath(location.pathname)
// A /lists/<id> or /constellations/<slug> link opens that Explore card; the URL names it while it is open.
const routedExplorePage = exploreRouteFromPath(location.pathname)
const routedPath = routedObjectId !== null ? objectPath(routedObjectId) : routedExplorePage ? explorePath(routedExplorePage.kind, routedExplorePage.id) : '/'
type ExplorePanel = 'top-lists' | 'constellations'
let explorePage: { panel: ExplorePanel; path: string; title: string } | null = routedExplorePage
  && { panel: routedExplorePage.kind === 'lists' ? 'top-lists' : 'constellations', path: routedPath, title: document.title }
// The start page keeps its URL until an object link or the visitor selects an object.
let routeFollowsSelection = routedObjectId !== null
let selectedId: string | null = routedObjectId ?? 'sirius-a'
let observerId = routedObjectId ?? 'sirius-a'
// A locked visibility base ignores selection changes; unlocking returns to the selection.
let visibilityLockId: string | null = null
let lastSelectedId = observerId
let referenceId = 'sun'
let magnitudeLimit = 15
let hideFainterObjects = true
let objectDistanceLimitLy = Infinity
let showWesternConstellationStars = false
let showNakedEyeStars = false
let showNotableDistantStars = false
let gridVisible = true
let skyGridMode: SkyGridMode = 'off'
let orientationGlobeMode: SkyGridMode = 'off'
let originAlwaysVisible = false
let observerView = false
let observerViewAnchorId: string | null = null
let powerSavingMode = false
let renderStatsVisible = false
// Touch-first devices start with fewer labels; a stored preference overrides this below.
const touchFirstInput = window.matchMedia('(hover: none) and (pointer: coarse)')
const wideLayout = window.matchMedia('(min-width: 721px)')
let labelLimit = 20
let motionArrowsVisible = false
let earthOrbitMode: EarthOrbitMode = 'now'
let milkyWayVisible = true
let oortCloudVisible = true
let visibilityConeMode: VisibilityConeMode = 'off'
let visibilityLatitude = observerLatitude(null)
// The observer card keeps its own choices: latitude, cone and cone time persist apart from the constellation card
// and the preferences.
let observerCardLatitude: number | null = null
// The cone's two hours center on a chosen full hour, or on the clock while null.
let observerConeHour: number | null = null
let observerConeVisible = false
// From the Sun, the planets and the Moon show unless switched off.
let observerPlanetsVisible = true
// From the Sun, constellation figures, names and borders show when switched on; their data loads on first use.
let observerConstellationsVisible = false
let constellationFigures: Promise<ConstellationFigures | null> | undefined
// The observer view that the card was last opened for, so it opens once per entry.
let observerCardShown = false
const observerLatitudeDegrees = () => observerCardLatitude ?? visibilityLatitude
const observerConeHours = () => observerConeHour === null ? visibilityConeHours('now')! : { start: observerConeHour - 1, end: observerConeHour + 1 }
const observerConeHourLabel = (hour: number | null) => hour === null ? 'Now' : `${hour}:00`
function visibilityConeView() {
  const hours = observerView ? observerConeVisible ? observerConeHours() : null : visibilityConeHours(visibilityConeMode)
  return hours && { latitude: observerView ? observerLatitudeDegrees() : visibilityLatitude, hours }
}
// From the Sun, the observer stands on Earth at the card's latitude and cone hours, the same sky the observer cone
// shows. Other objects' orientations are unknown, so their skies keep galactic north up.
function observerFrame(anchorId = observerViewAnchorId): ObserverFrame {
  return anchorId === 'sun' ? { latitude: observerLatitudeDegrees(), hours: observerConeHours() } : null
}
function syncVisibilityConeControl(): void {
  const input = element<HTMLInputElement>('visibility-cone-mode')
  const label = visibilityConeModeLabel(visibilityConeMode)
  input.value = String(VISIBILITY_CONE_MODES.indexOf(visibilityConeMode))
  input.setAttribute('aria-valuetext', label)
  text('visibility-cone-mode-value', label)
}
let motionFrame: MotionFrame = 'galactic'
let motionYears: MotionYears = 1_000
let simulationYears = 0
let simulationPlaying = false
let selectedDistancePc: number | null = null
let viewerDistancePc: number | null = null
let currentGridScale: GridScale = { spacing: 1, spacingPc: 1 / LIGHT_YEARS_PER_PARSEC, halfSizePc: 10 / LIGHT_YEARS_PER_PARSEC }
let followSelection = false
let simulationDirection: 1 | -1 = 1
let playbackSecondsPerThousandYears = 1
let playbackFrameRequest: number | null = null
let previousPlaybackTime = 0
// Seconds per turn: a calm minute by default, never faster than a turn every 20 seconds.
const AUTO_ROTATION_SECONDS_PER_TURN = [180, 120, 90, 60, 45, 30, 20] as const
let autoRotationSpeedIndex = 3
let autoRotation: 'left' | 'right' | null = null
/** The view before the first turn, restored by the card's Reset. */
let autoRotationStart: ViewerViewState | null = null
/** The running demo; null when stopped. */
let demoTour: ReturnType<typeof createDemoTour> | null = null
let demoFrameRequest: number | null = null
let demoPreviousTime = 0
/** The usual frame length, in seconds. */
let demoFrameSeconds = 1 / 60
/** A press or zoom on the map hands the camera to the visitor until a few seconds after letting go. */
let demoResumeTime = 0
let demoPointerHeld = false
let demoLabels = false
/** Whether the demo rings and names the object it shows while other names are hidden. */
let demoSelection = false
let demoUi = false
let demoSpeedLevel = 2
let demoMode: DemoMode = 'normal'
/** Whether the demo rates brightness from the camera, as an imaginary ship. */
let demoShipView = false
const DEMO_HOLD_MS = 4000
/** Pace multipliers of the Demo speed slider, from slow to fast. */
const DEMO_SPEEDS = [0.4, 0.65, 1, 1.5, 2.25] as const
const DEMO_SPEED_LABELS = ['Slowest', 'Slow', 'Medium', 'Fast', 'Fastest'] as const
/** Counts start requests, so stopping while the demo code loads cancels the start. */
let demoRequest = 0
let catalogRequest = 0
let sceneBusy = true
const filterCategories = new Set<FilterCategoryId>(DEFAULT_FILTER_CATEGORIES)
const filterSubtypes = new Set<FilterKey>(DEFAULT_FILTER_SUBTYPES)
const availableKeys = availableFilterKeys(compactOverlayManifest.counts, nebulaOverlayManifest.counts, molecularCloudOverlayManifest.counts, bubbleOverlayManifest.counts, starClusterOverlayManifest.counts)
let visibleKeys = effectiveFilterKeys(filterCategories, filterSubtypes, availableKeys)
let distanceUnit: DistanceUnit = 'ly'
let starColorMode: StarColorMode = 'exaggerated'
let starStyle: StarStyle = 'realistic'
let starBrightness: StarBrightness = 'high'
let faintStars: FaintStars = 'lifted'
let highlightFaintObjects = false
let hdNebulae = false
/** They wait for the first touch of the map, so that the app always starts without them, even after they crashed it. */
let hdNebulaeAwake = false
let hdNebulaeCrashed = false
let shader: Shader = 'none'
let labelStyle: LabelStyle = 'basic'
let colorBlindPalette = false
const WESTERN_CONSTELLATION_CATALOG_ID = 'western-constellation-stars'
const NAKED_EYE_CATALOG_ID = 'naked-eye-stars'
const NOTABLE_DISTANT_CATALOG_ID = 'notable-distant-stars'
/** Compact objects' stellar companions live in the notable distant catalog, so showing one brings the other. */
const compactObjectsVisible = (keys: ReadonlySet<string>) => keys.has('pulsar') || keys.has('neutron_star') || keys.has('black_hole')
const objectOverlays = [
  { types: COMPACT_OBJECT_TYPES, load: loadCompactRemnants },
  { types: NEBULA_OBJECT_TYPES, load: loadNebulae },
  { types: MOLECULAR_CLOUD_OBJECT_TYPES, load: loadMolecularClouds },
  { types: BUBBLE_OBJECT_TYPES, load: loadBubbles },
  { types: STAR_CLUSTER_OBJECT_TYPES, load: loadStarClusters },
]
/** The landmark catalogs the current filter adds to the selected catalog. */
const additiveCatalogIds = (selected: string) => [
  // The Parallax insight needs a sky of stars at many distances.
  ...(showWesternConstellationStars || parallaxActive ? [WESTERN_CONSTELLATION_CATALOG_ID] : []),
  ...(showNakedEyeStars ? [NAKED_EYE_CATALOG_ID] : []),
  // Pulsar companions live here, so visible pulsars bring their systems along.
  ...(showNotableDistantStars || compactObjectsVisible(visibleKeys) ? [NOTABLE_DISTANT_CATALOG_ID] : []),
].filter((id) => id !== selected)
// Retired catalog IDs (bright-stars) restore saved selections on their surviving records.
const legacyStarId = (id: string) => (legacyStarIds.ids as Record<string, string>)[id] ?? id

// Nearest-N catalogs form an ordered size progression; the landmark catalogs are additive toggles.
const ADDITIVE_CATALOG_IDS: readonly string[] = [WESTERN_CONSTELLATION_CATALOG_ID, NAKED_EYE_CATALOG_ID, NOTABLE_DISTANT_CATALOG_ID]
const sliderCatalogs = catalogs.filter((catalog) => !ADDITIVE_CATALOG_IDS.includes(catalog.manifest.id))
  .sort((first, second) => first.manifest.objectCount - second.manifest.objectCount)
const savedFilter = readSavedFilter(sliderCatalogs.map((catalog) => catalog.manifest.id))
const initialCatalogId = savedFilter?.catalogId ?? 'nearest-neighbors'
if (savedFilter) setFilterState(savedFilter)

function setFilterState(filter: SavedFilter): void {
  // The retired bright-star switch now maps to the constellation catalog that contains its stars.
  showWesternConstellationStars = filter.showWesternConstellationStars || filter.showAlwaysBright
  showNakedEyeStars = filter.showNakedEyeStars ?? false
  showNotableDistantStars = filter.showNotableDistantStars ?? false
  filterCategories.clear()
  restoredFilterCategories(filter.filterCategories, filter.knownFilterSubtypes, availableKeys).forEach((category) => filterCategories.add(category))
  filterSubtypes.clear()
  restoredFilterSubtypes(filter.filterSubtypes, filter.knownFilterSubtypes, availableKeys).forEach((subtype) => filterSubtypes.add(subtype))
  magnitudeLimit = filter.magnitudeLimit
  hideFainterObjects = filter.hideFainterObjects ?? false
  objectDistanceLimitLy = filter.objectDistanceLimitLy
  visibleKeys = effectiveFilterKeys(filterCategories, filterSubtypes, availableKeys)
}
let savedViews = readSavedViews()
let savedViewMenuRow: HTMLTableRowElement | null = null
// A tap opens the whole saved view menu, since touch has no context menu.
let savedViewTouch = false
let sceneMenuTargetId: string | null = null
/** The pointer that opened the scene menu while still pressed; releasing it over an item chooses that item. */
let sceneMenuPointerId: number | null = null
/** Where that pointer opened the menu, until it slides far enough to choose an item. A plain click's drift must not choose one. */
let sceneMenuPress: { x: number; y: number } | null = null
const SCENE_MENU_SLIDE_PX = 16
/** When a touch that opened the menu was released; a click it may still produce must not reach the page. */
let sceneMenuReleaseTime: number | undefined
let objectPress: PointerEvent | null = null
let objectHold: { pointerId: number; x: number; y: number; timer: number } | null = null
try {
  if (localStorage.getItem('star-view-distance-unit') === 'pc') distanceUnit = 'pc'
  if (localStorage.getItem('star-view-color-mode') === 'real') starColorMode = 'real'
  const storedStarStyle = localStorage.getItem('star-view-star-style')
  if (STAR_STYLES.includes(storedStarStyle as StarStyle)) starStyle = storedStarStyle as StarStyle
  if (localStorage.getItem('star-view-star-brightness') === 'normal') starBrightness = 'normal'
  if (localStorage.getItem('star-view-faint-stars') === 'natural') faintStars = 'natural'
  highlightFaintObjects = localStorage.getItem('star-view-highlight-faint-objects') === 'true'
  hdNebulaeCrashed = hdTrialFailed()
  if (hdNebulaeCrashed) localStorage.setItem('star-view-hd-nebulae', 'false')
  hdNebulae = !touchFirstInput.matches && localStorage.getItem('star-view-hd-nebulae') === 'true'
  const storedShader = localStorage.getItem('star-view-shader')
  if (SHADERS.includes(storedShader as Shader)) shader = storedShader as Shader
  const storedLabelStyle = localStorage.getItem('star-view-label-style')
  if (LABEL_STYLES.includes(storedLabelStyle as LabelStyle)) labelStyle = storedLabelStyle as LabelStyle
  colorBlindPalette = localStorage.getItem('star-view-color-blind-palette') === 'true'
  renderStatsVisible = localStorage.getItem('star-view-render-stats') === 'true'
  const storedEarthOrbitMode = localStorage.getItem('star-view-earth-orbit-mode')
  if (isEarthOrbitMode(storedEarthOrbitMode)) earthOrbitMode = storedEarthOrbitMode
  else if (localStorage.getItem('star-view-earth-orbit-visible') === 'false') earthOrbitMode = 'off'
  if (localStorage.getItem('star-view-milky-way-visible') === 'false') milkyWayVisible = false
  if (localStorage.getItem('star-view-oort-cloud-visible') === 'false') oortCloudVisible = false
  if (localStorage.getItem('star-view-grid-visible') === 'false') gridVisible = false
  const storedSkyGridMode = localStorage.getItem('star-view-sky-grid-mode')
  if (storedSkyGridMode === 'equatorial' || storedSkyGridMode === 'galactic') skyGridMode = storedSkyGridMode
  const storedOrientationGlobeMode = localStorage.getItem('star-view-orientation-globe')
  if (storedOrientationGlobeMode === 'equatorial' || storedOrientationGlobeMode === 'galactic') orientationGlobeMode = storedOrientationGlobeMode
  originAlwaysVisible = localStorage.getItem('star-view-always-show-origin') === 'true'
  const storedVisibilityConeMode = localStorage.getItem('star-view-visibility-cone-mode')
  if (isVisibilityConeMode(storedVisibilityConeMode)) visibilityConeMode = storedVisibilityConeMode
  visibilityLatitude = observerLatitude(localStorage.getItem(LATITUDE_STORAGE_KEY))
  const storedObserverLatitude = localStorage.getItem('star-view-observer-latitude')
  if (storedObserverLatitude !== null) observerCardLatitude = observerLatitude(storedObserverLatitude)
  const storedObserverConeHour = Number(localStorage.getItem('star-view-observer-cone-hour') ?? NaN)
  if (Number.isInteger(storedObserverConeHour) && storedObserverConeHour >= 0 && storedObserverConeHour < 24) observerConeHour = storedObserverConeHour
  observerConeVisible = localStorage.getItem('star-view-observer-cone') === 'true'
  observerPlanetsVisible = localStorage.getItem('star-view-observer-planets') !== 'false'
  observerConstellationsVisible = localStorage.getItem('star-view-observer-constellations') === 'true'
  const storedLabelLimit = localStorage.getItem('star-view-label-limit')
  const parsedLabelLimit = Number(storedLabelLimit)
  if (storedLabelLimit !== null && parsedLabelLimit >= 0 && parsedLabelLimit <= 140 && parsedLabelLimit % 20 === 0) labelLimit = parsedLabelLimit
} catch {}
element<HTMLInputElement>(`star-colors-${starColorMode}`).checked = true
element<HTMLInputElement>(`star-style-${starStyle}`).checked = true
element<HTMLInputElement>(`star-brightness-${starBrightness}`).checked = true
element<HTMLInputElement>(`faint-stars-${faintStars}`).checked = true
element<HTMLInputElement>('highlight-faint-objects').checked = highlightFaintObjects
element<HTMLInputElement>('hd-nebulae').checked = hdNebulae
element<HTMLInputElement>('hd-nebulae').disabled = touchFirstInput.matches
element<HTMLInputElement>(`label-style-${labelStyle}`).checked = true
syncFaintStarsAvailability()
// bootstrap.ts has already applied the saved theme.
element<HTMLSelectElement>('theme-select').value = document.documentElement.dataset.theme ?? 'classic'
element<HTMLSelectElement>('shader-select').value = shader
element<HTMLInputElement>('color-blind-palette').checked = colorBlindPalette
element<HTMLInputElement>('render-stats-visible').checked = renderStatsVisible
element<HTMLSelectElement>('orientation-globe-select').value = orientationGlobeMode
const orientationGlobe = createOrientationGlobe(element('orientation-globe'))
orientationGlobe.setMode(orientationGlobeMode)
element('render-stats').hidden = !renderStatsVisible
const earthOrbitModeInput = element<HTMLInputElement>('earth-orbit-mode')
// Overrides any form state the browser restored on reload, so the inputs match the app's settings.
syncSceneAndMotionInputs()
syncGridInputs()
const labelLimitInput = element<HTMLInputElement>('label-limit')
labelLimitInput.value = String(labelLimit)
labelLimitInput.setAttribute('aria-valuetext', labelLimit === 0 ? 'Off' : `${labelLimit} labels`)
text('label-limit-value', labelLimit === 0 ? 'Off' : String(labelLimit))
const cameraViews = ['top', 'side', 'front'] as const
const cameraViewButtonIds = ['reset-view', ...cameraViews.map((view) => `${view}-view`)]
const viewButtons = [...cameraViewButtonIds, 'toggle-grid', 'toggle-equatorial-grid', 'toggle-galactic-grid', 'views-toggle', 'copy-view-link'].map((id) => element<HTMLButtonElement>(id))
const timelineButtons = ['time-play', 'time-now'].map((id) => element<HTMLButtonElement>(id))
const timeSlider = element<HTMLInputElement>('time-slider')
// The distance card has its own timeline, which moves only its two views.
const distanceTimeSlider = element<HTMLInputElement>('distance-time-slider')
// Evenly spaced timeline ticks; set via CSSOM because the CSP forbids inline style attributes.
document.querySelectorAll('.time-markers').forEach((markers) => {
  const ticks = markers.querySelectorAll<HTMLElement>('i')
  ticks.forEach((marker, index) => marker.style.setProperty('--marker-position', `${index / (ticks.length - 1) * 100}%`))
})
const selectionHistory = new SelectionHistory(selectedId)
// The Spaceship card opens in the dock like other cards, but scene clicks leave it open for flying.
const panelNames = ['views', 'motion', 'filter', 'objects', 'glossary', 'constellations', 'top-lists', 'graphs', 'paint', 'wavelength', 'insights', 'neighborhood', 'preferences', 'info', 'tools', 'spaceship', 'rotation', 'observer', 'demo'] as const
const lockablePanelNames = ['motion', 'filter', 'objects', 'glossary', 'constellations', 'top-lists', 'graphs', 'paint', 'wavelength', 'neighborhood', 'preferences', 'tools', 'rotation', 'observer', 'demo'] as const
// Hidden UI shrinks the selected object card to its name and distance until it is opened.
// A restored hidden UI lays out the cards at once, which reads panelNames above.
initializeHideUi(element<HTMLButtonElement>('hide-ui'), storedLayout('ui-hidden') === 'true', closeToolbarFlyout, (hidden) => {
  storeLayout('ui-hidden', String(hidden))
  icon('hide-ui-icon', hidden ? PanelRightOpen : PanelRightClose)
  if (hidden) element<HTMLDetailsElement>('object-card-details').open = false
  syncObjectTypeLayout()
}, events.signal)
// Explore panels and Demo mode open from a flyout, so focus returns to its toggle.
// The observer card opens with observer view and has no toggle of its own; closed, its indicator reopens it.
const panelToggleId = (name: typeof panelNames[number]) => name === 'observer' ? 'observer-active' : name === 'demo' ? 'info-toggle' : name === 'constellations' || name === 'top-lists' || name === 'graphs' || name === 'paint' || name === 'wavelength' || name === 'insights' || name === 'neighborhood' || name === 'motion' || name === 'tools' || name === 'spaceship' ? 'discover-toggle' : `${name}-toggle`
// These Explore buttons open a menu of entries instead of a card.
const exploreMenuNames = ['insights', 'tools'] as const
const lockedPanels = new Set<typeof lockablePanelNames[number]>()
// Only the observer card remembers its lock between visits.
try {
  if (localStorage.getItem('star-view-observer-locked') === 'true') {
    lockedPanels.add('observer')
    element('observer-lock').setAttribute('aria-pressed', 'true')
  }
} catch {}
// While locked, these cards move the 3D view center so the scene stays visible: left of them on desktop,
// above them on phones, where they shrink to the lower part of the screen.
const viewCenteringPanels: readonly typeof lockablePanelNames[number][] = ['paint', 'graphs', 'preferences', 'filter', 'tools', 'constellations', 'top-lists']

function selectedStarAvailable(id: string): boolean {
  return starIndex.has(id)
}

function updateSelectionHistoryControls(): void {
  for (const direction of ['back', 'forward'] as const) {
    const id = direction === 'back' ? selectionHistory.peekBack(selectedStarAvailable) : selectionHistory.peekForward(selectedStarAvailable)
    const star = starById(id)
    const prefix = `selection-${direction}`
    const label = direction === 'back' ? 'Previous selection' : 'Next selection'
    const button = element<HTMLButtonElement>(prefix)
    button.disabled = sceneBusy || !star
    button.setAttribute('aria-label', star ? `${label}: ${star.name}` : label)
    element(`${prefix}-object`).hidden = !star
    text(`${prefix}-name`, star?.name ?? '')
    element(`${prefix}-swatch`).style.background = star ? starDisplayColor(star, starColorMode).getStyle() : ''
  }
  // Keep forward navigation reachable when history is already at its first entry.
  element('selection-controls').tabIndex = element<HTMLButtonElement>('selection-back').disabled && !element<HTMLButtonElement>('selection-forward').disabled ? 0 : -1
}

function updateReferenceControl(): void {
  const sun = starById('sun')
  element<HTMLButtonElement>('set-sun-origin').disabled = sceneBusy || !sun || referenceId === 'sun'
  element('set-sun-origin-swatch').style.background = sun ? starDisplayColor(sun, starColorMode).getStyle() : ''
  const setOrigin = element<HTMLButtonElement>('set-origin')
  const selected = starById(selectedId)
  setOrigin.disabled = sceneBusy || selectedId === null || selectedId === referenceId
  setOrigin.setAttribute('aria-label', `Set ${selected?.name ?? 'selected object'} as origin`)
  text('set-origin-name', selected?.name ?? 'selected object')
  element('set-origin-swatch').hidden = !selected
  element('set-origin-swatch').style.background = selected ? starDisplayColor(selected, starColorMode).getStyle() : ''
  const goToOrigin = element<HTMLButtonElement>('go-to-origin')
  const origin = starById(referenceId)
  goToOrigin.disabled = sceneBusy || !origin
  goToOrigin.setAttribute('aria-label', origin ? `Select ${origin.name}` : 'Select set origin')
  text('go-to-origin-name', origin?.name ?? 'set origin')
  element('go-to-origin-swatch').hidden = !origin
  element('go-to-origin-swatch').style.background = origin ? starDisplayColor(origin, starColorMode).getStyle() : ''
  const alwaysShowOrigin = element<HTMLButtonElement>('always-show-origin')
  alwaysShowOrigin.disabled = sceneBusy
  alwaysShowOrigin.setAttribute('aria-pressed', String(originAlwaysVisible))
  // Keep the expansion reachable by keyboard when the selected object is already the origin.
  element('origin-controls').tabIndex = setOrigin.disabled && !goToOrigin.disabled ? 0 : -1
}

function updateObserverControl(): void {
  const button = element<HTMLButtonElement>('observer-view')
  const selected = starById(selectedId)
  const origin = starById(referenceId)
  const observer = starById(observerViewAnchorId)
  // Piloting a ship and observing from an object both own the camera.
  const piloting = spaceship?.piloting === true
  button.disabled = sceneBusy || piloting || (!observerView && !selected)
  button.setAttribute('aria-pressed', String(observerView))
  button.setAttribute('aria-label', observerView ? 'Exit observer view' : selected ? `Observe from ${selected.name}` : 'Enter observer view')
  text('observer-view-tooltip', observerView ? 'Exit observer view' : 'Observe from')
  element('observer-view-target').hidden = observerView || !selected
  text('observer-view-target-name', selected?.name ?? '')
  element('observer-view-target-swatch').style.background = selected ? starDisplayColor(selected, starColorMode).getStyle() : ''
  const originButton = element<HTMLButtonElement>('observer-view-origin')
  const observingOrigin = observerView && observerViewAnchorId === referenceId
  originButton.disabled = sceneBusy || piloting || !origin || selectedId === referenceId
  originButton.setAttribute('aria-pressed', String(observingOrigin))
  originButton.setAttribute('aria-label', origin ? `Observe from origin ${origin.name}` : 'Observe from origin')
  text('observer-view-origin-name', origin?.name ?? 'set origin')
  element('observer-view-origin-swatch').hidden = !origin
  element('observer-view-origin-swatch').style.background = origin ? starDisplayColor(origin, starColorMode).getStyle() : ''
  element('observer-view-controls').tabIndex = button.disabled && !originButton.disabled ? 0 : -1
  if (observerCardShown !== observerView) {
    observerCardShown = observerView
    // Leaving observer view returns the cone time to now, so the next entry starts there.
    if (!observerView && observerConeHour !== null) {
      observerConeHour = null
      try { localStorage.removeItem('star-view-observer-cone-hour') } catch {}
    }
    viewer?.setVisibilityCone(visibilityConeView())
    if (observerView !== panelIsOpen('observer')) togglePanel('observer')
    else setActiveIndicator('observer-active', false)
  }
  const observerObject = element<HTMLButtonElement>('observer-object')
  observerObject.hidden = !observer
  observerObject.disabled = sceneBusy || !observer
  if (observer) {
    const color = starDisplayColor(observer, starColorMode).getStyle()
    text('observer-object-name', observer.name)
    observerObject.setAttribute('aria-label', `Select observing object ${observer.name}`)
    element('observer-object-swatch').style.background = color
    element('observer-panel').style.setProperty('--observer-star-color', color)
  }
  element('observer-naked-eye').setAttribute('aria-pressed', String(nakedEyeRestoreFilter !== null))
  renderObserverZoom()
  element('observer-cone').setAttribute('aria-pressed', String(observerConeVisible))
  element('observer-planets').setAttribute('aria-pressed', String(observerPlanetsVisible))
  element('observer-constellations').setAttribute('aria-pressed', String(observerConstellationsVisible))
  const latitudeButton = element<HTMLButtonElement>('observer-latitude')
  latitudeButton.textContent = latitudeLabel(observerLatitudeDegrees())
  latitudeButton.setAttribute('aria-label', `Latitude on Earth: ${latitudeButton.textContent}`)
  const coneTime = element<HTMLButtonElement>('observer-cone-time')
  coneTime.textContent = observerConeHourLabel(observerConeHour)
  coneTime.setAttribute('aria-label', `Visibility cone time: ${coneTime.textContent}`)
  const observerControlsDisabled = sceneBusy || !observerView
  for (const id of ['observer-latitude', 'observer-cone', 'observer-roll-counterclockwise', 'observer-roll-reset', 'observer-roll-clockwise']) {
    element<HTMLButtonElement>(id).disabled = observerControlsDisabled
  }
  // An active naked-eye view stays switchable, so its filter can always be restored.
  element<HTMLButtonElement>('observer-naked-eye').disabled = observerControlsDisabled && (sceneBusy || nakedEyeRestoreFilter === null)
  coneTime.disabled = observerControlsDisabled || !observerConeVisible
  for (const [button, popup] of [[latitudeButton, 'observer-latitude-popup'], [coneTime, 'observer-cone-time-popup']] as const) {
    if (button.disabled && element(popup).matches(':popover-open')) element(popup).hidePopover()
  }
  // The planets and the Moon are placed as seen from Earth, so only the Sun's sky shows them.
  element<HTMLButtonElement>('observer-planets').disabled = observerControlsDisabled || observerViewAnchorId !== 'sun'
  element<HTMLButtonElement>('observer-constellations').disabled = observerControlsDisabled || observerViewAnchorId !== 'sun'
  for (const id of cameraViewButtonIds) {
    element<HTMLButtonElement>(id).disabled = sceneBusy || observerView || piloting
  }
  // A ship, parked or piloted, owns the camera's motion.
  element<HTMLButtonElement>('rotation-toggle').disabled = sceneBusy || spaceship !== null
  renderAutoRotation()
}

function cardsHaveClearance(first: HTMLElement, second: HTMLElement, gap = 10): boolean {
  const firstBounds = first.getBoundingClientRect()
  const secondBounds = second.getBoundingClientRect()
  return firstBounds.right + gap <= secondBounds.left
    || secondBounds.right + gap <= firstBounds.left
    || firstBounds.bottom + gap <= secondBounds.top
    || secondBounds.bottom + gap <= firstBounds.top
}

function panelIsOpen(name: typeof panelNames[number]): boolean {
  if (name === 'observer') return !element('observer-panel').hidden
  return element<HTMLButtonElement>(`${name}-toggle`).getAttribute('aria-expanded') === 'true'
}

function setPanelOpen(name: typeof panelNames[number], open: boolean): void {
  if (name === 'filter' && !open) setFilterSaveIndicator(false)
  if (name === 'views' && !open) closeSavedViewContextMenu()
  if (name === 'objects' && !open) objectList.closeColumnFilter()
  if (name !== 'observer') element<HTMLButtonElement>(`${name}-toggle`).setAttribute('aria-expanded', String(open))
  element(`${name}-panel`).hidden = !open
  if (name === 'observer') setActiveIndicator('observer-active', observerView && !open)
  if (name === 'insights') {
    // Both look out from an object, so one ends before the other starts.
    if (open && observerView) setObserverViewAnchor(null, false)
    if (open && !parallaxTool) void loadParallax()
    else syncParallax()
  }
  if (name === 'preferences' && open) updateBrowserDataSize()
  if (name === 'glossary' && open) {
    if (glossary) glossary.open()
    else void loadGlossaryPanel()
  }
  if ((name === 'constellations' || name === 'top-lists') && !open && explorePage?.panel === name) {
    explorePage = null
    syncRoute()
  }
  if (name === 'constellations') {
    if (!open) constellationBrowser?.close()
    else if (constellationBrowser) {
      constellationBrowser.open(pendingConstellation)
      pendingConstellation = undefined
    }
    else void loadConstellationsPanel()
  }
  if (name === 'top-lists' && open) {
    topListsMinimized = false
    syncTopListsIndicator()
    if (topLists) {
      topLists.open(pendingTopList)
      pendingTopList = undefined
    } else void loadTopListsPanel()
  }
  if (name === 'graphs' && open) {
    if (graphs) {
      graphs.open(pendingGraphSection)
      pendingGraphSection = undefined
    } else void loadGraphsPanel()
  }
  if (name === 'neighborhood' && open) {
    // Opening starts a neighborhood around the selection; an active one keeps its center.
    if (neighborhoodCenter) renderNeighborhood()
    else setNeighborhoodCenter(defaultNeighborhoodCenter())
  }
  if (name === 'tools' && open) {
    setLightMinimized(false)
    if (activeTool === 'telescope') openTelescope()
    else if (activeTool === 'builder') void openStarBuilder()
    else if (activeTool === 'light') void openLightFronts()
    else if (!orbitTool) void loadOrbitTool()
    else {
      orbitTool.open(pendingOrbitPair)
      pendingOrbitPair = undefined
    }
  }
  if (name === 'tools' && !open) syncLightFronts()
  if (name === 'spaceship') {
    // Opening turns the camera into a ship; an existing one keeps its place.
    if (open && !spaceship) launchSpaceship()
    else renderSpaceship()
  }
  if (name === 'rotation') renderAutoRotation()
  if (name === 'demo') {
    // Opening starts the demo; a running one keeps going.
    if (open && !demoTour) void startDemo()
    else renderDemo()
  }
}

const toolBodies = { orbit: 'tools-body', telescope: 'tools-telescope-body', builder: 'tools-builder-body', light: 'tools-light-body' } as const

/** Loads a tool's code into its part of the Tools card; undefined if it failed or another tool took its place. */
async function loadTool<T>(tool: typeof activeTool, label: string, load: () => Promise<T>, retry: () => Promise<void>): Promise<T | undefined> {
  const body = element(toolBodies[tool])
  const result = await streamWhenLoaded(body, loadWithRecovery(body, load, {
    label, silent: true, retry: () => { void retry() },
    isCurrent: () => !events.signal.aborted && panelIsOpen('tools') && activeTool === tool,
    focusTarget: element('tools-close'), onChange: syncPanelLayout,
  }))
  return result?.value
}

/** Shows one tool in the Tools card, which all of them share. */
function showTool(tool: typeof activeTool): void {
  activeTool = tool
  const titles = { orbit: 'Binary star orbit', telescope: 'Telescope and eyepiece', builder: 'Star builder', light: 'Light fronts' }
  const resets = { orbit: 'Reset the orbit', telescope: 'Reset the telescope', builder: 'Reset the star', light: 'Reset the light front' }
  element('tools-panel').dataset.tool = tool
  element('tools-heading').textContent = titles[tool]
  element('tools-reset').setAttribute('aria-label', resets[tool])
  for (const [name, id] of Object.entries(toolBodies)) element(id).hidden = name !== tool
  // Light fronts stay open over the map anyway, so they offer to minimize the card instead of locking it.
  element('tools-lock').hidden = tool === 'light'
  element('tools-minimize').hidden = tool !== 'light'
  if (tool !== 'light') setLightMinimized(false)
  syncLightFronts()
}

function lightFrontsOpen(): boolean {
  return panelIsOpen('tools') && activeTool === 'light'
}

function setLightMinimized(minimized: boolean): void {
  lightMinimized = minimized
  setActiveIndicator('light-active', minimized)
}

/** Light fronts follow the selection, and show on the map while their card is open or minimized. */
function syncLightFronts(): void {
  lightFronts?.sync((lightFrontsOpen() || lightMinimized) && !sceneBusy ? viewer : undefined, starById(selectedId))
}

/** The front stays in place while the Sun and the stars move through the Galaxy. */
function mapMotionFrame(): MotionFrame {
  return lightMovesStars ? 'galactic' : motionFrame
}

function applyMotionFrame(): void {
  viewer?.setMotionFrame(mapMotionFrame())
}

function moveStarsWithLight(years: number | null, playing: boolean): void {
  if (years === null && !lightMovesStars) return
  lightMovesStars = years !== null
  applyMotionFrame()
  const paused = lightPlaying && !playing
  lightPlaying = playing
  if (simulationYears !== (years ?? 0)) {
    setSimulationYears(years ?? 0)
    setSimulationPlaying(false)
  } else if (paused && neighborhoodCenter) applyNeighborhood()
  viewer?.setSimulationPlaying(simulationPlaying || playing)
}

async function openLightFronts(): Promise<void> {
  // The front sets the stars' year, or passes them where they are today.
  if (!lightMovesStars) {
    if (simulationYears !== 0) setSimulationYears(0)
    setSimulationPlaying(false)
  }
  if (lightFronts) return syncLightFronts()
  const loaded = await loadTool('light', 'Light fronts', () => Promise.all([import('./light-fronts'), loadNebulae()]), openLightFronts)
  if (!loaded || lightFronts) return
  const [module, remnants] = loaded
  lightFronts = module.initializeLightFronts(element(toolBodies.light), events.signal, {
    remnants, stars: () => stars, unit: () => distanceUnit, moveStars: moveStarsWithLight,
    // Stars come from the map; only a remnant may need loading.
    select: ({ id }) => { void selectTopListObject({ catalog: nebulaOverlayManifest.id, id, designation: null }) },
    takeCamera() {
      stopDemo()
      if (observerView) setObserverViewAnchor(null, false)
      if (spaceship?.piloting) setSpaceshipPiloting(false)
    },
  })
  syncPanelLayout()
  syncLightFronts()
}

async function openStarBuilder(): Promise<void> {
  if (starBuilder) return starBuilder.open()
  const module = await loadTool('builder', 'Star builder', () => import('./star-builder'), openStarBuilder)
  if (!module || starBuilder) return
  starBuilder = module.initializeStarBuilder(element(toolBodies.builder), events.signal, {
    selected: () => starById(selectedId),
    catalog: () => stars,
    openGraph: () => openGlossaryTool('graph:hr-diagram'),
  })
  syncPanelLayout()
}

function openTelescopeTool(): void {
  showTool('telescope')
  if (!panelIsOpen('tools')) return togglePanel('tools')
  openTelescope()
  syncPanelLayout()
}

function openTelescope(): void {
  if (telescopeTool) telescopeTool.open()
  else void loadTelescopeTool()
}

async function loadTelescopeTool(): Promise<void> {
  const module = await loadTool('telescope', 'the telescope tool', () => import('./telescope-tool'), loadTelescopeTool)
  if (!module || telescopeTool) return
  telescopeTool = module.initializeTelescopeTool(element(toolBodies.telescope), events.signal, {
    selectedObject: () => starById(selectedId),
    // The landmark catalogs cover the whole sky; the map's own stars add the neighborhood it shows.
    skyStars: () => telescopeStars ??= Promise.all(catalogs.filter(({ manifest }) => ADDITIVE_CATALOG_IDS.includes(manifest.id)).map((catalog) => catalog.load()))
      .then((loaded) => [stars, ...loaded].reduce((merged, catalog) => mergeCatalogStars(merged, catalog)),
        (error: unknown) => { telescopeStars = undefined; throw error }),
    colorMode: () => starColorMode,
  })
  syncPanelLayout()
}

/** Opens the binary star orbit tool, replaying a catalog pair when one is given. */
function openOrbitTool(pair?: BinaryPair): void {
  const switched = activeTool !== 'orbit'
  showTool('orbit')
  // Opening the card, or a module still loading, takes the pair from here.
  pendingOrbitPair = pair
  if (!panelIsOpen('tools')) togglePanel('tools')
  else if (orbitTool) {
    orbitTool.open(pair)
    pendingOrbitPair = undefined
  } else if (switched) void loadOrbitTool()
  if (switched) syncPanelLayout()
}

async function loadOrbitTool(): Promise<void> {
  const module = await loadTool('orbit', 'the orbit tool', () => import('./orbit-tool'), loadOrbitTool)
  if (!module || orbitTool) return
  const findSystem = (systems: ReadonlyMap<string, StarSystem>, id: string) => {
    for (const system of systems.values()) if (system.id === id) return system
  }
  orbitTool = module.initializeOrbitTool(element(toolBodies.orbit), events.signal, {
    systemById: (id) => findSystem(starSystems, id),
    // Every notable pair of the tool is in the nearest-1000 catalog, which loads only when the map lacks one.
    catalogSystemById: async (id) => findSystem(await (orbitToolSystems ??= catalogs.find((catalog) => catalog.manifest.id === 'nearest-1000')!.load()
      .then(indexStarSystems, (error: unknown) => { orbitToolSystems = undefined; throw error })), id),
    colorMode: () => starColorMode,
    selected: () => selectedId === null ? {} : { star: starById(selectedId), system: starSystems.get(selectedId) },
  })
  orbitTool.open(pendingOrbitPair)
  pendingOrbitPair = undefined
  syncPanelLayout()
}

/** Closes the open Insights or Tools menu; the Explore icons it holds open retract too, unless the visitor is still among them. */
function closeExploreMenu(restoreFocus = false, keepExplore = false): void {
  const name = openExploreMenuName()
  if (!name) return
  element(`${name}-menu`).hidden = true
  element(`${name}-toggle`).removeAttribute('data-menu-source')
  const explore = element('discover-toggle').parentElement!
  explore.removeAttribute('data-menu-open')
  if (!keepExplore) explore.setAttribute('data-dismissed', '')
  if (restoreFocus) focusToolbarButton('discover-toggle')
}

function openExploreMenuName(): typeof exploreMenuNames[number] | undefined {
  return exploreMenuNames.find((name) => !element(`${name}-menu`).hidden)
}

/** The Insights and Tools buttons list their entries in a menu that leaves the Explore icons uncovered. */
function toggleExploreMenu(name: typeof exploreMenuNames[number]): void {
  const menu = element(`${name}-menu`), toggle = element(`${name}-toggle`), opening = menu.hidden
  closeExploreMenu(false, true)
  if (!opening) return
  const anchor = toggle.getBoundingClientRect()
  // The Explore icons stay out while the menu is open, so another Explore card is one click away.
  element('discover-toggle').parentElement!.setAttribute('data-menu-open', '')
  toggle.setAttribute('data-menu-source', '')
  menu.style.left = '0px'
  menu.style.top = '0px'
  menu.hidden = false
  const bounds = menu.getBoundingClientRect()
  // The menu overlaps a corner of its button, so it visibly comes from it: hanging down and to the left where there is room.
  const OVERLAP = 12
  const toLeft = anchor.left + OVERLAP - bounds.width >= 8
  const down = anchor.bottom - OVERLAP + bounds.height <= window.innerHeight - 8
  const left = toLeft ? anchor.left + OVERLAP - bounds.width : anchor.right - OVERLAP
  const top = down ? anchor.bottom - OVERLAP : anchor.top + OVERLAP - bounds.height
  menu.style.left = `${Math.max(8, Math.min(left, window.innerWidth - bounds.width - 8))}px`
  menu.style.top = `${Math.max(8, Math.min(top, window.innerHeight - bounds.height - 8))}px`
  menu.querySelector<HTMLButtonElement>('[role="menuitem"]')!.focus({ preventScroll: true })
}

/** Opens what a glossary or Info article links to: a tool, an Explore card, or one graph, paint setting, wavelength band or top list in its card. */
function openGlossaryTool(tool: GlossaryTool): void {
  const [kind, id] = tool.split(':') as [string, string | undefined]
  if (kind === 'orbit') return openOrbitTool()
  if (kind === 'telescope') return openTelescopeTool()
  if (kind === 'graph' || kind === 'list') {
    const name = kind === 'graph' ? 'graphs' : 'top-lists'
    // Opening the card, or a module still loading, takes the graph or list from here.
    if (kind === 'graph') pendingGraphSection = id
    else pendingTopList = id
    if (!panelIsOpen(name)) togglePanel(name)
    else if (kind === 'graph' && graphs) {
      graphs.open(id)
      pendingGraphSection = undefined
    } else if (kind === 'list' && topLists) {
      topLists.open(id)
      pendingTopList = undefined
    }
    uncoverPanel(name)
    return
  }
  const name = kind === 'paint' ? 'paint' : kind === 'band' ? 'wavelength' : kind as 'motion' | 'constellations' | 'neighborhood' | 'wavelength'
  if (!panelIsOpen(name)) togglePanel(name)
  uncoverPanel(name)
  if (kind === 'band') setWavelengthBand(id as WavelengthBandId)
  if (kind !== 'paint') return
  // The setting opens and turns on through its own buttons, as if clicked.
  const setting = element('paint-settings').querySelector<HTMLElement>(`[data-paint-setting="${id}"]`)!
  const expand = setting.querySelector<HTMLButtonElement>('.paint-setting-expand')!
  if (expand.getAttribute('aria-expanded') !== 'true') expand.click()
  const toggle = setting.querySelector<HTMLButtonElement>('.paint-setting-toggle')!
  if (toggle.getAttribute('aria-pressed') !== 'true') toggle.click()
  setting.scrollIntoView({ block: 'nearest' })
}

async function loadGlossaryPanel(): Promise<void> {
  const result = await loadWithRecovery(element('glossary-panel').querySelector<HTMLElement>('.glossary-body')!,
    () => import('./glossary'), {
      label: 'Glossary', retry: () => { void loadGlossaryPanel() },
      isCurrent: () => !events.signal.aborted && panelIsOpen('glossary'),
      focusTarget: element('glossary-close'), onChange: syncPanelLayout,
    })
  if (!result || glossary) return
  glossary = result.value.initializeGlossary(events.signal, openGlossaryTool)
  if (pendingGlossaryTerm) glossary.show(pendingGlossaryTerm)
  pendingGlossaryTerm = undefined
}

/** A detail card can cover a panel, so what a link opens there would be out of sight. */
function uncoverPanel(panelName: (typeof panelNames)[number]): void {
  const panel = element(`${panelName}-panel`)
  for (const name of detailCardNames) {
    const card = element(`${name}-card`)
    if (!card.hidden && !cardsHaveClearance(card, panel)) detailCardClosers[name]()
  }
  syncPanelLayout()
}

function openGlossaryTerm(id: string): void {
  if (!panelIsOpen('glossary')) togglePanel('glossary')
  uncoverPanel('glossary')
  if (glossary) glossary.show(id)
  else pendingGlossaryTerm = id
}

/** Opens a constellation beside the observer card, kept open with the view centered left of it. */
function showConstellationBesideObserver(name: string): void {
  if (!lockedPanels.has('constellations')) togglePanelLock('constellations')
  openConstellation(name)
  // Touching the sky may have closed an unlocked observer card.
  if (observerView && !panelIsOpen('observer')) {
    setPanelOpen('observer', true)
    syncPanelLayout()
  }
}

/**
 * Observes from the Sun with the constellations drawn, facing this one at the deepest zoom that shows all of it.
 * From Explore, the Constellations card stays open beside the observer card.
 */
async function showConstellationFromEarth(name: string, beside: boolean): Promise<void> {
  const chart = await loadConstellationByName(name)
  if (!chart || !viewer || sceneBusy || spaceship?.piloting) return
  if (beside) showConstellationBesideObserver(name)
  if (!observerConstellationsVisible) {
    observerConstellationsVisible = true
    storeLayout('observer-constellations', 'true')
    applyObserverConstellations()
  }
  if (!observerView || observerViewAnchorId !== 'sun') setObserverViewAnchor('sun')
  if (!observerView) return
  const center = skyGridDirection('equatorial', chart.center.ra_deg, chart.center.dec_deg)
  const radius = Math.max(...chart.boundaries.flatMap(({ points }) => points.map(({ ra_deg, dec_deg }) => center.angleTo(skyGridDirection('equatorial', ra_deg, dec_deg)))))
  const fits = (zoom: number) => 2.3 * radius <= 2 * Math.atan(Math.tan(CAMERA_FOV_DEG * Math.PI / 360) / zoom)
  // Standing on Earth keeps the level horizon.
  viewer.faceObserver(center, null, 1)
  setObserverZoom(Object.values(OBSERVER_ZOOMS).findLast(fits) ?? 1)
}
element('discover-constellation-sky').addEventListener('click', () => { if (shownConstellation) void showConstellationFromEarth(shownConstellation, true) }, { signal: events.signal })
// The small card stays open beside the sky it shows.
element('constellation-sky').addEventListener('click', () => {
  const name = sideDetailStar(constellationStarId)?.constellation
  if (!name) return
  lockedDetailCards.add('constellation')
  element('constellation-lock').setAttribute('aria-pressed', 'true')
  syncViewCenterInset()
  void showConstellationFromEarth(name, false)
}, { signal: events.signal })

function openConstellation(name: string): void {
  // Opening the card, or its module still loading, takes the constellation from here.
  pendingConstellation = name
  if (!panelIsOpen('constellations')) togglePanel('constellations')
  else if (constellationBrowser) {
    constellationBrowser.open(name)
    pendingConstellation = undefined
  }
  uncoverPanel('constellations')
}

async function loadConstellationsPanel(): Promise<void> {
  const body = element('constellations-panel').querySelector<HTMLElement>('.glossary-body')!
  // The panel frame shows at once; its content streams in once loaded, without a loading message.
  const result = await streamWhenLoaded(body, loadWithRecovery(body, () => import('./constellation-browser'), {
    label: 'Constellations', silent: true, retry: () => { void loadConstellationsPanel() },
    isCurrent: () => !events.signal.aborted && panelIsOpen('constellations'),
    focusTarget: element('constellations-close'), onChange: syncPanelLayout,
  }))
  if (!result || constellationBrowser) return
  const routedName = routedExplorePage?.kind === 'constellations' ? [...constellationCharts.keys()].find((name) => constellationSlug(name) === routedExplorePage.id) : undefined
  constellationBrowser = result.value.initializeConstellationBrowser(events.signal,
    () => ({ objects: stars, colorMode: starColorMode, starLook: { style: starStyle, brightness: starBrightness }, distanceUnit, onSelect: (object) => { void selectConstellationStar(object) },
      loadObjects: loadAllObjects, onSelectListed: (object) => { void selectListedObject(object) }, infoLinks: infoLinks(null), onShow: (name) => {
        shownConstellation = name
        showExplorePage('constellations', explorePath('constellations', constellationSlug(name)), constellationPageTitle(name))
      } }),
    routedName ?? starById(selectedId)?.constellation ?? undefined)
  constellationBrowser.open(pendingConstellation)
  pendingConstellation = undefined
}

async function loadTopListsPanel(): Promise<void> {
  const result = await loadWithRecovery(element('top-lists-panel').querySelector<HTMLElement>('.glossary-body')!,
    () => import('./top-lists'), {
      label: 'Top lists', retry: () => { void loadTopListsPanel() },
      isCurrent: () => !events.signal.aborted && panelIsOpen('top-lists'),
      focusTarget: element('top-lists-close'), onChange: syncPanelLayout,
    })
  if (!result || topLists) return
  topLists = result.value.initializeTopLists(events.signal, () => ({ distanceUnit,
    // The card stays open beside the object picked from it.
    onSelect: (object) => {
      if (!lockedPanels.has('top-lists')) togglePanelLock('top-lists')
      void selectTopListObject(object)
    },
    isSelected: (object) => {
      if (starIndex.has(object.id)) return object.id === selectedId
      const star = starById(selectedId)
      const hip = object.designation === null ? null : hipNumber(object.designation)
      return !!star && hip !== null && objectHipNumbers(star).includes(hip)
    },
    onFilter: (hide, ring) => { void setTopListFilter(hide, ring) },
    onShow: (id, title) => showExplorePage('top-lists', explorePath('lists', id), title) }))
  topLists.open(pendingTopList ?? (routedExplorePage?.kind === 'lists' ? routedExplorePage.id : undefined))
  pendingTopList = undefined
}

async function loadGraphsPanel(): Promise<void> {
  const body = element('graphs-panel').querySelector<HTMLElement>('.glossary-body')!
  // The panel frame shows at once; its content streams in once loaded, without a loading message.
  const result = await streamWhenLoaded(body, loadWithRecovery(body, loadGraphs, {
    label: 'Graphs', silent: true, retry: () => { void loadGraphsPanel() },
    isCurrent: () => !events.signal.aborted && panelIsOpen('graphs'),
    focusTarget: element('graphs-close'), onChange: syncPanelLayout,
  }))
  if (!result) return
  initializeGraphs(result.value).open(pendingGraphSection)
  pendingGraphSection = undefined
}

async function loadGraphs() {
  // Graphs uses every object overlay, even when the map has no visible objects of that type.
  const [module, overlays] = await Promise.all([import('./graphs'), Promise.all(objectOverlays.map(({ load }) => load()))])
  return { module, overlayObjects: overlays.flat() }
}

function initializeGraphs({ module, overlayObjects }: Awaited<ReturnType<typeof loadGraphs>>): NonNullable<typeof graphs> {
  if (graphs) return graphs
  type Items = ReturnType<ObjectList['mapItems']>
  let unfiltered: { mapItems: Items; items: Items; systems: ReadonlyMap<string, StarSystem> } | undefined
  graphs = module.initializeGraphs(events.signal, () => {
    const sun = starById('sun'), reference = starById(referenceId)
    const options = { onFilter: setGraphFilter, onShowOrbits: showGraphOrbits, sun, reference, referenceName: reference?.name ?? 'Sun', distanceUnit, colorMode: starColorMode,
      lock: () => { if (!lockedPanels.has('graphs')) togglePanelLock('graphs') } }
    if (graphsExcludeFiltered.getAttribute('aria-pressed') === 'true') {
      return { ...options, items: objectList.mapItems(baseMapFilter()), systems: starSystems }
    }
    const mapItems = objectList.mapItems(null)
    if (unfiltered?.mapItems !== mapItems) {
      const missing = overlayObjects.filter((star) => !starIndex.has(star.id))
      const items = missing.length && reference ? [...mapItems, ...missing.map((star) => ({ star, distancePc: sunRelativeMetrics(star, reference).distancePc }))] : mapItems
      const systems = missing.some(isCompactObject) ? indexStarSystems(items.map(({ star }) => star)) : starSystems
      unfiltered = { mapItems, items, systems }
    }
    return { ...options, items: unfiltered.items, systems: unfiltered.systems }
  })
  if (cameraOrientation) graphs.turn(cameraOrientation)
  return graphs
}

const overlayLoaders: ReadonlyMap<string, () => Promise<Star[]>> = new Map([
  [compactOverlayManifest.id, loadCompactRemnants], [nebulaOverlayManifest.id, loadNebulae], [molecularCloudOverlayManifest.id, loadMolecularClouds],
  [bubbleOverlayManifest.id, loadBubbles], [galaxyOverlayManifest.id, loadGalaxies], [starClusterOverlayManifest.id, loadStarClusters],
])

function loadObjectCatalog(id: string): Promise<Star[]> {
  return overlayLoaders.get(id)?.() ?? catalogs.find(({ manifest }) => manifest.id === id)!.load()
}

// Boltzmann constant: 1 keV of thermal energy corresponds to 11.6 million kelvin.
const KELVIN_PER_KEV = 1.160452e7

/** The loaded record of a listed object, also when another catalog holds it under its HIP number. */
function loadedTopListStar(object: Pick<import('./top-lists').TopListObject, 'id' | 'designation'>): Star | undefined {
  const hip = object.designation === null ? null : hipNumber(object.designation)
  return starById(object.id) ?? (hip === null ? undefined : stars.find((star) => objectHipNumbers(star).includes(hip)))
}

/** Limits the map and the Objects list to the `hide` objects of a top list and circles the `ring` ones, unless empty, adding those the loaded catalogs leave out. */
async function setTopListFilter(hide: readonly import('./top-lists').TopListObject[], ring: typeof hide): Promise<void> {
  const request = ++topListFilterRequest
  const ids = new Map<typeof hide[number], string>(), added = new Map<string, Star[]>()
  const missing = [...new Set([...hide, ...ring])].filter((object) => {
    const loaded = loadedTopListStar(object)
    if (loaded) ids.set(object, loaded.id)
    // An object this filter added earlier stays added.
    const kept = loaded && topListSystems.get(loaded.id)
    if (kept) added.set(loaded.id, kept)
    return !loaded
  })
  await Promise.all([...new Set(missing.map((object) => object.catalog))].map(async (catalog) => {
    const records = new Map((await loadObjectCatalog(catalog).catch(() => [])).map((star) => [star.id, star]))
    for (const object of missing.filter((candidate) => candidate.catalog === catalog)) {
      const record = records.get(object.id)
      if (!record) continue
      ids.set(object, record.id)
      added.set(record.id, completeCompanionRecords([record], records))
    }
  }))
  if (request !== topListFilterRequest) return
  const reload = added.size !== topListSystems.size || [...added.keys()].some((id) => !topListSystems.has(id))
  // A selected or otherwise used object outlives its list, released like a chart selection.
  for (const [id, system] of topListSystems) if (!added.has(id) && systemInUse(system)) constellationSelectedSystems.set(id, system)
  topListSystems.clear()
  for (const [id, system] of added) topListSystems.set(id, system)
  const listed = (objects: typeof hide) => {
    if (!objects.length) return null
    const listedIds = new Set(objects.map((object) => ids.get(object)))
    return (star: Star) => listedIds.has(star.id)
  }
  topListFilter = listed(hide)
  topListRings = listed(ring)
  if (reload) await switchCatalog(activeCatalogId, true)
  if (request !== topListFilterRequest) return
  viewer?.setObjectPredicate(mapObjectPredicate())
  viewer?.setObjectRings(topListRings)
  syncTopListsIndicator()
  updateObjectListFilter()
}

/** One indicator restores a minimized Top lists card and shows that its filter is on. */
function syncTopListsIndicator(): void {
  const label = topListFilter ? 'Top list filter active' : topListRings ? 'Top list circles active' : 'Top lists minimized'
  const indicator = element('top-lists-active')
  indicator.setAttribute('aria-label', label)
  indicator.querySelector('.tooltip')!.textContent = label
  setActiveIndicator('top-lists-active', topListsMinimized || topListFilter !== null || topListRings !== null)
}

/** Every object of every catalog and overlay, also those the filter leaves out. */
async function loadAllObjects(): Promise<Star[]> {
  const largest = sliderCatalogs.at(-1)!.manifest.id
  const [nearest, ...layers] = await Promise.all([largest, ...ADDITIVE_CATALOG_IDS].map(loadObjectCatalog))
  const overlays = await Promise.all([...overlayLoaders.values()].map((load) => load()))
  return [...mergedCatalogLayers(largest, nearest!, ...layers), ...overlays.flat()]
}

/** Selects an object of loadAllObjects, adding it to the map when the loaded catalogs leave it out. */
async function selectListedObject(object: Star): Promise<void> {
  const [hip] = objectHipNumbers(object)
  const loaded = loadedTopListStar({ id: object.id, designation: hip === undefined ? null : `HIP ${hip}` })
  await (loaded ? selectConstellationStar(loaded) : selectConstellationStar(object, new Map((await loadAllObjects()).map((star) => [star.id, star]))))
}

/** Prefer the loaded record of a merged identity; otherwise add the listed catalog record. */
async function selectTopListObject(object: import('./top-lists').TopListObject): Promise<void> {
  const loaded = loadedTopListStar(object)
  if (loaded) await selectConstellationStar(loaded)
  else {
    const payload = await loadObjectCatalog(object.catalog)
    const record = payload.find((star) => star.id === object.id)
    if (!record) return
    await selectConstellationStar(record, new Map(payload.map((star) => [star.id, star])))
  }
  // A planet entry opens that planet's card on its selected host.
  if (object.planet && selectedId) await openHostPlanet(selectedId, object.planet)
}

function syncPanelLayout(): void {
  const dock = element('control-dock')
  const motionOpen = panelIsOpen('motion')
  // A card under Info keeps sizing the dock.
  const dockPanel = panelNames.find((name) => name !== 'views' && name !== 'motion' && name !== 'info' && panelIsOpen(name))
    ?? (panelIsOpen('info') ? 'info' : undefined)
  if (dockPanel) dock.dataset.open = dockPanel
  else if (motionOpen) dock.dataset.open = 'motion'
  else delete dock.dataset.open
  if (motionOpen) dock.dataset.motionOpen = ''
  else delete dock.dataset.motionOpen
  // The observer card stays at the bottom; a card open beside it ends above it.
  const observerPanel = element('observer-panel')
  const observerBeside = !observerPanel.hidden && dockPanel !== undefined && dockPanel !== 'observer'
  dock.toggleAttribute('data-observer-open', observerBeside)
  if (observerBeside) dock.style.setProperty('--observer-panel-clearance', `${observerPanel.offsetHeight + 10}px`)
  syncSelectedObjectLayout()
  syncObjectTypeLayout()
  syncVisibilityObserverLayout()
  syncViewCenterInset()
}

// The view centers between the locked card and the selected object card, counting half of the latter:
// it covers only the top of the view, so a full share pushes the center visibly right.
// A locked small constellation card on the left moves the center right of it instead.
// On phones, the view centers above the locked card instead.
function syncViewCenterInset(): void {
  const scene = element('scene').getBoundingClientRect()
  const name = parallaxOpen() ? 'insights' : lightFrontsOpen() ? 'tools' : viewCenteringPanels.find((candidate) => lockedPanels.has(candidate) && panelIsOpen(candidate))
  const constellationCard = element('constellation-card')
  if (!name && wideLayout.matches && !touchFirstInput.matches && lockedDetailCards.has('constellation') && !constellationCard.hidden) {
    viewer?.setViewCenterInset(-Math.max(0, constellationCard.getBoundingClientRect().right - scene.left))
    return
  }
  if (!wideLayout.matches) {
    viewer?.setViewCenterInset(0, name ? Math.max(0, scene.bottom - element(`${name}-panel`).getBoundingClientRect().top) : 0)
    return
  }
  const selectedCard = element('selected-object-card')
  const left = selectedCard.hidden ? 0 : Math.max(0, selectedCard.getBoundingClientRect().right - scene.left) / 2
  const inset = name && !touchFirstInput.matches
    ? scene.right - element(`${name}-panel`).getBoundingClientRect().left - left : 0
  viewer?.setViewCenterInset(Math.max(0, inset))
}

function closeOtherDetailCards(keep: DetailCardName): void {
  for (const name of detailCardNames) if (name !== keep) detailCardClosers[name]()
}

let nebulaCard: ReturnType<typeof import('./nebula-card').createNebulaCard> | undefined
// The selection panel's cloud model, reused when the card opens.
let selectedCloudModel: { star: Star; model: CloudExtent | undefined } | undefined

function closeNebulaCard(restoreFocus = false): void {
  const card = element('nebula-card')
  if (card.hidden) return
  card.hidden = true
  nebulaCard?.dispose()
  nebulaCard = undefined
  element('nebula-toggle').setAttribute('aria-expanded', 'false')
  if (restoreFocus) element('nebula-toggle').focus()
}

/** The nebula whose simulated gas draws a dark cloud such as the Horsehead, once its catalog is loaded. */
const hostNebula = (star: Star) => starById(star.dark_nebula?.host_nebula?.id ?? null)

function showNebulaModel(star: Star, cloudModel: CloudExtent | undefined): void {
  const host = hostNebula(star)
  nebulaCard?.show(host ?? star, distanceUnit, cloudModel, host && star)
}

async function toggleNebulaCard(): Promise<void> {
  const card = element('nebula-card')
  if (!card.hidden) return closeNebulaCard(true)
  if (element('nebula-row').hidden) return
  closeOtherDetailCards('nebula')
  card.hidden = false
  element('nebula-toggle').setAttribute('aria-expanded', 'true')
  // Only radio and gamma rays use measured fluxes for nebula exposure.
  const result = await loadCardFeature('nebula', 'nebula model',
    () => Promise.all([import('./nebula-card'), loadWavelengthBandData('radio'), loadWavelengthBandData('gamma')]))
  const star = starById(selectedId)
  if (!result || card.hidden || !star || nebulaCard) return
  nebulaCard = result.value[0].createNebulaCard(card, () => stars, loadObjectCatalog)
  nebulaCard.setPowerSaving(powerSavingMode)
  nebulaCard.setColorMode(starColorMode)
  showNebulaModel(star, selectedCloudModel?.star === star ? selectedCloudModel.model : cloudExtent(star, starById))
  card.querySelector('.card-scroll-content')!.scrollTop = 0
  element('nebula-close').focus({ preventScroll: true })
}

function closeObjectTypeCard(restoreFocus = false): void {
  objectTypeRenderRequest++
  const card = element('object-type-card')
  if (card.hidden) return
  card.hidden = true
  element('object-type-toggle').setAttribute('aria-expanded', 'false')
  if (restoreFocus) element('object-type-toggle').focus()
}

function closeMetallicityCard(restoreFocus = false): void {
  const card = element('metallicity-card')
  if (card.hidden) return
  card.hidden = true
  element('metallicity-toggle').setAttribute('aria-expanded', 'false')
  if (restoreFocus) specToggle('metallicity').focus()
}

function closeRadiusCard(restoreFocus = false): void {
  const card = element('radius-card')
  if (card.hidden) return
  card.hidden = true
  radiusModules?.comparison.releaseRadiusComparisonTextures()
  element('radius-toggle').setAttribute('aria-expanded', 'false')
  if (restoreFocus) element('radius-toggle').focus()
}

function closeMassCard(restoreFocus = false): void {
  const card = element('mass-card')
  if (card.hidden) return
  card.hidden = true
  element('mass-toggle').setAttribute('aria-expanded', 'false')
  if (restoreFocus) element('mass-toggle').focus()
}

function closeTemperatureCard(restoreFocus = false): void {
  const card = element('temperature-card')
  if (card.hidden) return
  card.hidden = true
  element('temperature-toggle').setAttribute('aria-expanded', 'false')
  if (restoreFocus) element('temperature-toggle').focus()
}

function closeLuminosityCard(restoreFocus = false): void {
  const card = element('luminosity-card')
  if (card.hidden) return
  card.hidden = true
  element('luminosity-toggle').setAttribute('aria-expanded', 'false')
  if (restoreFocus) element('luminosity-toggle').focus()
}

/** The Specs button that opens a card: star clusters and galaxies have rows of their own. */
function specToggle(metric: 'magnitude' | 'metallicity'): HTMLButtonElement {
  const star = starById(selectedId)
  return element(`${star?.cluster ? 'cluster-' : star?.galaxy ? 'galaxy-' : ''}${metric}-toggle`)
}

function closeMagnitudeCard(restoreFocus = false): void {
  magnitudeRenderRequest++
  const card = element('magnitude-card')
  if (card.hidden) return
  card.hidden = true
  element('magnitude-toggle').setAttribute('aria-expanded', 'false')
  if (restoreFocus) specToggle('magnitude').focus()
}

let constellationMagnified = false
let constellationEquatorialGrid = false
let constellationOpenRequest = 0
let constellationCardModule: typeof import('./constellation-card') | undefined
let activeConstellationChart: ConstellationChart | null = null
let constellationStarId: string | undefined
let objectTypeStarId: string | undefined

function sideDetailStar(id: string | undefined): Star | undefined {
  const other = starComparison.other
  return other && other.id === id ? other : starById(selectedId)
}

/** Detail cards compare with the comparison star when one is active, otherwise with the map origin. */
function cardReferences(): { sun: Star; origin: Star; other: Star | undefined; reference: Star } {
  const sun = starById('sun')!
  const origin = starById(referenceId) ?? sun
  const other = starComparison.other
  return { sun, origin, other, reference: other ?? origin }
}

function closeConstellationCard(restoreFocus = false): void {
  constellationOpenRequest++
  const card = element('constellation-card')
  if (card.hidden) return
  card.hidden = true
  syncViewCenterInset()
  constellationCardModule?.resetConstellationView(card)
  element('constellation-toggle').setAttribute('aria-expanded', 'false')
  if (restoreFocus) element('constellation-toggle').focus()
}

function renderConstellationCard(star: Star): void {
  if (!constellationCardModule) return
  constellationStarId = star.id
  if (activeConstellationChart?.name !== star.constellation) {
    const request = ++constellationOpenRequest
    void loadCardFeature('constellation', 'constellation chart', () => loadConstellationChart(star),
      () => request === constellationOpenRequest && sideDetailStar(constellationStarId)?.id === star.id).then((result) => {
      if (!result?.value) return
      activeConstellationChart = result.value
      renderConstellationCard(star)
    })
    return
  }
  constellationCardModule.renderConstellationCard(element('constellation-card'), star, activeConstellationChart, {
    objects: stars, colorMode: starColorMode, starLook: { style: starStyle, brightness: starBrightness }, distanceUnit, magnified: constellationMagnified, equatorialGrid: constellationEquatorialGrid,
    onSelect: (object) => { void selectConstellationStar(object) },
    loadObjects: loadAllObjects, onSelectListed: (object) => { void selectListedObject(object) }, infoLinks: infoLinks(null),
  })
  syncObjectTypeLayout()
}

/** Redraws open constellation charts after a star look preference changes. */
function refreshConstellationCharts(): void {
  const target = sideDetailStar(constellationStarId)
  if (target && !element('constellation-card').hidden) renderConstellationCard(target)
  constellationBrowser?.refresh()
}

/** Companions complete from the loaded chart records unless the caller supplies its source payload. */
async function selectConstellationStar(object: Star, records?: ReadonlyMap<string, Star>): Promise<void> {
  const request = ++constellationSelectionRequest
  const existing = starById(object.id)
  if (!existing) {
    constellationSelectedSystems.set(object.id, records ? completeCompanionRecords([object], records) : completeCatalogCompanions([object]))
    await switchCatalog(activeCatalogId, true)
    if (request !== constellationSelectionRequest) return
  }
  selectStar(object.id)
}

async function toggleConstellationCard(other = false): Promise<void> {
  const star = other ? starComparison.other : starById(selectedId)
  if (!star || !constellationCardAvailable(star)) return
  if (!element('constellation-card').hidden && constellationStarId === star.id) {
    closeConstellationCard(true)
    return
  }
  constellationStarId = star.id
  const request = ++constellationOpenRequest
  closeOtherDetailCards('constellation')
  element('constellation-card').hidden = false
  element('constellation-toggle').setAttribute('aria-expanded', 'true')
  const result = await loadCardFeature('constellation', 'constellation chart',
    () => Promise.all([import('./constellation-card'), loadConstellationChart(star)]),
    () => request === constellationOpenRequest && sideDetailStar(constellationStarId)?.id === star.id)
  if (!result) return
  const [module, chart] = result.value
  if (!chart) return
  constellationCardModule = module
  activeConstellationChart = chart
  renderConstellationCard(star)
  element('constellation-card').querySelector<HTMLElement>('.card-scroll-content')!.scrollTop = 0
  element('constellation-close').focus({ preventScroll: true })
}

function closeSpectralCard(restoreFocus = false): void {
  spectralRenderRequest++
  const card = element('spectral-card')
  if (card.hidden) return
  card.hidden = true
  element('spectral-toggle').setAttribute('aria-expanded', 'false')
  if (restoreFocus) element('spectral-toggle').focus()
}

let spectralMagnitudeMode: HrMagnitudeMode | null = null
let spectralCatalogStars = false
// 'class' is the classification diagram: M-K for stars, cooling for white dwarfs.
let spectralDiagram: 'hr' | 'class' | 'kiel' = 'hr'

let spectralRenderRequest = 0
const spectralModules = new Map<'hr' | 'mk', typeof import('./hr-diagram') | typeof import('./mk-diagram')>()

async function renderSpectralCard(star: Star): Promise<void> {
  const request = ++spectralRenderRequest
  // White dwarfs have their own cooling diagram; brown dwarfs have no M-K luminosity class.
  const classDiagram = star.type === 'star' ? 'mk' : star.type === 'white_dwarf' ? 'wd' : null
  const diagram = spectralDiagram === 'class' && classDiagram ? classDiagram : spectralDiagram === 'kiel' ? 'kiel' : 'hr'
  // The Kiel diagram shares the H-R module's temperature axis.
  const moduleName = diagram === 'hr' || diagram === 'kiel' ? 'hr' : 'mk'
  let module = spectralModules.get(moduleName)
  if (!module) {
    const result = await loadCardFeature<typeof import('./hr-diagram') | typeof import('./mk-diagram')>('spectral', 'spectral diagram',
      () => moduleName === 'hr' ? import('./hr-diagram') : import('./mk-diagram'),
      () => request === spectralRenderRequest && selectedId === star.id)
    if (!result) return
    module = result.value
    spectralModules.set(moduleName, module)
  } else {
    clearLoadRecovery(element('spectral-card').querySelector<HTMLElement>('.card-scroll-content')!)
  }
  if (request !== spectralRenderRequest || element('spectral-card').hidden || selectedId !== star.id) return
  const { sun, origin, other } = cardReferences()
  const reference = other ?? spectralReference(origin, sun)
  element<HTMLButtonElement>('spectral-mk').disabled = !classDiagram
  element('spectral-mk').hidden = classDiagram === 'wd'
  element('spectral-wd').hidden = classDiagram !== 'wd'
  for (const shown of ['hr', 'mk', 'wd', 'kiel'] as const) {
    element(`spectral-${shown}`).setAttribute('aria-pressed', String(diagram === shown))
    element(`spectral-${shown}-content`).hidden = diagram !== shown
    element(`spectral-${shown}-method`).hidden = diagram !== shown
  }
  // H-R and Kiel share one catalog-stars choice.
  for (const toggle of ['spectral-catalog', 'spectral-kiel-catalog']) element(toggle).setAttribute('aria-pressed', String(spectralCatalogStars))
  if (diagram === 'kiel' && 'renderKielDiagram' in module) module.renderKielDiagram(element('spectral-card'), star, reference, spectralCatalogStars ? stars : null)
  else if ('renderHrDiagram' in module) {
    const { hrMagnitude, renderHrDiagram } = module
    const mode = spectralMagnitudeMode ?? (hrMagnitude(star, 'visual') === null && hrMagnitude(star, 'bolometric') !== null ? 'bolometric' : 'visual')
    renderHrDiagram(element('spectral-card'), star, reference, mode, spectralCatalogStars ? stars : null)
  } else if (diagram === 'wd') module.renderWhiteDwarfDiagram(element('spectral-card'), star, reference, stars)
  else module.renderMkDiagram(element('spectral-card'), star, reference)
  module.renderSpectralFeatures(element('spectral-card'), star, reference)
  syncObjectTypeLayout()
  positionCardHeaderTooltips(element('spectral-card'))
}

function toggleSpectralCard(): void {
  if (element<HTMLButtonElement>('spectral-toggle').disabled) return
  if (!element('spectral-card').hidden) {
    closeSpectralCard(true)
    return
  }
  const star = starById(selectedId)
  if (!star || !hrCardAvailable(star)) return
  closeOtherDetailCards('spectral')
  element('spectral-card').hidden = false
  element('spectral-toggle').setAttribute('aria-expanded', 'true')
  renderSpectralCard(star)
  element('spectral-card').querySelector<HTMLElement>('.card-scroll-content')!.scrollTop = 0
  element('spectral-close').focus({ preventScroll: true })
}

let pulsarRenderRequest = 0
let pulsarDiagramModule: typeof import('./pulsar-diagram') | undefined

function closePulsarCard(restoreFocus = false): void {
  pulsarRenderRequest++
  const card = element('pulsar-card')
  if (card.hidden) return
  card.hidden = true
  element('pulsar-toggle').setAttribute('aria-expanded', 'false')
  if (restoreFocus) element('pulsar-toggle').focus()
}

/** The diagram places the selection among every catalog pulsar, whatever the current filters show. */
async function renderPulsarCard(star: Star): Promise<void> {
  const request = ++pulsarRenderRequest
  const result = await loadCardFeature('pulsar', 'P–Ṗ diagram',
    () => Promise.all([pulsarDiagramModule ?? import('./pulsar-diagram'), loadCompactRemnants()]),
    () => request === pulsarRenderRequest && selectedId === star.id)
  if (!result || request !== pulsarRenderRequest || element('pulsar-card').hidden || selectedId !== star.id) return
  const [module, population] = result.value
  pulsarDiagramModule = module
  module.renderPulsarDiagram(element('pulsar-card'), star, cardReferences().other ?? null, population)
  syncObjectTypeLayout()
}

function togglePulsarCard(): void {
  if (element<HTMLButtonElement>('pulsar-toggle').disabled) return
  if (!element('pulsar-card').hidden) {
    closePulsarCard(true)
    return
  }
  const star = starById(selectedId)
  if (!star || !pulsarDiagramAvailable(star)) return
  closeOtherDetailCards('pulsar')
  element('pulsar-card').hidden = false
  element('pulsar-toggle').setAttribute('aria-expanded', 'true')
  void renderPulsarCard(star)
  element('pulsar-card').querySelector<HTMLElement>('.card-scroll-content')!.scrollTop = 0
  element('pulsar-close').focus({ preventScroll: true })
}

const pulsarDiagramAvailable = (star: Star) => star.type === 'pulsar' && (star.compact?.period_derivative ?? 0) > 0
  && (star.compact?.rotation_period_s ?? 0) > 0

let activePlanetId: string | null = null
let planetOpenRequest = 0
const planetSections = ['specs', 'info', 'moons'] as const

// Planet details, imagery and the globe renderer load only when a planet is opened.
type PlanetModules = {
  card: typeof import('./planet-card')
  properties: typeof import('./planet-properties')
  globe: typeof import('./planet-globe')
}
let planetModules: PlanetModules | undefined
async function loadPlanetModules(): Promise<PlanetModules> {
  if (planetModules) return planetModules
  const [card, properties, globe] = await Promise.all([import('./planet-card'), import('./planet-properties'), import('./planet-globe')])
  return planetModules = { card, properties, globe }
}

function enlargePlanetGlobe(enlarged: boolean): void {
  planetModules?.card.setGlobeEnlarged(element('planet-card'), enlarged)
  syncObjectTypeLayout()
}

function showPlanetSection(section: typeof planetSections[number]): void {
  planetModules?.card.setGlobeEnlarged(element('planet-card'), false)
  for (const candidate of planetSections) {
    element(`planet-${candidate}`).hidden = candidate !== section
    element(`planet-${candidate}-toggle`).setAttribute('aria-expanded', String(candidate === section))
  }
  void planetModules?.card.renderPlanetSection(element('planet-card'), section, infoLinks(null)).then(syncObjectTypeLayout)
  const globe = element('planet-card').querySelector<HTMLCanvasElement>(section === 'specs' ? '#planet-globe' : `#planet-${section} canvas`)
  if (globe) planetModules?.globe.resetPlanetGlobe(globe)
  element('planet-card').querySelector<HTMLElement>('.card-scroll-content')!.scrollTop = 0
  syncObjectTypeLayout()
}

function closePlanetCard(restoreFocus = false): void {
  planetOpenRequest++
  const card = element('planet-card')
  if (card.hidden) return
  card.hidden = true
  planetModules?.card.setGlobeEnlarged(card, false)
  planetModules?.card.releasePlanetCardGlobes(card)
  const system = element('object-system')
  highlightSystemPlanet(system, null)
  if (restoreFocus) {
    const button = system.querySelector<HTMLButtonElement>(`.planet-row[data-planet-id="${activePlanetId}"] button`)
    if (button && !system.hidden) button.focus({ preventScroll: true })
    else if (!element('selected-object-card').hidden) element('object-system-toggle').focus({ preventScroll: true })
  }
}

async function selectSystemPlanet(planetId: string): Promise<void> {
  const card = element('planet-card')
  if (!card.hidden && activePlanetId === planetId) {
    closePlanetCard(true)
    return
  }
  const request = ++planetOpenRequest
  const system = element('object-system')
  const hostId = selectedId
  const row = system.querySelector<HTMLElement>(`.planet-row[data-planet-id="${planetId}"]`)
  closeOtherDetailCards('planet')
  activePlanetId = planetId
  // The card opens at once under the row's name; its content streams in once the planet modules load.
  if (!planetModules) {
    element('planet-name').textContent = row?.querySelector('dt')?.textContent ?? ''
    element('planet-icon').style.setProperty('--planet-color', row?.querySelector<HTMLElement>('.star-swatch')?.style.backgroundColor ?? '')
  }
  card.hidden = false
  highlightSystemPlanet(system, planetId)
  syncObjectTypeLayout()
  const body = card.querySelector<HTMLElement>('.card-scroll-content')!
  const loading = loadWithRecovery(body, loadPlanetModules, {
    label: 'planet details', silent: true,
    retry: () => { closePlanetCard(); void selectSystemPlanet(planetId) },
    // Observer view opens sky bodies without expanding the object card, so the sky stays in view.
    isCurrent: () => request === planetOpenRequest && selectedId === hostId && (observerView || element<HTMLDetailsElement>('object-card-details').open),
    focusTarget: element('planet-close'),
    onChange: syncObjectTypeLayout,
  })
  void streamWhenLoaded(card.querySelector<HTMLElement>('.planet-specs-pinned')!, loading)
  const result = await streamWhenLoaded(body, loading)
  if (!result) return
  const { card: planetCard, properties } = result.value
  const description = properties.planetDescriptionForId(planetId)
  if (!description) {
    closePlanetCard()
    return
  }
  // A host can be selected under another catalog's ID, or be another component of the selected system.
  const hostStar = 'hostStarId' in description && description.hostStarId !== 'sun'
    ? starById(hostId && planetHostId(hostId) === description.hostStarId ? hostId : description.hostStarId) : undefined
  planetCard.renderPlanetCard(card, description, hostStar)
  showPlanetSection('specs')
  element('planet-specs-toggle').focus({ preventScroll: true })
}

/** A planet clicked in the Sun's sky opens its card from the Solar System; the Moon opens Earth's moons.
 * In observer view the Sun's card keeps its collapsed or expanded state. */
async function openSkyBody(id: string): Promise<void> {
  const planetId = id === 'moon' ? 'earth' : id
  if (selectedId !== 'sun') selectStar('sun')
  if (!await openHostPlanet('sun', planetId)) return
  if (id === 'moon' && activePlanetId === 'earth' && !element('planet-card').hidden) showPlanetSection('moons')
}

/** Opens the Info of a Solar System body, or one of its moons, that an Info article links to. */
async function openSolarSystemLink(planetId: string, moonId?: string): Promise<void> {
  if (selectedId !== 'sun') selectStar('sun')
  if (!await openHostPlanet('sun', planetId) || activePlanetId !== planetId || element('planet-card').hidden) return
  if (!moonId) return showPlanetSection('info')
  const moons = element('planet-moons')
  moons.dataset.selectedMoonId = moonId
  // Moons shown before keep their list; the link picks from it.
  moons.querySelector<HTMLButtonElement>(`button[data-moon-id="${moonId}"]`)?.click()
  showPlanetSection('moons')
}

/** Opens a planet card of the selected host; false when the selection moved on meanwhile. */
async function openHostPlanet(hostId: string, planetId: string): Promise<boolean> {
  // Until the planet modules and the host's planets load, its card cannot tell that it owns the open planet card, and closes it.
  const host = starById(hostId)
  await Promise.all([loadPlanetModules(), host && loadSystemSection(host)]).catch(() => undefined)
  if (selectedId !== hostId) return false
  if (!observerView) {
    // The planet's row lives in the System section, which owns the open planet card.
    activeObjectSection = 'system'
    element<HTMLDetailsElement>('object-card-details').open = true
    syncObjectSections()
  } else if (host && systemCardModule) {
    // Swipes on the planet card step through these rows, also while the section stays closed.
    renderSystemSection(host)
  }
  if (element('planet-card').hidden || activePlanetId !== planetId) await selectSystemPlanet(planetId)
  return true
}

let luminosityCardModule: typeof import('./luminosity-card') | undefined

function renderLuminosityCard(star: Star): void {
  if (!luminosityCardModule) return
  const { sun, origin, other } = cardReferences()
  luminosityCardModule.renderLuminosityCard(element('luminosity-card'), star, origin, sun, starColorMode, other)
  syncObjectTypeLayout()
}

function renderTemperatureCard(star: Star): void {
  if (!temperatureCardModule) return
  const { sun, origin, other } = cardReferences()
  temperatureCardModule.renderTemperatureCard(element('temperature-card'), star, origin, sun, starColorMode, other)
  syncObjectTypeLayout()
}

let temperatureCardModule: typeof import('./temperature-card') | undefined

async function toggleTemperatureCard(): Promise<void> {
  if (element<HTMLButtonElement>('temperature-toggle').disabled) return
  if (!element('temperature-card').hidden) {
    closeTemperatureCard(true)
    return
  }
  const star = starById(selectedId)
  if (!star || !temperatureCardAvailable(star)) return
  closeOtherDetailCards('temperature')
  element('temperature-card').hidden = false
  element('temperature-toggle').setAttribute('aria-expanded', 'true')
  if (!temperatureCardModule) {
    const result = await loadCardFeature('temperature', 'temperature comparison', () => import('./temperature-card'))
    if (!result) return
    temperatureCardModule = result.value
  }
  const current = starById(selectedId)
  if (!current || element('temperature-card').hidden) return
  renderTemperatureCard(current)
  element('temperature-card').querySelector<HTMLElement>('.card-scroll-content')!.scrollTop = 0
  element('temperature-close').focus({ preventScroll: true })
}

let magnitudeRenderRequest = 0
let magnitudeVisibilityInitialized = false
let magnitudeCardModule: typeof import('./magnitude-card') | undefined

async function renderMagnitudeCard(star: Star): Promise<void> {
  const request = ++magnitudeRenderRequest
  if (!magnitudeCardModule) {
    // The infrared bands' measured magnitudes come with the card.
    const result = await loadCardFeature('magnitude', 'magnitude comparison',
      () => Promise.all([import('./magnitude-card'), loadWavelengthBandData('near-infrared'), loadWavelengthBandData('far-infrared')]),
      () => request === magnitudeRenderRequest && selectedId === star.id)
    if (!result) return
    magnitudeCardModule = result.value[0]
  }
  const { initializeMagnitudeControls, renderMagnitudeCard: renderMagnitudeComparison } = magnitudeCardModule
  if (request !== magnitudeRenderRequest || element('magnitude-card').hidden || selectedId !== star.id) return
  if (!magnitudeVisibilityInitialized) {
    initializeMagnitudeControls(element('magnitude-card'), () => {
      const current = starById(selectedId)
      if (current && !element('magnitude-card').hidden) void renderMagnitudeCard(current)
    }, events.signal)
    magnitudeVisibilityInitialized = true
  }
  const { sun, origin, other } = cardReferences()
  renderMagnitudeComparison(element('magnitude-card'), star, origin, sun, starColorMode, starById('sirius-a'), other)
  syncObjectTypeLayout()
}

/** Opens the card on the toggle's band; a band row switches an open card to its band, and closes it when already shown. */
function toggleMagnitudeCard(toggle = specToggle('magnitude')): void {
  if (toggle.disabled) return
  const card = element('magnitude-card')
  const band = toggle.dataset.magnitudeBand ?? 'V'
  if (!card.hidden && card.dataset.magnitudeBand === band) {
    closeMagnitudeCard()
    toggle.focus()
    return
  }
  const star = starById(selectedId)
  if (!star) return
  card.dataset.magnitudeBand = band
  if (!card.hidden) {
    renderMagnitudeCard(star)
    return
  }
  closeOtherDetailCards('magnitude')
  element('magnitude-card').hidden = false
  element('magnitude-toggle').setAttribute('aria-expanded', 'true')
  renderMagnitudeCard(star)
  element('magnitude-card').querySelector<HTMLElement>('.card-scroll-content')!.scrollTop = 0
  element('magnitude-close').focus({ preventScroll: true })
}

async function toggleLuminosityCard(): Promise<void> {
  if (element<HTMLButtonElement>('luminosity-toggle').disabled) return
  if (!element('luminosity-card').hidden) {
    closeLuminosityCard(true)
    return
  }
  const star = starById(selectedId)
  if (!star || !luminosityCardAvailable(star) || element<HTMLButtonElement>('luminosity-toggle').disabled) return
  closeOtherDetailCards('luminosity')
  element('luminosity-card').hidden = false
  element('luminosity-toggle').setAttribute('aria-expanded', 'true')
  if (!luminosityCardModule) {
    const result = await loadCardFeature('luminosity', 'luminosity comparison', () => import('./luminosity-card'))
    if (!result) return
    luminosityCardModule = result.value
  }
  const current = starById(selectedId)
  if (!current || element('luminosity-card').hidden) return
  renderLuminosityCard(current)
  element('luminosity-card').querySelector<HTMLElement>('.card-scroll-content')!.scrollTop = 0
  element('luminosity-close').focus({ preventScroll: true })
}

let massCardModule: typeof import('./mass-card') | undefined

function renderMassCard(star: Star): void {
  if (!massCardModule) return
  const { sun, origin, other } = cardReferences()
  massCardModule.renderMassCardContent(element('mass-card'), star, origin, sun, starColorMode, other)
  syncObjectTypeLayout()
}

async function toggleMassCard(): Promise<void> {
  if (element<HTMLButtonElement>('mass-toggle').disabled) return
  if (!element('mass-card').hidden) {
    closeMassCard(true)
    return
  }
  const star = starById(selectedId)
  if (!star || !massCardAvailable(star) || element<HTMLButtonElement>('mass-toggle').disabled) return
  closeOtherDetailCards('mass')
  element('mass-card').hidden = false
  element('mass-toggle').setAttribute('aria-expanded', 'true')
  if (!massCardModule) {
    const result = await loadCardFeature('mass', 'mass comparison', () => import('./mass-card'))
    if (!result) return
    massCardModule = result.value
  }
  const current = starById(selectedId)
  if (!current || element('mass-card').hidden) return
  renderMassCard(current)
  element('mass-card').querySelector<HTMLElement>('.card-scroll-content')!.scrollTop = 0
  element('mass-close').focus({ preventScroll: true })
}

let distanceReference: 'selected' | 'origin' | 'neighborhood' | 'sun' = 'origin'
let distanceYears = 0
// Sun-relative space velocity is measured from the local standard of rest while this is on.
let distanceLsr = false
let distance3d = false
try { distance3d = localStorage.getItem('star-view-distance-3d') === 'true' } catch {}
try { distanceLsr = localStorage.getItem('star-view-distance-lsr') === 'true' } catch {}
// The facts don't change with the timeline, so they render only when their inputs do.
let distanceFactsKey = ''
let distanceCardModule: typeof import('./distance-comparison') | undefined

function closeDistanceCard(restoreFocus = false): void {
  const card = element('distance-card')
  if (card.hidden) return
  card.hidden = true
  // A reopened card starts at the present; a locked card keeps its time across selections.
  setDistanceYears(0)
  element('distance-toggle').setAttribute('aria-expanded', 'false')
  if (restoreFocus) element('distance-toggle').focus()
}

function renderDistanceCard(star: Star): void {
  if (!distanceCardModule) return
  const { sun, origin, other } = cardReferences()
  // A neighborhood centered elsewhere than the selection, the Sun or the origin adds its own tab.
  const center = neighborhoodCenter && ![star.id, sun.id, origin.id].includes(neighborhoodCenter.id) ? neighborhoodCenter : undefined
  // A comparison can also be measured from the selection instead of the Sun.
  const references = {
    selected: other && star.id !== sun.id ? star : undefined,
    origin: other || origin.id === sun.id ? undefined : origin, neighborhood: other ? undefined : center, sun,
  }
  const referenceMode = references[distanceReference] ? distanceReference : references.origin ? 'origin' : 'sun'
  for (const mode of ['selected', 'origin', 'neighborhood', 'sun'] as const) {
    const button = element(`distance-reference-${mode}`)
    const object = references[mode]
    button.hidden = !object
    button.setAttribute('aria-pressed', String(referenceMode === mode))
    if (!object || mode === 'sun') continue
    const label = `from ${object.name}`
    text(button.id, label)
    button.title = label
    button.setAttribute('aria-label', label)
  }
  const reference = references[referenceMode]!
  element('distance-3d').setAttribute('aria-pressed', String(distance3d))
  distanceCardModule.renderDistanceComparison(element<HTMLCanvasElement>('distance-comparison'), star, reference, starColorMode, distanceUnit, distanceYears, motionFrame, other,
    distance3d ? { style: starStyle, brightness: starBrightness } : undefined)
  // Uncertainties and radial velocities arrive with the details.
  const measured = [...new Set([star, other ?? reference])].filter((object) => object.id !== sun.id)
  for (const object of measured) {
    if (!starDetailsLoaded(object)) void loadStarDetails(object).then(refreshDistanceCard, (error: unknown) => console.error('Could not load source details.', error))
  }
  const factsKey = [star.id, other?.id, reference.id, distanceUnit, starColorMode, distanceLsr, ...measured.map(starDetailsLoaded)].join('|')
  if (factsKey !== distanceFactsKey) {
    distanceFactsKey = factsKey
    distanceCardModule.renderDistanceFacts(element('distance-card'), star, sun, starColorMode, distanceUnit, other, reference, distanceLsr)
  }
  syncObjectTypeLayout()
}

function refreshDistanceCard(): void {
  if (element('distance-card').hidden) return
  const star = starById(selectedId)
  if (star) renderDistanceCard(star)
}

async function toggleDistanceCard(): Promise<void> {
  if (!element('distance-card').hidden) {
    closeDistanceCard(true)
    return
  }
  const star = starById(selectedId)
  if (!star) return
  closeOtherDetailCards('distance')
  element('distance-card').hidden = false
  element('distance-toggle').setAttribute('aria-expanded', 'true')
  if (!distanceCardModule) {
    const result = await loadCardFeature('distance', 'distance comparison', () => import('./distance-comparison'))
    if (!result) return
    distanceCardModule = result.value
  }
  const current = starById(selectedId)
  if (!current || element('distance-card').hidden) return
  renderDistanceCard(current)
  element('distance-close').focus({ preventScroll: true })
}

let radiusReference: RadiusReference = 'auto'
let radiusModules: { comparison: typeof import('./radius-comparison'); card: typeof import('./radius-card') } | undefined

function renderRadiusCard(star: Star): void {
  if (!radiusModules) return
  const { radiusComparison, radiusStats, radiusSummary, renderRadiusComparison } = radiusModules.comparison
  const references = cardReferences()
  const origin = references.other ?? (star.id === referenceId ? references.sun : references.origin)
  // Away from the Sun, the Sun replaces Earth as the third comparison object.
  const originIsSun = origin.id === 'sun'
  const referenceMode = originIsSun ? radiusReference === 'sun' ? 'origin' : radiusReference : radiusReference === 'earth' ? 'auto' : radiusReference
  const comparison = radiusComparison(star, origin, referenceMode, references.sun)
  text('radius-selected-name', comparison.selected.name)
  text('radius-selected-column', comparison.selected.name)
  text('radius-reference-column', comparison.reference.name)
  element('radius-reference-sun').hidden = originIsSun
  element('radius-reference-earth').hidden = !originIsSun
  for (const mode of ['origin', 'sun', 'jupiter', 'earth'] as const) {
    element(`radius-reference-${mode}`).setAttribute('aria-pressed', String(mode === comparison.referenceMode))
  }
  text('radius-reference-origin', origin.name)
  element('radius-reference-origin').title = `Compare radius with ${origin.name}`
  element('radius-reference-origin').setAttribute('aria-label', `Compare radius with ${origin.name}`)
  element('radius-benchmark-note').hidden = radiusReference !== 'auto' || !comparison.jupiterBenchmark
  text('radius-benchmark-note', 'Comparing with Jupiter because the selected radius is at most 2 R♃.')
  const radiusMissing = comparison.selected.radiusKm === null || comparison.reference.radiusKm === null
  text('radius-comparison-summary', radiusMissing ? radiusSummary(comparison) : '')
  element('radius-comparison-summary').hidden = !radiusMissing
  radiusModules.card.renderRadiusBars(element('radius-card'), star, comparison)
  text('radius-scale-note', renderRadiusComparison(element<HTMLCanvasElement>('radius-comparison'), comparison))
  const referenceStar = comparison.referenceMode === 'origin' ? origin : comparison.referenceMode === 'sun' ? references.sun : undefined
  const rotators = [star, ...referenceStar && referenceStar.id !== star.id ? [referenceStar] : []]
    .filter((object) => object.stellar_observations?.rotation)
  element('radius-rotation-method').hidden = rotators.length === 0
  element('radius-rotation-method').replaceChildren(...rotators.flatMap((object, index) => {
    const { reference, scope, source_url } = object.stellar_observations!.rotation!
    const link = document.createElement('a')
    link.href = source_url
    link.target = '_blank'
    link.rel = 'noreferrer'
    link.textContent = `${reference} ↗`
    return [...index ? [document.createElement('br')] : [], `${object.name} rotation: ${scope} `, link]
  }))
  element('radius-stats').replaceChildren(...radiusStats(comparison).map(({ label, values }) => {
    const row = document.createElement('tr')
    const heading = document.createElement('th')
    heading.scope = 'row'
    heading.textContent = label
    row.append(heading)
    for (const { value } of values) {
      const cell = document.createElement('td')
      cell.append(value)
      row.append(cell)
    }
    return row
  }))
  syncObjectTypeLayout()
}

async function toggleRadiusCard(): Promise<void> {
  if (element<HTMLButtonElement>('radius-toggle').disabled) return
  if (!element('radius-card').hidden) {
    closeRadiusCard(true)
    return
  }
  const star = starById(selectedId)
  if (!star || element('radius-toggle').closest<HTMLElement>('.stellar-property')!.hidden) return
  closeOtherDetailCards('radius')
  element('radius-card').hidden = false
  element('radius-toggle').setAttribute('aria-expanded', 'true')
  if (!radiusModules) {
    const result = await loadCardFeature('radius', 'radius comparison',
      () => Promise.all([import('./radius-comparison'), import('./radius-card')]))
    if (!result) return
    const [comparison, card] = result.value
    radiusModules = { comparison, card }
  }
  const current = starById(selectedId)
  if (!current || element('radius-card').hidden) return
  renderRadiusCard(current)
  element('radius-close').focus({ preventScroll: true })
}

/** A star's metallicity, or the mean [Fe/H] of a cluster's or galaxy's stars. */
const cardMetallicity = (star: Star): number | null => star.cluster ? star.cluster.metallicity_fe_h
  : star.galaxy ? star.galaxy.population?.feh ?? null : catalogMeasurement(star, 'metallicity_dex')

function renderMetallicityCard(star: Star): void {
  const other = starComparison.other
  const source = catalogSourceFor(star, 'metallicity_dex')
  const value = cardMetallicity(star)
  const extended = Boolean(star.cluster || star.galaxy)
  const kind = extended ? '[Fe/H]' : source?.record.metallicity_kind ?? star.metallicity_kind
  const iron = kind === '[Fe/H]'
  const ratioName = iron ? 'iron-to-hydrogen' : 'metal-to-hydrogen'
  const otherSource = other ? catalogSourceFor(other, 'metallicity_dex') : undefined
  const otherValue = other ? catalogMeasurement(other, 'metallicity_dex') : null
  const otherKind = other ? otherSource?.record.metallicity_kind ?? other.metallicity_kind : undefined
  text('metallicity-heading-term', `Metallicity ${other && kind !== otherKind ? '' : kind ?? ''}${source ? ' · system' : ''}`.trim())
  // The oldest clusters and faintest galaxies lie beyond a hundredth of the Sun's iron.
  const limit = extended && value !== null && Math.abs(value) > 2 ? 3 : 2
  const outsideScale = value !== null && Math.abs(value) > limit
  const scalePosition = (dex: number | null) => dex === null ? 50 : Math.max(0, Math.min(100, (dex + limit) / (2 * limit) * 100))
  const labelOffset = (percent: number) => percent < 35 ? '0%' : percent > 65 ? '-100%' : '-50%'
  const position = scalePosition(value)
  const scale = element('metallicity-scale')
  scale.classList.toggle('has-comparison', Boolean(other))
  scale.querySelector('[data-comparison-metallicity]')?.remove()
  scale.style.setProperty('--metallicity-position', `${position}%`)
  scale.style.setProperty('--metallicity-label-offset', labelOffset(position))
  const formatPercent = (percent: number): string => `${percent.toLocaleString('en-US', {
    notation: percent > 1000 ? 'compact' : 'standard',
    ...(percent > 1000 ? { maximumSignificantDigits: 3 } : { maximumFractionDigits: percent < 1 ? 2 : 0 }),
    useGrouping: false,
  }).replace('K', 'k')}%`
  const solarPercent = value === null ? null : 10 ** value * 100
  const percentageLabel = solarPercent === null ? '' : `${formatPercent(solarPercent)} of Sun`
  scale.setAttribute('aria-label', `${star.name}${source ? ', unresolved system measurement' : ''}: ${quantity(value, 'dex')}${value === null ? '' : `, ${percentageLabel}`}. Scale −${limit} to +${limit} dex: ${limit === 3 ? '0.1%, ' : ''}1%, 10%, 100%, 10 times${limit === 3 ? ', 100 times and 1000 times' : ' and 100 times'} the Sun’s ${ratioName} ratio.${outsideScale ? ' Value is outside the scale; marker shown at the nearest edge.' : ''}`)
  const ticks = [
    { dex: -3, ratio: '0.1%' }, { dex: 3, ratio: '1000x' }, { dex: -2, ratio: '1%' }, { dex: -1, ratio: '10%' }, { dex: 0, ratio: '100%' },
    { dex: 1, ratio: '10x' }, { dex: 2, ratio: '100x' },
  ].filter(({ dex }) => Math.abs(dex) <= limit).map(({ dex, ratio }) => {
    const tick = document.createElement('span')
    tick.className = 'metallicity-tick'
    if (dex === 0) tick.classList.add('metallicity-tick-sun')
    tick.style.left = `${(dex + limit) / (2 * limit) * 100}%`
    const dexLabel = document.createElement('span')
    dexLabel.className = 'metallicity-tick-dex'
    dexLabel.textContent = `${dex < 0 ? '−' : dex > 0 ? '+' : ''}${Math.abs(dex)}`
    const ratioLabel = document.createElement('span')
    ratioLabel.className = 'metallicity-tick-ratio'
    ratioLabel.textContent = ratio
    tick.append(dexLabel, ratioLabel)
    return tick
  })
  element('metallicity-ticks').replaceChildren(...ticks)
  element('metallicity-marker').hidden = value === null
  element('metallicity-fill').hidden = value === null
  text('metallicity-marker-value', value === null ? '' : `${value > 0 ? '+' : ''}${quantity(value, 'dex', 2)} (${percentageLabel})`)
  let comparisonNote = ''
  if (other) {
    const label = element('metallicity-marker-value')
    label.prepend(document.createTextNode(`${star.name} ${kind ?? ''} · `))
    label.style.maxWidth = `${scale.clientWidth - 16}px`
    const otherLabel = `${other.name} ${otherKind ?? ''}${otherSource ? ' · system' : ''}: ${otherValue === null ? 'unavailable' : `${otherValue > 0 ? '+' : ''}${quantity(otherValue, 'dex', 2)} (${formatPercent(10 ** otherValue * 100)} of Sun)`}`
    scale.setAttribute('aria-label', `${scale.getAttribute('aria-label')} ${otherLabel}.${otherSource ? ` ${otherSource.scope}` : ''}`)
    const marker = document.createElement('span')
    marker.className = 'metallicity-marker metallicity-comparison-marker'
    marker.dataset.comparisonMetallicity = ''
    marker.dataset.objectId = other.id
    const otherPosition = scalePosition(otherValue)
    marker.style.left = `${otherPosition}%`
    marker.style.setProperty('--metallicity-label-offset', labelOffset(otherPosition))
    const caption = document.createElement('span')
    caption.className = 'metallicity-marker-value'
    caption.style.maxWidth = `${scale.clientWidth - 16}px`
    caption.textContent = otherLabel
    marker.append(caption)
    marker.classList.toggle('is-missing', otherValue === null)
    element('metallicity-marker').parentElement!.append(marker)
    if (otherValue === null) comparisonNote += ` ${other.name}: individual metallicity unavailable.`
    else if (otherSource) comparisonNote += ` ${other.name}: unresolved system measurement. ${otherSource.scope}`
    if (otherValue !== null && Math.abs(otherValue) > limit) comparisonNote += ` ${other.name} is outside the displayed range; its marker sits at the nearest edge.`
    if (kind !== otherKind) comparisonNote += ' [Fe/H] and [M/H] describe different abundances; each star’s measurement is labeled on the scale.'
  } else element('metallicity-marker-value').style.removeProperty('max-width')
  let description = `No metallicity measurement is available for ${star.name}. [Fe/H] measures iron relative to hydrogen; [M/H] describes overall metallicity. They are distinct quantities.`
  if (value !== null) {
    description = iron
      ? '[Fe/H] measures iron relative to hydrogen; it does not measure the total abundance of all metals.'
      : '[M/H] measures overall metals relative to hydrogen; it is not an iron-specific [Fe/H] measurement.'
    description += source ? ` Unresolved system value; ${star.name}’s individual metallicity is unavailable. ${source.scope}` : `${extended ? ` The value is a mean over the ${star.cluster ? 'cluster' : 'galaxy'}’s stars.` : ''} ${metallicityContext(star, value)}`
    if (outsideScale) description += ` Its value is beyond the displayed −${limit} to +${limit} dex range; the marker sits at the nearest edge.`
  }
  text('metallicity-description', `${description}${comparisonNote}`)
  syncObjectTypeLayout()
}

/** Pulsar timing companions range from stars to sub-Earth planets; keep each in a readable unit. */
function companionMass(solar: number): string {
  if (solar >= 0.01) return quantity(solar, 'M☉')
  return solar >= 0.1 * JUPITER_MASS_SOLAR ? quantity(solar / JUPITER_MASS_SOLAR, 'M♃', 2) : quantity(solar / EARTH_MASS_SOLAR, 'M⊕', 3)
}

function metallicityContext(star: Star, value: number): string {
  // Population trends, not individual age estimates: https://arxiv.org/abs/1401.4437
  if (value <= -1) return 'This metal-poor composition is often found in older stellar populations formed from less enriched gas.'
  if (value < -0.3) return 'This subsolar composition can reflect formation from less enriched gas.'
  if (value < 0) {
    if (star.type === 'star' && star.age_gyr !== null && star.age_gyr < 1 && (knownMass(star) ?? 0) > 1) {
      return 'This young star is more massive than the Sun and has a slightly subsolar composition.'
    }
    return 'This slightly subsolar composition lies within the range found among Milky Way disk stars.'
  }
  if (value === 0) return `Each increase of 1 dex represents ten times the ${star.metallicity_kind === '[Fe/H]' || star.cluster || star.galaxy ? 'iron' : 'metal'}-to-hydrogen ratio.`
  return 'This metal-rich composition can reflect formation from gas enriched by earlier generations of stars.'
}

function toggleMetallicityCard(): void {
  if (specToggle('metallicity').disabled) return
  if (!element('metallicity-card').hidden) {
    closeMetallicityCard(true)
    return
  }
  const star = starById(selectedId)
  if (!star) return
  closeOtherDetailCards('metallicity')
  element('metallicity-card').hidden = false
  element('metallicity-toggle').setAttribute('aria-expanded', 'true')
  renderMetallicityCard(star)
  element('metallicity-close').focus({ preventScroll: true })
}

let objectTypeRenderRequest = 0
let objectTypeModule: typeof import('./object-type-info') | undefined

async function renderObjectTypeCard(star: Star): Promise<void> {
  objectTypeStarId = star.id
  const request = ++objectTypeRenderRequest
  if (!objectTypeModule) {
    const result = await loadCardFeature('object-type', 'object type', () => import('./object-type-info'),
      () => request === objectTypeRenderRequest && sideDetailStar(objectTypeStarId)?.id === star.id)
    if (!result) return
    objectTypeModule = result.value
  }
  const { objectTypeIntroduction } = objectTypeModule
  if (request !== objectTypeRenderRequest || element('object-type-card').hidden || sideDetailStar(objectTypeStarId)?.id !== star.id) return
  const introduction = objectTypeIntroduction(star)
  text('object-type-heading', introduction.title)
  text('object-type-description', introduction.description)
  text('object-type-caption', introduction.caption)
  const image = element<HTMLImageElement>('object-type-image')
  image.src = introduction.image
  image.alt = introduction.caption
  image.style.objectPosition = introduction.imagePosition ?? '50% 50%'
  element('object-type-card').dataset.objectType = star.type
  element<HTMLAnchorElement>('object-type-source').href = introduction.source
  const imageSource = element<HTMLAnchorElement>('object-type-image-source')
  if (introduction.imageSource) imageSource.href = introduction.imageSource
  else imageSource.removeAttribute('href')
  imageSource.textContent = introduction.imageCredit
  syncObjectTypeLayout()
}

function toggleObjectTypeCard(other = false): void {
  const star = other ? starComparison.other : starById(selectedId)
  if (!star) return
  if (!element('object-type-card').hidden && objectTypeStarId === star.id) {
    closeObjectTypeCard(true)
    return
  }
  objectTypeStarId = star.id
  closeOtherDetailCards('object-type')
  element('object-type-card').hidden = false
  element('object-type-toggle').setAttribute('aria-expanded', 'true')
  renderObjectTypeCard(star)
  element('object-type-close').focus({ preventScroll: true })
}

function syncObjectTypeLayout(): void {
  const inspector = element('inspector')
  const selectedCard = element('selected-object-card')
  // Opening or closing the selected object card moves the detail cards, which glide along with it.
  const { open } = element<HTMLDetailsElement>('object-card-details')
  const glides = open === detailLayoutOpen || reducedMotion.matches ? [] : detailCardNames
    .map((name) => element(`${name}-card`))
    .filter((card) => !card.hidden)
    .map((card) => ({ card, from: card.getBoundingClientRect() }))
  detailLayoutOpen = open
  inspector.style.removeProperty('--object-detail-max-width')
  if (!selectedCard.hidden && !element<HTMLDetailsElement>('object-card-details').open) {
    const inspectorBounds = inspector.getBoundingClientRect()
    const selectedBounds = selectedCard.getBoundingClientRect()
    // The closed card ends 1px below its header. While it still eases there, the header keeps a divider that takes up that pixel.
    const gap = selectedCard.classList.contains('is-folding') ? 12 : 13
    inspector.style.setProperty('--object-detail-top', `${element('object-card-header').getBoundingClientRect().bottom - inspectorBounds.top + gap}px`)
    inspector.style.setProperty('--object-detail-left', `${selectedBounds.left - inspectorBounds.left}px`)
  } else if (selectedCard.classList.contains('is-comparing')) {
    const inspectorBounds = inspector.getBoundingClientRect()
    const selectedBounds = selectedCard.getBoundingClientRect()
    const left = selectedBounds.right - inspectorBounds.left + 12
    const remaining = inspectorBounds.width - left - 66
    if (remaining >= 240) {
      inspector.style.setProperty('--object-detail-left', `${left}px`)
      inspector.style.setProperty('--object-detail-max-width', `${remaining}px`)
      inspector.style.removeProperty('--object-detail-top')
    } else {
      const headerBounds = element('object-card-header').getBoundingClientRect()
      inspector.style.setProperty('--object-detail-left', `${selectedBounds.left - inspectorBounds.left}px`)
      inspector.style.setProperty('--object-detail-top', `${headerBounds.bottom - inspectorBounds.top + 12}px`)
    }
  } else {
    inspector.style.removeProperty('--object-detail-top')
    inspector.style.removeProperty('--object-detail-left')
  }
  for (const { card, from } of glides) {
    card.getAnimations().find(({ id }) => id === 'glide')?.cancel()
    const to = card.getBoundingClientRect()
    card.animate({ transform: [`translate(${from.left - to.left}px, ${from.top - to.top}px)`, 'none'] }, { id: 'glide', ...(open ? FOLD_OPEN : FOLD_CLOSE) })
  }
  endAboveDockCards(detailCardNames.map((name) => element(`${name}-card`)))
}

function syncSelectedObjectLayout(): void {
  endAboveDockCards([element('selected-object-card')])
}

/** Cards reaching down to an open dock card end above it. One too tall to leave them room covers them instead, as Info always does; Stellar motion never does. */
function endAboveDockCards(cards: HTMLElement[]): void {
  for (const card of cards) card.style.removeProperty('max-height')
  // Read every rectangle before writing, so playback refreshes cause one layout.
  const dockBounds = panelNames.filter((name) => name !== 'info' && panelIsOpen(name))
    .map((name) => ({ bounds: element(`${name}-panel`).getBoundingClientRect(), room: name === 'motion' ? 68 : 180 }))
  if (!dockBounds.length) return
  const limits = cards.map((card) => {
    if (card.hidden) return Infinity
    const bounds = card.getBoundingClientRect()
    return Math.min(...dockBounds
      .filter((dock) => bounds.left < dock.bounds.right && bounds.right > dock.bounds.left)
      .map((dock) => ({ height: Math.floor(dock.bounds.top - bounds.top - 10), room: dock.room }))
      .filter(({ height, room }) => height >= room)
      .map(({ height }) => height))
  })
  cards.forEach((card, index) => {
    if (limits[index] !== Infinity) card.style.maxHeight = `${limits[index]}px`
  })
}

function setActiveIndicator(id: 'graph-filter-active' | 'objects-filter-active' | 'paint-active' | 'wavelength-active' | 'top-lists-active' | 'motion-active' | 'insights-active' | 'light-active' | 'neighborhood-active' | 'spaceship-active' | 'rotation-active' | 'observer-active' | 'demo-active', active: boolean): void {
  if (active) noteTipFeature(id)
  const indicator = element(id)
  if (indicator.hidden !== active) return
  indicator.hidden = !active
  syncVisibilityObserverLayout()
}

function syncVisibilityObserverLayout(): void {
  const caption = document.querySelector<HTMLElement>('.visibility-observer')!
  // Active-state buttons beside Info push the caption further left.
  const indicators = document.querySelector<HTMLElement>('.dock-indicators')!
  const indicatorWidth = getComputedStyle(indicators).position === 'absolute' ? indicators.getBoundingClientRect().width : 0
  caption.style.marginRight = indicatorWidth ? `${indicatorWidth + 6}px` : ''
  caption.classList.remove('is-avoiding-motion')
  const motionPanel = element('motion-panel')
  if (motionPanel.hidden) return
  const panelBounds = motionPanel.getBoundingClientRect()
  document.querySelector<HTMLElement>('.scene-wrap')!.style.setProperty('--motion-panel-clearance', `${Math.ceil(window.innerHeight - panelBounds.top + 12)}px`)
  const captionBounds = caption.getBoundingClientRect()
  const overlapsAtBottom = panelBounds.left < captionBounds.right && panelBounds.right > captionBounds.left &&
    panelBounds.top < captionBounds.bottom && panelBounds.bottom > captionBounds.top
  caption.classList.toggle('is-avoiding-motion', overlapsAtBottom)
}

function togglePanel(name: typeof panelNames[number]): void {
  const opening = !panelIsOpen(name)
  if (!opening) {
    setPanelOpen(name, opening)
    syncPanelLayout()
    return
  }
  for (const candidate of panelNames) {
    // Info lays itself over the open cards instead of closing them.
    if (candidate === name || name === 'info') continue
    if (candidate === 'motion' && name !== 'motion' && lockedPanels.has('motion')) continue
    // A constellation and the sky it is seen in stay side by side.
    if (candidate === 'observer' && name === 'constellations' || candidate === 'constellations' && name === 'observer') continue
    setPanelOpen(candidate, false)
  }
  setPanelOpen(name, true)
  syncPanelLayout()
  const selectedCard = element('selected-object-card')
  const objectDetails = element<HTMLDetailsElement>('object-card-details')
  if (name !== 'motion' && name !== 'info' && !selectedCard.hidden && objectDetails.open && !cardsHaveClearance(selectedCard, element(`${name}-panel`))) objectDetails.open = false
}

/** Whether the current press on the sky closed the observer card. */
let pressClosedObserver = false
document.addEventListener('pointerdown', (event) => { if (event.isPrimary) pressClosedObserver = false }, { capture: true, passive: true, signal: events.signal })
function onSceneInteraction(): void {
  holdDemo()
  const observerOpen = panelIsOpen('observer')
  dismissOpenPanel()
  if (observerOpen && !panelIsOpen('observer')) pressClosedObserver = true
  if (touchFirstInput.matches) element<HTMLDetailsElement>('object-card-details').open = false
}

function dismissOpenPanel(): void {
  for (const name of detailCardNames) {
    if (!lockedDetailCards.has(name)) detailCardClosers[name]()
  }
  let changed = false
  for (const name of panelNames) {
    // The Parallax lesson and Light fronts happen on the map, so touching the map must not close their cards.
    if (!panelIsOpen(name) || name === 'spaceship' || name === 'insights' || name === 'tools' && lightFrontsOpen()) continue
    const lockable = lockablePanelNames.find((candidate) => candidate === name)
    if (lockable && lockedPanels.has(lockable)) continue
    setPanelOpen(name, false)
    changed = true
  }
  if (changed) syncPanelLayout()
}

function togglePanelLock(name: typeof lockablePanelNames[number]): void {
  const button = element<HTMLButtonElement>(`${name}-lock`)
  const locked = !lockedPanels.has(name)
  if (locked) lockedPanels.add(name)
  else lockedPanels.delete(name)
  // The view centers on the card's final height, measured before it eases there.
  resizeCard(element(`${name}-panel`), () => {
    button.setAttribute('aria-pressed', String(locked))
    syncViewCenterInset()
  })
  if (name === 'observer') storeLayout('observer-locked', String(locked))
}

function sceneStatus(message: string | null, loading = false): void {
  const status = element('scene-status')
  status.textContent = message
  status.classList.toggle('is-loading', loading)
  status.hidden = message === null
  sceneBusy = message !== null
  element<HTMLButtonElement>('filter-save').disabled = sceneBusy || !viewer
  if (sceneBusy) setSimulationPlaying(false)
  viewButtons.forEach((button) => { button.disabled = sceneBusy })
  timelineButtons.forEach((button) => { button.disabled = sceneBusy })
  timeSlider.disabled = sceneBusy
  renderPlaybackSpeed()
  renderFollowState()
  updateSelectionHistoryControls()
  updateReferenceControl()
  updateObserverControl()
  syncParallax()
  syncLightFronts()
}

function formattedSimulationTime(years: number): { short: string; accessible: string } {
  if (Math.abs(years) < 0.05) return { short: 'Now', accessible: 'Now' }
  const absolute = Math.abs(years)
  const value = absolute.toLocaleString('en-US', { maximumFractionDigits: absolute < 100 ? 1 : 0 })
  const direction = years < 0 ? 'past' : 'future'
  return { short: `${years < 0 ? '\u2212' : '+'}${value} yr`, accessible: `${value} years in the ${direction}` }
}

function renderTimeSlider(slider: HTMLInputElement, years: number): string {
  const formatted = formattedSimulationTime(years)
  const position = (years + SIMULATION_YEAR_LIMIT) / (2 * SIMULATION_YEAR_LIMIT) * 100
  slider.value = String(years)
  slider.style.setProperty('--time-fill-start', `${Math.min(50, position)}%`)
  slider.style.setProperty('--time-fill-end', `${Math.max(50, position)}%`)
  slider.setAttribute('aria-valuetext', formatted.accessible)
  return formatted.short
}

function setDistanceYears(years: number): void {
  const clamped = Math.max(-SIMULATION_YEAR_LIMIT, Math.min(SIMULATION_YEAR_LIMIT, years))
  distanceYears = Math.abs(clamped) < 1e-9 ? 0 : clamped
  const formatted = renderTimeSlider(distanceTimeSlider, distanceYears)
  // The card's Now tick already labels the present.
  text('distance-time-value', distanceYears === 0 ? '' : formatted)
  refreshDistanceCard()
}

// Beyond the years Earth's axis is modeled for, the Sun's sky falls back to galactic north and the cone hides.
// The planets and the Moon show only at now.
const earthAxisButtons = ['observer-latitude', 'observer-cone'].map((id) => ({ button: element(id), title: element(id).title }))
const observerPlanetsButton = element('observer-planets'), observerPlanetsTitle = observerPlanetsButton.title
/** Playback renders the time every step, but these titles rarely change. */
function setTitle(target: HTMLElement, title: string): void {
  if (target.title !== title) target.title = title
}
function renderSimulationTime(): void {
  text('time-value', renderTimeSlider(timeSlider, simulationYears))
  setActiveIndicator('motion-active', simulationYears !== 0 || simulationPlaying)
  const note = Math.abs(simulationYears) <= PRECESSION_YEAR_LIMIT ? '' : '. Earth’s axis is modeled only within 200,000 years of now'
  for (const { button, title } of earthAxisButtons) setTitle(button, title + note)
  setTitle(observerPlanetsButton, simulationYears === 0 ? observerPlanetsTitle : `${observerPlanetsTitle}. Hidden while the timeline is away from now`)
}

function renderPlaybackState(): void {
  const play = element<HTMLButtonElement>('time-play')
  play.setAttribute('aria-pressed', String(simulationPlaying))
  play.setAttribute('aria-label', simulationPlaying ? 'Pause stellar motion' : 'Play stellar motion')
  icon('time-play-icon', simulationPlaying ? Pause : Play)
  setActiveIndicator('motion-active', simulationYears !== 0 || simulationPlaying)
}

function renderPlaybackSpeed(): void {
  text('time-speed-value', `1k years / ${playbackSecondsPerThousandYears}s`)
  element<HTMLButtonElement>('time-slower').disabled = sceneBusy || playbackSecondsPerThousandYears >= 15
  element<HTMLButtonElement>('time-faster').disabled = sceneBusy || playbackSecondsPerThousandYears <= 0.5
}

function setAutoRotation(direction: 'left' | 'right' | null): void {
  if (direction && !autoRotationStart) autoRotationStart = viewer?.getViewState() ?? null
  autoRotation = direction
  applyAutoRotation()
  renderAutoRotation()
}

function applyAutoRotation(): void {
  // OrbitControls turns once in 60 / speed seconds; its positive direction swings the camera left.
  const speed = autoRotation ? 60 / AUTO_ROTATION_SECONDS_PER_TURN[autoRotationSpeedIndex]! : 0
  viewer?.setAutoRotation(autoRotation === 'right' ? -speed : speed)
}

function renderAutoRotation(): void {
  setActiveIndicator('rotation-active', autoRotation !== null && !panelIsOpen('rotation'))
  for (const direction of ['left', 'right'] as const) {
    const playing = autoRotation === direction
    const play = element<HTMLButtonElement>(`rotation-${direction}`)
    play.setAttribute('aria-pressed', String(playing))
    play.setAttribute('aria-label', playing ? 'Pause automatic rotation' : `Rotate ${direction}`)
    icon(`rotation-${direction}-icon`, playing ? Pause : Play)
  }
  // Observer view keeps its own camera, so the earlier view returns only outside it.
  element<HTMLButtonElement>('rotation-reset').disabled = !autoRotationStart || observerView
  element<HTMLButtonElement>('rotation-faster').disabled = autoRotationSpeedIndex === AUTO_ROTATION_SECONDS_PER_TURN.length - 1
  element<HTMLButtonElement>('rotation-slower').disabled = autoRotationSpeedIndex === 0
}

/**
 * Takes over the camera from observer view, a piloted ship and automatic rotation; a loading scene only delays it.
 * The demo code loads on the first start, so it costs nothing until then.
 */
async function startDemo(): Promise<void> {
  if (demoTour) return
  const request = ++demoRequest
  const result = await loadWithRecovery(element('demo-panel').querySelector<HTMLElement>('.display-settings')!, () => import('./demo-mode'), {
    label: 'Demo mode', silent: true, keepContent: true, retry: () => { void startDemo() },
    isCurrent: () => !events.signal.aborted && request === demoRequest && !demoTour,
    focusTarget: element('demo-close'), onChange: syncPanelLayout,
  })
  if (!result || request !== demoRequest || demoTour) return
  if (observerView) setObserverViewAnchor(null, false)
  if (spaceship?.piloting) setSpaceshipPiloting(false)
  setAutoRotation(null)
  demoTour = result.value.createDemoTour({
    mode: () => demoMode,
    objects: paintableStars,
    position: (id) => viewer?.objectPosition(id) ?? null,
    view: () => viewer!.getViewState(),
    selectedId: () => selectedId,
    select: (id) => selectStar(id),
  })
  demoPreviousTime = 0
  demoResumeTime = 0
  demoFrameRequest = requestAnimationFrame(stepDemo)
  showDemoStops()
  renderDemo()
}

/** Turns on the nebulae or galaxies the demo flies to, which stay on afterwards. */
function showDemoStops(): void {
  if (demoMode === 'galaxy') {
    if (!milkyWayVisible) element<HTMLInputElement>('milky-way-visible').click()
  } else if (!NEBULA_OBJECT_TYPES.some((type) => visibleKeys.has(type))) enableFilterCategory('interstellar_medium')
}

function stopDemo(): void {
  demoRequest++
  demoTour = null
  if (demoFrameRequest !== null) cancelAnimationFrame(demoFrameRequest)
  demoFrameRequest = null
  viewer?.setVisibilityPoint(null)
  setDemoShipView(false)
  renderDemo()
}

function setDemoShipView(shipView: boolean): void {
  if (shipView === demoShipView) return
  demoShipView = shipView
  text('visibility-base', visibilityBaseName())
}

function visibilityBaseName(): string {
  if (demoShipView) return 'Demo ship'
  if (spaceship?.piloting && spaceshipVisibility) return 'Spaceship'
  if (observerId === NOWHERE.id) return '-'
  return starById(observerId)?.name ?? 'Sun'
}

function stepDemo(time: number): void {
  demoFrameRequest = requestAnimationFrame(stepDemo)
  const elapsed = demoPreviousTime ? Math.min(0.1, (time - demoPreviousTime) / 1000) : 0
  demoPreviousTime = time
  // A long frame, such as one showing a new selection's card, or a hidden tab plays as an ordinary frame, so the view never skips ahead.
  const seconds = elapsed > 2.5 * demoFrameSeconds ? demoFrameSeconds : elapsed
  if (elapsed) demoFrameSeconds += (elapsed - demoFrameSeconds) * 0.1
  // Boarding a ship or observing from an object hands the camera back.
  if (observerView || spaceship?.piloting) return stopDemo()
  if (!viewer || sceneBusy || demoPointerHeld || performance.now() < demoResumeTime) return
  const pose = demoTour?.advance(seconds * DEMO_SPEEDS[demoSpeedLevel]!)
  if (!pose) return
  viewer.setViewState({ position: pose.position.toArray(), target: pose.target.toArray(), home: false, observerRollRadians: 0 })
  viewer.setVisibilityPoint(pose.position)
  setDemoShipView(true)
}

/** The visitor's own camera moves pause the demo, which then continues from where they left the view. */
function holdDemo(): void {
  if (!demoTour) return
  demoTour.restart()
  demoResumeTime = performance.now() + DEMO_HOLD_MS
}

function renderDemo(): void {
  const running = demoTour !== null
  setActiveIndicator('demo-active', running && !panelIsOpen('demo'))
  const root = document.documentElement
  root.toggleAttribute('data-demo', running)
  root.toggleAttribute('data-demo-labels-off', running && !demoLabels)
  root.toggleAttribute('data-demo-selection', running && demoSelection)
  root.toggleAttribute('data-demo-ui-off', running && !demoUi)
  viewer?.setMapGuidesVisible(!running || demoUi)
  const label = running ? 'Stop demo' : 'Start demo'
  const run = element<HTMLButtonElement>('demo-run')
  run.setAttribute('aria-label', label)
  run.title = label
  icon('demo-run-icon', running ? Pause : Play)
}

function renderFollowState(): void {
  const follow = element<HTMLButtonElement>('time-follow')
  follow.setAttribute('aria-pressed', String(followSelection))
  follow.disabled = sceneBusy || selectedId === null || observerView
}

// Refiltering the lists, Graphs and Paint is slow, so they wait until a dragged timeline rests.
const NEIGHBORHOOD_SETTLE_MS = 150
let neighborhoodTimer = 0
events.signal.addEventListener('abort', () => clearTimeout(neighborhoodTimer), { once: true })

function applyNeighborhoodWhenSettled(): void {
  clearTimeout(neighborhoodTimer)
  if (!neighborhoodCenter || simulationPlaying || lightPlaying) return
  neighborhoodTimer = window.setTimeout(() => {
    if (neighborhoodCenter && !simulationPlaying && !lightPlaying) applyNeighborhood()
  }, NEIGHBORHOOD_SETTLE_MS)
}

function setSimulationYears(years: number): void {
  const clamped = Math.max(-SIMULATION_YEAR_LIMIT, Math.min(SIMULATION_YEAR_LIMIT, years))
  simulationYears = Math.abs(clamped) < 1e-9 ? 0 : clamped
  renderSimulationTime()
  viewer?.setSimulationYears(simulationYears)
  applyNeighborhoodWhenSettled()
}

function playbackFrame(time: number): void {
  playbackFrameRequest = null
  if (!simulationPlaying) return
  // Each step rewrites the timeline readouts, so power saving slows the steps along with the drawing.
  if (powerSavingMode && previousPlaybackTime > 0 && time - previousPlaybackTime < 1000 / targetRenderFps(true, null) - 1) {
    playbackFrameRequest = requestAnimationFrame(playbackFrame)
    return
  }
  if (previousPlaybackTime > 0) {
    const elapsed = Math.min(100, Math.max(0, time - previousPlaybackTime))
    let next = simulationYears + simulationDirection * elapsed / playbackSecondsPerThousandYears
    if (next >= SIMULATION_YEAR_LIMIT) {
      next = SIMULATION_YEAR_LIMIT - (next - SIMULATION_YEAR_LIMIT)
      simulationDirection = -1
    } else if (next <= -SIMULATION_YEAR_LIMIT) {
      next = -SIMULATION_YEAR_LIMIT + (-SIMULATION_YEAR_LIMIT - next)
      simulationDirection = 1
    }
    setSimulationYears(next)
  }
  previousPlaybackTime = time
  playbackFrameRequest = requestAnimationFrame(playbackFrame)
}

function setSimulationPlaying(playing: boolean): void {
  if (playing === simulationPlaying) return
  simulationPlaying = playing
  previousPlaybackTime = 0
  viewer?.setSimulationPlaying(playing)
  if (playbackFrameRequest !== null) cancelAnimationFrame(playbackFrameRequest)
  playbackFrameRequest = playing ? requestAnimationFrame(playbackFrame) : null
  renderPlaybackState()
  if (neighborhoodCenter && !playing) applyNeighborhood()
}

renderSimulationTime()
renderPlaybackState()
renderPlaybackSpeed()
renderFollowState()

function renderSelectedDistance(distancePc: number): void {
  text('star-distance', formatDistance(distancePc, distanceUnit))
}

function renderViewerDistance(distancePc: number): void {
  viewerDistancePc = distancePc
  const distance = formatDistance(distancePc, distanceUnit)
  const output = element('viewer-distance')
  if (output.textContent !== distance) setText(output, distance)
}

function renderGridScale(scale: GridScale): void {
  currentGridScale = scale
  text('grid-spacing', `${scale.spacing.toLocaleString('en-US', { maximumFractionDigits: 1 })} ${distanceUnit} grid`)
}

const objectSections = ['specs', 'info', 'system'] as const
let activeObjectSection: typeof objectSections[number] = 'specs'
let objectSectionRequest = 0
let systemCardModule: typeof import('./system-card') | undefined
let systemLoad: Promise<void> | undefined
let starInfoModule: typeof import('./star-info') | undefined
let infoContentStarId: string | null = null
let specsContentStar: Star | undefined

async function loadSystemSection(star: Star): Promise<void> {
  systemLoad ??= import('./system-card')
    .then((module) => { systemCardModule = module })
    .catch((error: unknown) => { systemLoad = undefined; throw error })
  const system = starSystems.get(star.id)
  await Promise.all([systemLoad, ...systemPlanetHosts(star).map(loadPlanetarySystem), system ? loadStellarOrbits(system.id) : undefined])
}

function renderSystemSection(star: Star): void {
  const container = element('object-system')
  systemCardModule!.renderSystemCard(container, systemPlanetHosts(star).flatMap((id) => planetarySystemForStar(id) ?? []), starSystems.get(star.id), star, starColorMode, selectSystemPlanet, openOrbitTool, selectStar)
  highlightSystemPlanet(container, element('planet-card').hidden ? null : activePlanetId)
}

function highlightSystemPlanet(...args: Parameters<typeof import('./system-card').highlightSystemPlanet>): void {
  systemCardModule?.highlightSystemPlanet(...args)
}

async function renderActiveObjectSection(): Promise<void> {
  const request = ++objectSectionRequest
  const section = activeObjectSection
  const star = starById(selectedId)
  if (!star || !element<HTMLDetailsElement>('object-card-details').open) return
  const container = element(`object-${section}`)
  let seeAlso: HTMLElement | undefined
  try {
    if (section === 'specs') {
      if (starDetailsLoaded(star)) {
        container.removeAttribute('aria-busy')
        if (specsContentStar !== star) renderSelection()
        return
      }
      container.setAttribute('aria-busy', 'true')
      text('star-notes', 'Loading…')
      await streamWhenLoaded(container, loadStarDetails(star))
    } else if (section === 'info') {
      if (infoContentStarId === star.id) {
        container.removeAttribute('aria-busy')
        return
      }
      container.setAttribute('aria-busy', 'true')
      container.replaceChildren()
      infoContentStarId = null
      await streamWhenLoaded(container, (async () => {
        starInfoModule ??= await import('./star-info')
        ;[, seeAlso] = await Promise.all([starInfoModule.loadStarInfo(star.id), objectLinksSeeAlso(container.id, star)])
        // The hero image streams in with the article instead of appearing afterwards.
        const image = starInfoModule.starInfoForId(star.id)?.image
        if (image) await Object.assign(new Image(), { src: image.src }).decode().catch(() => undefined)
      })())
    } else {
      container.setAttribute('aria-busy', 'true')
      await streamWhenLoaded(container, loadSystemSection(star))
    }
    if (request !== objectSectionRequest || selectedId !== star.id || container.hidden || !element<HTMLDetailsElement>('object-card-details').open) return
    container.removeAttribute('aria-busy')
    if (section === 'specs') {
      renderSelection()
    } else if (section === 'info') {
      if (starInfoModule!.renderStarInfo(container, star.id, infoLinks(star.id)) && seeAlso?.querySelector('a')) container.append(seeAlso)
      infoContentStarId = star.id
    } else {
      renderSystemSection(star)
    }
    syncSelectedObjectLayout()
    syncObjectTypeLayout()
  } catch (error) {
    if (request !== objectSectionRequest || selectedId !== star.id || container.hidden || !element<HTMLDetailsElement>('object-card-details').open) return
    container.removeAttribute('aria-busy')
    const recovery = createLoadError(section === 'specs' ? 'source notes' : section === 'info' ? 'Info' : 'System',
      () => { void renderActiveObjectSection() })
    if (section === 'specs') element('star-notes').replaceChildren(recovery)
    else container.replaceChildren(recovery)
    console.error(`Could not load object ${section}.`, error)
  }
}

function syncObjectInfoAvailability(): void {
  const toggle = element<HTMLButtonElement>('object-info-toggle')
  const available = selectedId !== null && starInfoAvailable(selectedId)
  toggle.disabled = !available
  toggle.title = available ? 'Info' : 'Info · No data yet'
  toggle.setAttribute('aria-label', toggle.title)
  if (!available && activeObjectSection === 'info') {
    activeObjectSection = 'specs'
    syncObjectSections()
  }
}

function syncObjectSections(): void {
  const details = element<HTMLDetailsElement>('object-card-details')
  for (const section of objectSections) {
    const active = section === activeObjectSection
    element(`object-${section}`).hidden = !active
    element(`object-${section}-toggle`).setAttribute('aria-expanded', String(details.open && active))
  }
  element('known-planets').setAttribute('aria-expanded', String(details.open && activeObjectSection === 'system'))
  element('object-card-toggle').setAttribute('aria-expanded', String(details.open))
  syncSelectedObjectLayout()
  syncObjectTypeLayout()
  void renderActiveObjectSection()
}

for (const section of objectSections) {
  element(`object-${section}-toggle`).addEventListener('click', (event) => {
    event.preventDefault()
    event.stopPropagation()
    const details = element<HTMLDetailsElement>('object-card-details')
    const opening = !details.open || activeObjectSection !== section
    activeObjectSection = section
    details.open = opening
    syncObjectSections()
  }, { signal: events.signal })
}
element('object-card-details').addEventListener('toggle', syncObjectSections, { signal: events.signal })
element('star-name').addEventListener('click', (event) => {
  // WebKit also activates the label after dragging to select its text.
  if (window.getSelection()?.isCollapsed === false) event.preventDefault()
}, { signal: events.signal })
element('object-card-toggle').addEventListener('click', () => {
  const details = element<HTMLDetailsElement>('object-card-details')
  details.open = !details.open
}, { signal: events.signal })
element('remnant-neutron-star').addEventListener('click', () => {
  const remnant = starById(selectedId)?.nebula?.remnant
  const id = (remnant?.neutron_star ?? remnant?.black_hole)?.id
  if (id) void selectTopListObject({ catalog: compactOverlayManifest.id, id, designation: null })
}, { signal: events.signal })
element('remnant-surviving-star').addEventListener('click', () => {
  const star = starById(selectedId)?.nebula?.remnant?.surviving_star
  if (star) void selectTopListObject({ catalog: star.catalog, id: star.id, designation: null })
}, { signal: events.signal })
element('galaxy-black-hole-row').addEventListener('click', () => {
  if (selectedId === 'milky-way') void selectTopListObject({ catalog: compactOverlayManifest.id, id: GALACTIC_CENTER_ID, designation: null })
}, { signal: events.signal })
element('dark-nebula-cloud').addEventListener('click', () => {
  const { parent_cloud_id: cloud, host_nebula: host } = starById(selectedId)?.dark_nebula ?? {}
  if (host) void selectTopListObject({ catalog: nebulaOverlayManifest.id, id: host.id, designation: null })
  else if (cloud) void selectTopListObject({ catalog: molecularCloudOverlayManifest.id, id: cloud, designation: null })
}, { signal: events.signal })
element('parent-remnant').addEventListener('click', () => {
  const remnant = selectedId === null ? undefined : remnantLinks[selectedId]
  if (remnant) void selectTopListObject({ catalog: nebulaOverlayManifest.id, id: remnant.id, designation: null })
}, { signal: events.signal })
element('known-planets-row').addEventListener('click', () => {
  if (element<HTMLButtonElement>('known-planets').disabled) return
  activeObjectSection = 'system'
  element<HTMLDetailsElement>('object-card-details').open = true
  syncObjectSections()
  element('object-system-toggle').focus({ preventScroll: true })
}, { signal: events.signal })
syncObjectSections()

let detailComparisonId: string | undefined
const starComparison = initializeStarComparison({
  context: () => ({ selectedId, unit: distanceUnit, colorMode: starColorMode, band: wavelengthBandId }),
  star: starById,
  system: (id) => starSystems.get(id),
  select: selectStar,
  detailTarget: (metric) => sideDetailStar(metric === 'object-type' ? objectTypeStarId : constellationStarId)?.id,
  update: (showSpecs) => {
    renderSelection()
    if (!showSpecs) {
      syncObjectTypeLayout()
      return
    }
    activeObjectSection = 'specs'
    element<HTMLDetailsElement>('object-card-details').open = true
    syncObjectSections()
  },
  detailAvailable: (metric) => metric === 'constellation'
    ? Boolean(starComparison.other && constellationCardAvailable(starComparison.other))
    : !element<HTMLButtonElement>(COMPARISON_DETAIL_TOGGLES[metric]!).disabled,
  openDetail: (metric) => {
    if (metric === 'object-type') toggleObjectTypeCard(true)
    else if (metric === 'constellation') void toggleConstellationCard(true)
    else element(COMPARISON_DETAIL_TOGGLES[metric]!).click()
  },
}, events.signal)

/** Planet hosts shown in a star's System tab: the star itself, then its system's other components. */
function systemPlanetHosts(star: Star): string[] {
  const ids = new Set([star.id, ...starSystems.get(star.id)?.components.map((component) => component.star.id) ?? []])
  return [...ids].filter((id) => planetCountForStar(id) !== undefined)
}

function renderSystemComponents(system: StarSystem | undefined, selectedComponentId: string): void {
  const group = element('star-components')
  group.hidden = !system
  const preview = element<HTMLCanvasElement>('selected-swatch')
  preview.title = system ? `${system.components.length} cataloged components · illustrative arrangement` : ''
  if (!system) {
    group.replaceChildren()
    delete group.dataset.system
    return
  }
  group.setAttribute('aria-label', `${system.name} components`)
  const key = system.components.map(({ label, star }) => `${label}:${star.id}`).join('|')
  // Retain the buttons while switching components so keyboard focus stays put.
  if (group.dataset.system !== key) {
    group.dataset.system = key
    group.replaceChildren(...system.components.map(({ label, star }) => {
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'star-component'
      button.dataset.componentId = star.id
      const preview = document.createElement('canvas')
      preview.className = 'star-component-icon'
      preview.setAttribute('aria-hidden', 'true')
      button.append(preview, label)
      button.title = star.name
      button.setAttribute('aria-label', `Show ${system.name} ${label}${star.id === 'proxima-centauri' ? ' (Proxima Centauri)' : ''}`)
      return button
    }))
  }
  for (const button of group.querySelectorAll<HTMLButtonElement>('button')) {
    button.setAttribute('aria-pressed', String(button.dataset.componentId === selectedComponentId))
    const component = system.components.find(({ star }) => star.id === button.dataset.componentId)!
    renderSelectedStarPreview(button.querySelector<HTMLCanvasElement>('canvas')!, component.star, starColorMode)
  }
}

element('star-components').addEventListener('click', (event) => {
  const button = (event.target as HTMLElement).closest<HTMLButtonElement>('button[data-component-id]')
  if (!button?.dataset.componentId) return
  event.stopPropagation()
  selectStar(button.dataset.componentId)
}, { signal: events.signal })

function renderSelection(): void {
  if (activeTool === 'builder' && panelIsOpen('tools')) starBuilder?.open()
  const comparisonId = starComparison.other?.id
  if (comparisonId !== detailComparisonId) {
    // A comparison shows both stars directly; leaving it restores the default references.
    radiusReference = comparisonId ? 'origin' : 'auto'
    detailComparisonId = comparisonId
  }
  starComparison.clearColumns()
  const sun = starById('sun')!
  const reference = starById(referenceId) ?? sun
  const star = starById(selectedId)
  if (orbitClusterId !== null && orbitClusterId !== star?.id) showClusterOrbit(null)
  if (star) orientationGlobe.setObject(starDisplayColor(star, starColorMode).getStyle(), star.type === 'black_hole')
  const magnitudeCard = element('magnitude-card')
  if (magnitudeCard.dataset.objectId !== (star?.id ?? '')) {
    magnitudeCard.dataset.objectId = star?.id ?? ''
    magnitudeCard.dataset.visibilityGuide = magnitudeCard.dataset.defaultVisibilityGuide ?? 'eye'
  }
  text('reference-base', reference.name)
  text('visibility-base', visibilityBaseName())
  const visibilityLock = element('visibility-lock')
  visibilityLock.hidden = observerId === NOWHERE.id
  visibilityLock.setAttribute('aria-pressed', String(visibilityLockId !== null))
  visibilityLock.title = visibilityLockId === null ? 'Lock visibility to this object' : 'Unlock visibility'
  visibilityLock.setAttribute('aria-label', visibilityLock.title)
  element('selected-object-card').hidden = !star
  element('star-details').hidden = !star
  syncSelectedObjectLayout()
  syncVisibilityObserverLayout()
  syncViewCenterInset()
  objectList.setSelected(selectedId)
  topLists?.syncSelection()
  updateReferenceControl()
  updateObserverControl()
  renderNeighborhood()
  syncParallax()
  syncLightFronts()
  if (!star) {
    starComparison.render()
    if (!lockedDetailCards.has('planet')) closePlanetCard()
    closeOtherDetailCards('planet')
    element('object-info').replaceChildren()
    infoContentStarId = null
    syncObjectInfoAvailability()
    delete element('inspector').dataset.selectedStar
    element('inspector').style.removeProperty('--selected-star-color')
    text('selection-announcement', 'No object selected.')
    return
  }
  const specs = specValues(star, sun, distanceUnit, wavelengthBandId)
  const distanceReference = (observerView ? starById(observerViewAnchorId) : undefined) ?? reference
  const displayedDistancePc = selectedDistancePc ?? sunRelativeMetrics(star, distanceReference).distancePc
  const color = starDisplayColor(star, starColorMode).getStyle()
  element('inspector').dataset.selectedStar = star.id
  element('inspector').style.setProperty('--selected-star-color', color)
  const system = starSystems.get(star.id)
  text('star-name', system?.name ?? star.name)
  renderSelectedDistance(displayedDistancePc)
  void renderObjectLinks(element('object-links'), star)
  renderSystemComponents(system, star.id)
  const availablePlanetCount = planetCountForStar(star.id) ?? 0
  const knownPlanetCount = planetCountForStar(star.id) ?? star.known_planets ?? 0
  renderSelectedStarPreview(element<HTMLCanvasElement>('selected-swatch'), star, starColorMode, system?.components.map((component) => component.star), knownPlanetCount > 0)
  if (infoContentStarId !== star.id) {
    element('object-info').replaceChildren()
    infoContentStarId = null
  }
  if (element('object-system').dataset.starId !== star.id) {
    element('object-system').replaceChildren()
    element('object-system').dataset.starId = star.id
  }
  const openPlanet = activePlanetId ? planetModules?.properties.planetDescriptionForId(activePlanetId) : undefined
  const planetHosts = systemPlanetHosts(star)
  const ownsOpenPlanet = planetHosts.some((id) => openPlanet?.hostStarId === planetHostId(id))
  if (!lockedDetailCards.has('planet') && !ownsOpenPlanet) closePlanetCard()
  if (!element('planet-card').hidden && ownsOpenPlanet) highlightSystemPlanet(element('object-system'), activePlanetId)
  const systemToggle = element<HTMLButtonElement>('object-system-toggle')
  const systemPlanetCount = planetHosts.reduce((count, id) => count + planetCountForStar(id)!, 0)
  const systemAvailable = Boolean(systemPlanetCount || system)
  systemToggle.disabled = !systemAvailable
  systemToggle.title = systemAvailable ? 'System' : 'System · No data yet'
  systemToggle.setAttribute('aria-label', systemAvailable
    ? `System${system ? `, ${system.components.length} stars` : ''}${systemPlanetCount ? `, ${systemPlanetCount} known planets` : ''}` : systemToggle.title)
  element<HTMLButtonElement>('known-planets').disabled = !availablePlanetCount
  if (!systemAvailable && activeObjectSection === 'system') {
    activeObjectSection = 'specs'
    syncObjectSections()
  }
  syncObjectInfoAvailability()
  if (knownPlanetCount > 0) element<HTMLCanvasElement>('selected-swatch').title = `${knownPlanetCount} known planets · illustrative orbit`
  for (const [id, value] of Object.entries(specs)) if (!SPECS_OWNED_BY_SELECTION.has(id)) showSpec(id, value)
  text('distance-value', specs['distance-toggle']!.text.split(' ')[0]!)
  text('distance-unit', ` ${distanceUnit}`)
  element('distance').classList.toggle('unresolved-measurement', Boolean(specs['distance-toggle']!.unresolved))
  specTooltip('distance', specs['distance-toggle']!)
  element('distance-toggle').setAttribute('aria-label', `Visualize distance and direction of ${star.name}`)
  refreshDistanceCard()
  element('object-type-toggle').setAttribute('aria-label', `Learn about ${describeObject(star).toLowerCase()}`)
  if (!element('object-type-card').hidden) renderObjectTypeCard(sideDetailStar(objectTypeStarId) ?? star)
  element('constellation-row').hidden = star.id === 'sun'
  const constellationAvailable = constellationCardAvailable(star)
  element<HTMLButtonElement>('constellation-toggle').disabled = !constellationAvailable
  element('constellation-toggle').title = constellationAvailable ? `Show ${star.constellation}` : 'Constellation chart not available yet'
  element('constellation-toggle').setAttribute('aria-label', constellationAvailable ? `Explore ${star.constellation} constellation` : `${star.constellation ?? 'Constellation'}: chart not available yet`)
  const constellationTarget = sideDetailStar(constellationStarId) ?? star
  if (!constellationCardAvailable(constellationTarget)) closeConstellationCard()
  else if (!element('constellation-card').hidden) renderConstellationCard(constellationTarget)
  text('known-planets', String(knownPlanetCount))
  element('known-planets').title = 'Show confirmed planets in this system from the adopted NASA Exoplanet Archive snapshot.'
  element('known-planets').setAttribute('aria-label', `Show system with ${knownPlanetCount} known planets`)
  const subtypes = star.subtypes ?? []
  const subtypeDetails = element<HTMLDetailsElement>('object-subtypes-row')
  subtypeDetails.hidden = subtypes.length === 0
  // During a comparison, the comparison column closes these details only when both lists are empty.
  if (!subtypes.length && !starComparison.other) subtypeDetails.open = false
  text('object-subtypes-count', String(subtypes.length))
  element('object-subtypes').replaceChildren(...subtypes.map((subtype) => {
    const item = document.createElement('li')
    const label = document.createElement('strong')
    label.textContent = subtype
    const description = document.createElement('p')
    description.textContent = objectSubtypeDescription(subtype)
    item.append(label, description)
    return item
  }))
  const compact = star.compact
  const compactObject = isCompactObject(star)
  const nebula = star.nebula
  const nebulaObject = isNebulaObject(star)
  const molecularCloud = star.molecular_cloud
  const molecularCloudObject = isMolecularCloudObject(star)
  const darkNebula = star.dark_nebula
  const bubble = star.bubble
  const bubbleObject = isBubbleObject(star)
  const galaxy = star.galaxy
  const galaxyObject = isGalaxyObject(star)
  const cluster = star.cluster
  const clusterObject = isStarClusterObject(star)
  const extendedObject = nebulaObject || molecularCloudObject || bubbleObject || galaxyObject || clusterObject
  element('known-planets-row').hidden = knownPlanetCount === 0 || extendedObject
  element('object-subtypes-empty-row').hidden = subtypes.length > 0 || extendedObject
  const stellarPropertiesHidden = compactObject || extendedObject
  for (const row of document.querySelectorAll<HTMLElement>('.stellar-property')) row.hidden = stellarPropertiesHidden
  for (const row of document.querySelectorAll<HTMLElement>('.compact-property')) row.hidden = !compactObject
  for (const row of document.querySelectorAll<HTMLElement>('.nebula-property')) row.hidden = !nebulaObject
  for (const row of document.querySelectorAll<HTMLElement>('.remnant-property')) row.hidden = !nebula?.remnant
  const parentRemnant = remnantLinks[star.id]
  element('parent-remnant-row').hidden = !parentRemnant
  text('parent-remnant', parentRemnant?.name ?? '')
  element('parent-remnant').setAttribute('aria-label', parentRemnant ? `Select ${parentRemnant.name}` : '')
  element('nebula-model-row').hidden = !isCircumstellarNebula(star)
  element('nebula-illumination-row').hidden = !nebulaObject || !!nebula?.remnant
  for (const row of document.querySelectorAll<HTMLElement>('.molecular-cloud-property')) row.hidden = !molecularCloud
  for (const row of document.querySelectorAll<HTMLElement>('.dark-nebula-property')) row.hidden = !darkNebula
  if (darkNebula?.opacity_class === null) element('dark-nebula-opacity-row').hidden = true
  for (const row of document.querySelectorAll<HTMLElement>('.bubble-property')) row.hidden = !bubbleObject
  for (const row of document.querySelectorAll<HTMLElement>('.galaxy-property')) row.hidden = !galaxyObject
  for (const row of document.querySelectorAll<HTMLElement>('.cluster-property')) row.hidden = !clusterObject
  element('mass-row').hidden = nebulaObject || bubbleObject || galaxyObject || clusterObject || !!darkNebula
  for (const row of document.querySelectorAll<HTMLElement>('.pulsar-property')) row.hidden = star.type !== 'pulsar'
  for (const row of document.querySelectorAll<HTMLElement>('.rotation-property')) row.hidden = star.type === 'black_hole' || !compactObject
  for (const row of document.querySelectorAll<HTMLElement>('.orbit-property')) {
    row.hidden = !compact || (compact.orbital_period_days === null && compact.companion === null)
      || (row.classList.contains('pulsar-property') && star.type !== 'pulsar')
  }
  element<HTMLButtonElement>('spectral-toggle').disabled = star.spectral_type === null || !hrCardAvailable(star)
  element('spectral-toggle').setAttribute('aria-label', `Explore spectral type of ${star.name}`)
  if (element<HTMLButtonElement>('spectral-toggle').disabled) closeSpectralCard()
  else if (!element('spectral-card').hidden) renderSpectralCard(star)
  element<HTMLButtonElement>('temperature-toggle').disabled = !temperatureCardAvailable(star)
  specTooltip('temperature', specs.temperature!, stellarPropertiesHidden)
  element('temperature-toggle').setAttribute('aria-label', `Explore temperature of ${star.name}`)
  if (element<HTMLButtonElement>('temperature-toggle').disabled) closeTemperatureCard()
  else if (!element('temperature-card').hidden) renderTemperatureCard(star)
  element<HTMLButtonElement>('luminosity-toggle').disabled = !luminosityCardAvailable(star)
  specTooltip('luminosity', specs.luminosity!, stellarPropertiesHidden)
  element('luminosity-toggle').setAttribute('aria-label', `Explore bolometric luminosity of ${star.name}`)
  if (element<HTMLButtonElement>('luminosity-toggle').disabled) closeLuminosityCard()
  else if (!element('luminosity-card').hidden) renderLuminosityCard(star)
  const massRange = star.mass_solar === null ? star.stellar_observations?.mass_range : undefined
  if (massRange && 'min_jupiter' in massRange) element('mass').setAttribute('aria-label', `Model mass: ${massRange.min_jupiter} to ${massRange.max_jupiter} Jupiter masses, assuming an age of ${massRange.assumed_age_min_gyr} to ${massRange.assumed_age_max_gyr} billion years.`)
  else element('mass').removeAttribute('aria-label')
  element<HTMLButtonElement>('mass-toggle').disabled = (!massModel(star) && catalogMeasurement(star, 'mass_solar') === null) || !massCardAvailable(star)
  specTooltip('mass', specs.mass!, false, massRange?.scope ?? specs.mass!.title)
  element('mass-toggle').setAttribute('aria-label', `Explore mass of ${star.name}`)
  if (element<HTMLButtonElement>('mass-toggle').disabled) closeMassCard()
  else if (!element('mass-card').hidden) renderMassCard(star)
  element<HTMLButtonElement>('radius-toggle').disabled = star.radius_solar === null || stellarPropertiesHidden
  specTooltip('radius', specs.radius!, stellarPropertiesHidden)
  element('radius-toggle').setAttribute('aria-label', `Compare radius of ${star.name} with origin`)
  if (element<HTMLButtonElement>('radius-toggle').disabled) closeRadiusCard()
  else if (!element('radius-card').hidden) renderRadiusCard(star)
  element<HTMLButtonElement>('metallicity-toggle').disabled = catalogMeasurement(star, 'metallicity_dex') === null || stellarPropertiesHidden
  specTooltip('metallicity', specs.metallicity!, stellarPropertiesHidden)
  element('metallicity-toggle').setAttribute('aria-label', `Explain metallicity of ${star.name}`)
  for (const kind of ['cluster', 'galaxy']) {
    element<HTMLButtonElement>(`${kind}-metallicity-toggle`).disabled = cardMetallicity(star) === null
    element(`${kind}-metallicity-toggle`).setAttribute('aria-label', `Explain metallicity of ${star.name}`)
  }
  if (specToggle('metallicity').disabled) closeMetallicityCard()
  else if (!element('metallicity-card').hidden) renderMetallicityCard(star)
  if (!compact || !pulsarDiagramAvailable(star)) closePulsarCard()
  else if (!element('pulsar-card').hidden) void renderPulsarCard(star)
  if (compact) {
    text('compact-status', compact.confidence === 'confirmed' ? 'Confirmed' : 'Candidate')
    timingText('rotation-period', compact.rotation_period_s, compact.rotation_period_error_s, 's',
      compact.rotation_period_s === null ? '' : ` (${(1 / compact.rotation_period_s).toLocaleString('en-US', { maximumSignificantDigits: 6 })}\u00a0Hz)`)
    element<HTMLButtonElement>('pulsar-toggle').disabled = !pulsarDiagramAvailable(star)
    element('pulsar-toggle').setAttribute('aria-label', `Explore spin and slowdown of ${star.name}`)
    text('pulsar-classes', compact.pulsar_classes.join(' · ') || MISSING_VALUE)
    timingText('period-derivative', compact.period_derivative, compact.period_derivative_error, 's/s')
    text('radio-luminosity', quantity(compact.radio_luminosity_1400_mjy_kpc2, 'mJy kpc²'))
    text('dispersion-measure', quantity(compact.dispersion_measure_pc_cm3, 'pc cm⁻³'))
    text('transverse-speed', quantity(compact.transverse_velocity_kms, 'km/s', 0))
    text('glitch-count', compact.glitch_count === null ? MISSING_VALUE : String(compact.glitch_count))
    // One association per line, with designations such as RX J1856.5-3754 kept whole below their kind.
    text('pulsar-associations', compact.associations.join('\n').replaceAll(': ', ':\n') || MISSING_VALUE)
    text('orbital-eccentricity', quantity(compact.eccentricity, '', 6))
    text('companion-mass-limit', compact.companion_min_mass_solar === null ? MISSING_VALUE
      : `≥ ${companionMass(compact.companion_min_mass_solar)} · median ${companionMass(compact.companion_median_mass_solar!)}`)
    text('characteristic-age', quantity(compact.characteristic_age_yr, 'yr', 0))
    text('surface-field', scientificQuantity(compact.surface_magnetic_field_gauss, 'G'))
    text('spin-down-power', scientificQuantity(compact.spin_down_power_erg_s, 'erg/s'))
    timingText('orbital-period', compact.orbital_period_days, compact.orbital_period_error_days, 'days')
    text('compact-companion', compact.companion ?? MISSING_VALUE)
    text('detection-method', compact.detection_method)
    const source = element<HTMLAnchorElement>('compact-source')
    source.textContent = compact.source_label
    source.href = compact.source_url
  }
  const cloudModel = molecularCloudObject ? cloudExtent(star, starById) : undefined
  selectedCloudModel = { star, model: cloudModel }
  const host = hostNebula(star)
  element('nebula-row').hidden = !nebula && !cloudModel && !host
  if (nebula || cloudModel || host) {
    const [depth, major, minor] = nebula?.shape.semi_axes_pc ?? [0, 0, 0]
    const offsets = nebula?.shape.layer_offsets_pc ?? []
    const deepPc = 2 * depth + (offsets.length ? Math.max(...offsets) - Math.min(...offsets) : 0)
    const extent = (pc: number) => {
      const value = pc * (distanceUnit === 'ly' ? LIGHT_YEARS_PER_PARSEC : 1)
      return value.toLocaleString('en-US', value < 0.1 ? { maximumSignificantDigits: 2 } : { maximumFractionDigits: 1 })
    }
    // A dark cloud inside a nebula has one catalogued size.
    const dimensions = (host ? [2 * darkNebula!.distance_pc * Math.tan(darkNebula!.angular_diameter_arcmin / 120 * Math.PI / 180)]
      : cloudModel?.dimensions ?? [2 * major, 2 * minor, deepPc]).map(extent)
    text('nebula-extent', `${dimensions.join(' × ')} ${distanceUnit}`)
    element('nebula-toggle').setAttribute('aria-label', `Explore the 3D model of ${star.name}`)
    for (const [index, axis] of ['major', 'minor', 'depth'].entries()) {
      element(`nebula-${axis}`).parentElement!.hidden = index >= dimensions.length
      text(`nebula-${axis}`, `${dimensions[index]} ${distanceUnit}`)
    }
    element('nebula-major').previousElementSibling!.textContent = host ? 'Size' : cloudModel ? 'Width' : 'Major axis'
    element('nebula-minor').previousElementSibling!.textContent = cloudModel ? 'Height' : 'Minor axis'
    showNebulaModel(star, cloudModel)
  } else closeNebulaCard()
  if (nebula) {
    const arcsec = Math.max(...nebula.angular_size_arcmin) < 1
    text('nebula-angular-size', nebula.angular_size_arcmin.map((size) => arcsec ? `${Number((60 * size).toFixed(2))}″` : `${Number(size.toFixed(3))}′`).join(' × '))
    if (isCircumstellarNebula(star)) {
      text('nebula-model', nebulaReferenceInBand(star, wavelengthBandId)
        ? 'Reference shape only. No emission data for this band.'
        : nebulaDrawnAs(star.id, wavelengthBandId) ?? nebula.model_note)
    }
    // Named stars a catalog holds link to them; the rest of the text stays plain.
    const illumination: (string | Node)[] = []
    let rest = nebula.illuminating_stars
    for (const link of nebula.illuminating_star_links ?? []) {
      const at = rest.indexOf(link.name)
      if (at < 0) continue
      illumination.push(rest.slice(0, at), catalogStarButton(link))
      rest = rest.slice(at + link.name.length)
    }
    element('nebula-illumination').replaceChildren(...illumination, rest)
    text('nebula-distance-source', nebula.distance_source)
    const source = element<HTMLAnchorElement>('nebula-source')
    source.textContent = nebula.source_label
    source.href = nebula.source_url
  }
  const remnant = nebula?.remnant
  if (remnant) {
    const [youngest, oldest] = remnant.age_yr.map((years) => years.toLocaleString('en-US'))
    text('remnant-age', `${youngest === oldest ? youngest : `${youngest}–${oldest}`} years`)
    element('remnant-age').title = remnant.age_source
    // A remnant that left a black hole reuses the neutron-star row under its own label.
    const neutronStar = remnant.neutron_star ?? remnant.black_hole ?? null
    text('remnant-compact-label', remnant.black_hole ? 'Black hole' : 'Neutron star')
    element('remnant-compact-label').dataset.glossaryTerm = remnant.black_hole ? 'black_hole' : 'neutron_star'
    element('remnant-neutron-star').hidden = !neutronStar
    element('remnant-neutron-star-missing').hidden = !!neutronStar
    text('remnant-neutron-star', neutronStar?.name ?? '')
    text('remnant-neutron-star-missing', MISSING_VALUE)
    element('remnant-neutron-star').setAttribute('aria-label', neutronStar ? `Select ${neutronStar.name}` : '')
    // A remnant whose star survived the explosion has no neutron star to report.
    element('remnant-neutron-star-row').hidden = !neutronStar && !!remnant.surviving_star
    element('remnant-surviving-star-row').hidden = !remnant.surviving_star
    text('remnant-surviving-star', remnant.surviving_star?.name ?? '')
    element('remnant-surviving-star').setAttribute('aria-label', remnant.surviving_star ? `Select ${remnant.surviving_star.name}` : '')
    element('remnant-hot-gas-row').hidden = remnant.hot_gas_kev === null
    text('remnant-hot-gas', remnant.hot_gas_kev === null ? '' : `${(remnant.hot_gas_kev * KELVIN_PER_KEV / 1e6).toLocaleString('en-US', { maximumFractionDigits: 1 })} million K (${remnant.hot_gas_kev} keV)`)
    element('remnant-hot-gas').title = remnant.hot_gas_source ?? ''
    // Outside visible light, a remnant without a shape of its own keeps its visible-light model in the band's colors.
    text('remnant-drawn-as', nebulaDrawnAs(star.id, wavelengthBandId)
      ?? (wavelengthBandId === DEFAULT_WAVELENGTH_BAND ? remnant.drawn_as : 'Shape of the visible-light model in false color'))
  }
  const regions = molecularCloud?.regions ?? darkNebula?.members
  element('cloud-regions-row').hidden = !regions
  if (regions) {
    element('cloud-regions-row').querySelector('dt')!.textContent = darkNebula ? 'Member clouds' : 'Dark clouds'
    element('cloud-regions').replaceChildren(...regions.flatMap((id, i) => {
      const button = catalogStarButton({ id, catalog: molecularCloudOverlayManifest.id, name: starById(id)!.name })
      return i ? [', ', button] : [button]
    }))
  }
  if (molecularCloud) {
    const conversion = distanceUnit === 'ly' ? LIGHT_YEARS_PER_PARSEC : 1
    const format = (value: number, maximumFractionDigits = 1) => (value * conversion).toLocaleString('en-US', { maximumFractionDigits })
    text('molecular-cloud-complex', molecularCloud.complex_name ?? molecularCloud.association?.name ?? 'Unassociated catalog feature')
    element('molecular-cloud-complex').title = molecularCloud.complex_name === null ? molecularCloud.association?.source ?? '' : ''
    text('molecular-cloud-radius', `${format(molecularCloud.equivalent_radius_pc)} ${distanceUnit}`)
    text('molecular-cloud-density', `${molecularCloud.mean_density_cm3.toLocaleString('en-US')} H nuclei/cm³`)
    text('molecular-cloud-peak-density', `${molecularCloud.peak_density_cm3.toLocaleString('en-US')} H nuclei/cm³`)
    text('molecular-cloud-volume', `${(molecularCloud.volume_pc3 * conversion ** 3).toLocaleString('en-US', { maximumFractionDigits: 0 })} ${distanceUnit}³`)
    text('molecular-cloud-resolution', `${molecularCloud.source_voxel_count.toLocaleString('en-US')} one-pc voxels`)
    const source = element<HTMLAnchorElement>('molecular-cloud-source')
    source.textContent = molecularCloud.source_label
    source.href = molecularCloud.source_url
  }
  const projectedDust = !!darkNebula?.geometry?.radius_pc
  element('dark-nebula-model-row').hidden = !projectedDust
  element('dark-nebula-distance-row').hidden = !projectedDust && !darkNebula?.members
  if (darkNebula) {
    const parent = starById(darkNebula.parent_cloud_id)
    element('dark-nebula-host-row').hidden = !!darkNebula.members || (projectedDust && !parent)
    const range = darkNebula.distance_range_pc.map((pc) => Math.round(pc * (distanceUnit === 'ly' ? LIGHT_YEARS_PER_PARSEC : 1)))
    text('dark-nebula-distance-range', `${range.join('–')} ${distanceUnit}`)
    const partOf = darkNebula.host_nebula?.name ?? parent?.name
    element('dark-nebula-cloud').hidden = !partOf
    element('dark-nebula-own-dust').hidden = !!partOf
    text('dark-nebula-cloud', partOf ?? '')
    element('dark-nebula-cloud').setAttribute('aria-label', partOf ? `Select ${partOf}` : '')
    const arcmin = darkNebula.angular_diameter_arcmin
    text('dark-nebula-angular-size', arcmin >= 120 ? `${(arcmin / 60).toLocaleString('en-US')}°` : `${arcmin.toLocaleString('en-US')}′`)
    text('dark-nebula-opacity', darkNebula.opacity_class === null ? '' : `${darkNebula.opacity_class} of 6`)
    for (const [id, label, url] of [['dark-nebula-distance-source', darkNebula.distance_source, darkNebula.distance_url], ['dark-nebula-source', darkNebula.source_label, darkNebula.source_url]] as const) {
      const link = element<HTMLAnchorElement>(id)
      link.textContent = label
      link.href = url
    }
  }
  if (bubble) {
    const conversion = distanceUnit === 'ly' ? LIGHT_YEARS_PER_PARSEC : 1
    const extent = (pc: number) => (pc * conversion).toLocaleString('en-US', { maximumFractionDigits: 0 })
    const [minimum, maximum] = bubble.surface_distance_range_pc
    text('bubble-average-radius', `${extent(bubble.average_radius_pc)} ${distanceUnit}`)
    text('bubble-surface-range', `${extent(minimum)}–${extent(maximum)}${bubble.surface_distance_max_open ? '+' : ''} ${distanceUnit}`)
    const thickness = bubble.shell_thickness_pc
    element('bubble-shell-thickness').parentElement!.hidden = thickness === null
    text('bubble-shell-thickness', thickness === null ? '' : `${extent(thickness)} ${distanceUnit}`)
    const source = element<HTMLAnchorElement>('bubble-source')
    source.textContent = bubble.source_label
    source.href = bubble.source_url
  }
  if (galaxy) renderGalaxyProperties(galaxy)
  if (cluster) renderStarClusterProperties(star, cluster)
  // Sagittarius A* sits at the Milky Way's center; selecting it loads the compact objects when they are filtered out.
  const centralBlackHole = star.id === 'milky-way' ? reviewedCompactSystems.find((system) => system.id === GALACTIC_CENTER_SYSTEM_ID)?.name : undefined
  element('galaxy-black-hole-row').hidden = !centralBlackHole
  text('galaxy-black-hole', centralBlackHole ?? '')
  element('galaxy-black-hole').setAttribute('aria-label', centralBlackHole ? `Select ${centralBlackHole}` : '')
  const systemMagnitudes = star.unresolved_photometry?.johnson_magnitudes
  text('apparent-mag-label', systemMagnitudes ? 'System V (variable)' : 'Apparent mag. (V)')
  for (const row of document.querySelectorAll<HTMLElement>('.system-magnitudes')) row.hidden = !systemMagnitudes || stellarPropertiesHidden
  const infrared = star.stellar_observations?.infrared_photometry
  element('infrared-magnitude-row').hidden = !infrared || stellarPropertiesHidden
  // Leave the hidden row empty, so a comparison column can mark the missing value explicitly.
  if (!infrared) text('infrared-magnitude', '')
  const infraredToggle = element<HTMLButtonElement>('infrared-magnitude-toggle')
  infraredToggle.dataset.magnitudeBand = infrared?.band ?? ''
  infraredToggle.disabled = !magnitudeBand(infrared?.band)
  infraredToggle.setAttribute('aria-label', `Explore ${infrared?.band ?? ''} magnitude of ${star.name}`)
  const bandValueMissing = specs['band-value']!.text === MISSING_VALUE
  element('band-value-row').hidden = bandValueMissing
  if (bandValueMissing) text('band-value', '')
  // Measured magnitudes in the map's band open the magnitude card; fluxes in other bands do not.
  const mapMagnitudeBand = WAVELENGTH_MAGNITUDE_BANDS[wavelengthBandId]
  const bandValueToggle = element<HTMLButtonElement>('band-value-toggle')
  bandValueToggle.dataset.magnitudeBand = mapMagnitudeBand ?? ''
  bandValueToggle.disabled = !mapMagnitudeBand || bandValueMissing || stellarPropertiesHidden
  bandValueToggle.setAttribute('aria-label', mapMagnitudeBand ? `Explore ${mapMagnitudeBand} magnitude of ${star.name}` : '')
  element<HTMLButtonElement>('magnitude-toggle').disabled = !magnitudeCardAvailable(star) || stellarPropertiesHidden
  element('magnitude-toggle').setAttribute('aria-label', `Explore absolute and apparent magnitude of ${star.name}`)
  for (const kind of ['cluster', 'galaxy']) {
    element<HTMLButtonElement>(`${kind}-magnitude-toggle`).disabled = !magnitudeCardAvailable(star)
    element(`${kind}-magnitude-toggle`).setAttribute('aria-label', `Explore absolute and apparent magnitude of ${star.name}`)
  }
  if (specToggle('magnitude').disabled && bandValueToggle.disabled) closeMagnitudeCard()
  else if (!element('magnitude-card').hidden) renderMagnitudeCard(star)
  const designations = objectDesignations(star).sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }))
  element('designations-row').hidden = designations.length === 0
  if (designations.length === 0 && !starComparison.other) element<HTMLDetailsElement>('designations-row').open = false
  element('object-designations').replaceChildren(...designations.map((name) => {
    const item = document.createElement('li')
    item.textContent = name
    return item
  }))
  const sourceNotes = new Set(['spectral_type', 'temperature_k', 'luminosity_solar', 'mass_solar', 'radius_solar',
    'metallicity_dex', 'age_gyr', 'absolute_mag', 'vx_kms', 'vy_kms', 'vz_kms'].map((field) =>
    catalogSourceFor(star, field as Parameters<typeof catalogSourceFor>[1])).filter((source) => source !== undefined))
  const rvSource = radialVelocitySource(star)
  if (rvSource) sourceNotes.add(rvSource)
  const observations = star.stellar_observations
  const observationNotes = new Set([observations?.mass_range, massModel(star), observations?.luminosity_model, observations?.age_range, observations?.temperature_range, observations?.radius_range, observations?.radius_note, observations?.infrared_photometry, observations?.radial_velocity_review, observations?.atmosphere_temperature, observations?.modelled_values?.temperature_k, observations?.modelled_values?.radius_solar]
    .filter((observation) => observation !== undefined)
    .map((observation) => `${'scope' in observation ? observation.scope : observation.reason} ${observation.reference}: ${observation.source_url}`))
  const notes = starDetailsLoaded(star) ? withoutRepeatedSentences([star.notes, ...observationNotes, ...[...sourceNotes].map((source) => `${source.scope} ${source.record.notes ?? ''}`.trim())]) || 'No source notes available.' : 'Loading…'
  element('star-notes').replaceChildren(...clusterMentionLinks(star.id)(notes))
  specsContentStar = starDetailsLoaded(star) ? star : undefined
  starComparison.render()
  const referenceName = distanceReference.id === 'sun' ? 'the Sun' : distanceReference.name
  text('selection-announcement', `${star.name}, ${formatDistance(displayedDistancePc, distanceUnit)} from ${referenceName}.`)
  void renderActiveObjectSection()
}

function renderGalaxyProperties(galaxy: GalaxyDetails): void {
  const significant = (value: number) => Number(value.toPrecision(3)).toLocaleString('en-US')
  const angle = (degrees: number) => degrees < 1 ? `${Number((degrees * 60).toFixed(1))}′` : `${Number(degrees.toFixed(2))}°`
  text('galaxy-classification', `${galaxy.classification} · ${galaxy.morphology}`)
  const size = galaxy.angular_size_deg
  element('galaxy-angular-size-row').hidden = !size
  text('galaxy-angular-size', size ? `${angle(size[0])} × ${angle(size[1])}` : '')
  text('galaxy-diameter', `${significant(galaxy.diameter_pc * (distanceUnit === 'ly' ? LIGHT_YEARS_PER_PARSEC : 1))} ${distanceUnit}`)
  element('galaxy-diameter').title = galaxy.size_source.label
  text('galaxy-diameter-label', galaxy.half_light_diameter ? 'Half-light diameter' : 'Diameter')
  const population = galaxy.population
  const shape = galaxy.spheroid
  const property = (id: string, value: string | undefined, source?: string) => {
    element(`galaxy-${id}-row`).hidden = value === undefined
    text(`galaxy-${id}`, value ?? '')
    element(`galaxy-${id}`).title = source ?? ''
  }
  property('group', galaxy.galaxy_group?.name, galaxy.galaxy_group?.source.label)
  text('galaxy-group-label', galaxy.galaxy_group?.name.endsWith('Cluster') ? 'Galaxy cluster' : 'Galaxy group')
  const apparent = galaxy.apparent_v
  element('galaxy-magnitude-row').hidden = !apparent && !population
  for (const [id, value, source] of [['apparent', apparent && measurement(apparent.value, apparent.error, 'mag', 2), apparent?.source],
    ['absolute', population && measurement(population.absolute_v, population.error_v, 'mag', 2), population?.source]] as const) {
    element(`galaxy-${id}-label`).hidden = element(`galaxy-${id}`).hidden = !value
    text(`galaxy-${id}`, value ?? '')
    element(`galaxy-${id}`).title = source?.label ?? ''
  }
  property('hi', population?.hi_mass_solar ? `${scientificPlanetValue(population.hi_mass_solar, 3)} M☉` : undefined, population?.source.label)
  property('iron', population?.feh !== undefined ? measurement(population.feh, population.feh_error ?? null, 'dex', 2) : undefined, population?.source.label)
  const half = shape?.half_light_radius_pc ?? population?.half_light_radius_pc
  const surface = shape?.surface_brightness_v ?? population?.surface_brightness_v
  property('half', half && !galaxy.half_light_diameter ? formatDistance(half, distanceUnit) : undefined, population?.source.label ?? shape?.source.label)
  property('surface', surface !== undefined ? `${surface} mag/arcsec²` : undefined, population?.source.label ?? shape?.source.label)
  property('angle', shape && `${shape.position_angle_deg}°`, shape?.source.label)
  const count = (value: number) => value >= 1e12 ? `${Number((value / 1e12).toPrecision(2))} trillion` : `${Number((value / 1e9).toPrecision(3))} billion`
  element('galaxy-stars-row').hidden = !galaxy.star_count
  const [fewest, most] = galaxy.star_count ?? [0, 0]
  text('galaxy-stars', fewest === most ? `about ${count(fewest)}` : `${count(fewest).replace(/ \w+$/, '')}–${count(most)}`)
  element('galaxy-stars').title = galaxy.star_count_source?.label ?? ''
  for (const [id, mass] of [['galaxy-mass', galaxy.total_mass], ['galaxy-nucleus', galaxy.black_hole_mass]] as const) {
    element(`${id}-row`).hidden = !mass
    if (!mass) continue
    // One shared power of ten: 1.38 (+0.27, −0.24) × 10¹¹ M☉.
    const power = 10 ** Math.floor(Math.log10(mass.value_solar))
    const scaled = (value: number) => Number((value / power).toFixed(2)).toLocaleString('en-US')
    const exponent = scientificPlanetValue(power, 1).replace(/^1 × /, '')
    text(id, `${scaled(mass.value_solar)} (+${scaled(mass.upper_error_solar)}, −${scaled(mass.lower_error_solar)}) × ${exponent} M☉`)
    text(`${id}-term`, `${mass.scope}. ${mass.source.label}.`)
  }
  const novae = galaxy.nova_rate
  element('galaxy-novae-row').hidden = !novae
  if (novae) {
    const { per_year: rate, lower_error: lower, upper_error: upper } = novae
    text('galaxy-novae', Array.isArray(rate) ? rate.join('–') : lower === upper ? `${rate} ± ${upper}` : `${rate} (+${upper}, −${lower})`)
    text('galaxy-novae-term', `${novae.scope}. ${novae.source.label}.`)
  }
  const velocity = galaxy.radial_velocity_kms
  element('galaxy-velocity-row').hidden = velocity === null
  text('galaxy-velocity', measurement(velocity, galaxy.radial_velocity_error_kms, 'km/s', 1))
  element('galaxy-velocity').title = galaxy.radial_velocity_source?.label ?? ''
  text('galaxy-distance-method', galaxy.distance_method)
  const source = element<HTMLAnchorElement>('galaxy-source')
  source.textContent = galaxy.distance_source.label
  source.href = galaxy.distance_source.url
}

/**
 * Turns mentions of a loaded star cluster into buttons that select it. The cluster's own text stays plain, and so do the
 * separate objects named after it, such as the Pleiades Nebula and the Hyades Stream.
 */
function clusterMentionLinks(selfId: string): (text: string) => (string | Node)[] {
  if (loadedClusters.source !== stars) Object.assign(loadedClusters, { source: stars, clusters: stars.filter((star) => star.cluster) })
  const clusters = new Map(loadedClusters.clusters.filter((star) => star.id !== selfId).map((star) => [star.name, star.id]))
  if (!clusters.size) return (text) => [text]
  const names = [...clusters.keys()].map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  const mention = new RegExp(`\\b(${names.join('|')})\\b(?! (?:Nebula|Stream|Supercluster)\\b)`)
  return (text) => text.split(mention).map((part, index) => index % 2
    ? catalogStarButton({ catalog: starClusterOverlayManifest.id, id: clusters.get(part)!, name: part }) : part)
}
const loadedClusters: { source: Star[] | null; clusters: Star[] } = { source: null, clusters: [] }

/** A button that wraps with the text around it, which a button element cannot. */
function inlineButton(label: string, title: string, activate: () => void): HTMLElement {
  const button = Object.assign(document.createElement('span'), { className: 'constellation-info-link', textContent: label, title, role: 'button', tabIndex: 0 })
  button.addEventListener('click', activate)
  button.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    activate()
  })
  return button
}

/** A button that selects a named star of a bundled catalog. */
function catalogStarButton({ catalog, id, name }: { catalog: string; id: string; name: string }): HTMLElement {
  return inlineButton(name, `Select ${name}`, () => { void selectTopListObject({ catalog, id, designation: null }) })
}

/** Turns the links of Info text into buttons. A link to the selected object stays plain. */
function infoLinks(selfId: string | null): InfoInline {
  return (text) => parseInfoLinks(text).map((part) => {
    if (typeof part === 'string') return part
    const [kind, target = ''] = part.reference.split(':') as [string, string | undefined]
    if (kind === 'object') {
      const [catalog, id] = target.split('/') as [string, string]
      return id === selfId ? part.label : catalogStarButton({ catalog, id, name: part.label })
    }
    if (kind === 'term') return inlineButton(part.label, 'Open in the Glossary', () => openGlossaryTerm(target))
    if (kind === 'planet') return inlineButton(part.label, `Open ${part.label}`, () => { void openSolarSystemLink(target) })
    if (kind === 'moon') return inlineButton(part.label, `Open ${part.label}`, () => { void openSolarSystemLink(...target.split('/') as [string, string]) })
    if (kind === 'constellation') return inlineButton(part.label, `Open ${target} in Constellations`, () => openConstellation(target))
    return inlineButton(part.label, 'Open in Explore', () => openGlossaryTool(part.reference as GlossaryTool))
  })
}

function renderStarClusterProperties(star: Star, cluster: StarClusterDetails): void {
  const extent = (pc: number) => `${formatNumber(pc * (distanceUnit === 'ly' ? LIGHT_YEARS_PER_PARSEC : 1), 1)} ${distanceUnit}`
  const billions = cluster.age_myr >= 1000
  const age = (myr: number) => billions ? String(myr / 1000) : myr.toLocaleString('en-US')
  const error = cluster.age_error_myr === null ? '' : ` ± ${age(cluster.age_error_myr)}`
  text('cluster-age', `${age(cluster.age_myr)}${error} ${billions ? 'billion' : 'million'} years`)
  element('cluster-age').title = `${cluster.age_method}. ${cluster.age_source.label}`
  // Only open clusters count their Gaia members; the others' glow follows their half-light radius.
  const counted = cluster.members_total !== null
  element('cluster-members-row').hidden = !counted
  text('cluster-members', counted ? `${cluster.members_within_tidal_radius!.toLocaleString('en-US')} within the tidal radius, ${cluster.members_total!.toLocaleString('en-US')} in all` : '')
  element('cluster-members').title = cluster.members_source?.label ?? ''
  text('cluster-mass', measurement(cluster.mass_solar, cluster.mass_error_solar, 'M☉', 0))
  text('cluster-mass-term', cluster.tidal_radius_pc === null
    ? 'The combined mass of the cluster’s stars, estimated from its light.'
    : 'The combined mass of the stars within the tidal radius.')
  element('cluster-mass').title = cluster.structure_source.label
  text('cluster-half-member-radius-label', counted ? 'Half the members within' : 'Half the light within')
  text('cluster-half-member-radius-term', counted
    ? 'The distance from the center that holds half of the members within the tidal radius.'
    : 'The distance from the center, as seen on the sky, inside which the cluster gives off half of its light.')
  text('cluster-half-member-radius', extent(cluster.half_member_radius_pc))
  element('cluster-half-member-radius').title = cluster.structure_source.label
  element('cluster-core-radius-row').hidden = cluster.core_radius_pc === null
  text('cluster-core-radius', cluster.core_radius_pc === null ? '' : extent(cluster.core_radius_pc))
  element('cluster-core-radius').title = (cluster.core_radius_source ?? cluster.structure_source).label
  const tidal = cluster.tidal_radius_pc
  element('cluster-tidal-radius-row').hidden = tidal === null
  text('cluster-tidal-radius', tidal === null ? '' : `${extent(tidal)} · ${formatNumber(2 * Math.atan(tidal / cluster.distance_pc) * 180 / Math.PI, 1)}° across the sky`)
  element('cluster-tidal-radius').title = cluster.structure_source.label
  element('cluster-magnitude-row').hidden = cluster.apparent_v === null
  for (const kind of ['apparent', 'absolute'] as const) {
    const value = cluster[`${kind}_v`]
    text(`cluster-${kind}`, measurement(value, cluster[`${kind}_v_error`], 'mag', 2))
    element(`cluster-${kind}`).title = cluster[`${kind}_v_source`]?.label ?? ''
  }
  element('cluster-metallicity-row').hidden = cluster.metallicity_fe_h === null
  text('cluster-metallicity', measurement(cluster.metallicity_fe_h, cluster.metallicity_error_dex, 'dex', 2))
  element('cluster-metallicity').title = cluster.metallicity_source?.label ?? ''
  element('cluster-velocity-row').hidden = cluster.radial_velocity_kms === null
  text('cluster-velocity', measurement(cluster.radial_velocity_kms, cluster.radial_velocity_error_kms, 'km/s', 2))
  element('cluster-velocity').title = cluster.radial_velocity_source?.label ?? ''
  renderClusterOrbit(star)
  const members = cluster.notable_members.flatMap((member, index) => index ? [', ', catalogStarButton(member)] : [catalogStarButton(member)])
  element('cluster-notable-members-row').hidden = members.length === 0
  element('cluster-notable-members').replaceChildren(...members)
  text('cluster-distance-method', cluster.distance_method)
  const source = element<HTMLAnchorElement>('cluster-source')
  source.textContent = cluster.distance_source.label
  source.href = cluster.distance_source.url
}

function renderClusterOrbit(star: Star): void {
  // Super star clusters have no measured space motion to follow.
  element('cluster-orbit-row').hidden = star.vx_kms === null
  if (star.vx_kms === null) return
  const { periodYears, tiltDeg, retrograde, nearestPc, farthestPc } = clusterOrbit(star)
  const published = star.cluster!.orbit
  const period = periodYears >= 1e9 ? `${(periodYears / 1e9).toFixed(1)} billion` : `${Number((periodYears / 1e6).toPrecision(2))} million`
  const value = element('cluster-orbit-value')
  value.textContent = `${period} years · tilted ${Math.round(tiltDeg)}°${retrograde ? ' · retrograde' : ''}`
  value.className = 'unresolved-measurement'
  value.title = `Modelled, not measured: followed from today’s position and motion.${retrograde ? ' Retrograde: against the turn of the Milky Way’s disk.' : ''}`
  const shown = orbitClusterId === star.id
  element('cluster-orbit').setAttribute('aria-pressed', String(shown))
  const distance = (pc: number) => Number((pc * (distanceUnit === 'ly' ? LIGHT_YEARS_PER_PARSEC : 1)).toPrecision(3)).toLocaleString('en-US')
  const rangeValue = element('cluster-orbit-range')
  rangeValue.textContent = `${distance(published?.nearest_pc ?? nearestPc)}–${distance(published?.farthest_pc ?? farthestPc)} ${distanceUnit}`
  rangeValue.className = 'unresolved-measurement'
  element('cluster-orbit').setAttribute('aria-label', `${shown ? 'Hide' : 'Show'} the orbit of ${star.name}: ${value.textContent}, ${rangeValue.textContent}`)
  rangeValue.title = published ? `Modelled, not measured. ${published.source.label}` : 'Modelled, not measured: followed from today’s position and motion.'
}

/** Activates a Specs row anywhere but on its labels, which explain themselves or open the Glossary. */
function onSpecRowClick(id: string, activate: () => void): void {
  element(id).addEventListener('click', (event) => {
    if (!(event.target as Element).closest('.mass-metric-help')) activate()
  }, { signal: events.signal })
}

/** The star cluster whose orbit is on the map; another selection removes it. */
let orbitClusterId: string | null = null
function showClusterOrbit(id: string | null, frame = false): void {
  orbitClusterId = id
  const star = starById(id)
  drawGalacticOrbits(star && frame ? clusterOrbit(star).farthestPc : undefined)
}
/** The orbits Graphs shows on the map, whatever the filters hide. */
let graphOrbits: GraphOrbits | null = null
function showGraphOrbits(orbits: GraphOrbits | null, frame = false): void {
  const toggled = !orbits !== !graphOrbits
  graphOrbits = orbits
  if (toggled) syncGraphsIndicator()
  if (frame && observerView) setObserverViewAnchor(null)
  // The widest orbits reach far beyond; framing them would leave the galaxy tiny.
  drawGalacticOrbits(frame ? 20000 : undefined)
}
/** The selected cluster's three trips, over the trips ahead of each cluster from Graphs in its colors, and fainter its way since today. */
function drawGalacticOrbits(frameRadiusPc?: number): void {
  const star = starById(orbitClusterId)
  const { clusters = [], highlighted = new Set<string>(), years = 0, trips = 1 } = graphOrbits ?? {}
  viewer?.setGalacticOrbits([
    // Highlighted orbits come last, on top of the faint ones.
    ...clusters.filter(({ id }) => id !== star?.id).sort((a, b) => Number(highlighted.has(a.id)) - Number(highlighted.has(b.id))).flatMap((cluster) => {
      const path = tripAhead(cluster, years, trips), color = isRetrograde(path) ? 0xfad64d : 0x4d73f2
      const { width = 1, dot = 2.5, strength = 1 } = !highlighted.size ? {} : highlighted.has(cluster.id) ? { width: 2, dot: 3.5 } : { strength: 0.25 }
      return [...years ? [{ path: tripBehind(cluster, years, trips), color, width, strength: strength * 0.35 }] : [], { path, color, width, dot, strength }]
    }),
    ...star ? [{ path: clusterOrbit(star).path }] : [],
  ], frameRadiusPc)
}
onSpecRowClick('cluster-orbit-row', () => {
  if (selectedId === null) return
  const show = orbitClusterId !== selectedId
  // The whole orbit is only in view from outside.
  if (show && observerView) setObserverViewAnchor(null)
  showClusterOrbit(show ? selectedId : null, show)
  renderSelection()
})

/** The Filter card's types, distance and neighborhood. Its brightness limit leaves the Objects list alone. */
function baseObjectListFilter(selected = selectedId): ObjectListFilter {
  const neighborhood = neighborhoodFilter
  return (star, distancePc) => isObjectMapVisible(star, visibleKeys, selected, observerId, distancePc * LIGHT_YEARS_PER_PARSEC, objectDistanceLimitLy, milkyWayVisible)
    && nakedEyeVisible(star) && (!neighborhood || neighborhood(star, distancePc))
}

/** The objects the Filter card leaves on the map: the listed ones, less any it hides as too faint unless Paint is active. */
function baseMapFilter(selected = selectedId): ObjectListFilter {
  const base = baseObjectListFilter(selected), observer = hideFainterObjects && !paintSettings.size ? starById(observerId) : undefined
  // Without a visibility base, brightness follows the camera, so it narrows nothing here.
  if (!observer) return base
  // Brightness is seen from the observer, while list distances are from the reference. Compact objects stay, as on the map.
  return (star, distancePc) => base(star, distancePc) && (isCompactObject(star) || mapVisibilityTier(star, observer, selected, referenceId, apparentVisualMagnitude(mapVisualMagnitude(star), Math.hypot(
    star.x_pc - observer.x_pc,
    star.y_pc - observer.y_pc,
    star.z_pc - observer.z_pc,
  )) ?? Infinity, magnitudeLimit) !== 'background')
}

function nakedEyeVisible(star: Star): boolean {
  return !nakedEyeRestoreFilter || !(star.nebula || star.cluster || star.galaxy) || NAKED_EYE_EXTENDED_IDS.has(star.id)
}

/** The 3D view's narrowing beyond its own type, distance and brightness tests. */
function mapObjectPredicate(): ObjectListFilter | null {
  // The list already applies the graph and naked-eye filters.
  if (listedObjectsPredicate) return listedObjectsPredicate
  const graph = narrowingFilter()
  if (!nakedEyeRestoreFilter) return graph
  return (star, distancePc) => nakedEyeVisible(star) && (!graph || graph(star, distancePc))
}

function currentNeighborhoodBounds() {
  return neighborhoodBounds(neighborhoodRadiusLy, neighborhoodCenter?.id === 'sun' ? neighborhoodBirthYear : null, new Date().getFullYear())
}

function setNeighborhoodCenter(center: Star | null): void {
  neighborhoodCenter = center
  // A new center becomes the distance card's default reference.
  if (center) distanceReference = 'neighborhood'
  applyNeighborhood()
  refreshDistanceCard()
}

function viewerNeighborhood(): Parameters<StarViewer['setNeighborhood']>[0] {
  if (!neighborhoodCenter) return null
  const { innerLy, outerLy, sphereLy } = currentNeighborhoodBounds()
  return { centerId: neighborhoodCenter.id, innerPc: innerLy / LIGHT_YEARS_PER_PARSEC, outerPc: outerLy / LIGHT_YEARS_PER_PARSEC, spherePc: sphereLy / LIGHT_YEARS_PER_PARSEC }
}

/** The object's map position at the simulated time, as the 3D view moves it. */
function simulatedPosition(star: Star): ReturnType<typeof galacticToWorld> {
  const position = galacticToWorld(star)
  if (simulationYears === 0) return position
  const frame = mapMotionFrame()
  const motions = neighborhoodMotions[frame]
  let motion = motions.get(star)
  if (motion === undefined) motions.set(star, motion = yearlyMotionPc(star, frame))
  return motion ? position.addScaledVector(motion, simulationYears) : position
}

/**
 * The 3D view tracks membership as objects move; the lists, Graphs and Paint follow the simulated time
 * whenever playback is paused. The center itself always stays visible.
 */
function applyNeighborhood(): void {
  const center = neighborhoodCenter
  const { innerLy, outerLy } = currentNeighborhoodBounds()
  const centerPosition = center && simulatedPosition(center)
  neighborhoodFilter = center && ((star) => {
    if (star.id === center.id) return true
    const distanceLy = simulatedPosition(star).distanceTo(centerPosition!) * LIGHT_YEARS_PER_PARSEC
    return distanceLy >= innerLy && distanceLy <= outerLy
  })
  viewer?.setNeighborhood(viewerNeighborhood())
  setActiveIndicator('neighborhood-active', !!center)
  updateObjectListFilter()
  renderNeighborhood()
}

/**
 * The smallest larger nearest-objects catalog expected to reach the distance, else the largest. These catalogs
 * fill a sphere around the Sun, so their reach grows with the cube root of their size.
 */
function catalogReaching(distanceLy: number): typeof sliderCatalogs[number] | undefined {
  const active = sliderCatalogs.find((catalog) => catalog.manifest.id === activeCatalogId)
  if (!active) return undefined
  const larger = sliderCatalogs.filter((catalog) => catalog.manifest.objectCount > active.manifest.objectCount)
  return larger.find((catalog) => catalogReachLy * Math.cbrt(catalog.manifest.objectCount / active.manifest.objectCount) >= distanceLy) ?? larger.at(-1)
}

/** The center a new neighborhood starts from. */
function defaultNeighborhoodCenter(): Star | null {
  return starById(selectedId) ?? starById(referenceId) ?? null
}

function renderNeighborhood(): void {
  if (element('neighborhood-panel').hidden) return
  const center = neighborhoodCenter
  element<HTMLButtonElement>('neighborhood-clear').disabled = !center
  text('neighborhood-center-name', center?.name ?? 'Off')
  element('neighborhood-center-swatch').hidden = !center
  if (center) element('neighborhood-center-swatch').style.background = starDisplayColor(center, starColorMode).getStyle()
  // While off, the button starts a neighborhood again.
  const target = center ? starById(selectedId) : defaultNeighborhoodCenter()
  const recenter = element<HTMLButtonElement>('neighborhood-recenter')
  recenter.hidden = !target || target.id === center?.id
  if (target) {
    text('neighborhood-recenter-name', target.name)
    element('neighborhood-recenter-swatch').style.background = starDisplayColor(target, starColorMode).getStyle()
  }
  const sun = center?.id === 'sun'
  const birthYear = sun ? neighborhoodBirthYear : null
  const { innerLy, outerLy, sphereLy } = currentNeighborhoodBounds()
  // The filter always keeps the center, which lies inside only a sphere, not a birth-year shell.
  const filter = neighborhoodFilter
  element('neighborhood-stars').hidden = !filter
  if (filter) text('neighborhood-star-count', stars.filter((star) => star.type === 'star' && (star.id !== center!.id || innerLy === 0) && filter(star, 0)).length.toLocaleString('en-US'))
  const radius = element<HTMLInputElement>('neighborhood-radius')
  radius.disabled = birthYear !== null
  radius.value = String(Math.min(NEIGHBORHOOD_RADIUS_LY.max, birthYear === null ? neighborhoodRadiusLy : sphereLy))
  const radiusText = birthYear === null ? `${neighborhoodRadiusLy} ly` : `${sphereLy} ± ${outerLy - sphereLy} ly`
  radius.setAttribute('aria-valuetext', radiusText.replace('ly', 'light-years'))
  text('neighborhood-radius-value', radiusText)
  element('neighborhood-birth').hidden = !sun
  element('neighborhood-birth-toggle').setAttribute('aria-pressed', String(birthYear !== null))
  element('neighborhood-birth-label').title = `Light now arriving from these stars set out around ${birthYear ?? 'your birth year'}.`
  // The catalog's coverage and the Filter's visibility distance from the origin still apply.
  const reference = starById(referenceId)
  const reach = (from: Star) => !center ? 0 : Math.hypot(center.x_pc - from.x_pc, center.y_pc - from.y_pc, center.z_pc - from.z_pc) * LIGHT_YEARS_PER_PARSEC + outerLy
  const sunReach = reach(starById('sun')!)
  const larger = sunReach > catalogReachLy ? catalogReaching(sunReach) : undefined
  const catalogButton = element<HTMLButtonElement>('neighborhood-catalog')
  catalogButton.hidden = !larger
  catalogButton.dataset.catalogId = larger?.manifest.id ?? ''
  catalogButton.textContent = larger ? `Load ${larger.manifest.label}` : ''
  const notes = [
    sunReach > catalogReachLy ? `The chosen catalog reaches about ${Math.round(catalogReachLy)} ly from the Sun.` : '',
    reference && reach(reference) > objectDistanceLimitLy ? `Filter hides objects beyond ${objectDistanceLimitLy} ly from ${reference.id === 'sun' ? 'the Sun' : reference.name}.` : '',
  ].filter(Boolean)
  element('neighborhood-limit-note').hidden = !notes.length
  element('neighborhood-limit-note').textContent = notes.join(' ')
}

function spaceshipTopSpeedPc(): number {
  return SPACESHIP_SPEEDS_LY_PER_S[spaceshipSpeedLevel]! / LIGHT_YEARS_PER_PARSEC
}

/** Starts a ship where the camera is, facing where it looks. */
function launchSpaceship(): void {
  if (!viewer || sceneBusy) return
  if (observerView) setObserverViewAnchor(null, false)
  const { position, target } = viewer.getViewState()
  spaceship = createSpaceship(position, target)
  applySpaceship()
}

function applySpaceship(): void {
  if (spaceship) setAutoRotation(null)
  if (spaceship && panelIsOpen('rotation')) {
    setPanelOpen('rotation', false)
    syncPanelLayout()
  }
  viewer?.setSpaceship(spaceship, spaceship ? spaceshipLabels : 'all', spaceshipVisibility, spaceshipBrightness)
  applySpaceshipInput()
  renderSpaceship()
  // Visibility is rated from the ship only while piloting.
  renderSelection()
}

/** Leaving parks the ship in view; boarding flies the camera back into it. */
function setSpaceshipPiloting(piloting: boolean): void {
  if (!spaceship) return
  spaceship.piloting = piloting
  spaceshipKeys.clear()
  spaceshipBoost = false
  setSpaceshipThrottle(0)
  applySpaceship()
}

function applySpaceshipInput(): void {
  const held = (key: SpaceshipKey) => spaceshipKeys.has(key) ? 1 : 0
  const piloting = spaceship?.piloting === true
  viewer?.setSpaceshipInput({
    forward: piloting ? spaceshipThrottle || held('w') - held('s') : 0,
    strafe: piloting ? held('d') - held('a') : 0,
    yaw: piloting ? held('q') - held('e') : 0,
    topSpeedPc: spaceshipTopSpeedPc() * (spaceshipBoost ? 2 : 1),
  })
  for (const keycap of element('spaceship-keys').querySelectorAll<HTMLElement>('[data-key]')) {
    keycap.classList.toggle('is-pressed', spaceshipKeys.has(keycap.dataset.key as SpaceshipKey))
  }
}

function setSpaceshipThrottle(value: number): void {
  spaceshipThrottle = Math.max(-1, Math.min(1, value))
  const throttle = element('spaceship-throttle')
  throttle.style.setProperty('--throttle', String(spaceshipThrottle))
  throttle.setAttribute('aria-valuenow', spaceshipThrottle.toFixed(2))
  applySpaceshipInput()
}

function formatSpeed(pcPerSecond: number): string {
  const value = pcPerSecond * (distanceUnit === 'ly' ? LIGHT_YEARS_PER_PARSEC : 1)
  return `${value.toLocaleString('en-US', { maximumSignificantDigits: 3 })} ${distanceUnit}/s`
}

function renderSpaceship(): void {
  const cardOpen = panelIsOpen('spaceship')
  setActiveIndicator('spaceship-active', spaceship !== null && !cardOpen)
  // The stats tile rests while the ship is parked and returns on boarding.
  element('spaceship-hud').hidden = spaceship?.piloting !== true
  element('spaceship-throttle').hidden = !touchFirstInput.matches || spaceship?.piloting !== true
  element<HTMLButtonElement>('spaceship-clear').disabled = !spaceship
  element<HTMLButtonElement>('spaceship-exit').disabled = !spaceship
  const parked = spaceship?.piloting === false
  text('spaceship-exit-label', parked ? 'Board ship' : 'Exit ship')
  icon('spaceship-exit-icon', parked ? LogIn : LogOut)
  text('spaceship-speed-level-value', formatSpeed(spaceshipTopSpeedPc()))
  element('spaceship-visibility-selected').setAttribute('aria-pressed', String(!spaceshipVisibility))
  element('spaceship-visibility-ship').setAttribute('aria-pressed', String(spaceshipVisibility))
  // Brightness from the selected object is the map's own, so the choice applies only from the ship.
  for (const [id, value] of [['spaceship-brightness-realistic', 'realistic'], ['spaceship-brightness-capped', 'capped']] as const) {
    const button = element<HTMLButtonElement>(id)
    button.setAttribute('aria-pressed', String(spaceshipBrightness === value))
    button.disabled = !spaceshipVisibility
  }
  renderSpaceshipTelemetry(true)
}

/** The navball follows every frame; numbers update ten times a second so they stay readable. */
function renderSpaceshipTelemetry(force = false): void {
  const telemetry = spaceshipTelemetry
  if (!telemetry || !spaceship || element('spaceship-hud').hidden) return
  updateSpaceshipGizmo(telemetry.orientation, telemetry.selectedDirection)
  const now = performance.now()
  if (!force && telemetry.speedPc > 0 && now - spaceshipStatsTime < 100) return
  spaceshipStatsTime = now
  text('spaceship-speed', `${formatDistance(telemetry.speedPc, distanceUnit)}/s`)
  element('spaceship-speed-row').style.setProperty('--spaceship-speed', String(Math.min(1, telemetry.speedPc / spaceshipTopSpeedPc())))
  text('spaceship-target-name', starById(selectedId)?.name ?? 'No selection')
  text('spaceship-target-distance', telemetry.selectedDistancePc === null ? '–' : formatDistance(telemetry.selectedDistancePc, distanceUnit))
  text('spaceship-travelled', formatDistance(telemetry.travelledPc, distanceUnit))
}

/** The Graphs selection and the Top lists filter, either or both. */
function narrowingFilter(): ObjectListFilter | null {
  const graph = graphFilter, list = topListFilter
  return graph && list ? (star, distancePc) => graph(star, distancePc) && list(star, distancePc) : graph ?? list
}

/** The Objects list's filter, or another base filter, narrowed by any Graphs selection or top list. */
function objectListFilter(base = baseObjectListFilter()): ObjectListFilter {
  const narrow = narrowingFilter()
  return narrow ? (star, distancePc) => base(star, distancePc) && narrow(star, distancePc) : base
}

function setGraphFilter(filter: ObjectListFilter | null): void {
  graphFilter = filter
  viewer?.setObjectPredicate(mapObjectPredicate())
  viewer?.setObjectHighlight(graphHighlightActive())
  syncGraphsIndicator()
  updateObjectListFilter()
}

/** A closed Graphs card shows that it filters the map or draws orbits on it. */
function syncGraphsIndicator(): void {
  const indicator = element('graph-filter-active'), label = graphFilter || !graphOrbits ? 'Graph filter active' : 'Cluster orbits shown'
  indicator.setAttribute('aria-label', label)
  indicator.querySelector('.tooltip')!.textContent = label
  setActiveIndicator('graph-filter-active', !!(graphFilter || graphOrbits))
}

/** Graphs rings the objects its selection keeps while Highlight faint objects is on. */
function graphHighlightActive(): boolean {
  return graphFilter !== null && graphsHighlight.getAttribute('aria-pressed') === 'true'
}

function updateObjectListFilter(): void {
  objectList.setFilter(objectListFilter())
  refreshMapObjects()
}

/** Paint and Graphs follow the objects on the map, which the brightness limit can change without changing the list. */
function refreshMapObjects(): void {
  refitPaint()
  graphs?.refresh()
}

/** From inside a nebula its own stars would dazzle, so with one selected, as with nothing, stars shine as from the camera. */
function visibilityBaseId(id: string | null): string {
  return id === null || starById(id)?.nebula ? NOWHERE.id : id
}

function selectStar(id: string | null, recordHistory = true): void {
  if (id !== null && !starIndex.has(id)) return
  if (starComparison.consumeSelection(id)) return
  constellationSelectionRequest++
  if (recordHistory) selectionHistory.record(id)
  selectedDistancePc = null
  selectedId = id
  syncObjectRoute()
  if (id !== null) {
    lastSelectedId = id
    noteTipFeature('select')
  }
  // Nobody observes from a cluster's empty center, where its catalog members would dazzle: the visibility base stays.
  const selectedStar = id === null ? undefined : starById(id)
  if (!observerView && visibilityLockId === null && !(selectedStar?.cluster && clusterHasCatalogMembers(selectedStar, stars))) observerId = visibilityBaseId(id)
  updateObjectListFilter()
  // Moving with selected compares with the selection, so it repaints while it paints or shows its legend.
  if (paintStars && (paintSettings.has('co-moving') || !element('paint-co-moving-body').hidden)) paintVisible()
  renderSelection()
  viewer?.select(id)
  renderFollowState()
  updateSelectionHistoryControls()
  if (releaseConstellationSystems()) void switchCatalog(activeCatalogId, true)
}

/** Names the selected object in the URL and title, unless an Explore card is open. */
function syncObjectRoute(): void {
  routeFollowsSelection = true
  syncRoute()
}

/** An open Explore card names its page in the URL and title. */
function showExplorePage(panel: ExplorePanel, path: string, name: string): void {
  if (!panelIsOpen(panel)) return
  explorePage = { panel, path, title: pageTitle(name) }
  syncRoute()
}

/** Names the open Explore page, or else the selection, in the URL and title without adding browser history entries. */
function syncRoute(): void {
  const star = routeFollowsSelection ? starById(selectedId) : undefined
  const path = explorePage?.path ?? (star ? objectPath(star.id) : '/')
  if (location.pathname !== path) history.replaceState(history.state, '', `${path}${location.search}${location.hash}`)
  document.title = explorePage?.title ?? (star ? pageTitle(star.name) : HOME_TITLE)
  // The served summary describes only the linked page.
  if (path !== routedPath) document.getElementById('page-summary')?.remove()
}

/** Opens a linked object from its catalog, or the default selection when the link names none. */
async function openRoutedObject(): Promise<void> {
  if (routedObjectId === null) return
  // The start catalog keeps the linked object selected when it holds it.
  if (selectedId === null) {
    const load = (id: string) => loadDataShardEntry<ObjectPage | ObjectPageAlias>('object-page', id).catch(() => undefined)
    let id = routedObjectId
    let page = await load(id)
    // The Worker redirects merged records; without it (dev server) the app follows the alias itself.
    if (page && 'canonical' in page) page = await load(id = page.canonical)
    // The visitor may have selected another object meanwhile.
    if (page && 'catalog' in page && selectedId === null) await selectTopListObject({ catalog: page.catalog, id, designation: null })
    if (selectedId === null) selectStar('sirius-a')
    // The map opened around the origin while the linked object loaded.
    if (selectedId === id || selectedId === 'sirius-a') viewer?.showHome()
  }
  if (starById(selectedId)) syncObjectRoute()
}

/** Whether a selection, comparison, anchor or origin uses a star of the system. */
function systemInUse(system: readonly Star[]): boolean {
  const used = new Set([selectedId, referenceId, visibilityLockId, observerViewAnchorId, starComparison.other?.id])
  return system.some((star) => used.has(star.id))
}

/** Forgets chart-selected systems that no selection, comparison, anchor or origin still uses. */
function releaseConstellationSystems(): boolean {
  let released = false
  for (const [id, system] of constellationSelectedSystems) {
    if (systemInUse(system)) continue
    constellationSelectedSystems.delete(id)
    released = true
  }
  return released
}

/** Steps once, or to the nearest `target` in that direction. */
function navigateSelectionHistory(direction: 'back' | 'forward', target?: string): void {
  if (starComparison.waiting) {
    const id = target ?? (direction === 'back' ? selectionHistory.peekBack(selectedStarAvailable) : selectionHistory.peekForward(selectedStarAvailable))
    if (id !== null) selectStar(id)
    return
  }
  const id = selectionHistory[direction](selectedStarAvailable, target)
  if (id !== null) selectStar(id, false)
}

let selectionMenuDirection: 'back' | 'forward' | null = null

function closeSelectionMenu(): void {
  selectionMenuDirection = null
  element('selection-history-menu').hidden = true
}

/** Lists every object in one direction below the selection buttons, nearest first; false when there is none to list. */
function openSelectionMenu(direction: 'back' | 'forward'): boolean {
  const ids = selectionHistory.list(direction, selectedStarAvailable)
  if (!ids.length) return false
  const menu = element('selection-history-menu')
  const title = element('selection-history-menu-title')
  title.textContent = direction === 'back' ? 'Previous selections' : 'Next selections'
  menu.replaceChildren(title, ...ids.map((id) => {
    const star = starById(id)!
    const item = document.createElement('button')
    item.type = 'button'
    item.className = 'scene-context-item selection-history-item'
    item.setAttribute('role', 'menuitem')
    item.tabIndex = -1
    item.dataset.selectionId = id
    const swatch = document.createElement('span')
    swatch.className = 'star-swatch'
    swatch.setAttribute('aria-hidden', 'true')
    swatch.style.background = starDisplayColor(star, starColorMode).getStyle()
    item.append(swatch, star.name)
    return item
  }))
  selectionMenuDirection = direction
  menu.style.left = '0px'
  menu.style.top = '0px'
  menu.style.maxHeight = ''
  menu.hidden = false
  // Hangs below the Previous selection button, right-aligned with it, where its tooltip appears.
  const anchor = element('selection-back').getBoundingClientRect()
  const top = anchor.bottom + 8
  menu.style.maxHeight = `${window.innerHeight - top - 8}px`
  menu.style.top = `${top}px`
  menu.style.left = `${Math.max(8, anchor.right - menu.getBoundingClientRect().width)}px`
  return true
}

function setSelectedAsOrigin(): void {
  if (selectedId !== null) setOrigin(selectedId)
}

function setOrigin(id: string): void {
  if (sceneBusy || id === referenceId || !starIndex.has(id)) return
  referenceId = id
  selectedDistancePc = null
  objectList.setReference(referenceId, objectListFilter())
  // Distance paint measures from the origin, so it repaints even when the same objects stay visible.
  if (paintStars) paintVisible(true)
  graphs?.refresh()
  viewer?.setReference(referenceId)
  renderSelection()
}

function toggleObserverView(): void {
  if (!viewer || (!observerView && selectedId === null)) return
  setObserverViewAnchor(observerView ? null : selectedId)
}

function setObserverViewAnchor(anchorId: string | null, animate = true): void {
  if (!viewer || sceneBusy) return
  if (anchorId !== null && parallaxOpen()) {
    setPanelOpen('insights', false)
    syncPanelLayout()
  }
  if (anchorId !== null) {
    if (!starIndex.has(anchorId)) return
    viewer.setObserverFrame(observerFrame(anchorId))
    observerView = viewer.setObserverView(true, anchorId, undefined, animate)
    observerViewAnchorId = observerView ? anchorId : null
    if (observerView) observerId = anchorId
  } else {
    // Without a selection, leaving selects the observed-from object, so the reset view frames it.
    if (selectedId === null && observerViewAnchorId !== null) selectStar(observerViewAnchorId)
    observerView = viewer.setObserverView(false, undefined, undefined, animate)
    observerViewAnchorId = null
    viewer.setObserverFrame(null)
    if (visibilityLockId !== null) observerId = visibilityLockId
    else if (selectedId !== null) observerId = visibilityBaseId(selectedId)
    viewer.setVisibility(observerId, magnitudeLimit, hideFainterObjects)
    setNakedEyeView(false)
  }
  updateObjectListFilter()
  renderSelection()
  renderFollowState()
}

function toggleVisibilityLock(): void {
  if (visibilityLockId === null) visibilityLockId = observerId
  else {
    visibilityLockId = null
    if (!observerView) observerId = visibilityBaseId(selectedId)
    viewer?.setVisibility(observerId, magnitudeLimit, hideFainterObjects)
    updateObjectListFilter()
  }
  viewer?.setVisibilityLocked(visibilityLockId !== null)
  renderSelection()
}



function renderDistances(): void {
  element<HTMLInputElement>(`unit-${distanceUnit}`).checked = true
  renderGridScale(currentGridScale)
  objectList.setDistanceUnit(distanceUnit)
  graphs?.refresh()
  if (viewerDistancePc !== null) renderViewerDistance(viewerDistancePc)
  renderSelection()
}

/** The objects whose designations are loading for search. */
let searchPreparingFor: typeof stars | null = null
/** Names search at once; designations join it when this finishes, starting from the first focus on the search box. */
async function prepareObjectSearch(): Promise<void> {
  const loadedStars = stars
  // Every keystroke asks; one load and index rebuild serves them all.
  if (searchPreparingFor === loadedStars || loadedStars.every(designationsAvailable)) return
  const layers = [activeCatalogId, ...additiveCatalogIds(activeCatalogId)]
  const catalogIds = layers.flatMap((id) => {
    const base = catalogs.find((catalog) => catalog.manifest.id === id)?.manifest.extends
    return base ? [base, id] : [id]
  })
  searchPreparingFor = loadedStars
  try {
    await Promise.all(catalogIds.map(loadCatalogDesignations))
    // Rows added from other catalogs, such as a selected constellation star's system, bring their own.
    await Promise.all(loadedStars.filter((star) => !designationsAvailable(star)).map(loadStarDetails))
    if (loadedStars === stars) objectList.refreshSearch()
  } catch (error) {
    console.error('Could not load object designations for search.', error)
  } finally {
    if (searchPreparingFor === loadedStars) searchPreparingFor = null
  }
}

// Toggling a switch back and forth repeats the same merge of unchanging payloads.
const MERGED_CATALOG_LAYERS_KEPT = 4
const mergedLayerCache = new Map<string, Star[]>()
function mergedCatalogLayers(id: string, selected: Star[], ...layers: Star[][]): Star[] {
  const key = `${id}:${layers.map((layer) => layer.length > 0).join()}`
  let merged = mergedLayerCache.get(key)
  if (merged) mergedLayerCache.delete(key)
  else merged = layers.reduce(mergeCatalogStars, selected)
  mergedLayerCache.set(key, merged)
  if (mergedLayerCache.size > MERGED_CATALOG_LAYERS_KEPT) mergedLayerCache.delete(mergedLayerCache.keys().next().value!)
  return merged
}

async function switchCatalog(id: string, refresh = false): Promise<void> {
  if (id === activeCatalogId && !refresh) return
  const definition = catalogs.find((catalog) => catalog.manifest.id === id)
  if (!definition) return
  const request = ++catalogRequest
  sceneStatus('Loading…', true)
  let nextStars: Star[], reachLy: number, nebulaMap: typeof import('./nebula-map') | undefined
  try {
    const additive = additiveCatalogIds(id)
    const loadAdditive = (catalogId: string) => additive.includes(catalogId)
      ? catalogs.find((catalog) => catalog.manifest.id === catalogId)!.load() : Promise.resolve([])
    const [selectedCatalog, westernConstellationCatalog, nakedEyeCatalog, notableDistantCatalog, overlays, galaxies, loadedNebulaMap] = await Promise.all([
      definition.load(),
      loadAdditive(WESTERN_CONSTELLATION_CATALOG_ID),
      loadAdditive(NAKED_EYE_CATALOG_ID),
      loadAdditive(NOTABLE_DISTANT_CATALOG_ID),
      Promise.all(objectOverlays.map(({ types, load }) => types.some((type) => visibleKeys.has(type)) ? load() : [])),
      // A few records, always loaded: the Galaxies filter shows and hides them without a reload.
      loadGalaxies(),
      NEBULA_OBJECT_TYPES.some((type) => visibleKeys.has(type)) ? import('./nebula-map') : undefined,
    ])
    reachLy = selectedCatalog.reduce((farthest, star) => Math.max(farthest, Math.hypot(star.x_pc, star.y_pc, star.z_pc)), 0) * LIGHT_YEARS_PER_PARSEC
    const withConstellationStars = mergedCatalogLayers(id, selectedCatalog, westernConstellationCatalog, nakedEyeCatalog, notableDistantCatalog)
    nextStars = [...withConstellationStars, ...overlays.flat(), ...galaxies]
    nextStars = mergeCatalogStars(nextStars, [...constellationSelectedSystems.values(), ...topListSystems.values()].flat())
    // A nebula picked from a list shows even while its type is off.
    nebulaMap = loadedNebulaMap ?? (nextStars.some(({ nebula }) => nebula) ? await import('./nebula-map') : undefined)
  } catch (error) {
    if (request !== catalogRequest) return
    console.error('Could not load the map data.', error)
    catalogError(error)
    renderCatalogRange(activeCatalogId)
    sceneStatus(viewer ? null : '')
    if (!viewer) {
      element('scene-status').replaceChildren(createLoadError('the map data', () => {
        void switchCatalog(id, true).then(openRoutedObject)
      }, error))
    }
    return
  }
  if (request !== catalogRequest) return
  element('catalog-error').hidden = !catalogErrors.length
  const retainedView: ViewerViewState | undefined = viewer?.getViewState()
  const retained = catalogSelection(nextStars, selectedId, observerId)
  viewer?.dispose()
  viewer = undefined
  // Source details hydrate only the current scene, never the memoized map payload.
  stars = nextStars.map((star) => ({ ...star }))
  starIndex = new Map(stars.map((star) => [star.id, star]))
  catalogReachLy = reachLy
  constellationBrowser?.refresh()
  starSystems = indexStarSystems(stars)
  activeCatalogId = id
  selectedDistancePc = null
  selectedId = retained.selectedId
  observerId = retained.observerId
  if (visibilityLockId !== null && !starIndex.has(visibilityLockId)) visibilityLockId = null
  if (!observerView && visibilityLockId === null && starById(selectedId)?.nebula) observerId = NOWHERE.id
  if (observerViewAnchorId && !starIndex.has(observerViewAnchorId)) {
    observerView = false
    observerViewAnchorId = null
  }
  referenceId = starIndex.has(referenceId) ? referenceId : 'sun'
  text('catalog-epoch', `J${definition.manifest.epoch.toFixed(1)}`)
  renderCatalogRange(id)
  element<HTMLInputElement>('object-search').value = ''
  // A catalog without the center turns the neighborhood off, before the new objects are filtered.
  if (neighborhoodCenter && !starIndex.has(neighborhoodCenter.id)) {
    neighborhoodCenter = null
    neighborhoodFilter = null
    setActiveIndicator('neighborhood-active', false)
  }
  objectList.setStars(stars, distanceUnit, selectedId, referenceId, objectListFilter())
  renderDistances()
  try {
    viewer = createStarViewer(element('scene'), stars, {
      onInteraction: onSceneInteraction,
      onSelect: selectStar,
      onSolarSystemBody: (id) => void openSkyBody(id),
      onConstellation: showConstellationBesideObserver,
      onObserverZoom(pinched) {
        // A pinch's first finger closed the card like any touch on the sky; its reset button has to stay in reach.
        if (pinched && pressClosedObserver) {
          pressClosedObserver = false
          setPanelOpen('observer', true)
          syncPanelLayout()
        }
        observerZoomChanged()
      },
      onHover: (id) => starComparison.hover(id),
      onContextMenu: openSceneContextMenu,
      onSelectedDistance(distancePc) {
        selectedDistancePc = distancePc
        if (distancePc !== null && selectedId !== null) renderSelectedDistance(distancePc)
      },
      onViewerDistance: renderViewerDistance,
      onCameraTurn(orientation, selectedOffset) {
        cameraOrientation = orientation
        graphs?.turn(orientation)
        orientationGlobe.update(orientation, selectedOffset)
      },
      onGridScale: renderGridScale,
      onSpaceship(telemetry) {
        spaceshipTelemetry = telemetry
        renderSpaceshipTelemetry()
      },
      onStatus: sceneStatus,
      onHdNebulaeFailed: () => {
        setHdNebulae(false)
        showNotice('High definition nebulae were too much for the graphics card and are now off.', true)
      },
      colorMode: starColorMode,
      starStyle,
      starBrightness,
      faintStars,
      shader,
      wavelengthBand: wavelengthBandId,
      wavelengthBoost,
      earthOrbitDate: earthOrbitDateForMode(earthOrbitMode),
      milkyWayVisible,
      oortCloudVisible,
      visibilityCone: visibilityConeView(),
      nebulaMap,
    })
  } catch (error) {
    console.error('Could not create the 3D viewer.', error)
    sceneStatus('3D graphics are unavailable on this device. The object catalog and details are still available.')
    return
  }
  viewer.setDistanceUnit(distanceUnit)
  viewer.setReference(referenceId)
  viewer.setVisibilityLocked(visibilityLockId !== null)
  syncViewCenterInset()
  viewer.select(selectedId, false)
  const created = viewer
  // Each of these alone would recompute every object's visibility, size and label rank.
  created.batch(() => {
    created.setVisibility(observerId, magnitudeLimit, hideFainterObjects)
    created.setObjectDistanceLimit(objectDistanceLimitLy)
    created.setObjectFilter([...visibleKeys])
    created.setObjectPredicate(mapObjectPredicate())
    created.setObjectHighlight(graphHighlightActive())
    created.setObjectRings(topListRings)
    created.setFaintHighlight(highlightFaintObjects)
    created.setOriginAlwaysVisible(originAlwaysVisible)
    created.setNeighborhood(viewerNeighborhood())
    created.setLabelLimit(labelLimit)
    created.setLabelStyle(labelStyle)
    created.setMotionArrowsVisible(motionArrowsVisible)
    drawGalacticOrbits()
    applyMotionFrame()
    created.setMotionYears(motionYears)
    created.setFollowSelection(followSelection)
    created.setSimulationYears(simulationYears)
    created.setSimulationPlaying(simulationPlaying)
    created.setPowerSavingMode(powerSavingMode)
    created.setHdNebulae(hdNebulae && hdNebulaeAwake)
    created.setRenderStatsListener(renderStatsVisible ? showRenderStats : null)
    created.setSolarSystemSkyVisible(observerPlanetsVisible)
    applyObserverConstellations()
    applyAutoRotation()
    created.setGridVisible(gridVisible)
    created.setSkyGrid(skyGridMode)
    created.setMapGuidesVisible(!demoTour || demoUi)
    created.setStarPaintZoomShrink(paintZoomShrink)
    paintVisible(true)
  })
  // Filtering changes the visible objects, not the camera, including the initial overview.
  if (retainedView) {
    viewer.setViewState({ ...retainedView, home: false })
  }
  viewer.setObserverFrame(observerFrame())
  observerView = viewer.setObserverView(observerView, observerViewAnchorId ?? undefined, retainedView?.observerRollRadians)
  viewer.setObserverZoom(observerZoomOf(retainedView), false)
  if (!observerView) observerViewAnchorId = null
  if (spaceship) applySpaceship()
  sceneStatus(null)
  if (hdNebulaeCrashed) showNotice('Star View closed unexpectedly while loading a high definition nebula, so they are now off.', true)
  hdNebulaeCrashed = false
}

function catalogError(error: unknown): void {
  text('catalog-error', error instanceof Error ? error.message : String(error))
  element('catalog-error').hidden = false
}

const filterTiles = element('filter-tiles')
const galaxiesTile = element('milky-way-visible').closest('section')!

function noDataHint(id: string, input: HTMLInputElement): HTMLSpanElement {
  const hint = document.createElement('span')
  hint.className = 'filter-hint'
  hint.id = id
  hint.textContent = 'No data yet'
  input.setAttribute('aria-describedby', id)
  return hint
}

// Each category is a tile: its switch in the banner, a button that turns on everything in it, and its types below.
for (const category of FILTER_CATEGORIES) {
  const available = categoryAvailable(category.id, availableKeys)
  const tile = document.createElement('section')
  tile.className = 'planet-atmosphere filter-tile'
  tile.dataset.filterTile = category.id
  tile.setAttribute('aria-label', category.label)
  const heading = document.createElement('div')
  heading.className = 'filter-tile-heading'
  const input = document.createElement('input')
  input.id = `category-${category.id}`
  input.type = 'checkbox'
  input.setAttribute('role', 'switch')
  input.setAttribute('aria-label', category.label)
  input.dataset.category = category.id
  input.disabled = !available
  const toggle = document.createElement('label')
  toggle.className = 'filter-toggle'
  toggle.classList.toggle('is-unavailable', !available)
  toggle.htmlFor = input.id
  const toggleText = document.createElement('span')
  toggleText.className = 'toggle-text'
  const toggleName = document.createElement('span')
  toggleName.className = 'mass-metric-help'
  toggleName.textContent = category.label
  toggleText.append(toggleName)
  if (!available) toggleText.append(noDataHint(`${input.id}-hint`, input))
  toggle.append(toggleText)
  const tooltip = document.createElement('span')
  tooltip.id = `${input.id}-tooltip`
  tooltip.className = 'tooltip mass-metric-tooltip'
  tooltip.setAttribute('role', 'tooltip')
  tooltip.textContent = category.description
  input.setAttribute('aria-describedby', available ? tooltip.id : `${input.id}-hint ${tooltip.id}`)
  const all = document.createElement('button')
  Object.assign(all, { type: 'button', className: 'panel-lock quiet-button', title: `Show all ${category.label.toLowerCase()}` })
  all.setAttribute('aria-label', all.title)
  all.dataset.enableCategory = category.id
  all.append(createElement(ListChecks, { width: 18, height: 18, 'stroke-width': 1.7, 'aria-hidden': 'true' }))
  const control = document.createElement('span')
  control.className = 'switch-control'
  const track = document.createElement('span')
  track.className = 'switch-track'
  track.setAttribute('aria-hidden', 'true')
  control.append(input, track)
  heading.append(toggle, tooltip, all, control)
  attachPopoverTooltip(toggleName, tooltip, undefined, input)

  const options = document.createElement('div')
  options.className = 'filter-options'
  options.setAttribute('role', 'group')
  options.setAttribute('aria-label', `${category.label} types`)
  for (const subtype of category.subtypes) {
    const option = document.createElement('label')
    option.className = 'object-type-option'
    const checkbox = document.createElement('input')
    checkbox.type = 'checkbox'
    checkbox.name = 'object-type'
    checkbox.dataset.filterKey = subtype.key
    checkbox.setAttribute('aria-label', subtype.label)
    const name = document.createElement('span')
    name.textContent = subtype.label
    option.append(checkbox, name)
    if ((COMPACT_OBJECT_TYPES as readonly string[]).includes(subtype.key)) {
      // The shape this type takes on the map.
      const shape = document.createElement('span')
      shape.className = 'remnant-shape'
      shape.dataset.remnant = subtype.key
      shape.setAttribute('aria-hidden', 'true')
      shape.style.color = starDisplayColor({ type: subtype.key as Star['type'], temperature_k: null, spectral_type: null }).getStyle()
      option.append(shape)
    }
    if (!availableKeys.has(subtype.key)) {
      option.classList.add('is-unavailable')
      option.append(noDataHint(`type-${subtype.key}-hint`, checkbox))
    }
    options.append(option)
  }
  const body = document.createElement('div')
  body.className = 'filter-tile-body'
  if (category.id === 'compact_objects') {
    // The catalog controls stay in view; the types fold away below them.
    const types = document.createElement('details')
    types.className = 'filter-dropdown'
    const summary = document.createElement('summary')
    const count = document.createElement('span')
    count.className = 'filter-tile-count'
    summary.append(Object.assign(document.createElement('span'), { textContent: 'Object types' }), count)
    types.append(summary, options)
    body.append(element('compact-object-catalogs'), types)
  } else body.append(options)
  tile.append(heading, body)
  filterTiles.insertBefore(tile, galaxiesTile)
}

function renderObjectFilter(): void {
  for (const tile of filterTiles.querySelectorAll<HTMLElement>('[data-filter-tile]')) {
    const category = FILTER_CATEGORIES.find((candidate) => candidate.id === tile.dataset.filterTile)!
    const toggle = tile.querySelector<HTMLInputElement>('input[data-category]')!
    toggle.checked = !toggle.disabled && filterCategories.has(category.id)
    tile.classList.toggle('is-off', !toggle.checked)
    for (const input of tile.querySelectorAll<HTMLInputElement>('input[data-filter-key]')) {
      const key = input.dataset.filterKey as FilterKey
      input.checked = availableKeys.has(key) && filterSubtypes.has(key)
      input.disabled = !availableKeys.has(key) || !toggle.checked
    }
    const keys = new Set(category.subtypes.map((subtype) => subtype.key).filter((key) => availableKeys.has(key)))
    const shown = new Set([...keys].filter((key) => filterSubtypes.has(key)))
    const catalogsShown = category.id !== 'compact_objects' || (showWesternConstellationStars && showNakedEyeStars && showNotableDistantStars)
    tile.querySelector<HTMLButtonElement>('[data-enable-category]')!.disabled = toggle.disabled || (toggle.checked && shown.size === keys.size && catalogsShown)
    const count = tile.querySelector('.filter-tile-count')
    if (count) count.textContent = filterSummary(shown, keys)
  }
  const compactShown = filterCategories.has('compact_objects')
  for (const input of element('compact-object-catalogs').querySelectorAll('input')) input.disabled = !compactShown
}

function enableFilterCategory(id: FilterCategoryId): void {
  filterCategories.add(id)
  for (const { key } of FILTER_CATEGORIES.find((category) => category.id === id)!.subtypes) if (availableKeys.has(key)) filterSubtypes.add(key)
  if (id === 'compact_objects' && !(showWesternConstellationStars && showNakedEyeStars && showNotableDistantStars)) {
    showWesternConstellationStars = showNakedEyeStars = showNotableDistantStars = true
    visibleKeys = effectiveFilterKeys(filterCategories, filterSubtypes, availableKeys)
    syncFilterInputs()
    void switchCatalog(activeCatalogId, true)
    return
  }
  applyObjectFilter()
}

function applyObjectFilter(): void {
  const previous = visibleKeys
  visibleKeys = effectiveFilterKeys(filterCategories, filterSubtypes, availableKeys)
  renderObjectFilter()
  const overlayChanged = objectOverlays.some(({ types }) =>
    types.some((type) => previous.has(type)) !== types.some((type) => visibleKeys.has(type)))
    // Pulsars also load their companions from the notable distant catalog.
    || (!showNotableDistantStars && compactObjectsVisible(previous) !== compactObjectsVisible(visibleKeys))
  if (overlayChanged) {
    void switchCatalog(activeCatalogId, true)
    return
  }
  updateObjectListFilter()
  viewer?.setObjectFilter([...visibleKeys])
}

renderObjectFilter()

const catalogRange = element<HTMLInputElement>('catalog-range')
catalogRange.max = String(Math.max(0, sliderCatalogs.length - 1))
element('catalog-range-markers').replaceChildren(...sliderCatalogs.map((catalog, index) => {
  const marker = document.createElement('span')
  marker.textContent = String((startupIndex.catalogObjectCounts as Record<string, number>)[catalog.manifest.id])
  marker.style.left = `${index / Math.max(1, sliderCatalogs.length - 1) * 100}%`
  return marker
}))

function previewCatalogRange(index: number): void {
  const manifest = sliderCatalogs[index]?.manifest
  if (!manifest) return
  catalogRange.setAttribute('aria-valuetext', manifest.label)
}

function renderCatalogRange(id: string): void {
  const index = sliderCatalogs.findIndex((catalog) => catalog.manifest.id === id)
  if (index < 0) return
  catalogRange.value = String(index)
  previewCatalogRange(index)
}

const objectList = new ObjectList(element('star-list'), selectStar, (shown, total) => {
  text('catalog-count', `${shown.length}/${total}`)
  listedObjects = shown
  // A new reference distance reorders the list without changing which objects the map shows.
  const ids = listedObjectIds
  if (ids && (shown.length !== ids.size || !shown.every(({ star }) => ids.has(star.id)))) setListedObjectsFilter(true)
}, element('object-database'))

/** Limits the 3D view to the objects the Objects list shows, following its search and column filters. */
function setListedObjectsFilter(enabled: boolean): void {
  const ids = enabled ? new Set(listedObjects.map(({ star }) => star.id)) : null
  listedObjectIds = ids
  listedObjectsPredicate = ids && ((star) => ids.has(star.id))
  viewer?.setObjectPredicate(mapObjectPredicate())
  element('objects-filter').setAttribute('aria-pressed', String(enabled))
  setActiveIndicator('objects-filter-active', enabled)
}
objectList.setColorMode(starColorMode)

function setSavedViewsStatus(message: string): void {
  const status = element('saved-views-status')
  status.textContent = message
  const input = element<HTMLInputElement>('save-view-name')
  input.placeholder = message || 'Name this view'
  input.title = message
  input.toggleAttribute('data-status', Boolean(message))
}

function writeSavedViews(next: SavedView[]): boolean {
  try {
    localStorage.setItem(SAVED_VIEWS_STORAGE_KEY, JSON.stringify(next))
    savedViews = next
    updateBrowserDataSize()
    return true
  } catch {
    setSavedViewsStatus('Could not write saved views to browser storage')
    return false
  }
}

function closeSavedViewContextMenu(restoreFocus = false): void {
  const menu = element('saved-view-context-menu')
  menu.hidden = true
  element('saved-view-context-backdrop').hidden = true
  element('app').inert = false
  element('views-panel').removeAttribute('data-context-menu-open')
  delete menu.dataset.savedViewId
  savedViewMenuRow?.setAttribute('aria-expanded', 'false')
  if (restoreFocus && savedViewMenuRow?.isConnected) savedViewMenuRow.focus()
  savedViewMenuRow = null
}

/** Opens the saved view menu; a mouse click or Enter leaves deleting to the context menu, which touch cannot summon. */
function openSavedViewContextMenu(row: HTMLTableRowElement, x: number, y: number, withDelete = true): void {
  const savedView = savedViews.find((candidate) => candidate.id === row.dataset.savedViewId)
  if (!savedView) return
  closeSavedViewContextMenu()
  const menu = element('saved-view-context-menu')
  const load = element<HTMLButtonElement>('saved-view-context-load')
  const remove = element<HTMLButtonElement>('saved-view-context-delete')
  load.textContent = `Load '${savedView.name}'`
  element('saved-view-context-overwrite').textContent = `Overwrite '${savedView.name}' with this view`
  element('saved-view-context-copy').textContent = `Copy '${savedView.name}' as link`
  remove.textContent = `Delete '${savedView.name}'`
  remove.hidden = !withDelete
  menu.dataset.savedViewId = savedView.id
  savedViewMenuRow = row
  row.setAttribute('aria-expanded', 'true')
  menu.style.left = '0px'
  menu.style.top = '0px'
  menu.hidden = false
  element('saved-view-context-backdrop').hidden = false
  element('app').inert = true
  element('views-panel').setAttribute('data-context-menu-open', '')
  const bounds = menu.getBoundingClientRect()
  menu.style.left = `${Math.max(8, Math.min(x, window.innerWidth - bounds.width - 8))}px`
  menu.style.top = `${Math.max(8, Math.min(y, window.innerHeight - bounds.height - 8))}px`
  load.focus({ preventScroll: true })
}

function closeSceneContextMenu(): void {
  element('scene-context-menu').hidden = true
  element('scene-context-backdrop').hidden = true
  element('app').inert = false
  viewer?.setControlsEnabled(true)
  sceneMenuTargetId = sceneMenuPointerId = null
  highlightSceneMenuItem(null)
}

function openSceneContextMenu(id: string, x: number, y: number, held: PointerEvent | null): boolean {
  const target = starById(id)
  // Without a selection the menu measures and compares against the origin.
  const selected = starById(selectedId) ?? starById(referenceId)
  if (!target || !selected) return false
  noteTipFeature('object-menu')
  const distancePc = id === selected.id ? null : viewer?.distanceBetween(id, selected.id) ?? null
  const compare = element('scene-context-compare')
  const origin = element('scene-context-origin')
  compare.hidden = !starComparison.canCompare(id, selected.id)
  origin.hidden = sceneBusy || id === referenceId
  // Matches the observer control: a piloted ship owns the camera, and the current anchor is already observed from.
  const observe = element('scene-context-observe')
  observe.hidden = sceneBusy || spaceship?.piloting === true || (observerView && id === observerViewAnchorId)
  element('scene-context-distance').hidden = distancePc === null
  if (compare.hidden && origin.hidden && observe.hidden && distancePc === null) return false
  const menu = element('scene-context-menu')
  for (const object of menu.querySelectorAll<HTMLElement>('[data-scene-context-object]')) {
    const star = object.dataset.sceneContextObject === 'target' ? target : selected
    object.querySelector<HTMLElement>('.star-swatch')!.style.background = starDisplayColor(star, starColorMode).getStyle()
    object.lastElementChild!.textContent = star.name
  }
  if (distancePc !== null) text('scene-context-distance-value', formatDistance(distancePc, distanceUnit))
  sceneMenuTargetId = id
  sceneMenuPointerId = held?.pointerId ?? null
  sceneMenuPress = { x, y }
  menu.style.left = '0px'
  menu.style.top = '0px'
  menu.hidden = false
  element('scene-context-backdrop').hidden = false
  element('app').inert = true
  viewer?.setControlsEnabled(false)
  const bounds = menu.getBoundingClientRect()
  // A finger would cover a menu to its right, so touch opens below left of it; a mouse opens below right.
  const touch = held?.pointerType === 'touch'
  const left = touch ? x - bounds.width - 12 : x + 2
  const top = y + (touch ? 12 : 2)
  menu.style.left = `${Math.max(8, Math.min(left, window.innerWidth - bounds.width - 8))}px`
  menu.style.top = `${Math.max(8, Math.min(top, window.innerHeight - bounds.height - 8))}px`
  // Pointers open this menu, so no item looks chosen until a key or the pointer picks one.
  menu.focus({ preventScroll: true })
  return true
}

function sceneMenuItemAt(event: PointerEvent): HTMLButtonElement | null {
  return document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLButtonElement>('#scene-context-menu [role="menuitem"]:not([hidden])') ?? null
}

function highlightSceneMenuItem(item: HTMLButtonElement | null): void {
  for (const candidate of element('scene-context-menu').querySelectorAll('[role="menuitem"]')) candidate.toggleAttribute('data-highlighted', candidate === item)
}

function cancelObjectHold(): void {
  if (objectHold) clearTimeout(objectHold.timer)
  objectHold = null
}

/** Moves focus between a context menu's visible items with the arrow, Home and End keys. */
function navigateContextMenu(event: KeyboardEvent): void {
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
  event.preventDefault()
  const items = [...(event.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not([hidden])')]
  const index = items.indexOf(document.activeElement as HTMLButtonElement)
  const next = event.key === 'Home' || index < 0 && event.key === 'ArrowDown' ? 0 : event.key === 'End' || index < 0 ? items.length - 1
    : (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
  items[next]?.focus({ preventScroll: true })
}

function renderSavedViews(): void {
  closeSavedViewContextMenu()
  const list = element<HTMLTableSectionElement>('saved-views-list')
  list.replaceChildren(...savedViews.map((savedView) => {
    const row = document.createElement('tr')
    row.dataset.savedViewId = savedView.id
    row.tabIndex = 0
    row.setAttribute('aria-label', `Saved view ${savedView.name}`)
    row.setAttribute('aria-haspopup', 'menu')
    row.setAttribute('aria-controls', 'saved-view-context-menu')
    row.setAttribute('aria-expanded', 'false')
    const name = document.createElement('td')
    name.textContent = savedView.name
    name.title = savedView.name
    const origin = document.createElement('td')
    origin.textContent = savedView.originName
    origin.title = savedView.originName
    row.append(name, origin)
    return row
  }))
  element('saved-views-empty').hidden = savedViews.length > 0
  element('saved-views-table-wrap').hidden = savedViews.length === 0
}

function currentSavedViewSettings(): SavedViewSettings | null {
  if (!viewer || sceneBusy) return null
  return {
    catalogId: activeCatalogId,
    showAlwaysBright: false,
    showWesternConstellationStars,
    showNakedEyeStars,
    showNotableDistantStars,
    showFamousClusterStars: false,
    filterCategories: [...filterCategories],
    filterSubtypes: [...filterSubtypes],
    knownFilterSubtypes: [...availableKeys],
    magnitudeLimit,
    hideFainterObjects,
    objectDistanceLimitLy,
    earthOrbitMode,
    milkyWayVisible,
    oortCloudVisible,
    visibilityConeMode,
    motionArrowsVisible,
    motionYears,
    motionFrame,
    gridVisible,
    skyGridMode,
    simulationYears,
    simulationPlaying,
    simulationDirection,
    playbackSecondsPerThousandYears,
    followSelection,
    selectedId,
    observerId,
    referenceId,
    observerView,
    observerViewAnchorId,
    objectSearch: element<HTMLInputElement>('object-search').value,
    viewState: viewer.getViewState(),
    graphFilter: graphs?.save() ?? [],
    paint: [...paintSettings].map(([id, level]) => {
      const options = paintOptionsOf(id), channels = [...paintChannelsOf(id)]
      return Object.keys(options).length ? [id, level, channels, options] : [id, level, channels]
    }),
    ...!paintZoomShrink && { paintKeepSize: true },
    ...neighborhoodCenter && { neighborhood: { centerId: neighborhoodCenter.id, radiusLy: neighborhoodRadiusLy } },
    wavelengthBand: wavelengthBandId,
  }
}

function saveCurrentView(): void {
  const input = element<HTMLInputElement>('save-view-name')
  const name = input.value.trim()
  if (!name) {
    setSavedViewsStatus('Enter a name for this view')
    input.focus()
    return
  }
  const settings = currentSavedViewSettings()
  if (!settings) {
    setSavedViewsStatus('Wait for the scene to finish loading before saving')
    return
  }
  const savedAt = new Date().toISOString()
  const savedView: SavedView = {
    version: 1,
    id: globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`,
    name,
    originName: starById(referenceId)?.name ?? referenceId,
    savedAt,
    settings,
  }
  const next = [savedView, ...savedViews].sort((first, second) => Date.parse(second.savedAt) - Date.parse(first.savedAt))
  if (!writeSavedViews(next)) return
  input.value = ''
  setSavedViewsStatus(`Saved “${name}”`)
  renderSavedViews()
}

function renderObjectDistanceLimit(): void {
  const finite = Number.isFinite(objectDistanceLimitLy)
  element('object-distance-limit').setAttribute('aria-valuetext', finite ? `${objectDistanceLimitLy} light-years` : 'Infinite')
  text('object-distance-limit-value', finite ? `${objectDistanceLimitLy} ly` : 'Infinite')
}

function syncFilterInputs(): void {
  renderCatalogRange(activeCatalogId)
  element<HTMLInputElement>('show-western-constellation-stars').checked = showWesternConstellationStars
  element<HTMLInputElement>('show-naked-eye-stars').checked = showNakedEyeStars
  element<HTMLInputElement>('show-notable-distant-stars').checked = showNotableDistantStars
  const distanceIndex = OBJECT_DISTANCE_STEPS_LY.indexOf(objectDistanceLimitLy as typeof OBJECT_DISTANCE_STEPS_LY[number])
  const distanceInput = element<HTMLInputElement>('object-distance-limit')
  distanceInput.value = String(Math.max(0, distanceIndex))
  renderObjectDistanceLimit()
  const magnitudeInput = element<HTMLInputElement>('magnitude-limit')
  magnitudeInput.value = String(magnitudeLimit)
  text('magnitude-limit-value', String(magnitudeLimit))
  element<HTMLInputElement>('hide-fainter-objects').checked = hideFainterObjects
  renderObjectFilter()
}

function syncSceneAndMotionInputs(): void {
  earthOrbitModeInput.value = String(EARTH_ORBIT_MODES.indexOf(earthOrbitMode))
  earthOrbitModeInput.setAttribute('aria-valuetext', earthOrbitModeLabel(earthOrbitMode))
  text('earth-orbit-mode-value', earthOrbitModeLabel(earthOrbitMode))
  element<HTMLInputElement>('milky-way-visible').checked = milkyWayVisible
  element<HTMLInputElement>('oort-cloud-visible').checked = oortCloudVisible
  syncVisibilityConeControl()
  element<HTMLInputElement>('motion-arrows-visible').checked = motionArrowsVisible
  element<HTMLSelectElement>('motion-years').value = String(motionYears)
  element<HTMLInputElement>(`motion-frame-${motionFrame}`).checked = true
}

function resetAllFilters(): void {
  nakedEyeRestoreFilter = null
  updateObserverControl()
  showWesternConstellationStars = false
  showNakedEyeStars = false
  showNotableDistantStars = false
  filterCategories.clear()
  DEFAULT_FILTER_CATEGORIES.forEach((category) => filterCategories.add(category))
  filterSubtypes.clear()
  DEFAULT_FILTER_SUBTYPES.forEach((subtype) => filterSubtypes.add(subtype))
  visibleKeys = effectiveFilterKeys(filterCategories, filterSubtypes, availableKeys)
  objectDistanceLimitLy = Infinity
  magnitudeLimit = 15
  hideFainterObjects = true
  syncFilterInputs()
  if (!milkyWayVisible) element<HTMLInputElement>('milky-way-visible').click()
  renderCatalogRange('nearest-neighbors')
  void switchCatalog('nearest-neighbors', true)
}

function setFilterSaveIndicator(saved: boolean): void {
  icon('filter-save-icon', saved ? SaveCheck : Save)
  element('filter-save').title = saved ? 'Current filter saved as default' : 'Save filter as default'
}

function currentFilterSettings(): SavedFilter {
  return {
    version: 1,
    catalogId: activeCatalogId,
    showAlwaysBright: false,
    showWesternConstellationStars,
    showNakedEyeStars,
    showNotableDistantStars,
    filterCategories: [...filterCategories],
    filterSubtypes: [...filterSubtypes],
    knownFilterSubtypes: [...availableKeys],
    magnitudeLimit,
    hideFainterObjects,
    objectDistanceLimitLy,
  }
}

/** The naked-eye view's V limit follows the instrument the observer zoom has reached; the observatory takes the slider's faintest. */
function nakedEyeMagnitudeLimit(): number {
  const zoom = observerZoomOf(viewer?.getViewState())
  const guideId = (Object.keys(OBSERVER_ZOOMS) as ObserverZoom[]).findLast((id) => zoom >= OBSERVER_ZOOMS[id]) ?? 'eye'
  return Math.min(MAGNITUDE_VISIBILITY_GUIDES.find(({ id }) => id === guideId)!.limit, Number(magnitudeLimitInput.max))
}

/** Shows what a dark sky offers the eye: stars to the V limit at any distance, and the objects in NAKED_EYE_EXTENDED_IDS. */
function setNakedEyeView(enabled: boolean): void {
  if (sceneBusy || enabled === (nakedEyeRestoreFilter !== null)) return
  const restore = nakedEyeRestoreFilter
  nakedEyeRestoreFilter = enabled ? currentFilterSettings() : null
  setFilterState(restore ?? {
    ...nakedEyeRestoreFilter!,
    showWesternConstellationStars: true,
    showNakedEyeStars: true,
    showNotableDistantStars: false,
    filterCategories: ['compact_objects', 'star_clusters', 'interstellar_medium'],
    filterSubtypes: ['sun', 'star', 'brown_dwarf', 'white_dwarf', 'open_cluster', 'globular_cluster', 'hii_region'],
    magnitudeLimit: nakedEyeMagnitudeLimit(),
    hideFainterObjects: true,
    objectDistanceLimitLy: OBJECT_DISTANCE_STEPS_LY.at(-1)!,
  })
  syncFilterInputs()
  updateObserverControl()
  void switchCatalog(restore?.catalogId ?? activeCatalogId, true)
}

function saveCurrentFilter(): void {
  if (!viewer || sceneBusy) return
  const filter = currentFilterSettings()
  try {
    localStorage.setItem(SAVED_FILTER_STORAGE_KEY, JSON.stringify(filter))
    setFilterSaveIndicator(true)
    updateBrowserDataSize()
  } catch {
    setFilterSaveIndicator(false)
    element('filter-save').title = 'Could not save filter. Please try again.'
  }
}

function syncGridInputs(): void {
  const gridButton = element<HTMLButtonElement>('toggle-grid')
  gridButton.setAttribute('aria-pressed', String(gridVisible))
  text('grid-tooltip', gridVisible ? 'Hide grid' : 'Show grid')
  element('grid-legend').hidden = !gridVisible
  for (const frame of ['equatorial', 'galactic'] as const) {
    const active = skyGridMode === frame
    element(`toggle-${frame}-grid`).setAttribute('aria-pressed', String(active))
    text(`${frame}-grid-tooltip`, `${active ? 'Hide' : 'Show'} ${frame} grid`)
  }
}

function syncSavedSettingsInputs(): void {
  syncFilterInputs()
  syncSceneAndMotionInputs()
  syncGridInputs()
  renderSimulationTime()
  renderPlaybackState()
  renderPlaybackSpeed()
  renderFollowState()
}

/** A view from a link keeps the recipient's playback controls and leaves their stored layer preferences as they are. */
async function loadSavedView(savedView: SavedView, linked = false): Promise<void> {
  const settings = linked ? { ...savedView.settings, followSelection, simulationDirection, playbackSecondsPerThousandYears } : savedView.settings
  if (!catalogs.some((catalog) => catalog.manifest.id === settings.catalogId)) {
    setSavedViewsStatus(`The catalog for “${savedView.name}” is no longer available`)
    return
  }
  setSavedViewsStatus(`Loading “${savedView.name}”`)
  setSimulationPlaying(false)
  // The saved camera replaces the cockpit; the ship stays parked where it is.
  if (spaceship?.piloting) setSpaceshipPiloting(false)
  if (observerView) viewer?.setObserverView(false)
  observerView = false
  observerViewAnchorId = null
  visibilityLockId = null
  nakedEyeRestoreFilter = null
  showWesternConstellationStars = settings.showWesternConstellationStars || settings.showFamousClusterStars || settings.showAlwaysBright
  showNakedEyeStars = settings.showNakedEyeStars ?? false
  showNotableDistantStars = settings.showNotableDistantStars ?? false
  filterCategories.clear()
  restoredFilterCategories(settings.filterCategories, linked ? FILTER_KEYS : settings.knownFilterSubtypes, availableKeys).forEach((category) => filterCategories.add(category))
  filterSubtypes.clear()
  // Links record differences from the current defaults, so they already account for every type.
  restoredFilterSubtypes(settings.filterSubtypes, linked ? FILTER_KEYS : settings.knownFilterSubtypes, availableKeys).forEach((subtype) => filterSubtypes.add(subtype))
  visibleKeys = effectiveFilterKeys(filterCategories, filterSubtypes, availableKeys)
  magnitudeLimit = settings.magnitudeLimit
  hideFainterObjects = settings.hideFainterObjects ?? false
  objectDistanceLimitLy = settings.objectDistanceLimitLy
  earthOrbitMode = settings.earthOrbitMode
  milkyWayVisible = settings.milkyWayVisible
  oortCloudVisible = settings.oortCloudVisible ?? true
  visibilityConeMode = settings.visibilityConeMode ?? 'off'
  motionArrowsVisible = settings.motionArrowsVisible
  motionYears = settings.motionYears
  motionFrame = settings.motionFrame
  gridVisible = settings.gridVisible
  skyGridMode = settings.skyGridMode ?? 'off'
  simulationYears = settings.simulationYears
  simulationDirection = settings.simulationDirection
  playbackSecondsPerThousandYears = settings.playbackSecondsPerThousandYears
  followSelection = settings.followSelection
  selectedId = settings.selectedId === null ? null : legacyStarId(settings.selectedId)
  observerId = legacyStarId(settings.observerId)
  referenceId = legacyStarId(settings.referenceId)
  syncSavedSettingsInputs()
  await switchCatalog(settings.catalogId, true)
  if (!viewer || activeCatalogId !== settings.catalogId) {
    setSavedViewsStatus(`Could not load “${savedView.name}”`)
    return
  }
  element<HTMLInputElement>('object-search').value = settings.objectSearch
  objectList.setQuery(settings.objectSearch)
  if (settings.objectSearch) void prepareObjectSearch()
  viewer.setViewState(settings.viewState)
  const savedObserverAnchorId = settings.observerViewAnchorId === null ? null : legacyStarId(settings.observerViewAnchorId)
  const anchorAvailable = savedObserverAnchorId !== null && starIndex.has(savedObserverAnchorId)
  if (settings.observerView && anchorAvailable) {
    observerViewAnchorId = savedObserverAnchorId
    observerId = savedObserverAnchorId
    viewer.setVisibility(observerId, magnitudeLimit, hideFainterObjects)
    viewer.setObserverFrame(observerFrame())
    observerView = viewer.setObserverView(true, savedObserverAnchorId, settings.viewState.observerRollRadians)
    viewer.setObserverZoom(observerZoomOf(settings.viewState), false)
    if (!observerView) observerViewAnchorId = null
  }
  selectionHistory.record(selectedId)
  syncObjectRoute()
  lastSelectedId = selectedId ?? observerId
  objectList.setReference(referenceId, objectListFilter())
  applyPaint(settings.paint ?? [], settings.paintKeepSize)
  const graphFilter = settings.graphFilter ?? []
  // The graphs module loads only when the view holds a graph filter; failing that, the view opens without it.
  if (graphFilter.length && !graphs) await loadGraphs().then(initializeGraphs, () => undefined)
  graphs?.restore(graphFilter)
  // A view restores its neighborhood sphere; the birth-year shell is never part of it.
  neighborhoodBirthYear = null
  neighborhoodRadiusLy = settings.neighborhood?.radiusLy ?? neighborhoodRadiusLy
  setNeighborhoodCenter(settings.neighborhood ? starById(legacyStarId(settings.neighborhood.centerId)) ?? null : null)
  setWavelengthBand(settings.wavelengthBand ?? DEFAULT_WAVELENGTH_BAND)
  renderDistances()
  syncSavedSettingsInputs()
  updateSelectionHistoryControls()
  if (!linked) try {
    localStorage.setItem('star-view-earth-orbit-mode', earthOrbitMode)
    localStorage.setItem('star-view-milky-way-visible', String(milkyWayVisible))
    localStorage.setItem('star-view-oort-cloud-visible', String(oortCloudVisible))
    localStorage.setItem('star-view-visibility-cone-mode', visibilityConeMode)
    localStorage.setItem('star-view-grid-visible', String(gridVisible))
    localStorage.setItem('star-view-sky-grid-mode', skyGridMode)
  } catch {}
  setSimulationPlaying(settings.simulationPlaying)
  setPanelOpen('views', false)
  syncPanelLayout()
  setSavedViewsStatus(`Loaded “${savedView.name}”`)
}

/** Opens the view in the address's link and offers its name for saving; the link then leaves the address. */
async function openLinkedView(): Promise<void> {
  const savedView = decodeSavedViewLink(location.hash)
  if (!savedView) return
  history.replaceState(history.state, '', `${location.pathname}${location.search}`)
  await loadSavedView(savedView, true)
  element<HTMLInputElement>('save-view-name').value = savedView.name
}

/** A short message that fades out. */
function showNotice(message: string, failed = false): void {
  const notice = element('view-link-notice')
  notice.textContent = message
  notice.toggleAttribute('data-failed', failed)
  notice.hidden = false
  // A repeated message restarts the fade.
  for (const animation of notice.getAnimations()) {
    animation.cancel()
    animation.play()
  }
}

/** Copies a link that opens the view and confirms it in a notice that fades out; the clipboard is missing outside secure contexts. */
function copyViewLink(view: Pick<SavedView, 'name' | 'settings'>, description: string): void {
  const link = `${location.origin}${import.meta.env.BASE_URL}#${encodeSavedViewLink(view)}`
  Promise.resolve().then(() => navigator.clipboard.writeText(link))
    .then(() => showNotice(`Link to ${description} copied to the clipboard.`), () => showNotice('Could not copy the link.', true))
}

function overwriteSavedView(id: string): void {
  const savedView = savedViews.find((candidate) => candidate.id === id)
  const settings = currentSavedViewSettings()
  if (!savedView) return
  if (!settings) {
    setSavedViewsStatus('Wait for the scene to finish loading before saving')
    return
  }
  // The newest view comes first.
  const overwritten: SavedView = { ...savedView, originName: starById(referenceId)?.name ?? referenceId, savedAt: new Date().toISOString(), settings }
  if (!writeSavedViews([overwritten, ...savedViews.filter((candidate) => candidate !== savedView)])) return
  setSavedViewsStatus(`Overwrote “${savedView.name}”`)
  renderSavedViews()
}

function deleteSavedView(id: string): void {
  const savedView = savedViews.find((candidate) => candidate.id === id)
  if (!savedView) return
  const next = savedViews.filter((candidate) => candidate.id !== id)
  if (!writeSavedViews(next)) return
  setSavedViewsStatus(`Deleted “${savedView.name}”`)
  renderSavedViews()
}

renderSavedViews()

function updateBrowserDataSize(): void {
  const button = element<HTMLButtonElement>('delete-browser-data')
  try {
    const size = browserDataSize()
    button.textContent = `Delete all Star View browser data (${size})`
    text('browser-data-question', `Do you really want to delete ${size} of Star View data stored on this browser?`)
    button.disabled = false
  } catch {
    button.textContent = 'Delete all Star View browser data (size unavailable)'
    button.disabled = true
  }
}

function positionBrowserDataDialog(): void {
  const dialog = element<HTMLDialogElement>('browser-data-dialog')
  if (!dialog.open) return
  const panel = element('preferences-panel').getBoundingClientRect()
  const bounds = dialog.getBoundingClientRect()
  dialog.style.left = `${Math.max(16, Math.min(panel.left + (panel.width - bounds.width) / 2, window.innerWidth - bounds.width - 16))}px`
  dialog.style.top = `${Math.max(16, Math.min(panel.top + (panel.height - bounds.height) / 2, window.innerHeight - bounds.height - 16))}px`
}

updateBrowserDataSize()
element('delete-browser-data').addEventListener('click', () => {
  updateBrowserDataSize()
  if (element<HTMLButtonElement>('delete-browser-data').disabled) return
  element('browser-data-error').hidden = true
  element('preferences-panel').setAttribute('data-delete-confirmation', '')
  element<HTMLDialogElement>('browser-data-dialog').showModal()
  positionBrowserDataDialog()
}, { signal: events.signal })
element('browser-data-no').addEventListener('click', () => {
  element<HTMLDialogElement>('browser-data-dialog').close()
}, { signal: events.signal })
element('browser-data-dialog').addEventListener('close', () => {
  element('preferences-panel').removeAttribute('data-delete-confirmation')
  updateBrowserDataSize()
  element('delete-browser-data').focus({ preventScroll: true })
}, { signal: events.signal })
element('browser-data-yes').addEventListener('click', () => {
  try {
    deleteBrowserData()
    // Stops listeners such as the tips' pagehide save from writing app data back before the reload.
    events.abort()
    window.location.reload()
  } catch {
    text('browser-data-error', 'Could not delete all browser data. Please try again.')
    element('browser-data-error').hidden = false
    updateBrowserDataSize()
    positionBrowserDataDialog()
  }
}, { signal: events.signal })
function browserDataTransferError(message: string): void {
  text('browser-data-transfer-error', message)
  element('browser-data-transfer-error').hidden = false
}
element('export-browser-data').addEventListener('click', async () => {
  element('browser-data-transfer-error').hidden = true
  try {
    const link = document.createElement('a')
    link.href = URL.createObjectURL(await exportBrowserData())
    link.download = `star-view-data-${new Date().toISOString().slice(0, 10)}.json.gz`
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href))
  } catch {
    browserDataTransferError('Could not export browser data.')
  }
}, { signal: events.signal })
element('import-browser-data').addEventListener('click', () => element('import-browser-data-file').click(), { signal: events.signal })
element('import-browser-data-file').addEventListener('change', async () => {
  const input = element<HTMLInputElement>('import-browser-data-file')
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  element('browser-data-transfer-error').hidden = true
  try {
    await importBrowserData(file)
    events.abort()
    window.location.reload()
  } catch {
    browserDataTransferError('Could not import this file. Choose a Star View data export.')
  }
}, { signal: events.signal })
element('preferences-panel').addEventListener('change', updateBrowserDataSize, { signal: events.signal })
window.addEventListener('storage', updateBrowserDataSize, { signal: events.signal })
window.addEventListener('resize', positionBrowserDataDialog, { signal: events.signal })
syncFilterInputs()
renderCatalogRange(initialCatalogId)
void switchCatalog(initialCatalogId).then(openRoutedObject).then(openLinkedView)
// An Explore link opens its card at once, while the map loads behind it.
if (explorePage) togglePanel(explorePage.panel)
if (catalogErrors.length) catalogError(catalogErrors.join('\n'))

element('object-search').addEventListener('focus', () => void prepareObjectSearch(), { signal: events.signal })
element('object-search').addEventListener('input', () => {
  objectList.setQuery(element<HTMLInputElement>('object-search').value)
  void prepareObjectSearch()
}, { signal: events.signal })
// Preferences and card layouts persist across visits.
function storeLayout(key: string, value: string): void {
  try { localStorage.setItem(`star-view-${key}`, value) } catch {}
}
function storedLayout(key: string): string | null {
  try { return localStorage.getItem(`star-view-${key}`) } catch { return null }
}
function setObjectsHeight(height: string): void {
  element('objects-panel').style.setProperty('--objects-height', height)
  storeLayout('objects-height', height)
}
function setObjectsExpanded(expanded: boolean, height = `${element('objects-panel').getBoundingClientRect().height}px`): void {
  const panel = element('objects-panel')
  const search = panel.querySelector<HTMLElement>('.object-search')!
  if (expanded) {
    setObjectsHeight(height)
    panel.querySelector('.objects-heading')!.insertBefore(search, element('objects-filter'))
  } else {
    panel.insertBefore(search, element('star-list'))
    panel.style.removeProperty('--objects-height')
  }
  panel.classList.toggle('is-expanded', expanded)
  element('objects-shrink').hidden = !expanded
  element('objects-maximize').hidden = !expanded
  element('control-dock').toggleAttribute('data-objects-expanded', expanded)
  const button = element('objects-expand')
  const label = expanded ? 'Collapse objects list' : 'Expand objects list'
  button.setAttribute('aria-expanded', String(expanded))
  button.setAttribute('aria-label', label)
  button.title = label
  icon('objects-expand-icon', expanded ? ChevronsRightLeft : ChevronsLeftRight)
  objectList.setExpanded(expanded)
}
const storedObjectsHeight = storedLayout('objects-height')
if (storedLayout('objects-expanded') === 'true') setObjectsExpanded(true, storedObjectsHeight && /^(\d+(\.\d+)?px|100dvh)$/.test(storedObjectsHeight) ? storedObjectsHeight : '100dvh')
element('objects-expand').addEventListener('click', () => {
  const expanded = !element('objects-panel').classList.contains('is-expanded')
  setObjectsExpanded(expanded)
  storeLayout('objects-expanded', String(expanded))
  syncPanelLayout()
}, { signal: events.signal })
element('objects-filter').addEventListener('click', () => setListedObjectsFilter(!listedObjectIds), { signal: events.signal })
element('objects-filter-active').addEventListener('click', () => togglePanel('objects'), { signal: events.signal })
element('objects-shrink').addEventListener('click', () => resizeCard(element('objects-panel'), () => {
  const panel = element('objects-panel')
  // Keep the heading, table header, one data row, and scrollbar accessible.
  const minimumHeight = panel.querySelector('.objects-heading')!.getBoundingClientRect().height + 50 + 36 + 18
  const currentHeight = panel.getBoundingClientRect().height
  setObjectsHeight(`${Math.min(currentHeight, Math.max(minimumHeight, currentHeight / 2))}px`)
  syncPanelLayout()
}), { signal: events.signal })
element('objects-maximize').addEventListener('click', () => resizeCard(element('objects-panel'), () => {
  setObjectsHeight('100dvh')
  syncPanelLayout()
}), { signal: events.signal })
// Choosing an Explore card retracts the flyout until the pointer returns to Explore or keyboard navigation resumes.
// Touch taps reopen it through the toolbar's touch toggle.
const discoverControls = element('discover-toggle').parentElement!
element('discover-options').addEventListener('click', (event) => {
  // The Tools button opens a menu instead of a card, so the icons stay until a tool is chosen.
  if (event.target instanceof Element && event.target.closest('button:not([aria-haspopup="menu"])')) discoverControls.setAttribute('data-dismissed', '')
}, { signal: events.signal })
// Any press in the origin and observer flyouts retracts them, on touch as well.
for (const flyout of [element('origin-controls'), element('observer-view-controls')]) {
  flyout.addEventListener('click', (event) => {
    if (!(event.target instanceof Element) || !event.target.closest('button')) return
    flyout.setAttribute('data-dismissed', '')
    closeToolbarFlyout()
  }, { signal: events.signal })
}
// Any retracted flyout reopens when the pointer returns to its button or keyboard navigation resumes.
const toolbarFlyouts = document.querySelectorAll<HTMLElement>('[data-toolbar-flyout]')
for (const flyout of toolbarFlyouts) {
  for (const button of flyout.querySelectorAll<HTMLButtonElement>(':scope > button')) {
    button.addEventListener('pointerenter', (event) => { if (event.pointerType !== 'touch') flyout.removeAttribute('data-dismissed') }, { signal: events.signal })
  }
}
document.addEventListener('keydown', (event) => {
  if (event.key === 'Tab') for (const flyout of toolbarFlyouts) flyout.removeAttribute('data-dismissed')
}, { signal: events.signal })
/** Returns focus to a toolbar button after closing its card, without expanding the button's flyout. */
function focusToolbarButton(id: string): void {
  // Focusing a button in rails that Hide UI has slid away would bring them back as the card closes.
  if (document.documentElement.matches('[data-ui-hidden]:not([data-ui-revealed])')) return
  const button = element(id)
  button.closest('[data-toolbar-flyout]')?.setAttribute('data-dismissed', '')
  button.focus()
}
element('graph-filter-active').addEventListener('click', () => togglePanel('graphs'), { signal: events.signal })
element('paint-active').addEventListener('click', () => togglePanel('paint'), { signal: events.signal })
element('wavelength-active').addEventListener('click', () => togglePanel('wavelength'), { signal: events.signal })
element('top-lists-active').addEventListener('click', () => togglePanel('top-lists'), { signal: events.signal })
// Minimizing closes Top lists and leaves its indicator to restore it.
element('top-lists-minimize').addEventListener('click', () => {
  setPanelOpen('top-lists', false)
  topListsMinimized = true
  syncTopListsIndicator()
  syncPanelLayout()
  focusToolbarButton('top-lists-active')
}, { signal: events.signal })
element('motion-active').addEventListener('click', () => togglePanel('motion'), { signal: events.signal })
element('insights-active').addEventListener('click', () => togglePanel('insights'), { signal: events.signal })
element('insights-minimize').addEventListener('click', () => {
  setPanelOpen('insights', false)
  syncPanelLayout()
  focusToolbarButton('insights-active')
}, { signal: events.signal })
element('light-active').addEventListener('click', () => togglePanel('tools'), { signal: events.signal })
element('tools-minimize').addEventListener('click', () => {
  setLightMinimized(true)
  setPanelOpen('tools', false)
  syncPanelLayout()
  focusToolbarButton('light-active')
}, { signal: events.signal })
element('neighborhood-active').addEventListener('click', () => togglePanel('neighborhood'), { signal: events.signal })
element('spaceship-active').addEventListener('click', () => togglePanel('spaceship'), { signal: events.signal })
element('rotation-active').addEventListener('click', () => togglePanel('rotation'), { signal: events.signal })
element('demo-active').addEventListener('click', () => togglePanel('demo'), { signal: events.signal })
element('demo-run').addEventListener('click', () => demoTour ? stopDemo() : void startDemo(), { signal: events.signal })
for (const [id, set] of [['demo-labels', (on: boolean) => { demoLabels = on }], ['demo-selection', (on: boolean) => { demoSelection = on }], ['demo-ui', (on: boolean) => { demoUi = on }]] as const) {
  element(id).addEventListener('change', () => {
    set(element<HTMLInputElement>(id).checked)
    renderDemo()
  }, { signal: events.signal })
}
element('demo-mode').addEventListener('change', () => {
  demoMode = element<HTMLSelectElement>('demo-mode').value as DemoMode
  if (!demoTour) return
  showDemoStops()
  demoTour.skip()
}, { signal: events.signal })
element('demo-speed').addEventListener('input', () => {
  const input = element<HTMLInputElement>('demo-speed')
  demoSpeedLevel = input.valueAsNumber
  input.setAttribute('aria-valuetext', DEMO_SPEED_LABELS[demoSpeedLevel]!)
  text('demo-speed-value', DEMO_SPEED_LABELS[demoSpeedLevel]!)
}, { signal: events.signal })
// Wheel zooms only hold the demo for a moment; a drag holds it until a few seconds after release.
element('scene').addEventListener('pointerdown', () => { demoPointerHeld = demoTour !== null }, { signal: events.signal })
for (const type of ['pointerup', 'pointercancel'] as const) {
  window.addEventListener(type, () => {
    if (!demoPointerHeld) return
    demoPointerHeld = false
    holdDemo()
  }, { signal: events.signal })
}
element('spaceship-hud').addEventListener('click', (event) => {
  if (!panelIsOpen('spaceship') && !(event.target instanceof Element && event.target.closest('button'))) togglePanel('spaceship')
}, { signal: events.signal })
element('spaceship-exit').addEventListener('click', () => setSpaceshipPiloting(spaceship?.piloting === false), { signal: events.signal })
element('spaceship-clear').addEventListener('click', () => {
  spaceship = null
  spaceshipTelemetry = null
  spaceshipKeys.clear()
  setSpaceshipThrottle(0)
  applySpaceship()
  setPanelOpen('spaceship', false)
  syncPanelLayout()
  focusToolbarButton('discover-toggle')
}, { signal: events.signal })
for (const [id, fromShip] of [['spaceship-visibility-selected', false], ['spaceship-visibility-ship', true]] as const) {
  element(id).addEventListener('click', () => {
    if (spaceshipVisibility === fromShip) return
    spaceshipVisibility = fromShip
    applySpaceship()
  }, { signal: events.signal })
}
for (const [id, brightness] of [['spaceship-brightness-realistic', 'realistic'], ['spaceship-brightness-capped', 'capped']] as const) {
  element(id).addEventListener('click', () => {
    if (spaceshipBrightness === brightness) return
    spaceshipBrightness = brightness
    applySpaceship()
  }, { signal: events.signal })
}
// Long explanations stay in templates until first opened, so a served page's text is about its object.
document.addEventListener('toggle', (event) => {
  for (const template of (event.target as Element).querySelectorAll<HTMLTemplateElement>('.mass-method template, .radius-method template')) template.replaceWith(template.content)
}, { capture: true, signal: events.signal })
// The legal notice opens in German for German-language browsers.
const legalLanguage = element('legal-language')
function showLegalLanguage(lang: string): void {
  for (const button of legalLanguage.querySelectorAll('button')) button.setAttribute('aria-pressed', String(button.lang === lang))
  for (const text of element('legal-notice').querySelectorAll<HTMLElement>(':scope > section')) text.hidden = text.lang !== lang
}
showLegalLanguage(navigator.language.startsWith('de') ? 'de' : 'en')
legalLanguage.addEventListener('click', (event) => {
  const button = (event.target as Element).closest('button')
  if (button) showLegalLanguage(button.lang)
}, { signal: events.signal })
element('spaceship-travelled-reset').addEventListener('click', () => {
  if (!spaceship) return
  spaceship.travelledPc = 0
  if (spaceshipTelemetry) spaceshipTelemetry.travelledPc = 0
  renderSpaceshipTelemetry(true)
}, { signal: events.signal })
element('spaceship-speed-level').addEventListener('input', () => {
  const input = element<HTMLInputElement>('spaceship-speed-level')
  spaceshipSpeedLevel = input.valueAsNumber
  input.setAttribute('aria-valuetext', ['Slow', 'Medium', 'Fast'][spaceshipSpeedLevel]!)
  applySpaceshipInput()
  renderSpaceship()
}, { signal: events.signal })
element('spaceship-labels').addEventListener('input', () => {
  const input = element<HTMLInputElement>('spaceship-labels')
  spaceshipLabels = SPACESHIP_LABELS[input.valueAsNumber] ?? spaceshipLabels
  input.setAttribute('aria-valuetext', { none: 'Off', selected: 'Selected object only', all: 'All' }[spaceshipLabels])
  text('spaceship-labels-value', { none: 'Off', selected: 'Selected', all: 'All' }[spaceshipLabels])
  viewer?.setSpaceship(spaceship, spaceship ? spaceshipLabels : 'all', spaceshipVisibility, spaceshipBrightness)
}, { signal: events.signal })
// Flight keys by position, ignored while typing; the on-screen keycaps work the same while held.
function spaceshipKey(event: KeyboardEvent): SpaceshipKey | undefined {
  if (event.metaKey || event.ctrlKey || event.altKey) return undefined
  if (event.target instanceof Element && event.target.closest('input:not([type="range"], [type="checkbox"], [type="radio"]), textarea, select, [contenteditable]')) return undefined
  return SPACESHIP_KEYS[event.code as keyof typeof SPACESHIP_KEYS]
}
document.addEventListener('keydown', (event) => {
  if (event.key === 'Shift') {
    if (spaceship?.piloting && !spaceshipBoost) {
      spaceshipBoost = true
      applySpaceshipInput()
    }
    return
  }
  const key = spaceship?.piloting ? spaceshipKey(event) : undefined
  if (!key) return
  event.preventDefault()
  if (spaceshipKeys.has(key)) return
  spaceshipKeys.add(key)
  applySpaceshipInput()
}, { signal: events.signal })
document.addEventListener('keyup', (event) => {
  if (event.key === 'Shift' && spaceshipBoost) {
    spaceshipBoost = false
    return applySpaceshipInput()
  }
  const key = SPACESHIP_KEYS[event.code as keyof typeof SPACESHIP_KEYS]
  if (key && spaceshipKeys.delete(key)) applySpaceshipInput()
}, { signal: events.signal })
window.addEventListener('blur', () => {
  if (!spaceshipKeys.size && !spaceshipBoost) return
  spaceshipKeys.clear()
  spaceshipBoost = false
  applySpaceshipInput()
}, { signal: events.signal })
// The touch throttle works like a held joystick: slide up from the touch point to fly forward, down to fly back.
const spaceshipThrottlePad = element('spaceship-throttle')
let spaceshipThrottleOrigin: number | null = null
spaceshipThrottlePad.addEventListener('pointerdown', (event) => {
  event.preventDefault()
  spaceshipThrottlePad.setPointerCapture(event.pointerId)
  spaceshipThrottleOrigin = event.clientY
}, { signal: events.signal })
// OrbitControls follows every pointer on the document once a view drag starts, so throttle moves must not reach it.
spaceshipThrottlePad.addEventListener('pointerup', (event) => event.stopPropagation(), { signal: events.signal })
spaceshipThrottlePad.addEventListener('pointermove', (event) => {
  event.stopPropagation()
  if (spaceshipThrottleOrigin !== null) setSpaceshipThrottle((spaceshipThrottleOrigin - event.clientY) / (spaceshipThrottlePad.clientHeight * 0.4))
}, { signal: events.signal })
spaceshipThrottlePad.addEventListener('lostpointercapture', () => {
  spaceshipThrottleOrigin = null
  setSpaceshipThrottle(0)
}, { signal: events.signal })
touchFirstInput.addEventListener('change', renderSpaceship, { signal: events.signal })
/** The Parallax insight follows the selection, and shows its lesson on the map while its card is open. */
function syncParallax(): void {
  void parallaxTool?.sync(starById(selectedId), parallaxOpen() && !sceneBusy ? viewer : undefined)
}

function parallaxOpen(): boolean {
  return panelIsOpen('insights')
}

/** Parallax stays active while its card is minimized or gives way to another, until the visitor closes it. */
function setParallaxActive(active: boolean): void {
  if (parallaxActive === active) return
  parallaxActive = active
  setActiveIndicator('insights-active', active)
  if (showWesternConstellationStars) return
  const selected = starById(selectedId)
  // A star picked from the insight's extra stars stays on the map.
  void switchCatalog(activeCatalogId, true).then(() => { if (selected && !starIndex.has(selected.id)) void selectConstellationStar(selected) })
}

async function loadParallax(): Promise<void> {
  const body = element('insights-parallax')
  const result = await streamWhenLoaded(body, loadWithRecovery(body, () => import('./parallax'), {
    label: 'Parallax', silent: true, retry: () => { void loadParallax() },
    isCurrent: () => !events.signal.aborted && panelIsOpen('insights'),
    focusTarget: element('insights-close'), onChange: syncPanelLayout,
  }))
  if (!result || parallaxTool) return
  parallaxTool = result.value.initializeParallax(body, events.signal, {
    scene: element('scene'),
    select(star) {
      if (typeof star === 'string') selectStar(star, false)
      else void selectTopListObject({ catalog: star.catalog, id: star.id, designation: null })
    },
    take() {
      stopDemo()
      setSimulationPlaying(false)
      if (spaceship?.piloting) setSpaceshipPiloting(false)
      viewer?.setSpaceship(null, 'all', false, spaceshipBrightness)
      viewer?.setAutoRotation(0)
      viewer?.setFollowSelection(false)
      viewer?.setVisibilityCone(null)
      viewer?.setSolarSystemSkyVisible(false)
      viewer?.setConstellations(null)
      viewer?.setEarthOrbitDate(null)
      viewer?.setOortCloudVisible(false)
      // Both viewpoints show the sky as bright as it looks from Earth, so their photos match.
      viewer?.setVisibility('sun', magnitudeLimit, hideFainterObjects)
      viewer?.setVisibilityLocked(true)
    },
    release() {
      if (spaceship) viewer?.setSpaceship(spaceship, spaceshipLabels, spaceshipVisibility, spaceshipBrightness)
      applyAutoRotation()
      viewer?.setFollowSelection(followSelection)
      viewer?.setVisibilityCone(visibilityConeView())
      viewer?.setSolarSystemSkyVisible(observerPlanetsVisible)
      applyObserverConstellations()
      viewer?.setEarthOrbitDate(earthOrbitDateForMode(earthOrbitMode))
      viewer?.setOortCloudVisible(oortCloudVisible)
      viewer?.setVisibilityLocked(visibilityLockId !== null)
      viewer?.setVisibility(observerId, magnitudeLimit, hideFainterObjects)
    },
  })
  syncPanelLayout()
  syncParallax()
}
const birthYears = element<HTMLSelectElement>('neighborhood-birth-year')
for (let year = new Date().getFullYear(); year >= FIRST_BIRTH_YEAR; year--) birthYears.add(new Option(String(year)))
element('neighborhood-radius').addEventListener('input', () => {
  neighborhoodRadiusLy = element<HTMLInputElement>('neighborhood-radius').valueAsNumber
  if (neighborhoodCenter) applyNeighborhood()
  else setNeighborhoodCenter(defaultNeighborhoodCenter())
}, { signal: events.signal })
// Choosing a year turns the shell on; the toggle switches it off and back on, or opens the list before a year is chosen.
element('neighborhood-birth-toggle').addEventListener('click', () => {
  if (neighborhoodBirthYear === null && !birthYears.value) {
    try { birthYears.showPicker() } catch { birthYears.focus() }
    return
  }
  neighborhoodBirthYear = neighborhoodBirthYear === null ? Number(birthYears.value) : null
  applyNeighborhood()
}, { signal: events.signal })
birthYears.addEventListener('change', () => {
  neighborhoodBirthYear = Number(birthYears.value)
  applyNeighborhood()
}, { signal: events.signal })
element('neighborhood-catalog').addEventListener('click', () => {
  const id = element('neighborhood-catalog').dataset.catalogId
  if (!id) return
  renderCatalogRange(id)
  void switchCatalog(id)
}, { signal: events.signal })
element('neighborhood-recenter').addEventListener('click', () => setNeighborhoodCenter(defaultNeighborhoodCenter()), { signal: events.signal })
element('neighborhood-clear').addEventListener('click', () => {
  setNeighborhoodCenter(null)
  // The button is now disabled, so keyboard focus moves to the slider that starts a neighborhood again.
  element('neighborhood-radius').focus()
}, { signal: events.signal })
function setGraphsCompact(compact: boolean): void {
  element('control-dock').toggleAttribute('data-graphs-compact', compact)
  const button = element('graphs-width')
  const label = `${compact ? 'Enlarge' : 'Shrink'} graphs card`
  button.setAttribute('aria-expanded', String(!compact))
  button.setAttribute('aria-label', label)
  button.title = label
  icon('graphs-width-icon', compact ? ChevronsLeftRight : ChevronsRightLeft)
}
// Without a saved choice, Graphs opens narrow.
if (storedLayout('graphs-compact') !== 'false') setGraphsCompact(true)
element('graphs-width').addEventListener('click', () => {
  const compact = !element('control-dock').hasAttribute('data-graphs-compact')
  setGraphsCompact(compact)
  storeLayout('graphs-compact', String(compact))
  syncPanelLayout()
}, { signal: events.signal })
graphsHighlight.addEventListener('click', () => {
  graphsHighlight.setAttribute('aria-pressed', String(graphsHighlight.getAttribute('aria-pressed') !== 'true'))
  viewer?.setObjectHighlight(graphHighlightActive())
}, { signal: events.signal })
graphsExcludeFiltered.addEventListener('click', () => {
  graphsExcludeFiltered.setAttribute('aria-pressed', String(graphsExcludeFiltered.getAttribute('aria-pressed') !== 'true'))
  graphs?.refresh()
}, { signal: events.signal })
function setTopListsNarrow(narrow: boolean): void {
  element('top-lists-panel').classList.toggle('is-narrow', narrow)
  const button = element('top-lists-width')
  const label = `${narrow ? 'Expand' : 'Narrow'} top lists card`
  button.setAttribute('aria-expanded', String(!narrow))
  button.setAttribute('aria-label', label)
  button.title = label
  icon('top-lists-width-icon', narrow ? ChevronsLeftRight : ChevronsRightLeft)
}
if (storedLayout('top-lists-narrow') === 'true') setTopListsNarrow(true)
element('top-lists-width').addEventListener('click', () => {
  const narrow = !element('top-lists-panel').classList.contains('is-narrow')
  setTopListsNarrow(narrow)
  storeLayout('top-lists-narrow', String(narrow))
  syncPanelLayout()
}, { signal: events.signal })
function setSidebarCollapsed(id: string, collapsed: boolean): void {
  const button = element(id)
  button.closest('.glossary-body')!.toggleAttribute('data-sidebar-collapsed', collapsed)
  const label = `${collapsed ? 'Expand' : 'Collapse'} sidebar`
  button.setAttribute('aria-expanded', String(!collapsed))
  button.setAttribute('aria-label', label)
  button.title = label
  icon(`${id}-icon`, collapsed ? PanelLeftOpen : PanelLeftClose)
}
for (const id of ['constellations-sidebar', 'glossary-sidebar', 'top-lists-sidebar', 'graphs-sidebar']) {
  // Without a saved choice, Top lists and Graphs open with the sidebar retracted; Constellations and Glossary keep their names visible.
  const storedCollapsed = storedLayout(`${id}-collapsed`)
  setSidebarCollapsed(id, storedCollapsed === null ? id !== 'constellations-sidebar' && id !== 'glossary-sidebar' : storedCollapsed === 'true')
  element(id).addEventListener('click', () => {
    const collapsed = element(id).getAttribute('aria-expanded') === 'true'
    setSidebarCollapsed(id, collapsed)
    storeLayout(`${id}-collapsed`, String(collapsed))
  }, { signal: events.signal })
}
function setConstellationsMaximized(maximized: boolean): void {
  element('constellations-panel').classList.toggle('is-maximized', maximized)
  const button = element('constellations-maximize')
  const label = `${maximized ? 'Minimize' : 'Maximize'} constellations card height`
  button.setAttribute('aria-label', label)
  button.title = label
  icon('constellations-maximize-icon', maximized ? ChevronsDownUp : ChevronsUpDown)
}
// Without a saved choice, the constellations card opens at full height.
if (storedLayout('constellations-maximized') !== 'false') setConstellationsMaximized(true)
element('constellations-maximize').addEventListener('click', () => resizeCard(element('constellations-panel'), () => {
  const maximized = !element('constellations-panel').classList.contains('is-maximized')
  setConstellationsMaximized(maximized)
  storeLayout('constellations-maximized', String(maximized))
  syncPanelLayout()
}), { signal: events.signal })
catalogRange.addEventListener('input', () => previewCatalogRange(catalogRange.valueAsNumber), { signal: events.signal })
element('filter-reset').addEventListener('click', resetAllFilters, { signal: events.signal })
const paintIcon = (shape: IconNode) => createElement(shape, { width: 20, height: 20, 'stroke-width': 1.7, 'aria-hidden': 'true' })
// Wavelength vision: a spectrum bar on a logarithmic wavelength scale, with each band's icon below in an even row.
function setWavelengthBand(id: WavelengthBandId): void {
  // The band shown needs no work, unless its values are still missing: choosing it again retries them.
  if (id === wavelengthBandId && wavelengthBandReady) return
  wavelengthBandId = id
  wavelengthBandReady = false
  renderWavelengthBand()
  // The band's measured values load first; without them (offline) the map shows the band's model.
  void loadWavelengthBandData(id).then(() => true, () => false).then((loaded) => {
    if (wavelengthBandId !== id) return
    wavelengthBandReady = loaded
    viewer?.setWavelengthBand(id)
    // An open magnitude card follows the map to its band's magnitudes.
    const magnitudeBandId = WAVELENGTH_MAGNITUDE_BANDS[id]
    if (magnitudeBandId) element('magnitude-card').dataset.magnitudeBand = magnitudeBandId
    // The Specs show the measured value in the band.
    if (selectedId !== null) renderSelection()
  })
}
function renderWavelengthBand(): void {
  const band = wavelengthBand(wavelengthBandId)
  for (const button of element('wavelength-bands').children) button.setAttribute('aria-pressed', String((button as HTMLElement).dataset.band === band.id))
  for (const segment of element('wavelength-spectrum').children) segment.toggleAttribute('data-current', (segment as HTMLElement).dataset.band === band.id)
  text('wavelength-band-name', band.label)
  text('wavelength-band-range', band.range)
  for (const description of element('wavelength-band-descriptions').children) description.toggleAttribute('data-current', (description as HTMLElement).dataset.band === band.id)
  setActiveIndicator('wavelength-active', band.id !== DEFAULT_WAVELENGTH_BAND)
  // Telescope colors run from the band's short-wavelength end to its long one; visible light keeps its own colors.
  element('wavelength-telescope-key').hidden = !telescopeColorsEnabled() || band.id === 'visible'
}
element('wavelength-telescope-ramp').style.background = wavelengthBandGradient({ colors: TELESCOPE_COLORS })
// Each band's width is the decades of wavelength it spans; the mid infrared between the two infrared bands, which
// the map does not show, stays a gap. The icon buttons below carry keyboard and screen reader access.
const spectrumSegment = (decades: number, title: string) => {
  const segment = Object.assign(document.createElement('span'), { title })
  segment.style.flexGrow = String(decades)
  return segment
}
element('wavelength-spectrum').append(...WAVELENGTH_BANDS.flatMap((band, index) => {
  const [shortest, longest] = band.wavelengthsM
  const segment = spectrumSegment(Math.log10(longest / shortest), `${band.label} (${band.range})`)
  segment.dataset.band = band.id
  segment.style.background = wavelengthBandGradient(band)
  segment.style.setProperty('--band-glow', band.colors[0])
  segment.addEventListener('click', () => setWavelengthBand(band.id), { signal: events.signal })
  const previous = WAVELENGTH_BANDS[index - 1]?.wavelengthsM[1] ?? shortest
  if (previous >= shortest) return [segment]
  const gap = spectrumSegment(Math.log10(shortest / previous), 'Mid infrared (not shown)')
  gap.className = 'wavelength-gap'
  return [gap, segment]
}))
// Copy the same logarithmic scale without the map's click handlers.
element('nebula-spectrum').append(...Array.from(element('wavelength-spectrum').children, (segment) => segment.cloneNode()))
function wavelengthButton(id: string, label: string, title: string, shape: IconNode): HTMLButtonElement {
  const button = Object.assign(document.createElement('button'), { type: 'button', className: 'wavelength-band', title })
  button.dataset.band = id
  button.setAttribute('aria-label', label)
  const swatch = Object.assign(document.createElement('span'), { className: 'wavelength-band-icon' })
  swatch.append(paintIcon(shape))
  button.append(swatch)
  return button
}
for (const band of WAVELENGTH_BANDS) {
  const button = wavelengthButton(band.id, band.label, `${band.label} (${band.range})`, band.icon)
  element('nebula-bands').append(button.cloneNode(true))
  button.addEventListener('click', () => setWavelengthBand(band.id), { signal: events.signal })
  element('wavelength-bands').append(button)
}
element('nebula-bands').append(wavelengthButton('composite', 'All wavelengths', 'All wavelengths · False-color composite', Sparkles),
  wavelengthButton('invented', 'Invented colors', 'Invented colors · As in the source image', Palette))
icon('nebula-objects', [
  ['path', { d: 'M8 3Q9 10 15 11Q9 12 8 19Q7 12 1 11Q7 10 8 3Z' }],
  ['path', { d: 'M18 1L19.2 4.8L23 6L19.2 7.2L18 11L16.8 7.2L13 6L16.8 4.8Z M18 14L19 17L22 18L19 19L18 22L17 19L14 18L17 17Z', fill: 'currentColor', stroke: 'none' }],
])
icon('nebula-reset', RotateCcw)
element('wavelength-boost').addEventListener('click', () => {
  wavelengthBoost = !wavelengthBoost
  element('wavelength-boost').setAttribute('aria-pressed', String(wavelengthBoost))
  viewer?.setWavelengthBoost(wavelengthBoost)
}, { signal: events.signal })
element('wavelength-telescope').addEventListener('click', () => {
  const enabled = element('wavelength-telescope').getAttribute('aria-pressed') !== 'true'
  element('wavelength-telescope').setAttribute('aria-pressed', String(enabled))
  setTelescopeColors(enabled)
  renderWavelengthBand()
  // The same band again recolors the map; visible light keeps its own colors.
  if (wavelengthBandId !== 'visible') viewer?.setWavelengthBand(wavelengthBandId)
}, { signal: events.signal })
// Selects an object and opens its Info, from a band's list of Info images taken in that light.
async function openObjectInfo({ id, catalog }: { id: string; catalog: string }): Promise<void> {
  await selectTopListObject({ catalog, id, designation: null })
  if (selectedId !== id || !starInfoAvailable(id)) return
  activeObjectSection = 'info'
  element<HTMLDetailsElement>('object-card-details').open = true
  syncObjectSections()
}
element('wavelength-band-descriptions').append(...WAVELENGTH_BANDS.map((band) => {
  const description = document.createElement('div')
  description.dataset.band = band.id
  description.append(Object.assign(document.createElement('p'), { textContent: band.description }))
  if (band.id === 'gamma' || band.id === 'x-ray' || band.id === 'radio') {
    description.append(Object.assign(document.createElement('p'), { textContent: 'Some nebulae remain faintly visible as reference shapes. Check “Drawn as” in Specs for emission coverage.' }))
  }
  const images: readonly { id: string; name: string; catalog: string }[] = 'infoImages' in band ? band.infoImages : []
  if (images.length) {
    const list = Object.assign(document.createElement('p'), { textContent: 'Info images: ' })
    images.forEach((object, index) => {
      const link = Object.assign(document.createElement('button'), { type: 'button', className: 'constellation-info-link', textContent: object.name })
      link.addEventListener('click', () => { void openObjectInfo(object) }, { signal: events.signal })
      list.append(...index ? [', ', link] : [link])
    })
    description.append(list)
  }
  return description
}))
renderWavelengthBand()
const paintSettingIcons: Record<PaintSettingId, IconNode> = {
  'absolute-magnitude': Sun, mass: Weight, 'bolometric-luminosity': Sparkle, distance: Ruler, 'proper-motion': MoveUpRight, 'radial-velocity': ArrowLeftRight, 'space-speed': Gauge, 'motion-direction': Compass, 'co-moving': ChevronsRight, metallicity: Atom,
  'planet-hosts': Orbit, radius: Radius, density: Box, 'angular-diameter': Diameter, temperature: Thermometer, 'main-sequence-height': ChartScatter, 'data-gaps': CircleDashed,
}
const paintSettingTooltips: Record<PaintSettingId, string> = {
  'absolute-magnitude': 'How bright each star truly is, as if all stood at the same distance. Spot luminous stars among faint neighbors.',
  mass: 'Heaviest stars brightest. Highlight the lightest to find red and brown dwarfs.',
  'bolometric-luminosity': 'Total power output at all wavelengths, not just visible light. Find the most powerful stars.',
  distance: 'Colors stars from near to far. Shorten the reach to tell nearby stars apart.',
  'proper-motion': 'How fast stars drift across our sky. Fast movers are usually close neighbors.',
  'radial-velocity': 'Blue stars approach the Sun, red ones recede. Find the stars heading our way.',
  'space-speed': 'How fast stars move through the Galaxy. The fastest are often old halo stars passing through.',
  'motion-direction': 'Colors stars by where they head in the Galaxy. Stars of one color travel together.',
  'co-moving': 'Brightens objects moving like the selected one. Select a star to find its companions and moving group.',
  metallicity: 'Metal-rich stars brightest. Highlight the metal-poor to find some of the oldest stars.',
  'planet-hosts': 'Brightens stars with known planets, more so with more planets.',
  radius: 'Largest stars brightest. Highlight the smallest to find white dwarfs.',
  density: 'Mean density from mass and radius. Separates puffed-up giants from compact white dwarfs.',
  'angular-diameter': 'How wide each star\'s disc looks from the origin. The largest are the easiest for telescopes to resolve.',
  temperature: 'Stars in their own colors, brightest within a temperature band. Slide the band to pick out cool or hot stars.',
  'main-sequence-height': 'Brightness compared with a normal star of the same temperature. Giants rise above, white dwarfs sit below.',
  'data-gaps': 'Brightens stars missing the most catalog data, showing where measurements are lacking.',
}
element('paint-settings').append(...PAINT_SETTINGS.map((paintSetting) => {
  const { id, label, legend, gradient } = paintSetting
  const initialLevel = 'level' in paintSetting ? paintSetting.level.initial : DEFAULT_PAINT_LEVEL
  const setting = document.createElement('section')
  setting.className = 'planet-atmosphere paint-setting'
  setting.dataset.paintSetting = id
  const heading = document.createElement('div')
  heading.className = 'card-subgroup-heading paint-setting-heading'
  const toggle = document.createElement('button')
  Object.assign(toggle, { type: 'button', className: 'paint-setting-toggle', title: `Paint by ${label.toLowerCase()}` })
  toggle.setAttribute('aria-label', toggle.title)
  toggle.setAttribute('aria-pressed', 'false')
  toggle.append(paintIcon(paintSettingIcons[id]))
  const body = document.createElement('div')
  Object.assign(body, { id: `paint-${id}-body`, className: 'paint-setting-body', hidden: true })
  const expand = document.createElement('button')
  Object.assign(expand, { type: 'button', className: 'paint-setting-expand' })
  expand.setAttribute('aria-expanded', 'false')
  expand.setAttribute('aria-controls', body.id)
  const settingName = Object.assign(document.createElement('span'), { className: 'mass-metric-help', textContent: label })
  expand.append(settingName)
  const tooltip = Object.assign(document.createElement('span'), { id: `paint-${id}-tooltip`, className: 'tooltip mass-metric-tooltip', textContent: paintSettingTooltips[id] })
  tooltip.setAttribute('role', 'tooltip')
  expand.setAttribute('aria-describedby', tooltip.id)
  attachPopoverTooltip(settingName, tooltip, undefined, expand)
  const chevron = paintIcon(ChevronUp)
  chevron.classList.add('paint-setting-chevron')
  // Holds the name and scale buttons, so the buttons can wrap below the name beside the toggle and chevron.
  const title = document.createElement('div')
  title.className = 'paint-setting-title'
  title.append(expand)
  if (!('fixed' in paintSetting)) {
    const scales: readonly (readonly [string, string])[] = 'scales' in paintSetting ? paintSetting.scales : [['Rank', 'Rank the visible objects'], ['Linear', 'Fixed linear scale']]
    title.append(choiceButtons('paintScale', `${label} scale`, scales[0]![0], scales.map(([name, scaleTitle]) => [name, name, scaleTitle])))
  }
  heading.append(toggle, title, tooltip, chevron)
  const bar = document.createElement('div')
  bar.className = 'paint-legend'
  const level = document.createElement('input')
  Object.assign(level, { type: 'range', min: String(PAINT_LEVEL_RANGE[0]), max: String(PAINT_LEVEL_RANGE[1]), step: '0.01', value: String(initialLevel) })
  level.setAttribute('aria-label', 'level' in paintSetting ? paintSetting.level.label : `${label} midpoint`)
  bar.style.setProperty('--paint-legend', gradient(initialLevel, DEFAULT_PAINT_CONTROLS, colorBlindPalette))
  bar.append(level)
  const bounds = document.createElement('div')
  bounds.className = 'range-bounds'
  bounds.setAttribute('aria-hidden', 'true')
  bounds.append(...legend.bounds.map((bound) => Object.assign(document.createElement('span'), { textContent: bound })))
  // More than two labels mark their places along the legend.
  if (legend.bounds.length > 2) {
    bounds.classList.add('paint-ticks')
    bounds.childNodes.forEach((span, index) => { (span as HTMLElement).style.left = `${index / (legend.bounds.length - 1) * 100}%` })
  }
  // The visible objects' distribution and missing count appear while the setting paints or is open.
  const histogram = Object.assign(document.createElement('div'), { className: 'paint-histogram', hidden: true })
  histogram.setAttribute('aria-hidden', 'true')
  histogram.append(...Array.from({ length: PAINT_HISTOGRAM_BINS }, () => document.createElement('i')))
  body.append(histogram, bar, bounds, Object.assign(document.createElement('p'), { className: 'filter-hint paint-missing', hidden: true }))
  if ('wheel' in legend) {
    const wheel = document.createElement('div')
    wheel.className = 'paint-wheel'
    wheel.setAttribute('aria-hidden', 'true')
    const disc = document.createElement('i')
    disc.style.setProperty('--paint-legend', legend.wheel.gradient(initialLevel, DEFAULT_PAINT_CONTROLS, colorBlindPalette))
    wheel.append(disc, ...legend.wheel.labels.map((text) => Object.assign(document.createElement('span'), { textContent: text })))
    body.append(wheel)
  }
  const channels = document.createElement('div')
  channels.className = 'range-heading paint-control'
  const channelGroup = choiceButtons('paintChannel', `${label} paints`, null, PAINT_CHANNELS.map((channel) => [channel, channel === 'color' ? 'Color' : 'Size']))
  channels.append(Object.assign(document.createElement('span'), { textContent: 'Paints' }), channelGroup)
  body.append(channels)
  if ('ends' in paintSetting) {
    const ends = document.createElement('div')
    ends.className = 'range-heading paint-control'
    const endGroup = choiceButtons('paintEnd', `${label} highlight`, 'high', paintSetting.ends.map((end, index) => [index ? 'high' : 'low', end]))
    ends.append(Object.assign(document.createElement('span'), { textContent: 'Highlight' }), endGroup)
    body.append(ends)
  }
  body.append(...('controls' in paintSetting ? paintSetting.controls : []).map(({ name, label: controlLabel, text }) => {
    const control = document.createElement('div')
    control.className = 'range-filter paint-control'
    const input = Object.assign(document.createElement('input'), { id: `paint-${id}-${name}`, type: 'range', min: '0', max: '1', step: '0.01', value: String(DEFAULT_PAINT_CONTROLS[name]) })
    input.dataset.paintControl = name
    const controlHeading = document.createElement('div')
    controlHeading.className = 'range-heading'
    controlHeading.append(Object.assign(document.createElement('label'), { htmlFor: input.id, textContent: controlLabel }),
      Object.assign(document.createElement('output'), { htmlFor: input.id, textContent: text(DEFAULT_PAINT_CONTROLS[name], initialLevel) }))
    control.append(controlHeading, input)
    return control
  }))
  body.append(Object.assign(document.createElement('p'), { className: 'filter-hint', textContent: legend.note }))
  setting.append(heading, body)
  return setting
}))
/** The elements and definition of each paint setting, in display order. */
const paintSettingParts = new Map(PAINT_SETTINGS.map((definition) => {
  const setting = element('paint-settings').querySelector<HTMLElement>(`[data-paint-setting="${definition.id}"]`)!
  return [definition.id, {
    id: definition.id, gradient: definition.gradient, legend: definition.legend, initialLevel: 'level' in definition ? definition.level.initial : DEFAULT_PAINT_LEVEL,
    toggle: setting.querySelector<HTMLButtonElement>('.paint-setting-toggle')!,
    level: setting.querySelector<HTMLInputElement>('.paint-legend input')!,
    controls: ('controls' in definition ? definition.controls : []).map((control) => ({ control, input: setting.querySelector<HTMLInputElement>(`[data-paint-control="${control.name}"]`)! })),
    bounds: setting.querySelectorAll<HTMLSpanElement>('.range-bounds span'),
    body: setting.querySelector<HTMLElement>('.paint-setting-body')!,
    wheel: setting.querySelector<HTMLElement>('.paint-wheel > i'),
    histogram: setting.querySelector<HTMLElement>('.paint-histogram')!,
    missing: setting.querySelector<HTMLElement>('.paint-missing')!,
    scales: setting.querySelectorAll<HTMLButtonElement>('[data-paint-scale]'),
    channels: setting.querySelectorAll<HTMLButtonElement>('[data-paint-channel]'),
    ends: setting.querySelectorAll<HTMLButtonElement>('[data-paint-end]'),
  }] as const
}))
const paintSettingPartsAt = (target: Element) => {
  const id = target.closest<HTMLElement>('[data-paint-setting]')?.dataset.paintSetting
  return isPaintSettingId(id) ? paintSettingParts.get(id)! : null
}
element('paint-settings').addEventListener('click', (event) => resizeCard(element('paint-panel'), () => {
  // The chevron sits right of the scale buttons, outside the expand button, and expands like it.
  const chevron = event.target instanceof Element ? event.target.closest('.paint-setting-chevron') : null
  const button = event.target instanceof Element ? chevron?.parentElement!.querySelector<HTMLButtonElement>('.paint-setting-expand') ?? event.target.closest('button') : null
  const parts = button && paintSettingPartsAt(button)
  if (!button || !parts) return
  if (button.dataset.paintScale) {
    if (button.dataset.paintScale === 'Linear') linearPaintSettings.add(parts.id)
    else linearPaintSettings.delete(parts.id)
    parts.scales.forEach((scale) => scale.setAttribute('aria-pressed', String(scale === button)))
    paintVisible()
    return
  }
  if (button.dataset.paintEnd) {
    paintControls.set(parts.id, { ...paintControls.get(parts.id) ?? DEFAULT_PAINT_CONTROLS, reversed: button.dataset.paintEnd === 'low' })
    parts.ends.forEach((end) => end.setAttribute('aria-pressed', String(end === button)))
    showPaintLevel(parts, parts.level.valueAsNumber)
    paintVisible()
    return
  }
  if (button.dataset.paintChannel) {
    const channel = button.dataset.paintChannel as PaintChannel
    const current = paintChannelsOf(parts.id)
    const next = PAINT_CHANNELS.filter((candidate) => candidate === channel ? !current.includes(channel) : current.includes(candidate))
    // A setting keeps at least one channel.
    if (!next.length) return
    paintChannels.set(parts.id, next)
    if (paintSettings.has(parts.id)) claimPaintChannels(parts.id)
    showPaintState()
    paintVisible()
    return
  }
  if (button.classList.contains('paint-setting-expand')) {
    const expanded = button.getAttribute('aria-expanded') !== 'true'
    button.setAttribute('aria-expanded', String(expanded))
    element(button.getAttribute('aria-controls')!).hidden = !expanded
    if (expanded) showPaintLegends()
    return
  }
  const wasPainting = paintSettings.size > 0
  if (!paintSettings.delete(parts.id)) {
    paintSettings.set(parts.id, parts.level.valueAsNumber)
    claimPaintChannels(parts.id)
  }
  showPaintState()
  setPaintCompact(paintSettings.size > 0)
  // Painting ignores Hide fainter objects, so starting or stopping it can change the objects on the map.
  const toggledPainting = wasPainting !== paintSettings.size > 0
  paintVisible(toggledPainting)
  if (toggledPainting && hideFainterObjects) graphs?.refresh()
}), { signal: events.signal })
element('paint-settings').addEventListener('input', (event) => {
  const input = event.target
  const parts = input instanceof HTMLInputElement ? paintSettingPartsAt(input) : null
  if (!parts || !Number.isFinite(parts.level.valueAsNumber)) return
  const changed = parts.controls.find((control) => control.input === input)
  if (changed) paintControls.set(parts.id, { ...paintControls.get(parts.id) ?? DEFAULT_PAINT_CONTROLS, [changed.control.name]: changed.input.valueAsNumber })
  showPaintLevel(parts, parts.level.valueAsNumber)
  if (!paintSettings.has(parts.id)) return
  paintSettings.set(parts.id, parts.level.valueAsNumber)
  paintVisible()
}, { signal: events.signal })
/** Shows a setting's legend and slider readouts at its level and controls. */
function showPaintLevel(parts: NonNullable<ReturnType<typeof paintSettingPartsAt>>, level: number): void {
  const controls = paintControls.get(parts.id) ?? DEFAULT_PAINT_CONTROLS
  parts.level.parentElement!.style.setProperty('--paint-legend', parts.gradient(level, controls, colorBlindPalette))
  if (parts.wheel && 'wheel' in parts.legend) parts.wheel.style.setProperty('--paint-legend', parts.legend.wheel.gradient(level, controls, colorBlindPalette))
  parts.controls.forEach(({ control, input }) => { input.parentElement!.querySelector('output')!.textContent = control.text(controls[control.name], level) })
}
/** Hands the setting's channels over from the other enabled settings, turning off those left without one. */
function claimPaintChannels(id: PaintSettingId): void {
  const claimed = paintChannelsOf(id)
  for (const other of [...paintSettings.keys()]) {
    if (other === id) continue
    const left = paintChannelsOf(other).filter((channel) => !claimed.includes(channel))
    if (left.length) paintChannels.set(other, left)
    else paintSettings.delete(other)
  }
}
/** Shows which settings paint and the channels each one claims. */
function showPaintState(): void {
  paintSettingParts.forEach((parts) => {
    const channels = paintChannelsOf(parts.id)
    parts.toggle.setAttribute('aria-pressed', String(paintSettings.has(parts.id)))
    parts.channels.forEach((button) => button.setAttribute('aria-pressed', String(channels.includes(button.dataset.paintChannel as PaintChannel))))
  })
  setActiveIndicator('paint-active', paintSettings.size > 0)
}
/** Paints by the given settings, channels and options; settings left out are off at their defaults. */
function applyPaint(entries: NonNullable<SavedViewSettings['paint']>, keepSize = false): void {
  const wasPainting = paintSettings.size > 0
  paintSettings.clear()
  linearPaintSettings.clear()
  paintControls.clear()
  paintChannels.clear()
  setPaintZoomShrink(!keepSize)
  entries.forEach(([id, level, channels, options]) => {
    paintSettings.set(id, level)
    if (channels) paintChannels.set(id, channels)
    if (!options) return
    const { linear, ...controls } = options
    if (linear) linearPaintSettings.add(id)
    paintControls.set(id, { ...DEFAULT_PAINT_CONTROLS, ...controls })
  })
  paintSettingParts.forEach((parts) => {
    const level = paintSettings.get(parts.id) ?? parts.initialLevel, controls = paintControls.get(parts.id) ?? DEFAULT_PAINT_CONTROLS
    parts.scales.forEach((scale, index) => scale.setAttribute('aria-pressed', String(index === Number(linearPaintSettings.has(parts.id)))))
    parts.ends.forEach((end, index) => end.setAttribute('aria-pressed', String(index === Number(!controls.reversed))))
    parts.level.value = String(level)
    parts.controls.forEach(({ control, input }) => { input.value = String(controls[control.name]) })
    showPaintLevel(parts, level)
  })
  showPaintState()
  setPaintCompact(paintSettings.size > 0)
  paintVisible(true)
  if (hideFainterObjects && wasPainting !== paintSettings.size > 0) graphs?.refresh()
}
/** On mobile, a compact Paint card shows only the painting settings; the heading's button brings the others back. */
function setPaintCompact(compact: boolean): void {
  element('paint-panel').classList.toggle('is-compact', compact)
  const button = element('paint-expand')
  const label = compact ? 'Show all paint settings' : 'Show only active paint settings'
  button.hidden = !paintSettings.size
  button.setAttribute('aria-label', label)
  button.title = label
  icon('paint-expand-icon', compact ? ChevronsUpDown : ChevronsDownUp)
}
let endCardResize: (() => void) | undefined
/** A dock card eases to the height a change leaves it with, as a stepped-to card eases to its size. */
function resizeCard(card: HTMLElement, change: () => void): void {
  const from = card.offsetHeight
  endCardResize?.()
  change()
  const to = card.offsetHeight
  if (!from || to === from || reducedMotion.matches) return
  // Map labels settle once the card has, rather than at every step.
  card.classList.add('is-folding')
  const resize = card.animate({ height: [`${from}px`, `${to}px`] }, { duration: STREAM_MS, easing: STREAM_EASING })
  endCardResize = () => {
    endCardResize = undefined
    resize.cancel()
    card.classList.remove('is-folding')
    viewer?.refreshObstacles()
  }
  resize.onfinish = endCardResize
}
/** The objects the map filter shows, leaving out a selection it shows only because it is selected. */
function paintableStars(): Star[] {
  return objectList.mapItems(objectListFilter(baseMapFilter(null))).map(({ star }) => star)
}
/** Shows the legends of painting or open settings, fitted to the visible objects, and returns the fitted paint; refitting gathers the objects again. */
function showPaintLegends(refit = false): FittedPaint | null {
  const settings = [...paintSettingParts.values()]
  const shown = settings.filter((parts) => paintSettings.has(parts.id) || !parts.body.hidden)
  if (!shown.length) paintStars = null
  else if (refit || !paintStars) paintStars = paintableStars()
  const context: PaintContext = {
    origin: starById(referenceId) ?? { x_pc: 0, y_pc: 0, z_pc: 0 }, selected: starById(selectedId), unit: distanceUnit, colorBlindPalette,
  }
  const fitted = paintStars && starPainter(paintSettings, paintStars, linearPaintSettings, paintControls, paintChannels, context)
  settings.forEach((parts) => {
    const legend = fitted?.legends.get(parts.id) ?? (paintStars && shown.includes(parts) ? paintLegend(parts.id, paintStars, linearPaintSettings.has(parts.id), context) : undefined)
    const bounds = legend?.bounds ?? parts.legend.bounds
    parts.bounds.forEach((span, index) => { span.textContent = bounds[index]! })
    parts.histogram.hidden = !legend
    parts.missing.hidden = !legend?.missing
    if (!legend) return
    const peak = Math.max(1, ...legend.histogram)
    // Single objects stay visible beside crowded bins.
    legend.histogram.forEach((count, index) => { (parts.histogram.children[index] as HTMLElement).style.height = count ? `max(1px, ${count / peak * 100}%)` : '0' })
    parts.missing.textContent = `${legend.missing.toLocaleString('en-US')} ${legend.missing === 1 ? 'object' : 'objects'} without ${parts.legend.missing}.`
  })
  return fitted
}
/** Paints by the enabled settings and shows their legends. */
function paintVisible(refit = false): void {
  viewer?.setStarPaint(showPaintLegends(refit)?.painter ?? null)
}
/** Refits the paint and shown legends when filtering changes which objects are visible. */
function refitPaint(): void {
  if (!paintStars) return
  const stars = paintableStars()
  if (stars.length === paintStars.length && stars.every((star, index) => star === paintStars![index])) return
  paintStars = stars
  paintVisible()
}
function setPaintZoomShrink(enabled: boolean): void {
  paintZoomShrink = enabled
  element('paint-keep-size').setAttribute('aria-pressed', String(!enabled))
  viewer?.setStarPaintZoomShrink(enabled)
}
element('paint-keep-size').addEventListener('click', () => setPaintZoomShrink(!paintZoomShrink), { signal: events.signal })
element('tools-reset').addEventListener('click', () => ({ orbit: orbitTool, telescope: telescopeTool, builder: starBuilder, light: lightFronts })[activeTool]?.reset(), { signal: events.signal })
element('paint-reset').addEventListener('click', () => resizeCard(element('paint-panel'), () => applyPaint([])), { signal: events.signal })
element('paint-expand').addEventListener('click', () => resizeCard(element('paint-panel'), () => setPaintCompact(!element('paint-panel').classList.contains('is-compact'))), { signal: events.signal })
element('filter-save').addEventListener('click', saveCurrentFilter, { signal: events.signal })
catalogRange.addEventListener('change', () => {
  const catalog = sliderCatalogs[catalogRange.valueAsNumber]
  if (catalog) void switchCatalog(catalog.manifest.id)
}, { signal: events.signal })
element('show-western-constellation-stars').addEventListener('change', () => {
  showWesternConstellationStars = element<HTMLInputElement>('show-western-constellation-stars').checked
  void switchCatalog(activeCatalogId, true)
}, { signal: events.signal })
element('show-naked-eye-stars').addEventListener('change', () => {
  showNakedEyeStars = element<HTMLInputElement>('show-naked-eye-stars').checked
  void switchCatalog(activeCatalogId, true)
}, { signal: events.signal })
element('show-notable-distant-stars').addEventListener('change', () => {
  showNotableDistantStars = element<HTMLInputElement>('show-notable-distant-stars').checked
  // Visible pulsars already load these companions.
  if (!compactObjectsVisible(visibleKeys)) void switchCatalog(activeCatalogId, true)
}, { signal: events.signal })
element('distance-units').addEventListener('change', () => {
  distanceUnit = element<HTMLInputElement>('unit-ly').checked ? 'ly' : 'pc'
  storeLayout('distance-unit', distanceUnit)
  viewer?.setDistanceUnit(distanceUnit)
  renderDistances()
  renderSpaceship()
  constellationBrowser?.refresh()
  if (paintStars) paintVisible()
}, { signal: events.signal })
element('star-colors').addEventListener('change', () => {
  starColorMode = element<HTMLInputElement>('star-colors-exaggerated').checked ? 'exaggerated' : 'real'
  storeLayout('color-mode', starColorMode)
  objectList.setColorMode(starColorMode)
  renderSelection()
  updateSelectionHistoryControls()
  viewer?.setStarColorMode(starColorMode)
  nebulaCard?.setColorMode(starColorMode)
  graphs?.refresh()
  constellationBrowser?.refresh()
}, { signal: events.signal })
element('star-style').addEventListener('change', () => {
  starStyle = element<HTMLInputElement>('star-style-realistic').checked ? 'realistic' : 'exaggerated'
  storeLayout('star-style', starStyle)
  viewer?.setStarStyle(starStyle)
  syncFaintStarsAvailability()
  refreshConstellationCharts()
  refreshDistanceCard()
}, { signal: events.signal })
element('star-brightness').addEventListener('change', () => {
  starBrightness = element<HTMLInputElement>('star-brightness-high').checked ? 'high' : 'normal'
  storeLayout('star-brightness', starBrightness)
  viewer?.setStarBrightness(starBrightness)
  refreshConstellationCharts()
  refreshDistanceCard()
}, { signal: events.signal })
element('label-style').addEventListener('change', () => {
  labelStyle = element<HTMLInputElement>('label-style-futuristic').checked ? 'futuristic' : 'basic'
  storeLayout('label-style', labelStyle)
  viewer?.setLabelStyle(labelStyle)
}, { signal: events.signal })
element('faint-stars').addEventListener('change', () => {
  faintStars = element<HTMLInputElement>('faint-stars-lifted').checked ? 'lifted' : 'natural'
  storeLayout('faint-stars', faintStars)
  viewer?.setFaintStars(faintStars)
}, { signal: events.signal })
function setHdNebulae(enabled: boolean): void {
  hdNebulae = enabled
  element<HTMLInputElement>('hd-nebulae').checked = enabled
  storeLayout('hd-nebulae', String(enabled))
  viewer?.setHdNebulae(hdNebulae && hdNebulaeAwake)
}
element('hd-nebulae').addEventListener('change', () => {
  hdNebulaeAwake = true
  setHdNebulae(element<HTMLInputElement>('hd-nebulae').checked)
}, { signal: events.signal })
for (const type of ['pointerdown', 'wheel', 'keydown']) element('scene').addEventListener(type, () => {
  if (hdNebulaeAwake) return
  hdNebulaeAwake = true
  viewer?.setHdNebulae(hdNebulae)
}, { signal: events.signal, capture: true, passive: true })
element('highlight-faint-objects').addEventListener('change', () => {
  highlightFaintObjects = element<HTMLInputElement>('highlight-faint-objects').checked
  storeLayout('highlight-faint-objects', String(highlightFaintObjects))
  viewer?.setFaintHighlight(highlightFaintObjects)
}, { signal: events.signal })
element('theme').addEventListener('change', () => {
  const theme = element<HTMLSelectElement>('theme-select').value
  // The Glass rules apply only while the root names the theme.
  if (theme === 'glass') document.documentElement.dataset.theme = theme
  else delete document.documentElement.dataset.theme
  storeLayout('theme', theme)
}, { signal: events.signal })
element('shader').addEventListener('change', () => {
  const selected = element<HTMLSelectElement>('shader-select').value as Shader
  if (!SHADERS.includes(selected)) return
  shader = selected
  storeLayout('shader', shader)
  viewer?.setShader(shader)
}, { signal: events.signal })
// Exaggerated stars already keep faint stars visible, so the lift only applies to realistic stars.
function syncFaintStarsAvailability(): void {
  for (const input of element('faint-stars').querySelectorAll('input')) input.disabled = starStyle !== 'realistic'
}
element('color-blind-palette').addEventListener('change', () => {
  colorBlindPalette = element<HTMLInputElement>('color-blind-palette').checked
  storeLayout('color-blind-palette', String(colorBlindPalette))
  paintSettingParts.forEach((parts) => showPaintLevel(parts, parts.level.valueAsNumber))
  if (paintStars) paintVisible()
}, { signal: events.signal })
const magnitudeLimitInput = element<HTMLInputElement>('magnitude-limit')
const magnitudeLimitGuides = MAGNITUDE_VISIBILITY_GUIDES.filter((guide) => guide.limit <= Number(magnitudeLimitInput.max))
element('magnitude-limit-markers').replaceChildren(...magnitudeLimitGuides.map((guide) => {
  const marker = document.createElement('span')
  marker.style.left = `${guide.limit / Number(magnitudeLimitInput.max) * 100}%`
  marker.append(createElement(guide.icon, { width: 12, height: 12, 'stroke-width': 1.7 }))
  return marker
}))
text('magnitude-limit-guides', `Approximate visibility limits: ${magnitudeLimitGuides.map((guide) => `${guide.name.toLowerCase()} +${guide.limit}`).join(', ')}.`)
element('magnitude-limit').addEventListener('input', () => {
  const input = element<HTMLInputElement>('magnitude-limit')
  if (!input.validity.valid || !Number.isFinite(input.valueAsNumber)) return
  magnitudeLimit = input.valueAsNumber
  text('magnitude-limit-value', String(magnitudeLimit))
  viewer?.setVisibility(observerId, magnitudeLimit, hideFainterObjects)
}, { signal: events.signal })
element('magnitude-limit').addEventListener('change', () => {
  element<HTMLInputElement>('magnitude-limit').value = String(magnitudeLimit)
  // Paint and Graphs follow once the slider settles; the map already updated while dragging.
  if (hideFainterObjects) refreshMapObjects()
}, { signal: events.signal })
element('hide-fainter-objects').addEventListener('change', () => {
  hideFainterObjects = element<HTMLInputElement>('hide-fainter-objects').checked
  viewer?.setVisibility(observerId, magnitudeLimit, hideFainterObjects)
  refreshMapObjects()
}, { signal: events.signal })
element('object-distance-limit').addEventListener('input', () => {
  const input = element<HTMLInputElement>('object-distance-limit')
  if (!input.validity.valid || !Number.isFinite(input.valueAsNumber)) return
  objectDistanceLimitLy = OBJECT_DISTANCE_STEPS_LY[input.valueAsNumber] ?? objectDistanceLimitLy
  renderObjectDistanceLimit()
  objectList.setFilter(objectListFilter())
  refitPaint()
  viewer?.setObjectDistanceLimit(objectDistanceLimitLy)
}, { signal: events.signal })
// Graphs follow once the slider settles.
element('object-distance-limit').addEventListener('change', () => graphs?.refresh(), { signal: events.signal })
element('power-saving-mode').addEventListener('change', () => {
  powerSavingMode = element<HTMLInputElement>('power-saving-mode').checked
  viewer?.setPowerSavingMode(powerSavingMode)
  nebulaCard?.setPowerSaving(powerSavingMode)
}, { signal: events.signal })
const frameTime = (ms: number | null) => ms === null ? '–' : `${ms.toFixed(ms < 10 ? 2 : 1)} ms`
const megabytes = (bytes: number) => `${formatNumber(bytes / 1e6, 0)} MB`
function showRenderStats(stats: RenderStats & RenderSetup): void {
  text('render-stats-gpu', stats.gpuTimer ? frameTime(stats.gpuMs) : 'n/a')
  text('render-stats-main-thread', frameTime(stats.mainThreadMs))
  text('render-stats-fps', stats.framesPerSecond === 0 ? 'Idle' : `${Math.round(stats.framesPerSecond)} fps`)
  text('render-stats-target', `${stats.targetFps} fps`)
  text('render-stats-refresh', stats.refreshRate === null ? '–' : `${Math.round(stats.refreshRate)} Hz`)
  text('render-stats-resolution', `${stats.width}×${stats.height}`)
  text('render-stats-pixel-ratio', `${formatNumber(stats.pixelRatio, 2)}×`)
  text('render-stats-msaa', stats.multisampling ? 'On' : 'Off')
  text('render-stats-power-saving', stats.powerSaving ? 'On' : 'Off')
  text('render-stats-draw-calls', formatNumber(stats.drawCalls, 0))
  text('render-stats-points', formatNumber(stats.points, 0))
  text('render-stats-lines', formatNumber(stats.lines, 0))
  text('render-stats-triangles', formatNumber(stats.triangles, 0))
  text('render-stats-programs', formatNumber(stats.programs, 0))
  text('render-stats-geometries', formatNumber(stats.geometries, 0))
  text('render-stats-textures', formatNumber(stats.textures, 0))
  text('render-stats-gpu-memory', megabytes(stats.gpuBytes))
  text('render-stats-page-memory', stats.pageBytes === null ? 'n/a' : megabytes(stats.pageBytes))
}
element('render-stats-visible').addEventListener('change', () => {
  renderStatsVisible = element<HTMLInputElement>('render-stats-visible').checked
  storeLayout('render-stats', String(renderStatsVisible))
  element('render-stats').hidden = !renderStatsVisible
  viewer?.setRenderStatsListener(renderStatsVisible ? showRenderStats : null)
}, { signal: events.signal })
element('render-stats-close').addEventListener('click', () => element('render-stats-visible').click(), { signal: events.signal })
const renderStatsHeader = element('render-stats-header')
/** Where the drag holds the window, from its top left corner. */
let renderStatsGrip: { x: number; y: number } | null = null
renderStatsHeader.addEventListener('pointerdown', (event) => {
  if (event.button || (event.target as Element).closest('button')) return
  const tile = element('render-stats')
  renderStatsHeader.setPointerCapture(event.pointerId)
  renderStatsGrip = { x: event.clientX - tile.offsetLeft, y: event.clientY - tile.offsetTop }
}, { signal: events.signal })
renderStatsHeader.addEventListener('pointermove', (event) => {
  if (!renderStatsGrip || !renderStatsHeader.hasPointerCapture(event.pointerId)) return
  const tile = element('render-stats')
  tile.dataset.moved = ''
  // Clamped in CSS, so the window also stays in reach when the browser window shrinks.
  tile.style.inset = `clamp(0px, ${event.clientY - renderStatsGrip.y}px, 100% - ${tile.offsetHeight}px) auto auto clamp(0px, ${event.clientX - renderStatsGrip.x}px, 100% - ${tile.offsetWidth}px)`
  tile.style.margin = '0'
}, { signal: events.signal })
renderStatsHeader.addEventListener('lostpointercapture', () => {
  renderStatsGrip = null
  viewer?.refreshObstacles()
}, { signal: events.signal })
element('label-limit').addEventListener('input', () => {
  const input = element<HTMLInputElement>('label-limit')
  if (!input.validity.valid || !Number.isFinite(input.valueAsNumber)) return
  labelLimit = input.valueAsNumber
  input.setAttribute('aria-valuetext', labelLimit === 0 ? 'Off' : `${labelLimit} labels`)
  text('label-limit-value', labelLimit === 0 ? 'Off' : String(labelLimit))
  storeLayout('label-limit', String(labelLimit))
  viewer?.setLabelLimit(labelLimit)
}, { signal: events.signal })
element('motion-arrows-visible').addEventListener('change', () => {
  motionArrowsVisible = element<HTMLInputElement>('motion-arrows-visible').checked
  viewer?.setMotionArrowsVisible(motionArrowsVisible)
}, { signal: events.signal })
element('earth-orbit-mode').addEventListener('input', () => {
  const input = element<HTMLInputElement>('earth-orbit-mode')
  const mode = EARTH_ORBIT_MODES[input.valueAsNumber]
  if (!mode) return
  earthOrbitMode = mode
  const label = earthOrbitModeLabel(mode)
  input.setAttribute('aria-valuetext', label)
  text('earth-orbit-mode-value', label)
  storeLayout('earth-orbit-mode', mode)
  viewer?.setEarthOrbitDate(earthOrbitDateForMode(mode))
}, { signal: events.signal })
element('visibility-cone-mode').addEventListener('input', () => {
  const mode = VISIBILITY_CONE_MODES[element<HTMLInputElement>('visibility-cone-mode').valueAsNumber]
  if (!mode) return
  visibilityConeMode = mode
  syncVisibilityConeControl()
  storeLayout('visibility-cone-mode', mode)
  viewer?.setVisibilityCone(visibilityConeView())
}, { signal: events.signal })
// Constellation cards render on demand, so their latitude selects are heard here.
document.addEventListener('change', (event) => {
  const target = event.target
  if (!(target instanceof HTMLSelectElement) || target.dataset.constellationPart !== 'constellation-latitude') return
  visibilityLatitude = Number(target.value)
  viewer?.setVisibilityCone(visibilityConeView())
  if (!observerView) return
  // Until the card has a latitude of its own, it follows the constellation card's.
  if (observerViewAnchorId === 'sun' && observerCardLatitude === null) viewer?.setObserverFrame(observerFrame())
  updateObserverControl()
}, { signal: events.signal })
element('milky-way-visible').addEventListener('change', () => {
  milkyWayVisible = element<HTMLInputElement>('milky-way-visible').checked
  storeLayout('milky-way-visible', String(milkyWayVisible))
  viewer?.setMilkyWayVisible(milkyWayVisible)
  updateObjectListFilter()
}, { signal: events.signal })
element('orientation-globe-select').addEventListener('change', () => {
  orientationGlobeMode = element<HTMLSelectElement>('orientation-globe-select').value as SkyGridMode
  storeLayout('orientation-globe', orientationGlobeMode)
  orientationGlobe.setMode(orientationGlobeMode)
}, { signal: events.signal })
element('oort-cloud-visible').addEventListener('change', () => {
  oortCloudVisible = element<HTMLInputElement>('oort-cloud-visible').checked
  storeLayout('oort-cloud-visible', String(oortCloudVisible))
  viewer?.setOortCloudVisible(oortCloudVisible)
}, { signal: events.signal })
element('motion-years').addEventListener('change', () => {
  const years = Number(element<HTMLSelectElement>('motion-years').value) as MotionYears
  if (!MOTION_YEAR_OPTIONS.includes(years)) return
  motionYears = years
  viewer?.setMotionYears(years)
}, { signal: events.signal })
element('motion-frame').addEventListener('change', () => {
  motionFrame = element<HTMLInputElement>('motion-frame-solar').checked ? 'solar' : 'galactic'
  applyMotionFrame()
  refreshDistanceCard()
  if (neighborhoodCenter) applyNeighborhood()
}, { signal: events.signal })
element('time-play').addEventListener('click', () => {
  if (!simulationPlaying) {
    if (simulationYears >= SIMULATION_YEAR_LIMIT) simulationDirection = -1
    else if (simulationYears <= -SIMULATION_YEAR_LIMIT) simulationDirection = 1
  }
  setSimulationPlaying(!simulationPlaying)
}, { signal: events.signal })
for (const direction of ['left', 'right'] as const) {
  element(`rotation-${direction}`).addEventListener('click', () => setAutoRotation(autoRotation === direction ? null : direction), { signal: events.signal })
}
element('rotation-reset').addEventListener('click', () => {
  if (!autoRotationStart) return
  const start = autoRotationStart
  autoRotationStart = null
  setAutoRotation(null)
  viewer?.setViewState(start)
}, { signal: events.signal })
for (const [id, step] of [['rotation-faster', 1], ['rotation-slower', -1]] as const) {
  element(id).addEventListener('click', () => {
    autoRotationSpeedIndex = Math.max(0, Math.min(AUTO_ROTATION_SECONDS_PER_TURN.length - 1, autoRotationSpeedIndex + step))
    applyAutoRotation()
    renderAutoRotation()
  }, { signal: events.signal })
}
element('time-now').addEventListener('click', () => {
  simulationDirection = 1
  setSimulationYears(0)
  setSimulationPlaying(false)
}, { signal: events.signal })
element('distance-3d').addEventListener('click', () => {
  distance3d = !distance3d
  storeLayout('distance-3d', String(distance3d))
  refreshDistanceCard()
}, { signal: events.signal })
element('distance-time-reset').addEventListener('click', () => setDistanceYears(0), { signal: events.signal })
// The facts re-render with a new LSR button, so focus moves to it. Safari also resets the scroll position then.
element('distance-facts').addEventListener('click', (event) => {
  if (!(event.target instanceof Element && event.target.closest('#distance-lsr'))) return
  distanceLsr = !distanceLsr
  storeLayout('distance-lsr', String(distanceLsr))
  const scroller = element('distance-facts').closest('.card-scroll-content')!
  const { scrollTop } = scroller
  refreshDistanceCard()
  document.getElementById('distance-lsr')?.focus({ preventScroll: true })
  scroller.scrollTop = scrollTop
}, { signal: events.signal })
element('time-follow').addEventListener('click', () => {
  followSelection = !followSelection
  viewer?.setFollowSelection(followSelection)
  renderFollowState()
}, { signal: events.signal })
timeSlider.addEventListener('input', () => {
  if (!timeSlider.validity.valid || !Number.isFinite(timeSlider.valueAsNumber)) return
  setSimulationYears(timeSlider.valueAsNumber)
  setSimulationPlaying(false)
}, { signal: events.signal })
distanceTimeSlider.addEventListener('input', () => {
  if (distanceTimeSlider.validity.valid && Number.isFinite(distanceTimeSlider.valueAsNumber)) setDistanceYears(distanceTimeSlider.valueAsNumber)
}, { signal: events.signal })
element('time-slower').addEventListener('click', () => {
  playbackSecondsPerThousandYears = playbackSecondsPerThousandYears < 1
    ? 1
    : Math.min(15, playbackSecondsPerThousandYears + 1)
  renderPlaybackSpeed()
}, { signal: events.signal })
element('time-faster').addEventListener('click', () => {
  playbackSecondsPerThousandYears = playbackSecondsPerThousandYears <= 1
    ? 0.5
    : Math.max(1, playbackSecondsPerThousandYears - 1)
  renderPlaybackSpeed()
}, { signal: events.signal })
window.addEventListener('resize', () => {
  syncSelectedObjectLayout()
  syncObjectTypeLayout()
  if (!element('spectral-card').hidden) positionCardHeaderTooltips(element('spectral-card'))
  syncVisibilityObserverLayout()
  syncViewCenterInset()
  const star = starById(selectedId)
  if (star && !element('radius-card').hidden) renderRadiusCard(star)
  if (star && !element('mass-card').hidden) renderMassCard(star)
  if (star && !element('luminosity-card').hidden) renderLuminosityCard(star)
  if (star && !element('temperature-card').hidden) renderTemperatureCard(star)
  if (star && !element('magnitude-card').hidden) renderMagnitudeCard(star)
  refreshDistanceCard()
}, { signal: events.signal })
filterTiles.addEventListener('change', (event) => {
  const input = event.target
  if (!(input instanceof HTMLInputElement)) return
  const { category, filterKey } = input.dataset
  if (isFilterCategoryId(category)) {
    if (input.checked) filterCategories.add(category)
    else filterCategories.delete(category)
  } else if (isFilterKey(filterKey)) {
    if (input.checked) filterSubtypes.add(filterKey)
    else filterSubtypes.delete(filterKey)
  } else {
    // A catalog switch, handled by its own listener, can change whether the tile's show-all button has anything left to do.
    renderObjectFilter()
    return
  }
  applyObjectFilter()
}, { signal: events.signal })
filterTiles.addEventListener('click', (event) => {
  const id = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-enable-category]')?.dataset.enableCategory : undefined
  if (isFilterCategoryId(id)) enableFilterCategory(id)
}, { signal: events.signal })
for (const name of panelNames) {
  element(name === 'observer' ? 'observer-active' : `${name}-toggle`).addEventListener('click', () => name === 'insights' || name === 'tools' ? toggleExploreMenu(name) : togglePanel(name), { signal: events.signal })
}
element('info-close').addEventListener('click', () => {
  togglePanel('info')
  focusToolbarButton('info-toggle')
}, { signal: events.signal })
element('insights-menu-parallax').addEventListener('click', () => {
  closeExploreMenu()
  if (!panelIsOpen('insights')) togglePanel('insights')
  setParallaxActive(true)
  element('insights-minimize').focus({ preventScroll: true })
}, { signal: events.signal })
element('tools-menu-orbit').addEventListener('click', () => {
  closeExploreMenu()
  openOrbitTool()
}, { signal: events.signal })
element('tools-menu-telescope').addEventListener('click', () => {
  closeExploreMenu()
  openTelescopeTool()
}, { signal: events.signal })
element('tools-menu-builder').addEventListener('click', () => {
  closeExploreMenu()
  showTool('builder')
  if (!panelIsOpen('tools')) return togglePanel('tools')
  void openStarBuilder()
  syncPanelLayout()
}, { signal: events.signal })
element('tools-menu-light').addEventListener('click', () => {
  closeExploreMenu()
  showTool('light')
  if (!panelIsOpen('tools')) return togglePanel('tools')
  void openLightFronts()
  syncPanelLayout()
}, { signal: events.signal })
// A press outside the Insights or Tools menu only closes it and does nothing more, as the other context menus' backdrops do.
// Among the Explore icons it keeps them out, faded no longer, so the next press can choose another card.
document.addEventListener('pointerdown', (event) => {
  const name = openExploreMenuName()
  if (!name) return
  const target = event.target instanceof Element ? event.target : null
  if (target?.closest(`#${name}-menu, #${name}-toggle`)) return
  closeExploreMenu(false, Boolean(target?.closest('.discover-controls')))
  event.preventDefault()
  event.stopPropagation()
  const swallow = (click: Event) => {
    click.preventDefault()
    click.stopPropagation()
  }
  document.addEventListener('click', swallow, { capture: true, once: true })
  document.addEventListener('contextmenu', swallow, { capture: true, once: true })
  // A press that ends without a click, such as a drag, must not swallow a later one.
  document.addEventListener('pointerup', () => setTimeout(() => {
    document.removeEventListener('click', swallow, true)
    document.removeEventListener('contextmenu', swallow, true)
  }), { capture: true, once: true })
}, { capture: true, signal: events.signal })
for (const name of exploreMenuNames) element(`${name}-menu`).addEventListener('keydown', navigateContextMenu, { signal: events.signal })
for (const name of lockablePanelNames) {
  element(`${name}-lock`).addEventListener('click', () => togglePanelLock(name), { signal: events.signal })
}
// Property and graph labels anywhere in the app open their glossary term.
document.addEventListener('click', (event) => {
  const term = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-glossary-term]')?.dataset.glossaryTerm : undefined
  // A first tap that only shows the label's tooltip arrives prevented.
  if (!term || event.defaultPrevented) return
  // A graph section's label sits in its summary, which must not toggle as well.
  event.preventDefault()
  openGlossaryTerm(term)
}, { signal: events.signal })
for (const name of ['views', 'motion', 'filter', 'objects', 'glossary', 'constellations', 'top-lists', 'graphs', 'paint', 'wavelength', 'insights', 'neighborhood', 'preferences', 'tools', 'spaceship', 'rotation', 'observer', 'demo'] as const) {
  element(`${name}-close`).addEventListener('click', () => {
    setPanelOpen(name, false)
    if (name === 'insights') setParallaxActive(false)
    syncPanelLayout()
    focusToolbarButton(panelToggleId(name))
  }, { signal: events.signal })
}
/** The welcome appears 30 seconds after the page opens, and leaves for good after a minute unless they are reading it. */
const WELCOME_DELAY_MS = 30_000
/** How long the welcome waits when it cannot appear or leave yet. */
const WELCOME_RETRY_MS = 10_000
const WELCOME_SHOWN_MS = 60_000
const welcomeTile = element('welcome-tile')
let welcomeTimer = 0
function showWelcome(focus = false): void {
  if (document.querySelector('.tutorial-tile')) return
  welcomeTile.hidden = false
  if (focus) element('welcome-yes').focus({ preventScroll: true })
  clearTimeout(welcomeTimer)
  welcomeTimer = window.setTimeout(leaveWelcome, WELCOME_SHOWN_MS)
}
function leaveWelcome(): void {
  if (welcomeTile.matches(':hover, :focus-within')) welcomeTimer = window.setTimeout(leaveWelcome, WELCOME_RETRY_MS)
  else answerWelcome()
}
function answerWelcome(): void {
  clearTimeout(welcomeTimer)
  storeLayout('welcome-answered', 'true')
  welcomeTile.hidden = true
}
events.signal.addEventListener('abort', () => clearTimeout(welcomeTimer), { once: true })
async function startTutorial(): Promise<void> {
  // Only a visitor who accepts downloads the tour.
  const result = await loadWithRecovery(element('welcome-body'), () => import('./tutorial'), {
    label: 'the tutorial', keepContent: true, retry: () => { void startTutorial() },
    isCurrent: () => !events.signal.aborted,
  })
  if (!result) return
  answerWelcome()
  result.value.runTutorial(tutorialHost, events.signal)
}
const tutorialHost: import('./tutorial').TutorialHost = {
  ensureSelection: () => { if (selectedId === null) selectStar(lastSelectedId) },
  openObjectMenu: (id, x, y) => selectedId !== null && id !== selectedId && id !== referenceId
    && starComparison.canCompare(id, selectedId) && openSceneContextMenu(id, x, y, null),
  hundredLightYearsStep: OBJECT_DISTANCE_STEPS_LY.indexOf(100),
}
element('tutorial-toggle').addEventListener('click', () => showWelcome(true), { signal: events.signal })
element('welcome-no').addEventListener('click', answerWelcome, { signal: events.signal })
element('welcome-yes').addEventListener('click', () => { void startTutorial() }, { signal: events.signal })
if (storedLayout('welcome-answered') === null) {
  const offerWelcome = () => {
    if (!welcomeTile.hidden || storedLayout('welcome-answered') !== null) return
    // The tile pointing at Filter comes first, as soon as the scene has loaded, and a background tab would miss the welcome.
    if (document.hidden || sceneBusy || document.querySelector('.tutorial-tile')) welcomeTimer = window.setTimeout(offerWelcome, WELCOME_RETRY_MS)
    else showWelcome()
  }
  welcomeTimer = window.setTimeout(offerWelcome, WELCOME_DELAY_MS)
}
initializeTips({
  tutorial: tutorialHost,
  store: storeLayout,
  stored: storedLayout,
  selectedId: () => selectedId,
  select: selectStar,
  describe: (id) => {
    const star = starById(id)
    return star ? { name: star.name, color: starDisplayColor(star, starColorMode).getStyle() } : null
  },
}, events.signal)
element<HTMLFormElement>('save-view-form').addEventListener('submit', (event) => {
  event.preventDefault()
  saveCurrentView()
}, { signal: events.signal })
element('save-view-name').addEventListener('input', () => setSavedViewsStatus(''), { signal: events.signal })
element('saved-views-list').addEventListener('click', (event) => {
  const target = event.target
  if (!(target instanceof Element)) return
  const row = target.closest<HTMLTableRowElement>('tr[data-saved-view-id]')
  if (row) openSavedViewContextMenu(row, event.clientX, event.clientY, savedViewTouch)
}, { signal: events.signal })
element('saved-views-list').addEventListener('pointerdown', (event) => { savedViewTouch = event.pointerType === 'touch' }, { passive: true, signal: events.signal })
element('saved-views-list').addEventListener('contextmenu', (event) => {
  const target = event.target
  if (!(target instanceof Element)) return
  const row = target.closest<HTMLTableRowElement>('tr[data-saved-view-id]')
  if (!row) return
  event.preventDefault()
  const bounds = row.getBoundingClientRect()
  openSavedViewContextMenu(row, event.clientX || bounds.left + 12, event.clientY || bounds.bottom)
}, { signal: events.signal })
element('saved-views-list').addEventListener('keydown', (event) => {
  const target = event.target
  if (!(target instanceof HTMLTableRowElement)) return
  if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
    event.preventDefault()
    const bounds = target.getBoundingClientRect()
    openSavedViewContextMenu(target, bounds.left + 12, bounds.bottom)
    return
  }
  if (event.key !== 'Enter' && event.key !== ' ') return
  event.preventDefault()
  const bounds = target.getBoundingClientRect()
  openSavedViewContextMenu(target, bounds.left + 12, bounds.bottom, false)
}, { signal: events.signal })
element('saved-view-context-load').addEventListener('click', () => {
  const savedView = savedViews.find((candidate) => candidate.id === element('saved-view-context-menu').dataset.savedViewId)
  closeSavedViewContextMenu(true)
  if (savedView) void loadSavedView(savedView)
}, { signal: events.signal })
element('saved-view-context-overwrite').addEventListener('click', () => {
  const id = element('saved-view-context-menu').dataset.savedViewId
  closeSavedViewContextMenu()
  if (!id) return
  overwriteSavedView(id)
  element('saved-views-list').querySelector<HTMLElement>(`tr[data-saved-view-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true })
}, { signal: events.signal })
element('saved-view-context-copy').addEventListener('click', () => {
  const savedView = savedViews.find((candidate) => candidate.id === element('saved-view-context-menu').dataset.savedViewId)
  closeSavedViewContextMenu(true)
  if (savedView) copyViewLink(savedView, `saved view “${savedView.name}”`)
}, { signal: events.signal })
// The toolbar shares the current view without saving it, named after the selection or else the origin.
element('copy-view-link').addEventListener('click', () => {
  const settings = currentSavedViewSettings()
  const name = starById(selectedId)?.name ?? starById(referenceId)?.name
  if (settings && name) copyViewLink({ name, settings }, 'the current view')
}, { signal: events.signal })
element('view-link-notice').addEventListener('animationend', (event) => { (event.currentTarget as HTMLElement).hidden = true }, { signal: events.signal })
// A link pasted into an open tab changes only the fragment.
window.addEventListener('hashchange', () => void openLinkedView(), { signal: events.signal })
element('saved-view-context-delete').addEventListener('click', () => {
  const id = element('saved-view-context-menu').dataset.savedViewId
  if (!id) return
  const index = savedViews.findIndex((savedView) => savedView.id === id)
  closeSavedViewContextMenu(true)
  deleteSavedView(id)
  const rows = element('saved-views-list').querySelectorAll<HTMLTableRowElement>('tr')
  const focusTarget = rows[Math.min(index, rows.length - 1)] ?? element('save-view-name')
  focusTarget.focus({ preventScroll: true })
}, { signal: events.signal })
element('saved-view-context-backdrop').addEventListener('click', () => {
  closeSavedViewContextMenu(true)
}, { signal: events.signal })
element('saved-view-context-backdrop').addEventListener('contextmenu', (event) => {
  event.preventDefault()
  closeSavedViewContextMenu(true)
}, { signal: events.signal })
element('saved-view-context-menu').addEventListener('keydown', navigateContextMenu, { signal: events.signal })
element('scene-context-menu').addEventListener('keydown', navigateContextMenu, { signal: events.signal })
element('scene-context-compare').addEventListener('click', () => {
  const id = sceneMenuTargetId
  closeSceneContextMenu()
  if (id === null) return
  // Comparisons belong to the selection, so the origin becomes selected when nothing is.
  if (selectedId === null) selectStar(referenceId)
  starComparison.compare(id)
}, { signal: events.signal })
element('scene-context-origin').addEventListener('click', () => {
  const id = sceneMenuTargetId
  closeSceneContextMenu()
  if (id !== null) setOrigin(id)
}, { signal: events.signal })
element('scene-context-observe').addEventListener('click', () => {
  const id = sceneMenuTargetId
  closeSceneContextMenu()
  if (id !== null) setObserverViewAnchor(id)
}, { signal: events.signal })
element('scene-context-backdrop').addEventListener('click', closeSceneContextMenu, { signal: events.signal })
element('scene-context-backdrop').addEventListener('contextmenu', (event) => {
  event.preventDefault()
  closeSceneContextMenu()
}, { signal: events.signal })
// Objects card rows open the same menu with a right-click or a touch hold.
element('objects-panel').addEventListener('contextmenu', (event) => {
  const row = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-star]') : null
  if (!row) return
  event.preventDefault()
  // Touch holds open the menu on their own timer.
  if (objectPress?.pointerType === 'touch') return
  const bounds = row.getBoundingClientRect()
  const held = event.buttons && objectPress ? objectPress : null
  openSceneContextMenu(row.dataset.star!, event.clientX || bounds.left + 12, event.clientY || bounds.bottom, held)
}, { signal: events.signal })
element('objects-panel').addEventListener('pointerdown', (event) => {
  cancelObjectHold()
  objectPress = event
  const row = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-star]') : null
  if (event.pointerType !== 'touch' || !event.isPrimary || !row) return
  objectHold = {
    pointerId: event.pointerId, x: event.clientX, y: event.clientY,
    timer: window.setTimeout(() => {
      objectHold = null
      openSceneContextMenu(row.dataset.star!, event.clientX, event.clientY, event)
    }, CONTEXT_MENU_HOLD_MS),
  }
}, { passive: true, signal: events.signal })
document.addEventListener('pointermove', (event) => {
  if (objectHold?.pointerId === event.pointerId && Math.hypot(event.clientX - objectHold.x, event.clientY - objectHold.y) > 6) cancelObjectHold()
  if (event.pointerId !== sceneMenuPointerId) return
  if (sceneMenuPress && Math.hypot(event.clientX - sceneMenuPress.x, event.clientY - sceneMenuPress.y) > SCENE_MENU_SLIDE_PX) sceneMenuPress = null
  if (!sceneMenuPress) highlightSceneMenuItem(sceneMenuItemAt(event))
}, { passive: true, signal: events.signal })
// A finger sliding into the menu must not scroll the list beneath it.
document.addEventListener('touchmove', (event) => {
  if (sceneMenuPointerId !== null) event.preventDefault()
}, { passive: false, signal: events.signal })
document.addEventListener('pointerup', (event) => {
  if (objectHold?.pointerId === event.pointerId) cancelObjectHold()
  if (event.pointerId !== sceneMenuPointerId) return
  const item = sceneMenuPress ? null : sceneMenuItemAt(event)
  sceneMenuPointerId = null
  highlightSceneMenuItem(null)
  item?.click()
  if (event.pointerType === 'touch') sceneMenuReleaseTime = event.timeStamp
}, { signal: events.signal })
document.addEventListener('pointercancel', (event) => {
  if (objectHold?.pointerId === event.pointerId) cancelObjectHold()
  if (event.pointerId !== sceneMenuPointerId) return
  sceneMenuPointerId = null
  highlightSceneMenuItem(null)
}, { signal: events.signal })
document.addEventListener('pointerdown', () => { sceneMenuReleaseTime = undefined }, { capture: true, passive: true, signal: events.signal })
document.addEventListener('click', (event) => {
  const release = sceneMenuReleaseTime
  sceneMenuReleaseTime = undefined
  // Some touch browsers follow a long press with a click on whatever is now under the finger.
  if (release === undefined || !event.isTrusted || event.timeStamp - release > 1000) return
  event.preventDefault()
  event.stopImmediatePropagation()
}, { capture: true, signal: events.signal })
window.addEventListener('resize', () => {
  closeSavedViewContextMenu()
  closeSceneContextMenu()
  closeExploreMenu()
}, { signal: events.signal })
document.addEventListener('keydown', (event) => {
  if (element<HTMLDialogElement>('browser-data-dialog').open) return
  if (!element('saved-view-context-menu').hidden) {
    if (event.key === 'Escape' || event.key === 'Tab') {
      closeSavedViewContextMenu(true)
      event.preventDefault()
      return
    }
  }
  if (!element('scene-context-menu').hidden) {
    if (event.key === 'Escape' || event.key === 'Tab') {
      closeSceneContextMenu()
      event.preventDefault()
      return
    }
  }
  if (openExploreMenuName()) {
    if (event.key === 'Escape' || event.key === 'Tab') {
      closeExploreMenu(true)
      event.preventDefault()
      return
    }
  }
  if (!element('selection-history-menu').hidden && (event.key === 'Escape' || event.key === 'Tab')) closeSelectionMenu()
  if (event.key !== 'Escape') return
  // The browser closes an open popover, such as the observer's latitude map; the card beneath it stays.
  if (document.querySelector('.object-column-filter:popover-open')) return
  // Without its UI, Escape is the quickest way out of the demo.
  if (demoTour && !demoUi) {
    stopDemo()
    return
  }
  if (starComparison.abort()) {
    event.preventDefault()
    return
  }
  // Opening a detail card closes the others, so at most one is open.
  const openCard = detailCardNames.find((name) => !element(`${name}-card`).hidden)
  if (openCard) {
    const enlarged = element(`${openCard}-card`).classList.contains('is-globe-enlarged')
    if (enlarged && openCard === 'planet') enlargePlanetGlobe(false)
    else if (enlarged && openCard === 'nebula') element('nebula-card').querySelector<HTMLElement>('.globe-magnify > button')!.click()
    else detailCardClosers[openCard](true)
    return
  }
  const open = (panelIsOpen('info') ? 'info' : panelNames.find((name) => name !== 'motion' && panelIsOpen(name)))
    ?? (panelIsOpen('motion') ? 'motion' : undefined)
  if (!open) return
  togglePanel(open)
  focusToolbarButton(panelToggleId(open))
}, { signal: events.signal })
for (const name of detailCardNames) {
  element(`${name}-close`).addEventListener('click', () => detailCardClosers[name](true), { signal: events.signal })
  element(`${name}-lock`).addEventListener('click', () => {
    if (lockedDetailCards.has(name)) lockedDetailCards.delete(name)
    else lockedDetailCards.add(name)
    element(`${name}-lock`).setAttribute('aria-pressed', String(lockedDetailCards.has(name)))
    if (name === 'constellation') syncViewCenterInset()
  }, { signal: events.signal })
}
initializeCardSwipes(element('inspector'), element<HTMLDetailsElement>('object-card-details'), touchFirstInput, () => viewer?.refreshObstacles(), events.signal)
document.querySelector('.object-type-row')!.addEventListener('click', () => toggleObjectTypeCard(), { signal: events.signal })
element('metallicity-row').addEventListener('click', toggleMetallicityCard, { signal: events.signal })
for (const id of ['cluster-metallicity-row', 'galaxy-iron-row']) onSpecRowClick(id, toggleMetallicityCard)
document.querySelector('.distance-row')!.addEventListener('click', toggleDistanceCard, { signal: events.signal })
element('constellation-row').addEventListener('click', () => {
  if (!element<HTMLButtonElement>('constellation-toggle').disabled) void toggleConstellationCard()
}, { signal: events.signal })
element('constellation-magnify').addEventListener('click', () => {
  const star = sideDetailStar(constellationStarId)
  if (!star) return
  constellationMagnified = !constellationMagnified
  renderConstellationCard(star)
}, { signal: events.signal })
element('constellation-grid').addEventListener('click', () => {
  const star = sideDetailStar(constellationStarId)
  if (!star) return
  constellationEquatorialGrid = !constellationEquatorialGrid
  renderConstellationCard(star)
}, { signal: events.signal })
element('planet-card').addEventListener('click', ({ target }) => {
  if ((target as Element).closest('.globe-magnify > button')) enlargePlanetGlobe(!element('planet-card').classList.contains('is-globe-enlarged'))
}, { signal: events.signal })
for (const section of planetSections) {
  element(`planet-${section}-toggle`).addEventListener('click', () => showPlanetSection(section), { signal: events.signal })
}
for (const mode of ['selected', 'origin', 'neighborhood', 'sun'] as const) {
  element(`distance-reference-${mode}`).addEventListener('click', () => {
    distanceReference = mode
    refreshDistanceCard()
  }, { signal: events.signal })
}
element('mass-row').addEventListener('click', toggleMassCard, { signal: events.signal })
element('temperature-row').addEventListener('click', toggleTemperatureCard, { signal: events.signal })
element('nebula-row').addEventListener('click', toggleNebulaCard, { signal: events.signal })
element('luminosity-row').addEventListener('click', toggleLuminosityCard, { signal: events.signal })
element('magnitude-row').addEventListener('click', () => toggleMagnitudeCard(), { signal: events.signal })
for (const id of ['cluster-magnitude-row', 'galaxy-magnitude-row']) onSpecRowClick(id, () => toggleMagnitudeCard())
for (const toggle of document.querySelectorAll<HTMLButtonElement>('.magnitude-band-toggle')) {
  toggle.closest('.properties > div')!.addEventListener('click', () => toggleMagnitudeCard(toggle), { signal: events.signal })
}
document.querySelector('.radius-row')!.addEventListener('click', toggleRadiusCard, { signal: events.signal })
document.querySelector('.spectral-row')!.addEventListener('click', toggleSpectralCard, { signal: events.signal })
element('rotation-row').addEventListener('click', togglePulsarCard, { signal: events.signal })
for (const diagram of ['hr', 'mk', 'wd', 'kiel'] as const) {
  element(`spectral-${diagram}`).addEventListener('click', () => {
    const chosen = diagram === 'mk' || diagram === 'wd' ? 'class' : diagram
    // A second tap on the chosen tab only shows its touch tooltip.
    if (spectralDiagram === chosen) return
    spectralDiagram = chosen
    const star = starById(selectedId)
    if (star && !element('spectral-card').hidden) renderSpectralCard(star)
    element('spectral-card').querySelector<HTMLElement>('.card-scroll-content')!.scrollTop = 0
  }, { signal: events.signal })
}
for (const mode of ['visual', 'bolometric'] as const) {
  element(`spectral-${mode}`).addEventListener('click', () => {
    spectralMagnitudeMode = mode
    const star = starById(selectedId)
    if (star && !element('spectral-card').hidden) renderSpectralCard(star)
  }, { signal: events.signal })
}
for (const toggle of ['spectral-catalog', 'spectral-kiel-catalog']) {
  element(toggle).addEventListener('click', () => {
    spectralCatalogStars = !spectralCatalogStars
    const star = starById(selectedId)
    if (star && !element('spectral-card').hidden) renderSpectralCard(star)
  }, { signal: events.signal })
}
for (const mode of ['origin', 'sun', 'jupiter', 'earth'] as const) {
  element(`radius-reference-${mode}`).addEventListener('click', () => {
    radiusReference = mode
    const star = starById(selectedId)
    if (star && !element('radius-card').hidden) renderRadiusCard(star)
  }, { signal: events.signal })
}
element('reset-view').addEventListener('click', () => {
  dismissOpenPanel()
  viewer?.reset()
}, { signal: events.signal })
for (const view of cameraViews) {
  element(`${view}-view`).addEventListener('click', () => {
    dismissOpenPanel()
    viewer?.setCameraView(view)
  }, { signal: events.signal })
}
element('toggle-grid').addEventListener('click', () => {
  if (!viewer) return
  gridVisible = !gridVisible
  storeLayout('grid-visible', String(gridVisible))
  viewer.setGridVisible(gridVisible)
  syncGridInputs()
}, { signal: events.signal })
for (const frame of ['equatorial', 'galactic'] as const) {
  element(`toggle-${frame}-grid`).addEventListener('click', () => {
    if (!viewer) return
    skyGridMode = skyGridMode === frame ? 'off' : frame
    storeLayout('sky-grid-mode', skyGridMode)
    viewer.setSkyGrid(skyGridMode)
    syncGridInputs()
  }, { signal: events.signal })
}
// On touch, the first press of a selection button lists every object in its direction; a second press steps once.
let selectionMenuOpening = false
for (const direction of ['back', 'forward'] as const) {
  const button = element(`selection-${direction}`)
  button.addEventListener('pointerdown', (event) => {
    selectionMenuOpening = event.pointerType === 'touch' && selectionMenuDirection !== direction && openSelectionMenu(direction)
    if (!selectionMenuOpening) closeSelectionMenu()
  }, { signal: events.signal })
  button.addEventListener('click', (event) => {
    // Keyboard presses have no detail and always step.
    if (selectionMenuOpening && event.detail > 0) return
    navigateSelectionHistory(direction)
  }, { signal: events.signal })
}
// Choosing an object retracts Next selection at once.
element('selection-history-menu').addEventListener('click', (event) => {
  const id = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-selection-id]')?.dataset.selectionId : undefined
  const direction = selectionMenuDirection
  if (!id || !direction) return
  closeSelectionMenu()
  element('selection-controls').setAttribute('data-dismissed', '')
  closeToolbarFlyout()
  navigateSelectionHistory(direction, id)
}, { signal: events.signal })
document.addEventListener('pointerdown', (event) => {
  if (!(event.target instanceof Element && event.target.closest('#selection-history-menu, #selection-controls'))) closeSelectionMenu()
}, { capture: true, signal: events.signal })
element('set-origin').addEventListener('click', setSelectedAsOrigin, { signal: events.signal })
element('set-sun-origin').addEventListener('click', () => setOrigin('sun'), { signal: events.signal })
element('go-to-origin').addEventListener('click', () => {
  dismissOpenPanel()
  if (observerView) toggleObserverView()
  selectStar(referenceId)
}, { signal: events.signal })
element('always-show-origin').addEventListener('click', () => {
  originAlwaysVisible = !originAlwaysVisible
  storeLayout('always-show-origin', String(originAlwaysVisible))
  viewer?.setOriginAlwaysVisible(originAlwaysVisible)
  updateReferenceControl()
}, { signal: events.signal })
element('observer-view').addEventListener('click', toggleObserverView, { signal: events.signal })
element('visibility-lock').addEventListener('click', toggleVisibilityLock, { signal: events.signal })
element('observer-view-origin').addEventListener('click', () => setObserverViewAnchor(referenceId), { signal: events.signal })
element('observer-object').addEventListener('click', () => {
  if (observerViewAnchorId !== null) selectStar(observerViewAnchorId)
}, { signal: events.signal })
element('observer-roll-counterclockwise').addEventListener('click', () => viewer?.rollObserverView('counterclockwise'), { signal: events.signal })
element('observer-naked-eye').addEventListener('click', () => setNakedEyeView(nakedEyeRestoreFilter === null), { signal: events.signal })
element('observer-planets').addEventListener('click', () => {
  if (sceneBusy || !observerView) return
  observerPlanetsVisible = !observerPlanetsVisible
  storeLayout('observer-planets', String(observerPlanetsVisible))
  viewer?.setSolarSystemSkyVisible(observerPlanetsVisible)
  updateObserverControl()
}, { signal: events.signal })
element('observer-constellations').addEventListener('click', () => {
  if (sceneBusy || !observerView) return
  observerConstellationsVisible = !observerConstellationsVisible
  storeLayout('observer-constellations', String(observerConstellationsVisible))
  applyObserverConstellations()
  updateObserverControl()
}, { signal: events.signal })
/** The viewer draws the figures only while observing from the Sun; a failed load retries on the next switch. */
function applyObserverConstellations(): void {
  if (!observerConstellationsVisible) {
    viewer?.setConstellations(null)
    return
  }
  constellationFigures ??= import('./data/generated/constellation-figures/figures.json')
    .then((module) => module.default as unknown as ConstellationFigures, () => (constellationFigures = undefined, null))
  void constellationFigures.then((figures) => { if (figures && observerConstellationsVisible) viewer?.setConstellations(figures) })
}
element('observer-cone').addEventListener('click', () => {
  if (sceneBusy || !observerView) return
  observerConeVisible = !observerConeVisible
  storeLayout('observer-cone', String(observerConeVisible))
  viewer?.setVisibilityCone(visibilityConeView())
  updateObserverControl()
}, { signal: events.signal })
/** Opens an observer card popover like a tooltip, toward the larger side of the window with its arrow at the button. */
function attachObserverPopover(buttonId: string, popup: HTMLElement, onOpen: () => void): void {
  popup.addEventListener('beforetoggle', (event) => {
    const opening = (event as ToggleEvent).newState === 'open'
    element(buttonId).setAttribute('aria-expanded', String(opening))
    if (!opening) return
    onOpen()
    const bounds = element(buttonId).getBoundingClientRect()
    const above = bounds.top > window.innerHeight - bounds.bottom
    const left = Math.max(8, Math.min(bounds.left, window.innerWidth - 258))
    popup.style.left = `${left}px`
    popup.style.top = above ? 'auto' : `${bounds.bottom + 8}px`
    popup.style.bottom = above ? `${window.innerHeight - bounds.top + 8}px` : 'auto'
    popup.dataset.placement = above ? 'above' : 'below'
    popup.style.setProperty('--popover-tooltip-arrow', `${Math.max(10, Math.min((bounds.left + bounds.right) / 2 - left - 4, 232))}px`)
  }, { signal: events.signal })
}
// The world map is the latitude slider, from 80° N at the top to 80° S. Dragging turns the sky through every
// degree; releasing snaps to the nearest 10°, saves it and closes the popover. Keys step by 10° and keep it open.
const observerLatitudePopup = element('observer-latitude-popup')
const observerLatitudeMap = element('observer-latitude-map')
let observerLatitudeSlider: ReturnType<typeof import('./constellation-visibility-card').drawLatitudeMap> | undefined
function showObserverLatitude(latitude: number): void {
  observerCardLatitude = Math.max(-80, Math.min(80, latitude))
  if (observerViewAnchorId === 'sun') viewer?.setObserverFrame(observerFrame())
  viewer?.setVisibilityCone(visibilityConeView())
  observerLatitudeSlider?.move(observerCardLatitude)
  const snapped = Math.round(observerCardLatitude / 10) * 10
  text('observer-latitude-value', latitudeLabel(snapped))
  observerLatitudeMap.setAttribute('aria-valuenow', String(snapped))
  observerLatitudeMap.setAttribute('aria-valuetext', latitudeLabel(snapped))
}
function setObserverLatitude(latitude: number): void {
  showObserverLatitude(Math.round(Math.max(-80, Math.min(80, latitude)) / 10) * 10)
  storeLayout('observer-latitude', String(observerCardLatitude))
  updateObserverControl()
}
attachObserverPopover('observer-latitude', observerLatitudePopup, () => showObserverLatitude(observerLatitudeDegrees()))
// The map's size is known once the popover shows; the module that draws it loads on first use.
observerLatitudePopup.addEventListener('toggle', () => {
  if (!observerLatitudePopup.matches(':popover-open')) return
  void import('./constellation-visibility-card').then(({ drawLatitudeMap }) => {
    if (!observerLatitudePopup.matches(':popover-open')) return
    observerLatitudeSlider = drawLatitudeMap(observerLatitudeMap, observerLatitudeDegrees(), 'World map with the observer’s latitude', null, true)
  })
}, { signal: events.signal })
let observerLatitudeDragging = false
observerLatitudeMap.addEventListener('pointerdown', (event) => {
  if (!observerLatitudeSlider) return
  observerLatitudeDragging = true
  observerLatitudeMap.setPointerCapture(event.pointerId)
  showObserverLatitude(observerLatitudeSlider.latitudeAt(event.clientY))
}, { signal: events.signal })
observerLatitudeMap.addEventListener('pointermove', (event) => {
  if (observerLatitudeSlider && observerLatitudeDragging) showObserverLatitude(observerLatitudeSlider.latitudeAt(event.clientY))
}, { signal: events.signal })
for (const type of ['pointerup', 'pointercancel']) {
  observerLatitudeMap.addEventListener(type, () => {
    if (!observerLatitudeDragging) return
    observerLatitudeDragging = false
    setObserverLatitude(observerLatitudeDegrees())
    observerLatitudePopup.hidePopover()
  }, { signal: events.signal })
}
observerLatitudeMap.addEventListener('keydown', (event) => {
  const latitude = observerLatitudeDegrees()
  const next = { ArrowUp: latitude + 10, ArrowRight: latitude + 10, ArrowDown: latitude - 10, ArrowLeft: latitude - 10, Home: -80, End: 80 }[event.key]
  if (next === undefined) return
  event.preventDefault()
  setObserverLatitude(next)
}, { signal: events.signal })
/** Fits the reset button and the naked-eye view's limit to a new zoom. */
function observerZoomChanged(): void {
  const limit = nakedEyeMagnitudeLimit()
  if (nakedEyeRestoreFilter && magnitudeLimit !== limit) {
    magnitudeLimit = limit
    syncFilterInputs()
    viewer?.setVisibility(observerId, magnitudeLimit, hideFainterObjects)
    refreshMapObjects()
  }
  renderObserverZoom()
}
/** The reset button works while the observer view is zoomed in or out, and names the magnification. */
function renderObserverZoom(): void {
  const zoom = observerView ? observerZoomOf(viewer?.getViewState()) : 1
  const button = element<HTMLButtonElement>('observer-zoom-reset')
  button.disabled = sceneBusy || zoom === 1
  button.title = zoom === 1 ? 'Reset zoom' : `Reset zoom (${Number(zoom.toFixed(1))}×)`
  button.setAttribute('aria-label', button.title)
}
function setObserverZoom(zoom: number): void {
  if (!viewer || sceneBusy || !observerView) return
  viewer.setObserverZoom(zoom)
  observerZoomChanged()
}
element('observer-zoom-reset').addEventListener('click', () => setObserverZoom(1), { signal: events.signal })
// The cone time bar runs through the next 23 full hours beside a Now button. Dragging moves the cone and camera
// through every minute; releasing snaps to the nearest hour, saves it and closes the popover.
const observerConeTimePopup = element('observer-cone-time-popup')
const observerConeTimeSlider = element<HTMLInputElement>('observer-cone-time-slider')
element('observer-cone-time-stops').append(...Array.from({ length: 23 }, (_, stop) => new Option('', String(stop + 1))))
let observerConeTimeBase = 0
const observerConeTimeStopHour = (stop: number) => (observerConeTimeBase + stop) % 24
function showObserverConeHour(hour: number | null): void {
  observerConeHour = hour
  // The zenith moves with the hour, so the horizon turns with it.
  if (observerViewAnchorId === 'sun') viewer?.setObserverFrame(observerFrame())
  viewer?.setVisibilityCone(visibilityConeView())
}
function renderObserverConeTimeSlider(): void {
  const label = observerConeHourLabel(observerConeHour === null ? null : observerConeTimeStopHour(Math.round(Number(observerConeTimeSlider.value))))
  text('observer-cone-time-value', label)
  observerConeTimeSlider.setAttribute('aria-valuetext', label)
  element('observer-cone-time-now').setAttribute('aria-pressed', String(observerConeHour === null))
}
function setObserverConeHour(hour: number | null): void {
  showObserverConeHour(hour)
  try {
    if (hour === null) localStorage.removeItem('star-view-observer-cone-hour')
    else localStorage.setItem('star-view-observer-cone-hour', String(hour))
  } catch {}
  renderObserverConeTimeSlider()
  updateObserverControl()
}
function commitObserverConeTimeSlider(): void {
  observerConeTimeSlider.step = '1'
  observerConeTimeSlider.value = String(Math.round(Number(observerConeTimeSlider.value)))
  setObserverConeHour(observerConeTimeStopHour(Number(observerConeTimeSlider.value)))
}
attachObserverPopover('observer-cone-time', observerConeTimePopup, () => {
  observerConeTimeBase = new Date().getHours()
  observerConeTimeSlider.value = String(observerConeHour === null ? 1 : (observerConeHour - observerConeTimeBase + 23) % 24 + 1)
  text('observer-cone-time-first', observerConeHourLabel(observerConeTimeStopHour(1)))
  text('observer-cone-time-last', observerConeHourLabel(observerConeTimeStopHour(23)))
  renderObserverConeTimeSlider()
})
element('observer-cone-time-now').addEventListener('click', () => {
  setObserverConeHour(null)
  observerConeTimePopup.hidePopover()
}, { signal: events.signal })
observerConeTimeSlider.addEventListener('input', () => {
  showObserverConeHour(observerConeTimeStopHour(Number(observerConeTimeSlider.value)))
  renderObserverConeTimeSlider()
}, { signal: events.signal })
// Keys set each hour and keep the popover open.
observerConeTimeSlider.addEventListener('change', commitObserverConeTimeSlider, { signal: events.signal })
observerConeTimeSlider.addEventListener('pointerdown', () => {
  observerConeTimeSlider.step = 'any'
  const finish = () => {
    document.removeEventListener('pointerup', finish)
    document.removeEventListener('pointercancel', finish)
    commitObserverConeTimeSlider()
    if (observerConeTimePopup.matches(':popover-open')) observerConeTimePopup.hidePopover()
  }
  document.addEventListener('pointerup', finish)
  document.addEventListener('pointercancel', finish)
}, { signal: events.signal })
element('observer-exit').addEventListener('click', () => {
  setObserverViewAnchor(null)
  focusToolbarButton('observer-view')
}, { signal: events.signal })
element('observer-roll-reset').addEventListener('click', () => viewer?.rollObserverView('center'), { signal: events.signal })
element('observer-roll-clockwise').addEventListener('click', () => viewer?.rollObserverView('clockwise'), { signal: events.signal })

const selectedObjectLayout = new ResizeObserver(syncObjectTypeLayout)
selectedObjectLayout.observe(element('selected-object-card'))
// Dock cards also change height while open, as their sections unfold.
const dockCardLayout = new ResizeObserver(() => {
  syncSelectedObjectLayout()
  syncObjectTypeLayout()
})
for (const name of panelNames) dockCardLayout.observe(element(`${name}-panel`))

import.meta.hot?.dispose(() => {
  events.abort()
  selectedObjectLayout.disconnect()
  dockCardLayout.disconnect()
  if (playbackFrameRequest !== null) cancelAnimationFrame(playbackFrameRequest)
  if (demoFrameRequest !== null) cancelAnimationFrame(demoFrameRequest)
  viewer?.dispose()
  distanceCardModule?.disposeDistanceComparison()
  nebulaCard?.dispose()
  luminosityCardModule?.disposeLuminosityCard()
  constellationCardModule?.disposeConstellationCard()
  planetModules?.globe.disposePlanetGlobe()
})
