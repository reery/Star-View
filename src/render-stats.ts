export interface RenderStats {
  /** Frames drawn per second; 0 while the map is idle, since it draws only on change. */
  framesPerSecond: number
  /** Mean main-thread time per drawn frame; the last value stays while idle. */
  mainThreadMs: number | null
  /** Mean GPU time per drawn frame; null until measured or without timer queries. */
  gpuMs: number | null
  /** Whether the browser offers GPU timer queries; Safari does not. */
  gpuTimer: boolean
}

/** How the map draws and how much, sampled by the viewer with each report. */
export interface RenderSetup {
  /** Frame rate the map aims for while it moves. */
  targetFps: number
  /** Display refresh rate measured from animation frames; null until measured. */
  refreshRate: number | null
  /** Drawing-buffer size in device pixels. */
  width: number
  height: number
  pixelRatio: number
  multisampling: boolean
  powerSaving: boolean
  /** Work in the last drawn frame, across every pass. */
  drawCalls: number
  points: number
  lines: number
  triangles: number
  /** GPU resources the renderer holds. */
  programs: number
  geometries: number
  textures: number
  /** What its textures, offscreen layers and buffers take. */
  gpuBytes: number
  /** The page's own data; null where the browser does not tell, as in Safari and Firefox. */
  pageBytes: number | null
}

export const RENDER_STATS_INTERVAL_MS = 500

type TimerQueryExtension = { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number }

// Bytes per pixel of the formats that do not take four.
const PIXEL_BYTES: Record<string, number> = { R8: 1, RG8: 2, R16F: 2, DEPTH_COMPONENT16: 2, RGBA16F: 8, RG32F: 8, RGBA32F: 16 }

/** Adds up what the context allocates from here on, as WebGL cannot tell. Returns the current bytes. */
export function trackGpuMemory(gl: WebGL2RenderingContext): () => number {
  let sizes = new WeakMap<object, number>()
  let total = 0
  const pixelBytes = new Map(Object.entries(PIXEL_BYTES).map(([name, bytes]) => [gl[name as 'R8'] as number, bytes]))
  const bindings = new Map<number, number>([
    [gl.TEXTURE_2D, gl.TEXTURE_BINDING_2D], [gl.TEXTURE_3D, gl.TEXTURE_BINDING_3D], [gl.TEXTURE_2D_ARRAY, gl.TEXTURE_BINDING_2D_ARRAY],
    [gl.RENDERBUFFER, gl.RENDERBUFFER_BINDING], [gl.ARRAY_BUFFER, gl.ARRAY_BUFFER_BINDING], [gl.ELEMENT_ARRAY_BUFFER, gl.ELEMENT_ARRAY_BUFFER_BINDING],
  ])
  function resize(object: object, bytes: number): void {
    total += bytes - (sizes.get(object) ?? 0)
    sizes.set(object, bytes)
  }
  function allocated(target: number, bytes: number): void {
    const binding = bindings.get(target), object = binding === undefined ? null : gl.getParameter(binding) as object | null
    if (object) resize(object, bytes)
  }
  /** Runs `after` with the same arguments behind each call. */
  function follow(name: keyof WebGL2RenderingContext, after: (...args: never[]) => void): void {
    const own = gl[name] as (...args: unknown[]) => unknown
    Object.assign(gl, { [name]: (...args: unknown[]) => {
      own.apply(gl, args)
      after(...args as never[])
    } })
  }
  const image = (format: number, width: number, height: number, depth = 1, levels = 1, shrinks = false) => {
    let pixels = 0
    for (let level = 0; level < Math.floor(levels); level++) {
      pixels += Math.max(1, width >> level) * Math.max(1, height >> level) * (shrinks ? Math.max(1, depth >> level) : depth)
    }
    return pixels * (pixelBytes.get(format) ?? 4)
  }
  follow('texStorage2D', (target: number, levels: number, format: number, width: number, height: number) => allocated(target, image(format, width, height, 1, levels)))
  follow('texStorage3D', (target: number, levels: number, format: number, width: number, height: number, depth: number) =>
    allocated(target, image(format, width, height, depth, levels, target === gl.TEXTURE_3D)))
  // Offscreen layers. Few have smaller levels, which would add a third.
  follow('texImage2D', (target: number, level: number, format: number, width: number, height: number) => { if (level === 0) allocated(target, image(format, width, height)) })
  follow('texImage3D', (target: number, level: number, format: number, width: number, height: number, depth: number) => { if (level === 0) allocated(target, image(format, width, height, depth)) })
  follow('renderbufferStorage', (target: number, format: number, width: number, height: number) => allocated(target, image(format, width, height)))
  follow('renderbufferStorageMultisample', (target: number, samples: number, format: number, width: number, height: number) => allocated(target, image(format, width, height, Math.max(1, samples))))
  follow('bufferData', (target: number, data: number | ArrayBufferView) => allocated(target, typeof data === 'number' ? data : data.byteLength))
  for (const name of ['deleteTexture', 'deleteRenderbuffer', 'deleteBuffer'] as const) follow(name, (object: object | null) => {
    if (!object) return
    resize(object, 0)
    sizes.delete(object)
  })
  // Losing the context frees everything.
  gl.canvas.addEventListener('webglcontextlost', () => {
    sizes = new WeakMap()
    total = 0
  })
  return () => total
}

/** Times drawn frames on the main thread and, with EXT_disjoint_timer_query_webgl2, on the GPU. */
export function createRenderStats(gl: WebGL2RenderingContext, report: (stats: RenderStats) => void) {
  let stats: RenderStats = { framesPerSecond: 0, mainThreadMs: null, gpuMs: null, gpuTimer: false }
  let frames = 0
  let mainThreadMs = 0
  let gpuFrames = 0
  let gpuMs = 0
  let frameStart = 0
  let lastReport = performance.now()
  let query: WebGLQuery | null = null
  // GPU results arrive a few frames late, in the order they were issued.
  const pending: WebGLQuery[] = []
  const timer = () => gl.isContextLost() ? null : gl.getExtension('EXT_disjoint_timer_query_webgl2') as TimerQueryExtension | null

  function collect(extension: TimerQueryExtension): void {
    // Reading the flag clears it; a disjoint period invalidates every result still pending.
    const disjoint = gl.getParameter(extension.GPU_DISJOINT_EXT) as boolean
    while (pending.length > 0) {
      const next = pending[0]!
      // Queries from before a lost context are no longer valid.
      if (gl.isQuery(next)) {
        if (!gl.getQueryParameter(next, gl.QUERY_RESULT_AVAILABLE)) break
        if (!disjoint) {
          gpuMs += gl.getQueryParameter(next, gl.QUERY_RESULT) / 1e6
          gpuFrames++
        }
        gl.deleteQuery(next)
      }
      pending.shift()
    }
  }

  const interval = setInterval(() => {
    const extension = timer()
    if (extension) collect(extension)
    const now = performance.now()
    stats = {
      framesPerSecond: frames * 1000 / (now - lastReport),
      mainThreadMs: frames > 0 ? mainThreadMs / frames : stats.mainThreadMs,
      gpuMs: gpuFrames > 0 ? gpuMs / gpuFrames : stats.gpuMs,
      gpuTimer: extension !== null,
    }
    frames = mainThreadMs = gpuFrames = gpuMs = 0
    lastReport = now
    report(stats)
  }, RENDER_STATS_INTERVAL_MS)

  return {
    /** Call when a frame starts drawing. */
    begin(): void {
      frameStart = performance.now()
      const extension = timer()
      if (!extension) return
      query = gl.createQuery()
      gl.beginQuery(extension.TIME_ELAPSED_EXT, query)
    },
    /** Call once the frame's draw calls are issued. */
    end(): void {
      mainThreadMs += performance.now() - frameStart
      frames++
      const extension = timer()
      if (query && extension) {
        gl.endQuery(extension.TIME_ELAPSED_EXT)
        pending.push(query)
      }
      query = null
    },
    dispose(): void {
      clearInterval(interval)
      if (!gl.isContextLost()) pending.forEach((entry) => gl.deleteQuery(entry))
      pending.length = 0
    },
  }
}
