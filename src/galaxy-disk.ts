import { BackSide, ClampToEdgeWrapping, LinearFilter, LinearMipmapLinearFilter, Texture, BoxGeometry, Color, HalfFloatType, Matrix3, Matrix4, Mesh, NoBlending, PlaneGeometry, RedFormat, Scene, ShaderMaterial, UnsignedByteType, Vector2, Vector3, WebGLRenderTarget, type Camera, type Object3D, type WebGLRenderer } from 'three'
import type { StarColorMode } from './astronomy'
import { galactocentricToWorld } from './milky-way-arms'
import { acquireVolumeNoise, MOST_PIXELS, nebulaVolumeNoise, noiseTexture } from './nebula-layer'
import type { GalaxyComponent } from './galaxy-layer'
import { GALAXY_BANDS, wavelengthBandColor, type WavelengthBandId } from './wavelength-vision'

// The Galactic Center in world pc, where the Milky Way model is centered.
export const GALACTIC_CENTER = new Vector3(...galactocentricToWorld(0, 0, 0))

export type DiskProfiles = Record<WavelengthBandId, {
  central: number; disk: number; young: number; knots: number; field: number
}>

export interface DiskAppearance {
  sizePc: [number, number, number]
  /** Parsecs per shader unit. Defaults to a kiloparsec. */
  unitPc?: number
  profiles: DiskProfiles
  /** GLSL in disk coordinates, supplying light and transmission. */
  shader: string
  /** GLSL functions the shader calls. */
  functions?: string
  /** Extra uniforms, declared in the functions. Galaxies that differ only in these share one compiled shader. */
  uniforms?: Record<string, { value: unknown }>
  /** Objects within the disk, in its frame and sharing its uniforms. Prepares them for each drawing, and again after a lost context. */
  contents?: (uniforms: Record<string, { value: unknown }>) => {
    mesh: Mesh
    prepare(renderer: WebGLRenderer, again: boolean, camera: Camera): void
    dispose(): void
  }
  /** Keeps light and transmission unmapped for the contents; only atHalfResolution draws such a disk. */
  linear?: boolean
  /** GLSL that adjusts linear light before it is shown. */
  tone?: string
  /** Supplies the shader with the nebulae's three-dimensional noise. */
  volume?: boolean
  /** A disk’s extent in shader units. Its functions supply gasAt and starsAt, whose sums along the ray the shader receives. */
  layers?: { radius: number; gas: number; stars: number; step: number
    /** For small bodies in a wide disk: samples crowd within this distance of its center, and the gas layer, thin enough
     * to stay sharp from above, grows to `edge` where it is seen from the side. */
    core?: { reach: number; edge: number } }
  /** Image of the disk's measured structure, bound to structureMap once the galaxy is first shown; a missing one is black. */
  structureMap?: string
}

async function loadStructureMap(url: string): Promise<Texture> {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`Could not load a galaxy map (${response.status}).`)
  // Brightnesses are data, so no color profile may change them.
  const image = await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
  // One channel takes a quarter of the memory.
  const texture = new Texture(image)
  texture.format = RedFormat
  texture.flipY = false
  texture.wrapS = texture.wrapT = ClampToEdgeWrapping
  texture.magFilter = LinearFilter
  texture.minFilter = LinearMipmapLinearFilter
  // The decoded copy is as large as the texture.
  texture.onUpdate = () => image.close()
  texture.needsUpdate = true
  return texture
}

/** A disk's structure map, held only while the galaxy is wide enough on screen to show it. */
interface StructureMap {
  readonly loaded: boolean
  load(onLoad: () => void): void
  /** Frees its graphics memory; it loads again when needed, usually from the browser's cache. */
  release(): void
}

/** GLSL for the part of a ray inside a disk of this radius (kpc). */
export const diskRay = (radius: number) => `
      vec2 crossing(vec3 dir, float height) {
        float a = dot(dir.xy, dir.xy) + 1e-8;
        float b = dot(eye.xy, dir.xy);
        float h = b * b - a * (dot(eye.xy, eye.xy) - ${(radius * radius).toFixed(2)});
        if (h <= 0.) return vec2(0.);
        h = sqrt(h);
        float rise = abs(dir.z) < 1e-5 ? 1e-5 : dir.z;
        vec2 z = (vec2(-height, height) - eye.z) / rise;
        return vec2(max(0., max((-b - h) / a, min(z.x, z.y))), min((-b + h) / a, max(z.x, z.y)));
      }
`

// Follow the ray through the disk's thin gas layer and thicker stellar layer.
// Every sample stays fixed in the disk, so lanes keep their shape as the camera
// moves past, over and through them. Grazing rays take longer steps; patterns
// narrower than a step blend into their average instead of breaking up.
const layerFunctions = ({ radius, gas, stars, step, core }: NonNullable<DiskAppearance['layers']>) => {
  const gasHeight = (share: number, digits: number) => core ? `(gasHeight * ${share.toFixed(5)})` : (share * gas).toFixed(digits)
  return `
      const int GAS_STEPS = ${core ? 32 : 20};
      const int STAR_STEPS = ${core ? 18 : 6};
      float footprint = 0., stretch = 0., climb = 0.;
      float noiseAt(vec2 p, float frequency) {
        // Fade unresolved octaves instead of letting subpixel lanes sparkle in motion.
        float fade = 1. - smoothstep(.045, .18, frequency * footprint);
        return fade > 0. ? (textureLod(noiseMap, p, 0.).r - .5) * fade : 0.;
      }
      // Clumps about this many kpc across in all three dimensions.
      float clumpsAt(vec3 p, float size) {
        float fade = 1. - smoothstep(.35, 1.1, footprint / size);
        // Turned off the disk's axes, so the noise grid never lines up with them.
        const mat3 turn = mat3(.64, .48, -.6, -.6, .8, 0., .48, .36, .8);
        return fade > 0. ? density(turn * p / (32. * size)) * fade : 0.;
      }
      float band(float x, float width) {
        float wide = sqrt(width * width + .12 * stretch * stretch);
        return width / wide * ridge(x / wide);
      }
      void gasAt(vec3 p, out float dust, out vec4 glow, out float mottle);
      vec2 starsAt(vec3 p);

${diskRay(radius)}
      // Sample positions crowd toward the camera on long paths that start beside it.
      const float NEAR = .6;
${core ? `      float middle = 0.;
      float spacingAt(float s) { return length(vec2(${core.reach.toFixed(3)}, s - middle)); }
      vec2 crowded(vec2 range) { return asinh((range - middle) / ${core.reach.toFixed(3)}); }
      float stepAt(vec2 range, float u) { vec2 ends = crowded(range); return middle + ${core.reach.toFixed(3)} * sinh(mix(ends.x, ends.y, u)); }
      float growthOf(vec2 range, float count) { vec2 ends = crowded(range); return (ends.y - ends.x) / count; }` : `      float stepAt(vec2 range, float u) { return (range.x + NEAR) * pow((range.y + NEAR) / (range.x + NEAR), u) - NEAR; }
      float spacingAt(float s) { return s + NEAR; }
      float growthOf(vec2 range, float count) { return log((range.y + NEAR) / (range.x + NEAR)) / count; }`}
      float stepCount(vec2 range, float spread, float size, float most) {
        return clamp(2.5 + (range.y - range.x) * spread / size, 2.5, most);
      }

      // Exact share of a sech² layer within one step, so thin layers never break into stripes.
      float layerPart(float z, float rise, float size, float height) {
        float reach = .5 * rise * size / height;
        float middle = z / height;
        if (abs(reach) < .05) { float c = 1. / cosh(min(abs(middle), 20.)); return c * c * size; }
        return (tanh(clamp(middle + reach, -20., 20.)) - tanh(clamp(middle - reach, -20., 20.))) * height / rise;
      }

      void throughLayers(vec3 dir, float pixel, float column, out float dust, out vec4 glow, out float mottle, out vec2 stars, out float behind, out float lane) {
        dust = mottle = behind = lane = 0.;
        glow = vec4(0.);
        stars = vec2(0.);
${core ? `        middle = -dot(eye, dir);
        float gasHeight = mix(${core.edge.toFixed(4)}, ${gas.toFixed(4)}, smoothstep(.04, .4, abs(dir.z)));
` : ''}        float spread = length(dir.xy);
        vec2 range = crossing(dir, ${gasHeight(1.7, 3)});
        float weight = 1e-5, spreadT = 0.;
        if (range.y > range.x) {
          float count = stepCount(range, spread, max(${(core ? step / 4 : step).toFixed(3)}, 2. * range.x * pixel), float(GAS_STEPS));
          float growth = growthOf(range, count);
          // Long grazing steps would line up into scan lines. Stagger them between pixels.
          float shift = (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) - .5)
                      * .8 * smoothstep(.6, 1., count / float(GAS_STEPS));
          for (int i = 0; i < GAS_STEPS; i++) {
            float at = float(i) + .5 + shift;
            // The last sample fades in, so the count never shows.
            float part = min(1., count - float(i));
            if (part <= 0.) break;
            float s = stepAt(range, at / count);
            float size = spacingAt(s) * growth;
            vec3 p = eye + dir * s;
            stretch = size * spread;
            climb = size * abs(dir.z);
            footprint = max(1.3 * s * pixel, .5 * stretch);
            float amount = layerPart(p.z, dir.z, size, ${gasHeight(Math.sqrt(Math.PI) / 2, 5)}) * part;
            if (amount < 1e-4) continue;
            float lanes; vec4 light; float spots;
            gasAt(p, lanes, light, spots);
            dust += lanes * amount;
            glow += light * amount;
            mottle += spots * amount;
            weight += amount;
            lane += lanes * amount * s;
            spreadT += lanes * amount * s * s;
          }
          mottle /= weight + ${gasHeight(0.15, 4)};
        }
        lane /= max(dust, 1e-6);
        float soft = sqrt(max(0., spreadT / max(dust, 1e-6) - lane * lane)) + ${gasHeight(1, 3)};
        // Match the light of a path straight through the layer, then let it grow
        // more slowly toward edge-on, as the projected light of the disk does.
        float gain = column * length(vec2(dir.z, .04)) / ${gasHeight(Math.sqrt(Math.PI), 5)};
        dust *= gain;
        glow *= gain;
        range = crossing(dir, ${(2 * stars).toFixed(3)});
        if (range.y > range.x) {
          float count = stepCount(range, spread, ${(step * (core ? 2 : 8)).toFixed(3)}, float(STAR_STEPS));
          float growth = growthOf(range, count);
          for (int i = 0; i < STAR_STEPS; i++) {
            float part = min(1., count - float(i));
            if (part <= 0.) break;
            float s = stepAt(range, (float(i) + .5) / count);
            float size = spacingAt(s) * growth;
            vec3 p = eye + dir * s;
            stretch = size * spread;
            vec2 light = starsAt(p) * layerPart(p.z, dir.z, size, ${(stars * Math.sqrt(Math.PI) / 2).toFixed(5)}) * part;
            stars += light;
            behind += (light.x + light.y) * smoothstep(-1.5, 1.5, (s - lane) / (soft + size));
          }
          behind /= max(stars.x + stars.y, 1e-6);
          stars *= column * length(vec2(dir.z, .07)) / ${(stars * Math.sqrt(Math.PI)).toFixed(5)};
        }
      }
`
}

// The back faces bound the rays, including when flying inside the galaxy. Only
// the small bright regions need individual puffs. The same dust field absorbs
// starlight and emits in FIR.
export function createGalaxyDisk(
  sky: [Vector3, Vector3, Vector3], diskToSky: Matrix4, mode: StarColorMode,
  { sizePc, unitPc = 1000, profiles, shader, functions = '', uniforms: extra, volume = false, contents, linear = false, tone = '', layers, structureMap }: DiskAppearance,
): GalaxyComponent & { map?: StructureMap; uniforms: Record<string, { value: unknown }>; tone: string; contents?: ReturnType<NonNullable<DiskAppearance['contents']>> } {
  const volumes = volume ? acquireVolumeNoise() : undefined
  const uniforms = {
    ...extra,
    unitsPerPc: { value: 1 / unitPc },
    volumeMap: { value: volumes?.volumeMap },
    packedMap: { value: volumes?.packedMap },
    diskToSky: { value: new Matrix3().setFromMatrix4(diskToSky) },
    noiseMap: { value: noiseTexture() },
    vivid: { value: mode === 'exaggerated' ? 1 : 0 },
    opacity: { value: 1 },
    visibleLight: { value: true },
    farIR: { value: false },
    radio: { value: false },
    xray: { value: false },
    gamma: { value: false },
    absorption: { value: 1 },
    weights: { value: new Vector3(1, 1, 1) },
    shortColor: { value: new Color() },
    longColor: { value: new Color() },
  }
  const material = new ShaderMaterial({
    uniforms, side: BackSide, transparent: true, ...(linear && { blending: NoBlending }), premultipliedAlpha: true, depthWrite: false, toneMapped: false,
    vertexShader: `
      uniform float unitsPerPc;
      varying vec3 eye;
      varying vec3 ray;
      void main() {
        eye = -modelViewMatrix[3].xyz * mat3(modelViewMatrix) * unitsPerPc;
        ray = position * unitsPerPc - eye;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }
    `,
    fragmentShader: `
      uniform sampler2D noiseMap;
      uniform mat3 diskToSky;
      uniform float opacity, vivid, absorption;
      uniform bool visibleLight, farIR, radio, xray, gamma;
      uniform vec3 weights, shortColor, longColor;
      varying vec3 ray;
      varying vec3 eye;

      float ridge(float x) { return exp(-x*x); }
      ${volume ? nebulaVolumeNoise : ''}
      ${layers ? layerFunctions(layers) : ''}
      ${functions}

      void main() {
        vec3 dir = normalize(ray);
        float depth = -dot(eye, dir);
        vec3 closest = eye + dir * depth;
${layers ? `
        float column = min(1.6, .7 / sqrt(abs(dir.z) + .13));
        float pixel = length(fwidth(dir));
        float dust, mottle, behind, lane;
        vec2 stars;
        vec4 glow;
        throughLayers(dir, pixel, column, dust, glow, mottle, stars, behind, lane);` : ''}
        ${shader}
${linear ? '        gl_FragColor = vec4(light, transmission.g);' : `
        // Retain some light from compact sources in front of the diffuse glow.
        vec3 shown = (1. - exp(-light)) * transmission;
        float cover = .83 * max(max(shown.r, shown.g), shown.b);
        gl_FragColor = opacity * vec4(shown, 1. - (1. - cover) * transmission.g);`}
      }
    `,
  })
  const mesh = new Mesh(new BoxGeometry(...sizePc), material)
  mesh.setRotationFromMatrix(new Matrix4().makeBasis(...sky).multiply(diskToSky))
  const inner = contents?.(uniforms)
  const mapUniform = { value: null as Texture | null }
  if (structureMap) Object.assign(uniforms, { structureMap: mapUniform })
  let requested = false, disposed = false
  return {
    mesh, uniforms, tone, contents: inner,
    ...(structureMap && {
      map: {
        get loaded() { return mapUniform.value !== null },
        load(onLoad: () => void) {
          if (requested) return
          requested = true
          loadStructureMap(structureMap).then((texture) => {
            if (disposed) return texture.dispose()
            mapUniform.value = texture
            onLoad()
          }, () => { requested = false })
        },
        release() {
          if (!mapUniform.value) return
          mapUniform.value.dispose()
          mapUniform.value = null
          requested = false
        },
      },
    }),
    setVisible(shown) { mesh.visible = !!shown[0] },
    setColorMode(next) { uniforms.vivid.value = next === 'exaggerated' ? 1 : 0 },
    setOpacity(value) { uniforms.opacity.value = value },
    setBand(band, absorption = GALAXY_BANDS[band].dust) {
      const { central, disk, young } = profiles[band]
      uniforms.weights.value.set(central, disk, young)
      uniforms.absorption.value = absorption
      uniforms.visibleLight.value = band === 'visible'
      uniforms.farIR.value = band === 'far-infrared'
      uniforms.radio.value = band === 'radio'
      uniforms.xray.value = band === 'x-ray'
      uniforms.gamma.value = band === 'gamma'
      wavelengthBandColor(band, 0, uniforms.shortColor.value).convertLinearToSRGB()
      wavelengthBandColor(band, 1, uniforms.longColor.value).convertLinearToSRGB()
    },
    dispose() {
      disposed = true
      mapUniform.value?.dispose()
      inner?.dispose()
      mesh.geometry.dispose()
      material.dispose()
      volumes?.release()
    },
  }
}

/** A galaxy drawn at half resolution ahead of the frame, then laid over the sky. */
export interface OffscreenGalaxy extends GalaxyComponent {
  /** Call before the main pass. Draws only when the view or the galaxy changed since the last frame. */
  renderOffscreen(renderer: WebGLRenderer, camera: Camera): void
  /** Draws again next frame, e.g. after a restored context lost the last one. */
  invalidate(): void
}

// A disk that surrounds the camera covers every pixel. Its soft light needs only
// a quarter of them, and none at all while the camera rests.
// Larger displays magnify the glow a little more instead of taking longer (MOST_PIXELS).

/** A target at half resolution, or less, redrawn only when the view, its size or what it holds changed since the last frame. */
function halfResolutionTarget(clearAlpha: number, scale = 0.5, mostPixels = MOST_PIXELS) {
  const target = new WebGLRenderTarget(1, 1, { type: clearAlpha ? HalfFloatType : UnsignedByteType, depthBuffer: false })
  const size = new Vector2(), clearColor = new Color()
  const drawnWorld = new Matrix4(), drawnProjection = new Matrix4()
  let current = false
  return {
    texture: target.texture,
    invalidate() { current = false },
    /** Draws the scene unless the last drawing still holds; `before` runs only when it draws. */
    draw(renderer: WebGLRenderer, camera: Camera, scene: Scene, before?: () => void): void {
      renderer.getDrawingBufferSize(size)
      size.multiplyScalar(Math.min(scale, Math.sqrt(mostPixels / (size.x * size.y)))).ceil()
      if (current && target.width === size.x && target.height === size.y
        && drawnWorld.equals(camera.matrixWorld) && drawnProjection.equals(camera.projectionMatrix)) return
      target.setSize(size.x, size.y)
      const previousTarget = renderer.getRenderTarget()
      renderer.getClearColor(clearColor)
      const previousAlpha = renderer.getClearAlpha()
      before?.()
      const { frame } = renderer.info.render
      try {
        renderer.setRenderTarget(target)
        renderer.setClearColor(0x000000, clearAlpha)
        renderer.render(scene, camera)
      } finally {
        renderer.setClearColor(clearColor, previousAlpha)
        renderer.setRenderTarget(previousTarget)
      }
      // The viewer's compile pass goes through here without drawing.
      current = renderer.info.render.frame !== frame
      drawnWorld.copy(camera.matrixWorld)
      drawnProjection.copy(camera.projectionMatrix)
    },
    dispose() { target.dispose() },
  }
}

const fullScreen = `
      varying vec2 at;
      void main() { at = uv; gl_Position = vec4(position.xy, 0., 1.); }
    `

export function atHalfResolution(disk: ReturnType<typeof createGalaxyDisk>): OffscreenGalaxy {
  const target = halfResolutionTarget(1, 0.5, MOST_PIXELS)
  // The marched light has no fine detail, so far fewer pixels carry it. The contents are drawn over it.
  const light = halfResolutionTarget(1, 0.25, MOST_PIXELS / 4)
  const lightScene = new Scene().add(disk.mesh)
  const backdrop = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
    uniforms: { image: { value: light.texture } }, blending: NoBlending, depthTest: false, depthWrite: false, toneMapped: false,
    vertexShader: fullScreen,
    fragmentShader: 'uniform sampler2D image; varying vec2 at; void main() { gl_FragColor = texture2D(image, at); }',
  }))
  backdrop.frustumCulled = false
  const scene = new Scene().add(backdrop)
  const { contents } = disk
  if (contents) {
    disk.mesh.updateMatrix()
    contents.mesh.applyMatrix4(disk.mesh.matrix)
    scene.add(contents.mesh)
    scene.updateMatrixWorld()
  }
  const invalidate = () => { target.invalidate(); light.invalidate() }
  const uniforms = { ...disk.uniforms, glow: { value: target.texture }, opacity: { value: 1 } }
  const mesh = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
    uniforms, transparent: true, premultipliedAlpha: true, depthTest: false, depthWrite: false, toneMapped: false,
    vertexShader: fullScreen,
    fragmentShader: `
      uniform sampler2D glow;
      uniform float opacity, immersed, within, lift, central;
      uniform bool visibleLight, farIR, radio, gamma;
      uniform vec3 weights;
      varying vec2 at;
      // Catmull-Rom interpolation keeps the clouds' edges crisp where a linear one would soften them.
      vec4 sharp(sampler2D image, vec2 uv) {
        vec2 size = vec2(textureSize(image, 0)), p = uv * size, middle = floor(p - .5) + .5, f = p - middle;
        vec2 before = f * (-.5 + f * (1. - .5 * f)), after = f * f * (-.5 + .5 * f);
        vec2 inner = 1. - before - after, w2 = f * (.5 + f * (2. - 1.5 * f));
        vec2 a = (middle - 1.) / size, b = (middle + w2 / inner) / size, c = (middle + 2.) / size;
        // Leaves out the faint corners.
        vec4 total = texture2D(image, vec2(b.x, a.y)) * inner.x * before.y + texture2D(image, vec2(a.x, b.y)) * before.x * inner.y
          + texture2D(image, b) * inner.x * inner.y + texture2D(image, vec2(c.x, b.y)) * after.x * inner.y + texture2D(image, vec2(b.x, c.y)) * inner.x * after.y;
        return max(total / (inner.x + inner.y - inner.x * inner.y), 0.);
      }
      void main() {
        vec4 drawn = sharp(glow, at);
        vec3 light = drawn.rgb;
        ${disk.tone}
        vec3 shown = 1. - exp(-light);
        // Retain some light from compact sources in front of the diffuse glow.
        float cover = 1. - (1. - .83 * max(max(shown.r, shown.g), shown.b)) * drawn.a;
        if (cover <= 0.) discard;
        // Half a display step of noise hides the bands of faint gradients.
        float noise = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) - .5;
        gl_FragColor = opacity * vec4(max(shown + noise / 255., 0.), cover);
      }
    `,
  }))
  mesh.frustumCulled = false
  let lost = false
  return {
    mesh,
    setVisible(shown) { mesh.visible = !!shown[0] },
    setColorMode(mode) { disk.setColorMode(mode); invalidate() },
    setBand(band, absorption) { disk.setBand(band, absorption); invalidate() },
    setOpacity(value) { uniforms.opacity.value = value },
    invalidate() { invalidate(); lost = true },
    renderOffscreen(renderer, camera) {
      if (!mesh.visible) return
      target.draw(renderer, camera, scene, () => {
        contents?.prepare(renderer, lost, camera)
        lost = false
        light.draw(renderer, camera, lightScene)
      })
    },
    dispose() {
      disk.dispose()
      target.dispose()
      light.dispose()
      backdrop.geometry.dispose()
      backdrop.material.dispose()
      mesh.geometry.dispose()
      mesh.material.dispose()
    },
  }
}

/**
 * Draws the one ordinary disk that fills the most of the view at half resolution and lays it over the frame
 * in that disk's place. Its light is soft, so a quarter of the pixels look the same and cost a quarter as much.
 */
export function createCloseDiskPass() {
  const target = halfResolutionTarget(0)
  const scene = new Scene()
  // The disk drew premultiplied light over transparent black, so laying it over the frame gives what drawing it there would.
  const mesh = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
    uniforms: { image: { value: target.texture } },
    transparent: true, premultipliedAlpha: true, depthTest: false, depthWrite: false, toneMapped: false,
    vertexShader: fullScreen,
    fragmentShader: `
      uniform sampler2D image;
      varying vec2 at;
      void main() {
        vec4 drawn = texture2D(image, at);
        if (drawn.a <= 0.) discard;
        gl_FragColor = drawn;
      }
    `,
  }))
  mesh.frustumCulled = false
  mesh.visible = false
  let disk: Object3D | null = null
  let home: Object3D | null = null
  /** Moves the disk into the pass, and the one it held back to its own group. */
  function hold(next: Object3D | null): void {
    if (next === disk) return
    if (disk) home?.add(disk)
    home = next?.parent ?? null
    disk = next
    if (next) scene.add(next)
    target.invalidate()
  }
  return {
    mesh,
    get disk() { return disk },
    hold,
    invalidate: target.invalidate,
    render(renderer: WebGLRenderer, camera: Camera): void {
      mesh.visible = !!disk?.visible
      if (mesh.visible) target.draw(renderer, camera, scene)
    },
    dispose(): void {
      hold(null)
      target.dispose()
      mesh.geometry.dispose()
      mesh.material.dispose()
    },
  }
}
