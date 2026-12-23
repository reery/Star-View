import {
  BufferGeometry, CustomBlending, Float32BufferAttribute, Group, HalfFloatType, InstancedBufferAttribute, InstancedBufferGeometry, MaxEquation, Mesh,
  OneFactor, OneMinusSrcAlphaFactor, OneMinusSrcColorFactor, OrthographicCamera, PlaneGeometry, RedFormat, Scene, ShaderMaterial, Color, Vector2, Vector3, WebGLRenderTarget,
  type Camera, type Material, type Texture, type WebGLRenderer,
} from 'three'
import { cloudContrast, EOS_ID, reflectionWeight } from './cloud-extent'
import { columnBefore, createCloudGas } from './cloud-gas'
import { dustGeometry, type Star } from './catalog-model'
import type { StarColorMode } from './astronomy'
import { MOLECULAR_CLOUD_BANDS, wavelengthBandColor, type WavelengthBandId } from './wavelength-vision'

const MIN_SAMPLE_PIXELS = 1.6
// Illustrative attenuation only: the sampled map has no calibrated extinction.
// Keep catalog sources readable even through a dense column of dust.
const SOURCE_ABSORPTION_GAIN = 1.2
const MAX_SOURCE_DIMMING = 0.30
// The selection outline: a contour of the selected dust's coverage at this level, in the accent of the other
// selection guides, so clouds too thin to see in a band still show where they are. The dust itself is unchanged.
const OUTLINE_COLOR = 0xe7a05b
const OUTLINE_LEVEL = 0.3
// A dark nebula's outline is its catalogued extent at its distance, kept large enough on screen to find.
const MIN_OUTLINE_PIXELS = 8
/** The dust is drawn over the sky and what else comes before it. Whatever comes later dims itself; see `dimByDust`. */
const DUST_ORDER = 1.8

/** A cloud's dust, as soft balls in world coordinates. */
export interface CloudSamples {
  count: number
  centers: Float32Array
  /** Per sample: radius in pc and opacity. */
  shapes: Float32Array
  /** Whether its samples carry the contrasts of survey maps. */
  surveyed: boolean
}

function hash32(value: number): number {
  value = Math.imul(value ^ value >>> 16, 0x21f0aaad)
  value = Math.imul(value ^ value >>> 15, 0x735a2d97)
  return (value ^ value >>> 15) >>> 0
}

function hashUnit(seed: number, index: number): number {
  return hash32(seed ^ Math.imul(index + 1, 0x9e3779b1)) / 0x100000000
}

export function sampleCloud(star: Star): CloudSamples {
  const cloud = dustGeometry(star)
  if (!cloud) throw new Error(`No dust geometry: ${star.id}`)
  const points = cloud.sample_points_pc
  const count = points.length / 3
  const centers = new Float32Array(count * 3)
  const shapes = new Float32Array(count * 2)
  const weights = cloud.survey_weights
  const densityContrast = cloud.peak_density_cm3 && cloud.mean_density_cm3
    ? Math.min(1, Math.log10(cloud.peak_density_cm3 / cloud.mean_density_cm3 + 1) / 1.5) : 0
  for (let index = 0; index < count; index++) {
    // Galactic (x, y, z) maps to Three.js world (x, z, -y).
    centers[index * 3] = points[index * 3]!
    centers[index * 3 + 1] = points[index * 3 + 2]!
    centers[index * 3 + 2] = -points[index * 3 + 1]!
    shapes[index * 2] = weights ? cloud.radius_pc ?? 1.65 : 1.65 + 1.25 * hashUnit(cloud.catalog_id + 0x51f15e, index) + 0.45 * densityContrast
    shapes[index * 2 + 1] = weights ? surveyOpacity(star.id, weights, index, 0) : cloud.opacity * (0.52 + 0.48 * hashUnit(cloud.catalog_id + 0xb5297a4d, index))
  }
  return { count, centers, shapes, surveyed: !!weights }
}

function surveyOpacity(id: string, weights: string, index: number, tracer: number) {
  const contrast = cloudContrast(weights, index, tracer)
  // Eos is diffuse even where it stands out in the infrared.
  if (id === EOS_ID && tracer === 0) return 0.008 + 0.055 * contrast ** 2
  return tracer === 0 ? 0.03 + 0.45 * contrast ** 2 : 0.85 * contrast ** 2
}

export interface MolecularCloudLayer {
  root: Group
  setVisible(visible: readonly boolean[]): void
  /** Power saving looks through the dust in longer steps. */
  setPowerSaving(enabled: boolean): void
  setColorMode(mode: StarColorMode): void
  setViewportHeight(pixels: number): void
  setSelected(id: string | null): void
  /** Absorbs light as in visible light, more or less, or glows in the band's false colors where clouds emit. */
  setBand(band: WavelengthBandId): void
  render(renderer: WebGLRenderer, scene: Scene, camera: Camera): void
  dispose(): void
}

// Shared by every material that dims itself, also across viewer rebuilds: only one layer is drawn at a time.
const shade = {
  dustLayers: { value: null as Texture | null },
  dustRange: { value: new Vector2(0, 1) },
  /** Whether there is dust to dim anything. */
  dustDims: { value: false },
  dustView: { value: new Vector2(1, 1) },
  dustProjection: { value: new Vector2() },
}
const dimming = `(1. - ${MAX_SOURCE_DIMMING.toFixed(2)} * (1. - exp(-${SOURCE_ABSORPTION_GAIN.toFixed(1)} * column)))`
const dimmed = new WeakSet<Material>()

/** Makes stars, nebulae and guides drawn after the dust dim themselves by the dust in front of them. */
function dimByDust(scene: Scene): void {
  scene.traverse((object) => {
    const held = (object as Mesh).material
    if (!held) return
    for (const material of Array.isArray(held) ? held : [held]) {
      if (dimmed.has(material)) continue
      dimmed.add(material)
      // The dust already covers what comes before it, and nothing covers overlays.
      if (!material.depthTest || (material.transparent && object.renderOrder <= DUST_ORDER)) continue
      const compile = material.onBeforeCompile
      const cacheKey = material.customProgramCacheKey()
      material.onBeforeCompile = function (shader, renderer) {
        compile.call(this, shader, renderer)
        Object.assign(shader.uniforms, shade)
        // Shaders that set their own depth stand for something at that depth.
        const depth = shader.fragmentShader.includes('gl_FragDepth')
          ? 'dustProjection.y / min(gl_FragDepth * 2. - 1. + dustProjection.x, -1e-7)' : '1. / gl_FragCoord.w'
        shader.fragmentShader = `${shader.fragmentShader.replace(/void\s+main\s*\(\s*\)/, 'void undimmed()')}
          uniform bool dustDims;
          uniform vec2 dustView, dustProjection, dustRange;
          uniform sampler2D dustLayers;
          ${columnBefore}
          void main() {
            undimmed();
            if (!dustDims) return;
            float column = columnBefore(gl_FragCoord.xy / dustView, ${depth});
            gl_FragColor.rgb *= ${dimming};
          }`
      }
      material.customProgramCacheKey = () => `${cacheKey}:dims-by-dust`
      material.needsUpdate = true
    }
  })
}

/**
 * Draws clouds and free-standing dark nebulae from their dust geometry. A selected dark nebula that a cloud holds
 * highlights the part of that cloud inside its outline and dust layer. `onReady` asks for a frame once the dust is filled in.
 */
export function createMolecularCloudLayer(clouds: readonly Star[], mode: StarColorMode, anchoredNebulae: readonly Star[] = [], onReady = () => {}): MolecularCloudLayer {
  const sources = clouds.map(sampleCloud)
  const samplePoint = new Vector3()
  const gas = createCloudGas(sources, (source, index) => source.surveyed ? reflectionWeight(samplePoint.fromArray(source.centers, 3 * index)) : 0, onReady)
  gas.fill(sources.keys())
  const edgeTone = (palette: 'real' | 'exaggerated') => (index: number) => {
    const { body, rim } = dustGeometry(clouds[index]!)!.palette[palette]
    return new Color(body).lerp(new Color(rim), 0.6)
  }
  gas.setTones(edgeTone('real'), edgeTone('exaggerated'))
  const { selectedCloud, selectedCone, selectedDepth } = gas.uniforms
  function setColorMode(next: StarColorMode): void {
    gas.uniforms.colorMix.value = next === 'exaggerated' ? 1 : 0
    gas.uniforms.scatter.value = next === 'exaggerated' ? 0.19 : 0.1
  }
  setColorMode(mode)

  const screenVertex = `varying vec2 vUv;
      void main() { vUv = uv; gl_Position = vec4(position.xy, 1.0, 1.0); }`
  const screen = new PlaneGeometry(2, 2)
  const body = new Mesh(screen, new ShaderMaterial({
    uniforms: { dustLight: { value: gas.target.textures[0] }, dustLayers: { value: gas.target.textures[1] } },
    transparent: true, depthWrite: false, toneMapped: false,
    blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
    vertexShader: screenVertex,
    fragmentShader: `uniform sampler2D dustLight, dustLayers;
      varying vec2 vUv;
      void main() {
        // Four lookups between the texels round off the edges of dense clouds.
        vec2 aside = .75 / vec2(textureSize(dustLight, 0));
        vec4 dust = .25 * (texture2D(dustLight, vUv + aside) + texture2D(dustLight, vUv - aside)
          + texture2D(dustLight, vUv + vec2(aside.x, -aside.y)) + texture2D(dustLight, vUv + vec2(-aside.x, aside.y)));
        if (dust.a < .001) discard;
        // The sky dims once more, like the sources in front of it.
        float column = dot(texture2D(dustLayers, vUv), vec4(1.)), dim = ${dimming};
        gl_FragColor = vec4(dust.rgb * dim, 1. - (1. - dust.a) * dim);
      }`,
  }))
  // Cold dust (far infrared) and carbon monoxide (radio) shine where the clouds are densest.
  const bandShort = { value: new Color() }, bandLong = { value: new Color() }
  const glow = new Mesh(screen, new ShaderMaterial({
    uniforms: { dustLayers: { value: gas.target.textures[1] }, bandShort, bandLong },
    transparent: true, depthWrite: false, toneMapped: false,
    // The screen compositing of nebula light, so overlapping clouds roll off instead of clipping.
    blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcColorFactor, blendSrcAlpha: OneFactor, blendDstAlpha: OneMinusSrcAlphaFactor,
    vertexShader: screenVertex,
    fragmentShader: `uniform sampler2D dustLayers;
      uniform vec3 bandShort, bandLong;
      varying vec2 vUv;
      void main() {
        float column = dot(texture2D(dustLayers, vUv), vec4(1.));
        float alpha = 1. - exp(-.6 * column);
        if (alpha < .001) discard;
        gl_FragColor = vec4(mix(bandLong, bandShort, .3 + .4 * smoothstep(.1, 2., column)), 1.);
        #include <colorspace_fragment>
        gl_FragColor = vec4(gl_FragColor.rgb * alpha, alpha);
      }`,
  }))
  const root = new Group().add(body, glow)
  root.visible = glow.visible = false
  for (const mesh of [body, glow]) {
    mesh.frustumCulled = false
    mesh.renderOrder = DUST_ORDER
  }

  const viewportHeight = { value: 1 }
  // Coverage of the selected samples, independent of the band: the union of their discs, kept by MAX blending.
  const coverageMaterial = new ShaderMaterial({
    uniforms: { viewportHeight, selectedCone, selectedDepth },
    blending: CustomBlending,
    blendEquation: MaxEquation,
    blendSrc: OneFactor,
    blendDst: OneFactor,
    depthTest: false,
    depthWrite: false,
    vertexShader: `
      attribute vec3 sampleCenter;
      attribute float sampleRadius;
      uniform float viewportHeight;
      // World direction and cosine of the selected dark nebula's outline; w below -1 selects the whole cloud.
      uniform vec4 selectedCone;
      uniform vec2 selectedDepth;
      varying vec2 vUv;
      varying float vFade;
      void main() {
        vec4 viewCenter = modelViewMatrix * vec4(sampleCenter, 1.0);
        float depth = -viewCenter.z;
        // Samples around the camera fade like the dust, so no stray contours ring the screen from inside a cloud.
        vFade = smoothstep(sampleRadius * 0.7, sampleRadius * 3.2, depth);
        float reach = length(sampleCenter);
        bool chosen = selectedCone.w < -1.5 || (dot(sampleCenter / max(reach, 1e-6), selectedCone.xyz) >= selectedCone.w && reach >= selectedDepth.x && reach <= selectedDepth.y);
        if (vFade <= 0.0 || !chosen) {
          gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
          return;
        }
        float pixels = sampleRadius * projectionMatrix[1][1] * 0.5 * viewportHeight / max(depth, 1e-6);
        vUv = position.xy;
        gl_Position = projectionMatrix * (viewCenter + vec4(position.xy * sampleRadius * max(1.0, ${MIN_SAMPLE_PIXELS} / max(pixels, 1e-6)), 0.0, 0.0));
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      varying float vFade;
      void main() {
        float r2 = dot(vUv, vUv);
        if (r2 >= 1.0) discard;
        gl_FragColor = vec4((1.0 - r2) * vFade, 0.0, 0.0, 1.0);
      }
    `,
  })
  const coverageMesh = new Mesh<BufferGeometry, ShaderMaterial>(new InstancedBufferGeometry(), coverageMaterial)
  function selectCoverage(index: number): void {
    coverageMesh.geometry.dispose()
    const source = sources[index]
    const selection = new InstancedBufferGeometry()
    selection.setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3))
    selection.setIndex([0, 1, 2, 0, 2, 3])
    if (source) {
      selection.setAttribute('sampleCenter', new InstancedBufferAttribute(source.centers, 3))
      selection.setAttribute('sampleRadius', new InstancedBufferAttribute(source.shapes.filter((_, at) => at % 2 === 0), 1))
    }
    selection.instanceCount = source?.count ?? 0
    coverageMesh.geometry = selection
  }
  coverageMesh.frustumCulled = false
  const coverageScene = new Scene()
  // A selected dark nebula's catalogued extent: one disc at its position, at least MIN_OUTLINE_PIXELS across.
  const discCenter = new Vector3()
  const discMaterial = new ShaderMaterial({
    uniforms: {
      center: { value: discCenter }, radius: { value: 1 },
      viewportHeight: viewportHeight, minPixels: { value: MIN_OUTLINE_PIXELS },
    },
    blending: CustomBlending,
    blendEquation: MaxEquation,
    blendSrc: OneFactor,
    blendDst: OneFactor,
    depthTest: false,
    depthWrite: false,
    vertexShader: `
      uniform vec3 center;
      uniform float radius;
      uniform float viewportHeight;
      uniform float minPixels;
      varying vec2 vUv;
      void main() {
        vec4 viewCenter = modelViewMatrix * vec4(center, 1.0);
        float depth = max(-viewCenter.z, 1e-6);
        float pixels = radius * projectionMatrix[1][1] * 0.5 * viewportHeight / depth;
        vUv = position.xy;
        gl_Position = projectionMatrix * (viewCenter + vec4(position.xy * radius * max(1.0, minPixels / max(pixels, 1e-6)), 0.0, 0.0));
        if (viewCenter.z >= 0.0) gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      void main() {
        float r2 = dot(vUv, vUv);
        if (r2 >= 1.0) discard;
        gl_FragColor = vec4(1.0 - r2, 0.0, 0.0, 1.0);
      }
    `,
  })
  const disc = new Mesh(new PlaneGeometry(2, 2), discMaterial)
  disc.frustumCulled = false
  disc.visible = false
  coverageScene.add(coverageMesh, disc)
  const outlineMaterial = new ShaderMaterial({
    uniforms: { coverage: { value: null }, color: { value: new Color(OUTLINE_COLOR) } },
    transparent: true,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    vertexShader: `varying vec2 vUv;
      void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader: `
      uniform sampler2D coverage;
      uniform vec3 color;
      varying vec2 vUv;
      void main() {
        float value = texture2D(coverage, vUv).r;
        // Distance to the contour in pixels keeps the line about two pixels wide at every zoom.
        float pixels = (value - ${OUTLINE_LEVEL}) / max(length(vec2(dFdx(value), dFdy(value))), 1e-4);
        float line = 1.0 - smoothstep(0.6, 1.6, abs(pixels));
        float alpha = 0.55 * line;
        if (alpha <= 0.0) discard;
        gl_FragColor = vec4(color, alpha);
        #include <colorspace_fragment>
      }
    `,
  })
  const outlineScene = new Scene()
  const outline = new Mesh(new PlaneGeometry(2, 2), outlineMaterial)
  outline.frustumCulled = false
  outlineScene.add(outline)
  let outlineTarget: WebGLRenderTarget | undefined
  const outlineSize = new Vector2()


  const screenCamera = new OrthographicCamera(-1, 1, 1, -1, 0, 1)
  const clearColor = new Color()
  const size = new Vector2()
  const cloudIndexById = new Map(clouds.map((cloud, index) => [cloud.id, index]))
  const anchoredById = new Map(anchoredNebulae.map((nebula) => [nebula.id, nebula]))
  const darkNebulaById = new Map([...anchoredNebulae, ...clouds.filter((cloud) => cloud.dark_nebula)].map((nebula) => [nebula.id, nebula]))
  // The cloud with measured cavity walls glows along them in the near infrared.
  const cavityCloud = clouds.findIndex((cloud) => dustGeometry(cloud)?.near_ir)
  const coneDirection = new Vector3()
  let visibility: boolean[] = clouds.map(() => false)
  let bandWeights = MOLECULAR_CLOUD_BANDS.visible
  let tracer = 0

  /** Draws the selected cloud's or dark nebula's outline over the frame just rendered. */
  function drawOutline(renderer: WebGLRenderer, camera: Camera): void {
    const cloudOutlined = coverageMesh.visible && visibility[selectedCloud.value] === true
    if (!root.visible || !(disc.visible || cloudOutlined)) {
      outlineTarget?.dispose()
      outlineTarget = undefined
      return
    }
    const target = renderer.getRenderTarget()
    if (target) outlineSize.set(target.width, target.height)
    else renderer.getDrawingBufferSize(outlineSize)
    outlineSize.set(Math.max(1, Math.ceil(outlineSize.x / 2)), Math.max(1, Math.ceil(outlineSize.y / 2)))
    outlineTarget ??= new WebGLRenderTarget(outlineSize.x, outlineSize.y, { type: HalfFloatType, format: RedFormat, depthBuffer: false })
    outlineTarget.setSize(outlineSize.x, outlineSize.y)
    outlineMaterial.uniforms.coverage!.value = outlineTarget.texture
    const autoClear = renderer.autoClear
    const autoReset = renderer.info.autoReset
    renderer.getClearColor(clearColor)
    const clearAlpha = renderer.getClearAlpha()
    renderer.info.autoReset = false
    try {
      renderer.setRenderTarget(outlineTarget)
      renderer.setClearColor(0x000000, 0)
      renderer.clear()
      renderer.render(coverageScene, camera)
      renderer.setRenderTarget(target)
      renderer.setClearColor(clearColor, clearAlpha)
      renderer.autoClear = false
      renderer.render(outlineScene, screenCamera)
    } finally {
      renderer.autoClear = autoClear
      renderer.info.autoReset = autoReset
      renderer.setClearColor(clearColor, clearAlpha)
      renderer.setRenderTarget(target)
    }
  }

  return {
    root,
    setVisible(next) {
      visibility = clouds.map((_, index) => next[index] === true)
      gas.setVisible(visibility)
      root.visible = visibility.includes(true)
    },
    setPowerSaving(enabled) {
      gas.uniforms.coarser.value = enabled ? 2 : 1
    },
    setColorMode,
    setViewportHeight(pixels) {
      if (pixels > 0) viewportHeight.value = pixels
    },
    setSelected(id) {
      const selected = id === null ? undefined : darkNebulaById.get(id)
      // Galactic (x, y, z) maps to Three.js world (x, z, -y).
      if (selected) {
        const details = selected.dark_nebula!
        discCenter.set(selected.x_pc, selected.z_pc, -selected.y_pc)
        discMaterial.uniforms.radius!.value = details.distance_pc * Math.tan(details.angular_diameter_arcmin / 120 * Math.PI / 180)
      }
      disc.visible = !!selected
      coverageMesh.visible = !selected
      const nebula = id === null ? undefined : anchoredById.get(id)?.dark_nebula
      selectedCloud.value = id === null ? -1 : cloudIndexById.get(nebula?.parent_cloud_id ?? id) ?? -1
      if (!selected) selectCoverage(selectedCloud.value)
      if (!nebula) {
        selectedCone.value.w = -2
        return
      }
      // The highlighted part of the cloud uses the outline and depth window that anchored the nebula to it
      // (scripts/author-dark-clouds.py), so its samples fall inside.
      const longitude = nebula.galactic_longitude_deg * Math.PI / 180
      const latitude = nebula.galactic_latitude_deg * Math.PI / 180
      coneDirection.set(Math.cos(latitude) * Math.cos(longitude), Math.sin(latitude), -Math.cos(latitude) * Math.sin(longitude))
      const [near, far] = nebula.distance_range_pc
      const margin = Math.max(15, 0.15 * nebula.distance_pc)
      const radius = Math.max(nebula.angular_diameter_arcmin / 120, 0.3) * Math.PI / 180
      selectedCone.value.set(coneDirection.x, coneDirection.y, coneDirection.z, Math.cos(radius))
      selectedDepth.value.set(Math.min(near, nebula.distance_pc - margin), Math.max(far, nebula.distance_pc + margin))
    },
    setBand(band) {
      bandWeights = MOLECULAR_CLOUD_BANDS[band]
      const infrared = band === 'near-infrared'
      gas.uniforms.visibleLight.value = band === 'visible'
      gas.uniforms.litCloud.value = infrared ? cavityCloud : band === 'ultraviolet' ? cloudIndexById.get(EOS_ID) ?? -1 : -1
      if (infrared) gas.uniforms.illumination.value.setRGB(1, .42, .13)
      else gas.uniforms.illumination.value.setRGB(.14, .28, .84)
      gas.uniforms.illumination.value.convertLinearToSRGB()
      gas.uniforms.strength.value = Math.max(bandWeights.absorption, bandWeights.glow)
      body.visible = bandWeights.absorption > 0
      glow.visible = bandWeights.glow > 0
      wavelengthBandColor(band, 0, bandShort.value)
      wavelengthBandColor(band, 1, bandLong.value)
      // Survey channel: 0 dust, 1 far infrared, 2 CO; 3 is cavity light where
      // measured and the visible dust elsewhere.
      const next = band === 'radio' ? 2 : band === 'far-infrared' ? 1 : infrared ? 3 : 0
      if (next === tracer) return
      tracer = next
      const changed: number[] = []
      sources.forEach(({ shapes, count, surveyed }, index) => {
        if (!surveyed) return
        const { near_ir: walls, survey_weights: weights } = dustGeometry(clouds[index]!)!
        for (let i = 0; i < count; i++) {
          shapes[2 * i + 1] = infrared && walls ? parseInt(walls[i]!, 16) / 15 : surveyOpacity(clouds[index]!.id, weights!, i, infrared ? 0 : tracer)
        }
        changed.push(index)
      })
      gas.fill(changed)
    },
    render(renderer, scene, camera) {
      dimByDust(scene)
      shade.dustDims.value = root.visible && bandWeights.absorption > 0
      if (root.visible && (body.visible || glow.visible)) {
        const target = renderer.getRenderTarget()
        if (target) size.set(target.width, target.height)
        else renderer.getDrawingBufferSize(size)
        gas.render(renderer, camera, size.x, size.y)
        shade.dustLayers.value = gas.target.textures[1]!
        shade.dustRange.value.copy(gas.uniforms.dustRange.value)
        shade.dustView.value.copy(size)
        shade.dustProjection.value.set(camera.projectionMatrix.elements[10]!, camera.projectionMatrix.elements[14]!)
      }
      renderer.render(scene, camera)
      drawOutline(renderer, camera)
    },
    dispose() {
      shade.dustDims.value = false
      shade.dustLayers.value = null
      gas.dispose()
      screen.dispose()
      body.material.dispose()
      glow.material.dispose()
      coverageMaterial.dispose()
      coverageMesh.geometry.dispose()
      discMaterial.dispose()
      disc.geometry.dispose()
      outlineMaterial.dispose()
      outline.geometry.dispose()
      outlineTarget?.dispose()
    },
  }
}
