import { describe, expect, it } from 'vitest'
import { clusterOrbit, galacticOrbit, isRetrograde, tripAhead, tripBehind } from './galactic-orbit'
import type { Star } from './catalog-model'
import clusterObjects from './data/overlays/star-clusters/objects.json'

const clusters = clusterObjects.objects as unknown as Star[]
const globulars = clusters.filter(({ type }) => type === 'globular_cluster')

describe('galactic orbits', () => {
  it('takes the Sun around the center in about 210 million years, with the disk', () => {
    const { periodYears, tiltDeg, retrograde } = galacticOrbit([-8150, 0, 5.5], [11.1, 252.24, 7.25])
    expect(periodYears / 1e6).toBeGreaterThan(200)
    expect(periodYears / 1e6).toBeLessThan(240)
    expect(tiltDeg).toBeLessThan(3)
    expect(retrograde).toBe(false)
  })

  it('matches the published closest and farthest distances of the globular clusters', () => {
    for (const star of globulars) {
      const { nearestPc, farthestPc } = clusterOrbit(star)
      const { nearest_pc: nearest, farthest_pc: farthest } = star.cluster!.orbit!
      // The Milky Way is drawn 28 pc nearer to the Sun than the published table puts it, which shows in the innermost orbits.
      expect(Math.abs(farthestPc - farthest), `${star.id} farthest`).toBeLessThan(Math.max(150, 0.03 * farthest))
      expect(Math.abs(nearestPc - nearest), `${star.id} nearest`).toBeLessThan(500)
    }
  })

  it('starts each path at the cluster and ends it after three trips', () => {
    for (const star of globulars) {
      const { path, farthestPc } = clusterOrbit(star)
      expect([path[0], path[1], path[2]].map((value, axis) => Math.abs(value! - [star.x_pc - 8150, star.y_pc, star.z_pc + 5.5][axis]!) < 0.01)).toEqual([true, true, true])
      expect(path.every(Number.isFinite)).toBe(true)
      expect(path.length / 3).toBeLessThan(2500)
      for (let index = 0; index < path.length; index += 3) expect(Math.hypot(path[index]!, path[index + 1]!, path[index + 2]!)).toBeLessThan(farthestPc * 1.2)
    }
  })

  it('finds the clusters known to circle against the disk', () => {
    expect(globulars.filter((star) => clusterOrbit(star).retrograde).map(({ id }) => id)).toEqual(['omega-centauri', 'messier-13', 'ngc-3201', 'messier-30'])
  })

  it('keeps the open clusters on near-circles in the disk, turning with it', () => {
    for (const star of clusters.filter(({ type }) => type === 'open_cluster')) {
      const { periodYears, tiltDeg, retrograde, nearestPc, farthestPc } = clusterOrbit(star)
      expect(retrograde, star.id).toBe(false)
      expect(periodYears / 1e6, star.id).toBeGreaterThan(180)
      expect(periodYears / 1e6, star.id).toBeLessThan(250)
      expect(tiltDeg, star.id).toBeLessThan(6)
      expect(farthestPc / nearestPc, star.id).toBeLessThan(1.25)
    }
  })

  it('follows one trip ahead from any time', () => {
    for (const star of clusters.filter(({ vx_kms }) => vx_kms !== null)) {
      const { path, retrograde } = clusterOrbit(star)
      const now = tripAhead(star), later = tripAhead(star, 1e9), again = tripAhead(star)
      expect(again, star.id).toEqual(now)
      expect([...now.subarray(0, 30)], star.id).toEqual([...path.subarray(0, 30)])
      expect(isRetrograde(now), star.id).toBe(retrograde)
      for (const trip of [now, later]) {
        let turned = 0
        for (let index = 3; index < trip.length; index += 3) {
          const [x0, y0, x1, y1] = [trip[index - 3]!, trip[index - 2]!, trip[index]!, trip[index + 1]!]
          turned += Math.atan2(x0 * y1 - y0 * x1, x0 * x1 + y0 * y1)
        }
        expect(Math.abs(turned) / (2 * Math.PI), star.id).toBeGreaterThan(0.99)
        expect(Math.abs(turned) / (2 * Math.PI), star.id).toBeLessThan(1.3)
      }
      expect(tripAhead(star, 0, 0.5).length, star.id).toBeLessThan(now.length)
      expect(tripAhead(star, 0, 3).length, star.id).toBeGreaterThan(2 * now.length)
      // A short step in time moves the cluster by a plausible speed.
      const [x, y, z] = tripAhead(star, 1e6)
      expect(Math.hypot(x! - now[0]!, y! - now[1]!, z! - now[2]!) / 1.0227, star.id).toBeLessThan(600)
    }
  })

  it('leads back to today, at most as many trips as asked', () => {
    for (const star of clusters.filter(({ vx_kms }) => vx_kms !== null)) {
      expect(tripBehind(star).length, star.id).toBe(0)
      const today = tripAhead(star).subarray(0, 3), soon = tripBehind(star, 2e7, 3), later = tripBehind(star, 1e9, 0.2)
      expect([...soon.subarray(0, 3)], star.id).toEqual([...tripAhead(star, 2e7).subarray(0, 3)])
      expect([...later.subarray(0, 3)], star.id).toEqual([...tripAhead(star, 1e9).subarray(0, 3)])
      expect([...soon.subarray(-3)], star.id).toEqual([...today])
      expect(later.length, star.id).toBeLessThan(tripBehind(star, 1e9, 3).length)
    }
  })

  it('stays bound on a nearly radial orbit', () => {
    expect(galacticOrbit([-12000, 0, 100], [0, 2, 0]).farthestPc).toBeLessThan(13000)
  })
})
