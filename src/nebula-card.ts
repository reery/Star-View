import {
  Color, CustomBlending, Mesh, OneFactor, OneMinusSrcAlphaFactor, OneMinusSrcColorFactor, OrthographicCamera,
  Scene, ShaderMaterial, type Texture, Vector3, WebGLRenderer, ZeroFactor,
} from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { galacticToWorld, LIGHT_YEARS_PER_PARSEC, type DistanceUnit, type StarColorMode } from './astronomy'
import { cloudContrast, EOS_ID, type CloudExtent } from './cloud-extent'
import type { Star } from './catalog-model'
import { FLAME_ID, flameRoll } from './flame-nebula'
import { renderMagnifyButton, setGlobeEnlarged } from './globe-controls'
import { HOMUNCULUS_ID, homunculusRoll } from './homunculus-nebula'
import { ORION_ID, orionNotes, orionRoll } from './orion-nebula'
import { nebulaObjects, objectLabels } from './nebula-objects'
import { createCardVolume, HD, hasHdVolume, hasInventedColors, hasNebulaVolume, inventedNote, loadGas, loadInventedColors, nebulaFrame, VIEW_DISTANCE, volumeNote, type Gas, type VolumeMesh } from './nebula-volume'
import { acquireVolumeNoise, CLUSTER_BANDS, FILAMENT_EXTENT, nebulaBasis, nebulaVolumeShader, puffInstances, type PuffInstances } from './nebula-layer'
import { nebulaPuffSource } from './nebula-map'
import {
  isWavelengthBandId, MOLECULAR_CLOUD_BANDS, nebulaReferenceInBand, wavelengthBand,
  wavelengthBandColor, type WavelengthBandId,
} from './wavelength-vision'

/** `invented`: visible light in the colors of the photograph that the gas follows. */
type View = WavelengthBandId | 'composite' | 'invented'

/** Young stars in X-rays among the composite's colors. */
const CLUSTER_COLOR = 0x9a85ff
const REFERENCE_NOTE = 'Reference shape only. No emission is modeled in this band.'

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

function layer(puffs: PuffInstances, radius: number, noise: ReturnType<typeof acquireVolumeNoise>, profile: number) {
  const instances = puffInstances(puffs)
  // The card draws one set of colors, so leave the others off the GPU.
  instances.geometry.deleteAttribute('puffRealColor')
  instances.update(puffs.count)
  const hot = new Color(0)
  const cool = new Color(0)
  const visible = { value: 0 }
  const material = new ShaderMaterial({
    defines: { PROFILE: profile.toFixed(1), EXTENT: (profile < 0 ? FILAMENT_EXTENT : 1).toFixed(1) },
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
    blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcColorFactor,
    blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
  })
  const mesh = new Mesh(instances.geometry, material)
  mesh.frustumCulled = false
  return { mesh, hot, cool, visible, count: puffs.count }
}

/** Half width of the view on a dark cloud inside a nebula, and the cloud's place in the nebula's card axes, in pc. */
function darkCloudFrame(cloud: Star, host: Star) {
  const { distance_pc, angular_diameter_arcmin } = cloud.dark_nebula!
  const center = galacticToWorld(host)
  const { lineOfSight, major, minor } = nebulaBasis(center, new Vector3(), 0)
  const offset = galacticToWorld(cloud).sub(center)
  return {
    radius: 1.2 * distance_pc * Math.tan(angular_diameter_arcmin / 60 * Math.PI / 180),
    center: new Vector3(offset.dot(lineOfSight), offset.dot(major), -offset.dot(minor)),
  }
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
  const noise = acquireVolumeNoise()
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 10)
  camera.position.set(-4, 0, 0)
  const controls = new OrbitControls(camera, canvas)
  controls.minZoom = 0.6
  controls.maxZoom = 6
  controls.rotateSpeed = 0.6
  type Layer = ReturnType<typeof layer>
  const layers: Layer[] = []
  let volume: VolumeMesh | undefined
  let gas: Gas | undefined
  /** Nothing is drawn until the simulated gas has loaded. */
  let pending = false
  /** Ends the load of gas that is no longer wanted. */
  let loading = new AbortController()
  const hdButton = card.querySelector<HTMLButtonElement>('#nebula-hd')!
  let hd = false
  const inventedButton = card.querySelector<HTMLButtonElement>('#nebula-bands [data-band="invented"]')!
  let invented: Texture | null = null
  /** Ends the load of colors that are no longer wanted. */
  let coloring = new AbortController()
  let current: Star
  /** The dark cloud inside the nebula that the view opens on. */
  let part: Star | undefined
  let unit: DistanceUnit
  let selected: View = 'composite'
  let saving = false
  /** Whether visible light shows its natural colors; shared with the volume's shader. */
  const natural = { value: false }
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
      const found = await resolveObjects()
      if (id !== request) return
      // The labels turn and shift with the gas.
      const objects = found.map((object) => ({ ...object, position: object.position.clone().applyMatrix4(scene.matrix) }))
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
        controls.maxTargetRadius = distance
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

  function draw(): void {
    if (!layers.length && !volume && !pending) return
    if (cloudShown) {
      // Only draw a prefix in the preview, whose wider puffs keep it continuous. Reuse the buffers across zoom changes.
      const thinning = saving || camera.zoom < 0.8 ? Math.max(1, layers[0]!.count / 512) : 1
      for (const { mesh, count } of layers) {
        mesh.geometry.instanceCount = Math.ceil(count / thinning)
        mesh.material.uniforms.thinning!.value = thinning
        mesh.material.uniforms.kernel!.value = thinning ** 0.32
      }
    }
    // Keep the same samples and pixel grid through rotation and at rest.
    // The final gesture frame remains on screen until the view changes.
    drawnWidth = canvas.clientWidth
    const limit = saving && (cloudShown || !current.nebula) ? 384 : hd && gas ? 4 * gas.cells : drawnWidth > 384 ? 1024 : 768
    const size = Math.min(limit, Math.round(drawnWidth * devicePixelRatio))
    if (size && (canvas.width !== size || canvas.height !== size)) renderer.setSize(size, size, false)
    volume?.setPixels(size * volume.half * camera.zoom / camera.right, saving ? 0.6 : 1)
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
    frame = 0
    scene.clear()
    for (const { mesh } of layers) {
      mesh.geometry.dispose()
      mesh.material.dispose()
    }
    layers.length = 0
    volume?.dispose()
    volume = undefined
    gas?.dispose()
    gas = undefined
    pending = false
  }

  function buildLayers(radius: number) {
    volume = createCardVolume(current, natural)
    volume.setGas(gas!)
    scene.add(volume.mesh)
    // Work in local parsecs. Storing tiny nebulae at Galactic distances loses detail in float32.
    const { cluster } = nebulaPuffSource({ ...current, x_pc: 0, y_pc: 0, z_pc: 0 }, new Vector3(-1, 0, 0))
    if (!cluster) return
    const stars = layer(cluster, radius, noise, -1)
    layers.push(stars)
    scene.add(stars.mesh)
  }

  function pressHd(pressed: boolean): void {
    hdButton.setAttribute('aria-pressed', String(pressed))
    hdButton.title = pressed ? 'Normal detail' : 'High detail'
  }

  /** Loads simulated gas, then draws it. Power saving takes coarser cells. */
  async function loadVolume(): Promise<void> {
    const star = current
    loading.abort()
    loading = new AbortController()
    const { signal } = loading
    const fine = hdButton.getAttribute('aria-pressed') === 'true'
    if (gas) hdButton.setAttribute('aria-busy', 'true')
    try {
      const loaded = await loadGas(renderer, star.id, fine ? HD : saving ? 2 : 1, signal)
      if (signal.aborted) return loaded.dispose()
      hd = fine
      hdButton.removeAttribute('aria-busy')
      clear()
      gas = loaded
      buildLayers(Math.max(...star.nebula!.shape.semi_axes_pc))
      select(selected)
    } catch {
      if (signal.aborted) return
      hdButton.removeAttribute('aria-busy')
      const note = card.querySelector<HTMLElement>('#nebula-band-note')!
      note.hidden = false
      note.textContent = 'The gas could not be loaded. Close the card and open it again to retry.'
      if (!gas) return
      // What was shown before stays.
      pressHd(hd)
      note.textContent = 'The other version could not be loaded. Press HD to retry.'
    }
  }

  async function loadInvented(): Promise<void> {
    coloring.abort()
    coloring = new AbortController()
    const { signal } = coloring
    try {
      const picture = await loadInventedColors(current.id, signal)
      if (signal.aborted) return picture.dispose()
      invented = picture
      if (selected === 'invented') select(selected)
    } catch {
      if (signal.aborted || selected !== 'invented') return
      select('visible')
      const note = card.querySelector<HTMLElement>('#nebula-band-note')!
      note.hidden = false
      note.textContent = 'The invented colors could not be loaded. Press the button to retry.'
    }
  }

  function dropInvented(): void {
    coloring.abort()
    invented?.dispose()
    invented = null
  }

  function selectCloud(view: Exclude<View, 'invented'>) {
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

  function selectNebula(shown: View) {
    const view = shown === 'invented' ? 'visible' : shown
    const composite = view === 'composite'
    const exposure = composite ? 1 : nebulaPuffSource(current, new Vector3()).exposure!(1, view)
    let note = composite ? '' : shown === 'invented' ? inventedNote(current.id) : current.id === ORION_ID ? orionNotes[view] : volumeNote(current, view)
    if (natural.value) note = note?.replace('light and colors follow', 'light follows')
    // Without a note that says why a band is dark, the gas still shows its shape there.
    const reference = !composite && note === undefined && (!exposure || nebulaReferenceInBand(current, view))
    volume?.setBand(view, false)
    volume?.setInvented(shown === 'invented' ? invented : null)
    volume?.setExposure(reference ? exposure || 1 : exposure)
    for (const { mesh, hot, cool } of layers) {
      mesh.visible = composite || CLUSTER_BANDS.includes(view)
      if (composite) hot.setHex(CLUSTER_COLOR)
      else wavelengthBandColor(view, 0, hot, false)
      cool.copy(hot.multiplyScalar(composite ? 1.5 : 4))
    }
    return note ?? (reference ? REFERENCE_NOTE : 'Modeled emission in false color.')
  }

  function select(view: View) {
    if (view === 'invented' && !hasInventedColors(current.id)) view = 'visible'
    if (view === 'invented' && selected !== view && !invented) void loadInvented()
    selected = view
    const composite = view === 'composite'
    const description = current.nebula || view === 'invented' ? selectNebula(view) : selectCloud(view)
    spectrum.toggleAttribute('data-composite', composite)
    for (const segment of segments) segment.toggleAttribute('data-current', segment.dataset.band === view)
    for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.band === view))
    const band = view === 'composite' || view === 'invented' ? null : wavelengthBand(view)
    const label = band?.label ?? (composite ? 'All wavelengths' : 'Invented colors')
    card.querySelector('#nebula-band-name')!.textContent = label
    card.querySelector('#nebula-band-range')!.textContent = band?.range ?? (composite ? 'False-color composite' : 'Visible light')
    const note = card.querySelector<HTMLElement>('#nebula-band-note')!
    note.hidden = !description
    note.textContent = description
    canvas.setAttribute('aria-label', `${(part ?? current).name}, ${label}. Drag or use arrow keys to rotate. Right-drag, Shift-drag or drag with two fingers to move. Scroll or pinch to zoom.`)
    draw()
  }

  for (const control of [...buttons, ...segments]) control.addEventListener('click', () => {
    const id = control.dataset.band
    if (id !== selected && (id === 'composite' || id === 'invented' || isWavelengthBandId(id))) select(id)
  }, { signal: events.signal })
  const frameElement = card.querySelector<HTMLElement>('.planet-globe-frame')!
  frameElement.addEventListener('click', ({ target }) => {
    if ((target as Element).closest('.globe-magnify > button')) enlarge(!card.classList.contains('is-globe-enlarged'))
  }, { signal: events.signal })
  // The view already fills the widest card there is room for, as on a phone.
  const noRoom = window.matchMedia('(max-width: 480px), (min-width: 721px) and (max-width: 800px), (max-height: 500px)')
  /** Without room, the magnifier is greyed out, though it can still shrink a view enlarged before the window did. */
  function enlarge(enlarged: boolean): void {
    setGlobeEnlarged(card, enlarged)
    const button = frameElement.querySelector<HTMLButtonElement>('.globe-magnify > button')
    if (!button) return
    button.disabled = noRoom.matches && !enlarged
    if (button.disabled) button.title = 'No room for a larger view'
  }
  noRoom.addEventListener('change', () => enlarge(card.classList.contains('is-globe-enlarged')), { signal: events.signal })
  hdButton.addEventListener('click', () => {
    pressHd(hdButton.getAttribute('aria-pressed') !== 'true')
    void loadVolume()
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
  canvas.addEventListener('webglcontextrestored', () => {
    if (!gas) return
    // The finer cells may be why the graphics context was lost.
    pressHd(false)
    void loadVolume()
  }, { signal: events.signal })
  // Trackpads send several wheel and pointer events per frame. Render once per frame.
  controls.addEventListener('change', () => {
    if (!layers.length && !volume) return // show() resets the controls before drawing the new layers.
    frame ||= requestAnimationFrame(() => {
      // Zooming toward the pointer can pass the limit on moving the view, which only an update applies.
      controls.update()
      frame = 0
      draw()
    })
  })
  const resize = new ResizeObserver(() => {
    if (canvas.clientWidth !== drawnWidth) draw()
  })
  resize.observe(canvas)

  return {
    setColorMode(mode: StarColorMode) {
      const next = mode === 'real'
      if (next === natural.value) return
      natural.value = next
      if (!current?.nebula) return
      // Puffs hold their colors, simulated gas takes them in its shader.
      if (!volume && !pending) {
        clear()
        buildLayers(Math.max(...current.nebula.shape.semi_axes_pc))
      }
      select(selected)
    },
    setPowerSaving(enabled: boolean) {
      saving = enabled
      if (!current) return
      // Sharper cells once power saving ends.
      if (!saving && gas && gas.cells < volume!.cells) void loadVolume()
      draw()
    },
    /** `within` opens the view on a dark cloud that this nebula's gas draws, such as the Horsehead. */
    show(star: Star, distanceUnit: DistanceUnit, cloud?: CloudExtent, within?: Star) {
      const same = current === star && part === within
      if (same && unit === distanceUnit) return
      unit = distanceUnit
      if (same) return draw()
      part = within
      clear()
      loading.abort()
      dropInvented()
      inventedButton.hidden = !hasInventedColors(star.id)
      current = star
      // Its cells take much memory, so every nebula starts without them.
      hd = false
      pressHd(false)
      hdButton.removeAttribute('aria-busy')
      hdButton.hidden = !hasHdVolume(star.id)
      // The larger view stays open from one nebula to the next.
      renderMagnifyButton(frameElement, (within ?? star).name)
      enlarge(card.classList.contains('is-globe-enlarged'))
      cloudShown = !!cloud
      scene.background = null
      resolveObjects = cloud ? (cloud.labels.length ? async () => cloud.labels : null) : nebulaObjects(star, active(), load)
      controls.zoom0 = 1
      controls.minZoom = 0.6
      void showObjects(toggle.getAttribute('aria-pressed') === 'true')
      const radius = cloud ? Math.max(...cloud.dimensions) / 2 : Math.max(...star.nebula!.shape.semi_axes_pc)
      // Center the asymmetric fields and rotate the gas and labels together.
      const orion = star.id === ORION_ID
      scene.rotation.x = star.id === FLAME_ID ? flameRoll : orion ? orionRoll : star.id === HOMUNCULUS_ID ? homunculusRoll : 0
      scene.position.set(0, 0, 0)
      const frameView = hasNebulaVolume(star.id) ? nebulaFrame(star) : null
      const partView = within && darkCloudFrame(within, star)
      const center = partView?.center ?? frameView?.center
      if (center) scene.position.copy(center).applyQuaternion(scene.quaternion).negate()
      scene.updateMatrix()
      controls.zoomToCursor = hasNebulaVolume(star.id)
      camera.right = camera.top = partView?.radius ?? (frameView ? 1.18 * frameView.radius : 1.32 * radius)
      camera.left = camera.bottom = -camera.right
      // At the opening zoom the center stays in view, so the nebula cannot get lost.
      controls.maxTargetRadius = camera.right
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
        pending = hasNebulaVolume(star.id)
        if (pending) void loadVolume()
        else buildLayers(radius)
      }
      select(selected)
    },
    dispose() {
      enlarge(false)
      resolveObjects = null
      controls.zoom0 = 1
      void showObjects(false)
      events.abort()
      loading.abort()
      dropInvented()
      resize.disconnect()
      controls.dispose()
      clear()
      noise.release()
      renderer.dispose()
    },
  }
}
