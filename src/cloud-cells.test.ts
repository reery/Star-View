import { describe, expect, it } from 'vitest'
import { ALIGN, ATLAS, fillClouds, type CloudToFill } from './cloud-cells'

const cloud = (size: [number, number, number], blue = 0): CloudToFill => ({
  count: 1, centers: new Float32Array(size.map((cells) => cells / 2)), shapes: new Float32Array([4, 0.8]), blueness: new Float32Array([blue]),
  size, cell: 1, low: [0, 0, 0],
})

describe('packed cloud cells', () => {
  it('keeps each cloud’s cells wherever it lies, with empty coarse cells around it', () => {
    const clouds = [cloud([24, 24, 24], 1), cloud([32, 24, 28]), cloud([24, 36, 24]), ...Array.from({ length: 90 }, () => cloud([28, 28, 28]))]
    const { cells, depth, clouds: packed } = fillClouds(clouds)
    expect(cells).toHaveLength(ATLAS * ATLAS * depth)
    clouds.forEach((source, index) => {
      const alone = fillClouds([source]), own = alone.clouds[0]!, box = packed[index]!
      expect(box.start.every((start) => start % ALIGN === 0)).toBe(true)
      expect([box.peak, box.first, box.last, box.blue]).toEqual([own.peak, own.first, own.last, own.blue])
      const [from, to] = [box.first.map((cell) => ALIGN * (Math.floor(cell / ALIGN) - 1)), box.last.map((cell) => ALIGN * (Math.floor(cell / ALIGN) + 2))] as [number[], number[]]
      let same = true
      for (let z = from[2]!; z < to[2]!; z++) for (let y = from[1]!; y < to[1]!; y++) for (let x = from[0]!; x < to[0]!; x++) {
        const at = [x, y, z], inside = at.every((cell, axis) => cell >= box.first[axis]! && cell <= box.last[axis]!), value = read(cells, depth, box.start, at)
        same &&= inside ? value === read(alone.cells, alone.depth, own.start, at) : value === 0
        if (box.blue) same &&= read(cells, depth, box.start, [x, y, z + box.blue]) === (inside ? read(alone.cells, alone.depth, own.start, [x, y, z + own.blue]) : 0)
      }
      expect(same).toBe(true)
    })
    expect(packed.filter(({ blue }) => blue > 0)).toHaveLength(1)
  })
})

function read(cells: Uint8Array, depth: number, start: number[], at: number[]): number {
  const [x, y, z] = at.map((cell, axis) => (cell + start[axis]! + [ATLAS, ATLAS, depth][axis]!) % [ATLAS, ATLAS, depth][axis]!) as [number, number, number]
  return cells[(z * ATLAS + y) * ATLAS + x]!
}
