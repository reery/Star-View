import { AlwaysDepth, BufferAttribute, BufferGeometry, Color, DoubleSide, Mesh, ShaderMaterial, Vector4 } from 'three'
import { GALACTIC_CENTER } from './galaxy-disk'

/** The line's width and that of the dark edge on each side, which sets it off from the bright bulge, in CSS pixels. */
const WIDTH_PX = 1.5
const EDGE_PX = 1
/** How much of the line's strength is left at the end of the path. */
const FADED = 0.25

/**
 * The path of a star cluster around the Milky Way, brightest where the cluster is today and fading along the trips ahead.
 * A ribbon that faces the screen, since WebGL draws its own lines only one pixel wide.
 */
export function createGalacticOrbitLine(path: Float32Array): Mesh<BufferGeometry, ShaderMaterial> {
  const count = path.length / 3
  // Each point has a vertex on both sides, and knows its neighbors to find the line's direction on screen.
  const position = new Float32Array(count * 6), before = new Float32Array(count * 6), after = new Float32Array(count * 6)
  const place = new Float32Array(count * 4)
  const index: number[] = []
  const put = (target: Float32Array, vertex: number, point: number) => {
    // Galactic (x, y, z) maps to the world as (x, z, −y), as in galacticToWorld.
    target[vertex * 3] = path[point * 3]!
    target[vertex * 3 + 1] = path[point * 3 + 2]!
    target[vertex * 3 + 2] = -path[point * 3 + 1]!
  }
  for (let point = 0; point < count; point++) {
    for (let side = 0; side < 2; side++) {
      const vertex = point * 2 + side
      put(position, vertex, point)
      put(before, vertex, Math.max(0, point - 1))
      put(after, vertex, Math.min(count - 1, point + 1))
      place[vertex * 2] = side * 2 - 1
      place[vertex * 2 + 1] = 1 - (1 - FADED) * point / (count - 1)
    }
    if (point > 0) index.push(point * 2 - 2, point * 2 - 1, point * 2, point * 2 - 1, point * 2 + 1, point * 2)
  }
  const geometry = new BufferGeometry().setAttribute('position', new BufferAttribute(position, 3)).setAttribute('before', new BufferAttribute(before, 3))
    .setAttribute('after', new BufferAttribute(after, 3)).setAttribute('place', new BufferAttribute(place, 2)).setIndex(index)
  const viewport = { value: new Vector4() }, pixelRatio = { value: 1 }
  const material = new ShaderMaterial({
    uniforms: { viewport, pixelRatio, color: { value: new Color(0x78d0f5) } },
    // On top of the Milky Way, like Earth's orbit line.
    transparent: true, depthFunc: AlwaysDepth, depthWrite: false, toneMapped: false, side: DoubleSide,
    vertexShader: `
      attribute vec3 before;
      attribute vec3 after;
      attribute vec2 place;
      uniform vec4 viewport;
      uniform float pixelRatio;
      varying float across;
      varying float strength;
      void main() {
        mat4 toClip = projectionMatrix * modelViewMatrix;
        gl_Position = toClip * vec4(position, 1.0);
        vec4 from = toClip * vec4(before, 1.0), to = toClip * vec4(after, 1.0);
        // The direction on screen, right even where a neighbor lies behind the camera.
        vec2 along = (to.xy * from.w - from.xy * to.w) * sign(from.w * to.w) * viewport.zw;
        along /= max(length(along), 1e-20);
        float reach = ${(WIDTH_PX / 2 + EDGE_PX).toFixed(2)};
        across = place.x * reach;
        strength = place.y;
        gl_Position.xy += vec2(-along.y, along.x) * across * pixelRatio * 2.0 / viewport.zw * gl_Position.w;
      }
    `,
    fragmentShader: `
      uniform vec3 color;
      varying float across;
      varying float strength;
      void main() {
        float distance = abs(across);
        float line = 1.0 - smoothstep(${(WIDTH_PX / 2 - 0.5).toFixed(2)}, ${(WIDTH_PX / 2 + 0.5).toFixed(2)}, distance);
        float edge = 0.4 * (1.0 - smoothstep(${(WIDTH_PX / 2).toFixed(2)}, ${(WIDTH_PX / 2 + EDGE_PX).toFixed(2)}, distance));
        gl_FragColor = vec4(color * line, strength * max(line, edge));
        #include <colorspace_fragment>
      }
    `,
  })
  const line = new Mesh(geometry, material)
  line.onBeforeRender = (renderer) => {
    renderer.getCurrentViewport(viewport.value)
    pixelRatio.value = renderer.getPixelRatio()
    material.uniformsNeedUpdate = true
  }
  line.name = 'galactic-orbit'
  line.position.copy(GALACTIC_CENTER)
  line.frustumCulled = false
  line.renderOrder = 1.85
  return line
}
