import { describe, expect, it } from 'vitest'
import { clusterOrbit, galacticOrbit } from './galactic-orbit'
import type { Star } from './catalog-model'
import clusterObjects from './data/overlays/star-clusters/objects.json'

const globulars = (clusterObjects.objects as unknown as Star[]).filter(({ type }) => type === 'globular_cluster')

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

  it('stays bound on a nearly radial orbit', () => {
    expect(galacticOrbit([-12000, 0, 100], [0, 2, 0]).farthestPc).toBeLessThan(13000)
  })
})
