import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { endHdTrial, hdTrialFailed, passHdTrial, startHdTrial } from './hd-guard'

const stored = new Map<string, string>()
beforeEach(() => {
  vi.useFakeTimers()
  stored.clear()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
    removeItem: (key: string) => stored.delete(key),
  })
})
afterEach(() => {
  endHdTrial()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('reports a trial that never ended, once', () => {
  expect(hdTrialFailed()).toBe(false)
  startHdTrial()
  expect(hdTrialFailed()).toBe(true)
  expect(hdTrialFailed()).toBe(false)
})

it('passes only after the finest cells have been shown for a while', () => {
  startHdTrial()
  vi.advanceTimersByTime(60_000)
  passHdTrial()
  vi.advanceTimersByTime(9_000)
  expect(stored.size).toBe(1)
  vi.advanceTimersByTime(1_000)
  expect(hdTrialFailed()).toBe(false)
})
