import { BufferGeometry, Color, Float32BufferAttribute, LineSegments, ShaderMaterial, Vector3, Vector4, type PerspectiveCamera } from 'three'
import { galacticToWorld } from './astronomy'
import type { RawAstrometry, Star } from './catalog-model'
import { overlaps, type LabelRect, type LayoutViewport } from './label-layout'
import { createSkyLabel, layoutSkyLabels, skyGridDirection, skyLabelBounds, type SkyLabel } from './sky-grid'
import { yearlyMotionPc } from './viewer-primitives'

type FigureStar = Pick<Star, 'x_pc' | 'y_pc' | 'z_pc' | 'vx_kms' | 'vy_kms' | 'vz_kms'> & {
  raw_astrometry?: Pick<RawAstrometry, 'ra_deg' | 'dec_deg' | 'parallax_mas' | 'pm_ra_cosdec_masyr' | 'pm_dec_masyr' | 'radial_velocity_kms'> | null
}
/** Written by scripts/catalogs.ts from the constellation charts. */
export interface ConstellationFigures {
  /** `lines` pairs indices into `stars`; `center` is the chart's J2000 RA and Dec. */
  constellations: { name: string; center: [number, number]; stars: FigureStar[]; lines: number[] }[]
  /** J2000 RA, Dec pairs along each IAU border, every border once. */
  boundaries: number[][]
  /** The two constellations each border separates, as indices into `constellations`. */
  boundarySides: [number, number][]
}

const FIGURE_COLOR = 0x6f9fd8
const BORDER_COLOR = 0xd0707f
// Half the size of the screen box around a figure star that names keep off, so a bright star never hides a letter.
const STAR_DOT_PX = 6

/**
 * Constellation figures, names and borders on the sky sphere as seen from the Sun.
 * Figure lines follow their stars through the timeline, so figures deform over
 * the ages; the borders are fixed J2000 regions of the sky, like the IAU's own.
 */
export function createConstellationFiguresLayer(container: HTMLElement, opacity: { value: number }) {
  const layer = document.createElement('div')
  layer.className = 'projected-axes'
  layer.setAttribute('aria-hidden', 'true')
  layer.hidden = true
  container.append(layer)
  const material = new ShaderMaterial({
    uniforms: { figureColor: { value: new Color(FIGURE_COLOR) }, borderColor: { value: new Color(BORDER_COLOR) }, opacity },
    transparent: true, depthWrite: false, toneMapped: false,
    vertexShader: `
      attribute float border;
      varying float lineBorder;
      void main() {
        lineBorder = border;
        // A sphere at infinity, like the sky grid.
        gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 0.0);
        gl_Position.z = gl_Position.w;
      }
    `,
    fragmentShader: `
      uniform vec3 figureColor;
      uniform vec3 borderColor;
      uniform float opacity;
      varying float lineBorder;
      void main() {
        gl_FragColor = vec4(mix(figureColor, borderColor, lineBorder), min(1.0, opacity * mix(1.6, 0.9, lineBorder)));
        #include <colorspace_fragment>
      }
    `,
  })
  const lines = new LineSegments(new BufferGeometry(), material)
  lines.frustumCulled = false
  lines.visible = false
  // After the dust cloud bodies (1.8), which darken everything drawn before them.
  lines.renderOrder = 1.81
  // Sun-relative positions now and per year, flattened in figure line order.
  let starPositions: Vector3[] = []
  let starMotions: Array<Vector3 | null> = []
  let figureEnds: number[] = []
  let figures: Array<{ center: Vector3; first: number; count: number; label: SkyLabel }> = []
  let labels: SkyLabel[] = []
  // The names placed in the latest layout, in client coordinates, for picking.
  let placed: Array<{ name: string; bounds: LabelRect }> = []
  let years = 0
  let placedYears = 0
  let layoutDirty = true
  const direction = new Vector3(), drift = new Vector3(), now = new Vector3()
  const clip = new Vector4()

  function starDirection(index: number, target: Vector3): Vector3 {
    target.copy(starPositions[index]!)
    const motion = starMotions[index]
    if (motion) target.addScaledVector(motion, years)
    return target.normalize()
  }

  /** Moves the figure lines and names to the stars' places in `years`. */
  function place(): void {
    placedYears = years
    if (!figures.length) return
    const position = lines.geometry.getAttribute('position') as Float32BufferAttribute
    figureEnds.forEach((star, vertex) => {
      starDirection(star, direction)
      position.setXYZ(vertex, direction.x, direction.y, direction.z)
    })
    position.needsUpdate = true
    // Each name keeps its place in the figure by moving with the figure's mean drift.
    for (const { center, first, count, label } of figures) {
      drift.set(0, 0, 0)
      for (let star = first; star < first + count; star++) {
        drift.add(starDirection(star, direction)).sub(now.copy(starPositions[star]!).normalize())
      }
      label.direction.copy(center).addScaledVector(drift, 1 / Math.max(1, count)).normalize()
    }
  }

  return {
    lines,
    layer,
    setFigures(data: ConstellationFigures | null) {
      layer.replaceChildren()
      lines.geometry.dispose()
      lines.geometry = new BufferGeometry()
      starPositions = []
      starMotions = []
      figureEnds = []
      figures = []
      labels = []
      if (!data) return
      for (const { name, center, stars, lines: pairs } of data.constellations) {
        const first = starPositions.length
        for (const star of stars) {
          starPositions.push(galacticToWorld(star))
          starMotions.push(yearlyMotionPc({ id: '', ...star, raw_astrometry: (star.raw_astrometry ?? null) as RawAstrometry | null }, 'solar'))
        }
        for (const index of pairs) figureEnds.push(first + index)
        const direction = skyGridDirection('equatorial', center[0], center[1])
        figures.push({ center: direction, first, count: stars.length, label: { ...createSkyLabel(layer, direction.clone(), name, 'constellation-sky-label'), centered: true } })
      }
      labels = figures.map(({ label }) => label)
      const borderVertices: number[] = []
      for (const points of data.boundaries) {
        for (let index = 2; index < points.length; index += 2) {
          borderVertices.push(...skyGridDirection('equatorial', points[index - 2]!, points[index - 1]!).toArray(), ...skyGridDirection('equatorial', points[index]!, points[index + 1]!).toArray())
        }
      }
      const positions = new Float32Array(figureEnds.length * 3 + borderVertices.length)
      positions.set(borderVertices, figureEnds.length * 3)
      const border = new Float32Array(positions.length / 3).fill(1, figureEnds.length)
      lines.geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
      lines.geometry.setAttribute('border', new Float32BufferAttribute(border, 1))
      place()
      layoutDirty = true
    },
    setVisible(visible: boolean) {
      layer.hidden = !visible
      const shown = visible && figures.length > 0
      if (shown === lines.visible) return
      lines.visible = shown
      if (!shown) return
      if (placedYears !== years) place()
      layoutDirty = true
    },
    /** Hidden figures move once shown again. Moving names keep the map's own label layout pace. */
    setYears(next: number) {
      if (next === years) return
      years = next
      if (lines.visible) place()
    },
    /** Returns the names' bounds, which later sky labels keep clear of. */
    updateLabels(camera: PerspectiveCamera, viewport: LayoutViewport, isBlocked: (bounds: LabelRect) => boolean, relayout = true): LabelRect[] {
      placed = []
      if (layer.hidden || !figures.length) return []
      relayout ||= layoutDirty
      layoutDirty = false
      const starDots: LabelRect[] = []
      for (let star = 0; relayout && star < starPositions.length; star++) {
        starDirection(star, direction)
        clip.set(direction.x, direction.y, direction.z, 0).applyMatrix4(camera.matrixWorldInverse).applyMatrix4(camera.projectionMatrix)
        if (clip.w <= 0 || Math.abs(clip.x) > clip.w || Math.abs(clip.y) > clip.w) continue
        const x = viewport.left + (clip.x / clip.w + 1) * viewport.width / 2, y = viewport.top + (1 - clip.y / clip.w) * viewport.height / 2
        starDots.push({ left: x - STAR_DOT_PX, right: x + STAR_DOT_PX, top: y - STAR_DOT_PX, bottom: y + STAR_DOT_PX })
      }
      layoutSkyLabels(labels, camera, viewport, (bounds) => isBlocked(bounds) || starDots.some((dot) => overlaps(bounds, dot)), relayout)
      for (const label of labels) if (label.placed) placed.push({ name: label.text.textContent!, bounds: skyLabelBounds(label, viewport) })
      return placed.map(({ bounds }) => bounds)
    },
    /** The constellation whose name is at this client point, if any. */
    pick(x: number, y: number): string | null {
      return placed.find(({ bounds }) => x >= bounds.left && x <= bounds.right && y >= bounds.top && y <= bounds.bottom)?.name ?? null
    },
    invalidateLabelSizes() {
      for (const label of labels) label.width = label.height = 0
      layoutDirty = true
    },
    dispose() {
      lines.geometry.dispose()
      material.dispose()
      layer.remove()
    },
  }
}
