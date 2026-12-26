import { AddEquation, BufferAttribute, BufferGeometry, Color, CustomBlending, OneFactor, OneMinusSrcColorFactor, Points, ShaderMaterial, type Vector3 } from 'three'
import type { StarColorMode } from './astronomy'
import { wavelengthBandColor, type WavelengthBandId } from './wavelength-vision'

export interface GlowSource {
  center: Vector3
  radius: number
  palette: { real: string; exaggerated: string }
  /** How brightly the galaxy shines in a band, 0 to 1. */
  brightness(band: WavelengthBandId): number
}

/** Across a dot in CSS pixels, from the smallest dwarfs to the largest spirals. */
const DOT_PX = [11, 28] as const

/** Every galaxy too small on screen for its model, as soft dots of light in a single draw. */
export function createGalaxyGlows(sources: readonly GlowSource[], mode: StarColorMode) {
  const geometry = new BufferGeometry()
  const positions = new Float32Array(sources.length * 3)
  sources.forEach(({ center }, index) => center.toArray(positions, index * 3))
  const colors = new BufferAttribute(new Float32Array(sources.length * 3), 3)
  /** Diameter in device pixels, then brightness. */
  const glows = new BufferAttribute(new Float32Array(sources.length * 2), 2)
  geometry.setAttribute('position', new BufferAttribute(positions, 3))
  geometry.setAttribute('color', colors)
  geometry.setAttribute('glow', glows)
  const material = new ShaderMaterial({
    transparent: true, depthWrite: false, toneMapped: false,
    blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneMinusSrcColorFactor,
    vertexShader: `
      attribute vec3 color;
      attribute vec2 glow;
      varying vec3 light;
      void main() {
        light = color * glow.y;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        gl_PointSize = glow.x;
        // Dots without light are moved out of view.
        if (glow.y <= 0.) gl_Position = vec4(2., 2., 2., 1.);
      }
    `,
    fragmentShader: `
      varying vec3 light;
      void main() {
        vec2 at = 2. * gl_PointCoord - 1.;
        float r = dot(at, at);
        // A crisp core in a faint halo that ends at the edge of the dot.
        float shape = (.95 * exp(-26. * r) + .25 * exp(-5. * r)) * max(0., 1. - r);
        gl_FragColor = vec4(light * shape, max(max(light.r, light.g), light.b) * shape);
      }
    `,
  })
  const points = new Points(geometry, material)
  points.frustumCulled = false
  // Behind every galaxy's model.
  points.renderOrder = -0.95
  // From 300 pc to 30 kpc in radius.
  const sizes = sources.map(({ radius }) => Math.min(1, Math.max(0, Math.log10(radius / 300) / 2)))
  let colorMode = mode, band: WavelengthBandId = 'visible'
  let brightness: number[] = []
  function paint(): void {
    const tint = new Color()
    brightness = sources.map((source) => Math.sqrt(Math.min(1, source.brightness(band))))
    sources.forEach(({ palette }, index) => {
      if (band === 'visible') tint.set(palette[colorMode === 'exaggerated' ? 'exaggerated' : 'real'])
      else wavelengthBandColor(band, 0.5, tint)
      // Blended as displayed, like the galaxy models.
      tint.convertLinearToSRGB().toArray(colors.array, index * 3)
    })
    colors.needsUpdate = true
  }
  paint()
  return {
    points,
    setColorMode(next: StarColorMode) { colorMode = next; paint() },
    setBand(next: WavelengthBandId) { band = next; paint() },
    /** `marked` runs from 0, where a galaxy glows at its own size, to 1, where it is never smaller than its dot. */
    set(index: number, width: number, opacity: number, marked: number, pixelRatio: number) {
      const size = sizes[index]!
      const dot = (DOT_PX[0] + (DOT_PX[1] - DOT_PX[0]) * size) * pixelRatio
      const natural = Math.min(width, DOT_PX[1] * pixelRatio)
      const strength = 0.4 + (0.25 + 0.35 * size) * marked
      glows.setXY(index, natural + (Math.max(natural, dot) - natural) * marked, opacity * strength * brightness[index]!)
    },
    /** Sends the dots set for this frame. */
    commit() {
      glows.needsUpdate = true
      points.visible = glows.array.some((value, index) => index % 2 === 1 && value > 0)
    },
    dispose() {
      geometry.dispose()
      material.dispose()
    },
  }
}
