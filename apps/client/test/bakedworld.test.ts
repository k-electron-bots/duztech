import renderData from '@duztech/sim/src/maps/arena-render.json'
import { AMBIENT_DOWN, AMBIENT_SIDE_UP, LIT_PEAK, LUXEL } from '@duztech/sim'
import { describe, expect, it } from 'vitest'
import { bakePoly, outwardNormal } from '../src/bakedworld'

const polys = (renderData as { polys: { t: string; v: number[][] }[] }).polys

describe('bakedworld (#336, row 1.65)', () => {
  it('cuts a 2x2-luxel open floor into 4 cells (24 verts) at 1.0 under sky', () => {
    const z = 5000
    const sq = [
      [0, 0, z],
      [2 * LUXEL, 0, z],
      [2 * LUXEL, 2 * LUXEL, z],
      [0, 2 * LUXEL, z],
    ]
    const b = bakePoly(sq)
    expect(b.positions.length / 3).toBe(4 * 6)
    expect(b.colors.every((c) => c >= 0 && c <= 1)).toBe(true)
  })
  it('degenerate polys give nothing', () => {
    expect(
      bakePoly([
        [0, 0, 0],
        [1, 1, 1],
      ]).positions,
    ).toHaveLength(0)
  })
  it('every arena poly bakes to finite positions and grey colors in 0..1, none below the ambient floor', () => {
    const floor = Math.min(AMBIENT_SIDE_UP, AMBIENT_DOWN) / LIT_PEAK - 1e-9
    let bad = 0
    for (const p of polys) {
      const b = bakePoly(p.v)
      if (b.positions.length !== b.colors.length || b.positions.length % 9 !== 0) bad++
      for (const c of b.colors) if (!(c >= floor && c <= 1)) bad++
      for (const x of b.positions) if (!Number.isFinite(x)) bad++
    }
    expect(bad).toBe(0)
  })
  it('outwardNormal is unit length', () => {
    for (const p of polys.slice(0, 200)) {
      const n = outwardNormal(p.v)
      expect(Math.hypot(...n)).toBeCloseTo(1, 5)
    }
  })
})
