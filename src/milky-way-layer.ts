import { BackSide, BoxGeometry, Color, Group, LinearFilter, Mesh, RepeatWrapping, ShaderMaterial, SRGBColorSpace, Texture, Vector2, Vector3, type Camera, type WebGLRenderer } from 'three'
import { galacticToWorld, LIGHT_YEARS_PER_PARSEC, type StarColorMode } from './astronomy'
import type { GalaxyLayer } from './galaxy-layer'
import type { Star } from './catalog-model'
import type { StarStyle } from './star-appearance'
import milkyWayAvifUrl from './assets/milky-way.avif'
import milkyWayJpegUrl from './assets/milky-way.jpg'
import gammaPanoramaUrl from './assets/wavelength/gamma.avif'
import xRayPanoramaUrl from './assets/wavelength/x-ray.avif'
import farInfraredPanoramaUrl from './assets/wavelength/far-infrared.avif'
import radioPanoramaUrl from './assets/wavelength/radio.avif'
import { wavelengthBandColor, type WavelengthBandId } from './wavelength-vision'

/** Basic draws the Galaxy as soft puffs of light and dust; Detailed marches its glow, clouds and lights. */
export type MilkyWayStyle = 'basic' | 'detailed'

export interface MilkyWayLayer {
  /** The sky panorama near the Sun and, beyond, the model of the Galaxy and its neighbors. */
  group: Group
  setVisible(visible: boolean): void
  setColorMode(mode: StarColorMode): void
  /** Shows the models in the selected wavelength band. */
  setBand(band: WavelengthBandId): void
  /** Realistic stars remove the panorama's own star peaks, which blur into blobs when magnified. */
  setStarStyle(style: StarStyle): void
  setStyle(style: MilkyWayStyle): void
  /** Crossfades from the Sun's sky panorama to the galaxy models as the camera leaves the Sun. */
  setSunDistance(distancePc: number): void
  /** Sorts the galaxy models and picks their detail for the coming frame. */
  update(camera: Camera): void
  /** Draws the Milky Way's glow ahead of the frame. */
  renderOffscreen(renderer: WebGLRenderer, camera: Camera): void
  setViewportHeight(pixels: number, pixelRatio: number): void
  /** Fades the sky under telescope magnification, to 63% at 1.6×, 25% at 4× and 4% at 10×, so its own stars do not swell into blobs. */
  setMagnification(zoom: number): void
  /** Dims the sky like the stars while the eye adapts to a bright star. */
  setExposure(exposure: number): void
  /** Reload after a restored WebGL context: the decoded panorama is not retained after upload. */
  reload(): void
  /** Advances the fade-in; returns true while another frame is needed. */
  updateFade(time: number): boolean
  dispose(): void
}

const FADE_MS = 800
const PANORAMA_INTENSITY = 0.12
// The panorama is the real sky, but only as seen from the Sun. Between these distances it gives way to the model
// of the Galaxy and to the other galaxies, which it already shows, so none is ever drawn twice.
const PANORAMA_FADE_PC = [300, 2_500].map((ly) => ly / LIGHT_YEARS_PER_PARSEC) as [number, number]
// The Basic model is coarser: the photograph stays longer, and the model builds up farther out.
const BASIC_PANORAMA_FADE_PC = [2_000, 15_000].map((ly) => ly / LIGHT_YEARS_PER_PARSEC) as [number, number]
// Each version of the Milky Way is its own chunk, fetched only when chosen.
const MILKY_WAY_VERSIONS = { basic: () => import('./milky-way-basic'), detailed: () => import('./milky-way') }
/** The Galaxy model takes a moment to build. Start before it is needed. */
const GALAXY_LOAD_PC = PANORAMA_FADE_PC[0] / 2
export const GALAXY_FADE_PC = [3_000, 40_000].map((ly) => ly / LIGHT_YEARS_PER_PARSEC) as [number, number]
/** From the Sun, the catalog's stars and nebulae dissolve into the Galaxy model between 200,000 and 500,000 ly. */
export const CATALOG_FADE_PC = [200_000, 500_000].map((ly) => ly / LIGHT_YEARS_PER_PARSEC) as [number, number]
/** From the Sun, where the Galaxy is half built up (about 11,000 ly): galaxy names take label priority over stars beyond it. */
export const GALAXY_LABEL_PRIORITY_PC = Math.sqrt(GALAXY_FADE_PC[0] * GALAXY_FADE_PC[1])

/** Smoothstep over the logarithm of distance, so each zoom step changes the fade alike. */
export function distanceFade(distancePc: number, [start, end]: readonly [number, number]): number {
  const t = Math.min(1, Math.max(0, Math.log(distancePc / start) / Math.log(end / start)))
  return t * t * (3 - 2 * t)
}

/** The panorama's brightness under magnification: past the telescope's 4× its stars swell faster than 1/zoom dims them. */
const zoomFade = (zoom: number) => zoom <= 4 ? 1 / zoom : 4 / zoom ** 2

// Near the Sun the panorama stands in for the other galaxies. It shows those wider than about 2.5°,
// the Magellanic Clouds and Andromeda. Their models make up only the light magnification takes from it.
const PHOTOGRAPHED_RAD = 2.5 * Math.PI / 180
// The Sagittarius dwarf, some 30° across behind the bulge, keeps no model there: its stars would swell into blobs.
const SURROUNDING_RAD = 20 * Math.PI / 180
// Its 4′ pixels blur the smaller ones to faint smudges. Their models fade in from a few pixels on screen.
const RESOLVED_PX: [number, number] = [3, 9]

/** How much of a galaxy's model shows near the Sun, where the panorama cannot resolve it or magnification dims it. */
export function resolvedShare(radiusPc: number, distancePc: number, pixelsPerRadian: number, zoom: number): number {
  const width = 2 * radiusPc / distancePc
  if (width > SURROUNDING_RAD) return 0
  return width < PHOTOGRAPHED_RAD ? distanceFade(width * pixelsPerRadian, RESOLVED_PX) : 1 - zoomFade(zoom)
}

const saturationForMode = (mode: StarColorMode) => mode === 'exaggerated' ? 1.3 : 1

// A 1×1 AVIF: browsers that cannot decode it receive the JPEG instead of downloading both.
const AVIF_PROBE = 'data:image/avif;base64,AAAAHGZ0eXBhdmlmAAAAAG1pZjFhdmlmbWlhZgAAANZtZXRhAAAAAAAAACFoZGxyAAAAAAAAAABwaWN0AAAAAAAAAAAAAAAAAAAAACJpbG9jAAAAAERAAAEAAQAAAAAA+gABAAAAAAAAAB4AAAAjaWluZgAAAAAAAQAAABVpbmZlAgAAAAABAABhdjAxAAAAAA5waXRtAAAAAAABAAAAVmlwcnAAAAA4aXBjbwAAAAxhdjFDgSACAAAAABRpc3BlAAAAAAAAAAEAAAABAAAAEHBpeGkAAAAAAwgICAAAABZpcG1hAAAAAAAAAAEAAQOBAgMAAAAmbWRhdBIACgc4AAbQENBpMhEZQmMEwAA0AAAAkEDJHGFCvg=='

function supportsAvif(): Promise<boolean> {
  const image = new Image()
  image.src = AVIF_PROBE
  return image.decode().then(() => image.naturalWidth === 1, () => false)
}

async function loadPanorama(url: string): Promise<ImageBitmap> {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`Could not load the Milky Way panorama (${response.status}).`)
  // Decode off the main thread, rather than synchronously during the WebGL upload.
  // WebGL ignores UNPACK_FLIP_Y for bitmaps, so orient it here as Three.js would.
  return createImageBitmap(await response.blob(), { imageOrientation: 'flipY', premultiplyAlpha: 'none' })
}

/** An equirectangular sky texture that wraps in longitude; the decoded image is closed once the GPU holds it. */
function panoramaTexture(image: ImageBitmap): Texture<ImageBitmap> {
  const texture = new Texture(image)
  texture.flipY = false
  texture.wrapS = RepeatWrapping
  texture.generateMipmaps = false
  texture.minFilter = LinearFilter
  texture.magFilter = LinearFilter
  texture.onUpdate = () => image.close()
  texture.needsUpdate = true
  return texture
}

// `shown` lets a rebuilt viewer reuse the shared texture without fading in again.
interface Panorama { texture: Texture<ImageBitmap>; width: number; height: number; shown: boolean }

// The panorama is large: upload it once for the shared renderer, across viewer
// rebuilds. Its ~50 MB decoded copy is closed once the GPU holds the texture.
let texturePromise: Promise<Panorama> | undefined
function loadMilkyWayTexture(): Promise<Panorama> {
  texturePromise ??= supportsAvif().then((avif) => avif
    ? loadPanorama(milkyWayAvifUrl).catch(() => loadPanorama(milkyWayJpegUrl))
    : loadPanorama(milkyWayJpegUrl)).then((image) => {
    const texture = panoramaTexture(image)
    texture.colorSpace = SRGBColorSpace
    return { texture, width: image.width, height: image.height, shown: false }
  })
  const pending = texturePromise
  pending.catch(() => {
    if (texturePromise === pending) texturePromise = undefined
  })
  return pending
}

// All-sky survey maps outside visible light (scripts/author-wavelength-panoramas.py): red holds the band's
// longer-wavelength survey, green its shorter one. Each loads the first time its band is shown.
const BAND_PANORAMAS: Partial<Record<WavelengthBandId, string>> = {
  gamma: gammaPanoramaUrl, 'x-ray': xRayPanoramaUrl, 'far-infrared': farInfraredPanoramaUrl, radio: radioPanoramaUrl,
}
// The survey maps span their full range, unlike the dim photograph, so they need more gain.
const BAND_PANORAMA_GAIN = 1.2
const bandTextures = new Map<WavelengthBandId, Promise<Texture<ImageBitmap>>>()
function loadBandTexture(band: WavelengthBandId): Promise<Texture<ImageBitmap>> | undefined {
  const url = BAND_PANORAMAS[band]
  if (!url) return undefined
  let pending = bandTextures.get(band)
  if (!pending) {
    // Survey intensities are data, not display colors, so they stay without a color space.
    pending = loadPanorama(url).then(panoramaTexture)
    bandTextures.set(band, pending)
    pending.catch(() => bandTextures.delete(band))
  }
  return pending
}

function releaseBandTextures(contextLost = false): void {
  for (const pending of bandTextures.values()) {
    void pending.then((texture) => {
      if (!contextLost) texture.dispose()
      texture.image.close()
    }, () => undefined)
  }
  bandTextures.clear()
}

function releaseMilkyWayTexture(contextLost = false): void {
  const pending = texturePromise
  texturePromise = undefined
  void pending?.then(({ texture }) => {
    // A lost context already freed the GPU copy; deleting it there only raises a WebGL error.
    if (!contextLost) texture.dispose()
    texture.image.close()
  }, () => undefined)
}

// Sample the equirectangular panorama directly rather than asking Three.js
// to expand it into six equally large cube faces. Besides saving GPU memory,
// this preserves its exact Galactic orientation: the centre points toward
// Galactic x, north is +world y, and increasing longitude points toward
// -world z, matching galacticToWorld().
export function createMilkyWayLayer(
  mode: StarColorMode, maxTextureSize: number, reducedMotion: MediaQueryList,
  onLoad: (ready: boolean | null) => void, onGalaxyLoad: () => void, galaxies: readonly Star[] = [],
): MilkyWayLayer {
  const uniforms = {
    map: { value: null as Texture | null },
    texelSize: { value: new Vector2() },
    intensity: { value: PANORAMA_INTENSITY },
    saturation: { value: saturationForMode(mode) },
    peakSuppression: { value: 0.25 },
    opacity: { value: 1 },
    distanceOpacity: { value: 1 },
    bandMap: { value: null as Texture | null },
    bandMix: { value: 0 },
    bandShort: { value: new Color() },
    bandLong: { value: new Color() },
  }
  const mesh = new Mesh(new BoxGeometry(1, 1, 1), new ShaderMaterial({
    uniforms,
    side: BackSide,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    vertexShader: `
      varying vec3 worldDirection;
      #include <common>
      void main() {
        worldDirection = transformDirection(position, modelMatrix);
        #include <begin_vertex>
        #include <project_vertex>
        gl_Position.z = gl_Position.w;
      }
    `,
    fragmentShader: `
      uniform sampler2D map;
      uniform vec2 texelSize;
      uniform float intensity;
      uniform float saturation;
      uniform float peakSuppression;
      uniform float opacity;
      uniform float distanceOpacity;
      uniform sampler2D bandMap;
      uniform float bandMix;
      uniform vec3 bandShort;
      uniform vec3 bandLong;
      varying vec3 worldDirection;
      #include <common>
      // The photograph is turned 3.8° against the catalog sky and sits 4′ north of it.
      // Fitted to 1,500 naked-eye stars, to within one of its 4′ pixels.
      const mat3 photoAlignment = mat3(
        0.9979764, 0.0305487, 0.0557671,
        -0.0295325, 0.9993840, -0.0189570,
        -0.0563119, 0.0172717, 0.9982638
      );
      void main() {
        vec3 direction = normalize(worldDirection);
        vec2 uv = equirectUv(direction);
        if (bandMix > 0.5) {
          vec2 surveys = texture2D(bandMap, uv).rg;
          vec3 bandColor = (surveys.r * bandLong + surveys.g * bandShort) * intensity * ${BAND_PANORAMA_GAIN.toFixed(1)};
          gl_FragColor = vec4(bandColor, max(max(bandColor.r, bandColor.g), bandColor.b));
          #include <colorspace_fragment>
          gl_FragColor *= distanceOpacity;
          return;
        }
        uv = equirectUv(photoAlignment * direction) + vec2(0.0, 0.000443);
        vec3 panorama = texture2D(map, uv).rgb;
        // Reduce tiny star peaks without blurring the broad dust lanes.
        vec3 nearby = 0.25 * (
          texture2D(map, uv + vec2(texelSize.x, 0.0)).rgb +
          texture2D(map, uv - vec2(texelSize.x, 0.0)).rgb +
          texture2D(map, uv + vec2(0.0, texelSize.y)).rgb +
          texture2D(map, uv - vec2(0.0, texelSize.y)).rgb
        );
        panorama -= peakSuppression * max(panorama - nearby, vec3(0.0));
        float luminance = dot(panorama, vec3(0.2126, 0.7152, 0.0722));
        vec3 skyColor = max(mix(vec3(luminance), panorama, saturation), vec3(0.0)) * intensity;
        // Keep empty sky transparent so the DOM axis captions behind the
        // canvas remain visible, while preserving the same color over black.
        float skyAlpha = max(max(skyColor.r, skyColor.g), skyColor.b);
        gl_FragColor = vec4(skyColor, skyAlpha);
        #include <colorspace_fragment>
        gl_FragColor *= opacity * distanceOpacity;
      }
    `,
  }))
  const group = new Group()
  mesh.frustumCulled = false
  mesh.renderOrder = -1
  mesh.visible = false
  mesh.onBeforeRender = (_renderer, _scene, activeCamera) => {
    mesh.matrixWorld.copyPosition(activeCamera.matrixWorld)
  }
  group.add(mesh)
  let visible = false
  let magnification = 1
  let exposure = 1
  let requested: Promise<Panorama> | undefined
  let disposed = false
  let fadeStarted: number | null = null
  let fading = false
  let colorMode = mode
  let viewportHeight = 1, pixelRatio = 1
  let sunDistance = 0
  let gain = 1
  let panoramaFailed = false
  let style: MilkyWayStyle = 'detailed'
  let galaxy: GalaxyLayer | null = null
  let galaxyRequested = false
  // Whether a galaxy in view needs its model near the Sun, checked until the models are built.
  let resolvable = false
  const galaxyCenters = galaxies.flatMap((star) => star.galaxy ? [{ center: galacticToWorld(star), radius: star.galaxy.model_radius_pc }] : [])
  const cameraPosition = new Vector3(), point = new Vector3()
  let band: WavelengthBandId = 'visible'
  let bandRequested: Promise<Texture> | undefined

  function updateMeshVisibility(): void {
    const map = band === 'visible' ? uniforms.map.value : uniforms.bandMap.value
    mesh.visible = visible && map !== null && uniforms.distanceOpacity.value > 0
  }

  function loadBand(): void {
    const pending = band === 'visible' ? undefined : loadBandTexture(band)
    bandRequested = pending
    uniforms.bandMap.value = null
    updateMeshVisibility()
    pending?.then((texture) => {
      if (disposed || pending !== bandRequested) return
      uniforms.bandMap.value = texture
      updateMeshVisibility()
      // Like a loaded galaxy model, a new texture needs a frame.
      onGalaxyLoad()
    }, () => undefined)
  }

  // Generated on first need from a small separate module; never fetched while galaxies are hidden.
  function updateGalaxy(): void {
    // Some bands have no survey of the sky. The model stands in for those, and for a photograph that failed to load.
    const hasPanorama = band === 'visible' ? !panoramaFailed : band in BAND_PANORAMAS
    const share = hasPanorama ? distanceFade(sunDistance, style === 'basic' ? BASIC_PANORAMA_FADE_PC : PANORAMA_FADE_PC) : 1
    uniforms.distanceOpacity.value = 1 - share
    uniforms.intensity.value = PANORAMA_INTENSITY * gain
    updateMeshVisibility()
    const opacity = visible ? share * gain : 0
    const home = style === 'basic' && visible ? distanceFade(sunDistance, GALAXY_FADE_PC) * gain : opacity
    // Models the panorama cannot resolve keep their brightness under magnification: they have no stars to swell.
    if (galaxy) galaxy.setOpacity(home, opacity, visible ? (1 - share) * exposure ** 0.25 : 0)
    else if (visible && (share > 0 || sunDistance > GALAXY_LOAD_PC || resolvable) && !galaxyRequested) {
      galaxyRequested = true
      const requested = style
      Promise.all([import('./galaxy-layer'), MILKY_WAY_VERSIONS[requested]()]).then(([{ createGalaxyLayer }, { createMilkyWay }]) => {
        if (disposed) return
        if (requested !== style) {
          galaxyRequested = false
          updateGalaxy()
          return
        }
        galaxy = createGalaxyLayer(colorMode, galaxies, createMilkyWay(colorMode, galaxies), onGalaxyLoad)
        galaxy.setViewportHeight(viewportHeight, pixelRatio)
        galaxy.setBand(band)
        group.add(galaxy.group)
        updateGalaxy()
        onGalaxyLoad()
      }, () => { galaxyRequested = false })
    }
  }

  function updateBrightness(): void {
    // The wide glow outlasts the faint stars: it stays visible some 20 ly from a supergiant, and only a sun close by hides it.
    const next = exposure ** 0.25 * zoomFade(magnification)
    if (next === gain) return
    gain = next
    updateGalaxy()
  }

  function load(): void {
    if (uniforms.map.value) return
    const pending = loadMilkyWayTexture()
    if (pending === requested) return
    requested = pending
    pending.then((panorama) => {
      const { texture, width, height } = panorama
      // Ignore a load that was released, superseded, or outlived this viewer.
      if (disposed || pending !== requested || pending !== texturePromise) return
      fading = !panorama.shown && !reducedMotion.matches
      fadeStarted = null
      uniforms.opacity.value = fading ? 0 : 1
      panorama.shown = true
      uniforms.map.value = texture
      panoramaFailed = false
      const textureWidth = Math.min(width, maxTextureSize)
      const textureHeight = height * textureWidth / width
      uniforms.texelSize.value.set(1 / textureWidth, 1 / textureHeight)
      updateMeshVisibility()
      onLoad(true)
    }, () => {
      if (disposed || pending !== requested) return
      requested = undefined
      panoramaFailed = true
      updateGalaxy()
      onLoad(false)
    })
  }

  // Free the GPU texture while hidden; showing the layer again reloads it from the HTTP cache.
  // A rebuilt viewer that starts hidden also frees the texture shared by its predecessor.
  function release(contextLost = false): void {
    const loaded = requested !== undefined || uniforms.map.value !== null
    requested = undefined
    uniforms.map.value = null
    mesh.visible = false
    releaseMilkyWayTexture(contextLost)
    bandRequested = undefined
    uniforms.bandMap.value = null
    releaseBandTextures(contextLost)
    if (loaded) onLoad(null)
  }

  return {
    group,
    setVisible(next) {
      visible = next
      if (next) {
        load()
        loadBand()
      } else release()
      updateGalaxy()
    },
    setColorMode(next) {
      colorMode = next
      uniforms.saturation.value = saturationForMode(next)
      galaxy?.setColorMode(next)
    },
    setBand(next) {
      // The same band again only recolors; reloading would blank the panorama until its texture is back.
      const reload = next !== band || !uniforms.bandMap.value
      band = next
      galaxy?.setBand(next)
      uniforms.bandMix.value = next === 'visible' ? 0 : 1
      wavelengthBandColor(next, 0, uniforms.bandShort.value)
      wavelengthBandColor(next, 1, uniforms.bandLong.value)
      if (visible && reload) loadBand()
      updateGalaxy()
    },
    setStarStyle(next) {
      uniforms.peakSuppression.value = next === 'exaggerated' ? 0.25 : 1
    },
    setStyle(next) {
      if (next === style) return
      style = next
      // Built again on next need, like the first time. A version still loading is set aside for the new one.
      if (galaxy) {
        group.remove(galaxy.group)
        galaxy.dispose()
        galaxy = null
        galaxyRequested = false
      }
      updateGalaxy()
    },
    setSunDistance(distance) {
      sunDistance = distance
      updateGalaxy()
    },
    update(camera) {
      if (!galaxy && visible) {
        const pixelsPerRadian = camera.projectionMatrix.elements[5]! * viewportHeight / 2
        cameraPosition.setFromMatrixPosition(camera.matrixWorld)
        const next = galaxyCenters.some(({ center, radius }) => {
          point.copy(center).project(camera)
          return Math.abs(point.x) < 1 && Math.abs(point.y) < 1 && point.z < 1
            && resolvedShare(radius, center.distanceTo(cameraPosition), pixelsPerRadian, magnification) > 0
        })
        if (next !== resolvable) {
          resolvable = next
          updateGalaxy()
        }
      }
      galaxy?.update(camera)
    },
    renderOffscreen(renderer, camera) {
      galaxy?.renderOffscreen(renderer, camera)
    },
    setViewportHeight(pixels, ratio) {
      viewportHeight = pixels
      pixelRatio = ratio
      galaxy?.setViewportHeight(pixels, ratio)
    },
    setMagnification(zoom) {
      magnification = zoom
      updateBrightness()
    },
    setExposure(next) {
      exposure = next
      updateBrightness()
    },
    reload() {
      galaxy?.invalidate()
      release(true)
      if (visible) {
        load()
        loadBand()
      }
    },
    updateFade(time) {
      if (!fading || !mesh.visible) return false
      fadeStarted ??= time
      const progress = Math.min(1, (time - fadeStarted) / FADE_MS)
      uniforms.opacity.value = progress * progress * (3 - 2 * progress)
      fading = progress < 1
      return fading
    },
    dispose() {
      disposed = true
      mesh.geometry.dispose()
      mesh.material.dispose()
      galaxy?.dispose()
    },
  }
}
