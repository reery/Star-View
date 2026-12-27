import {
  Box3, BufferGeometry, CanvasTexture, Color, DynamicDrawUsage, Float32BufferAttribute,
  Group, Line, LineBasicMaterial, LineDashedMaterial,
  LineSegments, Matrix4, Object3D, PerspectiveCamera, Points, PointsMaterial, Scene, type Spherical,
  Quaternion, Ray, Sphere, SRGBColorSpace, TOUCH, Vector3, Vector4, WebGLRenderer,
} from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { clusterExtentPc, clusterHasCatalogMembers, dustGeometry, isCompactObject, type Star } from './catalog-model'
import { createStarAppearance, displayMagnitude, STAR_ADAPTATION_FLUX, STAR_BRIGHTNESSES, starClusterCrowd, starClusterLight, starCrowdCoverage, starEyeExposure, STAR_GLARE_MAX_RADIUS_PX, STAR_STYLES, type FaintStars, type StarBrightness, type StarStyle } from './star-appearance'
import { createDepthLabel } from './depth-label'
import { clamp } from './math'
import type { ScenePass } from './scene-shader'
import { createSceneCrossfade } from './scene-crossfade'
import { updateCameraNearPlane } from './camera-depth'
import { CATALOG_FADE_PC, createMilkyWayLayer, distanceFade, GALAXY_FADE_PC, GALAXY_LABEL_PRIORITY_PC } from './milky-way-layer'
import { createRenderStats, trackGpuMemory, type RenderSetup, type RenderStats } from './render-stats'
import { createEarthOrbitLayer } from './earth-orbit-layer'
import { createOortCloudLayer, OORT_CLOUD_RADIUS_PC } from './oort-cloud-layer'
import type { GalacticOrbit } from './galactic-orbit'
import { createGalacticOrbitLine } from './galactic-orbit-layer'
import { createVisibilityConeLayer } from './visibility-cone-layer'
import { createSolarSystemSkyLayer } from './solar-system-sky-layer'
import { createMotionArrowMesh } from './motion-arrow-layer'
import { createMapGrid, gridOpacityForDisplay, makeGridGeometry, skyGridOpacityForDisplay } from './map-grid'
import { createConstellationFiguresLayer, type ConstellationFigures } from './constellation-figures-layer'
import { createSkyGridLayer, makeSkyGridGeometry, skyGridDirection, skyWindowCone, type SkyCone, type SkyGridMode } from './sky-grid'
import { PRECESSION_YEAR_LIMIT } from './precession'
import type { SkyHours } from './constellation-visibility'
import { apparentVisualMagnitude, displayMotionForStar, formatDistance, galacticToWorld, gridScaleForViewDistance, isDimStar, LIGHT_YEARS_PER_PARSEC, starDisplayColor, type DistanceUnit, type GridScale, type MotionFrame, type MotionMode, type StarColorMode, type VisibilityTier } from './astronomy'
import { EARTH_ORBIT_DISPLAY_RADIUS_PC, EARTH_ORBIT_MAX_VIEW_DISTANCE_PC, EARTH_ORBIT_SHRINK_DISTANCE_PC } from './earth-orbit'
import { advanceFrameDeadline, effectiveDampingFactor, estimateRefreshRate, renderMultisampling, renderPixelRatio, targetRenderFps } from './render-scheduling'
import { centeredForegroundLabelBounds, pathClearsLabel, chooseOrdinaryLabelPlacement, ordinaryLabelCandidates, overlaps, placeLabelRect, type LabelRect, type ViewportRect, type OrdinaryLabelCandidate, type OrdinaryLabelPlacement } from './label-layout'
import { nebulaBasis } from './nebula-layer'
import { createMolecularCloudLayer } from './molecular-cloud-layer'
import { createBubbleLayer } from './bubble-layer'
import { createLightFrontLayer, type LightFront } from './light-front-layer'
import { createStarClusterLayer } from './star-cluster-layer'
import { createGalacticCenterLayer, decimalYear, GALACTIC_CENTER_ID, GALACTIC_CENTER_SYSTEM_ID } from './galactic-center-layer'
import { createFaintObjectClouds, faintObjectBlobs, isFaintObject } from './faint-object-cloud'
import { FILTER_KEYS, isFilterKey, type FilterKey } from './object-filter'
import { closeCompanionIndices, indexStarSystems, isMainStar, mapComponentVisibility } from './star-systems'
import { createSpaceshipModel, SPACESHIP_LENGTH_PC, spaceshipMoving, stepSpaceship, type Spaceship, type SpaceshipBrightness, type SpaceshipInput, type SpaceshipLabels, type SpaceshipTelemetry } from './spaceship'
import type { StarPaint, StarPainter } from './star-paint'
import { shownInBand, wavelengthAbsoluteMagnitude, wavelengthStarColor, type WavelengthBandId } from './wavelength-vision'
import {
  GUIDE_DASH_PX, GUIDE_GAP_PX,
  MOTION_ARROW_TAIL_OFFSET_PX,
  CONTEXT_MENU_HOLD_MS, STAR_DIAMETER_PX, ScreenSpaceGrid, TapGesture, budgetVisibleLabelIndices,
  focusProgress, mapLabelRankComparator,
  guideDashScale, isHidden, isObjectMapVisible, mapVisibilityTier, maxOrbitDistancePc, motionArrowGeometryInto, motionTravelDistancePc, pickProjectedStarAtScreenPoint, pointerPickRadius,
  projectMotionDirectionInto, projectSelectedAnchor, projectWorldPointInto, resortChanged, setHidden, setText,
  shouldRunOrdinaryLabelLayout, starApparentDiameter, starCoreShape, starCoreWhiteStrength, starHaloDiameter, starHaloEmphasis, starHaloOpacity,
  type MotionArrowGeometry, type PointerPosition, type ProjectedPickable,
  NOWHERE, NOWHERE_DISTANCE_PC,
} from './viewer-primitives'

interface SkyPose {
  /** Parsecs from the Sun. */
  offset: Vector3
  direction: Vector3
  up: Vector3
  magnification: number
}

export interface SkyPhoto {
  image: HTMLCanvasElement
  /** Where the view's direction lies in scene pixels, and the pixels per unit at depth one around it. */
  middle: { x: number; y: number }
  focal: number
}

export interface StarViewer {
  getViewState(): ViewerViewState
  select(id: string | null, focus?: boolean): void
  /** Applies several settings with a single pass over the objects, instead of one for each. */
  batch(update: () => void): void
  setReference(referenceId: string): void
  /** Animated, the camera flies into the object's view, or backs out of it along the line of sight. */
  setObserverView(enabled: boolean, anchorId?: string, rollRadians?: number, animate?: boolean): boolean
  /** Tilts the axis that drags turn the sky around, in steps around the view direction; center restores galactic north or the zenith. */
  rollObserverView(direction: 'counterclockwise' | 'center' | 'clockwise'): void
  setObserverZoom(zoom: number, animate?: boolean): void
  /** Turns the observer view to a direction, magnified by any factor; a null `up` keeps the current one, such as Earth's level horizon. */
  faceObserver(direction: Vector3, up: Vector3 | null, magnification: number): void
  /** Moves the observer this far from the observed-from object, keeping the direction of view: near stars shift against far ones. */
  stepObserver(offset: Vector3): void
  /** Draws over the map on every frame with a function that projects world points to scene pixels, or null behind the camera. */
  setOverlay(draw: ((project: (point: Vector3) => { x: number; y: number } | null) => void) | null): void
  /** Photographs the sky from a place beside the Sun, whatever the map shows, without guides and labels. */
  photograph(pose: SkyPose): Promise<SkyPhoto>
  /** Galactic north up, or standing on Earth at a latitude: up is the zenith, the view faces the celestial equator, and the roll resets. */
  setObserverFrame(frame: ObserverFrame): void
  reset(): void
  /** Places the camera at the start view of the selection. */
  showHome(): void
  setCameraView(view: 'top' | 'side' | 'front'): void
  /** Orbits the camera horizontally around its target; speed is in OrbitControls units (2 = one turn in 30 s), negative turns the camera right, 0 stops. */
  setAutoRotation(speed: number): void
  setGridVisible(visible: boolean): void
  /** Shows or hides all grids, Earth's orbit and the selection's measurement guides at once, keeping their own settings. */
  setMapGuidesVisible(visible: boolean): void
  setSkyGrid(mode: SkyGridMode): void
  /**
   * Pilots the camera as the ship, or shows it parked; null removes it. The viewer updates the ship in place
   * while flying, so the same object can be handed to a recreated viewer. Labels apply while the ship exists;
   * visibilityFromShip rates object brightness from the ship instead of the visibility base; from the ship,
   * realistic brightness lets close stars outshine the usual cap while the view adapts to them.
   */
  setSpaceship(ship: Spaceship | null, labels: SpaceshipLabels, visibilityFromShip: boolean, brightness: SpaceshipBrightness): void
  setSpaceshipInput(input: SpaceshipInput): void
  /** Rates brightness from a free point, such as the demo's imaginary ship, ahead of a ship rating from itself, with the ship's brightness setting; null returns to the visibility base. */
  setVisibilityPoint(point: Vector3 | null): void
  /** Shows only objects between the distances from the center as they move, inside a grid sphere of the given radius; null shows all. */
  setNeighborhood(neighborhood: { centerId: string; innerPc: number; outerPc: number; spherePc: number } | null): void
  setViewState(state: ViewerViewState): void
  setObjectDistanceLimit(distanceLy: number): void
  setObjectFilter(keys: readonly FilterKey[]): void
  /** An extra visibility test, such as a Graphs selection; distances are from the reference. */
  setObjectPredicate(predicate: ((star: Star, distancePc: number) => boolean) | null): void
  /** Rings every object the predicate keeps, so faint ones stand out; futuristic names bring their own ring. */
  setObjectHighlight(enabled: boolean): void
  /** Rings the drawn objects this test keeps, such as a top list's, without hiding the others. */
  setObjectRings(predicate: ((star: Star) => boolean) | null): void
  /** Rings the drawn brown, red, white, K and G dwarfs too faint to stand out, whatever the predicate; companions except Proxima get no ring. */
  setFaintHighlight(enabled: boolean): void
  /** Keeps the origin on the map, unfiltered and unpainted. */
  setOriginAlwaysVisible(enabled: boolean): void
  setLabelLimit(limit: number): void
  /** Basic names, or futuristic ones: a faint ring, a leader line and a rounded box. */
  setLabelStyle(style: LabelStyle): void
  setMotionArrowsVisible(visible: boolean): void
  setEarthOrbitDate(date: Date | null): void
  /** Draws an orbit around the Milky Way, null removes it; `frame` flies the orbiting camera out until all of it is in view. */
  setGalacticOrbit(orbit: GalacticOrbit | null, frame?: boolean): void
  setMilkyWayVisible(visible: boolean): void
  setOortCloudVisible(visible: boolean): void
  setVisibilityCone(view: VisibilityConeView | null): void
  /** Draws a light front and tints the stars by whether it has reached them; null removes both. */
  setLightFront(front: LightFront | null): void
  /** Shows the other major planets and the Moon where they stand on the Earth orbit's date, while observing from the Sun. */
  setSolarSystemSkyVisible(visible: boolean): void
  /** Draws these figures, names and borders while observing from the Sun; null removes them. */
  setConstellations(figures: ConstellationFigures | null): void
  setMotionFrame(frame: MotionFrame): void
  setMotionYears(years: MotionYears): void
  setFollowSelection(enabled: boolean): void
  setSimulationPlaying(playing: boolean): void
  setSimulationYears(years: number): void
  setPowerSavingMode(enabled: boolean): void
  /** Draws the nebula one is closest to with its finest cells, where it has them. */
  setHdNebulae(enabled: boolean): void
  /** Reports frame timings about twice a second while set; null stops measuring. */
  setRenderStatsListener(listener: ((stats: RenderStats & RenderSetup) => void) | null): void
  setStarColorMode(mode: StarColorMode): void
  setStarStyle(style: StarStyle): void
  setStarBrightness(brightness: StarBrightness): void
  setFaintStars(mode: FaintStars): void
  setShader(shader: Shader): void
  setStarPaint(painter: StarPainter | null): void
  /** Shows every object as it appears in a wavelength band, from the band's loaded measurements and its model; objects dark in it leave the map. */
  setWavelengthBand(band: WavelengthBandId): void
  /**
   * Outside visible light, shows every source in the band regardless of the magnitude limit, no fainter than a clear
   * magnitude-3 star, and every nebula in the band at least at a clearly visible exposure.
   */
  setWavelengthBoost(enabled: boolean): void
  /** Lets painted stars shrink and fade when zooming out, like unpainted ones. */
  setStarPaintZoomShrink(enabled: boolean): void
  /** hideFainter removes objects beyond the magnitude limit instead of dimming them. */
  setVisibility(observerId: string, limit: number, hideFainter: boolean): void
  /** Centers the view in the area left of a right-edge inset and above a bottom-edge inset, in CSS pixels; 0 restores the full view. */
  setViewCenterInset(right: number, bottom?: number): void
  /** Keeps the visibility base when the selection changes. */
  setVisibilityLocked(locked: boolean): void
  /** Re-reads the cards that labels keep clear of, for a size change the cards' own resizing does not report. */
  refreshObstacles(): void
  setDistanceUnit(unit: DistanceUnit): void
  /** Current separation in parsecs, following simulated motion. */
  distanceBetween(firstId: string, secondId: string): number | null
  /** Current world position, following simulated motion. */
  objectPosition(id: string): Vector3 | null
  /** Stops pointers from orbiting the view while an overlay such as a context menu is open. */
  setControlsEnabled(enabled: boolean): void
  dispose(): void
}

export const SHADERS = ['none', 'concept', 'exposure', 'atlas'] as const
export type Shader = typeof SHADERS[number]

export const MOTION_YEAR_OPTIONS = [1_000, 5_000, 10_000, 25_000, 50_000] as const
export type MotionYears = typeof MOTION_YEAR_OPTIONS[number]
export const SIMULATION_YEAR_LIMIT = 500_000
/** The faintest a boosted source outside visible light is drawn: a clearly visible star. */
const BAND_BOOST_MAGNITUDE = 3
/** The faintest V magnitude limit; painting uses it, so painted objects are never dimmed as fainter than the limit. */
const MAX_MAGNITUDE_LIMIT = 30
/** Highlight faint objects rings points fainter than this, about the naked-eye limit, even where the magnitude limit allows more. */
const FAINT_RING_MAGNITUDE = 7
/** The faintest a boosted nebula outside visible light is drawn: the exposure of about 22 mag/arcsec², a clearly visible glow. */
const BAND_BOOST_NEBULA_EXPOSURE = 0.3
/** How much fainter (10×) a star must be for an ordinary name to cover its dot. */
const LABEL_COVERS_FAINTER_MAG = 2.5
/** Stars this close to an extended visibility base's center share its place (Alniyat Aa1 in Sh 2-9, Sgr A* in the Milky Way). */
const EXTENDED_BASE_PLACE_PC = 1
/** The largest center target (CSS px) of a mask-shaped shell. Past it only its arcs pick, so the objects inside stay selectable. */
const SHELL_CENTER_PICK_PX = 24
/** The share of a molecular cloud's equivalent radius that picks it. */
const CLOUD_PICK_SHARE = 0.4
/** How far the camera starts from an object too small to need more room. */
const HOME_DISTANCE_PC = 50 / LIGHT_YEARS_PER_PARSEC
/** RAF deltas measured after each cadence reset to estimate the display's refresh rate. */
const REFRESH_SAMPLE_COUNT = 20

export interface ViewerViewState {
  position: readonly [number, number, number]
  target: readonly [number, number, number]
  home: boolean
  observerRollRadians: number
  /** Observer view magnification, 1 being the eye's own. Views saved before free zoom name a step, or null for the eye. */
  observerZoom?: number | ObserverZoom | null
  /** Views saved before the binoculars step mark its 1.6× and the telescope's 4× with these. */
  observerTelescope?: boolean
  observerObservatory?: boolean
}

/** The camera's vertical field of view at 1×. */
export const CAMERA_FOV_DEG = 44
/** Observer view magnifications from which binoculars, a telescope and an observatory take over from the eye. */
export const OBSERVER_ZOOMS = { binoculars: 1.6, telescope: 4, observatory: 10 } as const
export type ObserverZoom = keyof typeof OBSERVER_ZOOMS
/** How far observer view zooms out and in. */
export const OBSERVER_ZOOM_RANGE = { min: 0.5, max: OBSERVER_ZOOMS.observatory } as const
/** A view's magnification, including the steps and flags of views saved before free zoom. */
export function observerZoomOf(state?: Pick<ViewerViewState, 'observerZoom' | 'observerTelescope' | 'observerObservatory'> | null): number {
  const zoom = state?.observerZoom ?? (state?.observerObservatory ? 'telescope' : state?.observerTelescope ? 'binoculars' : 1)
  return typeof zoom === 'string' ? OBSERVER_ZOOMS[zoom] : zoom
}
export const LABEL_STYLES = ['basic', 'futuristic'] as const
export type LabelStyle = typeof LABEL_STYLES[number]
/** Galactic north up (null), or the zenith of a latitude across its local solar hours. */
export type ObserverFrame = null | { latitude: number; hours: SkyHours }

interface ViewerOptions {
  onInteraction(): void
  onSelect(id: string | null): void
  /** A click on a planet, by its ID in the Solar System card, or on the Moon (moon) in the Sun's sky. */
  onSolarSystemBody?(id: string): void
  /** A constellation's name was clicked in the sky. */
  onConstellation?(name: string): void
  /** Scrolling or a two-finger pinch zoomed the observer view. */
  onObserverZoom?(pinched: boolean): void
  onHover?(id: string | null): void
  /** A right-click or touch hold on an object; held is the pointer still pressed, which stops orbiting the view when this returns true. */
  onContextMenu?(id: string, x: number, y: number, held: PointerEvent | null): boolean
  onSelectedDistance?(distancePc: number | null): void
  onViewerDistance?(distancePc: number): void
  /** The camera's orientation and the selected object's offset from the object distances are measured from, on each drawn frame; both change in place, so keep a copy. */
  onCameraTurn?(orientation: Quaternion, selectedOffset: Vector3 | null): void
  onGridScale?(scale: GridScale): void
  /** Reported on every drawn frame while a ship exists. */
  onSpaceship?(telemetry: SpaceshipTelemetry): void
  onStatus(message: string | null): void
  /** The graphics context was lost while a nebula had its finest cells. */
  onHdNebulaeFailed?(): void
  colorMode: StarColorMode
  starStyle?: StarStyle
  starBrightness?: StarBrightness
  faintStars?: FaintStars
  shader?: Shader
  wavelengthBand?: WavelengthBandId
  wavelengthBoost?: boolean
  earthOrbitDate?: Date | null
  milkyWayVisible?: boolean
  oortCloudVisible?: boolean
  visibilityCone?: VisibilityConeView | null
  /** Draws the nebulae among the stars; loaded only with them. Without it they stay invisible, so every caller has to decide. */
  nebulaMap: typeof import('./nebula-map') | undefined
}

export interface VisibilityConeView { latitude: number; hours: SkyHours }

// Last drawn motion arrow in client CSS px, returned by the label layer's motionArrowSnapshot() test hook.
export interface MotionArrowSnapshot {
  id: string
  mode: MotionMode
  selected: boolean
  opacity: number
  color: string
  projectedDistance: number
  length: number
  x: number
  y: number
  tailX: number
  tailY: number
  tipX: number
  tipY: number
}

interface MapLabel {
  anchor: HTMLDivElement
  text: HTMLDivElement
  position: Vector3
  width: number
  height: number
  index?: number
  measurement?: { distancePc: number }
  placement?: OrdinaryLabelPlacement
  /** Reused by every layout pass; each label keeps its own, since a chosen one stays reserved in the frame's grid. */
  candidates?: OrdinaryLabelCandidate[]
}

/** Room beside an offscreen name for its arrow; matches [data-arrow] in style.css. */
const OFFSCREEN_ARROW_SPACE_PX = 22

/** Places a label at the given corner, kept 12 px inside the viewport. */
function clampLabelRect<T extends LabelRect>(rect: T, left: number, top: number, width: number, height: number, viewport: LabelRect): T {
  return placeLabelRect(
    rect,
    Math.max(viewport.left + 12, Math.min(left, viewport.right - width - 12)),
    Math.max(viewport.top + 12, Math.min(top, viewport.bottom - height - 12)),
    width,
    height,
  )
}

function disposeGeometry(root: Object3D): void {
  root.traverse((object) => {
    if (object instanceof Points || object instanceof Line) {
      object.geometry.dispose()
      const materials = Array.isArray(object.material) ? object.material : [object.material]
      materials.forEach((material) => material.dispose())
    }
  })
}

function lineBetween(points: Vector3[], color: number, dashed = false): Line {
  const geometry = new BufferGeometry().setFromPoints(points)
  // Transparent so renderOrder can place guides after the dust cloud bodies (1.8), which darken everything drawn
  // before them; clouds in front still dim the guides, like all that comes after the dust.
  const material = dashed
    ? new LineDashedMaterial({ color, dashSize: GUIDE_DASH_PX, gapSize: GUIDE_GAP_PX, transparent: true, depthWrite: false })
    : new LineBasicMaterial({ color, transparent: true, depthWrite: false })
  const line = new Line(geometry, material)
  line.renderOrder = 1.85
  if (dashed) {
    line.computeLineDistances()
    line.userData.dashWorldLength = points.slice(1).reduce(
      (length, point, index) => length + point.distanceTo(points[index]!),
      0,
    )
  }
  line.frustumCulled = false
  return line
}

/** Places the points relative to the line's own position, so they stay precise far from the Sun. */
function updateLinePoints(line: Line, points: readonly Vector3[]): void {
  const positions = line.geometry.getAttribute('position')
  if (!positions || positions.count !== points.length) return
  for (let index = 0; index < points.length; index++) {
    const point = points[index]!
    positions.setXYZ(index, point.x - line.position.x, point.y - line.position.y, point.z - line.position.z)
  }
  positions.needsUpdate = true
  if (!(line.material instanceof LineDashedMaterial)) return
  const distances = line.geometry.getAttribute('lineDistance')
  if (!distances || distances.count !== points.length) return
  let length = 0
  distances.setX(0, 0)
  for (let index = 1; index < points.length; index++) {
    length += points[index]!.distanceTo(points[index - 1]!)
    distances.setX(index, length)
  }
  distances.needsUpdate = true
  line.userData.dashWorldLength = length
}

const boxCorner = new Vector3()

/** Expands a box by the reported extent of a molecular cloud, dark nebula or bubble. */
function expandBoxByExtent(box: Box3, star: Pick<Star, 'bubble' | 'molecular_cloud' | 'dark_nebula'>): void {
  for (const bounds of [dustGeometry(star)?.bounds_pc, star.bubble?.reported_bounds_pc]) {
    if (!bounds) continue
    const { x, y, z } = bounds
    for (const xPc of x) for (const yPc of y) for (const zPc of z) box.expandByPoint(boxCorner.set(xPc, zPc, -yPc))
  }
}

const smoothstep = (progress: number) => progress * progress * (3 - 2 * progress)

function setTransform(element: HTMLElement, transform: string): void {
  if (element.style.transform !== transform) element.style.transform = transform
}

function setData(element: HTMLElement, key: string, value: string): void {
  if (element.dataset[key] !== value) element.dataset[key] = value
}

/** Writes one value of a single-component attribute; only a changed value marks it for upload. */
function setAttributeValue(attribute: Float32BufferAttribute, index: number, value: number): void {
  const array = attribute.array as Float32Array
  const stored = Math.fround(value)
  if (array[index] === stored) return
  array[index] = stored
  attribute.needsUpdate = true
}

function sameIndexSet(first: ReadonlySet<number>, second: ReadonlySet<number>): boolean {
  if (first.size !== second.size) return false
  for (const index of first) if (!second.has(index)) return false
  return true
}

// Catalog and overlay refreshes recreate the viewer; keep one GL context instead of leaking one per refresh.
let sharedRenderer: WebGLRenderer | null = null
let gpuMemory: (() => number) | null = null

export function createStarViewer(container: HTMLElement, stars: readonly Star[], options: ViewerOptions): StarViewer {
  const sun = stars.find((star) => star.id === 'sun')
  if (!sun) throw new Error('A Sun reference is required.')
  // Canvas MSAA is fixed with the context; offscreen cloud targets follow the current display and power mode.
  const renderer = sharedRenderer ??= new WebGLRenderer({
    antialias: renderMultisampling(window.devicePixelRatio, false), alpha: true, powerPreference: 'low-power',
  })
  // Reading each shader's log waits for the GPU, tens of milliseconds in all.
  renderer.debug.checkShaderErrors = import.meta.env.DEV
  gpuMemory ??= trackGpuMemory(renderer.getContext() as WebGL2RenderingContext)
  renderer.outputColorSpace = SRGBColorSpace
  renderer.setClearColor(0x000000, 0)
  renderer.setPixelRatio(renderPixelRatio(window.devicePixelRatio, false))
  // Each frame resets the counts once, so they cover the offscreen passes too.
  renderer.info.autoReset = false
  const canvas = renderer.domElement
  canvas.setAttribute('aria-label', 'Sun-centered 3D nearby-object map')
  canvas.setAttribute('role', 'img')
  container.append(canvas)

  const scene = new Scene()
  // Grids, Earth's orbit, measurement guides and their distance label, which a demo without UI hides together.
  const mapGuides = new Group()
  scene.add(mapGuides)
  const camera = new PerspectiveCamera(CAMERA_FOV_DEG, 1, 0.01, 1000)
  const controls = new OrbitControls(camera, canvas)
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
  controls.enableDamping = !reducedMotion.matches
  const DRAG_DAMPING = 0.2
  controls.dampingFactor = DRAG_DAMPING
  controls.minPolarAngle = 0
  controls.maxPolarAngle = Math.PI - 0.08
  const ROTATE_SPEED = 0.65
  controls.rotateSpeed = ROTATE_SPEED
  controls.screenSpacePanning = true

  // OrbitControls captures camera.up only once. Observer view sets its spherical frame on the observer's up,
  // so drags turn the sky around that axis and the pole clamp prevents flips.
  const orbitFrame = controls as unknown as { _quat: Quaternion; _quatInverse: Quaternion; _sphericalDelta: Spherical }
  const worldUp = new Vector3(0, 1, 0)
  function setOrbitUp(up: Vector3): void {
    camera.up.copy(up).normalize()
    orbitFrame._quat.setFromUnitVectors(camera.up, worldUp)
    orbitFrame._quatInverse.copy(orbitFrame._quat).invert()
  }

  const pickable = stars.map((star) => ({ id: star.id, position: galacticToWorld(star) }))
  const basePositions = pickable.map(({ position }) => position.clone())
  let motions = stars.map((star) => displayMotionForStar(star))
  const starsById = new Map(stars.map((star, index) => [star.id, { star, index }]))
  const sunIndex = starsById.get(sun.id)!.index
  let referenceIndex = sunIndex
  const referenceDistancesLy = new Float64Array(stars.length)
  function measureReferenceDistances(): void {
    for (let index = 0; index < stars.length; index++) {
      referenceDistancesLy[index] = basePositions[index]!.distanceTo(basePositions[referenceIndex]!) * LIGHT_YEARS_PER_PARSEC
    }
  }
  measureReferenceDistances()
  let starColorMode = options.colorMode
  let starStyle = options.starStyle ?? 'exaggerated'
  let starBrightness = options.starBrightness ?? 'normal'
  let shader: Shader = options.shader ?? 'none'
  let scenePass: ScenePass | null = null
  let shaderRequest = 0
  // The shader code loads only once a style is chosen, so it never delays the app.
  function loadShader(): void {
    scenePass?.dispose()
    scenePass = null
    const request = ++shaderRequest
    if (shader === 'none') return
    const style = shader
    void import('./scene-shader').then(({ createScenePass }) => {
      if (disposed || request !== shaderRequest) return
      scenePass = createScenePass(style)
      programsStale = true
      requestRender()
    }, () => {})
  }
  if (shader !== 'none') loadShader()
  let starPaints: StarPaint[] | null = null
  let originAlwaysVisible = false
  /** The origin kept on the map takes no paint, which could dim it to nothing. */
  const paintAt = (index: number) => originAlwaysVisible && index === referenceIndex ? undefined : starPaints?.[index]
  /** Whether the paint sizes objects, rather than only coloring them. */
  let starPaintSized = false
  let starPaintZoomShrink = true
  let wavelengthBand: WavelengthBandId = options.wavelengthBand ?? 'visible'
  let wavelengthBoost = options.wavelengthBoost ?? false
  // Each object's absolute magnitude, false color and presence in the band, computed once per band.
  let bandMagnitudes: (number | null)[] = []
  let bandColors: (Color | null)[] = []
  const bandShown = new Uint8Array(stars.length)
  function computeWavelengthBand(): void {
    bandMagnitudes = stars.map((star) => wavelengthAbsoluteMagnitude(star, wavelengthBand))
    bandColors = stars.map((star) => wavelengthBand === 'visible' ? null : wavelengthStarColor(star, wavelengthBand))
    stars.forEach((star, index) => { bandShown[index] = shownInBand(star, wavelengthBand) ? 1 : 0 })
  }
  computeWavelengthBand()
  const starColors = stars.map((star) => starDisplayColor(star, starColorMode))
  const starColorStyles = starColors.map((color) => color.getStyle())
  // Galaxies lie far beyond the catalogs; framing and axes follow the objects around them.
  const isGalaxy = Uint8Array.from(stars, (star) => star.galaxy ? 1 : 0)
  const galaxyIndices = stars.flatMap((star, index) => star.galaxy ? [index] : [])
  const galaxyPickRadii = galaxyIndices.map((index) => stars[index]!.galaxy!.model_radius_pc)
  const starBounds = new Box3().setFromPoints(pickable.filter((_, index) => !isGalaxy[index]).map((star) => star.position))
  stars.forEach((star) => expandBoxByExtent(starBounds, star))
  const catalogSphere = starBounds.getBoundingSphere(new Sphere())
  const depthPositions = pickable.map(({ position }) => position)
  const extendedDepthBounds = stars.flatMap((star) => {
    if (!dustGeometry(star) && !star.bubble) return []
    const bounds = new Box3()
    expandBoxByExtent(bounds, star)
    return [bounds]
  })
  catalogSphere.radius = Math.max(catalogSphere.radius, 0.75)
  const homeDirection = new Vector3(-4.8, 3.8, -6.2).normalize()
  controls.minDistance = 0.08
  let objectDistanceLimitLy = Infinity
  let milkyWayVisible = options.milkyWayVisible ?? true
  controls.maxDistance = maxOrbitDistancePc(objectDistanceLimitLy, milkyWayVisible && galaxyIndices.length > 0)
  // Depth precision follows the near plane, so reaching the Local Group costs nothing nearby.
  camera.far = maxOrbitDistancePc(Infinity, true) * 5

  const milkyWay = createMilkyWayLayer(starColorMode, renderer, reducedMotion, (ready) => {
    if (ready === null) delete container.dataset.milkyWayReady
    else container.dataset.milkyWayReady = ready ? 'true' : 'error'
    if (ready) requestRender()
  }, () => {
    programsStale = true
    requestRender()
  }, galaxyIndices.map((index) => stars[index]!))
  scene.add(milkyWay.group)

  const starViewDistance = { value: camera.position.distanceTo(controls.target) }
  const { dotTexture, haloTexture, starMaterial, haloMaterial, setResolvedGas, setStyle: setStarAppearanceStyle, pixelRatio: starPixelRatio, crowdCoverage, zoomGain: starZoomGain, faintLift, clusterCrowd,
    brightCap: starBrightCap, exposure: starExposure, maxRadius: starMaxRadius, fade: starFade, lightFront: starLightFront } = createStarAppearance(starViewDistance, true)
  const cappedStarMaxRadius = starMaxRadius.value
  const maxPointSize = (renderer.getContext().getParameter(renderer.getContext().ALIASED_POINT_SIZE_RANGE) as Float32Array)[1]!
  setStarAppearanceStyle(starStyle)
  starPixelRatio.value = renderer.getPixelRatio()
  crowdCoverage.value = starCrowdCoverage(starBrightness)
  faintLift.value = options.faintStars === 'lifted' ? 1 : 0
  milkyWay.setStarStyle(starStyle)

  const initialEarthOrbitDate = options.earthOrbitDate === undefined ? new Date() : options.earthOrbitDate
  const earthOrbit = createEarthOrbitLayer(galacticToWorld(sun))
  const earthOrbitGroup = earthOrbit.group
  let earthOrbitEnabled = initialEarthOrbitDate !== null
  mapGuides.add(earthOrbitGroup)

  let galacticOrbitLine: ReturnType<typeof createGalacticOrbitLine> | null = null

  const oortCloud = createOortCloudLayer(earthOrbitGroup.position)
  let oortCloudEnabled = options.oortCloudVisible ?? true
  scene.add(oortCloud.sprite)

  function sunShown(): boolean {
    return mapVisible[sunIndex] === 1 && !(observerViewEnabled && referenceIndex === sunIndex)
  }

  let earthOrbitScale = Number.NaN
  function updateEarthOrbitVisibility(): void {
    const distance = camera.position.distanceTo(earthOrbitGroup.position)
    // Earth's orbit, and the cone wall it carries, belong to the Sun's sky: observing from elsewhere never shows them.
    const observingElsewhere = observerViewEnabled && observerViewAnchorIndex !== sunIndex
    earthOrbitGroup.visible = earthOrbitEnabled && sunShown() && !observingElsewhere && distance <= EARTH_ORBIT_MAX_VIEW_DISTANCE_PC
    setData(container, 'earthOrbitVisible', String(earthOrbitGroup.visible))
    // Inside 10 ly the ring shrinks with distance, holding its on-screen size; the cone wall keeps its length.
    const scale = Math.min(1, Math.max(1e-4, distance / EARTH_ORBIT_SHRINK_DISTANCE_PC))
    if (scale === earthOrbitScale) return
    earthOrbitScale = scale
    earthOrbit.scaled.scale.setScalar(scale)
    visibilityCone.wall.scale.setScalar(1 / scale)
    setData(container, 'earthOrbitRadiusPc', String(Number((EARTH_ORBIT_DISPLAY_RADIUS_PC * scale).toPrecision(3))))
  }

  // Fade the cloud out as its on-screen radius shrinks into the Sun's own dot and halo.
  function updateOortCloudVisibility(): void {
    const radiusPx = OORT_CLOUD_RADIUS_PC / camera.position.distanceTo(oortCloud.sprite.position)
      / Math.tan(camera.fov * Math.PI / 360) * camera.zoom * renderHeight / 2
    const fade = Math.min(1, Math.max(0, (radiusPx - 15) / 60))
    oortCloud.sprite.visible = oortCloudEnabled && fade > 0 && sunShown()
    oortCloud.setFade(fade)
    setData(container, 'oortCloudVisible', String(oortCloud.sprite.visible))
  }

  function positionEarthMarker(date: Date): void {
    const marker = earthOrbit.setDate(date)
    container.dataset.earthOrbitDate = date.toISOString().slice(0, 10)
    container.dataset.earthEclipticLongitudeDeg = marker.eclipticLongitudeDeg.toFixed(2)
  }

  /** One float per star, written straight into the attribute's own array. */
  function starAttribute(value: number | ((star: Star) => number)): Float32BufferAttribute {
    const attribute = new Float32BufferAttribute(stars.length, 1)
    const array = attribute.array as Float32Array
    if (typeof value === 'number') array.fill(value)
    else for (let index = 0; index < stars.length; index++) array[index] = value(stars[index]!)
    return attribute
  }
  const starGeometry = new BufferGeometry()
  const starPositionAttribute = new Float32BufferAttribute(pickable.length * 3, 3).setUsage(DynamicDrawUsage)
  // The GPU's 32-bit positions are too coarse for close-ups far from the Sun, where stars and guides would tremble,
  // so theirs are relative to a point near the camera.
  const renderOrigin = new Vector3()
  function updateStarPositions(): void {
    for (let index = 0; index < pickable.length; index++) {
      const { position } = pickable[index]!
      starPositionAttribute.setXYZ(index, position.x - renderOrigin.x, position.y - renderOrigin.y, position.z - renderOrigin.z)
    }
    starPositionAttribute.needsUpdate = true
  }
  updateStarPositions()
  starGeometry.setAttribute('position', starPositionAttribute)
  const starColorAttribute = new Float32BufferAttribute(starColors.length * 3, 3)
  starColors.forEach((color, index) => color.toArray(starColorAttribute.array, index * 3))
  starGeometry.setAttribute('color', starColorAttribute)
  starGeometry.setIndex(stars.map((_, index) => index))
  const coreIndices = starGeometry.getIndex()!
  const coreDiameters = starAttribute(STAR_DIAMETER_PX)
  const coreEmphases = starAttribute(0)
  // Selection is a screen-space marker, independent of photometry and map zoom.
  const selectionEmphases = starAttribute(0)
  starGeometry.setAttribute('selectionEmphasis', selectionEmphases)
  starGeometry.setAttribute('coreDiameter', coreDiameters)
  // Linear flux relative to magnitude 0, for realistic stars.
  const starFluxes = starAttribute(0)
  starGeometry.setAttribute('starFlux', starFluxes)
  // How far from the star its flux is rated, so the shader brightens it every frame the camera is closer; 0 when fixed.
  const ratedDistances = starAttribute(0)
  starGeometry.setAttribute('ratedDistance', ratedDistances)
  starGeometry.setAttribute('coreEmphasis', coreEmphases)
  const coreWhiteStrengths = starAttribute(starCoreWhiteStrength)
  starGeometry.setAttribute('coreWhiteStrength', coreWhiteStrengths)
  starGeometry.setAttribute('coreShape', starAttribute(starCoreShape))
  const starPoints = new Points(starGeometry, starMaterial)
  starPoints.frustumCulled = false
  starPoints.renderOrder = 2
  scene.add(starPoints)

  const haloGeometry = new BufferGeometry()
  // Shared with the cores so positions/colors occupy a single GPU buffer each.
  haloGeometry.setAttribute('position', starGeometry.getAttribute('position'))
  haloGeometry.setAttribute('color', starColorAttribute)
  haloGeometry.setAttribute('selectionEmphasis', selectionEmphases)
  // Reuse a fixed-capacity index buffer; zero-opacity halos should never reach
  // the rasterizer. The visible subset only changes with selection/settings.
  haloGeometry.setIndex(stars.map((_, index) => index))
  const haloIndices = haloGeometry.getIndex()!
  const starSystems = indexStarSystems(stars)
  const closeCompanions = closeCompanionIndices(stars, starSystems)
  let componentVisible = mapComponentVisibility(stars, null, closeCompanions)
  const coreEnabled = new Uint8Array(stars.length)
  const nextCoreEnabled = new Uint8Array(stars.length)
  const haloEnabled = new Uint8Array(stars.length)
  const nextHaloEnabled = new Uint8Array(stars.length)
  let pointVisibilityInitialized = false
  // Realistic stars cover what they are drawn over, so they are drawn faintest first and selected last.
  const coreDrawOrder = Int32Array.from(stars, (_, index) => index)
  const coreDrawBrightness = new Float32Array(stars.length)
  let coreOrderDirty = false
  const haloOpacities = starAttribute(0)
  const haloDiameters = starAttribute(30)
  haloGeometry.setAttribute('haloOpacity', haloOpacities)
  haloGeometry.setAttribute('haloDiameter', haloDiameters)
  const halos = new Points(haloGeometry, haloMaterial)
  halos.frustumCulled = false
  halos.renderOrder = 3
  scene.add(halos)

  // Highlight rings match the futuristic name's ring: 16 px across, a 1 px line in the object's color.
  const ringCanvas = document.createElement('canvas')
  ringCanvas.width = ringCanvas.height = 64
  const ringContext = ringCanvas.getContext('2d')!
  ringContext.strokeStyle = '#fff'
  ringContext.lineWidth = 4
  ringContext.arc(32, 32, 30, 0, 2 * Math.PI)
  ringContext.stroke()
  const ringTexture = new CanvasTexture(ringCanvas)
  ringTexture.colorSpace = SRGBColorSpace
  const ringGeometry = new BufferGeometry()
  ringGeometry.setAttribute('position', starGeometry.getAttribute('position'))
  ringGeometry.setAttribute('color', starColorAttribute)
  ringGeometry.setIndex(stars.map((_, index) => index))
  ringGeometry.setDrawRange(0, 0)
  const ringIndices = ringGeometry.getIndex()!
  const ringEnabled = new Uint8Array(stars.length)
  /** Only the main star of a system counts, and only if it is dim itself rather than bright but far. */
  const isDimMainStar = stars.map((star) => isDimStar(star) && isMainStar(star, starSystems))
  /** Whether each dim main star is fainter than the magnitude limit or FAINT_RING_MAGNITUDE; painted sizes never are. */
  const isFaintPoint = new Uint8Array(stars.length)
  const nextRingEnabled = new Uint8Array(stars.length)
  const rings = new Points(ringGeometry, new PointsMaterial({
    size: 16, sizeAttenuation: false, map: ringTexture, vertexColors: true, opacity: 0.6,
    transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
  }))
  rings.frustumCulled = false
  rings.renderOrder = 4
  rings.visible = false
  scene.add(rings)

  const nebulaIndices = stars.flatMap((star, index) => star.nebula ? [index] : [])
  const isNebula = new Uint8Array(stars.length)
  for (const index of nebulaIndices) isNebula[index] = 1
  const { nebulaMap } = options
  const nebulaLayer = nebulaMap && nebulaIndices.length > 0
    ? nebulaMap.createNebulaLayer(nebulaIndices.map((index) => stars[index]!), galacticToWorld(sun), starColorMode, () => requestRender())
    : null
  if (nebulaLayer) scene.add(nebulaLayer.mesh)
  // Sky-plane picking radius in pc; the volume center alone is too small a target.
  const nebulaPickRadii = nebulaIndices.map((index) => {
    const [, major, minor] = stars[index]!.nebula!.shape.semi_axes_pc
    return 0.6 * Math.max(major, minor)
  })
  // Mask-shaped nebulae are also picked wherever their glow is drawn, even with the center off screen.
  const nebulaMaskHits = nebulaIndices.map((index) => nebulaMap?.nebulaMaskHitTest(stars[index]!, galacticToWorld(sun)))
  // Clouds and dark nebulae are dust volumes: no point core, picked by their extent. The layer draws every
  // cloud and each dark nebula with dust of its own; the others are part of a cloud's dust.
  const dustIndices = stars.flatMap((star, index) => star.molecular_cloud || star.dark_nebula ? [index] : [])
  const isMolecularCloud = new Uint8Array(stars.length)
  for (const index of dustIndices) isMolecularCloud[index] = 1
  const molecularCloudIndices = dustIndices.filter((index) => dustGeometry(stars[index]!))
  const molecularCloudLayer = molecularCloudIndices.length > 0
    ? createMolecularCloudLayer(molecularCloudIndices.map((index) => stars[index]!), starColorMode,
      dustIndices.flatMap((index) => stars[index]!.dark_nebula?.parent_cloud_id || stars[index]!.dark_nebula?.host_nebula ? [stars[index]!] : []), () => {
        labelLayer.dataset.cloudGas = 'ready'
        requestRender()
      })
    : null
  if (molecularCloudLayer) scene.add(molecularCloudLayer.root)
  const dustPickRadii = dustIndices.map((index) => {
    const { molecular_cloud: cloud, dark_nebula: nebula } = stars[index]!
    return cloud ? cloud.equivalent_radius_pc : nebula!.distance_pc * Math.tan(nebula!.angular_diameter_arcmin / 120 * Math.PI / 180)
  })
  const bubbleIndices = stars.flatMap((star, index) => star.bubble ? [index] : [])
  const isBubble = new Uint8Array(stars.length)
  for (const index of bubbleIndices) isBubble[index] = 1
  const bubbleLayer = bubbleIndices.length > 0
    ? createBubbleLayer(bubbleIndices.map((index) => stars[index]!), starColorMode)
    : null
  if (bubbleLayer) scene.add(bubbleLayer.mesh)
  // Clusters have no point core: a glow for their faint members, picked within their half-member radius.
  const clusterIndices = stars.flatMap((star, index) => star.cluster ? [index] : [])
  const isCluster = new Uint8Array(stars.length)
  for (const index of clusterIndices) isCluster[index] = 1
  const clusterPickRadii = clusterIndices.map((index) => stars[index]!.cluster!.half_member_radius_pc)
  const clusterMembers = clusterIndices.map((index) => new Set(stars[index]!.cluster!.notable_members.map(({ id }) => id)))
  // Clusters whose bright members the catalogs hold keep the visibility base; the others are observed from like a nebula.
  const glowOnlyClusters = new Set(clusterIndices.filter((index) => !clusterHasCatalogMembers(stars[index]!, stars)).map((index) => stars[index]!.id))
  // Extended objects have no point core: their layers draw them, and they are picked by their extent.
  const isExtended = Uint8Array.from(stars, (_, index) => isNebula[index] || isMolecularCloud[index] || isBubble[index] || isGalaxy[index] || isCluster[index] ? 1 : 0)
  // A component of the visibility base's own system shares the base's place: the few hundred AU between them
  // (often inflated by separate parallaxes) would otherwise give a K dwarf companion a blinding magnitude near −10.
  // So does a star at the center of an extended base, which often copies its position (Sh 2-9 rated Alniyat at −41 mag).
  // Close light asks for every object on each camera move, so the answers are kept until the base changes.
  const sharedBasePlace = new Uint8Array(stars.length)
  let sharedBasePlaceFor: Star | null = null
  const sharesBasePlace = (index: number, base: Star) => {
    if (base !== visibilityBaseStar) return false
    if (sharedBasePlaceFor !== base) {
      sharedBasePlaceFor = base
      const system = starSystems.get(base.id)
      const extended = isExtended[visibilityBaseIndex] === 1
      stars.forEach((star, other) => {
        sharedBasePlace[other] = system !== undefined && starSystems.get(star.id) === system || extended
          && Math.sqrt((star.x_pc - base.x_pc) ** 2 + (star.y_pc - base.y_pc) ** 2 + (star.z_pc - base.z_pc) ** 2) < EXTENDED_BASE_PLACE_PC ? 1 : 0
      })
    }
    return sharedBasePlace[index] === 1
  }
  const clusterLayer = clusterIndices.length > 0
    ? createStarClusterLayer(clusterIndices.map((index) => stars[index]!), starColorMode, glowOnlyClusters)
    : null
  if (clusterLayer) scene.add(clusterLayer.group)
  const clusterCenters = clusterIndices.map((index) => pickable[index]!.position)
  // Sagittarius A* and the stars on its orbits draw in a layer of their own, placed at the black hole, so they stay precise
  // 27,000 light-years out; picking and names keep using the catalog points.
  const galacticCenterIndex = starsById.get(GALACTIC_CENTER_ID)?.index ?? -1
  const galacticCenterSky = galacticCenterIndex < 0 ? undefined : stars[galacticCenterIndex]!.compact
  const galacticCenter = galacticCenterSky?.ra_deg != null && galacticCenterSky.dec_deg != null
    ? createGalacticCenterLayer(galacticCenterSky.ra_deg, galacticCenterSky.dec_deg) : null
  const galacticCenterYear = decimalYear(new Date())
  const isGalacticCenterDrawn = new Uint8Array(stars.length)
  let galacticCenterStars: number[] = []
  if (galacticCenter) {
    isGalacticCenterDrawn[galacticCenterIndex] = 1
    galacticCenter.group.position.copy(pickable[galacticCenterIndex]!.position)
    scene.add(galacticCenter.group)
    void import('./stellar-orbit-data').then(({ loadStellarOrbitData }) => loadStellarOrbitData(GALACTIC_CENTER_SYSTEM_ID)).then((orbits) => {
      if (disposed) return
      galacticCenterStars = orbits.flatMap((orbit) => starsById.get(orbit.secondaryIds[0]!)?.index ?? [])
      for (const index of galacticCenterStars) isGalacticCenterDrawn[index] = 1
      galacticCenter.setOrbits(orbits, galacticCenterColors())
      applySimulationYears()
      updatePresentation()
    }, () => {})
  }
  function galacticCenterColors(): Map<string, Color> {
    return new Map(galacticCenterStars.map((index) => [stars[index]!.id, starColors[index]!]))
  }
  // Far away, blobs of red dwarfs and fainter objects draw as one cloud each.
  const faintBlobs = faintObjectBlobs(basePositions, (index) => isFaintObject(stars[index]!))
  const faintBlobOf = new Int32Array(stars.length).fill(-1)
  faintBlobs.forEach(({ members }, blob) => members.forEach((index) => { faintBlobOf[index] = blob }))
  // Far beyond the Galaxy the catalog dissolves into the Galaxy model: its names go as it starts to fade, its drawing once it has.
  let catalogLod: 'full' | 'fading' | 'gone' = 'full'
  const faintHidden = new Uint8Array(stars.length)
  const faintClouds = createFaintObjectClouds(faintBlobs, starColorMode)
  scene.add(faintClouds.group)

  const arrowCapacity = Math.max(1, motions.filter(Boolean).length)
  const {
    mesh: arrows, geometry: arrowGeometry, material: arrowMaterial,
    placements: arrowPlacements, shapes: arrowShapes, colors: arrowColors, uniforms: arrowUniforms,
  } = createMotionArrowMesh(arrowCapacity)
  scene.add(arrows)

  let gridScale = gridScaleForViewDistance(0, 'pc')
  let gridSpacing = gridScale.spacingPc
  let gridHalfSize = gridScale.halfSizePc
  const gridOpacity = { value: gridOpacityForDisplay(window.devicePixelRatio) }
  const skyGridOpacity = { value: skyGridOpacityForDisplay(window.devicePixelRatio) }
  const skyGrid = createSkyGridLayer(container, skyGridOpacity)
  mapGuides.add(skyGrid.lines)
  const constellationFigures = createConstellationFiguresLayer(container, skyGridOpacity)
  let constellationsEnabled = false
  mapGuides.add(constellationFigures.lines)
  const visibilityCone = createVisibilityConeLayer(skyGridOpacity)
  let visibilityConeView: VisibilityConeView | null = null
  // With the orbit switched off, the cone falls back to today.
  let visibilityConeDate = initialEarthOrbitDate ?? new Date()
  scene.add(visibilityCone.rim)
  earthOrbit.scaled.add(visibilityCone.wall)
  /** Earth's sky at the simulated time; null beyond the years its axis is modeled for. */
  function earthSkyCone(latitude: number, hours: SkyHours): SkyCone | null {
    return Math.abs(simulationYears) <= PRECESSION_YEAR_LIMIT ? skyWindowCone(latitude, visibilityConeDate, hours, simulationYears) : null
  }
  function setVisibilityCone(view: VisibilityConeView | null): void {
    visibilityConeView = view
    const cone = view && earthSkyCone(view.latitude, view.hours)
    skyGrid.setVisibleCone(cone)
    if (cone) visibilityCone.setCone(cone, visibilityConeDate)
    visibilityCone.rim.visible = visibilityCone.wall.visible = cone !== null
    setData(container, 'visibilityConeVisible', String(cone !== null))
  }
  // Built on first use.
  let lightFrontLayer: ReturnType<typeof createLightFrontLayer> | undefined
  let lightFront: LightFront | null = null
  function placeLightFront(): void {
    if (!lightFront) return
    lightFrontLayer!.set(lightFront, pickable[sunIndex]!.position)
    const { source, radiusPc } = lightFront
    starLightFront.set(source.x - renderOrigin.x, source.y - renderOrigin.y, source.z - renderOrigin.z, Math.max(1e-9, radiusPc))
  }
  const solarSystemSky = createSolarSystemSkyLayer(container, starMaterial, haloMaterial, () => requestRender())
  let solarSystemSkyEnabled = false
  scene.add(solarSystemSky.group)
  // The galactic sky-grid globe, built on first use and scaled around the center object.
  const neighborhoodSphere = new LineSegments(new BufferGeometry(), new LineBasicMaterial({ color: 0xe7a05b, transparent: true, opacity: 0.3, depthWrite: false }))
  neighborhoodSphere.visible = false
  mapGuides.add(neighborhoodSphere)
  let neighborhood: { index: number; innerPc: number; outerPc: number } | null = null
  const neighborhoodInside = new Uint8Array(stars.length).fill(1)
  /** Membership follows the simulated positions; returns whether any object entered or left. */
  function updateNeighborhoodMembership(): boolean {
    let changed = false
    const center = neighborhood && pickable[neighborhood.index]!.position
    for (let index = 0; index < stars.length; index++) {
      const distance = center && index !== neighborhood!.index ? pickable[index]!.position.distanceTo(center) : 0
      const inside = !center || index === neighborhood!.index || (distance >= neighborhood!.innerPc && distance <= neighborhood!.outerPc) ? 1 : 0
      if (inside === neighborhoodInside[index]) continue
      neighborhoodInside[index] = inside
      changed = true
    }
    return changed
  }
  const gridRadius = { value: gridHalfSize }
  const grid = createMapGrid(gridSpacing, gridHalfSize, { radius: gridRadius, opacity: gridOpacity })
  const origin = basePositions[referenceIndex]!.clone()
  grid.position.copy(origin)
  // After the dust cloud bodies (1.8), like the guides; clouds in front still dim it through the source-absorption composite.
  grid.renderOrder = 1.85
  mapGuides.add(grid)
  container.dataset.gridSpacingPc = String(gridSpacing)
  container.dataset.gridHalfSizePc = String(gridHalfSize)
  options.onGridScale?.(gridScale)
  container.dataset.referenceId = sun.id
  const axisLength = Math.max(1.2, catalogSphere.radius)
  const axes = [
    { offset: new Vector3(axisLength, 0, 0), position: origin.clone().add(new Vector3(axisLength, 0, 0)), text: '+X', color: 0x8d786f },
    { offset: new Vector3(0, 0, -axisLength), position: origin.clone().add(new Vector3(0, 0, -axisLength)), text: '+Y', color: 0x9c8976 },
    { offset: new Vector3(0, axisLength, 0), position: origin.clone().add(new Vector3(0, axisLength, 0)), text: '+Z north', color: 0x899ca3 },
  ]
  const axisGeometry = new BufferGeometry().setFromPoints(axes.flatMap((axis) => [new Vector3(), axis.offset]))
  axisGeometry.setAttribute('color', new Float32BufferAttribute(axes.flatMap((axis) => {
    const color = new Color(axis.color).toArray()
    return [...color, ...color]
  }), 3))
  const axisMaterial = new LineBasicMaterial({
    vertexColors: true, transparent: true, opacity: 0.55, depthWrite: false,
  })
  const axisLines = new LineSegments(axisGeometry, axisMaterial)
  axisLines.position.copy(origin)
  axisLines.renderOrder = grid.renderOrder
  mapGuides.add(axisLines)

  const axisLayer = document.createElement('div')
  axisLayer.className = 'projected-axes'
  axisLayer.setAttribute('aria-hidden', 'true')
  container.append(axisLayer)
  const labelLayer = document.createElement('div')
  labelLayer.className = 'projected-labels'
  labelLayer.setAttribute('aria-hidden', 'true')
  if (bubbleLayer) labelLayer.dataset.bubbleTriangleCount = String(bubbleLayer.triangleCount())
  container.append(labelLayer)

  function makeLabel(position: Vector3, content: string, className: string): MapLabel {
    const anchor = document.createElement('div')
    anchor.className = 'map-anchor'
    const text = document.createElement('div')
    text.className = `map-label ${className}`
    text.textContent = content
    anchor.append(text)
    labelLayer.append(anchor)
    return { anchor, text, position, width: 0, height: 0 }
  }

  const starLabelPool: MapLabel[] = []
  const freeStarLabels: MapLabel[] = []
  const activeStarLabels = new Map<number, MapLabel>()
  // Name sizes survive pool rebinding; 0 means not measured yet.
  const starLabelWidths = new Float32Array(stars.length)
  const starLabelHeights = new Float32Array(stars.length)
  const labelsToMeasure: MapLabel[] = []
  const axisLabels = axes.map((axis) => makeLabel(axis.position, axis.text, 'axis-label'))
  axisLabels.forEach((label) => axisLayer.append(label.anchor))
  const guides = new Group()
  mapGuides.add(guides)
  const distanceLabel = createDepthLabel()
  let measurementClear = false
  mapGuides.add(distanceLabel.mesh)
  const guideDashStart = new Vector3()
  const guideDashEnd = new Vector3()

  function updateGuideDashScales(): void {
    const width = renderWidth
    const height = renderHeight
    const viewportDiagonal = Math.hypot(width, height)
    for (const object of guides.children) {
      if (!object.visible || !(object instanceof Line) || !(object.material instanceof LineDashedMaterial)) continue
      const positions = object.geometry.getAttribute('position')
      if (!positions || positions.count < 2) continue
      guideDashStart.fromBufferAttribute(positions, 0).add(object.position).project(camera)
      guideDashEnd.fromBufferAttribute(positions, positions.count - 1).add(object.position).project(camera)
      const projectedLength = Math.hypot(
        (guideDashEnd.x - guideDashStart.x) * width / 2,
        (guideDashEnd.y - guideDashStart.y) * height / 2,
      )
      object.material.scale = guideDashScale(
        object.userData.dashWorldLength as number,
        projectedLength,
        viewportDiagonal,
      )
    }
  }
  const selectionDistancePoints = [new Vector3(), new Vector3()]
  const selectionPlanePoints = [new Vector3(), new Vector3()]
  const selectionHeightPoints = [new Vector3(), new Vector3()]
  const selectionMarkerPoints = Array.from({ length: 5 }, () => new Vector3())
  // Built once and moved in place; hidden while the selection has no guides.
  const selectionDistanceLine = lineBetween(selectionDistancePoints, 0xe7a05b)
  const selectionPlaneLine = lineBetween(selectionPlanePoints, 0x79634d, true)
  const selectionHeightLine = lineBetween(selectionHeightPoints, 0xe7a05b, true)
  const selectionFootMarker = lineBetween(selectionMarkerPoints, 0xe7a05b)
  const selectionLines = [selectionDistanceLine, selectionPlaneLine, selectionHeightLine, selectionFootMarker]
  for (const line of selectionLines) line.visible = false
  guides.add(...selectionLines)
  let selectionGuidesShown = false
  let selectionDistanceLabel: MapLabel | null = null
  const selectionMidpoint = new Vector3()
  let lastSelectionDistanceUpdate = -Infinity
  let selectedId: string | null = null
  let selectedIndex = -1
  /** Marks the selected star, which keeps a glow at any distance. The stars of a selected nebula shine like all others. */
  const selectionGlows = new Uint8Array(stars.length)
  function updateSelectionGlows(): void {
    selectionGlows.fill(0)
    if (selectedIndex >= 0) selectionGlows[selectedIndex] = 1
  }
  const selectedOffset = new Vector3()
  /** The visibility base without a selection: every star shines as from the same distance, and brighter with the camera closer than that. */
  const nowhere: Star = { ...sun, ...NOWHERE }
  let visibilityBaseStar = sun
  let visibilityBaseIndex = sunIndex
  let visibilityLocked = false
  let magnitudeLimit = 15
  let hideFainterObjects = false
  let visibleKeys = new Set<FilterKey>(FILTER_KEYS)
  let objectPredicate: ((star: Star, distancePc: number) => boolean) | null = null
  let objectHighlight = false
  let ringPredicate: ((star: Star) => boolean) | null = null
  let faintHighlight = false
  let labelLimit = 20
  // Futuristic names sit diagonally; each anchor's data-leader tells style.css where to draw the line and ring.
  let futuristicLabels = false
  let leaderCandidates: OrdinaryLabelCandidate[] | undefined
  let motionArrowsVisible = false
  let motionFrame: MotionFrame = 'galactic'
  let motionYears: MotionYears = 1_000
  let simulationYears = 0
  let simulationPending = false
  let simulationPlaying = false
  let followSelection = false
  let observerViewEnabled = false
  let observerViewAnchorIndex: number | null = null
  let followTarget: 'star' | 'distance' = 'distance'
  const followAnchor = new Vector3()
  const followCurrent = new Vector3()
  const followDelta = new Vector3()
  const observerDirection = new Vector3()
  const observerDelta = new Vector3()
  const observerScreenUp = new Vector3()
  const observerZeroRollUp = new Vector3()
  const observerViewBackward = new Vector3()
  const observerRollAxis = new Vector3()
  const OBSERVER_ORBIT_RADIUS_PC = 1e-6
  const OBSERVER_ROLL_STEP = Math.PI / 12
  const OBSERVER_POLE_MARGIN = 0.05
  const OBSERVER_ZOOM_DURATION_MS = 360
  /** Per frame at 60 fps: a flick coasts for about a third of a second's worth of its speed. */
  const SKY_GLIDE_DAMPING = 0.05
  /** Slower releases, about 50 px/s, stay put. A tap or click that stops a glide with more than this left does nothing else. */
  const SKY_GLIDE_MIN_PX = 16
  /** A 100 px wheel notch zooms by about 10%. */
  const OBSERVER_ZOOM_PER_PIXEL = 0.001
  /** The magnification observer view holds or is easing to. */
  let observerZoom = 1
  /** How far the observer has stepped away from the observed-from object. */
  const observerStep = new Vector3()
  const observerPosition = new Vector3()
  let overlay: Parameters<StarViewer['setOverlay']>[0] = null
  const overlayPoint = new Vector3()
  const photographs: { pose: SkyPose; resolve: (photo: SkyPhoto) => void }[] = []
  // Nebulae start at the preferred brightness.
  updateNebulaExposure()
  // The frame's up (galactic north or the zenith), and the observer's up: the axis drags turn the sky around,
  // which rolling tilts around the view direction.
  const observerFrameUp = new Vector3(0, 1, 0)
  const observerUp = new Vector3(0, 1, 0)
  let observerFrame: ObserverFrame = null
  // The frame's sky on Earth, or null for galactic north.
  let observerCone: SkyCone | null = null
  const observerTurn = new Quaternion()
  let observerFacingPending = false
  let observerZoomTransition: { from: number; to: number; started: number } | null = null
  /**
   * Entering or leaving observer view draws the camera flying from where it was to the pose the controls hold.
   * With a focus, the drawn camera keeps turned to it; `aim` is the start's offset from it, fading out over
   * `turnShare` of the flight.
   */
  let observerFlight: { position: Vector3; quaternion: Quaternion; focus: Vector3 | null; aim: Quaternion; turnShare: number; started: number } | null = null
  const OBSERVER_FLIGHT_MS = 2000
  /** Leaving turns to the overview within the first part of the flight, so the way out never looks away from it. */
  const OBSERVER_EXIT_TURN_SHARE = 0.3
  const observerFlightPosition = new Vector3()
  const observerFlightQuaternion = new Quaternion()
  const heldCameraPosition = new Vector3()
  const heldCameraQuaternion = new Quaternion()
  const flightForward = new Vector3()
  const flightFocusDirection = new Vector3()
  const flightAim = new Quaternion()
  let spaceship: Spaceship | null = null
  let spaceshipLabels: SpaceshipLabels = 'all'
  let spaceshipInput: SpaceshipInput = { forward: 0, strafe: 0, yaw: 0, topSpeedPc: 1 }
  let spaceshipModel: ReturnType<typeof createSpaceshipModel> | null = null
  /** Whether the camera currently is the ship, with first-person controls. */
  let spaceshipCockpit = false
  /** The camera flying out of the ship when leaving it, or back in when boarding. */
  let spaceshipFlight: { fromPosition: Vector3; toPosition: Vector3; fromQuaternion: Quaternion; toQuaternion: Quaternion; started: number; boarding: boolean } | null = null
  const SPACESHIP_FLIGHT_MS = 700
  /** About 0.2 AU, so stars stay drawn until the ship nearly reaches them. */
  const SPACESHIP_MIN_NEAR_PC = 1e-6
  const spaceshipTelemetry: SpaceshipTelemetry = { speedPc: 0, travelledPc: 0, selectedDistancePc: null, selectedDirection: null, orientation: new Quaternion() }
  const spaceshipDirection = new Vector3()
  const selectedDirection = new Vector3()
  let spaceshipFlying = false
  /** Whether brightness is rated from the ship: only while piloting, so a parked ship leaves the normal camera's light. */
  let spaceshipVisibility = false
  let spaceshipBrightness: SpaceshipBrightness = 'realistic'
  /** Stars bright enough to adapt the eye while realistic ship brightness is on. */
  const adaptingStars: number[] = []
  const viewDirection = new Vector3()
  const adaptingDirection = new Vector3()
  // The ship, or a free point, as a visibility base, in catalog coordinates; refreshed a few times a second while moving.
  const spaceshipObserver: Star = { ...sun, id: 'spaceship', name: 'Spaceship' }
  let spaceshipObserverTime = -Infinity
  /** A free point brightness is rated from instead of the visibility base or the ship, such as the demo's imaginary ship. */
  let visibilityPoint: Vector3 | null = null
  const observerPoint = () => visibilityPoint ?? (spaceship && spaceshipVisibility ? spaceship.position : null)
  /** How much brighter each star looks from the orbiting camera than from the visibility base, at least 1. */
  const closeGains = new Float64Array(stars.length).fill(1)
  /** Whether magnitudes, labels and the magnitude limit still miss the latest close gains. */
  let closeGainsStale = false
  /** Stars whose close gain or distance from the base changed since the last updatePresentation(). */
  const closeLightChanged = new Uint8Array(stars.length)
  /** The visibility base the close gains were rated against. */
  let closeGainsBase = visibilityBaseStar
  /** Glare from stars the camera approaches fades in over their first 1.5 magnitudes of brightening. */
  let closeGlare = 0
  const closeLightPosition = new Vector3()
  let closeLightOff = true
  let closeLightTime = -Infinity
  /** Whether the ship, not orbit controls, places the camera. */
  const cameraIsShip = () => spaceshipCockpit || spaceshipFlight !== null
  let viewCenterOffset = { x: 0, y: 0 }
  let viewCenterTransition: { from: { x: number; y: number }; to: { x: number; y: number }; started: number } | null = null
  let savedOrbitSettings: {
    enablePan: boolean
    enableZoom: boolean
    minDistance: number
    maxDistance: number
    minPolarAngle: number
    maxPolarAngle: number
  } | null = null
  let distanceUnit: DistanceUnit = 'pc'
  const tiers: VisibilityTier[] = stars.map(() => 'background')
  const mapVisible = new Uint8Array(stars.length)
  const apparentMagnitudes = new Float64Array(stars.length)
  // Object indices in label order (brighter stars first, then extended objects), each object's place in it,
  // and the priority it was ranked with. Reused on every ranking so rebuilds allocate nothing.
  const rankedOrder = Int32Array.from(stars, (_, index) => index)
  const labelRanks = new Int32Array(stars.length)
  const labelPriorities = new Float32Array(stars.length)
  const compareLabelRanks = mapLabelRankComparator(labelPriorities, apparentMagnitudes)
  let rankedBaseId = ''
  let rankedSelection: string | null | undefined
  // Zoomed out far enough to see the galaxies, their names come before any star's.
  let galaxyLabelsFirst = false
  let rankedGalaxiesFirst = false
  let rankedNameGroups: Array<{ priority: number; magnitude: number; indices: number[] }> = []
  // Frame-scoped label layout containers, reused by updateLabels() so camera
  // motion frames don't churn garbage. ordinaryGroups is derived from
  // rankedNameGroups (which is replaced whenever selection changes).
  let ordinaryGroupSource: typeof rankedNameGroups | null = null
  const ordinaryGroups: Array<{ indices: number[] }> = []
  const budgetedNameIndices = new Set<number>()
  const ordinaryNameIndices = new Set<number>()
  const committedOrdinaryNameIndices = new Set<number>()
  let budgetSelectedIndex = -2
  let budgetLimit = -1
  const starLabels: MapLabel[] = []
  const otherStarLabels: MapLabel[] = []
  const orderedLabels: MapLabel[] = []
  const selectedLabelObstacles: LabelRect[] = []
  const parsecsPerKmsYear = motionTravelDistancePc(1, 1)
  let yearlyMotionVectors: Array<Vector3 | null>
  let yearlyMotionDistances: number[]
  function updateYearlyMotions(): void {
    yearlyMotionVectors = motions.map((motion) => motion ? motion.velocity.clone().multiplyScalar(parsecsPerKmsYear) : null)
    yearlyMotionDistances = yearlyMotionVectors.map((motion) => motion?.length() ?? 0)
  }
  updateYearlyMotions()
  const arrowScratch: MotionArrowGeometry = { tailX: 0, tailY: 0, tipX: 0, tipY: 0, left: 0, top: 0, right: 0, bottom: 0 }
  const arrowObstacleScratch: MotionArrowGeometry = { ...arrowScratch }
  const arrowStarIndices = new Int32Array(arrowCapacity)
  // Motion arrows block every name, however bright.
  const arrowObstacles = Array.from({ length: arrowCapacity }, () => ({ depth: 0, magnitude: -Infinity, bounds: { left: 0, top: 0, right: 0, bottom: 0 } }))
  let arrowCount = 0
  const arrowOrigin = { left: 0, top: 0 }
  let disposed = false
  let contextLost = false
  let pendingFrame: number | null = null
  let sceneDirty = false
  let milkyWayFading = false
  // Switching wavelength bands fades the previous band's frame out over the new one.
  const bandCrossfade = createSceneCrossfade(500)
  let bandCrossfading = false
  // Shader programs compile on the driver's threads, but a draw that needs an unfinished one waits for it,
  // one program after another. A frame with new materials starts them all instead, and is drawn once they are done.
  let programsStale = true
  let programsCompiling = false
  let lastViewerDistanceReport = 0
  let nextRenderDeadline = 0
  let lastRenderTime = 0
  let previousRafTime = 0
  let refreshSamples: number[] = []
  let refreshSamplesRemaining = REFRESH_SAMPLE_COUNT
  let measuredRefreshRate: number | null = null
  let updatingControls = false
  let home = true
  let focusTransition: { from: Vector3; to: Vector3; position: Vector3; started: number } | null = null
  let powerSavingMode = false
  let renderStats: ReturnType<typeof createRenderStats> | null = null
  let controlsInteracting = false
  let controlsSettling = false
  /** The observer's sky coasts on after a flick. */
  let skyGliding = false
  const focusTarget = new Vector3()
  let labelSizesDirty = true
  let ordinaryLayoutDirty = true
  let lastOrdinaryLayoutTime = -Infinity
  let ordinaryLayoutPasses = 0
  let drawCalls = -1
  const sceneObstacleElements = [...container.parentElement!.querySelectorAll<HTMLElement>('[data-scene-obstacle]')]
  let obstacleBounds: Array<{ element: HTMLElement; bounds: DOMRect; blocksSelected: boolean }> = []
  let obstacleBoundsDirty = true
  interface CachedProjection extends ProjectedPickable {
    index: number
    visible: boolean
    motionX: number
    motionY: number
    motionVisible: boolean
    motionScale: number
    motionDepthScale: number
  }
  const projections = stars.map((star, index): CachedProjection => ({
    id: star.id,
    index,
    x: 0,
    y: 0,
    depth: Infinity,
    visible: false,
    motionX: 0,
    motionY: 0,
    motionVisible: false,
    motionScale: 0,
    motionDepthScale: 0,
  }))
  const projectedPickables: CachedProjection[] = []
  // Built lazily on pointer picks rather than on every projected frame.
  const projectionGrid = new ScreenSpaceGrid<CachedProjection>()
  let projectionGridDirty = true
  const pickRect: LabelRect = { left: 0, top: 0, right: 0, bottom: 0 }
  const pickPoint = new Vector3()
  const pickRay = new Vector3()
  const bubblePickRay = new Ray()
  // Label avoidance grids, cleared and refilled in place by updateLabels().
  const blocked = new ScreenSpaceGrid<LabelRect>()
  const starObstacles = new ScreenSpaceGrid<{ depth: number; magnitude: number; bounds: LabelRect }>()
  const starObstacleEntries = stars.map(() => ({ depth: 0, magnitude: 0, bounds: { left: 0, top: 0, right: 0, bottom: 0 } }))
  const axisProjection = { x: 0, y: 0, depth: 0 }
  const axisClip = new Vector4()
  const viewProjection = new Matrix4()
  const clipPoint = new Vector4()
  const clipTangent = new Vector4()
  const viewPoint = new Vector4()
  const viewVelocity = new Vector4()
  let projectionViewport: ViewportRect | null = null
  let projectionDirty = true
  let viewportDirty = true

  function invalidateProjection(): void {
    projectionDirty = true
  }

  function positionReferenceFrame(): void {
    const reference = stars[referenceIndex]!
    origin.copy(basePositions[referenceIndex]!)
    grid.position.copy(origin)
    axisLines.position.copy(origin)
    for (const axis of axes) axis.position.copy(origin).add(axis.offset)
    container.dataset.referenceId = reference.id
    canvas.setAttribute('aria-label', `${reference.name}-centered 3D nearby-object map`)
    obstacleBoundsDirty = true
    ordinaryLayoutDirty = true
    invalidateProjection()
  }

  function updateGridScale(distancePc: number): void {
    const next = gridScaleForViewDistance(distancePc, distanceUnit)
    if (next.spacingPc === gridSpacing && next.halfSizePc === gridHalfSize) return
    const previousGeometry = grid.geometry
    grid.geometry = makeGridGeometry(next.spacingPc, next.halfSizePc)
    previousGeometry.dispose()
    gridScale = next
    gridSpacing = next.spacingPc
    gridHalfSize = next.halfSizePc
    gridRadius.value = gridHalfSize
    container.dataset.gridSpacingPc = String(gridSpacing)
    container.dataset.gridHalfSizePc = String(gridHalfSize)
    options.onGridScale?.(gridScale)
  }

  function configureObserverControls(enabled: boolean): void {
    if (enabled) {
      savedOrbitSettings = {
        enablePan: controls.enablePan,
        enableZoom: controls.enableZoom,
        minDistance: controls.minDistance,
        maxDistance: controls.maxDistance,
        minPolarAngle: controls.minPolarAngle,
        maxPolarAngle: controls.maxPolarAngle,
      }
      controls.enablePan = false
      controls.enableZoom = false
      // Two fingers turn the sky by their midpoint while their spread zooms it.
      controls.touches.TWO = TOUCH.DOLLY_ROTATE
      // A tolerance band: rounding keeps the computed radius off an exact clamp, which OrbitControls
      // would report as a zoom on every update, so the view never idles.
      controls.minDistance = OBSERVER_ORBIT_RADIUS_PC * 0.5
      controls.maxDistance = OBSERVER_ORBIT_RADIUS_PC * 2
      // Stop short of the zenith and nadir, where the horizon-relative roll is undefined.
      controls.minPolarAngle = OBSERVER_POLE_MARGIN
      controls.maxPolarAngle = Math.PI - OBSERVER_POLE_MARGIN
      return
    }
    if (!savedOrbitSettings) return
    controls.enablePan = savedOrbitSettings.enablePan
    controls.enableZoom = savedOrbitSettings.enableZoom
    controls.touches.TWO = TOUCH.DOLLY_PAN
    controls.minDistance = savedOrbitSettings.minDistance
    controls.maxDistance = savedOrbitSettings.maxDistance
    controls.minPolarAngle = savedOrbitSettings.minPolarAngle
    controls.maxPolarAngle = savedOrbitSettings.maxPolarAngle
    savedOrbitSettings = null
  }

  /** The angle from the frame's up to the observer's up around the view direction; leaves the projected observer up in observerScreenUp. */
  function observerRoll(): number {
    observerViewBackward.subVectors(camera.position, controls.target).normalize()
    observerZeroRollUp.copy(observerFrameUp).addScaledVector(observerViewBackward, -observerFrameUp.dot(observerViewBackward))
    observerScreenUp.copy(observerUp).addScaledVector(observerViewBackward, -observerUp.dot(observerViewBackward))
    return Math.atan2(observerRollAxis.crossVectors(observerZeroRollUp, observerScreenUp).dot(observerViewBackward), observerZeroRollUp.dot(observerScreenUp))
  }

  function rollObserverUp(radians: number): void {
    observerViewBackward.subVectors(camera.position, controls.target).normalize()
    observerUp.applyAxisAngle(observerViewBackward, radians)
    setOrbitUp(observerUp)
  }

  function applyObserverRollFrame(): void {
    if (!observerViewEnabled || observerViewAnchorIndex === null) return
    const roll = observerRoll()
    // Looking along up leaves the current screen up.
    if (observerScreenUp.lengthSq() < 1e-12) observerScreenUp.set(0, 1, 0).applyQuaternion(camera.quaternion)
    observerScreenUp.normalize()
    camera.up.copy(observerScreenUp)
    camera.lookAt(controls.target)
    container.dataset.observerRollDegrees = String(Math.round(roll * 180 / Math.PI))
    container.dataset.observerViewDirection = `${-observerViewBackward.x},${-observerViewBackward.y},${-observerViewBackward.z}`
    container.dataset.observerScreenUp = `${observerScreenUp.x},${observerScreenUp.y},${observerScreenUp.z}`
  }

  function applyObserverDirection(direction: Vector3): void {
    if (observerViewAnchorIndex === null) return
    const position = observerPosition.addVectors(pickable[observerViewAnchorIndex]!.position, observerStep)
    controls.target.copy(position)
    camera.position.copy(position).addScaledVector(direction, -OBSERVER_ORBIT_RADIUS_PC)
    camera.lookAt(position)
    controls.update()
    home = false
    invalidateProjection()
  }

  /** Keeps the current view direction, or faces a point from the object. */
  function placeObserverCamera(index: number, toward?: Vector3): void {
    if (toward) observerDirection.subVectors(toward, pickable[index]!.position)
    else observerDirection.subVectors(controls.target, camera.position)
    if (observerDirection.lengthSq() < 1e-18) observerDirection.copy(homeDirection).multiplyScalar(-1)
    else observerDirection.normalize()
    observerViewAnchorIndex = index
    applyObserverDirection(observerDirection)
  }

  /** The object observer view looks out from, hidden once the camera has arrived; -1 otherwise. */
  function hiddenObserverIndex(): number {
    return observerViewEnabled && !observerFlight ? observerViewAnchorIndex ?? -1 : -1
  }

  function finishObserverFlight(): void {
    observerFlight = null
    if (!observerViewEnabled) return
    updatePresentation()
    updateSolarSystemSky()
  }

  function syncObserverCamera(): void {
    if (!observerViewEnabled || observerViewAnchorIndex === null) return
    const position = observerPosition.addVectors(pickable[observerViewAnchorIndex]!.position, observerStep)
    observerDelta.subVectors(position, controls.target)
    camera.position.add(observerDelta)
    controls.target.copy(position)
    camera.lookAt(position)
    controls.update()
    invalidateProjection()
  }

  /** Points the cockpit along a world direction from the ship. */
  function applySpaceshipDirection(direction: Vector3): void {
    const { position } = spaceship!
    controls.target.copy(position)
    camera.position.copy(position).addScaledVector(direction, -OBSERVER_ORBIT_RADIUS_PC)
    camera.lookAt(position)
    updatingControls = true
    try {
      controls.update()
    } finally {
      updatingControls = false
    }
    invalidateProjection()
  }

  // The cockpit looks around like observer view; the keys move its anchor.
  function enterSpaceshipCockpit(): void {
    spaceshipCockpit = true
    configureObserverControls(true)
    setOrbitUp(worldUp)
    home = false
    focusTransition = null
    applySpaceshipDirection(spaceshipDirection.set(0, 0, -1).applyQuaternion(spaceship!.quaternion))
    updateSpaceshipModel()
  }

  function leaveSpaceshipCockpit(): void {
    spaceshipCockpit = false
    spaceshipFlying = false
    configureObserverControls(false)
    if (!spaceship) return
    // A parked ship holds still.
    spaceship.quaternion.copy(camera.quaternion)
    spaceship.velocity.set(0, 0, 0)
    spaceship.yawRate = 0
  }

  /** Leaving pulls the camera back behind and above the ship; boarding flies it back to the cockpit. */
  function startSpaceshipFlight(boarding: boolean): void {
    const ship = spaceship!
    const toPosition = boarding
      ? ship.position.clone().addScaledVector(spaceshipDirection.set(0, 0, -1).applyQuaternion(ship.quaternion), -OBSERVER_ORBIT_RADIUS_PC)
      : new Vector3(0.7, 0.4, 1).multiplyScalar(SPACESHIP_LENGTH_PC * 4).applyQuaternion(ship.quaternion).add(ship.position)
    const toQuaternion = boarding ? ship.quaternion.clone() : new Quaternion().setFromRotationMatrix(new Matrix4().lookAt(toPosition, ship.position, worldUp))
    focusTransition = null
    spaceshipFlight = { fromPosition: camera.position.clone(), toPosition, fromQuaternion: camera.quaternion.clone(), toQuaternion, started: performance.now(), boarding }
    if (reducedMotion.matches) finishSpaceshipFlight()
  }

  function finishSpaceshipFlight(): void {
    const { boarding, toPosition } = spaceshipFlight!
    spaceshipFlight = null
    if (boarding) enterSpaceshipCockpit()
    else applyFocusTarget(spaceship!.position, toPosition)
    captureFollowTarget()
  }

  /** Moves the cockpit one frame; returns whether it is still moving or turning. */
  function flySpaceship(elapsedMs: number): boolean {
    const ship = spaceship!
    ship.quaternion.copy(camera.quaternion)
    if (!spaceshipMoving(ship, spaceshipInput)) return false
    const yaw = stepSpaceship(ship, spaceshipInput, elapsedMs / 1000)
    applySpaceshipDirection(spaceshipDirection.subVectors(controls.target, camera.position).normalize().applyAxisAngle(worldUp, yaw))
    return spaceshipMoving(ship, spaceshipInput)
  }

  function updateSpaceshipModel(): void {
    if (spaceship && !spaceshipModel) {
      spaceshipModel = createSpaceshipModel()
      scene.add(spaceshipModel.group)
    }
    // The parked ship counts for the near plane, so close views of it are not clipped.
    depthPositions.length = stars.length
    if (spaceship && !spaceshipCockpit) depthPositions.push(spaceship.position)
    if (!spaceshipModel) return
    spaceshipModel.group.visible = spaceship !== null && !spaceshipCockpit
    if (!spaceship) return
    spaceshipModel.group.position.copy(spaceship.position)
    spaceshipModel.group.quaternion.copy(spaceship.quaternion)
  }

  function visibilityBasePosition(): Vector3 {
    return observerPoint() ?? pickable[visibilityBaseIndex]!.position
  }

  /** The ship's brightness choice also applies to a free point, which views the map like a ship; a close camera glares, unless it looks at a selected nebula. */
  const starGlareActive = () => observerPoint() !== null ? spaceshipBrightness === 'realistic'
    : closeGlare > 0 && !(visibilityBaseStar === nowhere && isNebula[selectedIndex])

  function syncStarGlare(): void {
    const glare = !starGlareActive() ? 0 : observerPoint() ? 1 : closeGlare
    starBrightCap.value = 1 - glare
    // The GPU's point size limit bounds the sprite; beyond it, the edge fade hides the cut.
    starMaxRadius.value = glare > 0 ? Math.min(STAR_GLARE_MAX_RADIUS_PX, maxPointSize / 2 / renderer.getPixelRatio()) : cappedStarMaxRadius
    if (glare === 0) {
      starExposure.value = 1
      milkyWay.setExposure(1)
    }
  }

  /**
   * Adapts to the brightest star ahead, fully within the view and fading out towards the side, by the light that reaches
   * the camera: a star rated from a distant visibility base, such as a selected star 1,000 ly away, is fainter at the
   * camera and dims neither the sky nor the other stars.
   */
  function updateStarExposure(): void {
    let brightest = 0
    if (adaptingStars.length) {
      camera.getWorldDirection(viewDirection)
      const halfDiagonal = Math.atan(Math.tan(camera.fov * Math.PI / 360) / camera.zoom * Math.hypot(1, camera.aspect))
      const viewEdge = Math.cos(halfDiagonal)
      for (const index of adaptingStars) {
        if (!coreEnabled[index]) continue
        const direction = adaptingDirection.subVectors(pickable[index]!.position, camera.position)
        const distance = direction.length()
        const cosine = distance > 0 ? viewDirection.dot(direction) / distance : 1
        const weight = Math.min(1, Math.max(0, cosine / viewEdge))
        // Ratings from a free point or the observer's place are already from the camera.
        const ratio = ratedDistances.getX(index) > 0 && distance > 0 ? ratedDistances.getX(index) / distance : 1
        brightest = Math.max(brightest, starFluxes.getX(index) * ratio * ratio * starZoomGain.value * weight)
      }
    }
    // The eye adapts as far as the cap has lifted, so approaching a star darkens the sky gradually.
    starExposure.value = starEyeExposure(brightest) ** (1 - starBrightCap.value)
    milkyWay.setExposure(starExposure.value)
  }

  /** Rates magnitudes from the ship's or free point's latest position, at most four times a second while it moves. */
  function syncObserverPoint(time: number): void {
    const point = observerPoint()
    if (!point) return
    const { x, y, z } = point
    if (x === spaceshipObserver.x_pc && -z === spaceshipObserver.y_pc && y === spaceshipObserver.z_pc) return
    if ((spaceshipFlying || point === visibilityPoint) && time - spaceshipObserverTime < 250) return
    spaceshipObserverTime = time
    spaceshipObserver.x_pc = x
    spaceshipObserver.y_pc = -z
    spaceshipObserver.z_pc = y
    // Same id, new position: recompute the magnitudes.
    rankedBaseId = ''
    updatePresentation()
  }

  /**
   * Each star's distance from the visibility base, kept until the base or the simulated positions change.
   * The base and stars sharing its place show their absolute magnitude, as from 10 pc.
   */
  const baseDistances = new Float64Array(stars.length)
  let baseDistancesFor: Star | null = null
  function closeBaseDistances(): Float64Array {
    if (baseDistancesFor === visibilityBaseStar) return baseDistances
    baseDistancesFor = visibilityBaseStar
    const base = pickable[visibilityBaseIndex]!.position
    for (let index = 0; index < stars.length; index++) {
      const distance = visibilityBaseStar === nowhere ? NOWHERE_DISTANCE_PC
        : (sharesBasePlace(index, visibilityBaseStar) ? 0 : pickable[index]!.position.distanceTo(base)) || 10
      if (distance === baseDistances[index]) continue
      baseDistances[index] = distance
      closeLightChanged[index] = 1
    }
    return baseDistances
  }

  /** Stars bright enough at the camera to adapt the eye. */
  function collectAdaptingStars(): void {
    adaptingStars.length = 0
    for (let index = 0; index < stars.length; index++) {
      if (starFluxes.getX(index) * (ratedDistances.getX(index) > 0 ? closeGains[index]! : 1) > STAR_ADAPTATION_FLUX) adaptingStars.push(index)
    }
  }

  /** Rates each star's close gain and the glare from the camera against the current visibility base. */
  function rateCloseGains(): void {
    closeGainsBase = visibilityBaseStar
    const distances = closeLightOff ? null : closeBaseDistances()
    let brightest = 1
    for (let index = 0; index < stars.length; index++) {
      const ratio = distances ? distances[index]! / pickable[index]!.position.distanceTo(camera.position) : 0
      const gain = ratio > 1 ? ratio * ratio : 1
      if (gain !== closeGains[index]) {
        closeGains[index] = gain
        closeLightChanged[index] = 1
        closeGainsStale = true
      }
      if (coreEnabled[index] && starFluxes.getX(index) > 0) brightest = Math.max(brightest, gain)
    }
    // Seen from nowhere, a star glares once the camera is within 10 pc, as beside the visibility base.
    if (visibilityBaseStar === nowhere) brightest = Math.max(1, brightest * (10 / NOWHERE_DISTANCE_PC) ** 2)
    const glare = Math.min(1, Math.log10(brightest) / 0.6)
    if (glare !== closeGlare) {
      closeGlare = glare
      syncStarGlare()
    }
  }

  /**
   * A star the orbiting camera is closer to than the visibility base brightens as seen from the camera, like from
   * the ship. The star shader follows the camera every frame, and so do glare and eye adaptation here, except in power
   * saving mode; magnitudes, labels and the magnitude limit catch up at most four times a second while the camera moves.
   */
  function syncCloseLight(time: number): void {
    // An extended object's center often holds its own star (Alniyat in Sh 2-9, Antares beside IC 4606), which looks
    // blinding from there. Observed from such an object, stars keep the bright cap; lifting it floods the view with glare.
    const off = observerPoint() !== null || observerViewEnabled || cameraIsShip() || (visibilityBaseStar !== nowhere && isExtended[visibilityBaseIndex] === 1)
    const switched = off !== closeLightOff
    const moved = switched || (!off && !camera.position.equals(closeLightPosition))
    if (moved && !switched && powerSavingMode && time - closeLightTime < 250) {
      // Power saving rates glare and eye adaptation with the magnitudes; a frame after the camera settles applies it.
      requestRender()
      return
    }
    if (moved) {
      closeLightOff = off
      closeLightPosition.copy(camera.position)
      rateCloseGains()
      // Switching close light on or off applies at once.
      if (switched) {
        closeGainsStale = true
        closeLightTime = -Infinity
      }
    }
    if (!closeGainsStale || time - closeLightTime < 250) {
      // updatePresentation() collects the adapting stars itself.
      if (moved) collectAdaptingStars()
      // A frame after the camera settles applies its final position.
      if (closeGainsStale) requestRender()
      return
    }
    closeLightTime = time
    updatePresentation(!switched)
  }

  function reportSpaceship(): void {
    const ship = spaceship!
    const selected = selectedIndex >= 0
    spaceshipTelemetry.speedPc = ship.velocity.length()
    spaceshipTelemetry.travelledPc = ship.travelledPc
    spaceshipTelemetry.orientation.copy(spaceshipCockpit ? camera.quaternion : ship.quaternion)
    spaceshipTelemetry.selectedDirection = selected ? selectedDirection.subVectors(pickable[selectedIndex]!.position, ship.position) : null
    spaceshipTelemetry.selectedDistancePc = selected ? selectedDirection.length() : null
    if (selected) selectedDirection.normalize()
    options.onSpaceship?.(spaceshipTelemetry)
  }

  function setSelectionGuidePoints(referencePosition: Vector3, selectedPosition: Vector3): void {
    const footX = selectedPosition.x
    const footY = referencePosition.y
    const footZ = selectedPosition.z
    selectionDistancePoints[0]!.copy(referencePosition)
    selectionDistancePoints[1]!.copy(selectedPosition)
    selectionPlanePoints[0]!.copy(referencePosition)
    selectionPlanePoints[1]!.set(footX, footY, footZ)
    selectionHeightPoints[0]!.set(footX, footY, footZ)
    selectionHeightPoints[1]!.copy(selectedPosition)
    const markerSize = 0.05
    selectionMarkerPoints[0]!.set(footX - markerSize, footY, footZ - markerSize)
    selectionMarkerPoints[1]!.set(footX + markerSize, footY, footZ - markerSize)
    selectionMarkerPoints[2]!.set(footX + markerSize, footY, footZ + markerSize)
    selectionMarkerPoints[3]!.set(footX - markerSize, footY, footZ + markerSize)
    selectionMarkerPoints[4]!.copy(selectionMarkerPoints[0]!)
  }

  function captureFollowTarget(preferred?: 'star' | 'distance'): void {
    if (observerViewEnabled || cameraIsShip() || !followSelection || selectedId === null) {
      delete container.dataset.followTarget
      return
    }
    const referencePosition = pickable[referenceIndex]!.position
    const selectedPosition = pickable[selectedIndex]!.position
    followCurrent.addVectors(referencePosition, selectedPosition).multiplyScalar(0.5)
    followTarget = selectedIndex === referenceIndex ? 'star' : preferred ?? (
      controls.target.distanceToSquared(selectedPosition) <= controls.target.distanceToSquared(followCurrent)
        ? 'star'
        : 'distance'
    )
    followAnchor.copy(followTarget === 'star' ? selectedPosition : followCurrent)
    container.dataset.followTarget = followTarget
  }

  function applySelectionFollow(): void {
    if (observerViewEnabled || cameraIsShip() || !followSelection || selectedId === null) return
    const selectedPosition = pickable[selectedIndex]!.position
    if (followTarget === 'star') followCurrent.copy(selectedPosition)
    else followCurrent.addVectors(pickable[referenceIndex]!.position, selectedPosition).multiplyScalar(0.5)
    followDelta.subVectors(followCurrent, followAnchor)
    camera.position.add(followDelta)
    controls.target.add(followDelta)
    followAnchor.copy(followCurrent)
    home = false
  }

  /** The selected distance is measured from the observed-from object in observer view, otherwise from the origin. */
  function distanceReferenceIndex(): number {
    return observerViewEnabled ? observerViewAnchorIndex ?? referenceIndex : referenceIndex
  }

  function updateSelectionLines(): void {
    updateLinePoints(selectionDistanceLine, selectionDistancePoints)
    updateLinePoints(selectionPlaneLine, selectionPlanePoints)
    updateLinePoints(selectionHeightLine, selectionHeightPoints)
    updateLinePoints(selectionFootMarker, selectionMarkerPoints)
  }

  /** Moves the origin to the camera once that is so far from it, for what it views at `viewDistance`, that rounding could show. */
  function updateRenderOrigin(viewDistance: number): void {
    if (camera.position.distanceTo(renderOrigin) <= Math.max(10, 100 * viewDistance)) return
    renderOrigin.copy(camera.position)
    for (const object of [starPoints, halos, rings, ...selectionLines]) object.position.copy(renderOrigin)
    updateStarPositions()
    updateSelectionLines()
    placeLightFront()
  }

  function updateSelectionGuides(updateDistanceText = false): void {
    if (selectedId === null) {
      if (updateDistanceText) options.onSelectedDistance?.(null)
      return
    }
    const measureIndex = distanceReferenceIndex()
    if (selectedIndex === measureIndex) {
      if (updateDistanceText) options.onSelectedDistance?.(0)
      return
    }
    const referencePosition = pickable[measureIndex]!.position
    const selectedPosition = pickable[selectedIndex]!.position
    setSelectionGuidePoints(referencePosition, selectedPosition)
    const distance = referencePosition.distanceTo(selectedPosition)
    const planeDistance = Math.hypot(selectedPosition.x - referencePosition.x, selectedPosition.z - referencePosition.z)
    const height = Math.abs(selectedPosition.y - referencePosition.y)
    if (!selectionGuidesShown) {
      if (updateDistanceText) options.onSelectedDistance?.(distance)
      return
    }
    updateSelectionLines()
    selectionDistanceLine.visible = distance > 1e-9
    selectionPlaneLine.visible = planeDistance > 1e-9
    selectionHeightLine.visible = selectionFootMarker.visible = height > 1e-9
    const label = selectionDistanceLabel!
    label.position.copy(referencePosition).lerp(selectedPosition, 0.5)
    if (!updateDistanceText) return
    label.measurement!.distancePc = distance
    label.text.textContent = formatDistance(distance, distanceUnit)
    label.width = 0
    label.height = 0
    options.onSelectedDistance?.(distance)
    ordinaryLayoutDirty = true
  }

  function updateGuidesVisible(): void {
    guides.visible = !observerViewEnabled && selectedIndex >= 0 && mapVisible[selectedIndex] === 1
  }

  function applySimulationYears(): void {
    simulationPending = false
    for (let index = 0; index < pickable.length; index++) {
      const position = pickable[index]!.position.copy(basePositions[index]!)
      const yearlyMotion = yearlyMotionVectors[index]
      if (yearlyMotion) position.addScaledVector(yearlyMotion, simulationYears)
    }
    if (galacticCenter) {
      galacticCenter.setYear(galacticCenterYear + simulationYears)
      for (const index of galacticCenterStars) {
        pickable[index]!.position.copy(pickable[galacticCenterIndex]!.position).add(galacticCenter.offset(stars[index]!.id)!)
      }
    }
    updateStarPositions()
    constellationFigures.setYears(simulationYears)
    baseDistancesFor = null
    if (neighborhood && updateNeighborhoodMembership()) updatePresentation()
    earthOrbitGroup.position.copy(pickable[sunIndex]!.position)
    oortCloud.sprite.position.copy(earthOrbitGroup.position)
    if (neighborhood) neighborhoodSphere.position.copy(pickable[neighborhood.index]!.position)
    placeLightFront()
    container.dataset.simulationYears = String(simulationYears)
    syncObserverCamera()
    applySelectionFollow()
    const time = performance.now()
    const updateDistanceText = !simulationPlaying || time - lastSelectionDistanceUpdate >= 250
    updateSelectionGuides(updateDistanceText)
    if (updateDistanceText) lastSelectionDistanceUpdate = time
    updateGuidesVisible()
    if (!simulationPlaying) ordinaryLayoutDirty = true
    invalidateProjection()
    requestRender()
  }

  // Blurred text shadows repaint every moving label; restore them on the settled frame.
  let labelsMoving = false
  function setLabelsMoving(moving: boolean): void {
    if (moving === labelsMoving) return
    labelsMoving = moving
    for (const layer of [labelLayer, axisLayer, skyGrid.layer, skyGrid.cardinalLayer, constellationFigures.layer]) layer.classList.toggle('is-moving', moving)
  }

  function invalidateViewport(): void {
    viewportDirty = true
    obstacleBoundsDirty = true
    ordinaryLayoutDirty = true
    invalidateProjection()
  }

  function createPooledStarLabel(): MapLabel {
    const label = makeLabel(new Vector3(), '', 'star-label')
    const ring = document.createElement('span')
    ring.className = 'selection-ring'
    label.anchor.prepend(ring)
    starLabelPool.push(label)
    return label
  }

  function bindStarLabel(label: MapLabel, index: number): void {
    const star = stars[index]!
    label.position = pickable[index]!.position
    setText(label.text, star.name)
    label.placement = undefined
    label.anchor.dataset.starId = star.id
    label.anchor.dataset.visibility = tiers[index]
    label.anchor.dataset.haloVisible = String(haloEnabled[index] === 1)
    label.anchor.dataset.coreVisible = String(coreEnabled[index] === 1)
    label.anchor.dataset.mapVisible = String(mapVisible[index] === 1)
    label.anchor.classList.remove('is-clipped')
    label.anchor.classList.toggle('is-selected', star.id === selectedId)
    label.anchor.style.setProperty('--star-color', starColorStyles[index]!)
    label.index = index
    label.width = starLabelWidths[index]!
    label.height = starLabelHeights[index]!
  }

  function syncStarLabels(nameIndices: ReadonlySet<number>, out: MapLabel[]): boolean {
    let changed = false
    for (const [index, label] of activeStarLabels) {
      if (nameIndices.has(index)) continue
      activeStarLabels.delete(index)
      // Spare names stay in the page: adding or removing one has the browser check every `:has()` rule, about 3 ms at once.
      setHidden(label.anchor, true)
      delete label.anchor.dataset.starId
      label.anchor.classList.remove('is-selected')
      freeStarLabels.push(label)
      changed = true
    }
    for (const index of nameIndices) {
      let label = activeStarLabels.get(index)
      if (!label) {
        label = freeStarLabels.pop() ?? createPooledStarLabel()
        activeStarLabels.set(index, label)
        bindStarLabel(label, index)
        changed = true
      } else {
        setData(label.anchor, 'visibility', tiers[index]!)
        setData(label.anchor, 'mapVisible', String(mapVisible[index] === 1))
        setData(label.anchor, 'haloVisible', String(haloEnabled[index] === 1))
        setData(label.anchor, 'coreVisible', String(coreEnabled[index] === 1))
        label.anchor.classList.toggle('is-selected', stars[index]!.id === selectedId)
      }
    }
    out.length = 0
    for (const label of activeStarLabels.values()) out.push(label)
    return changed
  }

  function invalidateLabelSizes(): void {
    labelSizesDirty = true
    ordinaryLayoutDirty = true
    skyGrid.invalidateLabelSizes()
    constellationFigures.invalidateLabelSizes()
    requestRender()
  }

  function invalidateStarLabelSize(index: number): void {
    starLabelWidths[index] = 0
    starLabelHeights[index] = 0
    const label = activeStarLabels.get(index)
    if (!label) return
    label.width = 0
    label.height = 0
  }

  // The catalog is static. Coalesce changes into a single frame, and only keep
  // scheduling frames while focus animation or OrbitControls damping is active.
  function requestRender(force = true): void {
    if (disposed || contextLost || document.hidden) return
    if (force) sceneDirty = true
    if (pendingFrame !== null) return
    pendingFrame = requestAnimationFrame(render)
  }

  function cancelRender(): void {
    if (pendingFrame !== null) cancelAnimationFrame(pendingFrame)
    pendingFrame = null
    sceneDirty = false
    milkyWayFading = false
    bandCrossfading = false
    nextRenderDeadline = 0
    lastRenderTime = 0
    previousRafTime = 0
  }

  function resetCadenceSamples(): void {
    refreshSamples = []
    refreshSamplesRemaining = REFRESH_SAMPLE_COUNT
    measuredRefreshRate = null
    previousRafTime = 0
    nextRenderDeadline = 0
  }

  let presentationHeld = false
  let presentationPending: 'close light' | 'everything' | null = null

  /** Runs the update with presentation changes held, then applies them in a single pass. */
  function holdPresentation(update: () => void): void {
    if (presentationHeld) return update()
    presentationHeld = true
    try {
      update()
    } finally {
      presentationHeld = false
      if (presentationPending) {
        const closeLightOnly = presentationPending === 'close light'
        presentationPending = null
        updatePresentation(closeLightOnly)
      }
    }
  }

  /** Applies everything that decides which objects show and how. With `closeLightOnly`, nothing but the light of stars near the camera changed. */
  function updatePresentation(closeLightOnly = false): void {
    if (presentationHeld) {
      presentationPending = closeLightOnly ? presentationPending ?? 'close light' : 'everything'
      return
    }
    ordinaryLayoutDirty = true
    // Gains rated against the previous base would light a newly selected far base as if the camera were beside it.
    if (closeGainsBase !== visibilityBaseStar) rateCloseGains()
    const visibilityBase = observerPoint() ? spaceshipObserver : visibilityBaseStar
    const baseChanged = closeGainsStale || rankedBaseId !== visibilityBase.id
    closeGainsStale = false
    const rankingOutdated = rankedBaseId !== visibilityBase.id || rankedSelection !== selectedId || rankedGalaxiesFirst !== galaxyLabelsFirst
    // Stars whose light stayed the same then keep their values and their order.
    const partial = closeLightOnly && !rankingOutdated
    if (!partial) {
      componentVisible = mapComponentVisibility(stars, selectedId, closeCompanions)
      componentVisible[referenceIndex] = 1
    }
    if (baseChanged) {
      stars.forEach((star, index) => {
        if (partial && !closeLightChanged[index]) return
        const dx = star.x_pc - visibilityBase.x_pc
        const dy = star.y_pc - visibilityBase.y_pc
        const dz = star.z_pc - visibilityBase.z_pc
        const distancePc = visibilityBase === nowhere ? NOWHERE_DISTANCE_PC : Math.sqrt(dx * dx + dy * dy + dz * dz)
        // A shared-position component has no usable viewing distance. Its
        // intrinsic display magnitude also keeps its name in the label budget.
        apparentMagnitudes[index] = (distancePc === 0 || sharesBasePlace(index, visibilityBase)
          ? bandMagnitudes[index]!
          : apparentVisualMagnitude(bandMagnitudes[index]!, distancePc)) ?? Infinity
        if (visibilityBase === visibilityBaseStar && closeGains[index]! > 1) apparentMagnitudes[index] -= 2.5 * Math.log10(closeGains[index]!)
      })
    }
    if (baseChanged || rankingOutdated) {
      for (let index = 0; index < stars.length; index++) {
        // Extended objects have no point magnitude, so stars fill the budget before them.
        labelPriorities[index] = index === selectedIndex ? 0 : galaxyLabelsFirst && isGalaxy[index] ? 0.5 : isMolecularCloud[index] ? 3
          : isNebula[index] || isBubble[index] || isGalaxy[index] || isCluster[index] ? 2 : 1
      }
      // Magnitudes change only with the base, which reranks, so apparentMagnitudes stays in step with the order.
      if (partial) resortChanged(rankedOrder, closeLightChanged, compareLabelRanks)
      else rankedOrder.sort(compareLabelRanks)
      for (let rank = 0; rank < rankedOrder.length; rank++) labelRanks[rankedOrder[rank]!] = rank
      rankedBaseId = visibilityBase.id
      rankedSelection = selectedId
      rankedGalaxiesFirst = galaxyLabelsFirst
    }
    const observerIndex = hiddenObserverIndex()
    const distances = closeLightOff ? null : closeBaseDistances()
    stars.forEach((star, index) => {
      if (partial && !closeLightChanged[index]) return
      // A boosted band shows each of its sources wherever the visibility base is: never below the magnitude limit and
      // no fainter than a clear star; brighter sources keep their own brightness.
      const boosted = wavelengthBoost && wavelengthBand !== 'visible' && bandShown[index] === 1 && Number.isFinite(apparentMagnitudes[index]!)
      const magnitude = boosted ? Math.min(apparentMagnitudes[index]!, BAND_BOOST_MAGNITUDE) : apparentMagnitudes[index]!
      const visibilityTier = sharesBasePlace(index, visibilityBase) ? 'base'
        : mapVisibilityTier(star, visibilityBase, selectedId, stars[referenceIndex]!.id, magnitude, starPaints ? MAX_MAGNITUDE_LIMIT : magnitudeLimit)
      const glows = selectionGlows[index] === 1
      const tier = (boosted || glows && !hideFainterObjects) && visibilityTier === 'background' ? 'eligible' : visibilityTier
      const pinned = originAlwaysVisible && index === referenceIndex
      const visible = pinned || isObjectMapVisible(
        star,
        visibleKeys,
        selectedId,
        visibilityBase.id,
        referenceDistancesLy[index]!,
        objectDistanceLimitLy,
        milkyWayVisible,
      ) && neighborhoodInside[index] === 1 && (!objectPredicate || objectPredicate(star, referenceDistancesLy[index]! / LIGHT_YEARS_PER_PARSEC))
        // Objects dark in the band leave the map, except the selection and the origin.
        && (bandShown[index] === 1 || index === selectedIndex || index === referenceIndex)
      tiers[index] = tier
      // Compact objects have no meaningful visual magnitude, so hiding fainter objects keeps them, as it keeps ringed objects.
      mapVisible[index] = visible && (pinned || !(hideFainterObjects && !starPaints && tier === 'background' && !isCompactObject(star) && !ringPredicate?.(star))) ? 1 : 0
      // Painted magnitudes size every object, independent of distance.
      const paintedMagnitude = paintAt(index)?.magnitude
      // A star is not seen in its own sky, so from afar the visibility base never shines with its absolute magnitude,
      // which would make Canopus blinding and Sirius dimmer than from Earth (and giants far brighter still in the
      // near infrared). With the selection glow, it takes that; otherwise it looks as seen from the origin.
      const farBase = tier === 'base' && paintedMagnitude === undefined && closeGains[index] === 1
      const originDistancePc = referenceDistancesLy[index]! / LIGHT_YEARS_PER_PARSEC
      const lightMagnitude = paintedMagnitude !== undefined ? paintedMagnitude : !farBase ? magnitude
        : !glows && originDistancePc > 0 ? apparentVisualMagnitude(bandMagnitudes[index]!, originDistancePc) ?? Infinity
          : bandMagnitudes[index]!
      // Painted sizes encode data, so the brightness preference leaves them alone.
      const haloMagnitude = paintedMagnitude === undefined ? displayMagnitude(lightMagnitude, star, starBrightness) : lightMagnitude
      const background = tier === 'background' && paintedMagnitude === undefined
      isFaintPoint[index] = paintedMagnitude === undefined && isDimMainStar[index] && (background || magnitude > FAINT_RING_MAGNITUDE) ? 1 : 0
      const haloEmphasis = starHaloEmphasis(haloMagnitude)
      const diameter = starApparentDiameter(haloMagnitude)
      setAttributeValue(coreDiameters, index, background ? 3 : diameter)
      // Up close, the camera sees the base like any other star.
      const ownLight = !background && !(farBase && (glows || originDistancePc === 0))
      // Light rated from the base leaves the close gain to the shader, which follows the camera every frame.
      const rated = !closeLightOff && visibilityBase === visibilityBaseStar && paintedMagnitude === undefined && !farBase
        && magnitude === apparentMagnitudes[index]
      const flux = ownLight && haloMagnitude !== null && Number.isFinite(haloMagnitude) ? 10 ** (-0.4 * haloMagnitude) : 0
      setAttributeValue(starFluxes, index, rated ? flux / closeGains[index]! : flux)
      setAttributeValue(ratedDistances, index, rated ? distances![index]! : 0)
      setAttributeValue(coreEmphases, index, haloEmphasis)
      setAttributeValue(selectionEmphases, index, selectionGlows[index]!)
      setAttributeValue(haloOpacities, index, background ? 0 : starHaloOpacity(haloMagnitude, glows))
      setAttributeValue(haloDiameters, index, starHaloDiameter(haloMagnitude, diameter))
    })
    let clusterLight = 0
    for (let index = 0; index < stars.length; index++) {
      if (mapVisible[index] && ratedDistances.getX(index) > 0) clusterLight += starClusterLight(starFluxes.getX(index), distances![index]!)
    }
    clusterCrowd.value = starClusterCrowd(clusterLight)
    // The selected object, the origin and ringed objects always stay drawn, even inside a
    // collapsed blob or the faded catalog.
    const faintShown = faintBlobs.map(() => false)
    let faintHiddenCount = 0
    stars.forEach((star, index) => {
      const kept = mapVisible[index] === 1 && !selectionGlows[index] && index !== referenceIndex && !ringPredicate?.(star)
      const blob = faintBlobOf[index]!
      const faded = kept && catalogLod === 'gone' && !isGalaxy[index]
      if (kept && blob >= 0 && !faded) faintShown[blob] = true
      faintHidden[index] = faded || (kept && blob >= 0 && faintClouds.collapsed(blob)) ? 1 : 0
      faintHiddenCount += faintHidden[index]!
    })
    faintClouds.setShown(faintShown)
    setData(labelLayer, 'faintCloudHiddenCount', String(faintHiddenCount))
    const shown = (index: number) => mapVisible[index] === 1 && !faintHidden[index] && index !== observerIndex
    if (nebulaLayer) {
      nebulaLayer.setVisible(nebulaIndices.map(shown))
      labelLayer.dataset.nebulaPuffCount = String(nebulaLayer.puffCount())
    }
    if (molecularCloudLayer) {
      const visible = molecularCloudIndices.map(shown)
      molecularCloudLayer.setVisible(visible)
      labelLayer.dataset.molecularCloudCount = String(visible.filter(Boolean).length)
    }
    galacticCenter?.setVisible(shown(galacticCenterIndex), new Set(galacticCenterStars.filter(shown).map((index) => stars[index]!.id)))
    clusterLayer?.setVisible(clusterIndices.map(shown))
    if (bubbleLayer) {
      const bubbleVisibility = bubbleIndices.map(shown)
      bubbleLayer.setVisible(bubbleVisibility)
      labelLayer.dataset.bubbleVisibleCount = String(bubbleVisibility.filter(Boolean).length)
    }
    collectAdaptingStars()
    if (starStyle === 'realistic') {
      const compareBrightness = (first: number, second: number) => coreDrawBrightness[first]! - coreDrawBrightness[second]! || first - second
      for (let index = 0; index < stars.length; index++) {
        coreDrawBrightness[index] = selectionGlows[index] ? Infinity
          : starFluxes.getX(index) * (ratedDistances.getX(index) > 0 ? closeGains[index]! : 1)
      }
      if (partial) resortChanged(coreDrawOrder, closeLightChanged, compareBrightness)
      else coreDrawOrder.sort(compareBrightness)
      coreOrderDirty = true
    }
    closeLightChanged.fill(0)
    updatePointVisibility()
    updateEarthOrbitVisibility()
    updateGuidesVisible()
    rankedNameGroups = []
    for (const index of rankedOrder) {
      if (index === observerIndex || !componentVisible[index] || !mapVisible[index] || faintHidden[index] || tiers[index] === 'background') continue
      const priority = labelPriorities[index]!
      if (catalogLod !== 'full' && !isGalaxy[index] && priority !== 0) continue
      const magnitude = apparentMagnitudes[index]!
      const group = rankedNameGroups.at(-1)
      if (!group || priority !== group.priority || magnitude !== group.magnitude) {
        rankedNameGroups.push({ priority, magnitude, indices: [index] })
      } else group.indices.push(index)
    }
    invalidateProjection()
  }

  function updateStarColors(): void {
    stars.forEach((star, index) => {
      const painted = paintAt(index)?.color ?? bandColors[index]
      const color = painted ?? starDisplayColor(star, starColorMode)
      starColors[index] = color
      starColorStyles[index] = color.getStyle()
      starColorAttribute.setXYZ(index, color.r, color.g, color.b)
      // Painted and band colors are exact; the temperature-based white core would tint them.
      coreWhiteStrengths.setX(index, painted ? 0 : starCoreWhiteStrength(star))
    })
    starColorAttribute.needsUpdate = true
    coreWhiteStrengths.needsUpdate = true
    for (const [index, label] of activeStarLabels) label.anchor.style.setProperty('--star-color', starColorStyles[index]!)
  }

  function updatePointVisibility(): void {
    const observerIndex = hiddenObserverIndex()
    for (let index = 0; index < stars.length; index++) {
      nextCoreEnabled[index] = componentVisible[index] && mapVisible[index] && !faintHidden[index] && index !== observerIndex
        && !isExtended[index] && !isGalacticCenterDrawn[index] ? 1 : 0
      nextHaloEnabled[index] = starStyle === 'exaggerated' && nextCoreEnabled[index] && (tiers[index] !== 'background' || paintAt(index)?.magnitude !== undefined) ? 1 : 0
    }
    // Keep the index buffers on the GPU until drawable membership changes.
    if (!pointVisibilityInitialized || coreOrderDirty || nextCoreEnabled.some((enabled, index) => enabled !== coreEnabled[index])) {
      coreEnabled.set(nextCoreEnabled)
      coreOrderDirty = false
      let count = 0
      for (const index of coreDrawOrder) {
        if (coreEnabled[index]) coreIndices.setX(count++, index)
      }
      coreIndices.needsUpdate = true
      starGeometry.setDrawRange(0, count)
      setData(labelLayer, 'coreCount', String(count))
    }
    if (!pointVisibilityInitialized || nextHaloEnabled.some((enabled, index) => enabled !== haloEnabled[index])) {
      haloEnabled.set(nextHaloEnabled)
      let count = 0
      for (let index = 0; index < stars.length; index++) {
        if (haloEnabled[index]) haloIndices.setX(count++, index)
      }
      haloIndices.needsUpdate = true
      haloGeometry.setDrawRange(0, count)
      setData(labelLayer, 'haloCount', String(count))
    }
    pointVisibilityInitialized = true
  }

  function updateRingsShown(): void {
    rings.visible = faintHighlight || (objectHighlight && objectPredicate !== null) || ringPredicate !== null
  }

  /** Rings the drawn objects the predicate keeps, the faint ones, a top list's or any of these, skipping the selection's own ring and every shown futuristic name. */
  function updateRings(): void {
    const observerIndex = hiddenObserverIndex()
    const predicateRings = objectHighlight && objectPredicate !== null
    for (let index = 0; index < stars.length; index++) {
      // The origin stays drawn even where the predicate rejects it.
      const ringed = predicateRings && (index !== referenceIndex || objectPredicate!(stars[index]!, 0))
        || faintHighlight && isFaintPoint[index] === 1 && coreEnabled[index] === 1
        || ringPredicate !== null && ringPredicate(stars[index]!)
      nextRingEnabled[index] = ringed && componentVisible[index] && mapVisible[index] && !faintHidden[index] && index !== observerIndex && index !== selectedIndex ? 1 : 0
    }
    if (futuristicLabels) {
      for (const [index, label] of activeStarLabels) if (!isHidden(label.anchor) && !isHidden(label.text)) nextRingEnabled[index] = 0
    }
    if (nextRingEnabled.every((enabled, index) => enabled === ringEnabled[index])) return
    ringEnabled.set(nextRingEnabled)
    let count = 0
    for (let index = 0; index < stars.length; index++) {
      if (ringEnabled[index]) ringIndices.setX(count++, index)
    }
    ringIndices.needsUpdate = true
    ringGeometry.setDrawRange(0, count)
    setData(labelLayer, 'ringCount', String(count))
  }

  /** The selection's distance label; updateSelectionGuides() fills in its text. */
  function makeMeasurement(position: Vector3): MapLabel {
    const label = makeLabel(position, '', 'dimension-label distance-label')
    label.measurement = { distancePc: 0 }
    label.anchor.style.zIndex = '0'
    // Keep DOM sizing/collision bounds; the visible text uses the scene's depth buffer.
    label.text.style.opacity = '0'
    return label
  }

  function applyFocusTarget(target: Vector3, position: Vector3): void {
    controls.enableDamping = false
    controls.target.copy(target)
    camera.position.copy(position)
    updatingControls = true
    try {
      controls.update()
    } finally {
      updatingControls = false
    }
    controls.target.copy(target)
    camera.position.copy(position)
    camera.lookAt(target)
    camera.updateMatrixWorld()
    controls.enableDamping = !reducedMotion.matches
    invalidateProjection()
  }

  function shownOnMap(index: number, observerIndex: number): boolean {
    return index !== observerIndex && !!mapVisible[index] && !!componentVisible[index] && !faintHidden[index]
  }

  /** Callers outside the frame must update the camera's matrices first; the frame already has. */
  function refreshProjectionCache(): void {
    if (viewportDirty || !projectionViewport) {
      // A plain copy: each read of a DOMRect calls into the browser, and every object reads several.
      const { left, top, right, bottom, width, height } = canvas.getBoundingClientRect()
      projectionViewport = { left, top, right, bottom, width, height }
      viewportDirty = false
    }
    const viewport = projectionViewport
    projectedPickables.length = 0
    projectionGridDirty = true
    viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    const observerIndex = hiddenObserverIndex()
    for (const projected of projections) {
      projected.visible = false
      projected.motionVisible = false
      projected.motionScale = 0
      projected.motionDepthScale = 0
      const index = projected.index
      // Objects inside a collapsed cloud are neither picked nor given motion arrows.
      if (!shownOnMap(index, observerIndex)) continue
      const position = pickable[index]!.position
      if (!projectWorldPointInto(position, viewProjection, viewport, clipPoint, projected)) continue
      projected.visible = true
      // Draw the default representative and any explicitly selected companion.
      if (coreEnabled[index] || isExtended[index] || isGalacticCenterDrawn[index]) projectedPickables.push(projected)
      if (!motionArrowsVisible) continue
      const motion = motions[index]
      if (!motion || tiers[index] === 'background') continue
      projectMotionDirectionInto(position, motion.velocity, camera, viewport, clipPoint, viewPoint, viewVelocity, clipTangent, projected)
    }
    projectionDirty = false
  }

  function updateMotionArrows(): void {
    if (!motionArrowsVisible) {
      arrowCount = 0
      arrowGeometry.instanceCount = 0
      arrows.visible = false
      return
    }
    if (projectionDirty) refreshProjectionCache()
    const viewport = projectionViewport!
    const placements = arrowPlacements.array as Float32Array
    const shapes = arrowShapes.array as Float32Array
    const colors = arrowColors.array as Float32Array
    arrowCount = 0
    for (const projected of projectedPickables) {
      if (!projected.motionVisible) continue
      const index = projected.index
      const projectedDistance = yearlyMotionDistances[index]! * motionYears * projected.motionScale
      const length = projectedDistance - MOTION_ARROW_TAIL_OFFSET_PX
      if (length <= 0) continue
      const arrow = motionArrowGeometryInto(projected.x, projected.y, projected.motionX, projected.motionY, length, arrowScratch)
      const slot = arrowCount++
      placements[slot * 4] = arrow.tailX - viewport.left
      placements[slot * 4 + 1] = arrow.tailY - viewport.top
      placements[slot * 4 + 2] = projected.motionX
      placements[slot * 4 + 3] = projected.motionY
      shapes[slot * 2] = length
      shapes[slot * 2 + 1] = motions[index]!.mode === 'transverse' ? 1 : 0
      const color = starColors[index]!
      colors[slot * 4] = color.r
      colors[slot * 4 + 1] = color.g
      colors[slot * 4 + 2] = color.b
      colors[slot * 4 + 3] = index === selectedIndex ? 1 : 0.5
      arrowStarIndices[slot] = index
      // Long physical vectors may cross most of the map. Preserve the former
      // speed-scaled and foreshortened label-clearance reach so their bounding
      // boxes do not hide names far from the star or flood the spatial grid.
      const oldScreenLength = Math.max(12, Math.min(40, motions[index]!.velocity.length() / 10)) * projected.motionDepthScale
      const obstacleArrow = length <= oldScreenLength ? arrow : motionArrowGeometryInto(
        projected.x, projected.y, projected.motionX, projected.motionY, oldScreenLength, arrowObstacleScratch,
      )
      const obstacle = arrowObstacles[slot]!
      obstacle.depth = projected.depth
      obstacle.bounds.left = obstacleArrow.left
      obstacle.bounds.top = obstacleArrow.top
      obstacle.bounds.right = obstacleArrow.right
      obstacle.bounds.bottom = obstacleArrow.bottom
    }
    arrowOrigin.left = viewport.left
    arrowOrigin.top = viewport.top
    arrowGeometry.instanceCount = arrowCount
    if (arrowCount > 0) {
      // Upload only the live instances instead of the full catalog-sized buffers.
      for (const [attribute, size] of [[arrowPlacements, 4], [arrowShapes, 2], [arrowColors, 4]] as const) {
        attribute.clearUpdateRanges()
        attribute.addUpdateRange(0, arrowCount * size)
        attribute.needsUpdate = true
      }
    }
    arrowUniforms.viewportSize.value.set(viewport.width, viewport.height)
    arrows.visible = arrowCount > 0
  }

  Object.defineProperty(labelLayer, 'motionArrowSnapshot', {
    configurable: true,
    value: (): MotionArrowSnapshot[] => {
      const placements = arrowPlacements.array
      const shapes = arrowShapes.array
      const colors = arrowColors.array
      return Array.from({ length: arrowCount }, (_, slot) => {
        const index = arrowStarIndices[slot]!
        const tailX = placements[slot * 4]! + arrowOrigin.left
        const tailY = placements[slot * 4 + 1]! + arrowOrigin.top
        const directionX = placements[slot * 4 + 2]!
        const directionY = placements[slot * 4 + 3]!
        const length = shapes[slot * 2]!
        return {
          id: stars[index]!.id,
          mode: motions[index]!.mode,
          selected: index === selectedIndex,
          opacity: colors[slot * 4 + 3]!,
          color: starColorStyles[index]!,
          projectedDistance: length + MOTION_ARROW_TAIL_OFFSET_PX,
          length,
          x: tailX - directionX * STAR_DIAMETER_PX / 2,
          y: tailY - directionY * STAR_DIAMETER_PX / 2,
          tailX,
          tailY,
          tipX: tailX + directionX * length,
          tipY: tailY + directionY * length,
        }
      })
    },
  })

  // Placement tests are created once; updateLabels() sets their inputs before each name, so no closures per name.
  let selectedPlacementClipped = false
  function selectedPlacementBlocked(candidate: LabelRect): boolean {
    for (const obstacle of selectedLabelObstacles) if (overlaps(candidate, obstacle)) return true
    if (selectedPlacementClipped) for (const obstacle of obstacleBounds) if (overlaps(candidate, obstacle.bounds)) return true
    return false
  }
  let placementRect: LabelRect = { left: 0, top: 0, right: 0, bottom: 0 }
  let placementGap = 0
  let placementDepth = 0
  let placementCoverableMagnitude = 0
  const placementOverlaps = (obstacle: LabelRect) => overlaps(placementRect, obstacle, placementGap)
  // A name may cover much fainter dots, so a bright star in a dense field still gets one.
  const placementCovers = (obstacle: { depth: number; magnitude: number; bounds: LabelRect }) =>
    obstacle.depth <= placementDepth && obstacle.magnitude < placementCoverableMagnitude && overlaps(placementRect, obstacle.bounds, placementGap)
  function ordinaryPlacementBlocked(rectangle: LabelRect, gap: number): boolean {
    const viewport = projectionViewport!
    if (rectangle.left < viewport.left + 12 || rectangle.right > viewport.right - 12 ||
      rectangle.top < viewport.top + 12 || rectangle.bottom > viewport.bottom - 12) return true
    placementRect = rectangle
    placementGap = gap
    return blocked.queryAny(rectangle, placementOverlaps) || starObstacles.queryAny(rectangle, placementCovers)
  }

  /** Returns whether ordinary names were laid out (and reserved in `blocked`) this frame. */
  function updateLabels(time: number): boolean {
    if (projectionDirty) refreshProjectionCache()
    const viewport = projectionViewport!
    const selectedLabelVisible = selectedIndex >= 0 && selectedIndex !== hiddenObserverIndex()
    // A ship's label setting replaces the name budget: none, only the selection, or the usual limit.
    const nameLimit = spaceshipLabels === 'all' ? labelLimit : 0
    const namesShown = spaceshipLabels === 'all' ? labelLimit > 0 : spaceshipLabels === 'selected'
    const ordinaryBudget = Math.max(0, nameLimit - (selectedLabelVisible && nameLimit > 0 ? 1 : 0))
    const motionActive = controlsInteracting || controlsSettling || focusTransition !== null || observerZoomTransition !== null || viewCenterTransition !== null || simulationPlaying
      || spaceshipFlight !== null || spaceshipFlying || observerFlight !== null
    // Membership follows the same 30 Hz cadence as ordinary placement while moving.
    const budgetStale = ordinaryGroupSource !== rankedNameGroups || budgetSelectedIndex !== selectedIndex ||
      budgetLimit !== ordinaryBudget || ordinaryLayoutDirty || labelSizesDirty || obstacleBoundsDirty
    let labelsChanged = false
    if (shouldRunOrdinaryLabelLayout(time, lastOrdinaryLayoutTime, motionActive, budgetStale)) {
      if (ordinaryGroupSource !== rankedNameGroups) {
        ordinaryGroupSource = rankedNameGroups
        ordinaryGroups.length = 0
        for (const group of rankedNameGroups) {
          const indices = group.indices.filter((index) => index !== selectedIndex)
          if (indices.length > 0) ordinaryGroups.push({ indices })
        }
      }
      budgetSelectedIndex = selectedIndex
      budgetLimit = ordinaryBudget
      budgetedNameIndices.clear()
      ordinaryNameIndices.clear()
      for (const index of budgetVisibleLabelIndices(ordinaryGroups, projections, ordinaryBudget)) {
        ordinaryNameIndices.add(index)
        budgetedNameIndices.add(index)
      }
      if (selectedLabelVisible) budgetedNameIndices.add(selectedIndex)
      labelsChanged = syncStarLabels(budgetedNameIndices, starLabels)
    }
    let labelSizesChanged = false
    if (labelSizesDirty) {
      for (const label of [...axisLabels, ...starLabelPool]) {
        label.width = 0
        label.height = 0
      }
      if (selectionDistanceLabel) selectionDistanceLabel.width = selectionDistanceLabel.height = 0
      starLabelWidths.fill(0)
      starLabelHeights.fill(0)
      labelSizesDirty = false
      labelSizesChanged = true
    }
    labelsToMeasure.length = 0
    for (const label of axisLabels) if (label.width === 0 || label.height === 0) labelsToMeasure.push(label)
    if (selectionDistanceLabel && (selectionDistanceLabel.width === 0 || selectionDistanceLabel.height === 0)) labelsToMeasure.push(selectionDistanceLabel)
    // Every active star label is budgeted; a zero limit keeps only a visible selected anchor.
    if (namesShown) {
      for (const label of starLabels) if (label.width === 0 || label.height === 0) labelsToMeasure.push(label)
    }
    if (labelsToMeasure.length > 0) {
      for (const label of labelsToMeasure) {
        setHidden(label.anchor, false)
        setHidden(label.text, false)
      }
      for (const label of labelsToMeasure) {
        label.width = label.text.offsetWidth
        label.height = label.text.offsetHeight
        if (label.measurement) distanceLabel.updateTexture(label.text, label.width, label.height)
        if (label.index === undefined) continue
        starLabelWidths[label.index] = label.width
        starLabelHeights[label.index] = label.height
      }
      labelSizesChanged = true
    }
    const obstacleBoundsChanged = obstacleBoundsDirty
    if (obstacleBoundsDirty) {
      obstacleBounds = sceneObstacleElements
        .filter((element) => !element.hidden)
        .map((element) => ({
          element,
          // While the selected object card folds, only its header is sure to stay.
          bounds: ((element.matches('.is-folding') && element.querySelector('#object-card-header')) || element).getBoundingClientRect(),
          blocksSelected: element.matches('.selected-object, .scene-toolbar, .time-controls, .spaceship-card, .spaceship-hud, .control-dock *, .scene-legend, .visibility-observer'),
        }))
      // Cards are translucent, so the text along the bottom hides while one covers it.
      const cards = obstacleBounds.filter(({ element }) => element.matches('.selected-object, .dock-card, .tip-tile, .spaceship-hud'))
      for (const { element, bounds } of obstacleBounds) {
        if (element.matches('.scene-legend, .visibility-observer')) element.classList.toggle('is-covered', cards.some((card) => overlaps(bounds, card.bounds)))
      }
      obstacleBoundsDirty = false
    }
    const obstacles = obstacleBounds
    const layoutOrdinaryLabels = shouldRunOrdinaryLabelLayout(
      time,
      lastOrdinaryLayoutTime,
      motionActive,
      ordinaryLayoutDirty || labelsChanged || labelSizesChanged || obstacleBoundsChanged ||
        !sameIndexSet(ordinaryNameIndices, committedOrdinaryNameIndices),
    )
    blocked.clear()
    for (const obstacle of obstacles) blocked.insert(obstacle.bounds, obstacle.bounds)
    // The planets and the Moon are named before any star, and star names keep clear of them.
    if (solarSystemSky.group.visible) {
      solarSystemSky.group.position.copy(pickable[sunIndex]!.position)
      for (const bounds of solarSystemSky.updateView(camera, viewProjection, viewport, renderHeight, renderer.getPixelRatio())) blocked.insert(bounds, bounds)
    }
    // Constellation names follow them, and star names keep clear of these too.
    for (const bounds of constellationFigures.updateLabels(camera, viewport, (bounds) => blocked.queryAny(bounds, (other) => overlaps(bounds, other)), layoutOrdinaryLabels)) blocked.insert(bounds, bounds)
    const measurementStart = projections[referenceIndex]!
    const measurementEnd = selectedIndex >= 0 ? projections[selectedIndex]! : undefined
    const measurementVisible = measurementStart.visible && measurementEnd?.visible === true
    const measurementCenterX = measurementVisible ? (measurementStart.x + measurementEnd!.x) / 2 : 0
    const measurementCenterY = measurementVisible ? (measurementStart.y + measurementEnd!.y) / 2 : 0
    // Perspective-correct depth at the screen midpoint of the projected segment.
    const measurementDepth = measurementVisible
      ? 2 / (1 / measurementStart.depth + 1 / measurementEnd!.depth) : 0
    distanceLabel.mesh.visible = false
    measurementClear = measurementVisible && !!selectionDistanceLabel && pathClearsLabel(
      measurementEnd!.x - measurementStart.x, measurementEnd!.y - measurementStart.y, selectionDistanceLabel.width, selectionDistanceLabel.height, measurementClear,
    )
    const measurementPlacement = measurementClear && selectionDistanceLabel ? centeredForegroundLabelBounds(
      { x: measurementCenterX, y: measurementCenterY }, selectionDistanceLabel.width, selectionDistanceLabel.height, viewport,
    ) : null
    selectedLabelObstacles.length = 0
    for (const obstacle of obstacles) {
      if (obstacle.blocksSelected) selectedLabelObstacles.push(obstacle.bounds)
    }
    for (const label of axisLabels) {
      const visible = grid.visible && projectWorldPointInto(label.position, viewProjection, viewport, axisClip, axisProjection)
      setHidden(label.anchor, !visible)
      if (!visible) continue
      const projected = axisProjection
      setTransform(label.anchor, `translate(${projected.x - viewport.left}px, ${projected.y - viewport.top}px)`)
      const { width, height } = label
      setTransform(label.text, `translate(18px, ${-height / 2}px)`)
      const rectangle = { left: projected.x + 18, right: projected.x + 18 + width, top: projected.y - height / 2, bottom: projected.y + height / 2 }
      setHidden(label.text, rectangle.left < viewport.left + 12 || rectangle.right > viewport.right - 12 ||
        rectangle.top < viewport.top + 12 || rectangle.bottom > viewport.bottom - 12 ||
        blocked.queryAny(rectangle, (obstacle) => overlaps(rectangle, obstacle)))
    }
    // Star/arrow obstacles only constrain ordinary names, so skip them on throttled frames.
    if (layoutOrdinaryLabels) {
      starObstacles.clear()
      // Most stars lie behind every named one or are too faint to keep any name away; see placementCovers.
      let farthest = -Infinity, faintest = -Infinity
      if (namesShown) for (const { index } of starLabels) {
        if (index === undefined || index === selectedIndex || !projections[index]!.visible) continue
        farthest = Math.max(farthest, projections[index]!.depth)
        faintest = Math.max(faintest, apparentMagnitudes[index]! + LABEL_COVERS_FAINTER_MAG)
      }
      const radius = STAR_DIAMETER_PX / 2
      for (const projected of projectedPickables) {
        const magnitude = apparentMagnitudes[projected.index]!
        if (projected.depth > farthest || magnitude >= faintest || isExtended[projected.index] || tiers[projected.index] === 'background') continue
        const obstacle = starObstacleEntries[projected.index]!
        obstacle.depth = projected.depth
        obstacle.magnitude = magnitude
        obstacle.bounds.left = projected.x - radius
        obstacle.bounds.right = projected.x + radius
        obstacle.bounds.top = projected.y - radius
        obstacle.bounds.bottom = projected.y + radius
        starObstacles.insert(obstacle.bounds, obstacle)
      }
      for (let slot = 0; slot < arrowCount; slot++) starObstacles.insert(arrowObstacles[slot]!.bounds, arrowObstacles[slot]!)
    }
    const selectedLabel = selectedIndex >= 0 ? activeStarLabels.get(selectedIndex) : undefined
    otherStarLabels.length = 0
    for (const label of starLabels) if (label !== selectedLabel) otherStarLabels.push(label)
    // Looking out at the sky, brighter names claim space first; in the map, nearer ones do.
    otherStarLabels.sort(observerViewEnabled
      ? (first, second) => labelRanks[first.index!]! - labelRanks[second.index!]!
      : (first, second) => projections[first.index!]!.depth - projections[second.index!]!.depth)
    if (selectedLabel && selectedLabel.anchor.style.zIndex !== '1') selectedLabel.anchor.style.zIndex = '1'
    const zOffset = selectedLabel ? 2 : 1
    for (let order = 0; order < otherStarLabels.length; order++) {
      const anchor = otherStarLabels[order]!.anchor
      const zIndex = `${-order - zOffset}`
      if (anchor.style.zIndex !== zIndex) anchor.style.zIndex = zIndex
    }
    orderedLabels.length = 0
    // Reserve the selected name first, including its offscreen form.
    // Otherwise ordinary names can make it oscillate between free positions.
    if (selectedLabel) orderedLabels.push(selectedLabel)
    if (selectionDistanceLabel) orderedLabels.push(selectionDistanceLabel)
    for (const label of otherStarLabels) orderedLabels.push(label)
    for (const label of orderedLabels) {
      if (label.index !== undefined && !mapVisible[label.index]) {
        setHidden(label.anchor, true)
        continue
      }
      if (label.measurement) {
        const placement = measurementPlacement
        setHidden(label.anchor, !placement)
        if (!placement) continue
        setTransform(label.anchor, `translate(${measurementCenterX - viewport.left}px, ${measurementCenterY - viewport.top}px)`)
        setTransform(label.text, `translate(${placement.left - measurementCenterX}px, ${placement.top - measurementCenterY}px)`)
        setHidden(label.text, false)
        distanceLabel.place(placement, measurementDepth, camera, viewport, renderer.getPixelRatio())
        blocked.insert(placement, placement)
        continue
      }
      const cached = projections[label.index!]!
      const projected = cached.visible ? cached : null
      const foreground = label === selectedLabel
      const clippedForeground = foreground && !projected
      const anchor = projected ?? (foreground ? projectSelectedAnchor(label.position, camera, viewport) : null)
      setHidden(label.anchor, !anchor)
      if (label.anchor.classList.contains('is-clipped') !== !projected) label.anchor.classList.toggle('is-clipped', !projected)
      if (!anchor) continue
      setTransform(label.anchor, `translate(${anchor.x - viewport.left}px, ${anchor.y - viewport.top}px)`)
      // Selection keeps a name visible even without component photometry or
      // when the object falls below the observer's magnitude limit.
      if (!namesShown || (!foreground && tiers[label.index!] === 'background')) {
        setHidden(label.text, true)
        continue
      }
      if (!layoutOrdinaryLabels && !foreground) continue
      // In observer view an arrow beside the selected name points to its object while that is out of sight
      // or behind a control panel.
      const pointing = observerViewEnabled && foreground && (clippedForeground || selectedLabelObstacles.some((obstacle) =>
        anchor.x >= obstacle.left && anchor.x <= obstacle.right && anchor.y >= obstacle.top && anchor.y <= obstacle.bottom))
      const width = label.width + (pointing ? OFFSCREEN_ARROW_SPACE_PX : 0)
      const height = label.height
      if (foreground) {
        const candidates = label.candidates = ordinaryLabelCandidates(anchor, width, height, label.candidates, futuristicLabels)
        for (const candidate of candidates) clampLabelRect(candidate, candidate.left, candidate.top, width, height, viewport)
        selectedPlacementClipped = clippedForeground
        let placement = chooseOrdinaryLabelPlacement(candidates, label.placement, selectedPlacementBlocked)
        if (!placement) {
          // At a scene edge or behind a panel all four clamped positions can sit under a control
          // panel. Take the nearest spot beside the panels that is clear of them all.
          const nearby = candidates.find((candidate) => candidate.placement === label.placement) ?? candidates[0]!
          const lefts = [nearby.left]
          const tops = [nearby.top]
          for (const { bounds } of obstacleBounds) {
            lefts.push(bounds.right + 12, bounds.left - width - 12)
            tops.push(bounds.bottom + 12, bounds.top - height - 12)
          }
          const spot: OrdinaryLabelCandidate = { ...nearby }
          let nearest = Infinity
          for (const left of lefts) for (const top of tops) {
            clampLabelRect(spot, left, top, width, height, viewport)
            const distance = Math.hypot(spot.left - nearby.left, spot.top - nearby.top)
            if (distance >= nearest || selectedPlacementBlocked(spot)) continue
            nearest = distance
            placement = { ...spot }
          }
        }
        placement ??=
          candidates.find((candidate) => candidate.placement === label.placement) ?? candidates[0]!
        label.placement = placement.placement
        if (futuristicLabels) {
          // A name pushed off its corner by the viewport edge or a panel no longer lines up with a leader.
          const slot = clippedForeground || pointing ? -1 : candidates.indexOf(placement)
          const free = slot >= 0 ? (leaderCandidates = ordinaryLabelCandidates(anchor, width, height, leaderCandidates, true))[slot]! : null
          if (free && free.left === placement.left && free.top === placement.top) setData(label.anchor, 'leader', placement.placement)
          else if (label.anchor.dataset.leader !== undefined) delete label.anchor.dataset.leader
        }
        let textLeft = placement.left
        if (pointing) {
          // An object out of sight lies outwards from the center; one behind a panel is where its anchor is.
          const towardX = anchor.x - (clippedForeground ? viewport.left + viewport.width / 2 : (placement.left + placement.right) / 2)
          const towardY = anchor.y - (clippedForeground ? viewport.top + viewport.height / 2 : (placement.top + placement.bottom) / 2)
          if (towardX < 0) textLeft += OFFSCREEN_ARROW_SPACE_PX
          setData(label.anchor, 'arrow', towardX < 0 ? 'left' : 'right')
          label.anchor.style.setProperty('--arrow-angle', `${Math.atan2(towardY, towardX).toFixed(3)}rad`)
        } else if (label.anchor.dataset.arrow !== undefined) delete label.anchor.dataset.arrow
        setTransform(label.text, `translate(${textLeft - anchor.x}px, ${placement.top - anchor.y}px)`)
        setHidden(label.text, false)
        blocked.insert(placement, placement)
        continue
      }
      placementDepth = projected!.depth
      placementCoverableMagnitude = apparentMagnitudes[label.index!]! + LABEL_COVERS_FAINTER_MAG
      label.candidates = ordinaryLabelCandidates(anchor, width, height, label.candidates, futuristicLabels)
      const placement = chooseOrdinaryLabelPlacement(label.candidates, label.placement, ordinaryPlacementBlocked)
      if (placement) {
        label.placement = placement.placement
        if (futuristicLabels) setData(label.anchor, 'leader', placement.placement)
        setTransform(label.text, `translate(${placement.left - anchor.x}px, ${placement.top - anchor.y}px)`)
        blocked.insert(placement, placement)
      }
      setHidden(label.text, !placement)
    }
    if (layoutOrdinaryLabels) {
      lastOrdinaryLayoutTime = time
      ordinaryLayoutDirty = false
      committedOrdinaryNameIndices.clear()
      for (const index of ordinaryNameIndices) committedOrdinaryNameIndices.add(index)
      ordinaryLayoutPasses++
      labelLayer.dataset.ordinaryLayoutPasses = String(ordinaryLayoutPasses)
    }
    return layoutOrdinaryLabels
  }

  /** How many pixels the damped rotation still turns the center of the observer's sky. */
  function skyGlidePixels(): number {
    const { theta, phi } = orbitFrame._sphericalDelta
    return Math.hypot(theta, phi) * renderHeight * camera.zoom / (2 * Math.tan(camera.fov * Math.PI / 360))
  }

  /** Lets the sky coast from the speed the drag left it at, slowing down like a map on a phone. */
  function startSkyGlide(): void {
    // Each frame turns by the remaining rotation times the damping, so this keeps the speed under the weaker damping.
    const stretch = DRAG_DAMPING / SKY_GLIDE_DAMPING
    if (skyGlidePixels() * stretch < SKY_GLIDE_MIN_PX) return
    orbitFrame._sphericalDelta.theta *= stretch
    orbitFrame._sphericalDelta.phi *= stretch
    controls.dampingFactor = SKY_GLIDE_DAMPING
    skyGliding = true
  }

  function stopSkyGlide(): void {
    if (!skyGliding) return
    skyGliding = false
    orbitFrame._sphericalDelta.set(0, 0, 0)
    controls.dampingFactor = DRAG_DAMPING
  }

  /** Ends any focus animation and orbit damping before the camera is placed directly. */
  function stopCameraMotion(): void {
    stopSkyGlide()
    focusTransition = null
    controlsInteracting = false
    controlsSettling = false
  }

  function select(id: string | null, focus = true): void {
    const entry = id === null ? undefined : starsById.get(id)
    if (id !== null && !entry) return
    const star = entry?.star
    stopCameraMotion()
    const previousSelectedIndex = selectedIndex
    selectedId = id
    selectedIndex = entry?.index ?? -1
    updateSelectionGlows()
    molecularCloudLayer?.setSelected(id)
    nebulaLayer?.setSelected(id)
    bubbleLayer?.setSelected(id)
    galacticCenter?.setSelected(id)
    obstacleBoundsDirty = true
    if ((!star?.cluster || glowOnlyClusters.has(star.id)) && !observerViewEnabled && !visibilityLocked) {
      // Nor is a nebula observed from its center, where its own stars would dazzle.
      visibilityBaseStar = star && !star.nebula ? star : nowhere
      // The grid and the distance from the viewer still follow the last base.
      if (star) visibilityBaseIndex = selectedIndex
    }
    syncStarGlare()
    updatePresentation()
    for (const line of selectionLines) line.visible = false
    selectionGuidesShown = false
    selectionDistanceLabel?.anchor.remove()
    selectionDistanceLabel = null
    distanceLabel.mesh.visible = false
    // Only the selected name's heavier style changes a label size.
    for (const changedIndex of [previousSelectedIndex, selectedIndex]) {
      if (changedIndex >= 0) invalidateStarLabelSize(changedIndex)
    }
    requestRender()
    if (!star) {
      options.onSelectedDistance?.(null)
      captureFollowTarget()
      return
    }
    if (selectedIndex !== distanceReferenceIndex()) {
      if (!observerViewEnabled) {
        selectionGuidesShown = true
        selectionDistanceLabel = makeMeasurement(selectionMidpoint)
      }
      updateSelectionGuides(true)
      lastSelectionDistanceUpdate = performance.now()
    } else options.onSelectedDistance?.(0)
    if (observerViewEnabled) {
      resize()
      captureFollowTarget()
      return
    }
    // Selecting leaves the ship's camera where it is; the navball points to the object.
    if (cameraIsShip()) {
      resize()
      return
    }
    if (focus && star.galaxy) extendReach(camera.position.distanceTo(pickable[selectedIndex]!.position))
    if (focus) focusFromCamera(pickable[selectedIndex]!.position.clone())
    if (home && !focus) fitHome()
    else resize()
    captureFollowTarget(focus ? 'star' : undefined)
  }

  /** Turns the orbit towards a point, keeping the camera where it is. */
  function focusFromCamera(to: Vector3): void {
    const position = camera.position.clone()
    const from = controls.target.clone()
    applyFocusTarget(from, position)
    if (reducedMotion.matches) applyFocusTarget(to, position)
    else focusTransition = { from, to, position, started: performance.now() }
    home = false
  }

  const homeBounds = new Box3()
  const homeSphere = new Sphere()
  const galaxyPoint = new Vector3()

  /** The farthest orbit for the distance limit; with galaxies shown and no limit, the Local Group's large galaxies fit in view. */
  function applyOrbitLimit(): void {
    const maxDistance = maxOrbitDistancePc(objectDistanceLimitLy, milkyWayVisible && galaxyIndices.length > 0)
    if (savedOrbitSettings) savedOrbitSettings.maxDistance = maxDistance
    else controls.maxDistance = maxDistance
  }

  /** Lets the orbit pull back far enough to frame a galaxy; the next limit change resets it. */
  function extendReach(distance: number): void {
    const settings = savedOrbitSettings ?? controls
    settings.maxDistance = Math.max(settings.maxDistance, distance * 1.05)
    if (camera.far >= settings.maxDistance * 5) return
    camera.far = settings.maxDistance * 5
    camera.updateProjectionMatrix()
  }

  /** The camera distance that frames a sphere of the radius, at least 0.75 pc, with a margin. */
  function fitDistance(radius: number, smallest = 0.75): number {
    const verticalAngle = camera.fov * Math.PI / 360
    const fitAngle = Math.min(verticalAngle, Math.atan(Math.tan(verticalAngle) * camera.aspect))
    return Math.max(radius, smallest) / Math.sin(fitAngle) * 1.6
  }

  function expandHomeBounds(index: number): void {
    const { position } = pickable[index]!
    const { galaxy } = stars[index]!
    homeBounds.expandByPoint(position)
    expandBoxByExtent(homeBounds, stars[index]!)
    if (galaxy) homeBounds.expandByPoint(galaxyPoint.copy(position).addScalar(galaxy.model_radius_pc))
      .expandByPoint(galaxyPoint.copy(position).addScalar(-galaxy.model_radius_pc))
  }

  function placeHomeCamera(distance: number, direction = homeDirection): void {
    controls.target.copy(homeSphere.center)
    camera.position.copy(homeSphere.center).addScaledVector(direction, distance)
    camera.lookAt(controls.target)
    controls.update()
    invalidateProjection()
  }

  /** The start view: the selection, or else the origin, with its surroundings. */
  function fitHome(): void {
    const index = selectedIndex >= 0 ? selectedIndex : referenceIndex
    homeBounds.makeEmpty()
    expandHomeBounds(index)
    homeBounds.getBoundingSphere(homeSphere)
    const distance = Math.max(HOME_DISTANCE_PC, fitDistance(homeSphere.radius))
    if (stars[index]!.galaxy) extendReach(distance)
    const direction = pickable[sunIndex]!.position.clone().sub(homeSphere.center).normalize()
    const cloud = stars[index]!.dark_nebula
    if (cloud?.host_nebula) {
      // Dark clouds inside simulated gas open as seen from the Sun, like the gas, with some of the glow around them.
      placeHomeCamera(fitDistance(cloud.distance_pc * Math.tan(cloud.angular_diameter_arcmin / 60 * Math.PI / 180), 0), direction)
    } else if (nebulaMap?.hasNebulaVolume(stars[index]!.id)) {
      // Simulated nebulae open as seen from the Sun.
      const { radius, center } = nebulaMap.nebulaFrame(stars[index]!)
      const { major, minor } = nebulaBasis(homeSphere.center, pickable[sunIndex]!.position, 0)
      homeSphere.center.addScaledVector(major, center.y).addScaledVector(minor, -center.z)
      placeHomeCamera(Math.min(controls.maxDistance, fitDistance(radius, 0)), direction)
    } else placeHomeCamera(Math.min(controls.maxDistance, distance))
    controls.saveState()
    home = true
  }

  function fitResetView(): void {
    homeBounds.makeEmpty()
    homeBounds.expandByPoint(pickable[referenceIndex]!.position)
    const fitsSelection = selectedIndex >= 0 && selectedIndex !== referenceIndex
    if (fitsSelection) expandHomeBounds(selectedIndex)
    homeBounds.getBoundingSphere(homeSphere)
    let distance = HOME_DISTANCE_PC
    if (fitsSelection) {
      distance = fitDistance(homeSphere.radius)
      if (stars[selectedIndex]!.galaxy) extendReach(distance)
      distance = Math.min(controls.maxDistance, distance)
    }
    placeHomeCamera(distance)
    home = false
    captureFollowTarget('distance')
  }

  /** Flies out to the whole orbit, seen from the start view's direction. Observer view and the ship keep their camera. */
  function frameGalacticOrbit(orbit: GalacticOrbit): void {
    if (observerViewEnabled || cameraIsShip()) return
    stopCameraMotion()
    const position = (observerFlight ? observerFlightPosition : camera.position).clone()
    const quaternion = (observerFlight ? observerFlightQuaternion : camera.quaternion).clone()
    const distance = fitDistance(orbit.farthestPc)
    extendReach(distance)
    homeSphere.center.copy(galacticOrbitLine!.position)
    placeHomeCamera(distance)
    home = false
    captureFollowTarget('distance')
    observerFlight = reducedMotion.matches ? null : { position, quaternion, focus: null, aim: new Quaternion(), turnShare: 1, started: performance.now() }
  }

  function setObserverView(enabled: boolean, anchorId = selectedId ?? undefined, rollRadians = 0, animate = false): boolean {
    const anchor = enabled && anchorId ? starsById.get(anchorId) : undefined
    if (enabled && !anchor) return observerViewEnabled
    if (enabled === observerViewEnabled && (!enabled || anchor?.index === observerViewAnchorIndex)) return observerViewEnabled
    const modeChanged = enabled !== observerViewEnabled
    // Observing from another object than the selection turns to the selection.
    const focus = animate && anchor && selectedIndex >= 0 && selectedIndex !== anchor.index ? pickable[selectedIndex]!.position : null
    // Standing on Earth faces the equator once per entry, unless turning to the selection; later hours, latitudes
    // and dates keep the chosen direction. Restored views, which arrive without a flight, keep theirs from the start.
    if (modeChanged) observerFacingPending = enabled && animate && !focus
    if (animate && !reducedMotion.matches) {
      // A flight starts where the camera is drawn, so toggling again mid-flight turns smoothly.
      observerFlight = {
        position: (observerFlight ? observerFlightPosition : camera.position).clone(),
        quaternion: (observerFlight ? observerFlightQuaternion : camera.quaternion).clone(),
        focus, aim: new Quaternion(), turnShare: 1, started: performance.now(),
      }
      observerFlightPosition.copy(observerFlight.position)
      observerFlightQuaternion.copy(observerFlight.quaternion)
    } else observerFlight = null
    observerUp.copy(observerFrameUp)
    observerViewEnabled = enabled
    observerStep.set(0, 0, 0)
    if (!enabled) {
      observerZoom = 1
      observerZoomTransition = null
      applyObserverZoom(1)
      updateNebulaExposure()
    }
    observerViewAnchorIndex = anchor?.index ?? null
    setOrbitUp(enabled ? observerUp : worldUp)
    if (modeChanged) configureObserverControls(enabled)
    container.dataset.observerView = String(enabled)
    canvas.classList.toggle('is-observer-view', enabled)
    stopCameraMotion()
    if (anchor) {
      visibilityBaseStar = anchor.star
      visibilityBaseIndex = anchor.index
    }
    select(selectedId, false)
    if (anchor) {
      placeObserverCamera(anchor.index, focus ?? undefined)
      if (observerFrame && observerFacingPending) faceObserverEquator(observerFrame.latitude)
      if (Number.isFinite(rollRadians) && rollRadians !== 0) rollObserverUp(rollRadians)
      applyObserverRollFrame()
    }
    else reset()
    if (observerFlight) {
      // Leaving faces the overview's center, between the origin and the selection, early on and backs out toward it.
      if (!enabled) {
        observerFlight.focus = controls.target
        observerFlight.turnShare = OBSERVER_EXIT_TURN_SHARE
      }
      const { position, quaternion, focus: flightFocus } = observerFlight
      if (flightFocus && flightFocus.distanceToSquared(position) > 1e-18) {
        observerFlight.aim.setFromUnitVectors(flightFocusDirection.subVectors(flightFocus, position).normalize(), flightForward.set(0, 0, -1).applyQuaternion(quaternion))
      } else observerFlight.focus = null
    }
    if (!enabled) {
      container.dataset.observerRollDegrees = '0'
      delete container.dataset.observerViewDirection
      delete container.dataset.observerScreenUp
    }
    updateSolarSystemSky()
    requestRender()
    return observerViewEnabled
  }

  /**
   * From the Sun, the sky shows the constellations at any time, and the planets and
   * the Moon as seen from Earth on the timeline's present only.
   */
  function updateSolarSystemSky(): void {
    constellationFigures.setVisible(constellationsEnabled && hiddenObserverIndex() === sunIndex)
    const visible = solarSystemSkyEnabled && hiddenObserverIndex() === sunIndex && simulationYears === 0
    solarSystemSky.setVisible(visible)
    if (visible) solarSystemSky.setSky(visibilityConeDate, observerCone ? observerFrameUp : null, starBrightness, starStyle)
  }

  function rollObserverView(direction: 'counterclockwise' | 'center' | 'clockwise'): void {
    if (!observerViewEnabled || observerViewAnchorIndex === null) return
    stopCameraMotion()
    if (direction === 'center') {
      observerUp.copy(observerFrameUp)
      setOrbitUp(observerUp)
    } else rollObserverUp(direction === 'clockwise' ? -OBSERVER_ROLL_STEP : OBSERVER_ROLL_STEP)
    applyObserverRollFrame()
    invalidateProjection()
    obstacleBoundsDirty = true
    ordinaryLayoutDirty = true
    requestRender()
  }

  function updateRotateSpeed(): void {
    // In observer view a drag pulls the sky along with it, so the point it grabbed stays under it. OrbitControls
    // turns a full circle per canvas height at speed 1.
    const speed = observerViewEnabled ? -Math.tan(camera.fov * Math.PI / 360) / Math.PI : ROTATE_SPEED
    // Drags turn by a fixed angle per pixel; magnifying would sweep the sky past faster by the same factor.
    controls.rotateSpeed = speed / camera.zoom
  }

  function applyObserverZoom(zoom: number): void {
    camera.zoom = zoom
    camera.updateProjectionMatrix()
    updateRotateSpeed()
    // Magnifying gathers more light, but a wider view leaves the eye its own.
    const gathered = Math.max(1, zoom)
    starZoomGain.value = gathered * gathered
    milkyWay.setMagnification(gathered)
    setData(container, 'observerZoom', String(zoom))
    invalidateProjection()
    ordinaryLayoutDirty = true
  }

  /** Faces the celestial equator, south of a northern latitude, with the horizon a quarter up the view. */
  function faceObserverEquator(latitude: number): void {
    observerFacingPending = false
    const pole = observerCone?.pole.clone() ?? skyGridDirection('equatorial', 0, 90)
    const north = pole.addScaledVector(observerUp, -pole.dot(observerUp)).normalize()
    const altitude = Math.atan(Math.tan(camera.fov * Math.PI / 360) / camera.zoom / 2)
    observerDirection.copy(north).multiplyScalar((latitude < 0 ? 1 : -1) * Math.cos(altitude)).addScaledVector(observerUp, Math.sin(altitude))
    applyObserverDirection(observerDirection)
  }

  function setObserverFrame(frame: ObserverFrame): void {
    observerFrame = frame
    // The visibility cone's axis is the zenith across its hours, so its rim stays level as the view turns.
    // Beyond the years Earth's axis is modeled for, the frame falls back to galactic north.
    observerCone = frame && earthSkyCone(frame.latitude, frame.hours)
    observerFrameUp.copy(observerCone?.axis ?? worldUp)
    setData(container, 'observerEarthFrame', String(observerCone !== null))
    observerUp.copy(observerFrameUp)
    // Standing on Earth moves the Moon by its parallax.
    updateSolarSystemSky()
    if (!observerViewEnabled || observerViewAnchorIndex === null) return
    stopCameraMotion()
    setOrbitUp(observerUp)
    if (frame && observerFacingPending) faceObserverEquator(frame.latitude)
    applyObserverRollFrame()
    invalidateProjection()
    obstacleBoundsDirty = true
    ordinaryLayoutDirty = true
    requestRender()
  }
  /**
   * Precession turns Earth's sky with the simulated years. The observer's up turns with the zenith, keeping
   * the roll and any camera motion; crossing the modeled years switches the frame through setObserverFrame.
   */
  function followEarthAxis(): void {
    if (visibilityConeView) setVisibilityCone(visibilityConeView)
    if (!observerFrame) return
    const cone = earthSkyCone(observerFrame.latitude, observerFrame.hours)
    if (!cone || !observerCone) {
      if (cone !== observerCone) setObserverFrame(observerFrame)
      return
    }
    observerUp.applyQuaternion(observerTurn.setFromUnitVectors(observerFrameUp, cone.axis))
    observerCone = cone
    observerFrameUp.copy(cone.axis)
    updateSolarSystemSky()
    if (!observerViewEnabled || observerViewAnchorIndex === null) return
    setOrbitUp(observerUp)
    applyObserverRollFrame()
    invalidateProjection()
    obstacleBoundsDirty = true
    ordinaryLayoutDirty = true
  }


  /** High brightness lifts nebulae two exposure steps, magnifying from binoculars up one more; the band boost sets a minimum. */
  function updateNebulaExposure(): void {
    nebulaLayer?.setExposureLift((starBrightness === 'high' ? 2 : 0) + (observerZoom >= OBSERVER_ZOOMS.binoculars ? 1 : 0))
    nebulaLayer?.setMinimumExposure(wavelengthBoost && wavelengthBand !== 'visible' ? BAND_BOOST_NEBULA_EXPOSURE : 0)
  }

  function photographSky({ offset, direction, up, magnification }: SkyPose): SkyPhoto {
    const { position, quaternion, zoom, near } = camera, held = { position: position.clone(), quaternion: quaternion.clone(), up: camera.up.clone() }
    const guidesVisible = mapGuides.visible, gain = starZoomGain.value, viewDistance = starViewDistance.value, fade = starFade.value
    position.addVectors(pickable[sunIndex]!.position, offset)
    camera.up.copy(up)
    camera.lookAt(overlayPoint.addVectors(position, direction))
    camera.zoom = magnification
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    updateCameraNearPlane(camera, depthPositions, extendedDepthBounds)
    mapGuides.visible = false
    starZoomGain.value = magnification ** 2
    starViewDistance.value = 0
    starFade.value = 1
    milkyWay.setMagnification(magnification)
    milkyWay.setSunDistance(offset.length())
    milkyWay.update(camera)
    drawPasses(0)
    const image = copyDrawing(), middle = projectOverlayPoint(direction.clone().multiplyScalar(1e6).add(position))!
    const focal = camera.projectionMatrix.elements[5]! * renderHeight / 2
    position.copy(held.position)
    quaternion.copy(held.quaternion)
    camera.up.copy(held.up)
    camera.zoom = zoom
    camera.near = near
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    mapGuides.visible = guidesVisible
    starZoomGain.value = gain
    starViewDistance.value = viewDistance
    starFade.value = fade
    milkyWay.setMagnification(Math.max(1, zoom))
    milkyWay.setSunDistance(position.distanceTo(pickable[sunIndex]!.position))
    milkyWay.update(camera)
    return { image, middle, focal }
  }

  /** Copies the frame just drawn; the buffer lasts only until the browser shows it. */
  function copyDrawing(): HTMLCanvasElement {
    const { width, height } = canvas, gl = renderer.getContext(), stride = width * 4
    const pixels = new Uint8ClampedArray(stride * height)
    renderer.setRenderTarget(null)
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(pixels.buffer))
    // Rows run bottom up, so they swap places.
    for (let top = 0, bottom = stride * (height - 1); top < bottom; top += stride, bottom -= stride) {
      const row = pixels.slice(top, top + stride)
      pixels.copyWithin(top, bottom, bottom + stride)
      pixels.set(row, bottom)
    }
    // Glowing stars are brighter than their alpha, which a copy of the canvas would clip in Safari.
    for (let index = 3; index < pixels.length; index += 4) pixels[index] = 255
    const photo = Object.assign(document.createElement('canvas'), { width, height })
    photo.getContext('2d')!.putImageData(new ImageData(pixels, width, height), 0, 0)
    return photo
  }

  function projectOverlayPoint(point: Vector3): { x: number; y: number } | null {
    overlayPoint.copy(point).applyMatrix4(camera.matrixWorldInverse)
    if (overlayPoint.z >= 0) return null
    overlayPoint.applyMatrix4(camera.projectionMatrix)
    return { x: (1 + overlayPoint.x) * renderWidth / 2, y: (1 - overlayPoint.y) * renderHeight / 2 }
  }

  function setObserverZoom(zoom: number, animate = true): void {
    observerZoom = observerViewEnabled ? clamp(zoom, OBSERVER_ZOOM_RANGE.min, OBSERVER_ZOOM_RANGE.max) : 1
    updateNebulaExposure()
    observerZoomTransition = null
    if (animate && !reducedMotion.matches && camera.zoom !== observerZoom) {
      observerZoomTransition = { from: camera.zoom, to: observerZoom, started: performance.now() }
    } else applyObserverZoom(observerZoom)
    requestRender()
  }

  function reset(): void {
    if (observerViewEnabled || spaceshipCockpit || spaceshipFlight?.boarding) return
    stopCameraMotion()
    spaceshipFlight = null
    controls.reset()
    fitResetView()
    resize()
    requestRender()
  }

  function showHome(): void {
    if (observerViewEnabled || spaceshipCockpit || spaceshipFlight?.boarding) return
    stopCameraMotion()
    fitHome()
    captureFollowTarget('star')
    requestRender()
  }

  function setCameraView(view: 'top' | 'side' | 'front'): void {
    if (observerViewEnabled || spaceshipCockpit || spaceshipFlight?.boarding) return
    spaceshipFlight = null
    const target = controls.target.clone()
    const distance = camera.position.distanceTo(target)
    const direction = view === 'top' ? new Vector3(0, 1, 0)
      : view === 'side' ? new Vector3(1, 0, 0)
        : new Vector3(0, 0, 1)
    stopCameraMotion()
    home = false
    // Clear any remaining orbit/pan damping before applying the new direction.
    applyFocusTarget(target, camera.position.clone())
    applyFocusTarget(target, target.clone().addScaledVector(direction, distance))
    captureFollowTarget()
    requestRender()
  }

  let renderWidth = 0
  let renderHeight = 0
  let displayPixelRatio = 0
  function resize(): void {
    const width = container.clientWidth
    const height = container.clientHeight
    if (!width || !height) return
    const nextDisplayPixelRatio = window.devicePixelRatio
    const pixelRatio = renderPixelRatio(nextDisplayPixelRatio, powerSavingMode)
    const sizeChanged = width !== renderWidth || height !== renderHeight
    const displayPixelRatioChanged = displayPixelRatio !== nextDisplayPixelRatio
    if (!sizeChanged && renderer.getPixelRatio() === pixelRatio && !displayPixelRatioChanged) return
    renderWidth = width
    renderHeight = height
    displayPixelRatio = nextDisplayPixelRatio
    renderer.setPixelRatio(pixelRatio)
    starPixelRatio.value = pixelRatio
    syncStarGlare()
    renderer.setSize(width, height)
    nebulaLayer?.setViewportHeight(height * pixelRatio)
    clusterLayer?.setViewportHeight(height * pixelRatio)
    milkyWay.setViewportHeight(height * pixelRatio, pixelRatio)
    molecularCloudLayer?.setViewportHeight(height * pixelRatio)
    faintClouds.setViewportHeight(height * pixelRatio)
    gridOpacity.value = gridOpacityForDisplay(displayPixelRatio)
    skyGridOpacity.value = skyGridOpacityForDisplay(displayPixelRatio)
    axisMaterial.opacity = Math.min(1, 0.55 * pixelRatio)
    arrowUniforms.pixelRatio.value = pixelRatio
    if (!sizeChanged) return
    camera.aspect = width / height
    applyViewCenterOffset(viewCenterOffset)
    invalidateViewport()
    if (home) fitHome()
    requestRender()
  }

  // An asymmetric frustum moves the projection center left or up without moving the camera, so orbiting stays around the target.
  function applyViewCenterOffset(offset: { x: number; y: number }): void {
    viewCenterOffset = offset
    if ((offset.x || offset.y) && renderWidth && renderHeight) camera.setViewOffset(renderWidth, renderHeight, offset.x, offset.y, renderWidth, renderHeight)
    else camera.clearViewOffset()
    invalidateProjection()
    ordinaryLayoutDirty = true
  }

  /** Screen pixels per world unit at depth 1, for a viewport of the given height. */
  function pixelsPerUnitAtUnitDepth(height: number): number {
    return camera.projectionMatrix.elements[5]! * 0.5 * height
  }

  const events = new AbortController()
  const gesture = new TapGesture()
  function pick(event: PointerPosition & { pointerType?: string }, refreshStale: boolean): string | null {
    if (refreshStale && projectionDirty) {
      camera.updateMatrixWorld()
      refreshProjectionCache()
    }
    if (!projectionViewport || projectionDirty) return null
    if (projectionGridDirty) {
      projectionGrid.clear()
      for (const projected of projectedPickables) {
        // A molecular cloud's center never competes with other objects; pickExtendedVolume picks clouds last.
        if (stars[projected.index]!.molecular_cloud) continue
        pickRect.left = pickRect.right = projected.x
        pickRect.top = pickRect.bottom = projected.y
        projectionGrid.insert(pickRect, projected)
      }
      projectionGridDirty = false
    }
    const radius = pointerPickRadius(event.pointerType)
    const id = pickProjectedStarAtScreenPoint(projectionGrid, projectionViewport, event, radius)
    return id ? galaxyAroundPick(id, event, radius) ?? clusterAroundPick(id, event, projectionViewport, radius) ?? id : pickExtendedVolume(event, projectionViewport, radius)
  }
  // While a cluster looks small, it wins over its members: its notable members, whose own distances can be poor, and
  // the stars within its tidal radius. A pointer right on a member's drawn core, at least a quarter and at most half
  // the pick radius, still picks the star. Once its half-member radius spans a tenth of the view, the stars win again.
  function clusterAroundPick(id: string, event: PointerPosition, viewport: ViewportRect, radius: number): string | null {
    const index = starsById.get(id)!.index
    if (isCluster[index]) return null
    const star = projections[index]!
    const directHit = Math.min(radius / 2, Math.max(radius / 4, coreDiameters.getX(index) / 2))
    if (Math.hypot(event.clientX - star.x, event.clientY - star.y) <= directHit) return null
    const projectionScale = pixelsPerUnitAtUnitDepth(viewport.height)
    for (let order = 0; order < clusterIndices.length; order++) {
      const clusterIndex = clusterIndices[order]!
      const projected = projections[clusterIndex]!
      const cluster = stars[clusterIndex]!.cluster!
      if (!projected.visible || cluster.half_member_radius_pc * projectionScale / projected.depth > 0.1 * viewport.height) continue
      if (clusterMembers[order]!.has(id) || pickable[index]!.position.distanceTo(pickable[clusterIndex]!.position) <= clusterExtentPc(cluster)) return projected.id
    }
    return null
  }
  // The extent in pc around a galaxy's center that picks it: all of it seen from outside. From inside, once the
  // Milky Way model draws, its core picks it while the camera is clear of that core; otherwise nothing does.
  function galaxyPickExtent(order: number, depth: number): number {
    const radius = galaxyPickRadii[order]!
    if (depth >= 1.5 * radius) return radius
    return depth >= radius / 2 && camera.position.distanceTo(pickable[sunIndex]!.position) > GALAXY_FADE_PC[0] ? radius / 4 : 0
  }
  // A galaxy wins over the objects inside its pick extent that draw on its center, such as Sagittarius A* and the
  // stars orbiting it.
  function galaxyAroundPick(id: string, event: PointerPosition, radius: number): string | null {
    const position = pickable[starsById.get(id)!.index]!.position
    for (let order = 0; order < galaxyIndices.length; order++) {
      const index = galaxyIndices[order]!
      const projected = projections[index]!
      const extent = projected.visible ? galaxyPickExtent(order, projected.depth) : 0
      if (extent === 0 || Math.hypot(event.clientX - projected.x, event.clientY - projected.y) > radius) continue
      if (position.distanceTo(pickable[index]!.position) <= extent) return projected.id
    }
    return null
  }
  function pickExtendedVolume(event: PointerPosition, viewport: ViewportRect, pointerRadius: number): string | null {
    let picked: string | null = null
    let nearestDepth = Infinity
    const projectionScale = pixelsPerUnitAtUnitDepth(viewport.height)
    const hits: { id: string; depth: number; radius: number }[] = []
    let rayReady = false
    const aim = () => {
      if (!rayReady) {
        pickRay.set((event.clientX - viewport.left) / viewport.width * 2 - 1, 1 - (event.clientY - viewport.top) / viewport.height * 2, 0.5)
          .unproject(camera).sub(camera.position).normalize()
        rayReady = true
      }
      return pickRay
    }
    const observerIndex = hiddenObserverIndex()
    for (const [indices, radii, maskHits] of [[nebulaIndices, nebulaPickRadii, nebulaMaskHits], [dustIndices, dustPickRadii, null], [clusterIndices, clusterPickRadii, null]] as const) {
      for (let order = 0; order < indices.length; order++) {
        const projected = projections[indices[order]!]!
        if (stars[projected.index]!.molecular_cloud) continue
        const maskHit = maskHits?.[order]
        if (!projected.visible && !(maskHit && shownOnMap(projected.index, observerIndex))) continue
        const depth = projected.visible ? projected.depth : -pickPoint.copy(pickable[projected.index]!.position).applyMatrix4(camera.matrixWorldInverse).z
        if (depth <= 0) continue
        const radius = radii[order]! * projectionScale / depth
        const shape = maskHit ? stars[projected.index]!.nebula!.shape : null
        const isShell = shape?.kind === 'shell'
        const centerRadius = isShell ? Math.min(radius, SHELL_CENTER_PICK_PX) : radius
        if (!projected.visible || Math.hypot(event.clientX - projected.x, event.clientY - projected.y) > centerRadius) {
          if (!maskHit || !maskHit(camera.position, aim())) continue
        }
        // A shell counts from its far side, so the nebulae and clusters inside it win.
        const hitDepth = isShell ? depth + shape!.semi_axes_pc[0] : depth
        hits.push({ id: projected.id, depth: hitDepth, radius })
        nearestDepth = Math.min(nearestDepth, hitDepth)
      }
    }
    // Where volumes overlap, the smallest target within 10% of the nearest depth wins.
    let pickedRadius = Infinity
    for (const hit of hits) {
      if (hit.depth > 1.1 * nearestDepth || hit.radius >= pickedRadius) continue
      picked = hit.id
      pickedRadius = hit.radius
    }
    for (let order = 0; order < galaxyIndices.length; order++) {
      const index = galaxyIndices[order]!
      const projected = projections[index]!
      const extent = projected.visible && projected.depth < nearestDepth ? galaxyPickExtent(order, projected.depth) : 0
      if (extent === 0 || Math.hypot(event.clientX - projected.x, event.clientY - projected.y) > extent * projectionScale / projected.depth) continue
      picked = projected.id
      nearestDepth = projected.depth
    }
    if (picked) return picked
    // Molecular clouds cover much of the sky, so they give way to all of the above and pick only near their center.
    // In the observer view they surround the camera and are not picked at all.
    if (!observerViewEnabled) {
      for (let order = 0; order < dustIndices.length; order++) {
        const projected = projections[dustIndices[order]!]!
        if (!stars[projected.index]!.molecular_cloud || !projected.visible || projected.depth >= nearestDepth) continue
        const radius = Math.max(pointerRadius, CLOUD_PICK_SHARE * dustPickRadii[order]! * projectionScale / projected.depth)
        if (Math.hypot(event.clientX - projected.x, event.clientY - projected.y) > radius) continue
        picked = projected.id
        nearestDepth = projected.depth
      }
    }
    // Bubbles come last, so a cloud or nebula seen through a shell keeps the pick.
    if (picked || !bubbleLayer) return picked
    return bubbleLayer.pick(bubblePickRay.set(camera.position, aim()), bubbleIndices.map((index) => shownOnMap(index, observerIndex)))
  }
  /** Scales the observer view's zoom by scrolling or pinching, from wherever an easing zoom has got to. */
  function scaleObserverZoom(factor: number, pinched: boolean): void {
    setObserverZoom(camera.zoom * factor, false)
    options.onObserverZoom?.(pinched)
  }
  canvas.addEventListener('wheel', (event) => {
    if (!observerViewEnabled || !controls.enabled) return
    event.preventDefault()
    // Lines and pages count as pixels like in OrbitControls; a trackpad pinch arrives as small steps with ctrlKey.
    const pixels = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 100 : 1) * (event.ctrlKey ? 10 : 1)
    if (pixels) scaleObserverZoom(Math.exp(-pixels * OBSERVER_ZOOM_PER_PIXEL), false)
  }, { passive: false, signal: events.signal })
  const touches = new Map<number, PointerEvent>()
  const touchSpread = () => {
    const [first, second] = [...touches.values()]
    return Math.hypot(first!.clientX - second!.clientX, first!.clientY - second!.clientY)
  }
  /** Follows the fingers on the canvas; the spread of exactly two zooms the observer view. */
  function trackPinch(event: PointerEvent): void {
    if (!touches.has(event.pointerId)) return
    const before = touches.size === 2 ? touchSpread() : 0
    touches.set(event.pointerId, event)
    if (!before || !observerViewEnabled || !controls.enabled) return
    const spread = touchSpread()
    if (spread > 0 && spread !== before) scaleObserverZoom(spread / before, true)
  }
  let hoverFrame: number | null = null
  let hoverEvent: PointerEvent | null = null
  let pressEvent: PointerEvent | null = null
  let holdTimer: number | undefined
  function showContextMenu(event: MouseEvent, held: PointerEvent | null): void {
    const id = options.onContextMenu && pick(event, true)
    if (!id || !options.onContextMenu!(id, event.clientX, event.clientY, held) || !held) return
    // Cancelling the press ends any orbit and releases capture, so the held pointer can slide into the menu.
    canvas.dispatchEvent(new PointerEvent('pointercancel', { pointerId: held.pointerId }))
  }
  canvas.addEventListener('pointerdown', (event) => {
    if (touches.size === 0) options.onInteraction()
    gesture.begin(event)
    if (skyGliding) {
      if (skyGlidePixels() > SKY_GLIDE_MIN_PX) gesture.cancel(event.pointerId)
      stopSkyGlide()
    }
    if (event.pointerType === 'touch') touches.set(event.pointerId, event)
    updateRotateSpeed()
    pressEvent = event
    clearTimeout(holdTimer)
    if (event.pointerType === 'touch') holdTimer = window.setTimeout(() => {
      if (!events.signal.aborted && gesture.pending) showContextMenu(event, event)
    }, CONTEXT_MENU_HOLD_MS)
  }, { signal: events.signal })
  canvas.addEventListener('contextmenu', (event) => {
    // Touch holds open the menu on their own timer; a right-drag that pans the view does not open it.
    if (!pressEvent || pressEvent.pointerType === 'touch') return
    if (Math.hypot(event.clientX - pressEvent.clientX, event.clientY - pressEvent.clientY) > 6) return
    showContextMenu(event, event.buttons ? pressEvent : null)
  }, { signal: events.signal })
  canvas.addEventListener('pointermove', (event) => {
    gesture.move(event)
    trackPinch(event)
    if (event.buttons !== 0 || event.pointerType === 'touch') return
    hoverEvent = event
    if (hoverFrame !== null) return
    hoverFrame = requestAnimationFrame(() => {
      hoverFrame = null
      if (hoverEvent) {
        const body = solarSystemSky.pick(hoverEvent.clientX, hoverEvent.clientY, pointerPickRadius()) ?? constellationFigures.pick(hoverEvent.clientX, hoverEvent.clientY)
        const id = body ? null : pick(hoverEvent, false)
        canvas.style.cursor = body || id ? 'pointer' : 'grab'
        options.onHover?.(id)
      }
      hoverEvent = null
    })
  }, { signal: events.signal })
  canvas.addEventListener('pointerleave', () => {
    hoverEvent = null
    options.onHover?.(null)
  }, { signal: events.signal })
  canvas.addEventListener('pointerup', (event) => {
    touches.delete(event.pointerId)
    if (!gesture.end(event)) return
    const bounds = canvas.getBoundingClientRect()
    if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) return
    // The planets and the Moon come before the stars they pass.
    const body = solarSystemSky.pick(event.clientX, event.clientY, pointerPickRadius(event.pointerType))
    // Constellation names sit before the star names, so they are picked before the stars.
    const constellation = body ? null : constellationFigures.pick(event.clientX, event.clientY)
    if (body) options.onSolarSystemBody?.(body)
    else if (constellation) options.onConstellation?.(constellation)
    else options.onSelect(pick(event, true))
  }, { signal: events.signal })
  for (const type of ['pointercancel', 'lostpointercapture'] as const) canvas.addEventListener(type, (event) => {
    touches.delete(event.pointerId)
    gesture.cancel(event.pointerId)
  }, { signal: events.signal })
  function onControlsStart(): void {
    // Fingers added to or lifted from a gesture restart the controls, but it stays one interaction.
    if (touches.size === 0) options.onInteraction()
    focusTransition = null
    home = false
    controlsInteracting = true
    controlsSettling = true
    invalidateProjection()
    requestRender()
  }
  function onControlsEnd(): void {
    controlsInteracting = false
    controlsSettling = true
    if (observerViewEnabled && controls.enableDamping) startSkyGlide()
    captureFollowTarget()
    requestRender()
  }
  controls.addEventListener('start', onControlsStart)
  controls.addEventListener('end', onControlsEnd)
  function onControlsChange(): void {
    applyObserverRollFrame()
    invalidateProjection()
    requestRender(!updatingControls)
  }
  controls.addEventListener('change', onControlsChange)
  reducedMotion.addEventListener('change', () => {
    if (reducedMotion.matches && observerZoomTransition) {
      applyObserverZoom(observerZoomTransition.to)
      observerZoomTransition = null
    }
    if (reducedMotion.matches && observerFlight) finishObserverFlight()
    if (reducedMotion.matches && viewCenterTransition) {
      applyViewCenterOffset(viewCenterTransition.to)
      viewCenterTransition = null
    }
    if (reducedMotion.matches && focusTransition) {
      applyFocusTarget(focusTransition.to, focusTransition.position)
      focusTransition = null
    }
    controls.enableDamping = !reducedMotion.matches
    if (reducedMotion.matches) {
      stopSkyGlide()
      controlsInteracting = false
      controlsSettling = false
    }
    resize()
    requestRender()
  }, { signal: events.signal })
  /** Draws the frame's passes; returns the draw calls of the offscreen galaxy and nebula passes. */
  function drawPasses(viewDistance = camera.position.distanceTo(controls.target)): number {
    updateRenderOrigin(viewDistance)
    milkyWay.renderOffscreen(renderer, camera)
    nebulaLayer?.renderOffscreen(renderer, camera)
    // Transparent stars sample gas depth after the resolved pass (2.4).
    // Opaque cores write their own depth before either nebula pass.
    const gas = starStyle === 'realistic' && nebulaLayer ? nebulaLayer.resolvedGas : null
    setResolvedGas(gas)
    starPoints.renderOrder = gas ? 2.45 : 2
    const offscreenCalls = renderer.info.render.calls
    scenePass?.begin(renderer)
    if (molecularCloudLayer) molecularCloudLayer.render(renderer, scene, camera)
    else renderer.render(scene, camera)
    scenePass?.render(renderer)
    return offscreenCalls
  }

  /** Runs the passes with every draw replaced by starting its programs, so each keeps its own render target and material state. */
  function compilePasses(): void {
    const draw = renderer.render
    renderer.render = (object, viewCamera) => { renderer.compile(object, viewCamera) }
    try {
      drawPasses()
    } finally {
      renderer.render = draw
    }
  }

  // Without the parallel-compile extension every program reports ready, and the first draw waits as before.
  function programsReady(): boolean {
    return (renderer.info.programs as unknown as { isReady(): boolean }[] | null)?.every((program) => program.isReady()) ?? true
  }

  function render(time: number): void {
    pendingFrame = null
    if (disposed || contextLost || document.hidden) return
    if (programsCompiling) {
      if (!programsReady()) {
        requestRender(false)
        return
      }
      programsCompiling = false
    }
    if (previousRafTime > 0 && refreshSamplesRemaining > 0) {
      refreshSamples.push(time - previousRafTime)
      refreshSamplesRemaining--
      const estimate = estimateRefreshRate(refreshSamples)
      if (estimate !== null && targetRenderFps(false, measuredRefreshRate) !== targetRenderFps(false, estimate)) {
        nextRenderDeadline = 0
      }
      measuredRefreshRate = estimate
    }
    previousRafTime = time
    const sceneNeedsFrame = sceneDirty || focusTransition !== null || observerZoomTransition !== null || viewCenterTransition !== null || controlsInteracting || controlsSettling
      || spaceshipFlight !== null || spaceshipFlying || observerFlight !== null
    if (!sceneNeedsFrame && !milkyWayFading && !bandCrossfading) {
      if (refreshSamplesRemaining > 0) requestRender(false)
      else {
        previousRafTime = 0
        lastRenderTime = 0
      }
      return
    }
    // A fade alone changes only opacity, so it draws at half the frame rate.
    const fps = targetRenderFps(powerSavingMode, measuredRefreshRate) / (sceneNeedsFrame ? 1 : 2)
    const deadline = advanceFrameDeadline(time, nextRenderDeadline, fps)
    nextRenderDeadline = deadline.next
    if (!deadline.due) {
      requestRender(false)
      return
    }
    renderStats?.begin()
    // Playback can outpace the render cadence; apply only the latest time on drawn frames.
    if (simulationPending) applySimulationYears()
    sceneDirty = false
    const elapsedMs = lastRenderTime > 0 ? Math.min(time - lastRenderTime, 100) : 1000 / 60
    lastRenderTime = time
    let continueRendering = false
    if (focusTransition) {
      const progress = focusProgress(time - focusTransition.started)
      focusTarget.lerpVectors(focusTransition.from, focusTransition.to, progress)
      applyFocusTarget(focusTarget, focusTransition.position)
      if (progress === 1) {
        focusTransition = null
        captureFollowTarget('star')
        resize()
      }
      else continueRendering = true
    } else if (spaceshipFlight) {
      const progress = clamp((time - spaceshipFlight.started) / SPACESHIP_FLIGHT_MS, 0, 1)
      const eased = smoothstep(progress)
      camera.position.lerpVectors(spaceshipFlight.fromPosition, spaceshipFlight.toPosition, eased)
      camera.quaternion.slerpQuaternions(spaceshipFlight.fromQuaternion, spaceshipFlight.toQuaternion, eased)
      invalidateProjection()
      if (progress === 1) finishSpaceshipFlight()
      else continueRendering = true
    } else {
      const dampingFactor = controls.dampingFactor
      if (controls.enableDamping) controls.dampingFactor = effectiveDampingFactor(dampingFactor, elapsedMs)
      updatingControls = true
      let changed: boolean
      try {
        changed = controls.update(elapsedMs / 1000)
      } finally {
        updatingControls = false
        controls.dampingFactor = dampingFactor
      }
      // Slow auto-rotation moves the camera by less than OrbitControls reports as a change.
      if (controls.autoRotate) invalidateProjection()
      // So does turning the observer's sky: magnified 10 times, the names would trail it by 10 px and then jump.
      if (observerViewEnabled && (controlsInteracting || controlsSettling)) {
        applyObserverRollFrame()
        invalidateProjection()
      }
      const skyCoasting = observerViewEnabled && controlsSettling && skyGlidePixels() >= 1
      if (!skyCoasting) stopSkyGlide()
      // Damping leaves a residue that later frames (close light, fades) apply. Elapsed-time damping lifts it above
      // OrbitControls' change threshold on longer frames, so it must not restart settling and blink label shadows.
      if (controlsInteracting || skyCoasting || (changed && controlsSettling) || controls.autoRotate) {
        controlsSettling = true
        continueRendering = true
      } else if (controlsSettling) {
        controlsSettling = false
        // Later frames would turn the sky by the rest without moving the names.
        if (observerViewEnabled) orbitFrame._sphericalDelta.set(0, 0, 0)
        resize()
      }
      spaceshipFlying = spaceshipCockpit && flySpaceship(elapsedMs)
      if (spaceshipFlying) continueRendering = true
    }
    if (observerZoomTransition) {
      const progress = clamp((time - observerZoomTransition.started) / OBSERVER_ZOOM_DURATION_MS, 0, 1)
      const eased = smoothstep(progress)
      applyObserverZoom(observerZoomTransition.from + (observerZoomTransition.to - observerZoomTransition.from) * eased)
      if (progress === 1) observerZoomTransition = null
      else continueRendering = true
    }
    if (viewCenterTransition) {
      const progress = clamp((time - viewCenterTransition.started) / OBSERVER_ZOOM_DURATION_MS, 0, 1)
      const eased = smoothstep(progress)
      const { from, to } = viewCenterTransition
      applyViewCenterOffset({ x: from.x + (to.x - from.x) * eased, y: from.y + (to.y - from.y) * eased })
      if (progress === 1) viewCenterTransition = null
      else continueRendering = true
    }
    // The controls keep the live pose, so drags, rolls and moving stars during the flight carry into where it lands.
    const drawingObserverFlight = observerFlight !== null
    if (observerFlight) {
      const progress = clamp((time - observerFlight.started) / OBSERVER_FLIGHT_MS, 0, 1)
      const eased = smoothstep(progress)
      heldCameraPosition.copy(camera.position)
      heldCameraQuaternion.copy(camera.quaternion)
      camera.position.lerpVectors(observerFlight.position, heldCameraPosition, eased)
      camera.quaternion.slerpQuaternions(observerFlight.quaternion, heldCameraQuaternion, eased)
      if (observerFlight.focus && camera.position.distanceToSquared(observerFlight.focus) > 1e-18) {
        // Turn onto the focus, offset by what remains of the start's aim, so a focus in view stays centered.
        const turn = Math.min(1, progress / observerFlight.turnShare)
        flightAim.identity().slerp(observerFlight.aim, 1 - smoothstep(turn))
        flightFocusDirection.subVectors(observerFlight.focus, camera.position).normalize().applyQuaternion(flightAim)
        flightForward.set(0, 0, -1).applyQuaternion(camera.quaternion)
        camera.quaternion.premultiply(flightAim.setFromUnitVectors(flightForward, flightFocusDirection))
      }
      observerFlightPosition.copy(camera.position)
      observerFlightQuaternion.copy(camera.quaternion)
      invalidateProjection()
      if (progress === 1) finishObserverFlight()
      else continueRendering = true
    }
    camera.updateMatrixWorld()
    // The ship flies up to stars, closer than the usual near plane; observer view keeps it, sitting on its own star.
    if (updateCameraNearPlane(camera, depthPositions, extendedDepthBounds, cameraIsShip() ? SPACESHIP_MIN_NEAR_PC : undefined)) invalidateProjection()
    if (earthOrbitEnabled) updateEarthOrbitVisibility()
    if (oortCloudEnabled) updateOortCloudVisibility()
    const sunDistance = camera.position.distanceTo(pickable[sunIndex]!.position)
    milkyWay.setSunDistance(sunDistance)
    const catalogFade = 1 - distanceFade(sunDistance, CATALOG_FADE_PC)
    starFade.value = catalogFade
    nebulaLayer?.setOpacity(catalogFade)
    clusterLayer?.update(camera, clusterCenters, catalogFade)
    // Several of these may change what is shown in the same frame; apply them in a single pass.
    holdPresentation(() => {
      const nextCatalogLod = catalogFade === 1 ? 'full' : catalogFade === 0 ? 'gone' : 'fading'
      if (nextCatalogLod !== catalogLod) {
        catalogLod = nextCatalogLod
        updatePresentation()
      }
      if (galaxyIndices.length > 0 && (sunDistance >= GALAXY_LABEL_PRIORITY_PC) !== galaxyLabelsFirst) {
        galaxyLabelsFirst = !galaxyLabelsFirst
        updatePresentation()
      }
      if (faintClouds.update(camera.position)) updatePresentation()
      // Looking at a distant object from the origin is still a close sky view.
      // Fade the overview only after retreating from both origin and orbit target.
      // Zooming out shrinks painted sizes and halos unless asked to keep them for comparison.
      starViewDistance.value = (observerViewEnabled && !observerFlight) || (starPaintSized && !starPaintZoomShrink) ? 0 : Math.min(
        camera.position.distanceTo(controls.target),
        camera.position.distanceTo(pickable[referenceIndex]!.position),
      )
      const viewerDistance = camera.position.distanceTo(visibilityBasePosition())
      updateGridScale(viewerDistance)
      if ((!continueRendering && !simulationPlaying) || time - lastViewerDistanceReport >= 250) {
        options.onViewerDistance?.(viewerDistance)
        lastViewerDistanceReport = time
      }
      options.onCameraTurn?.(camera.quaternion, selectedIndex < 0 ? null
        : selectedOffset.subVectors(pickable[selectedIndex]!.position, pickable[distanceReferenceIndex()]!.position))
      syncObserverPoint(time)
      syncCloseLight(time)
    })
    if (spaceship) {
      if (spaceshipModel!.group.visible) {
        const distance = Math.max(1e-9, camera.position.distanceTo(spaceship.position))
        spaceshipModel!.setScreenLength(SPACESHIP_LENGTH_PC / distance * pixelsPerUnitAtUnitDepth(renderHeight), renderer.getPixelRatio())
      }
      reportSpaceship()
    }
    if (starBrightCap.value < 1) updateStarExposure()
    overlay?.(projectOverlayPoint)
    updateGuideDashScales()
    updateMotionArrows()
    setLabelsMoving(continueRendering || simulationPlaying)
    const ordinaryLabelsLaidOut = updateLabels(time)
    if (rings.visible) updateRings()
    skyGrid.updateLabels(camera, projectionViewport!, (bounds) => blocked.queryAny(bounds, (other) => overlaps(bounds, other)), ordinaryLabelsLaidOut)
    // The fade alone does not move labels, so it keeps frames coming without setLabelsMoving().
    milkyWayFading = milkyWay.updateFade(time)
    milkyWay.update(camera)
    galacticCenter?.update(camera, renderWidth, renderHeight, renderer.getPixelRatio())
    renderer.info.reset()
    if (programsStale) {
      programsStale = false
      compilePasses()
      programsCompiling = !programsReady()
    }
    // The frame stays due until its programs are ready.
    if (programsCompiling) sceneDirty = true
    else {
      const offscreenCalls = drawPasses()
      bandCrossfading = bandCrossfade.draw(renderer, time)
      if (photographs.length && !viewCenterTransition) {
        for (const { pose, resolve } of photographs.splice(0)) resolve(photographSky(pose))
        // The photo was drawn into the same buffer, so the map's own frame goes back before the browser shows it.
        drawPasses()
      }
      if (nebulaLayer) {
        setData(labelLayer, 'nebulaDrawnPuffCount', String(nebulaLayer.instanceCount()))
        setData(labelLayer, 'nebulaGas', nebulaLayer.loading() ? 'loading' : 'ready')
      }
      const calls = renderer.info.render.calls - offscreenCalls
      if (calls !== drawCalls) {
        drawCalls = calls
        labelLayer.dataset.drawCalls = String(calls)
      }
    }
    if (drawingObserverFlight) {
      camera.position.copy(heldCameraPosition)
      camera.quaternion.copy(heldCameraQuaternion)
      camera.updateMatrixWorld()
    }
    renderStats?.end()
    if (continueRendering || milkyWayFading || bandCrossfading || programsCompiling || refreshSamplesRemaining > 0) requestRender(false)
    else {
      previousRafTime = 0
      lastRenderTime = 0
    }
  }

  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault()
    focusTransition = null
    contextLost = true
    cancelRender()
    if (nebulaLayer?.hdActive()) options.onHdNebulaeFailed?.()
    nebulaLayer?.reload()
    options.onStatus('The 3D view lost its graphics context. Star details are still available.')
  }, { signal: events.signal })
  canvas.addEventListener('webglcontextrestored', () => {
    contextLost = false
    programsStale = true
    programsCompiling = false
    options.onStatus(null)
    milkyWay.reload()
    molecularCloudLayer?.reload()
    resetCadenceSamples()
    resize()
    requestRender()
  }, { signal: events.signal })

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) cancelRender()
    else {
      resetCadenceSamples()
      resize()
      requestRender()
    }
  }, { signal: events.signal })
  window.addEventListener('resize', () => {
    resetCadenceSamples()
    invalidateViewport()
    resize()
    requestRender()
  }, { signal: events.signal })
  window.addEventListener('focus', () => {
    resetCadenceSamples()
    requestRender()
  }, { signal: events.signal })
  // Moving between displays or changing browser zoom can change DPR without
  // changing the scene's CSS dimensions. Watch it without polling every frame.
  let pixelRatioQuery: MediaQueryList
  function watchPixelRatio(): void {
    pixelRatioQuery?.removeEventListener('change', onPixelRatioChange)
    pixelRatioQuery = matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`)
    pixelRatioQuery.addEventListener('change', onPixelRatioChange, { signal: events.signal })
  }
  function onPixelRatioChange(): void {
    watchPixelRatio()
    resetCadenceSamples()
    resize()
    requestRender()
  }
  watchPixelRatio()
  document.fonts.ready.then(invalidateLabelSizes)
  document.fonts.addEventListener('loadingdone', invalidateLabelSizes, { signal: events.signal })

  const observer = new ResizeObserver(resize)
  observer.observe(container)
  // Font loading, unit changes, and hiding the grid legend can change the
  // rectangles that labels must avoid, even when the canvas size stays fixed.
  const refreshObstacles = () => {
    obstacleBoundsDirty = true
    ordinaryLayoutDirty = true
    requestRender()
  }
  // A folding card reports its start and end itself, so the map does not render for every step between.
  const obstacleObserver = new ResizeObserver((entries) => {
    if (entries.some(({ target }) => !target.matches('.is-folding, :has(> .is-folding)'))) refreshObstacles()
  })
  sceneObstacleElements.forEach((element) => obstacleObserver.observe(element))
  function applyWavelengthBand(): void {
    nebulaLayer?.setBand(wavelengthBand)
    molecularCloudLayer?.setBand(wavelengthBand)
    bubbleLayer?.setBand(wavelengthBand)
    clusterLayer?.setBand(wavelengthBand)
    faintClouds.setBand(wavelengthBand)
    milkyWay.setBand(wavelengthBand)
    updateStarColors()
  }

  if (wavelengthBand !== 'visible') applyWavelengthBand()
  updatePresentation()
  updateEarthOrbitVisibility()
  updateOortCloudVisibility()
  setVisibilityCone(options.visibilityCone ?? null)
  if (initialEarthOrbitDate) positionEarthMarker(initialEarthOrbitDate)
  container.dataset.milkyWayVisible = String(milkyWayVisible)
  container.dataset.simulationYears = '0'
  labelLayer.dataset.nameBudget = String(labelLimit)
  milkyWay.setVisible(milkyWayVisible)
  resize()
  requestRender()
  container.dataset.ready = 'true'

  return {
    getViewState() {
      return {
        position: camera.position.toArray() as [number, number, number],
        target: controls.target.toArray() as [number, number, number],
        home,
        observerRollRadians: observerViewEnabled && observerViewAnchorIndex !== null ? observerRoll() : 0,
        observerZoom,
      }
    },
    select,
    batch: holdPresentation,
    distanceBetween(firstId, secondId) {
      const first = starsById.get(firstId)
      const second = starsById.get(secondId)
      return first && second ? pickable[first.index]!.position.distanceTo(pickable[second.index]!.position) : null
    },
    objectPosition(id) {
      const entry = starsById.get(id)
      return entry ? pickable[entry.index]!.position.clone() : null
    },
    faceObserver(direction, up, magnification) {
      if (!observerViewEnabled) return
      stopCameraMotion()
      // A flight in progress ends in this direction instead of on the selected object.
      if (observerFlight) observerFlight.focus = null
      observerFacingPending = false
      if (up) {
        observerUp.copy(up)
        setOrbitUp(observerUp)
      }
      applyObserverDirection(direction)
      applyObserverRollFrame()
      applyObserverZoom(magnification)
      requestRender()
    },
    stepObserver(offset) {
      if (!observerViewEnabled) return
      observerStep.copy(offset)
      syncObserverCamera()
      requestRender()
    },
    setOverlay(draw) {
      overlay = draw
      requestRender()
    },
    photograph(pose) {
      return new Promise((resolve) => {
        photographs.push({ pose, resolve })
        requestRender()
      })
    },
    setControlsEnabled(enabled) {
      controls.enabled = enabled
    },
    setReference(id) {
      const reference = starsById.get(id)
      if (!reference || reference.index === referenceIndex) return
      referenceIndex = reference.index
      if (originAlwaysVisible && starPaints) updateStarColors()
      measureReferenceDistances()
      positionReferenceFrame()
      select(selectedId, false)
      requestRender()
    },
    setObserverView,
    rollObserverView,
    setObserverZoom,
    setObserverFrame,
    reset,
    showHome,
    setCameraView,
    setAutoRotation(speed) {
      controls.autoRotate = speed !== 0
      controls.autoRotateSpeed = speed
      if (speed !== 0) home = false
      requestRender()
    },
    setObjectDistanceLimit(distanceLy) {
      // Infinity is the unlimited last step; NaN fails the comparison.
      if (!(distanceLy >= 5)) return
      if (distanceLy === objectDistanceLimitLy) return
      objectDistanceLimitLy = distanceLy
      applyOrbitLimit()
      updatePresentation()
      requestRender()
    },
    setObjectFilter(keys) {
      const nextKeys = new Set(keys.filter(isFilterKey))
      if (nextKeys.size === visibleKeys.size && [...nextKeys].every((key) => visibleKeys.has(key))) return
      visibleKeys = nextKeys
      updatePresentation()
      requestRender()
    },
    setObjectPredicate(predicate) {
      if (predicate === objectPredicate) return
      objectPredicate = predicate
      updateRingsShown()
      updatePresentation()
      requestRender()
    },
    setObjectHighlight(enabled) {
      if (enabled === objectHighlight) return
      objectHighlight = enabled
      updateRingsShown()
      requestRender()
    },
    setObjectRings(predicate) {
      if (predicate === ringPredicate) return
      ringPredicate = predicate
      updateRingsShown()
      updatePresentation()
      requestRender()
    },
    setFaintHighlight(enabled) {
      if (enabled === faintHighlight) return
      faintHighlight = enabled
      updateRingsShown()
      requestRender()
    },
    setOriginAlwaysVisible(enabled) {
      if (enabled === originAlwaysVisible) return
      originAlwaysVisible = enabled
      if (starPaints) updateStarColors()
      updatePresentation()
      requestRender()
    },
    setLabelLimit(limit) {
      if (!Number.isFinite(limit) || limit < 0 || limit > 140 || limit % 20 !== 0 || limit === labelLimit) return
      labelLimit = limit
      labelLayer.dataset.nameBudget = String(limit)
      ordinaryLayoutDirty = true
      requestRender()
    },
    setLabelStyle(style) {
      const futuristic = style === 'futuristic'
      if (futuristic === futuristicLabels) return
      futuristicLabels = futuristic
      labelLayer.classList.toggle('is-futuristic', futuristic)
      // The box's padding changes every name's size, and the leaders' corners replace the side positions.
      invalidateLabelSizes()
    },
    setMotionArrowsVisible(visible) {
      if (visible === motionArrowsVisible) return
      motionArrowsVisible = visible
      invalidateProjection()
      ordinaryLayoutDirty = true
      requestRender()
    },
    setEarthOrbitDate(date) {
      if (date !== null && !Number.isFinite(date.getTime())) return
      earthOrbitEnabled = date !== null
      updateEarthOrbitVisibility()
      if (date) positionEarthMarker(date)
      else {
        delete container.dataset.earthOrbitDate
        delete container.dataset.earthEclipticLongitudeDeg
      }
      visibilityConeDate = date ?? new Date()
      if (visibilityConeView) setVisibilityCone(visibilityConeView)
      // The zenith moves with the date, like the cone.
      if (observerFrame) setObserverFrame(observerFrame)
      else updateSolarSystemSky()
      requestRender()
    },
    setGalacticOrbit(orbit, frame = false) {
      if (galacticOrbitLine) {
        mapGuides.remove(galacticOrbitLine)
        galacticOrbitLine.geometry.dispose()
        galacticOrbitLine.material.dispose()
        galacticOrbitLine = null
      }
      if (orbit) {
        mapGuides.add(galacticOrbitLine = createGalacticOrbitLine(orbit.path))
        if (frame) frameGalacticOrbit(orbit)
      }
      setData(container, 'galacticOrbitVisible', String(orbit !== null))
      requestRender()
    },
    setMilkyWayVisible(visible) {
      if (visible === milkyWayVisible) return
      milkyWayVisible = visible
      container.dataset.milkyWayVisible = String(visible)
      milkyWay.setVisible(visible)
      applyOrbitLimit()
      // Galaxies themselves show and hide with their visuals.
      if (galaxyIndices.length > 0) updatePresentation()
      requestRender()
    },
    setOortCloudVisible(visible) {
      if (visible === oortCloudEnabled) return
      oortCloudEnabled = visible
      updateOortCloudVisibility()
      requestRender()
    },
    setLightFront(front) {
      if (front && !lightFrontLayer) scene.add((lightFrontLayer = createLightFrontLayer(haloTexture)).group)
      lightFront = front
      if (front) placeLightFront()
      else {
        if (lightFrontLayer) lightFrontLayer.group.visible = false
        starLightFront.w = 0
      }
      requestRender()
    },
    setVisibilityCone(view) {
      setVisibilityCone(view)
      requestRender()
    },
    setSolarSystemSkyVisible(visible) {
      if (visible === solarSystemSkyEnabled) return
      solarSystemSkyEnabled = visible
      updateSolarSystemSky()
      requestRender()
    },
    setConstellations(figures) {
      constellationsEnabled = figures !== null
      constellationFigures.setFigures(figures)
      updateSolarSystemSky()
      requestRender()
    },
    setMotionFrame(frame) {
      if ((frame !== 'galactic' && frame !== 'solar') || frame === motionFrame) return
      motionFrame = frame
      motions = stars.map((star) => displayMotionForStar(star, frame))
      updateYearlyMotions()
      applySimulationYears()
      ordinaryLayoutDirty = true
    },
    setMotionYears(years) {
      if (!MOTION_YEAR_OPTIONS.includes(years) || years === motionYears) return
      motionYears = years
      ordinaryLayoutDirty = true
      requestRender()
    },
    setFollowSelection(enabled) {
      if (enabled === followSelection) return
      followSelection = enabled
      captureFollowTarget()
      requestRender()
    },
    setSimulationPlaying(playing) {
      if (playing === simulationPlaying) return
      simulationPlaying = playing
      if (!playing) {
        if (simulationPending) applySimulationYears()
        updateSelectionGuides(true)
        lastSelectionDistanceUpdate = performance.now()
        ordinaryLayoutDirty = true
      }
      requestRender()
    },
    setSimulationYears(years) {
      if (!Number.isFinite(years) || Math.abs(years) > SIMULATION_YEAR_LIMIT || years === simulationYears) return
      const leftNow = (simulationYears === 0) !== (years === 0)
      simulationYears = years
      simulationPending = true
      followEarthAxis()
      if (leftNow) updateSolarSystemSky()
      requestRender()
    },
    setRenderStatsListener(listener) {
      renderStats?.dispose()
      const gl = renderer.getContext() as WebGL2RenderingContext
      renderStats = listener ? createRenderStats(gl, (stats) => {
        const { render, memory, programs } = renderer.info
        listener({
          ...stats,
          targetFps: targetRenderFps(powerSavingMode, measuredRefreshRate),
          refreshRate: measuredRefreshRate,
          width: canvas.width,
          height: canvas.height,
          pixelRatio: renderer.getPixelRatio(),
          // The canvas keeps the anti-aliasing its context was created with.
          multisampling: gl.getContextAttributes()?.antialias ?? false,
          powerSaving: powerSavingMode,
          drawCalls: render.calls,
          points: render.points,
          lines: render.lines,
          triangles: render.triangles,
          programs: programs?.length ?? 0,
          geometries: memory.geometries,
          textures: memory.textures,
          gpuBytes: gpuMemory!(),
          pageBytes: (performance as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? null,
        })
      }) : null
    },
    setHdNebulae(enabled) {
      nebulaLayer?.setHd(enabled)
      requestRender()
    },
    setPowerSavingMode(enabled) {
      if (enabled === powerSavingMode) return
      powerSavingMode = enabled
      nebulaLayer?.setLevelOfDetail(enabled ? 0.5 : 1)
      if (nebulaLayer) labelLayer.dataset.nebulaPuffCount = String(nebulaLayer.puffCount())
      molecularCloudLayer?.setPowerSaving(enabled)
      resetCadenceSamples()
      resize()
      requestRender()
    },
    setStarColorMode(mode) {
      if ((mode !== 'real' && mode !== 'exaggerated') || mode === starColorMode) return
      starColorMode = mode
      milkyWay.setColorMode(mode)
      updateStarColors()
      nebulaLayer?.setColorMode(mode)
      molecularCloudLayer?.setColorMode(mode)
      bubbleLayer?.setColorMode(mode)
      clusterLayer?.setColorMode(mode)
      faintClouds.setColorMode(mode)
      galacticCenter?.setColors(galacticCenterColors())
      requestRender()
    },
    setStarStyle(style) {
      if (!STAR_STYLES.includes(style) || style === starStyle) return
      starStyle = style
      setStarAppearanceStyle(style)
      milkyWay.setStarStyle(style)
      updateSolarSystemSky()
      updatePresentation()
      requestRender()
    },
    setStarBrightness(brightness) {
      if (!STAR_BRIGHTNESSES.includes(brightness) || brightness === starBrightness) return
      starBrightness = brightness
      crowdCoverage.value = starCrowdCoverage(brightness)
      updateNebulaExposure()
      updateSolarSystemSky()
      updatePresentation()
      requestRender()
    },
    setFaintStars(mode) {
      faintLift.value = mode === 'lifted' ? 1 : 0
      requestRender()
    },
    setShader(next) {
      if (!SHADERS.includes(next) || next === shader) return
      shader = next
      loadShader()
      requestRender()
    },
    setStarPaint(painter) {
      if (!painter && !starPaints) return
      starPaints = painter ? stars.map(painter) : null
      starPaintSized = starPaints?.some((paint) => paint.magnitude !== undefined) ?? false
      updateStarColors()
      updatePresentation()
      requestRender()
    },
    setWavelengthBand(band) {
      // The same band again may bring measured values that arrived after the viewer was built with it.
      if (band !== wavelengthBand && !reducedMotion.matches && !contextLost && !programsCompiling) bandCrossfade.capture(renderer, drawPasses)
      wavelengthBand = band
      computeWavelengthBand()
      applyWavelengthBand()
      updateNebulaExposure()
      // Same base, new magnitudes: recompute them and the label ranking.
      rankedBaseId = ''
      updatePresentation()
      requestRender()
    },
    setWavelengthBoost(enabled) {
      if (enabled === wavelengthBoost) return
      wavelengthBoost = enabled
      updateNebulaExposure()
      updatePresentation()
      requestRender()
    },
    setStarPaintZoomShrink(enabled) {
      starPaintZoomShrink = enabled
      requestRender()
    },
    setVisibility(observerId, limit, hideFainter) {
      const base = observerId === NOWHERE.id ? nowhere : starsById.get(observerId)?.star
      if (!base || !Number.isFinite(limit) || limit < 0 || limit > MAX_MAGNITUDE_LIMIT) return
      if (base === visibilityBaseStar && limit === magnitudeLimit && hideFainter === hideFainterObjects) return
      visibilityBaseStar = base
      visibilityBaseIndex = starsById.get(observerId)?.index ?? visibilityBaseIndex
      magnitudeLimit = limit
      hideFainterObjects = hideFainter
      updatePresentation()
      requestRender()
    },
    setVisibilityLocked(locked) {
      visibilityLocked = locked
    },
    setViewCenterInset(right, bottom = 0) {
      const to = { x: Math.round(right / 2), y: Math.round(bottom / 2) }
      const from = viewCenterTransition?.to ?? viewCenterOffset
      if (to.x === from.x && to.y === from.y) return
      viewCenterTransition = null
      if (reducedMotion.matches) applyViewCenterOffset(to)
      else viewCenterTransition = { from: viewCenterOffset, to, started: performance.now() }
      requestRender()
    },
    refreshObstacles,
    setDistanceUnit(unit) {
      if (unit === distanceUnit) return
      distanceUnit = unit
      updateGridScale(camera.position.distanceTo(visibilityBasePosition()))
      obstacleBoundsDirty = true
      if (selectionDistanceLabel) {
        selectionDistanceLabel.text.textContent = formatDistance(selectionDistanceLabel.measurement!.distancePc, unit)
        selectionDistanceLabel.width = 0
        selectionDistanceLabel.height = 0
      }
      ordinaryLayoutDirty = true
      requestRender()
    },
    setGridVisible(visible) {
      if (visible === grid.visible) return
      grid.visible = visible
      axisLines.visible = visible
      requestRender()
    },
    setSkyGrid(mode) {
      skyGrid.setMode(mode)
      requestRender()
    },
    setMapGuidesVisible(visible) {
      if (visible === mapGuides.visible) return
      mapGuides.visible = visible
      requestRender()
    },
    setSpaceship(next, labels, visibilityFromShip, brightness) {
      if (labels !== spaceshipLabels) {
        spaceshipLabels = labels
        ordinaryLayoutDirty = true
      }
      const fromShip = next?.piloting === true && visibilityFromShip
      const visibilityChanged = fromShip !== (spaceship !== null && spaceshipVisibility)
      spaceshipVisibility = fromShip
      spaceshipBrightness = brightness
      const previous = spaceship
      const wasCockpit = spaceshipCockpit
      if (next !== previous) {
        spaceshipFlight = null
        if (spaceshipCockpit) leaveSpaceshipCockpit()
      }
      spaceship = next
      if (previous && !next) {
        // Without a ship, orbit the selected object again; with none, a point just ahead of the former cockpit.
        if (selectedIndex >= 0) {
          focusFromCamera(pickable[selectedIndex]!.position.clone())
          captureFollowTarget('star')
        } else if (wasCockpit) applyFocusTarget(spaceshipDirection.subVectors(controls.target, camera.position).normalize().multiplyScalar(0.3).add(camera.position), camera.position.clone())
      }
      if (next?.piloting && !spaceshipCockpit && !spaceshipFlight?.boarding) {
        // A recreated viewer or a new ship starts in the cockpit; boarding a parked ship flies there.
        if (next === previous) startSpaceshipFlight(true)
        else enterSpaceshipCockpit()
      } else if (next && !next.piloting && (spaceshipCockpit || spaceshipFlight?.boarding)) {
        if (spaceshipCockpit) leaveSpaceshipCockpit()
        startSpaceshipFlight(false)
      }
      updateSpaceshipModel()
      syncStarGlare()
      if (visibilityChanged) {
        if (fromShip) syncObserverPoint(performance.now())
        updatePresentation()
      }
      container.dataset.spaceship = next ? next.piloting ? 'piloting' : 'parked' : 'off'
      requestRender()
    },
    setVisibilityPoint(point) {
      const switched = (point === null) !== (visibilityPoint === null)
      if (point) (visibilityPoint ??= new Vector3()).copy(point)
      else visibilityPoint = null
      if (!switched) return
      syncStarGlare()
      // Rate from the new base at once rather than after the next throttle interval; moving it re-rates by itself.
      spaceshipObserverTime = -Infinity
      syncObserverPoint(performance.now())
      if (rankedBaseId !== (observerPoint() ? spaceshipObserver.id : visibilityBaseStar.id)) updatePresentation()
      requestRender()
    },
    setSpaceshipInput(input) {
      spaceshipInput = input
      requestRender()
    },
    setNeighborhood(next) {
      const center = next && starsById.get(next.centerId)
      neighborhood = center ? { index: center.index, innerPc: next.innerPc, outerPc: next.outerPc } : null
      if (updateNeighborhoodMembership()) updatePresentation()
      neighborhoodSphere.visible = Boolean(center && next.spherePc > 0)
      if (neighborhoodSphere.visible) {
        if (!neighborhoodSphere.geometry.getAttribute('position')) {
          neighborhoodSphere.geometry.dispose()
          neighborhoodSphere.geometry = makeSkyGridGeometry('galactic', 25)
        }
        neighborhoodSphere.position.copy(pickable[center!.index]!.position)
        neighborhoodSphere.scale.setScalar(next!.spherePc)
      }
      requestRender()
    },
    setViewState(state) {
      if (observerViewEnabled || spaceshipCockpit || spaceshipFlight?.boarding) return
      spaceshipFlight = null
      const values = [...state.position, ...state.target]
      if (values.some((value) => !Number.isFinite(value))) return
      stopCameraMotion()
      camera.position.fromArray(state.position)
      controls.target.fromArray(state.target)
      const distance = camera.position.distanceTo(controls.target)
      controls.maxDistance = Math.max(controls.maxDistance, distance * 1.05)
      camera.far = Math.max(camera.far, controls.maxDistance * 5)
      camera.updateProjectionMatrix()
      camera.lookAt(controls.target)
      controls.update()
      home = state.home
      captureFollowTarget()
      invalidateProjection()
      requestRender()
    },
    dispose() {
      disposed = true
      focusTransition = null
      cancelRender()
      renderStats?.dispose()
      renderStats = null
      if (hoverFrame !== null) cancelAnimationFrame(hoverFrame)
      events.abort()
      observer.disconnect()
      obstacleObserver.disconnect()
      controls.removeEventListener('start', onControlsStart)
      controls.removeEventListener('end', onControlsEnd)
      controls.removeEventListener('change', onControlsChange)
      controls.dispose()
      mapGuides.remove(skyGrid.lines)
      skyGrid.dispose()
      mapGuides.remove(constellationFigures.lines)
      constellationFigures.dispose()
      distanceLabel.dispose()
      disposeGeometry(scene)
      arrowGeometry.dispose()
      arrowMaterial.dispose()
      nebulaLayer?.dispose()
      bandCrossfade.dispose()
      molecularCloudLayer?.dispose()
      scenePass?.dispose()
      bubbleLayer?.dispose()
      lightFrontLayer?.dispose()
      clusterLayer?.dispose()
      galacticCenter?.dispose()
      faintClouds.dispose()
      spaceshipModel?.dispose()
      dotTexture.dispose()
      earthOrbit.dispose()
      galacticOrbitLine?.geometry.dispose()
      galacticOrbitLine?.material.dispose()
      oortCloud.dispose()
      visibilityCone.dispose()
      solarSystemSky.dispose()
      haloTexture.dispose()
      ringTexture.dispose()
      milkyWay.dispose()
      renderer.renderLists.dispose()
      canvas.remove()
      axisLayer.remove()
      labelLayer.remove()
      delete container.dataset.ready
      delete container.dataset.gridSpacingPc
      delete container.dataset.gridHalfSizePc
      delete container.dataset.earthOrbitVisible
      delete container.dataset.galacticOrbitVisible
      delete container.dataset.oortCloudVisible
      delete container.dataset.visibilityConeVisible
      delete container.dataset.earthOrbitDate
      delete container.dataset.earthEclipticLongitudeDeg
      delete container.dataset.earthOrbitRadiusPc
      delete container.dataset.referenceId
      delete container.dataset.observerView
      delete container.dataset.observerZoom
      delete container.dataset.milkyWayReady
      delete container.dataset.milkyWayVisible
      delete container.dataset.simulationYears
      delete container.dataset.followTarget
      delete container.dataset.spaceship
      delete labelLayer.dataset.molecularCloudCount
      delete labelLayer.dataset.cloudGas
      delete labelLayer.dataset.bubbleTriangleCount
      delete labelLayer.dataset.faintCloudHiddenCount
    },
  }
}
