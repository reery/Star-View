import { AlwaysDepth, BufferAttribute, BufferGeometry, Color, DoubleSide, DynamicDrawUsage, Mesh, ShaderMaterial, Vector4 } from 'three'
import { GALACTIC_CENTER } from './galaxy-disk'

/** The dark edge on each side, which sets the line off from the bright bulge, in CSS pixels. */
const EDGE_PX = 1
/** How much of the line's strength is left at the end of the path. */
const FADED = 0.25

/** A path around the Milky Way in parsecs from its center, with its color, width in CSS pixels, strength at its start and the radius of a dot there. */
export interface DrawnOrbit { path: Float32Array; color?: number; width?: number; strength?: number; dot?: number }
export interface GalacticOrbitLine { mesh: Mesh<BufferGeometry, ShaderMaterial>; update(orbit: DrawnOrbit): void; dispose(): void }

/** Buffers for a path of up to `points`: four vertices for the dot, then two per point, one on each side of the line. */
function orbitGeometry(points: number): BufferGeometry {
  const vertices = 4 + points * 2, geometry = new BufferGeometry()
  for (const name of ['position', 'before', 'after']) geometry.setAttribute(name, new BufferAttribute(new Float32Array(vertices * 3), 3).setUsage(DynamicDrawUsage))
  geometry.setAttribute('place', new BufferAttribute(new Float32Array(vertices * 2), 2).setUsage(DynamicDrawUsage))
  const corner = new Float32Array(vertices * 2)
  corner.set([-1, -1, 1, -1, -1, 1, 1, 1])
  const index = [0, 1, 2, 1, 3, 2]
  for (let vertex = 4; vertex < vertices - 2; vertex += 2) index.push(vertex, vertex + 1, vertex + 2, vertex + 1, vertex + 3, vertex + 2)
  return geometry.setAttribute('corner', new BufferAttribute(corner, 2)).setIndex(index)
}

/**
 * The path of a star cluster around the Milky Way, brightest at its start and fading along the trips ahead. A ribbon that faces the screen,
 * since WebGL draws its own lines only one pixel wide. Updating it reuses its buffers, so it can move every frame.
 */
export function createGalacticOrbitLine(): GalacticOrbitLine {
  const viewport = { value: new Vector4() }, pixelRatio = { value: 1 }
  const color = { value: new Color() }, halfWidth = { value: 0.5 }, dotRadius = { value: 0 }
  const material = new ShaderMaterial({
    uniforms: { viewport, pixelRatio, color, halfWidth, dotRadius },
    // On top of the Milky Way, like Earth's orbit line.
    transparent: true, depthFunc: AlwaysDepth, depthWrite: false, toneMapped: false, side: DoubleSide,
    vertexShader: `
      attribute vec3 before;
      attribute vec3 after;
      attribute vec2 place;
      attribute vec2 corner;
      uniform vec4 viewport;
      uniform float pixelRatio;
      uniform float halfWidth;
      uniform float dotRadius;
      varying vec2 across;
      varying float reach;
      varying float strength;
      void main() {
        mat4 toClip = projectionMatrix * modelViewMatrix;
        gl_Position = toClip * vec4(position, 1.0);
        vec4 from = toClip * vec4(before, 1.0), to = toClip * vec4(after, 1.0);
        // The direction on screen, right even where a neighbor lies behind the camera.
        vec2 along = (to.xy * from.w - from.xy * to.w) * sign(from.w * to.w) * viewport.zw;
        along /= max(length(along), 1e-20);
        strength = place.y;
        bool isDot = corner.x != 0.0;
        reach = isDot ? dotRadius : halfWidth;
        float extent = isDot && dotRadius == 0.0 ? 0.0 : reach + ${EDGE_PX.toFixed(1)};
        across = (isDot ? corner : vec2(place.x, 0.0)) * extent;
        vec2 offset = isDot ? across : vec2(-along.y, along.x) * across.x;
        gl_Position.xy += offset * pixelRatio * 2.0 / viewport.zw * gl_Position.w;
      }
    `,
    fragmentShader: `
      uniform vec3 color;
      varying vec2 across;
      varying float reach;
      varying float strength;
      void main() {
        float distance = length(across);
        float line = 1.0 - smoothstep(reach - 0.5, reach + 0.5, distance);
        float edge = 0.4 * (1.0 - smoothstep(reach, reach + ${EDGE_PX.toFixed(1)}, distance));
        gl_FragColor = vec4(color * line, strength * max(line, edge));
        #include <colorspace_fragment>
      }
    `,
  })
  let capacity = 0
  const mesh = new Mesh(new BufferGeometry(), material)
  mesh.onBeforeRender = (renderer) => {
    renderer.getCurrentViewport(viewport.value)
    pixelRatio.value = renderer.getPixelRatio()
    material.uniformsNeedUpdate = true
  }
  mesh.name = 'galactic-orbit'
  mesh.position.copy(GALACTIC_CENTER)
  mesh.frustumCulled = false
  mesh.renderOrder = 1.85
  return {
    mesh,
    update({ path, color: hex = 0x78d0f5, width = 1, strength = 1, dot = 0 }) {
      color.value.set(hex)
      halfWidth.value = width / 2
      dotRadius.value = dot
      const count = path.length / 3
      if (count > capacity) {
        // Spare room, since a trip's number of points varies along the way.
        capacity = Math.ceil(count * 1.25)
        mesh.geometry.dispose()
        mesh.geometry = orbitGeometry(capacity)
      }
      const { position, before, after, place } = mesh.geometry.attributes as Record<string, BufferAttribute>
      const put = (target: BufferAttribute, vertex: number, point: number) => {
        // Galactic (x, y, z) maps to the world as (x, z, −y), as in galacticToWorld.
        const values = target.array
        values[vertex * 3] = path[point * 3]!
        values[vertex * 3 + 1] = path[point * 3 + 2]!
        values[vertex * 3 + 2] = -path[point * 3 + 1]!
      }
      for (let vertex = 0; vertex < 4 + count * 2; vertex++) {
        const point = vertex < 4 ? 0 : (vertex - 4) >> 1
        put(position!, vertex, point)
        put(before!, vertex, Math.max(0, point - 1))
        // Each point knows its neighbors to find the line's direction on screen.
        put(after!, vertex, Math.min(count - 1, point + 1))
        place!.array[vertex * 2] = vertex % 2 * 2 - 1
        place!.array[vertex * 2 + 1] = strength * (1 - (1 - FADED) * point / (count - 1))
      }
      for (const attribute of [position!, before!, after!, place!]) attribute.needsUpdate = true
      mesh.geometry.setDrawRange(0, 6 * count)
    },
    dispose() {
      mesh.geometry.dispose()
      material.dispose()
    },
  }
}
