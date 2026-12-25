import { afterEach, describe, expect, it, vi } from 'vitest'
import { createRenderStats, RENDER_STATS_INTERVAL_MS, trackGpuMemory, type RenderStats } from './render-stats'

// A WebGL2 context whose timer queries resolve at once with the next queued GPU time.
function fakeContext(timerQueries: boolean, gpuNs: number[] = []) {
  const extension = { TIME_ELAPSED_EXT: 1, GPU_DISJOINT_EXT: 2 }
  const results = new Map<object, number>()
  return {
    QUERY_RESULT_AVAILABLE: 3, QUERY_RESULT: 4,
    isContextLost: () => false,
    getExtension: () => timerQueries ? extension : null,
    getParameter: () => false,
    createQuery: () => ({}),
    beginQuery: () => {},
    endQuery: () => {},
    isQuery: () => true,
    deleteQuery: () => {},
    getQueryParameter(query: object, name: number) {
      if (!results.has(query)) results.set(query, gpuNs.shift()!)
      return name === 3 ? true : results.get(query)
    },
  } as unknown as WebGL2RenderingContext
}

function drawFrame(stats: ReturnType<typeof createRenderStats>, mainThreadMs: number): void {
  stats.begin()
  vi.advanceTimersByTime(mainThreadMs)
  stats.end()
}

describe('render stats', () => {
  afterEach(() => vi.useRealTimers())

  it('averages main-thread and GPU time per drawn frame', () => {
    vi.useFakeTimers()
    const reports: RenderStats[] = []
    const stats = createRenderStats(fakeContext(true, [1e6, 3e6]), (report) => reports.push(report))
    drawFrame(stats, 2)
    drawFrame(stats, 4)
    vi.advanceTimersByTime(RENDER_STATS_INTERVAL_MS - 6)
    expect(reports).toEqual([{ framesPerSecond: 4, mainThreadMs: 3, gpuMs: 2, gpuTimer: true }])
    stats.dispose()
  })

  it('keeps the last frame times while idle and reports no GPU time without timer queries', () => {
    vi.useFakeTimers()
    const reports: RenderStats[] = []
    const stats = createRenderStats(fakeContext(false), (report) => reports.push(report))
    drawFrame(stats, 5)
    vi.advanceTimersByTime(2 * RENDER_STATS_INTERVAL_MS)
    expect(reports.at(-1)).toEqual({ framesPerSecond: 0, mainThreadMs: 5, gpuMs: null, gpuTimer: false })
    stats.dispose()
    vi.advanceTimersByTime(RENDER_STATS_INTERVAL_MS)
    expect(reports).toHaveLength(2)
  })
})

describe('GPU memory', () => {
  it('follows allocations, replacements, deletions and a lost context', () => {
    const canvas = new EventTarget(), texture = {}, buffer = {}
    const calls = ['texStorage2D', 'texStorage3D', 'texImage2D', 'texImage3D', 'renderbufferStorage', 'renderbufferStorageMultisample', 'bufferData', 'deleteTexture', 'deleteRenderbuffer', 'deleteBuffer']
    const gl = {
      canvas, TEXTURE_2D: 1, TEXTURE_3D: 2, TEXTURE_2D_ARRAY: 3, RENDERBUFFER: 4, ARRAY_BUFFER: 5, ELEMENT_ARRAY_BUFFER: 6,
      TEXTURE_BINDING_2D: 11, TEXTURE_BINDING_3D: 12, TEXTURE_BINDING_2D_ARRAY: 13, RENDERBUFFER_BINDING: 14, ARRAY_BUFFER_BINDING: 15, ELEMENT_ARRAY_BUFFER_BINDING: 16,
      R8: 21, RG8: 22, R16F: 23, DEPTH_COMPONENT16: 24, RGBA16F: 25, RG32F: 26, RGBA32F: 27, RGBA8: 28,
      getParameter: (binding: number) => binding === 15 ? buffer : binding === 14 ? null : texture,
      ...Object.fromEntries(calls.map((name) => [name, () => {}])),
    } as unknown as WebGL2RenderingContext
    const bytes = trackGpuMemory(gl)
    gl.texStorage3D(gl.TEXTURE_3D, 2, gl.RG8, 4, 4, 4)
    expect(bytes()).toBe(2 * (64 + 8))
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, 10, 10, 0, 0, 0, null)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(5), 0)
    expect(bytes()).toBe(800 + 20)
    gl.deleteTexture(texture as WebGLTexture)
    expect(bytes()).toBe(20)
    canvas.dispatchEvent(new Event('webglcontextlost'))
    expect(bytes()).toBe(0)
  })
})
