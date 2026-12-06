import { describe, expect, it } from 'vitest'
import { chunkTriangles } from '../src/world-chunks'

// A triangle is 9 position numbers and 9 color numbers (non-indexed, three vertices of xyz / rgb).
const tri = (x: number, y: number, z = 0, size = 10): number[] => [
  x,
  y,
  z,
  x + size,
  y,
  z,
  x,
  y + size,
  z,
]
const cols = (n: number, v: number): number[] => Array.from({ length: n * 9 }, () => v)
const key = (p: number[]) => p.join(',')

describe('chunkTriangles (spatial split of the baked world so three.js can frustum-cull it)', () => {
  const pos = [...tri(0, 0), ...tri(1000, 0), ...tri(0, 1000), ...tri(1005, 1005), ...tri(10, 10)]
  const col = [...cols(1, 0.1), ...cols(1, 0.2), ...cols(1, 0.3), ...cols(1, 0.4), ...cols(1, 0.5)]

  it('keeps every triangle exactly once, with its own colors, none invented or dropped', () => {
    const chunks = chunkTriangles(pos, col, 400)
    const seen = new Map<string, number>()
    for (const c of chunks) {
      expect(c.pos.length).toBe(c.col.length)
      for (let i = 0; i < c.pos.length; i += 9)
        seen.set(key(c.pos.slice(i, i + 9)), c.col[i] as number)
    }
    expect(seen.size).toBe(5)
    expect(seen.get(key(tri(0, 0)))).toBe(0.1)
    expect(seen.get(key(tri(1000, 0)))).toBe(0.2)
    expect(seen.get(key(tri(0, 1000)))).toBe(0.3)
    expect(seen.get(key(tri(1005, 1005)))).toBe(0.4)
    expect(seen.get(key(tri(10, 10)))).toBe(0.5)
  })

  it('groups triangles by the cell of their centroid: near ones share a chunk, far ones do not', () => {
    const chunks = chunkTriangles(pos, col, 400)
    expect(chunks.length).toBe(4) // (0,0) holds two triangles; the other three are in their own cells
    const sizes = chunks.map((c) => c.pos.length / 9).sort()
    expect(sizes).toEqual([1, 1, 1, 2])
  })

  it('uses floor for negative coordinates (the map lives at negative x)', () => {
    const a = tri(-5, 5)
    const b = tri(-395, 5)
    const c = tri(-405, 5)
    const chunks = chunkTriangles(
      [...a, ...b, ...c],
      [...cols(1, 1), ...cols(1, 2), ...cols(1, 3)],
      400,
    )
    // centroids x: -1.67, -391.67, -401.67 -> cells -1, -1, -2
    expect(chunks.map((k) => k.pos.length / 9).sort()).toEqual([1, 2])
  })

  it('returns chunks in a stable order (sorted by cell) so builds are deterministic', () => {
    // cells sorted by (x, y): (0,0), (0,2), (2,0), (2,2)
    const order = chunkTriangles(pos, col, 400).map((c) => c.pos[0])
    expect(order).toEqual([0, 0, 1000, 1005])
    expect(chunkTriangles([], [], 400)).toEqual([])
  })
})
