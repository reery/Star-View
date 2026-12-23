const MIN_REFRESH_SAMPLES = 8

// Dense displays render at 1.5x without MSAA: sharper than 1x with 4x MSAA at a similar GPU cost.
const DENSE_DISPLAY_PIXEL_RATIO = 1.5

function validPixelRatio(devicePixelRatio: number): number {
  return Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1
}

export function renderPixelRatio(devicePixelRatio: number, powerSavingMode: boolean): number {
  const ratio = validPixelRatio(devicePixelRatio)
  if (!powerSavingMode && ratio >= DENSE_DISPLAY_PIXEL_RATIO) return DENSE_DISPLAY_PIXEL_RATIO
  return Math.min(ratio, 1)
}

export function renderMultisampling(devicePixelRatio: number, powerSavingMode: boolean): boolean {
  return !powerSavingMode && validPixelRatio(devicePixelRatio) < DENSE_DISPLAY_PIXEL_RATIO
}

export function estimateRefreshRate(frameDeltasMs: readonly number[]): number | null {
  const valid = frameDeltasMs
    .filter((delta) => Number.isFinite(delta) && delta >= 4 && delta <= 50)
    .sort((first, second) => first - second)
  if (valid.length < MIN_REFRESH_SAMPLES) return null
  const middle = Math.floor(valid.length / 2)
  const median = valid.length % 2 === 0
    ? (valid[middle - 1]! + valid[middle]!) / 2
    : valid[middle]!
  return 1000 / median
}

export function targetRenderFps(powerSavingMode: boolean, measuredRefreshRate: number | null): 30 | 60 | 120 {
  if (powerSavingMode) return 30
  return measuredRefreshRate !== null && measuredRefreshRate >= 100 ? 120 : 60
}

export interface FrameDeadline {
  due: boolean
  next: number
}

// Safari rounds frame times to whole milliseconds and they jitter, so on a 60 Hz display every few frames seemed to come too early for 60 fps.
const EARLY_SHARE = 0.2
const MOST_EARLY_MS = 4

/** Whether a frame is due. One that comes a little early is drawn, and later deadlines count from it, so that they follow the display. */
export function advanceFrameDeadline(now: number, next: number, fps: number): FrameDeadline {
  const interval = 1000 / fps
  if (!Number.isFinite(now) || !Number.isFinite(next) || next <= 0) {
    return { due: true, next: now + interval }
  }
  if (now < next - Math.min(EARLY_SHARE * interval, MOST_EARLY_MS)) return { due: false, next }
  if (now < next) return { due: true, next: now + interval }
  const elapsedIntervals = Math.max(1, Math.floor((now - next) / interval) + 1)
  return { due: true, next: next + elapsedIntervals * interval }
}

/** Scales a per-frame damping factor tuned at 60 fps to the actual frame interval. */
export function effectiveDampingFactor(baseFactor: number, elapsedMs: number): number {
  return 1 - (1 - baseFactor) ** (elapsedMs * 60 / 1000)
}