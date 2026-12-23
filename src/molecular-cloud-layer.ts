import {
  AdditiveBlending, Camera, Color, CustomBlending, DataTexture, DepthTexture, Float32BufferAttribute, Group, HalfFloatType,
  InstancedBufferAttribute, InstancedBufferGeometry, LinearFilter, LinearMipmapLinearFilter, MaxEquation, Mesh, NormalBlending, OrthographicCamera,
  Material, OneFactor, OneMinusSrcAlphaFactor, OneMinusSrcColorFactor, PlaneGeometry, RedFormat, RepeatWrapping, Scene, ShaderMaterial, Vector2, Vector3, Vector4, WebGLRenderer, WebGLRenderTarget,
} from 'three'
import { cloudContrast, EOS_ID, reflectionWeight } from './cloud-extent'
import { dustGeometry, type Star } from './catalog-model'
import type { StarColorMode } from './astronomy'
import { MOLECULAR_CLOUD_BANDS, wavelengthBandColor, type WavelengthBandId } from './wavelength-vision'

export const MOLECULAR_CLOUD_MAX_SCREEN_FRACTION = 0.16
const MIN_PUFF_PIXELS = 1.6
// Illustrative attenuation only: the sampled map has no calibrated extinction.
// Keep catalog sources readable even through a dense column of overlapping puffs.
const SOURCE_ABSORPTION_GAIN = 1.2
const MAX_SOURCE_DIMMING = 0.30
// The selection outline: a contour of the selected dust's coverage at this level, in the accent of the other
// selection guides, so clouds too thin to see in a band still show where they are. The dust itself is unchanged.
const OUTLINE_COLOR = 0xe7a05b
const OUTLINE_LEVEL = 0.3
// A dark nebula's outline is its catalogued extent at its distance, kept large enough on screen to find.
const MIN_OUTLINE_PIXELS = 8

export interface MolecularCloudPuffs {
  count: number
  centers: Float32Array
  shapes: Float32Array
  realBodyColors: Float32Array
  realRimColors: Float32Array
  vividBodyColors: Float32Array
  vividRimColors: Float32Array
  cloudIndices: Float32Array
}

function hash32(value: number): number {
  value = Math.imul(value ^ value >>> 16, 0x21f0aaad)
  value = Math.imul(value ^ value >>> 15, 0x735a2d97)
  return (value ^ value >>> 15) >>> 0
}

function hashUnit(seed: number, index: number): number {
  return hash32(seed ^ Math.imul(index + 1, 0x9e3779b1)) / 0x100000000
}

function colorVariation(target: Color, amount: number): Color {
  return target.offsetHSL(amount * 0.025, amount * 0.035, amount * 0.035)
}

export function generateMolecularCloudPuffs(star: Star, cloudIndex: number): MolecularCloudPuffs {
  const cloud = dustGeometry(star)
  if (!cloud) throw new Error(`No dust geometry: ${star.id}`)
  const points = cloud.sample_points_pc
  const count = points.length / 3
  const centers = new Float32Array(count * 3)
  const shapes = new Float32Array(count * 4)
  const realBodyColors = new Float32Array(count * 3)
  const realRimColors = new Float32Array(count * 3)
  const vividBodyColors = new Float32Array(count * 3)
  const vividRimColors = new Float32Array(count * 3)
  const cloudIndices = new Float32Array(count)
  const palettes = {
    realBody: new Color(cloud.palette.real.body),
    realRim: new Color(cloud.palette.real.rim),
    vividBody: new Color(cloud.palette.exaggerated.body),
    vividRim: new Color(cloud.palette.exaggerated.rim),
  }
  const densityContrast = cloud.peak_density_cm3 && cloud.mean_density_cm3
    ? Math.min(1, Math.log10(cloud.peak_density_cm3 / cloud.mean_density_cm3 + 1) / 1.5) : 0
  for (let index = 0; index < count; index++) {
    const pointOffset = index * 3
    // Galactic (x, y, z) maps to Three.js world (x, z, -y).
    centers[pointOffset] = points[pointOffset]!
    centers[pointOffset + 1] = points[pointOffset + 2]!
    centers[pointOffset + 2] = -points[pointOffset + 1]!
    const random = hashUnit(cloud.catalog_id + 0x51f15e, index)
    const shapeOffset = index * 4
    shapes[shapeOffset] = 1.65 + 1.25 * random + 0.45 * densityContrast
    shapes[shapeOffset + 1] = cloud.opacity * (0.52 + 0.48 * hashUnit(cloud.catalog_id + 0xb5297a4d, index))
    shapes[shapeOffset + 2] = Math.PI * 2 * hashUnit(cloud.catalog_id + 0x68e31da4, index)
    shapes[shapeOffset + 3] = hashUnit(cloud.catalog_id + 0x1b56c4e9, index)
    const variation = hashUnit(cloud.catalog_id + 0x7f4a7c15, index) - 0.5
    colorVariation(palettes.realBody.clone(), variation).toArray(realBodyColors, pointOffset)
    colorVariation(palettes.realRim.clone(), variation).toArray(realRimColors, pointOffset)
    colorVariation(palettes.vividBody.clone(), variation).toArray(vividBodyColors, pointOffset)
    colorVariation(palettes.vividRim.clone(), variation).toArray(vividRimColors, pointOffset)
    cloudIndices[index] = cloudIndex
  }
  const weights = cloud.survey_weights
  if (weights) {
    const p = new Vector3()
    const blue = new Color(0x91bde8)
    const tint = new Color()
    for (let i = 0; i < count; i++) {
      const amount = reflectionWeight(p.fromArray(centers, i * 3))
      for (const colors of [realRimColors, vividRimColors]) {
        tint.fromArray(colors, i * 3).lerp(blue, amount).multiplyScalar(1 - cloudContrast(weights, i, 0) + amount).toArray(colors, i * 3)
      }
      shapes[i * 4] = cloud.radius_pc ?? 1.65
      // Negative rotation tags survey samples without another instance attribute.
      shapes[i * 4 + 2] = -shapes[i * 4 + 2]! - 0.001
      shapes[i * 4 + 1] = surveyOpacity(star.id, weights, i, 0)
    }
  }
  return { count, centers, shapes, realBodyColors, realRimColors, vividBodyColors, vividRimColors, cloudIndices }
}

/** Fraction of a survey cloud's samples to draw when each covers this many pixels. */
function surveyDetail(pixels: number) {
  return pixels < 0.45 ? 0.125 : pixels < 1.2 ? 0.5 : 1
}

function surveyOpacity(id: string, weights: string, index: number, tracer: number) {
  const contrast = cloudContrast(weights, index, tracer)
  // Eos is diffuse even where it stands out in the infrared.
  if (id === EOS_ID && tracer === 0) return 0.008 + 0.055 * contrast ** 2
  return tracer === 0 ? 0.03 + 0.45 * contrast ** 2 : 0.85 * contrast ** 2
}

interface CloudBuffers {
  centers: Float32Array
  shapes: Float32Array
  realBodyColors: Float32Array
  realRimColors: Float32Array
  vividBodyColors: Float32Array
  vividRimColors: Float32Array
  cloudIndices: Float32Array
}

export function packMolecularCloudInstances(
  sources: readonly MolecularCloudPuffs[],
  visible: readonly boolean[],
  fraction: number,
  target: CloudBuffers,
  detail?: readonly number[],
): number {
  let targetIndex = 0
  for (let sourceIndex = 0; sourceIndex < sources.length; sourceIndex++) {
    if (!visible[sourceIndex]) continue
    const source = sources[sourceIndex]!
    const scale = detail?.[sourceIndex] ?? 1
    const count = Math.max(1, Math.ceil(source.count * fraction * scale))
    for (const [sourceValues, targetValues, itemSize] of [
      [source.centers, target.centers, 3],
      [source.shapes, target.shapes, 4],
      [source.realBodyColors, target.realBodyColors, 3],
      [source.realRimColors, target.realRimColors, 3],
      [source.vividBodyColors, target.vividBodyColors, 3],
      [source.vividRimColors, target.vividRimColors, 3],
    ] as const) targetValues.set(sourceValues.subarray(0, count * itemSize), targetIndex * itemSize)
    // Widen a thinned sample to preserve the covered area. The shader
    // separately compensates for the global power-saving fraction.
    if (scale < 1) {
      const spread = Math.sqrt(source.count * fraction / count)
      for (let i = targetIndex; i < targetIndex + count; i++) target.shapes[i * 4] = target.shapes[i * 4]! * spread
    }
    target.cloudIndices.set(source.cloudIndices.subarray(0, count), targetIndex)
    targetIndex += count
  }
  return targetIndex
}

// Bake the folds once. Wrapping the lattice at each scale keeps wisps continuous
// across tile boundaries, and mipmaps average them back into haze at a distance.
function noiseTexture(): DataTexture {
  const size = 160
  const data = new Uint8Array(size * size)
  function noise(x: number, y: number, cells: number) {
    const ix = Math.floor(x * cells), iy = Math.floor(y * cells)
    const fx = x * cells - ix, fy = y * cells - iy
    const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy)
    const x0 = (ix + cells) % cells, x1 = (x0 + 1) % cells
    const top = 0x6d2b79f5 + (iy + cells) % cells, bottom = 0x6d2b79f5 + (iy + 1 + cells) % cells
    const a = hashUnit(top, x0) * (1 - u) + hashUnit(top, x1) * u
    const b = hashUnit(bottom, x0) * (1 - u) + hashUnit(bottom, x1) * u
    return a * (1 - v) + b * v
  }
  for (let i = 0; i < data.length; i++) {
    const x = (i % size) / size, y = Math.floor(i / size) / size
    // Bend broad patches at successively finer scales, then pick out narrow density ridges.
    const bend = 0.22 * noise(x, y, 4) + 0.058 * noise(y, x, 12) + 0.021 * noise(x, y, 36)
    const u = x + bend, v = y - bend
    const field = 0.52 * noise(u, v, 6) + 0.28 * noise(u, v, 13) + 0.14 * noise(u, v, 29) + 0.06 * noise(x, y, 73)
    const ridge = Math.max(0, 1 - 5 * Math.abs(field - 0.55))
    data[i] = Math.round(255 * (0.49 * field ** 2 + 0.51 * ridge ** 2))
  }
  const texture = new DataTexture(data, size, size, RedFormat)
  texture.wrapS = texture.wrapT = RepeatWrapping
  texture.generateMipmaps = true
  texture.minFilter = LinearMipmapLinearFilter
  texture.magFilter = LinearFilter
  texture.needsUpdate = true
  return texture
}

export interface MolecularCloudLayer {
  root: Group
  setVisible(visible: readonly boolean[]): void
  setLevelOfDetail(fraction: number): void
  setSourceDepthCapture(enabled: boolean): void
  setMultisampling(enabled: boolean): void
  setColorMode(mode: StarColorMode): void
  setViewportHeight(pixels: number): void
  setSelected(id: string | null): void
  /** Absorbs light as in visible light, more or less, or glows in the band's false colors where clouds emit. */
  setBand(band: WavelengthBandId): void
  instanceCount(): number
  render(renderer: WebGLRenderer, scene: Scene, camera: Camera): void
  dispose(): void
}

/**
 * Draws clouds and free-standing dark nebulae from their dust geometry. A selected dark nebula that a cloud holds
 * highlights the part of that cloud inside its outline and dust layer.
 */
export function createMolecularCloudLayer(clouds: readonly Star[], mode: StarColorMode, anchoredNebulae: readonly Star[] = []): MolecularCloudLayer {
  const sources = clouds.map((cloud, index) => generateMolecularCloudPuffs(cloud, index))
  const capacity = sources.reduce((sum, source) => sum + source.count, 0)
  const geometry = new InstancedBufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3))
  geometry.setIndex([0, 1, 2, 0, 2, 3])
  const buffers: CloudBuffers = {
    centers: new Float32Array(capacity * 3),
    shapes: new Float32Array(capacity * 4),
    realBodyColors: new Float32Array(capacity * 3),
    realRimColors: new Float32Array(capacity * 3),
    vividBodyColors: new Float32Array(capacity * 3),
    vividRimColors: new Float32Array(capacity * 3),
    cloudIndices: new Float32Array(capacity),
  }
  const attributes = [
    ['puffCenter', new InstancedBufferAttribute(buffers.centers, 3)],
    ['puffShape', new InstancedBufferAttribute(buffers.shapes, 4)],
    ['puffRealBody', new InstancedBufferAttribute(buffers.realBodyColors, 3)],
    ['puffRealRim', new InstancedBufferAttribute(buffers.realRimColors, 3)],
    ['puffVividBody', new InstancedBufferAttribute(buffers.vividBodyColors, 3)],
    ['puffVividRim', new InstancedBufferAttribute(buffers.vividRimColors, 3)],
    ['puffCloudIndex', new InstancedBufferAttribute(buffers.cloudIndices, 1)],
  ] as const
  for (const [name, attribute] of attributes) geometry.setAttribute(name, attribute)
  geometry.instanceCount = 0
  const noise = noiseTexture()
  const uniforms = {
    visibleLight: { value: true },
    illuminatedCloud: { value: -1 },
    illumination: { value: new Color() },
    noiseMap: { value: noise },
    colorMix: { value: mode === 'exaggerated' ? 1 : 0 },
    rimGain: { value: mode === 'exaggerated' ? 0.18 : 0.1 },
    alphaScale: { value: 1 },
    viewportHeight: { value: 1 },
    maxScreenFraction: { value: MOLECULAR_CLOUD_MAX_SCREEN_FRACTION },
    minPixels: { value: MIN_PUFF_PIXELS },
    selectedCloudIndex: { value: -1 },
    // World direction and cosine of the selected dark nebula's outline; w below -1 selects the whole cloud.
    selectedCone: { value: new Vector4(0, 0, 0, -2) },
    selectedDepth: { value: new Vector2() },
  }
  const vertexShader = `
    attribute vec3 puffCenter;
    attribute vec4 puffShape;
    attribute vec3 puffRealBody;
    attribute vec3 puffRealRim;
    attribute vec3 puffVividBody;
    attribute vec3 puffVividRim;
    attribute float puffCloudIndex;
    uniform float colorMix;
    uniform float rimGain;
    uniform float alphaScale;
    uniform float viewportHeight;
    uniform float maxScreenFraction;
    uniform float minPixels;
    uniform float selectedCloudIndex;
    uniform bool visibleLight;
    uniform float illuminatedCloud;
    uniform vec3 illumination;
    varying vec3 scattered;
    uniform vec4 selectedCone;
    uniform vec2 selectedDepth;
    varying vec2 vUv;
    varying vec2 vNoiseUv;
    varying vec3 vDustLight;
    varying float vAlpha;
    varying float vSelected;
    varying float vFade;
    void main() {
      vec4 viewCenter = modelViewMatrix * vec4(puffCenter, 1.0);
      float depth = -viewCenter.z;
      float radius = puffShape.x;
      float nearFade = smoothstep(radius * 0.7, radius * 3.2, depth);
      vFade = nearFade;
      float pixelRadius = radius * projectionMatrix[1][1] * 0.5 * viewportHeight / max(depth, 1e-6);
      float screenScale = min(1.0, viewportHeight * maxScreenFraction / max(pixelRadius, 1e-6));
      float grow = max(1.0, minPixels / max(pixelRadius, 1e-6));
      vAlpha = puffShape.y * alphaScale * nearFade / (grow * grow);
      if (vAlpha < 0.0005) {
        gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
        return;
      }
      vSelected = 1.0 - step(0.25, abs(puffCloudIndex - selectedCloudIndex));
      if (selectedCone.w > -1.5) {
        float reach = length(puffCenter);
        vSelected *= step(selectedCone.w, dot(puffCenter / max(reach, 1e-6), selectedCone.xyz))
          * step(selectedDepth.x, reach) * step(reach, selectedDepth.y);
      }
      #ifdef SELECTION_ONLY
      if (vSelected < 0.5) {
        gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
        return;
      }
      #endif
      vec3 bodyColor = mix(puffRealBody, puffVividBody, colorMix);
      vec3 rimColor = mix(puffRealRim, puffVividRim, colorMix);
      // Fade the edge light before individual strands become too small to resolve.
      vDustLight = mix(bodyColor, rimColor, 0.6) * rimGain * mix(1.0, 2.0, vSelected)
        * smoothstep(5.0, 36.0, pixelRadius);
      scattered = visibleLight && puffShape.z < 0. ? rimColor * mix(.05, .18, colorMix) : vec3(0.);
      if (abs(puffCloudIndex - illuminatedCloud) < .25) scattered = illumination;
      // Stretch and rotate the strands independently for each sample.
      float c = cos(puffShape.z);
      float s = sin(puffShape.z);
      vUv = mat2(c, s, -s, c) * position.xy;
      vNoiseUv = vUv * vec2(0.25, 0.46) + vec2(puffShape.w, puffShape.w * 7.0);
      gl_Position = projectionMatrix * (viewCenter + vec4(position.xy * radius * screenScale * grow, 0.0, 0.0));
    }
  `
  // Use one column profile for sky absorption, catalog source dimming and emission.
  // Leave the sampled cores intact and let the dust break up toward the outskirts.
  const dustProfile = `
    uniform sampler2D noiseMap;
    varying vec2 vUv;
    varying vec2 vNoiseUv;
    varying float vAlpha;
    float dustColumn(float r2, out float filaments) {
      filaments = texture2D(noiseMap, vNoiseUv).r;
      float structure = mix(1.0, 0.04 + 3.5 * filaments, smoothstep(0.0, 0.11, r2));
      return vAlpha * pow(1.0 - r2, 1.65) * structure;
    }
  `
  const bodyMaterial = new ShaderMaterial({
    uniforms,
    transparent: true,
    blending: NormalBlending,
    depthTest: true,
    depthWrite: false,
    toneMapped: false,
    vertexShader,
    fragmentShader: `
      ${dustProfile}
      varying vec3 scattered;
      varying vec3 vDustLight;
      void main() {
        float r2 = dot(vUv, vUv);
        if (r2 >= 1.0) discard;
        float filaments;
        float column = dustColumn(r2, filaments);
        // Faint scattered light in the diffuse folds, in the same pass as absorption.
        float edge = smoothstep(0.01, 0.16, r2) * (1.0 - filaments) * (1.0 - filaments) * 0.62;
        vec3 light = scattered * (1.28 - filaments) + vDustLight * edge;
        gl_FragColor = vec4(light, 1.0 - exp(-2.4 * column));
        #include <colorspace_fragment>
      }
    `,
  })
  // Accumulate optical depth in floating point, rather than blending tiny
  // changes into an 8-bit framebuffer where faint stellar light rounds away.
  const sourceAbsorptionMaterial = new ShaderMaterial({
    uniforms: { ...uniforms, sceneDepth: { value: null as DepthTexture | null }, viewportSize: { value: new Vector2() } },
    transparent: true,
    blending: AdditiveBlending,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    vertexShader,
    fragmentShader: `
      ${dustProfile}
      uniform sampler2D sceneDepth;
      uniform vec2 viewportSize;
      void main() {
        float r2 = dot(vUv, vUv);
        if (r2 >= 1.0) discard;
        // Include transparent source surfaces as well as opaque stellar cores.
        if (gl_FragCoord.z > texture2D(sceneDepth, gl_FragCoord.xy / viewportSize).r) discard;
        float filaments;
        float opticalDepth = dustColumn(r2, filaments);
        gl_FragColor = vec4(opticalDepth, 0.0, 0.0, 1.0);
      }
    `,
  })
  // Cold dust (far infrared) and carbon monoxide (radio) shine where the clouds are densest.
  const glowScale = { value: 0 }
  const glowMaterial = new ShaderMaterial({
    uniforms: { ...uniforms, alphaScale: glowScale, bandShort: { value: new Color() }, bandLong: { value: new Color() } },
    transparent: true,
    // The screen compositing of nebula light, so overlapping clouds roll off instead of clipping.
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcColorFactor,
    blendSrcAlpha: OneFactor,
    blendDstAlpha: OneMinusSrcAlphaFactor,
    premultipliedAlpha: true,
    depthTest: true,
    depthWrite: false,
    toneMapped: false,
    vertexShader,
    fragmentShader: `
      ${dustProfile}
      uniform vec3 bandShort;
      uniform vec3 bandLong;
      varying float vSelected;
      void main() {
        float r2 = dot(vUv, vUv);
        if (r2 >= 1.0) discard;
        float filaments;
        float column = dustColumn(r2, filaments) * mix(1.0, 1.6, vSelected);
        float alpha = 1.0 - exp(-column * 0.6);
        gl_FragColor = vec4(mix(bandLong, bandShort, filaments), 1.0);
        #include <colorspace_fragment>
        gl_FragColor = vec4(gl_FragColor.rgb * alpha, alpha);
      }
    `,
  })
  // Coverage of the selected puffs, independent of the band: the union of their discs, kept by MAX blending.
  const coverageMaterial = new ShaderMaterial({
    uniforms: { ...uniforms, alphaScale: { value: 1 } },
    defines: { SELECTION_ONLY: '' },
    blending: CustomBlending,
    blendEquation: MaxEquation,
    blendSrc: OneFactor,
    blendDst: OneFactor,
    depthTest: false,
    depthWrite: false,
    vertexShader,
    fragmentShader: `
      varying vec2 vUv;
      varying float vFade;
      void main() {
        float r2 = dot(vUv, vUv);
        if (r2 >= 1.0) discard;
        // Puffs around the camera fade like the dust, so no stray contours ring the screen from inside a cloud.
        gl_FragColor = vec4((1.0 - r2) * vFade, 0.0, 0.0, 1.0);
      }
    `,
  })
  // Only the selected cloud's puffs, so the pass costs nothing for the thousands of others.
  const coverageMesh = new Mesh(new InstancedBufferGeometry(), coverageMaterial)
  function selectCoverage(index: number): void {
    coverageMesh.geometry.dispose()
    const source = sources[index]
    const selection = new InstancedBufferGeometry()
    // Its own quad: disposing a geometry frees its buffers, which must not be the shared puff geometry's.
    selection.setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3))
    selection.setIndex([0, 1, 2, 0, 2, 3])
    if (source) {
      selection.setAttribute('puffCenter', new InstancedBufferAttribute(source.centers, 3))
      selection.setAttribute('puffShape', new InstancedBufferAttribute(source.shapes, 4))
      selection.setAttribute('puffCloudIndex', new InstancedBufferAttribute(source.cloudIndices, 1))
    }
    selection.instanceCount = source ? Math.max(1, Math.ceil(source.count * fraction)) : 0
    coverageMesh.geometry = selection
  }
  coverageMesh.frustumCulled = false
  const coverageScene = new Scene()
  // A selected dark nebula's catalogued extent: one disc at its position, at least MIN_OUTLINE_PIXELS across.
  const discCenter = new Vector3()
  const discMaterial = new ShaderMaterial({
    uniforms: {
      center: { value: discCenter }, radius: { value: 1 },
      viewportHeight: uniforms.viewportHeight, minPixels: { value: MIN_OUTLINE_PIXELS },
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

  const glow = new Mesh(geometry, glowMaterial)
  glow.frustumCulled = false
  glow.renderOrder = 1.8
  glow.visible = false
  const body = new Mesh(geometry, bodyMaterial)
  body.frustumCulled = false
  // Source attenuation is composited separately and capped so dense clouds cannot erase objects.
  body.renderOrder = 1.8
  const sourceAbsorption = new Mesh(geometry, sourceAbsorptionMaterial)
  sourceAbsorption.frustumCulled = false
  const root = new Group()
  root.add(body, glow)
  root.visible = false
  const absorptionScene = new Scene()
  absorptionScene.add(sourceAbsorption)
  const compositeScene = new Scene()
  const compositeCamera = new OrthographicCamera(-1, 1, 1, -1, 0, 1)
  const compositeGeometry = new PlaneGeometry(2, 2)
  const compositeMaterial = new ShaderMaterial({
    uniforms: { sceneColor: { value: null }, opticalDepth: { value: null } },
    depthTest: false, depthWrite: false, toneMapped: false,
    vertexShader: `varying vec2 vUv;
      void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader: `
      uniform sampler2D sceneColor;
      uniform sampler2D opticalDepth;
      varying vec2 vUv;
      void main() {
        float density = texture2D(opticalDepth, vUv).r;
        float transmission = 1.0 - ${MAX_SOURCE_DIMMING} * (1.0 - exp(-density * ${SOURCE_ABSORPTION_GAIN}));
        gl_FragColor = texture2D(sceneColor, vUv);
        gl_FragColor.rgb *= transmission;
      }
    `,
  })
  const composite = new Mesh(compositeGeometry, compositeMaterial)
  composite.frustumCulled = false
  compositeScene.add(composite)
  let sceneTarget: WebGLRenderTarget | undefined
  let absorptionTarget: WebGLRenderTarget | undefined
  function releaseTargets(): void {
    sceneTarget?.dispose()
    absorptionTarget?.dispose()
    sceneTarget = absorptionTarget = undefined
  }
  const viewportSize = new Vector2()
  const clearColor = new Color()
  const displayCapture = { value: false }
  const depthCapture = { value: false }
  const capturedMaterials = new WeakSet<Material>()

  function prepareDisplayCapture(scene: Scene): void {
    // Three renders intermediate targets in linear color. Preserve the existing
    // display-space blending of the sky, nebulae and halos for this capture;
    // otherwise enabling dust would make faint stellar glow brighter.
    scene.traverse((object) => {
      const objectMaterial = (object as Mesh).material
      if (!objectMaterial) return
      for (const material of Array.isArray(objectMaterial) ? objectMaterial : [objectMaterial]) {
        if (capturedMaterials.has(material)) continue
        capturedMaterials.add(material)
        const compile = material.onBeforeCompile
        const cacheKey = material.customProgramCacheKey()
        material.onBeforeCompile = function (shader, renderer) {
          compile.call(this, shader, renderer)
          shader.uniforms.cloudDisplayCapture = displayCapture
          shader.uniforms.cloudDepthCapture = depthCapture
          // Every output: a shader may write its color on several paths, such as the sky's band and visible-light branches.
          shader.fragmentShader = `uniform bool cloudDisplayCapture;\nuniform bool cloudDepthCapture;\n${shader.fragmentShader}`.replaceAll(
            '#include <colorspace_fragment>',
            'if (cloudDepthCapture && gl_FragColor.a <= 0.0) discard;\nif (cloudDisplayCapture) gl_FragColor = sRGBTransferOETF(gl_FragColor);\nelse {\n#include <colorspace_fragment>\n}',
          )
        }
        material.customProgramCacheKey = () => `${cacheKey}:cloud-display-capture`
        material.needsUpdate = true
      }
    })
  }

  function captureSourceDepth(renderer: WebGLRenderer, scene: Scene, camera: Camera): void {
    // Halos and emitting gas normally leave depth untouched so their light can
    // blend. Record their visible fragments only after capturing that color,
    // otherwise clouds behind them incorrectly attenuate the foreground light.
    const materials = new Map<Material, { colorWrite: boolean; depthWrite: boolean; visible: boolean }>()
    const autoClear = renderer.autoClear
    const background = scene.background
    root.visible = false
    scene.traverseVisible((object) => {
      const objectMaterial = (object as Mesh).material
      if (!objectMaterial) return
      for (const material of Array.isArray(objectMaterial) ? objectMaterial : [objectMaterial]) {
        if (materials.has(material)) continue
        materials.set(material, { colorWrite: material.colorWrite, depthWrite: material.depthWrite, visible: material.visible })
        // Opaque cores already supplied depth; screen overlays do not occlude.
        material.visible &&= material.depthTest && !material.depthWrite
        material.colorWrite = false
        material.depthWrite = true
      }
    })
    try {
      renderer.autoClear = false
      scene.background = null
      depthCapture.value = true
      renderer.render(scene, camera)
    } finally {
      depthCapture.value = false
      scene.background = background
      renderer.autoClear = autoClear
      root.visible = true
      for (const [material, state] of materials) Object.assign(material, state)
    }
  }
  const cloudIndexById = new Map(clouds.map((cloud, index) => [cloud.id, index]))
  const anchoredById = new Map(anchoredNebulae.map((nebula) => [nebula.id, nebula]))
  const darkNebulaById = new Map([...anchoredNebulae, ...clouds.filter((cloud) => cloud.dark_nebula)].map((nebula) => [nebula.id, nebula]))
  const coneDirection = new Vector3()
  let visibility: boolean[] = clouds.map(() => false)
  const detail = sources.map(() => 1)
  const surveyed = clouds.flatMap((star, index) => {
    const cloud = dustGeometry(star)
    return cloud?.survey_weights ? [{ index, id: star.id, cloud, weights: cloud.survey_weights,
      center: new Vector3(star.x_pc, star.z_pc, -star.y_pc), radius: sources[index]!.shapes[0]! }] : []
  })
  // The cloud with measured cavity walls glows along them in the near infrared.
  const cavityCloud = surveyed.find(({ cloud }) => cloud.near_ir)?.index ?? -1
  const eye = new Vector3()
  let fraction = 1
  let sourceDepthCapture = true
  let samples = 2
  let bandWeights = MOLECULAR_CLOUD_BANDS.visible
  let packedKey = ''
  let tracer = 0

  function repack(): void {
    const key = `${fraction}:${visibility.map(Number).join('')}`
    if (key === packedKey) return
    packedKey = key
    const count = packMolecularCloudInstances(sources, visibility, fraction, buffers, detail)
    geometry.instanceCount = count
    root.visible = count > 0
    uniforms.alphaScale.value = bandWeights.absorption / fraction
    glowScale.value = bandWeights.glow / fraction
    if (count === 0) {
      // The full-screen capture targets are tens of MB; recreate them when clouds return.
      releaseTargets()
      return
    }
    for (const [, attribute] of attributes) {
      attribute.clearUpdateRanges()
      attribute.addUpdateRange(0, count * attribute.itemSize)
      attribute.needsUpdate = true
    }
  }

  /** Draws the selected cloud's or dark nebula's outline over the frame just rendered. */
  function drawOutline(renderer: WebGLRenderer, camera: Camera): void {
    const cloudOutlined = coverageMesh.visible && visibility[uniforms.selectedCloudIndex.value] === true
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
      renderer.render(outlineScene, compositeCamera)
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
      repack()
    },
    setLevelOfDetail(next) {
      if (!(next > 0 && next <= 1)) return
      fraction = next
      repack()
      const source = sources[uniforms.selectedCloudIndex.value]
      if (source) coverageMesh.geometry.instanceCount = Math.max(1, Math.ceil(source.count * fraction))
    },
    setSourceDepthCapture(enabled) {
      sourceDepthCapture = enabled
    },
    setMultisampling(enabled) {
      const next = enabled ? 2 : 0
      if (next === samples) return
      samples = next
      // Sample count is fixed per target; the next render recreates them.
      releaseTargets()
    },
    setColorMode(next) {
      uniforms.colorMix.value = next === 'exaggerated' ? 1 : 0
      uniforms.rimGain.value = next === 'exaggerated' ? 0.18 : 0.1
    },
    setViewportHeight(pixels) {
      if (pixels > 0) uniforms.viewportHeight.value = pixels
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
      uniforms.selectedCloudIndex.value = id === null ? -1 : cloudIndexById.get(nebula?.parent_cloud_id ?? id) ?? -1
      if (!selected) selectCoverage(uniforms.selectedCloudIndex.value)
      if (!nebula) {
        uniforms.selectedCone.value.w = -2
        return
      }
      // The highlighted part of the cloud uses the outline and depth window that anchored the nebula to it
      // (scripts/author-dark-clouds.py), so its sampled puffs fall inside.
      const longitude = nebula.galactic_longitude_deg * Math.PI / 180
      const latitude = nebula.galactic_latitude_deg * Math.PI / 180
      coneDirection.set(Math.cos(latitude) * Math.cos(longitude), Math.sin(latitude), -Math.cos(latitude) * Math.sin(longitude))
      const [near, far] = nebula.distance_range_pc
      const margin = Math.max(15, 0.15 * nebula.distance_pc)
      const radius = Math.max(nebula.angular_diameter_arcmin / 120, 0.3) * Math.PI / 180
      uniforms.selectedCone.value.set(coneDirection.x, coneDirection.y, coneDirection.z, Math.cos(radius))
      uniforms.selectedDepth.value.set(Math.min(near, nebula.distance_pc - margin), Math.max(far, nebula.distance_pc + margin))
    },
    setBand(band) {
      bandWeights = MOLECULAR_CLOUD_BANDS[band]
      uniforms.visibleLight.value = band === 'visible'
      const infrared = band === 'near-infrared'
      uniforms.illuminatedCloud.value = infrared ? cavityCloud : band === 'ultraviolet' ? cloudIndexById.get(EOS_ID) ?? -1 : -1
      if (infrared) uniforms.illumination.value.setRGB(1, .42, .13)
      else uniforms.illumination.value.setRGB(.14, .28, .84)
      // Survey channel: 0 dust, 1 far infrared, 2 CO; 3 is cavity light where
      // measured and the visible dust elsewhere.
      const next = band === 'radio' ? 2 : band === 'far-infrared' ? 1 : infrared ? 3 : 0
      if (next !== tracer) {
        tracer = next
        for (const { index, id, cloud, weights } of surveyed) {
          const { shapes, count } = sources[index]!
          for (let i = 0; i < count; i++) {
            shapes[4 * i + 1] = infrared && cloud.near_ir
              ? parseInt(cloud.near_ir[i]!, 16) / 15
              : surveyOpacity(id, weights, i, infrared ? 0 : tracer)
          }
        }
        packedKey = ''
        repack()
      }
      body.visible = bandWeights.absorption > 0
      glow.visible = bandWeights.glow > 0
      wavelengthBandColor(band, 0, glowMaterial.uniforms.bandShort!.value)
      wavelengthBandColor(band, 1, glowMaterial.uniforms.bandLong!.value)
      uniforms.alphaScale.value = bandWeights.absorption / fraction
      glowScale.value = bandWeights.glow / fraction
      // Without absorption there is nothing to capture; dropping the targets frees tens of MB.
      if (bandWeights.absorption === 0) releaseTargets()
    },
    instanceCount: () => geometry.instanceCount,
    render(renderer, scene, camera) {
      if (root.visible) {
        eye.setFromMatrixPosition(camera.matrixWorld)
        const focalLength = 0.5 * camera.projectionMatrix.elements[5]! * uniforms.viewportHeight.value
        let changed = false
        for (const { index, center, radius } of surveyed) {
          if (!visibility[index]) continue
          // Switch only 15% past a boundary, so a camera resting near one doesn't repack every frame.
          const pixels = radius * focalLength / eye.distanceTo(center)
          const next = Math.min(Math.max(detail[index]!, surveyDetail(pixels / 1.15)), surveyDetail(pixels * 1.15))
          if (detail[index] === next) continue
          detail[index] = next
          changed = true
        }
        if (changed) {
          packedKey = ''
          repack()
        }
      }
      if (!root.visible || bandWeights.absorption === 0) {
        renderer.render(scene, camera)
        drawOutline(renderer, camera)
        return
      }
      const previousTarget = renderer.getRenderTarget()
      if (previousTarget) viewportSize.set(previousTarget.width, previousTarget.height)
      else renderer.getDrawingBufferSize(viewportSize)
      if (!sceneTarget) {
        sceneTarget = new WebGLRenderTarget(viewportSize.x, viewportSize.y, { samples })
        sceneTarget.depthTexture = new DepthTexture(viewportSize.x, viewportSize.y)
        // Only optical depth (red) is read back, so a single half-float channel suffices. The dust is soft, so half the pixels along each side do too.
        absorptionTarget = new WebGLRenderTarget(1, 1, { type: HalfFloatType, format: RedFormat, depthBuffer: false })
        sourceAbsorptionMaterial.uniforms.sceneDepth!.value = sceneTarget.depthTexture
        compositeMaterial.uniforms.sceneColor!.value = sceneTarget.texture
        compositeMaterial.uniforms.opticalDepth!.value = absorptionTarget.texture
      }
      sceneTarget.setSize(viewportSize.x, viewportSize.y)
      absorptionTarget!.setSize(Math.ceil(viewportSize.x / 2), Math.ceil(viewportSize.y / 2))
      sourceAbsorptionMaterial.uniforms.viewportSize!.value.set(absorptionTarget!.width, absorptionTarget!.height)
      renderer.getClearColor(clearColor)
      const clearAlpha = renderer.getClearAlpha()
      const background = scene.background
      const autoReset = renderer.info.autoReset
      if (autoReset) renderer.info.reset()
      renderer.info.autoReset = false
      try {
        prepareDisplayCapture(scene)
        displayCapture.value = true
        if (background instanceof Color) scene.background = background.clone().convertLinearToSRGB()
        renderer.setClearColor(clearColor.clone().convertLinearToSRGB(), clearAlpha)
        renderer.setRenderTarget(sceneTarget)
        renderer.render(scene, camera)
        // Without it only opaque cores shield their light; translucent sources in front of clouds dim too.
        if (sourceDepthCapture) captureSourceDepth(renderer, scene, camera)
        scene.background = background
        displayCapture.value = false
        renderer.setRenderTarget(absorptionTarget!)
        renderer.setClearColor(0x000000, 0)
        renderer.render(absorptionScene, camera)
        renderer.setClearColor(clearColor, clearAlpha)
        renderer.setRenderTarget(previousTarget)
        renderer.render(compositeScene, compositeCamera)
      } finally {
        scene.background = background
        displayCapture.value = false
        renderer.setClearColor(clearColor, clearAlpha)
        renderer.setRenderTarget(previousTarget)
        renderer.info.autoReset = autoReset
      }
      drawOutline(renderer, camera)
    },
    dispose() {
      geometry.dispose()
      bodyMaterial.dispose()
      sourceAbsorptionMaterial.dispose()
      releaseTargets()
      compositeGeometry.dispose()
      compositeMaterial.dispose()
      glowMaterial.dispose()
      coverageMaterial.dispose()
      coverageMesh.geometry.dispose()
      discMaterial.dispose()
      disc.geometry.dispose()
      outlineMaterial.dispose()
      outline.geometry.dispose()
      outlineTarget?.dispose()
      noise.dispose()
    },
  }
}
