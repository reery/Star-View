import {
  Color, CustomBlending, type Data3DTexture, Mesh, OneFactor, OneMinusSrcColorFactor, OrthographicCamera,
  Scene, ShaderMaterial, Vector3, WebGLRenderer, ZeroFactor,
} from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { LIGHT_YEARS_PER_PARSEC, type DistanceUnit } from './astronomy'
import type { Star } from './catalog-model'
import { nebulaObjects, objectLabels } from './nebula-objects'
import { nebulaPuffSource, nebulaPuffVariant, nebulaVolumeShader, nebulaVolumeTexture, puffInstances, type PuffInstances } from './nebula-layer'
import {
  isWavelengthBandId, MOLECULAR_CLOUD_BANDS, nebulaReferenceInBand, remnantBandShape, WAVELENGTH_BANDS, wavelengthBand,
  wavelengthBandColor, type WavelengthBandId,
} from './wavelength-vision'

type View = WavelengthBandId | 'composite'

function layer(puffs: PuffInstances, radius: number, noise: Data3DTexture, dust = false) {
  const instances = puffInstances(puffs)
  instances.update(puffs.count)
  const hot = new Color(0)
  const cool = new Color(0)
  const visible = { value: 0 }
  const material = new ShaderMaterial({
    uniforms: {
      volumeMap: { value: noise }, radius: { value: radius },
      hot: { value: hot }, cool: { value: cool }, visibleLight: visible,
    },
    vertexShader: `
      attribute vec3 puffCenter;
      attribute vec4 puffShape;
      attribute vec3 puffVividColor;
      uniform float radius;
      varying vec2 uvPuff;
      varying vec3 local;
      varying vec3 tint;
      varying float opacity;
      varying float seed;
      varying float puffWidth;
      void main() {
        uvPuff = position.xy;
        // Blend small, isolated samples into continuous wisps. Preserve integrated light.
        float spread = 1. + .45 * (1. - smoothstep(.02, .07, puffShape.x / radius));
        vec2 offset = uvPuff * puffShape.x * spread;
        vec4 center = modelViewMatrix * vec4(puffCenter, 1.);
        // Keep zoom and the scale bar calibrated at the object's center, but let
        // nearer gas project larger. The camera orbits at four model radii.
        gl_Position = projectionMatrix * (center + vec4(offset, 0., 0.));
        gl_Position.w = -center.z / length(cameraPosition);
        local = (puffCenter + vec3(offset, 0.) * mat3(viewMatrix)) / radius;
        tint = puffVividColor;
        opacity = puffShape.y / (spread * spread);
        seed = puffShape.w;
        puffWidth = puffShape.x * spread / radius;
      }
    `,
    fragmentShader: `
      uniform vec3 hot, cool;
      uniform float visibleLight;
      varying vec2 uvPuff;
      varying vec3 local;
      varying vec3 tint;
      varying float opacity;
      varying float seed;
      varying float puffWidth;

      ${nebulaVolumeShader}

      void main() {
        float r2 = dot(uvPuff, uvPuff);
        if (r2 >= 1.) discard;
        float edge;
        float light = nebulaLight(local, seed, dot(local, normalize(cameraPosition)), r2, puffWidth, edge);
        vec3 color = mix(hot, cool, edge) + visibleLight * tint;
        gl_FragColor = vec4(1. - exp(-color * opacity * light), 1.);
      }
    `,
    transparent: true, depthTest: false, depthWrite: false,
    blending: CustomBlending, blendSrc: dust ? ZeroFactor : OneFactor, blendDst: OneMinusSrcColorFactor,
    blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
  })
  const mesh = new Mesh(instances.geometry, material)
  mesh.frustumCulled = false
  mesh.renderOrder = dust ? 1 : 0
  return { mesh, hot, cool, visible }
}

export function createNebulaCard(card: HTMLElement, active: () => Star[], load: (catalog: string) => Promise<Star[]>) {
  const canvas = card.querySelector<HTMLCanvasElement>('#nebula-view')!
  const scale = card.querySelector<HTMLElement>('#nebula-scale')!
  const spectrum = card.querySelector<HTMLElement>('#nebula-spectrum')!
  const segments = spectrum.querySelectorAll<HTMLElement>('[data-band]')
  const buttons = card.querySelectorAll<HTMLButtonElement>('#nebula-bands button')
  const events = new AbortController()
  const renderer = new WebGLRenderer({ canvas, powerPreference: 'low-power' })
  const scene = new Scene()
  // All bands share one 32 KiB volume. Hardware interpolation keeps the noise continuous in depth.
  const noise = nebulaVolumeTexture()
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 10)
  camera.position.set(-4, 0, 0)
  const controls = new OrbitControls(camera, canvas)
  controls.enablePan = false
  controls.minZoom = 0.6
  controls.maxZoom = 6
  controls.rotateSpeed = 0.6
  type Layer = ReturnType<typeof layer>
  const layers: Layer[] = []
  const bands = new Map<WavelengthBandId, { gas: Layer; gain: number }>()
  let dust: Layer | undefined
  let current: Star
  let unit: DistanceUnit
  let selected: View = 'composite'

  const toggle = card.querySelector<HTMLButtonElement>('#nebula-objects')!
  const labels = card.querySelector<SVGSVGElement>('#nebula-labels')!
  let resolveObjects: ReturnType<typeof nebulaObjects>
  let drawLabels: (() => void) | undefined
  let request = 0

  async function showObjects(enabled: boolean): Promise<void> {
    const id = ++request
    drawLabels = undefined
    labels.replaceChildren()
    toggle.disabled = !resolveObjects
    toggle.setAttribute('aria-pressed', String(enabled && !toggle.disabled))
    toggle.title = toggle.disabled ? 'No nearby objects with known positions' : enabled ? 'Hide nearby objects' : 'Show nearby objects'
    if (!enabled || !resolveObjects) {
      if (controls.zoom0 !== 1 && camera.zoom === controls.zoom0) {
        camera.zoom = 1
        camera.updateProjectionMatrix()
        draw()
      }
      controls.zoom0 = 1
      controls.minZoom = 0.6
      return
    }
    try {
      const objects = await resolveObjects()
      if (id !== request) return
      if (!objects.length) {
        resolveObjects = null
        return showObjects(false)
      }
      const render = objectLabels(labels, objects)
      const placement = objects.find((o) => o.placement)?.placement
      if (placement) toggle.title += ' · ' + placement
      drawLabels = () => render(camera, canvas.clientWidth)
      // Include distant illuminators in the initial field without undoing a manual zoom.
      const distance = Math.max(...objects.map((o) => o.position.length()))
      if (distance > camera.right) {
        controls.zoom0 = 0.84 * camera.right / distance
        controls.minZoom = Math.min(controls.minZoom, controls.zoom0)
        if (camera.zoom === 1) {
          camera.zoom = controls.zoom0
          camera.updateProjectionMatrix()
          return draw()
        }
      }
      drawLabels()
    } catch {
      if (id !== request) return
      toggle.setAttribute('aria-pressed', 'false')
      toggle.title = 'Retry loading nearby objects'
    }
  }
  toggle.addEventListener('click', () => showObjects(toggle.getAttribute('aria-pressed') !== 'true'), { signal: events.signal })

  function draw() {
    if (!layers.length) return
    renderer.render(scene, camera)
    drawLabels?.()
    const span = 2 * camera.right / camera.zoom * (unit === 'ly' ? LIGHT_YEARS_PER_PARSEC : 1)
    const target = span / 4
    const decade = 10 ** Math.floor(Math.log10(target))
    const length = decade * (target >= 5 * decade ? 5 : target >= 2 * decade ? 2 : 1)
    scale.style.width = `${100 * length / span}%`
    scale.textContent = `${Number(length.toPrecision(2))} ${unit}`
  }

  function clear() {
    scene.clear()
    for (const { mesh } of layers) {
      mesh.geometry.dispose()
      mesh.material.dispose()
    }
    layers.length = 0
    bands.clear()
    dust = undefined
  }

  function buildLayers(radius: number) {
    // Work in local parsecs. Storing tiny nebulae at Galactic distances loses detail in float32.
    const source = nebulaPuffSource({ ...current, x_pc: 0, y_pc: 0, z_pc: 0 }, new Vector3(-1, 0, 0))
    // Bands sharing a shape also share the GPU buffers and one draw in the composite.
    const groups = new Map<string, Layer>()
    for (const { id } of WAVELENGTH_BANDS) {
      const exposure = source.exposure!(1, id)
      if (!exposure || nebulaReferenceInBand(current, id)) continue
      const variant = nebulaPuffVariant(current, id)
      const gas = groups.get(variant) ?? layer(source.instances(source.count, id), radius, noise)
      groups.set(variant, gas)
      // Lift diffuse outskirts of peak-normalized masks, leaving alternate shapes alone.
      const masked = current.nebula!.shape.mask && !remnantBandShape(current.id, id)
      bands.set(id, { gas, gain: (masked ? 2.4 : 1) * exposure ** 0.25 })
    }
    layers.push(...groups.values())
    if (source.dust) {
      dust = layer(source.dust.instances(source.dust.count), radius, noise, true)
      layers.push(dust)
    }
    for (const { mesh } of layers) scene.add(mesh)
  }

  function select(view: View) {
    selected = view
    const composite = view === 'composite'
    for (const { mesh, hot, cool, visible } of layers) {
      mesh.visible = false
      hot.set(0)
      cool.set(0)
      visible.value = 0
    }
    for (const [id, { gas, gain }] of bands) {
      if (!composite && id !== view) continue
      gas.mesh.visible = true
      const strength = gain * (composite ? 2.1 : 7)
      if (id === 'visible') gas.visible.value = composite ? strength * 0.65 : strength
      else {
        // Emphasize shorter wavelengths in the bright interior and longer ones at the rim.
        const short = id === 'gamma' || id === 'x-ray' || id === 'ultraviolet'
        // The card compares bands, so it keeps each band's own colors.
        gas.hot.add(wavelengthBandColor(id, 0, new Color(), false).multiplyScalar(strength * (composite && !short ? 0.08 : 1)))
        gas.cool.add(wavelengthBandColor(id, 1, new Color(), false).multiplyScalar(strength * (composite && short ? 0.12 : 1)))
      }
    }
    if (composite) {
      // Separate blue and gold in the overlapping bands before the highlights roll off.
      for (const { hot, cool } of layers) {
        hot.r *= 0.36
        hot.g *= 2.8
        hot.b *= 1.4
        cool.g *= 0.7
      }
    }
    const reference = !composite && !bands.has(view)
    if (reference) {
      const { gas } = bands.get('visible')!
      gas.mesh.visible = true
      gas.hot.setRGB(0.8, 0.8, 0.8)
      gas.cool.setRGB(0.6, 0.6, 0.6)
    }
    if (dust && !reference) {
      dust.visible.value = 3 * MOLECULAR_CLOUD_BANDS[composite ? 'visible' : view].absorption
      dust.mesh.visible = dust.visible.value > 0
    }
    spectrum.toggleAttribute('data-composite', composite)
    for (const segment of segments) segment.toggleAttribute('data-current', segment.dataset.band === view)
    for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.band === view))
    const band = composite ? null : wavelengthBand(view)
    const label = band?.label ?? 'All wavelengths'
    card.querySelector('#nebula-band-name')!.textContent = label
    card.querySelector('#nebula-band-range')!.textContent = band?.range ?? 'False-color composite'
    const note = card.querySelector<HTMLElement>('#nebula-band-note')!
    note.hidden = composite
    note.textContent = composite ? ''
      : reference ? 'Reference shape only. No emission is modeled in this band.'
        : remnantBandShape(current.id, view)?.drawnAs ?? (view === 'visible' ? 'Visible light with enhanced brightness.' : 'Modeled emission in false color.')
    canvas.setAttribute('aria-label', `${current.name}, ${label}. Drag or use arrow keys to rotate. Scroll or pinch to zoom.`)
    draw()
  }

  for (const control of [...buttons, ...segments]) control.addEventListener('click', () => {
    const id = control.dataset.band
    if (id !== selected && (id === 'composite' || isWavelengthBandId(id))) select(id)
  }, { signal: events.signal })
  card.querySelector('#nebula-reset')!.addEventListener('click', () => controls.reset(), { signal: events.signal })
  canvas.addEventListener('keydown', (event) => {
    const step = Math.PI / 12
    if (event.key === 'ArrowLeft') controls.rotateLeft(-step)
    else if (event.key === 'ArrowRight') controls.rotateLeft(step)
    else if (event.key === 'ArrowUp') controls.rotateUp(-step)
    else if (event.key === 'ArrowDown') controls.rotateUp(step)
    else return
    event.preventDefault()
    event.stopPropagation()
  }, { signal: events.signal })
  // Trackpads send several wheel and pointer events per frame. Render once per frame.
  let frame = 0
  controls.addEventListener('change', () => {
    frame ||= requestAnimationFrame(() => {
      frame = 0
      draw()
    })
  })
  const resize = new ResizeObserver(() => {
    const size = Math.min(768, Math.round(canvas.clientWidth * devicePixelRatio))
    if (size && (canvas.width !== size || canvas.height !== size)) {
      renderer.setSize(size, size, false)
      draw()
    }
  })
  resize.observe(canvas)

  return {
    show(star: Star, distanceUnit: DistanceUnit) {
      if (current === star && unit === distanceUnit) return
      unit = distanceUnit
      if (current === star) return draw()
      clear()
      current = star
      resolveObjects = nebulaObjects(star, active(), load)
      controls.zoom0 = 1
      controls.minZoom = 0.6
      void showObjects(toggle.getAttribute('aria-pressed') === 'true')
      const radius = Math.max(...star.nebula!.shape.semi_axes_pc)
      camera.right = camera.top = 1.32 * radius
      camera.left = camera.bottom = -camera.right
      controls.position0.set(-4 * radius, 0, 0)
      camera.near = 0.01 * radius
      camera.far = 10 * radius
      controls.reset()
      buildLayers(radius)
      select(selected)
    },
    dispose() {
      resolveObjects = null
      controls.zoom0 = 1
      void showObjects(false)
      events.abort()
      cancelAnimationFrame(frame)
      resize.disconnect()
      controls.dispose()
      clear()
      noise.dispose()
      renderer.dispose()
    },
  }
}
