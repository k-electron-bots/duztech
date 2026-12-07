import renderData from '@duztech/sim/src/maps/arena-render.json'
import { AMBIENT_DOWN, AMBIENT_SIDE_UP, LIT_PEAK, LUXEL } from '@duztech/sim'
import { describe, expect, it } from 'vitest'
import { bakePoly, bakePolyCut, outwardNormal } from '../src/bakedworld'
import { isRiserFace } from '../src/texfx'

const polys = (renderData as { polys: { t: string; v: number[][] }[] }).polys

describe('bakedworld (#336, row 1.65)', () => {
  it('a 2x2-luxel open floor is uniformly lit, so it stays one fan of 2 triangles (6 verts) at 1.0 under sky', () => {
    const z = 5000
    const sq = [
      [0, 0, z],
      [2 * LUXEL, 0, z],
      [2 * LUXEL, 2 * LUXEL, z],
      [0, 2 * LUXEL, z],
    ]
    const b = bakePoly(sq)
    expect(b.positions.length / 3).toBe(2 * 3)
    const cutColor = bakePolyCut(sq).colors[0]
    expect(b.colors.every((c) => c === cutColor)).toBe(true)
    // the unmerged luxel cut of the same poly is still 4 cells
    expect(bakePolyCut(sq).positions.length / 3).toBe(4 * 6)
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

  // Perf: the 16u luxel cut turned 1402 polys into 235k triangles although nearly every poly bakes to ONE colour.
  // A uniformly lit poly is emitted as its original convex fan; shaded polys keep the cut. Same pixels either way.
  const area = (pos: number[], t: number) => {
    const ux = (pos[t + 3] as number) - (pos[t] as number)
    const uy = (pos[t + 4] as number) - (pos[t + 1] as number)
    const uz = (pos[t + 5] as number) - (pos[t + 2] as number)
    const vx = (pos[t + 6] as number) - (pos[t] as number)
    const vy = (pos[t + 7] as number) - (pos[t + 1] as number)
    const vz = (pos[t + 8] as number) - (pos[t + 2] as number)
    return Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2
  }
  const integral = (b: { positions: number[]; colors: number[] }) => {
    let a = 0
    let c = 0
    for (let t = 0; t < b.positions.length; t += 9) {
      const ar = area(b.positions, t)
      a += ar
      c += ar * (b.colors[t] as number)
    }
    return { a, c }
  }
  // The 16u stair band is tagged per triangle (isRiserFace: a riser-height triangle inside a flight box),
  // so a merged riser strip would lose its band: the fan is taller than a riser. Polys with a riser
  // triangle in their luxel cut keep the cut. Found by a before/after pixel diff of the stair view.
  const tris = (b: { positions: number[] }) => {
    const out: number[][][] = []
    for (let t = 0; t < b.positions.length; t += 9) {
      const p = b.positions
      out.push([
        [p[t], p[t + 1], p[t + 2]],
        [p[t + 3], p[t + 4], p[t + 5]],
        [p[t + 6], p[t + 7], p[t + 8]],
      ] as number[][])
    }
    return out
  }
  const hasRiser = (b: { positions: number[] }) =>
    tris(b).some((t) => isRiserFace(t as [number, number, number][]))
  it('merging keeps the riser-tagged triangles the stair band needs', () => {
    let kept = 0
    for (const poly of polys) {
      if (poly.v.length < 3) continue
      const cutRisers = tris(bakePolyCut(poly.v)).filter((t) =>
        isRiserFace(t as [number, number, number][]),
      ).length
      const outRisers = tris(bakePoly(poly.v)).filter((t) =>
        isRiserFace(t as [number, number, number][]),
      ).length
      expect(outRisers).toBe(cutRisers)
      if (cutRisers > 0) kept++
    }
    expect(kept).toBeGreaterThan(0)
  })
  it('merging keeps every arena poly: same total area, same area-weighted light, fan when uniform', () => {
    let merged = 0
    for (const poly of polys) {
      if (poly.v.length < 3) continue
      const cut = bakePolyCut(poly.v)
      const out = bakePoly(poly.v)
      const a = integral(cut)
      const b = integral(out)
      expect(Math.abs(b.a - a.a) / a.a).toBeLessThan(1e-5)
      expect(Math.abs(b.c - a.c) / Math.max(a.c, 1)).toBeLessThan(1e-5)
      const colors = new Set<number>()
      for (let i = 0; i < cut.colors.length; i += 9) colors.add(cut.colors[i] as number)
      if (colors.size === 1 && !hasRiser(cut)) {
        merged++
        expect(out.positions.length / 9).toBe(poly.v.length - 2)
      } else {
        expect(out.positions).toEqual(cut.positions)
      }
    }
    expect(merged).toBeGreaterThan(polys.length * 0.9) // measured: nearly every poly is one colour
  })
  it('the arena draws far fewer triangles than the luxel cut (was 235,587)', () => {
    let tris = 0
    for (const poly of polys) tris += bakePoly(poly.v).positions.length / 9
    expect(tris).toBeLessThan(30000)
  })
})
