import { describe, expect, it } from 'vitest'
import { centeredForegroundLabelBounds, LEADER_REACH_PX, ordinaryLabelCandidates, pathClearsLabel } from './label-layout'

const viewport = { left: 0, top: 0, width: 500, height: 320 }

describe('distance label placement', () => {
  it('centers the label on the projected line midpoint', () => {
    expect(centeredForegroundLabelBounds({ x: 250, y: 160 }, 80, 20, viewport))
      .toEqual({ left: 210, top: 150, right: 290, bottom: 170 })
  })

  it('shows only on a path that reaches well past both sides of it', () => {
    expect(pathClearsLabel(0, 0, 80, 20, false)).toBe(false)
    expect(pathClearsLabel(100, 0, 80, 20, false)).toBe(false)
    expect(pathClearsLabel(-140, 0, 80, 20, false)).toBe(true)
    // A steep path passes the label's short side.
    expect(pathClearsLabel(0, 70, 80, 20, false)).toBe(true)
    // Once shown, it stays through small changes.
    expect(pathClearsLabel(120, 0, 80, 20, false)).toBe(false)
    expect(pathClearsLabel(120, 0, 80, 20, true)).toBe(true)
  })

  it('clamps only at the viewport inset', () => {
    expect(centeredForegroundLabelBounds({ x: 5, y: 5 }, 80, 20, viewport))
      .toEqual({ left: 12, top: 12, right: 92, bottom: 32 })
    expect(centeredForegroundLabelBounds({ x: 495, y: 315 }, 80, 20, viewport))
      .toEqual({ left: 408, top: 288, right: 488, bottom: 308 })
  })
})

describe('futuristic name placement', () => {
  it('puts the name at a corner, its rounded end where the leader line meets it', () => {
    const [upRight, upLeft, downRight, downLeft] = ordinaryLabelCandidates({ x: 100, y: 80 }, 40, 16, undefined, true)
    const reach = LEADER_REACH_PX
    expect(upRight).toMatchObject({ placement: 'right', left: 100 + reach, top: 80 - reach - 8 })
    expect(upLeft).toMatchObject({ placement: 'left', right: 100 - reach, top: 80 - reach - 8 })
    expect(downRight).toMatchObject({ placement: 'below', left: 100 + reach, top: 80 + reach - 8 })
    expect(downLeft).toMatchObject({ placement: 'above', right: 100 - reach, top: 80 + reach - 8 })
  })
})
