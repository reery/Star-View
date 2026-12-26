import {
  AmbientLight, BufferGeometry, Color, DirectionalLight, DoubleSide, Float32BufferAttribute, HalfFloatType, MathUtils, Mesh, MeshStandardMaterial, OrthographicCamera,
  PCFShadowMap, RepeatWrapping, RingGeometry, Scene, ShaderMaterial, SphereGeometry, SRGBColorSpace, TextureLoader, Vector2, Vector3, WebGLRenderer, WebGLRenderTarget,
  type Texture,
} from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import mercuryMap from './assets/planets/mercury-surface-map.webp'
import venusMap from './assets/planets/venus-cloud-map.jpg'
import earthMap from './assets/planets/earth-global-map.jpg'
import marsMap from './assets/planets/mars-surface-map.jpg'
import jupiterMap from './assets/radius-comparison/jupiter-map.webp'
import saturnMap from './assets/planets/saturn-cloud-atlas.webp'
import saturnRingMap from './assets/planets/saturn-rings.png'
import saturnMeshUrl from './assets/planets/saturn-mesh.json?url'
import { loadJsonData } from './json-data'
import uranusMap from './assets/planets/uranus-cloud-map.jpg'
import neptuneMap from './assets/planets/neptune-cloud-map.jpg'
import plutoMap from './assets/small-bodies/pluto-map.jpg'
import moonMap from './assets/moons/moon-surface-map.jpg'
import { MOON_RADIUS_KM } from './solar-system-sky'
import { solarPlanetDescriptionForId as planetDescriptionForId } from './planet-properties'
import { smallBodies } from './small-body-properties'
import type { GlobeBand } from './globe-bands'

export interface GlobeAppearance {
  readonly name: string
  readonly map: string
  readonly model?: string
  readonly description: string
  readonly credit: string
  readonly roughness: number
  readonly mapBlend: number
  readonly tint: string
  /** Sizes a globe in comparisons; planets use their reviewed radius. */
  readonly meanRadiusKm?: number
}

const appearances: Record<string, GlobeAppearance> = {
  pluto: {
    name: 'Pluto', map: plutoMap, roughness: 1, mapBlend: 1, tint: '#ffffff',
    description: 'New Horizons surface imagery in approximate natural color. The non-encounter hemisphere has lower resolution; the unobserved southern cap fades into a plain neutral tone.',
    credit: 'NASA / JHUAPL / SwRI / VTAD · texture from NASA’s Pluto model (2023 archive). Approximate photographic color, not a calibrated global true-color map. The south was in polar night and not observed: near the edge of the imagery (13° to 36° S) the surface is progressively blurred into Pluto’s average map color, which shows no real terrain. Lighting and orientation are illustrative.',
  },
  mercury: {
    name: 'Mercury', map: mercuryMap, roughness: 0.62, mapBlend: 1, tint: '#ffffff',
    description: 'Cratered surface from MESSENGER imagery.',
    credit: 'NASA / JHUAPL · MESSENGER global monochrome mosaic. Illustrative lighting and orientation.',
  },
  venus: {
    name: 'Venus', map: venusMap, roughness: 1, mapBlend: 0.04, tint: '#fffdf1',
    description: 'Opaque, pale clouds in approximate visible-light color.',
    credit: 'NASA / JPL-Caltech / David Seal · illustrative cloud map repeated from a visible-light Mariner 10 image. Color and contrast softened to approximate the human-eye view; not a measured global cloud map.',
  },
  earth: {
    name: 'Earth', map: earthMap, roughness: 1, mapBlend: 1, tint: '#ffffff', meanRadiusKm: planetDescriptionForId('earth')!.meanRadiusKm,
    description: 'Blue oceans, continents, ice and white clouds from NASA’s Blue Marble composite.',
    credit: 'NASA / GSFC / Reto Stöckli / Robert Simmon · Blue Marble (2002), composed from satellite observations of land, ocean, ice and clouds taken at different times. Ocean tones lightened toward NASA’s Artemis II “Hello, World” photograph; approximate photographic color, not a calibrated measurement. Static composite, not current weather. Illustrative lighting and orientation.',
  },
  mars: {
    name: 'Mars', map: marsMap, roughness: 1, mapBlend: 1, tint: '#ffffff',
    description: 'Rust-red highlands, dark volcanic regions and white polar caps in approximate visible color.',
    credit: 'Caltech / JPL / USGS · global map from Viking images, processed at the USGS. Static map, not current weather or surface relief. Illustrative lighting and orientation.',
  },
  jupiter: {
    name: 'Jupiter', map: jupiterMap, roughness: 1, mapBlend: 1, tint: '#ffffff',
    description: 'Photographic cloud bands and the Great Red Spot on Jupiter’s oblate shape.',
    credit: 'NASA / ESA / A. Simon (GSFC) / M. H. Wong (UC Berkeley) · Hubble OPAL global map (2019). Unobserved caps above 80° latitude extend the nearest mapped clouds. Static composite, not current weather. Shape uses the 1-bar equatorial and polar radii; pale inner-limb scattering, lighting and orientation are illustrative.',
  },
  saturn: {
    name: 'Saturn', map: saturnMap, roughness: 1, mapBlend: 1, tint: '#ffffff',
    description: 'Pale cloud bands on Saturn’s oblate globe, surrounded by icy rings and the Cassini Division.',
    credit: 'NASA / VTAD · cloud atlas and ring texture extracted from NASA’s Saturn 3D model. Illustrative model textures, not a measured global weather map. Shape uses the 1-bar radii; rings share the planet’s physical scale. Lighting, shadows and orientation are illustrative.',
  },
  uranus: {
    name: 'Uranus', map: uranusMap, roughness: 1, mapBlend: 0, tint: '#abd5d3',
    description: 'Pale blue-green clouds on an oblate globe with its rotation axis tipped sideways.',
    credit: 'NASA / JPL-Caltech / David Seal · solid-color illustrative texture, tinted pale blue-green. Shape uses the 1-bar radii. Color, lighting and orientation are illustrative, guided by visible-light observations; not a measured cloud map or current weather. Faint rings are not rendered.',
  },
  neptune: {
    name: 'Neptune', map: neptuneMap, roughness: 1, mapBlend: 0.18, tint: '#a8cfd3',
    description: 'Soft blue-green clouds and subtle bands on Neptune’s oblate globe.',
    credit: 'NASA / JPL-Caltech / Don Davis · illustrative cloud texture with softened color and contrast, guided by the 2024 visible-color reconstruction of Irwin et al. Not a calibrated color measurement, observed global map or current weather. Shape uses the 1-bar radii; lighting and orientation are illustrative. Faint rings are not rendered.',
  },
}

export const earthGlobeAppearance = appearances.earth!
/** Compared with planets as well as shown in Earth's moon section. */
export const moonGlobeAppearance: GlobeAppearance = {
  name: 'Moon', map: moonMap, roughness: 1, mapBlend: 1, tint: '#ffffff', meanRadiusKm: MOON_RADIUS_KM,
  description: 'Lunar maria and cratered highlands from Lunar Reconnaissance Orbiter imagery.',
  credit: 'NASA’s Scientific Visualization Studio / Ernie Wright / LROC · 2025 CGI Moon Kit color composite. Color adjusted for visualization; polar gaps filled from laser-altimeter albedo. No surface relief is inferred. Lighting and orientation are illustrative.',
}

// Lift the map's almost-black, violet-blue water toward Artemis II's softer blue.
// Three.js decodes the sRGB map before this adjustment, so the lift is linear RGB.
const earthOceanLift = new Color('#315979').sub(new Color('#0a123b'))
const earthOceanFragment = `
  float blueDominance = (diffuseColor.b - max(diffuseColor.r, diffuseColor.g)) / max(diffuseColor.b, 0.0001);
  float oceanMask = smoothstep(0.2, 0.65, blueDominance) * smoothstep(0.002, 0.012, diffuseColor.b);
  diffuseColor.rgb += earthOceanLift * oceanMask * earthOceanAdjustment;
`

// Soften only the grazing-angle cloud detail, then add pale scattering inside
// the lit limb. Orthographic view normals keep the effect attached to the edge
// as the oblate globe rotates, including during size comparisons.
const jupiterCloudFragment = `
  #ifdef USE_MAP
    if (jupiterLimbHaze > 0.0) {
      float limb = pow(1.0 - clamp(abs(normalize(vNormal).z), 0.0, 1.0), 2.4);
      vec2 dx = dFdx(vMapUv) * 1.35;
      vec2 dy = dFdy(vMapUv) * 1.35;
      vec3 softClouds = (jupiterCloudSample(vMapUv + dx) + jupiterCloudSample(vMapUv - dx)
        + jupiterCloudSample(vMapUv + dy) + jupiterCloudSample(vMapUv - dy)) * 0.25;
      diffuseColor.rgb = mix(diffuseColor.rgb, softClouds, limb * 0.85 * jupiterLimbHaze);
    }
  #endif
`
const jupiterLimbFragment = `
  if (jupiterLimbHaze > 0.0) {
    float limb = pow(1.0 - clamp(dot(normal, geometryViewDir), 0.0, 1.0), 2.4);
    float sunlight = smoothstep(-0.08, 0.65, dot(normal, directionalLights[0].direction));
    vec3 haze = jupiterHazeColor * (0.025 + 0.975 * sqrt(sunlight));
    outgoingLight = mix(outgoingLight, haze, limb * 0.62 * jupiterLimbHaze);
  }
`

// Titan's opaque haze softens toward the limb. The separate transparent shell
// below blends across the silhouette rather than outlining a hard orange sphere.
const titanCloudFragment = `
  #ifdef USE_MAP
    if (titanHaze > 0.0) {
      float limb = pow(1.0 - clamp(abs(normalize(vNormal).z), 0.0, 1.0), 1.5);
      vec2 blur = vec2(0.006, 0.012);
      vec3 softHaze = (texture2D(map, vMapUv + vec2(blur.x, 0.0)).rgb
        + texture2D(map, vMapUv - vec2(blur.x, 0.0)).rgb
        + texture2D(map, vMapUv + vec2(0.0, blur.y)).rgb
        + texture2D(map, vMapUv - vec2(0.0, blur.y)).rgb) * 0.25;
      diffuseColor.rgb = mix(diffuseColor.rgb, softHaze, limb * 0.8);
      // The published map is an illustrative orange haze, not surface color.
      // Retain only its soft, broad variations in a muted gold palette.
      // Added noise and warped bands make the opaque haze look mottled.
      float mapBrightness = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
      diffuseColor.rgb = titanHazeColor * (0.85 + mapBrightness * 0.5);
    }
  #endif
`
const titanLimbFragment = `
  if (titanHaze > 0.0) {
    float limb = pow(1.0 - clamp(dot(normal, geometryViewDir), 0.0, 1.0), 1.8);
    float sunlight = smoothstep(-0.15, 0.65, dot(normal, directionalLights[0].direction));
    outgoingLight = mix(outgoingLight, titanHazeColor * (0.04 + 0.96 * sqrt(sunlight)), limb * 0.7);
  }
`

function createPlanetGlobe(canvas: HTMLCanvasElement) {
  // The full credit belongs to the credit line: on the globe it would cover the view at every pause of the pointer.
  const setCredit = (credit: string) => { canvas.parentElement?.querySelector<HTMLElement>('.media-credit')?.setAttribute('title', credit) }
  const renderer = new WebGLRenderer({ canvas, powerPreference: 'low-power' })
  renderer.setClearColor(0x000000, 1)
  renderer.outputColorSpace = SRGBColorSpace
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = PCFShadowMap
  const scene = new Scene()
  const camera = new OrthographicCamera(-2.4, 2.4, 1.2, -1.2, 0.1, 20)
  camera.position.z = 5
  const controls = new OrbitControls(camera, canvas)
  // Keep globe rotation and its coast, while sharing the main view's zoom/pan gestures.
  controls.enableRotate = false
  controls.touches.ONE = undefined
  controls.screenSpacePanning = true
  controls.minZoom = 1
  controls.maxZoom = 2.5
  controls.cursorStyle = 'grab'
  // 48 × 32 segments keep silhouette faceting below one device pixel at the 208 px planet globe on 3× displays.
  const geometry = new SphereGeometry(1, 48, 32)
  const jupiter = planetDescriptionForId('jupiter')!
  const jupiterGeometry = geometry.clone()
  jupiterGeometry.scale(jupiter.equatorialRadiusKm! / jupiter.meanRadiusKm, jupiter.polarRadiusKm! / jupiter.meanRadiusKm, jupiter.equatorialRadiusKm! / jupiter.meanRadiusKm)
  // The Hubble map contains black, unobserved polar caps. Extend the nearest
  // mapped latitude, as in the existing radius comparison, to avoid black bands.
  const jupiterUv = jupiterGeometry.getAttribute('uv')
  for (let i = 0; i < jupiterUv.count; i++) jupiterUv.setY(i, Math.max(0.06, Math.min(0.94, jupiterUv.getY(i))))
  // Saturn's ellipsoid carries its wavelength maps; its visible map is a cube atlas with its own mesh.
  const ellipsoidGeometries = new Map(['saturn', 'uranus', 'neptune'].map((id) => {
    const planet = planetDescriptionForId(id)!
    const ellipsoid = geometry.clone()
    ellipsoid.scale(planet.equatorialRadiusKm! / planet.meanRadiusKm, planet.polarRadiusKm! / planet.meanRadiusKm, planet.equatorialRadiusKm! / planet.meanRadiusKm)
    return [id, ellipsoid] as const
  }))
  const saturn = planetDescriptionForId('saturn')!
  // Keep NASA's cube-atlas UVs while matching the reviewed 1-bar ellipsoid.
  // The mesh loads only when Saturn is shown; its values are float32-exact.
  const saturnScale = [saturn.equatorialRadiusKm! / (500 * saturn.meanRadiusKm), saturn.polarRadiusKm! / (451.0190124511719 * saturn.meanRadiusKm), saturn.equatorialRadiusKm! / (500 * saturn.meanRadiusKm)]
  let saturnGeometry: BufferGeometry | undefined
  let saturnLoading = false
  function loadSaturnGeometry(): void {
    if (saturnGeometry || saturnLoading) return
    saturnLoading = true
    loadJsonData<{ positions: number[]; normals: number[]; uvs: number[]; indices: number[] }>(saturnMeshUrl).then((saturnMesh) => {
      saturnLoading = false
      if (disposed) return
      const saturnShape = new BufferGeometry()
      saturnShape.setAttribute('position', new Float32BufferAttribute(saturnMesh.positions.map((v, i) => Math.fround(v) * saturnScale[i % 3]!), 3))
      saturnShape.setAttribute('normal', new Float32BufferAttribute(saturnMesh.normals.map((v, i) => Math.fround(v) / saturnScale[i % 3]!), 3))
      saturnShape.normalizeNormals()
      saturnShape.setAttribute('uv', new Float32BufferAttribute(saturnMesh.uvs.map((v, i) => i % 2 ? 1 - Math.fround(v) : Math.fround(v)), 2))
      saturnShape.setIndex(saturnMesh.indices)
      saturnGeometry = saturnShape
      if (planetId === 'saturn') {
        if (!band) sphere.geometry = saturnShape
        sphere.visible = true
        rings.visible = ringMaterial.map !== null
        canvas.dataset.modelReady = 'true'
        canvas.dataset.ringsVisible = String(rings.visible)
        requestRender()
      }
    }, () => {
      saturnLoading = false
      if (!disposed && planetId === 'saturn') canvas.setAttribute('aria-label', 'Saturn globe. Shape model unavailable.')
    })
  }
  const material = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.62, metalness: 0 })
  const cloudTint = { value: new Color('#ffffff') }
  const mapBlend = { value: 1 }
  const planetExposure = { value: 1 }
  const earthOceanAdjustment = { value: 0 }
  const jupiterLimbHaze = { value: 0 }
  const titanHaze = { value: 0 }
  const titanHazeColor = { value: new Color('#d6ad67') }
  const oceanUniforms = 'uniform vec3 earthOceanLift;\nuniform float earthOceanAdjustment;\n'
  // Venus's visible cloud markings are faint; Earth needs a selective ocean lift.
  material.onBeforeCompile = (shader) => {
    shader.uniforms.planetCloudTint = cloudTint
    shader.uniforms.planetMapBlend = mapBlend
    shader.uniforms.planetExposure = planetExposure
    shader.uniforms.earthOceanLift = { value: earthOceanLift }
    shader.uniforms.earthOceanAdjustment = earthOceanAdjustment
    shader.uniforms.jupiterLimbHaze = jupiterLimbHaze
    shader.uniforms.jupiterHazeColor = { value: new Color('#eef0f4') }
    shader.uniforms.titanHaze = titanHaze
    shader.uniforms.titanHazeColor = titanHazeColor
    shader.fragmentShader = `${oceanUniforms}uniform float planetExposure;\nuniform float jupiterLimbHaze;\nuniform vec3 jupiterHazeColor;\nuniform float titanHaze;\nuniform vec3 titanHazeColor;\nuniform vec3 planetCloudTint;\nuniform float planetMapBlend;\n${shader.fragmentShader}`
      .replaceAll('#include <map_pars_fragment>', `#include <map_pars_fragment>
        #ifdef USE_MAP
          vec3 jupiterCloudSample(vec2 uv) {
            return texture2D(map, vec2(uv.x, clamp(uv.y, 0.06, 0.94))).rgb;
          }
        #endif`)
      .replaceAll('#include <map_fragment>', `#include <map_fragment>\n${jupiterCloudFragment}\n${titanCloudFragment}\ndiffuseColor.rgb = mix(planetCloudTint, diffuseColor.rgb, planetMapBlend);\n${earthOceanFragment}`)
      .replaceAll('#include <opaque_fragment>', `${jupiterLimbFragment}\n${titanLimbFragment}\noutgoingLight *= planetExposure;\n#include <opaque_fragment>`)
  }
  const sphere = new Mesh<BufferGeometry, MeshStandardMaterial>(geometry, material)
  const titanAtmosphereMaterial = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      hazeColor: titanHazeColor,
      upperHazeColor: { value: new Color('#7198bb') },
      sunDirection: { value: new Vector3(-3.5, 2.5, 5.5).normalize() },
    },
    vertexShader: `
      varying vec3 vHazeOffset;
      void main() {
        vec4 viewPosition = modelViewMatrix * vec4(position * 1.12, 1.0);
        vec3 center = (modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        float globeScale = length(modelViewMatrix[0].xyz);
        vHazeOffset = (viewPosition.xyz - center) / globeScale;
        gl_Position = projectionMatrix * viewPosition;
      }
    `,
    fragmentShader: `
      uniform vec3 hazeColor;
      uniform vec3 upperHazeColor;
      uniform vec3 sunDirection;
      varying vec3 vHazeOffset;
      void main() {
        float radius = length(vHazeOffset.xy);
        float outerZ = sqrt(max(0.0, 1.12 * 1.12 - radius * radius));
        // Integrate only in front of the opaque globe, or through the entire
        // atmosphere beyond the limb. Exponential density gives a diffuse edge.
        float innerZ = radius < 1.0 ? sqrt(1.0 - radius * radius) : -outerZ;
        float stepSize = (outerZ - innerZ) / 16.0;
        float opacity = 0.0;
        vec3 scatteredLight = vec3(0.0);
        for (int i = 0; i < 16; i++) {
          float z = outerZ - (float(i) + 0.5) * stepSize;
          vec3 samplePosition = vec3(vHazeOffset.xy, z);
          float altitude = max(0.0, length(samplePosition) - 1.0);
          float lowerDensity = exp(-altitude / 0.018);
          float upperDensity = exp(-pow((altitude - 0.05) / 0.014, 2.0)) * 0.07;
          float density = lowerDensity + upperDensity;
          float sampleOpacity = 1.0 - exp(-density * stepSize * 3.5);
          float sunlight = smoothstep(-0.18, 0.65, dot(normalize(samplePosition), sunDirection));
          vec3 color = mix(hazeColor, upperHazeColor, upperDensity / max(density, 0.0001));
          scatteredLight += (1.0 - opacity) * sampleOpacity * color * (0.06 + 0.94 * sqrt(sunlight));
          opacity += (1.0 - opacity) * sampleOpacity;
        }
        gl_FragColor = vec4(scatteredLight / max(opacity, 0.0001), opacity);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })
  const titanAtmosphere = new Mesh(geometry, titanAtmosphereMaterial)
  titanAtmosphere.visible = false
  sphere.add(titanAtmosphere)
  const ringInnerRadius = 74658 / saturn.meanRadiusKm
  const ringOuterRadius = 139826 / saturn.meanRadiusKm
  const ringGeometry = new RingGeometry(ringInnerRadius, ringOuterRadius, 192)
  const ringPositions = ringGeometry.getAttribute('position')
  const ringUvs = ringGeometry.getAttribute('uv')
  for (let i = 0; i < ringUvs.count; i++) {
    const radius = Math.hypot(ringPositions.getX(i), ringPositions.getY(i))
    ringUvs.setXY(i, (radius - ringInnerRadius) / (ringOuterRadius - ringInnerRadius), 0.5)
  }
  ringGeometry.rotateX(-Math.PI / 2)
  const ringMaterial = new MeshStandardMaterial({ roughness: 1, metalness: 0, side: DoubleSide, transparent: true, alphaTest: 0.12, depthWrite: false })
  const rings = new Mesh(ringGeometry, ringMaterial)
  rings.visible = false
  rings.castShadow = true
  rings.receiveShadow = true
  sphere.add(rings)
  let ringTexture: Texture | undefined
  // Earth or the Moon, beside the selected globe for size comparison.
  const companionMaterial = new MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 })
  const companionOceanAdjustment = { value: 1 }
  companionMaterial.onBeforeCompile = (shader) => {
    shader.uniforms.earthOceanLift = { value: earthOceanLift }
    shader.uniforms.earthOceanAdjustment = companionOceanAdjustment
    shader.fragmentShader = `${oceanUniforms}${shader.fragmentShader}`
      .replaceAll('#include <map_fragment>', `#include <map_fragment>\n${earthOceanFragment}`)
  }
  const companionSphere = new Mesh(geometry, companionMaterial)
  companionSphere.visible = false
  scene.add(companionSphere)
  sphere.rotation.set(0.08, -1.2, 0)
  // A faint fill keeps the lower-right night-side sliver just visible.
  scene.add(sphere, new AmbientLight(0xffffff, 0.08))
  const light = new DirectionalLight(0xffffff, 4)
  light.position.set(-3.5, 2.5, 5.5)
  light.castShadow = false
  light.shadow.mapSize.set(1024, 1024)
  light.shadow.camera.left = light.shadow.camera.bottom = -4.5
  light.shadow.camera.right = light.shadow.camera.top = 4.5
  light.shadow.camera.near = 0.1
  light.shadow.camera.far = 15
  light.shadow.normalBias = 0.015
  scene.add(light)
  // Restrained bloom catches the brightest surface highlights.
  // The scene renders into the composer's buffers, so antialiasing belongs there, not on the canvas.
  const composer = new EffectComposer(renderer, new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: 4 }))
  const renderPass = new RenderPass(scene, camera)
  const bloomPass = new UnrealBloomPass(new Vector2(1, 1), 0.08, 0.18, 0.22)
  const outputPass = new OutputPass()
  composer.addPass(renderPass)
  composer.addPass(bloomPass)
  composer.addPass(outputPass)

  let disposed = false
  let frame: number | null = null
  let width = 0
  let height = 0
  let companion: GlobeAppearance | undefined
  let selectedRadius = 1
  let companionRadius = 1
  let velocityX = 0
  let velocityY = 0
  let inertiaTime: number | null = null
  function stopInertia(): void {
    velocityX = 0
    velocityY = 0
    inertiaTime = null
    canvas.dataset.spinning = 'false'
  }
  function constrainCamera(): void {
    // Keep the globe's center in the middle half of the frame, even when zoomed.
    const maxX = (camera.right - camera.left) / (4 * camera.zoom)
    const maxY = (camera.top - camera.bottom) / (4 * camera.zoom)
    controls.target.x = Math.max(-maxX, Math.min(maxX, controls.target.x))
    controls.target.y = Math.max(-maxY, Math.min(maxY, controls.target.y))
    camera.position.x = controls.target.x
    camera.position.y = controls.target.y
  }
  function layoutGlobes(): void {
    const hasRings = planetId === 'saturn'
    sphere.scale.setScalar(companion ? selectedRadius : 1)
    sphere.position.x = companion ? hasRings ? -0.7 : -1.12 : 0
    companionSphere.scale.setScalar(companionRadius)
    companionSphere.position.x = hasRings ? 2 : 1.12
    companionSphere.visible = companion !== undefined
    const aspect = (width || 380) / (height || 172)
    const halfHeight = hasRings ? Math.max(ringOuterRadius * 1.08, (companion ? 3.3 : ringOuterRadius * 1.08) / aspect) : companion ? Math.max(1.2, 2.32 / aspect) : 1.2
    camera.top = halfHeight
    camera.bottom = -halfHeight
    camera.left = -halfHeight * aspect
    camera.right = halfHeight * aspect
    camera.updateProjectionMatrix()
    constrainCamera()
  }
  function requestRender(): void {
    if (disposed || frame !== null) return
    frame = requestAnimationFrame((time) => {
      frame = null
      if (disposed || !canvas.isConnected || !canvas.getClientRects().length) {
        stopInertia()
        return
      }
      const bounds = canvas.getBoundingClientRect()
      if (!bounds.width || !bounds.height) return
      if (width !== bounds.width || height !== bounds.height) {
        width = bounds.width
        height = bounds.height
        renderer.setSize(width, height, false)
        composer.setSize(width, height)
        layoutGlobes()
      }
      if (inertiaTime !== null) {
        const elapsed = Math.min(time - inertiaTime, 50)
        inertiaTime = time
        const decay = Math.exp(-elapsed / 325)
        rotate(velocityX * 325 * (1 - decay), velocityY * 325 * (1 - decay))
        velocityX *= decay
        velocityY *= decay
        if (Math.hypot(velocityX, velocityY) < 0.000015) stopInertia()
      }
      composer.render()
      if (inertiaTime !== null) requestRender()
    })
  }

  let planetId: string | undefined
  let band: GlobeBand | undefined
  let texture: Texture | undefined
  const companionTextures = new Map<GlobeAppearance, Texture>()
  let textureVersion = 0
  const moonGeometries = new Map<string, BufferGeometry>()
  const loadingModels = new Set<string>()
  function loadMoonGeometry(id: string, appearance: GlobeAppearance): void {
    if (!appearance.model || moonGeometries.has(id) || loadingModels.has(id)) return
    loadingModels.add(id)
    const failed = () => {
      loadingModels.delete(id)
      if (!disposed && planetId === id) canvas.setAttribute('aria-label', `${appearance.name} 3D view. Shape model unavailable.`)
    }
    void import('three/addons/loaders/GLTFLoader.js').then(({ GLTFLoader }) => {
      if (disposed) { loadingModels.delete(id); return }
      new GLTFLoader().load(appearance.model!, (model) => {
        loadingModels.delete(id)
        let moonGeometry: BufferGeometry | undefined
        model.scene.traverse((object) => {
          if (!(object instanceof Mesh)) return
          moonGeometry ??= object.geometry.clone()
          object.geometry.dispose()
          for (const modelMaterial of Array.isArray(object.material) ? object.material : [object.material]) modelMaterial.dispose()
        })
        if (!moonGeometry) return
        if (disposed) { moonGeometry.dispose(); return }
        // Preserve NASA's irregular shape, normals and atlas UVs. Recenter and
        // uniformly scale to fit the existing frame through every rotation.
        moonGeometry.computeBoundingSphere()
        const { center, radius } = moonGeometry.boundingSphere!
        moonGeometry.translate(-center.x, -center.y, -center.z)
        moonGeometry.scale(1 / radius, 1 / radius, 1 / radius)
        moonGeometries.set(id, moonGeometry)
        if (planetId === id) {
          sphere.geometry = moonGeometry
          sphere.visible = true
          canvas.dataset.modelReady = 'true'
          requestRender()
        }
      }, undefined, failed)
    }).catch(failed)
  }
  /** Haze, tint and exposure suit the visible map only; a false-color band shows its map unchanged. */
  function applyLook(id: string, appearance: GlobeAppearance): void {
    const visible = !band
    cloudTint.value.set(appearance.tint)
    mapBlend.value = visible ? appearance.mapBlend : 1
    // Keep Venus's near-white diffuse clouds below display clipping. Apply this
    // before output conversion, without dimming the comparison globe or sunlight.
    planetExposure.value = visible && id === 'venus' ? 0.68 : 1
    earthOceanAdjustment.value = visible && id === 'earth' ? 1 : 0
    jupiterLimbHaze.value = visible && id === 'jupiter' ? 1 : 0
    titanHaze.value = visible && id === 'titan' ? 1 : 0
    titanAtmosphere.visible = visible && id === 'titan'
    bloomPass.strength = !visible ? 0 : id === 'mercury' ? 0.08 : ['venus', 'jupiter', 'saturn', 'uranus', 'neptune'].includes(id) || moonAppearanceIds.has(id) ? 0 : 0.03
    bloomPass.enabled = bloomPass.strength > 0
  }
  function configureMap(map: Texture, flipY: boolean): void {
    map.colorSpace = SRGBColorSpace
    map.flipY = flipY
    map.wrapS = RepeatWrapping
    map.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy())
  }
  /** Swaps the map once the new one has loaded; false when it failed or another planet or band took over. */
  async function setBand(next?: GlobeBand): Promise<boolean> {
    const id = planetId, appearance = appearances[id ?? '']
    if (!id || !appearance) return false
    const version = ++textureVersion
    const map = await new TextureLoader().loadAsync((next ?? appearance).map).catch(() => undefined)
    if (disposed || version !== textureVersion || !map) { map?.dispose(); return false }
    configureMap(map, !appearance.model)
    texture?.dispose()
    texture = material.map = map
    band = next
    if (id === 'saturn' && saturnGeometry) sphere.geometry = band ? ellipsoidGeometries.get(id)! : saturnGeometry
    applyLook(id, appearance)
    material.needsUpdate = true
    canvas.dataset.textureReady = 'true'
    setComparison(companion)
    return true
  }
  function setPlanet(id: string, appearance: GlobeAppearance): void {
    if (planetId === id) return
    planetId = id
    stopInertia()
    const version = ++textureVersion
    texture?.dispose()
    material.map = null
    material.roughness = appearance.roughness
    const shape = id === 'saturn' ? saturnGeometry : moonGeometries.get(id)
    sphere.geometry = id === 'jupiter' ? jupiterGeometry : shape ?? ellipsoidGeometries.get(id) ?? geometry
    sphere.visible = !appearance.model && id !== 'saturn' || shape !== undefined
    canvas.dataset.modelReady = String(sphere.visible)
    loadMoonGeometry(id, appearance)
    if (id === 'saturn') loadSaturnGeometry()
    rings.visible = id === 'saturn' && ringMaterial.map !== null && saturnGeometry !== undefined
    sphere.castShadow = sphere.receiveShadow = light.castShadow = id === 'saturn'
    canvas.dataset.ringsVisible = String(rings.visible)
    band = undefined
    applyLook(id, appearance)
    material.needsUpdate = true
    resetRotation()
    canvas.dataset.planetId = id
    canvas.dataset.textureReady = 'false'
    texture = new TextureLoader().load(appearance.map, (map) => {
      if (disposed || version !== textureVersion) { map.dispose(); return }
      configureMap(map, !appearance.model)
      material.map = map
      material.needsUpdate = true
      canvas.dataset.textureReady = 'true'
      requestRender()
    }, undefined, () => {
      if (!disposed && version === textureVersion) {
        canvas.setAttribute('aria-label', `${appearance.name} globe. Texture unavailable. Drag or use arrow keys to rotate.`)
      }
    })
    if (id === 'saturn' && !ringTexture) {
      canvas.dataset.ringsReady = 'false'
      ringTexture = new TextureLoader().load(saturnRingMap, (map) => {
        if (disposed) { map.dispose(); return }
        map.colorSpace = SRGBColorSpace
        ringMaterial.map = map
        ringMaterial.needsUpdate = true
        rings.visible = planetId === 'saturn' && saturnGeometry !== undefined
        canvas.dataset.ringsReady = 'true'
        canvas.dataset.ringsVisible = String(rings.visible)
        requestRender()
      }, undefined, () => {
        if (disposed) return
        ringTexture?.dispose()
        ringTexture = undefined
        rings.visible = false
        canvas.dataset.ringsVisible = 'false'
        if (planetId === 'saturn') {
          setCredit(`${appearance.credit} Ring texture unavailable.`)
          canvas.setAttribute('aria-label', 'Saturn globe. Ring texture unavailable. Drag or use arrow keys to rotate.')
        }
        requestRender()
      })
    }
    requestRender()
  }
  function showCompanionTexture(shown: GlobeAppearance, selectedName?: string): void {
    const readyKey = `${shown.name.toLowerCase()}TextureReady`
    const apply = (map: Texture | null) => {
      companionMaterial.map = map
      companionMaterial.needsUpdate = true
      companionOceanAdjustment.value = shown.name === 'Earth' ? 1 : 0
    }
    const loaded = companionTextures.get(shown)
    // A map that is still loading has no image yet; it applies itself once it arrives.
    if (loaded) return apply(loaded.image ? loaded : null)
    apply(null)
    canvas.dataset[readyKey] = 'false'
    companionTextures.set(shown, new TextureLoader().load(shown.map, (map) => {
      if (disposed) { map.dispose(); return }
      configureMap(map, true)
      canvas.dataset[readyKey] = 'true'
      if (companion !== shown) return
      apply(map)
      requestRender()
    }, undefined, () => {
      if (disposed) return
      companionTextures.get(shown)?.dispose()
      companionTextures.delete(shown)
      if (companion === shown) canvas.setAttribute('aria-label', `${selectedName} and ${shown.name} globes. ${shown.name} texture unavailable. Drag or use arrow keys to rotate.`)
    }))
  }
  /** Shows Earth or the Moon beside the globe, replacing the other one; removes it without a companion. */
  function setComparison(next?: GlobeAppearance): void {
    const appearance = appearances[planetId ?? '']
    if (next?.name === appearance?.name) next = undefined
    if (next && !companion) companionSphere.rotation.copy(sphere.rotation)
    if (!companion !== !next) controls.reset()
    companion = next
    controls.enableZoom = controls.enablePan = !companion
    const radius = appearance?.meanRadiusKm ?? planetDescriptionForId(planetId ?? '')?.meanRadiusKm
      ?? smallBodies.find((body) => body.id === planetId)?.metrics['mean-radius']?.value ?? 1
    const companionMeanRadius = companion?.meanRadiusKm ?? radius
    const largestRadius = Math.max(radius, companionMeanRadius)
    selectedRadius = radius / largestRadius
    companionRadius = companionMeanRadius / largestRadius
    canvas.dataset.comparingEarth = String(companion?.name === 'Earth')
    canvas.dataset.comparingMoon = String(companion?.name === 'Moon')
    if (appearance) {
      const { credit, description } = band ?? appearance
      setCredit(`${credit}${companion ? ` ${companion.name}: ${companion.credit} Both globes use the same diameter scale.` : ''}`)
      canvas.setAttribute('aria-label', `${appearance.name}${companion ? ` and ${companion.name} globes at the same diameter scale` : appearance.model ? ' 3D view' : ' globe'}${band ? ` in ${band.label.toLowerCase()} light, false color` : ''}. ${description} Drag or use arrow keys to rotate${companion ? ' both globes' : ''}. Release to coast; click to stop.${companion ? '' : ' Scroll or pinch to zoom; Command/Ctrl-drag or drag with two fingers to pan.'}`)
    }
    if (companion) showCompanionTexture(companion, appearance?.name)
    layoutGlobes()
    requestRender()
  }
  const events = new AbortController()
  const options = { signal: events.signal }
  controls.addEventListener('start', stopInertia)
  controls.addEventListener('change', () => {
    constrainCamera()
    requestRender()
  })
  canvas.addEventListener('wheel', (event) => {
    // Disabled comparison zoom must not scroll or overscroll the containing card.
    if (companion) event.preventDefault()
  }, { ...options, passive: false })
  function rotate(spin: number, tilt: number): void {
    sphere.rotation.y += spin
    sphere.rotation.x = MathUtils.clamp(sphere.rotation.x + tilt, -Math.PI / 2, Math.PI / 2)
    if (companion) companionSphere.rotation.copy(sphere.rotation)
    requestRender()
  }
  let drag: { id: number; x: number; y: number; time: number } | null = null
  const touchPointers = new Set<number>()
  function resetRotation(): void {
    stopInertia()
    controls.reset()
    const pointerId = drag?.id
    drag = null
    canvas.classList.remove('is-dragging')
    if (pointerId !== undefined && canvas.hasPointerCapture(pointerId)) canvas.releasePointerCapture(pointerId)
    // Start with the Great Red Spot slightly left of center, and Uranus with its sunlit north pole toward the viewer.
    sphere.rotation.set(planetId === 'saturn' ? 0.48 : planetId === 'pluto' ? 0.45 : 0.08, planetId === 'jupiter' ? 0 : planetId === 'pluto' ? 2.8 : planetId === 'uranus' ? 1.2 : -1.2,
      planetId === 'saturn' ? -0.15 : planetId === 'uranus' ? 97.77 * Math.PI / 180 : 0, 'XYZ')
    // Turning then spins every globe about its own poles. Uranus lies on its side, so it keeps turning about the upright axis.
    if (planetId !== 'uranus') sphere.rotation.reorder('XZY')
    companionSphere.rotation.copy(sphere.rotation)
    requestRender()
  }
  canvas.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'touch') {
      touchPointers.add(event.pointerId)
      if (touchPointers.size > 1) {
        drag = null
        stopInertia()
        canvas.classList.remove('is-dragging')
        return
      }
    }
    if (event.ctrlKey || event.metaKey || event.shiftKey) return
    if (drag || event.button !== 0) return
    event.preventDefault()
    stopInertia()
    canvas.focus({ preventScroll: true })
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, time: event.timeStamp }
    canvas.setPointerCapture(event.pointerId)
    canvas.classList.add('is-dragging')
  }, options)
  canvas.addEventListener('pointermove', (event) => {
    if (drag?.id !== event.pointerId) return
    const speed = Math.PI / (height || 172)
    const deltaX = event.clientX - drag.x
    const deltaY = event.clientY - drag.y
    const x = deltaX * speed
    // Drags follow the equator: only a mostly vertical movement tilts the globe, at half speed.
    const y = Math.abs(deltaY) > 2 * Math.abs(deltaX) ? deltaY * speed / 2 : 0
    const elapsed = Math.max(1, event.timeStamp - drag.time)
    // Carry the actual drag speed into the coast, including short, fast flicks.
    velocityX = x / elapsed
    velocityY = y / elapsed
    rotate(x, y)
    drag.x = event.clientX
    drag.y = event.clientY
    drag.time = event.timeStamp
  }, options)
  const stopDrag = (event: PointerEvent) => {
    touchPointers.delete(event.pointerId)
    if (drag?.id !== event.pointerId) return
    // A pause before release means the user has already stopped the globe.
    if (event.timeStamp - drag.time > 80) stopInertia()
    if (event.type === 'pointerup' && Math.hypot(velocityX, velocityY) >= 0.000015) {
      inertiaTime = performance.now()
      canvas.dataset.spinning = 'true'
      requestRender()
    } else stopInertia()
    drag = null
    canvas.classList.remove('is-dragging')
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId)
  }
  canvas.addEventListener('pointerup', stopDrag, options)
  canvas.addEventListener('pointercancel', stopDrag, options)
  canvas.addEventListener('lostpointercapture', stopDrag, options)
  canvas.addEventListener('keydown', (event) => {
    const directions: Record<string, [number, number]> = {
      ArrowLeft: [-0.12, 0], ArrowRight: [0.12, 0], ArrowUp: [0, -0.12], ArrowDown: [0, 0.12],
    }
    const direction = directions[event.key]
    if (!direction) return
    event.preventDefault()
    event.stopPropagation()
    stopInertia()
    rotate(...direction)
  }, options)
  canvas.addEventListener('webglcontextrestored', requestRender, options)
  const resizeObserver = new ResizeObserver(requestRender)
  resizeObserver.observe(canvas)
  requestRender()

  return {
    canvas,
    setPlanet,
    setBand,
    setComparison,
    resetRotation,
    requestRender,
    dispose() {
      disposed = true
      stopInertia()
      events.abort()
      controls.dispose()
      resizeObserver.disconnect()
      if (frame !== null) cancelAnimationFrame(frame)
      if (drag && canvas.hasPointerCapture(drag.id)) canvas.releasePointerCapture(drag.id)
      canvas.classList.remove('is-dragging')
      texture?.dispose()
      for (const companionTexture of companionTextures.values()) companionTexture.dispose()
      geometry.dispose()
      jupiterGeometry.dispose()
      for (const ellipsoid of ellipsoidGeometries.values()) ellipsoid.dispose()
      for (const moonGeometry of moonGeometries.values()) moonGeometry.dispose()
      saturnGeometry?.dispose()
      ringGeometry.dispose()
      ringMaterial.dispose()
      ringTexture?.dispose()
      light.shadow.dispose()
      material.dispose()
      companionMaterial.dispose()
      titanAtmosphereMaterial.dispose()
      renderPass.dispose()
      bloomPass.dispose()
      outputPass.dispose()
      composer.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
    },
  }
}

const globes = new Map<HTMLCanvasElement, ReturnType<typeof createPlanetGlobe>>()
const moonAppearanceIds = new Set<string>()

export function planetHasGlobe(planetId: string): boolean {
  return Boolean(appearances[planetId])
}

/** Creator part of a globe's credit, shown visibly below the globe; the full credit stays in the tooltip. */
export function planetGlobeCreditLine(planetId: string, band?: GlobeBand, companion?: GlobeAppearance): string {
  const creator = (band ?? appearances[planetId])?.credit.split(' · ')[0] ?? ''
  return `${band ? `${band.label}, false color · ` : ''}${creator}${companion ? ` · ${companion.name}: ${companion.credit.split(' · ')[0]}` : ''}`
}

export function renderPlanetGlobe(canvas: HTMLCanvasElement, planetId: string, companion?: GlobeAppearance, moonAppearance?: GlobeAppearance): boolean {
  if (moonAppearance) {
    appearances[planetId] = moonAppearance
    moonAppearanceIds.add(planetId)
  }
  const appearance = moonAppearance ?? appearances[planetId]
  if (!appearance) return false
  let globe = globes.get(canvas)
  if (!globe) {
    globe = createPlanetGlobe(canvas)
    globes.set(canvas, globe)
  }
  globe.setPlanet(planetId, appearance)
  globe.setComparison(companion)
  globe.requestRender()
  return true
}

/** Shows the globe in another band, or in visible light without one; resolves to whether it appeared. */
export async function setPlanetGlobeBand(canvas: HTMLCanvasElement, band?: GlobeBand): Promise<boolean> {
  return await globes.get(canvas)?.setBand(band) ?? false
}

export function disposePlanetGlobe(canvas?: HTMLCanvasElement): void {
  if (canvas) {
    globes.get(canvas)?.dispose()
    globes.delete(canvas)
    return
  }
  for (const globe of globes.values()) globe.dispose()
  globes.clear()
}

export function resetPlanetGlobe(canvas: HTMLCanvasElement): void {
  globes.get(canvas)?.resetRotation()
}
