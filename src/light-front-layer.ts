import { AdditiveBlending, BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Group, Mesh, Points, PointsMaterial, ShaderMaterial, Vector3, type Texture } from 'three'
import { SHELL_GLOW } from './bubble-layer'
import { alphaOnlyMap } from './star-appearance'

/** A sphere of light that an event sent out; its center stays in place while the stars move. */
export interface LightFront {
  /** World position of the event. */
  source: Vector3
  /** Unit world vector from the event toward where its light met the Sun. */
  direction: Vector3
  radiusPc: number
  /** Light that left Earth: its whole globe is lit, and no exploding star is drawn. */
  fromEarth: boolean
}

const SEGMENTS = 72
const FIRST_RING = 1e-4
const RING_GROWTH = 1.5
const MAX_RING_STEP = 0.087
/** A soft rim, much thinner than a bubble's, behind the line that draws the exact border. */
const GLOW_OPACITY = 0.3
const GLOW_DEPTH = 0.1
const BORDER_OPACITY = 0.7
/** Tints the near-flat part of a far front, whose border is out of view. */
const SHEET_OPACITY = 0.1
/** The grid that makes the curved face readable: lines every 20° while the whole globe fits the view, else rings and spokes. */
const GRID_OPACITY = 0.45
/** The far side of a globe seen from outside, so its near side stands out. */
const FAR_SIDE = 0.3
const COLOR = '#ffd9a0'
/** The exploding star's glow in CSS pixels, larger than any other star's. */
const SOURCE_SIZE = 150
const UP = new Vector3(0, 1, 0)

/**
 * A unit sphere hanging below the origin, its top, with rings that grow with their distance from it. One small mesh
 * so stays exact near the Sun, where the front of a far supernova is almost flat, and round as a whole.
 */
function frontGeometry(): BufferGeometry {
  const positions = [0, 0, 0]
  const indices: number[] = []
  for (let angle = FIRST_RING, ring = 0; ring >= 0; ring++) {
    const last = angle >= Math.PI
    const sine = last ? 0 : Math.sin(angle)
    // 1 − cos θ written so that small angles keep their precision.
    const height = -2 * Math.sin(Math.min(angle, Math.PI) / 2) ** 2
    const start = positions.length / 3
    for (let segment = 0; segment < SEGMENTS; segment++) {
      const around = segment / SEGMENTS * 2 * Math.PI
      positions.push(sine * Math.cos(around), height, sine * Math.sin(around))
      const next = (segment + 1) % SEGMENTS
      if (ring === 0) indices.push(0, start + next, start + segment)
      else indices.push(start - SEGMENTS + segment, start - SEGMENTS + next, start + segment, start - SEGMENTS + next, start + next, start + segment)
    }
    if (last) break
    angle += Math.min(angle * (RING_GROWTH - 1), MAX_RING_STEP)
  }
  return new BufferGeometry().setAttribute('position', new Float32BufferAttribute(positions, 3)).setIndex(indices)
}

/** Moving the front only places and scales the mesh, so a playing year costs no geometry work. */
export function createLightFrontLayer(haloTexture: Texture) {
  const geometry = frontGeometry()
  const sun = new Vector3()
  const material = new ShaderMaterial({
    uniforms: { color: { value: new Color(COLOR) }, sun: { value: sun }, whole: { value: false }, pixelRatio: { value: 1 } },
    side: DoubleSide, transparent: true, blending: AdditiveBlending, depthWrite: false, toneMapped: false,
    vertexShader: `
      uniform vec3 sun;
      uniform bool whole;
      varying vec3 vViewNormal;
      varying vec3 vViewPosition;
      varying vec3 vFromTop;
      varying vec3 vFromCenter;
      varying vec2 vRing;
      varying float vFarSide;
      flat varying float vGlobe;
      void main() {
        vec4 viewPosition = modelViewMatrix * vec4(position, 1.0);
        vViewNormal = normalMatrix * (position + vec3(0.0, 1.0, 0.0));
        vViewPosition = viewPosition.xyz;
        // Only the part around the Sun's line of sight is lit, about as wide as the view: all of a far supernova's
        // sphere would fill the sky from inside.
        float radius = length(modelMatrix[0].xyz);
        float reach = max(10.0, 0.9 * distance(cameraPosition, sun));
        vFromTop = whole ? vec3(0.0) : position * radius / reach;
        vFromCenter = position + vec3(0.0, 1.0, 0.0);
        vGlobe = whole || reach > radius ? 1.0 : 0.0;
        // Rings keep round distances, doubling as the view widens, so they stay put while it turns.
        vRing = vec2(position.x, position.z) * radius / exp2(floor(log2(reach / 3.0)));
        vec3 center = (modelMatrix * vec4(0.0, -1.0, 0.0, 1.0)).xyz;
        vFarSide = distance(cameraPosition, center) > radius ? ${FAR_SIDE.toFixed(2)} : 1.0;
        gl_Position = projectionMatrix * viewPosition;
      }
    `,
    fragmentShader: `
      uniform vec3 color;
      uniform float pixelRatio;
      varying vec3 vViewNormal;
      varying vec3 vViewPosition;
      varying vec3 vFromTop;
      varying vec3 vFromCenter;
      varying vec2 vRing;
      varying float vFarSide;
      flat varying float vGlobe;
      ${SHELL_GLOW}
      // A line about a CSS pixel wide wherever the wave crosses zero; a wave has no seam where the angle wraps around.
      float gridLine(float wave) {
        return 1.0 - smoothstep(0.2, 1.2, abs(wave) / max(fwidth(wave) * pixelRatio, 1e-6));
      }
      void main() {
        float lit = max(0.0, 1.0 - dot(vFromTop, vFromTop));
        if (lit == 0.0) discard;
        float toward = dot(normalize(vViewNormal), normalize(-vViewPosition));
        float facing = abs(toward);
        bool globe = vGlobe > 0.5;
        float around = atan(vFromCenter.x, vFromCenter.z);
        // Meridians thin out where they meet.
        float fromAxis = globe ? length(normalize(vFromCenter).xz) : length(vRing);
        float meridians = gridLine(sin(around * (globe ? 9.0 : 6.0))) * smoothstep(0.1, 0.5, fromAxis);
        float parallels = gridLine(sin((globe ? 9.0 * asin(clamp(normalize(vFromCenter).y, -1.0, 1.0)) : ${Math.PI.toFixed(6)} * fromAxis)));
        // The squared slant grows evenly inward from the outline, so its derivative counts pixels from there.
        float slant = facing * facing;
        float border = 1.0 - smoothstep(1.0, 3.0, slant / max(fwidth(slant) * pixelRatio, 1e-6));
        // Lines crowd at the limb, where the border already draws the edge.
        float grid = max(meridians, parallels) * smoothstep(0.1, 0.4, facing) * (toward < 0.0 ? vFarSide : 1.0);
        gl_FragColor = vec4(color, ((globe ? 0.0 : ${SHEET_OPACITY.toFixed(2)}) + ${GLOW_OPACITY.toFixed(2)} * shellGlow(facing, ${GLOW_DEPTH.toFixed(2)}) + max(${BORDER_OPACITY.toFixed(2)} * border, ${GRID_OPACITY.toFixed(2)} * grid)) * lit);
        #include <colorspace_fragment>
      }
    `,
  })
  const mesh = new Mesh(geometry, material)
  mesh.name = 'light-front'
  mesh.frustumCulled = false
  // With the bubbles: behind star cores, above the Milky Way panorama.
  mesh.renderOrder = 1.5
  mesh.onBeforeRender = (renderer) => { material.uniforms.pixelRatio!.value = renderer.getPixelRatio() }
  // The supernova itself, at the same size from any distance so that it can be found.
  const starGeometry = new BufferGeometry().setAttribute('position', new Float32BufferAttribute([0, 0, 0], 3))
  const starMaterial = new PointsMaterial({ size: SOURCE_SIZE, sizeAttenuation: false, map: haloTexture, transparent: true, blending: AdditiveBlending, depthTest: false, depthWrite: false, toneMapped: false })
  starMaterial.onBeforeCompile = (shader) => { shader.fragmentShader = shader.fragmentShader.replace('#include <map_particle_fragment>', alphaOnlyMap) }
  const star = new Points(starGeometry, starMaterial)
  star.name = 'light-front-source'
  star.frustumCulled = false
  star.renderOrder = 4
  const group = new Group().add(mesh, star)
  return {
    group,
    set({ source, direction, radiusPc, fromEarth }: LightFront, sunPosition: Vector3): void {
      group.visible = true
      mesh.visible = radiusPc > 0
      star.visible = !fromEarth
      star.position.copy(source)
      sun.copy(sunPosition)
      material.uniforms.whole!.value = fromEarth
      mesh.quaternion.setFromUnitVectors(UP, direction)
      mesh.position.copy(source).addScaledVector(direction, radiusPc)
      mesh.scale.setScalar(Math.max(radiusPc, 1e-9))
    },
    dispose(): void {
      geometry.dispose()
      material.dispose()
      starGeometry.dispose()
      starMaterial.dispose()
    },
  }
}
