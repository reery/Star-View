import {
  Color, CustomBlending, Mesh, OneFactor, OneMinusSrcAlphaFactor, OneMinusSrcColorFactor, OrthographicCamera,
  Scene, ShaderMaterial, Vector3, WebGLRenderer, ZeroFactor,
} from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { LIGHT_YEARS_PER_PARSEC, type DistanceUnit } from './astronomy'
import { cloudContrast, EOS_ID, type CloudExtent } from './cloud-extent'
import type { Star } from './catalog-model'
import { FLAME_ID, flameNotes, flameRoll } from './flame-nebula'
import { HOMUNCULUS_ID, homunculusComposite, homunculusNotes } from './homunculus-nebula'
import { orionComposite, ORION_ID, orionNotes, orionRoll } from './orion-nebula'
import { nebulaObjects, objectLabels } from './nebula-objects'
import { createCardVolume, hasNebulaVolume, loadNebulaVolume, nebulaFrame, nebulaVolume, VIEW_DISTANCE, volumeNote, type VolumeMesh } from './nebula-volume'
import { CLUSTER_BANDS, FILAMENT_EXTENT, FILAMENT_PREVIEW_COUNT, filamentSpread, filamentProfile, nebulaPuffSource, nebulaPuffVariant, nebulaVolumeShader, nebulaVolumeTextures, puffInstances, SPICA_ID, type PuffInstances } from './nebula-layer'
import {
  isWavelengthBandId, MOLECULAR_CLOUD_BANDS, nebulaReferenceInBand, remnantBandShape, WAVELENGTH_BANDS, wavelengthBand,
  wavelengthBandColor, type WavelengthBandId,
} from './wavelength-vision'

type View = WavelengthBandId | 'composite'

// Reuse the volume shader and one set of instances for every cloud band.
// The three tint channels carry survey weights instead of RGB.
function cloudPuffs(model: CloudExtent): PuffInstances {
  const count = model.positions.length
  const centers = new Float32Array(count * 3)
  const shapes = new Float32Array(count * 4)
  const vividColors = new Float32Array(count * 3)
  model.positions.forEach((point, i) => {
    point.toArray(centers, i * 3)
    shapes.set([model.radius, 1, model.reflection[i]!, 0.37], i * 4)
    for (let j = 0; j < 3; j++) vividColors[3 * i + j] = cloudContrast(model.weights, model.indices[i]!, j)
  })
  return { count, centers, shapes, vividColors, realColors: vividColors }
}

function layer(puffs: PuffInstances, radius: number, noise: ReturnType<typeof nebulaVolumeTextures>, profile: number, dust = false) {
  const instances = puffInstances(puffs)
  // The card always draws vivid colors, so leave the others off the GPU.
  instances.geometry.deleteAttribute('puffRealColor')
  instances.update(puffs.count)
  const hot = new Color(0)
  const cool = new Color(0)
  const visible = { value: 0 }
  const material = new ShaderMaterial({
    defines: { PROFILE: profile.toFixed(1), EXTENT: (profile < 0 ? FILAMENT_EXTENT : 1).toFixed(1), ...(dust && { DUST: '' }) },
    uniforms: {
      volumeMap: { value: noise.volumeMap }, packedMap: { value: noise.packedMap }, radius: { value: radius },
      thinning: { value: 1 }, kernel: { value: 1 },
      hot: { value: hot }, cool: { value: cool }, visibleLight: visible,
    },
    vertexShader: `
      attribute vec3 puffCenter;
      attribute vec4 puffShape;
      attribute vec3 puffVividColor;
      uniform float radius, thinning, kernel;
      varying vec2 uvPuff;
      varying vec3 local;
      varying vec3 tint;
      varying float opacity;
      varying float seed;
      varying float puffWidth;
      varying float depth;
      #ifdef CLOUD
        varying float reflection;
      #endif
      void main() {
        uvPuff = position.xy * sqrt(EXTENT);
        // Blend small, isolated samples into continuous wisps. Preserve integrated light.
        float spread = 1. + (PROFILE < 0. ? .26 : .45) * (1. - smoothstep(.02, .07, puffShape.x / radius));
        spread *= kernel;
        vec2 offset = uvPuff * puffShape.x * spread;
        vec4 center = modelViewMatrix * vec4(puffCenter, 1.);
        // Keep zoom and the scale bar calibrated at the object's center, but let
        // nearer gas project larger. The camera orbits at four model radii.
        gl_Position = projectionMatrix * (center + vec4(offset, 0., 0.));
        gl_Position.w = -center.z / length(cameraPosition);
        local = (puffCenter + vec3(offset, 0.) * mat3(modelViewMatrix)) / radius;
        depth = dot(local, normalize(cameraPosition) * mat3(modelMatrix));
        tint = puffVividColor;
        #ifdef CLOUD
          reflection = puffShape.z;
        #endif
        opacity = puffShape.y * thinning / (spread * spread);
        #ifdef DUST
          if (PROFILE < 0.) opacity *= smoothstep(-.35, .35, -modelViewMatrix[0].z);
        #endif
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
      varying float depth;
      #ifdef CLOUD
        varying float reflection;
      #endif

      ${nebulaVolumeShader}

      void main() {
        float r2 = dot(uvPuff, uvPuff);
        if (r2 >= EXTENT) discard;
        float edge;
        float light = nebulaLight(local, seed, depth, r2, puffWidth, PROFILE, edge);
        #if defined(CLOUD)
          // A neutral background makes absorption visible. The same dust
          // column is more transparent in the near infrared.
          float tau = visibleLight * (.04 + tint.r * tint.r) * opacity * light;
          float alpha = 1. - exp(-tau);
          vec3 scatter = vec3(.46, .34, .24) * (1. - tint.r) * (.4 + .6 * edge);
          #ifndef BIPOLAR
            scatter += vec3(.21, .4, .75) * reflection;
          #endif
          vec3 emission = (hot * tint.g * tint.g + cool * tint.b * tint.b) * opacity * light;
          #ifdef BIPOLAR
            if (visibleLight > 0.) emission = hot * reflection * light;
          #endif
          gl_FragColor = vec4(scatter * alpha + 1. - exp(-emission), alpha);
        #else
        vec3 color = mix(hot, cool, edge) + visibleLight * tint;
        gl_FragColor = vec4(1. - exp(-color * opacity * light), 1.);
        #endif
      }
    `,
    transparent: true, depthTest: false, depthWrite: false,
    blending: CustomBlending, blendSrc: dust ? ZeroFactor : OneFactor, blendDst: OneMinusSrcColorFactor,
    blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
  })
  const mesh = new Mesh(instances.geometry, material)
  mesh.frustumCulled = false
  mesh.renderOrder = dust ? 1 : 0
  return { mesh, hot, cool, visible, count: puffs.count }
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
  // All bands share the same volumes. Hardware interpolation keeps the noise continuous in depth.
  const noise = nebulaVolumeTextures()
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
  let volume: VolumeMesh | undefined
  /** Nothing is drawn until the simulated gas has loaded. */
  let pending = false
  let current: Star
  let unit: DistanceUnit
  let selected: View = 'composite'
  let saving = false
  let cloudShown = false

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
      if (filamentProfile(current)) {
        for (const object of objects) object.position.applyMatrix4(scene.matrix)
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

  let frame = 0
  let drawnWidth = 0
  let probe = 0
  let slowFrames = 0

  function draw(moving = false): void {
    if (!layers.length && !volume && !pending) return
    const detailed = filamentProfile(current) !== 0
    const composite = detailed && selected === 'composite'
    const constrained = composite && slowFrames >= 2
    // Survey-sampled clouds and the diffuse Spica layer thin their preview like filaments.
    const survey = cloudShown || current.id === SPICA_ID
    if (detailed || survey) {
      // Only draw a prefix in the preview. Reuse the buffers across zoom
      // changes to avoid reallocating all six bands during a pinch.
      const preview = saving || camera.zoom < 0.8 || constrained
      const full = current.nebula?.puff_count ?? layers[0]!.count
      const thinning = preview ? Math.max(1, full / (survey ? 512 : FILAMENT_PREVIEW_COUNT)) : 1
      const kernel = filamentSpread(thinning)
      for (const { mesh, count } of layers) {
        mesh.geometry.instanceCount = Math.ceil(count / thinning)
        mesh.material.uniforms.thinning!.value = thinning
        mesh.material.uniforms.kernel!.value = kernel
      }
    }
    // Keep the same samples and pixel grid through rotation and at rest.
    // The final gesture frame remains on screen until the view changes.
    drawnWidth = canvas.clientWidth
    const limit = constrained ? 288 : saving && (detailed || survey || !current.nebula) ? 384 : composite ? 448 : 768
    const size = Math.min(limit, Math.round(drawnWidth * devicePixelRatio))
    if (moving && composite && !constrained) {
      // After two slow frames, keep a lighter composite for this card.
      const start = performance.now()
      probe = requestAnimationFrame(() => {
        slowFrames = performance.now() - start > 50 ? slowFrames + 1 : 0
      })
    }
    if (size && (canvas.width !== size || canvas.height !== size)) renderer.setSize(size, size, false)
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
    cancelAnimationFrame(frame)
    cancelAnimationFrame(probe)
    slowFrames = 0
    frame = 0
    scene.clear()
    for (const { mesh } of layers) {
      mesh.geometry.dispose()
      mesh.material.dispose()
    }
    layers.length = 0
    bands.clear()
    dust = undefined
    volume?.dispose()
    volume = undefined
    pending = false
  }

  function buildLayers(radius: number) {
    if (nebulaVolume(current.id)) {
      volume = createCardVolume(current)
      scene.add(volume.mesh)
      const { cluster } = nebulaPuffSource({ ...current, x_pc: 0, y_pc: 0, z_pc: 0 }, new Vector3(-1, 0, 0))
      if (cluster) {
        const stars = layer(cluster, radius, noise, -1)
        layers.push(stars)
        scene.add(stars.mesh)
      }
      return
    }
    // Work in local parsecs. Storing tiny nebulae at Galactic distances loses detail in float32.
    const source = nebulaPuffSource({ ...current, x_pc: 0, y_pc: 0, z_pc: 0 }, new Vector3(-1, 0, 0))
    // Bands sharing a shape also share the GPU buffers and one draw in the composite.
    const groups = new Map<string, Layer>()
    const profile = filamentProfile(current)
    for (const { id } of WAVELENGTH_BANDS) {
      const exposure = source.exposure!(1, id)
      if (!exposure || nebulaReferenceInBand(current, id)) continue
      const variant = nebulaPuffVariant(current, id)
      const gas = groups.get(variant) ?? layer(source.instances(source.count, id), radius, noise, profile)
      // In the composite only the shorter wavelengths go behind the dust screen.
      if (profile && (id === 'far-infrared' || id === 'radio')) gas.mesh.renderOrder = 2
      groups.set(variant, gas)
      // Lift diffuse outskirts of peak-normalized masks, leaving alternate shapes alone.
      const masked = current.nebula!.shape.mask && !remnantBandShape(current.id, id)
      const lift = current.id === SPICA_ID ? 1.15 : current.id === ORION_ID ? 1.35 : current.id === FLAME_ID ? 1.85 : masked ? 2.4 : 1
      bands.set(id, { gas, gain: lift * exposure ** 0.25 })
    }
    layers.push(...groups.values())
    if (source.dust) {
      dust = layer(source.dust.instances(source.dust.count), radius, noise, profile, true)
      layers.push(dust)
    }
    for (const { mesh } of layers) scene.add(mesh)
  }

  /** Loads simulated gas, then draws it. Power saving and a failed download draw the light model instead. Whether it loads. */
  function refine(): boolean {
    const star = current
    if (saving || !star.nebula || !hasNebulaVolume(star.id) || nebulaVolume(star.id)) return false
    const rebuild = () => {
      if (star !== current || events.signal.aborted) return
      clear()
      buildLayers(Math.max(...star.nebula!.shape.semi_axes_pc))
      select(selected)
    }
    loadNebulaVolume(star.id).then(rebuild, rebuild)
    return true
  }

  function selectCloud(view: View) {
    const { mesh, hot, cool, visible } = layers[0]!
    const absorption = view === 'composite' ? 0 : MOLECULAR_CLOUD_BANDS[view].absorption
    const eos = current.id === EOS_ID
    visible.value = (eos ? 0.22 : 1.6) * absorption
    scene.background = absorption ? new Color(0x444755) : null
    mesh.material.blendDst = absorption ? OneMinusSrcAlphaFactor : OneMinusSrcColorFactor
    hot.set(0)
    cool.set(0)
    if (current.dark_nebula?.geometry?.near_ir && view === 'near-infrared') {
      hot.setRGB(1, .42, .13)
      return 'Illustrative light along the two outflow cavities. The model uses a position angle of 105°.'
    }
    if (eos && view === 'ultraviolet') {
      hot.setRGB(0.09, 0.2, 0.7)
      return 'Fluorescent hydrogen in blue. The dust map approximates where the gas glows in ultraviolet light.'
    }
    if (view === 'composite') {
      hot.setRGB(0.68, 0.24, 0.04)
      cool.setRGB(0.04, 0.35, 0.78)
      return 'Cold dust at 100 μm in gold and carbon monoxide in blue. Survey maps guide the brightness of the 3D dust samples.'
    }
    if (view === 'gamma') {
      hot.setRGB(0.18, 0.18, 0.18)
      return 'Dust reference shape only. Gamma-ray emission is not modeled.'
    }
    if (view === 'far-infrared' || view === 'radio') {
      wavelengthBandColor(view, 0.45, view === 'radio' ? cool : hot, false).multiplyScalar(1.4)
      return view === 'radio' ? 'Relative CO (1–0) emission from the revised Planck map.' : 'Relative dust emission from the IRIS 100 μm map.'
    }
    return view === 'visible' ? 'Dust blocks background light. The model uses mapped reddening and illustrative scattered light.'
      : 'Modeled absorption against a uniform background, scaled from the visible dust pattern.'
  }

  function selectNebula(view: View) {
    const composite = view === 'composite'
    if (volume || pending) {
      const exposure = composite ? 1 : nebulaPuffSource(current, new Vector3()).exposure!(1, view)
      volume?.setBand(view, false)
      volume?.setExposure(exposure)
      for (const { mesh, hot, cool } of layers) {
        mesh.visible = composite || CLUSTER_BANDS.includes(view)
        if (composite) hot.setHex(orionComposite['x-ray']!)
        else wavelengthBandColor(view, 0, hot, false)
        cool.copy(hot.multiplyScalar(composite ? 1.5 : 4))
      }
      return composite ? '' : (current.id === ORION_ID ? orionNotes[view] : volumeNote(current, view)) ?? 'Modeled emission in false color.'
    }
    const orion = current.id === ORION_ID
    const homunculus = current.id === HOMUNCULUS_ID
    const palette = orion ? orionComposite : homunculus ? homunculusComposite : null
    const notes = orion ? orionNotes : homunculus ? homunculusNotes : current.id === FLAME_ID ? flameNotes : null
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
      if (composite && palette) {
        // Keep the bright walls distinct from cooler colors in the composite.
        const weight = orion ? (id === 'far-infrared' ? 0.87 : 1.36) : (id === 'ultraviolet' ? 2 : 1.2)
        gas.hot.setHex(palette[id]!).multiplyScalar(strength * weight)
        gas.cool.copy(gas.hot)
      } else if (id === 'visible') gas.visible.value = composite ? strength * 0.65 : strength
      else {
        // Emphasize shorter wavelengths in the bright interior and longer ones at the rim.
        const short = id === 'gamma' || id === 'x-ray' || id === 'ultraviolet'
        // The card compares bands, so it keeps each band's own colors.
        gas.hot.add(wavelengthBandColor(id, 0, new Color(), false).multiplyScalar(strength * (composite && !short ? 0.08 : 1)))
        gas.cool.add(wavelengthBandColor(id, 1, new Color(), false).multiplyScalar(strength * (composite && short ? 0.12 : 1)))
      }
    }
    if (composite && !palette) {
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
    if (composite) return ''
    if (reference) return 'Reference shape only. No emission is modeled in this band.'
    return notes?.[view] ?? remnantBandShape(current.id, view)?.drawnAs
      ?? (view === 'visible' ? 'Visible light with enhanced brightness.' : 'Modeled emission in false color.')
  }

  function select(view: View) {
    selected = view
    const composite = view === 'composite'
    const description = current.nebula ? selectNebula(view) : selectCloud(view)
    spectrum.toggleAttribute('data-composite', composite)
    for (const segment of segments) segment.toggleAttribute('data-current', segment.dataset.band === view)
    for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.band === view))
    const band = composite ? null : wavelengthBand(view)
    const label = band?.label ?? 'All wavelengths'
    card.querySelector('#nebula-band-name')!.textContent = label
    card.querySelector('#nebula-band-range')!.textContent = band?.range ?? 'False-color composite'
    const note = card.querySelector<HTMLElement>('#nebula-band-note')!
    note.hidden = !description
    note.textContent = description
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
  controls.addEventListener('change', () => {
    if (!layers.length && !volume) return // show() resets the controls before drawing the new layers.
    frame ||= requestAnimationFrame(() => {
      frame = 0
      draw(true)
    })
  })
  const resize = new ResizeObserver(() => {
    if (canvas.clientWidth !== drawnWidth) draw()
  })
  resize.observe(canvas)

  return {
    setPowerSaving(enabled: boolean) {
      saving = enabled
      if (current) refine()
      if (current) draw()
    },
    show(star: Star, distanceUnit: DistanceUnit, cloud?: CloudExtent) {
      if (current === star && unit === distanceUnit) return
      unit = distanceUnit
      if (current === star) return draw()
      clear()
      current = star
      cloudShown = !!cloud
      scene.background = null
      resolveObjects = cloud ? (cloud.labels.length ? async () => cloud.labels : null) : nebulaObjects(star, active(), load)
      controls.zoom0 = 1
      controls.minZoom = 0.6
      void showObjects(toggle.getAttribute('aria-pressed') === 'true')
      const radius = cloud ? Math.max(...cloud.dimensions) / 2 : Math.max(...star.nebula!.shape.semi_axes_pc)
      // Center the asymmetric fields and rotate the gas and labels together.
      const orion = star.id === ORION_ID
      const homunculus = star.id === HOMUNCULUS_ID
      // Face the system with equatorial north up (polar axis PA 132°).
      scene.rotation.x = star.id === FLAME_ID ? flameRoll : orion ? orionRoll
        : homunculus ? (star.nebula!.shape.position_angle_deg - 132) * Math.PI / 180 : 0
      scene.position.set(0, 0, 0)
      const frameView = hasNebulaVolume(star.id) ? nebulaFrame(star) : null
      if (frameView) scene.position.copy(frameView.center).applyQuaternion(scene.quaternion).negate()
      scene.updateMatrix()
      controls.zoomToCursor = !!filamentProfile(star) || hasNebulaVolume(star.id)
      camera.right = camera.top = frameView ? 1.18 * frameView.radius : 1.32 * radius
      camera.left = camera.bottom = -camera.right
      controls.position0.set(frameView ? -VIEW_DISTANCE * frameView.radius : -4 * radius, 0, 0)
      camera.near = 0.01 * radius
      camera.far = 10 * radius
      controls.reset()
      if (cloud) {
        const volume = layer(cloudPuffs(cloud), radius, noise, 0)
        volume.mesh.material.defines.CLOUD = ''
        if (star.dark_nebula?.geometry?.near_ir) volume.mesh.material.defines.BIPOLAR = ''
        layers.push(volume)
        scene.add(volume.mesh)
      } else {
        pending = refine()
        if (!pending) buildLayers(radius)
      }
      select(selected)
    },
    dispose() {
      resolveObjects = null
      controls.zoom0 = 1
      void showObjects(false)
      events.abort()
      resize.disconnect()
      controls.dispose()
      clear()
      noise.volumeMap.dispose()
      noise.packedMap.dispose()
      renderer.dispose()
    },
  }
}
