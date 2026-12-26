import { describe, expect, it } from 'vitest'
import type { ConstellationFigures } from './constellation-figures-layer'
import { constellationRegions, placeNeighborNames, regionAt, skyBasis } from './constellation-regions'
import figures from './data/generated/constellation-figures/figures.json'

const data = constellationRegions(figures as unknown as ConstellationFigures)
const at = (ra_deg: number, dec_deg: number) => regionAt(data, skyBasis({ ra_deg, dec_deg }).center)?.name

describe('constellation regions', () => {
  it('finds the region of a sky position, also at the poles, RA zero and both parts of Serpens', () => {
    expect(at(83.82, -5.39)).toBe('Orion')
    expect(at(37.95, 89.26)).toBe('Ursa Minor')
    expect(at(0, -89.9)).toBe('Octans')
    expect(at(0.5, 0)).toBe('Pisces')
    expect([at(236.07, 6.43), at(274.7, -13.8), at(260, -10)]).toEqual(['Serpens', 'Serpens', 'Ophiuchus'])
  })

  it('covers the whole sky', () => {
    for (let dec = -85; dec <= 85; dec += 10) for (let ra = 1.3; ra < 360; ra += 10) expect(at(ra, dec), `${ra} ${dec}`).toBeDefined()
  })

  it('places names inside their regions without overlaps, and keeps them while they fit', () => {
    const size = 400, scale = 500
    const place = (shift: number, spots: Parameters<typeof placeNeighborNames>[2]) => placeNeighborNames(data, {
      name: 'Orion', basis: skyBasis({ ra_deg: 84, dec_deg: 4 }), width: size, height: size, required: new Set(), obstacles: [],
      screen: ({ x, y }) => ({ x: size / 2 + x * scale + shift, y: size / 2 + y * scale }), unscreen: ({ x, y }) => ({ x: (x - size / 2 - shift) / scale, y: (y - size / 2) / scale }),
    }, spots)
    const spots = { view: '', spots: new Map() }
    const names = place(0, spots)
    expect(names.map(({ name }) => name)).toEqual(expect.arrayContaining(['Taurus', 'Gemini', 'Monoceros', 'Eridanus']))
    expect(names.some(({ name }) => name === 'Orion')).toBe(false)
    for (const [index, { box }] of names.entries()) {
      expect(box.left >= 0 && box.top >= 0 && box.right <= size && box.bottom <= size).toBe(true)
      expect(names.slice(index + 1).some(({ box: other }) => box.left < other.right && box.right > other.left && box.top < other.bottom && box.bottom > other.top)).toBe(false)
    }
    const eridanus = names.find(({ name }) => name === 'Eridanus')!
    expect(place(-3, spots).find(({ name }) => name === 'Eridanus')!.x).toBeCloseTo(eridanus.x - 3)
  })
})
