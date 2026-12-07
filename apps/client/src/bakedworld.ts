// Row 1.65 (#336): applies the own sun bake (packages/sim/src/lightbake.ts) to the arena render polys as per-vertex
// colors. Each poly is cut on the 16u luxel grid in its face plane; every piece takes the baked value of its luxel,
// so shade edges are hard at luxel density like the reference's lightmaps. Value 230 (a fully lit luxel) maps to 1.0.
import { bakedLight, LIT_PEAK, LUXEL, solidAt } from '@duztech/sim'
import { isRiserFace } from './texfx'

type V3 = [number, number, number]

function faceNormal(v: number[][]): V3 {
  let nx = 0
  let ny = 0
  let nz = 0
  for (let i = 0; i < v.length; i++) {
    const a = v[i] as number[]
    const b = v[(i + 1) % v.length] as number[]
    nx += ((a[1] as number) - (b[1] as number)) * ((a[2] as number) + (b[2] as number))
    ny += ((a[2] as number) - (b[2] as number)) * ((a[0] as number) + (b[0] as number))
    nz += ((a[0] as number) - (b[0] as number)) * ((a[1] as number) + (b[1] as number))
  }
  const len = Math.hypot(nx, ny, nz) || 1
  return [nx / len, ny / len, nz / len]
}

/** Clip a convex polygon (3D points) to lo <= p[axis] <= hi, linear in the other coordinates. */
function clipAxis(poly: V3[], axis: 0 | 1 | 2, lo: number, hi: number): V3[] {
  const half = (pts: V3[], keep: (x: number) => boolean, edge: number): V3[] => {
    const out: V3[] = []
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i] as V3
      const b = pts[(i + 1) % pts.length] as V3
      const ka = keep(a[axis])
      const kb = keep(b[axis])
      if (ka) out.push(a)
      if (ka !== kb) {
        const t = (edge - a[axis]) / (b[axis] - a[axis])
        out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t])
      }
    }
    return out
  }
  return half(
    half(poly, (x) => x >= lo, lo),
    (x) => x <= hi,
    hi,
  )
}

export interface BakedPoly {
  positions: number[]
  colors: number[]
}

/** Normal oriented toward the open side: the side whose offset point is not inside a solid box. */
export function outwardNormal(v: number[][]): V3 {
  const n = faceNormal(v)
  const c: V3 = [0, 0, 0]
  for (const p of v)
    for (let i = 0; i < 3; i++) c[i] = (c[i] as number) + (p[i] as number) / v.length
  const front: V3 = [c[0] + n[0] * 0.75, c[1] + n[1] * 0.75, c[2] + n[2] * 0.75]
  const back: V3 = [c[0] - n[0] * 0.75, c[1] - n[1] * 0.75, c[2] - n[2] * 0.75]
  const fs = solidAt(front)
  const bs = solidAt(back)
  if (fs && !bs) return [-n[0], -n[1], -n[2]]
  // Open on both sides (the water sheets and the world-bottom slab, all two-sided duplicates): the compiled BSP winds
  // faces clockwise from the front, so the front is opposite the counter-clockwise normal (989 of 991 faces with one
  // solid side follow this). The face lights, and is drawn, on that side only.
  if (!fs && !bs) return [-n[0], -n[1], -n[2]]
  return n
}

const vkey = (v: number[][]): string =>
  v
    .map((p) => p.join(','))
    .sort()
    .join(';')

/**
 * Indices of polys that share their exact vertex set with another poly: the compiled arena holds 184 such pairs
 * (the world-bottom slab and the water sheets), one face per side of the plane. The reference draws only the face
 * whose front the viewer is on; drawing both double-sided z-fights two different bakes (and blends water twice).
 */
export function duplicateFaces(polys: { v: number[][] }[]): Set<number> {
  const by = new Map<string, number[]>()
  polys.forEach((p, i) => {
    const k = vkey(p.v)
    by.set(k, [...(by.get(k) ?? []), i])
  })
  const out = new Set<number>()
  for (const ids of by.values()) if (ids.length > 1) for (const i of ids) out.add(i)
  return out
}

/** Swap each triangle's 2nd and 3rd vertex, so a counter-clockwise (front) test selects the opposite side. */
export function flipWinding(b: BakedPoly): BakedPoly {
  const swap = (a: number[]): number[] => {
    const o = a.slice()
    for (let t = 0; t + 8 < a.length; t += 9)
      for (let k = 0; k < 3; k++) {
        o[t + 3 + k] = a[t + 6 + k] as number
        o[t + 6 + k] = a[t + 3 + k] as number
      }
    return o
  }
  return { positions: swap(b.positions), colors: swap(b.colors) }
}

/** The raw bake: the poly cut on the luxel grid, one baked value per piece. */
export function bakePolyCut(v: number[][]): BakedPoly {
  const positions: number[] = []
  const colors: number[] = []
  if (v.length < 3) return { positions, colors }
  const n = outwardNormal(v)
  const ax = [Math.abs(n[0]), Math.abs(n[1]), Math.abs(n[2])]
  const dom = ax[0] >= ax[1] && ax[0] >= ax[2] ? 0 : ax[1] >= ax[2] ? 1 : 2
  const [a, b] = ([0, 1, 2] as const).filter((i) => i !== dom) as [0 | 1 | 2, 0 | 1 | 2]
  const pts = v.map((p) => [p[0], p[1], p[2]] as V3)
  const mn = (k: 0 | 1 | 2) => Math.min(...pts.map((p) => p[k]))
  const mx = (k: 0 | 1 | 2) => Math.max(...pts.map((p) => p[k]))
  const ia0 = Math.floor(mn(a) / LUXEL)
  const ia1 = Math.floor((mx(a) - 1e-6) / LUXEL)
  const ib0 = Math.floor(mn(b) / LUXEL)
  const ib1 = Math.floor((mx(b) - 1e-6) / LUXEL)
  const flat = ia1 < ia0 || ib1 < ib0
  for (let ia = ia0; ia <= Math.max(ia0, ia1); ia++) {
    const stripA = flat ? pts : clipAxis(pts, a, ia * LUXEL, (ia + 1) * LUXEL)
    if (stripA.length < 3) continue
    for (let ib = ib0; ib <= Math.max(ib0, ib1); ib++) {
      const cell = flat ? stripA : clipAxis(stripA, b, ib * LUXEL, (ib + 1) * LUXEL)
      if (cell.length < 3) continue
      const cen: V3 = [0, 0, 0]
      for (const p of cell)
        for (let i = 0; i < 3; i++) cen[i] = (cen[i] as number) + (p[i] as number) / cell.length
      const g = bakedLight(cen, n) / LIT_PEAK
      for (let k = 1; k < cell.length - 1; k++)
        for (const q of [cell[0], cell[k], cell[k + 1]] as V3[]) {
          positions.push(q[0], q[1], q[2])
          colors.push(g, g, g)
        }
    }
  }
  return { positions, colors }
}

/**
 * The bake as drawn. A poly whose luxels all bake to the same value is emitted whole, as the fan of its original
 * convex polygon, instead of hundreds of identical-colour slivers: same pixels (flat colour on the same plane),
 * a fraction of the triangles. Shaded polys keep the luxel cut so shade edges stay hard at luxel density.
 * Polys with a riser triangle in the cut keep it too: the 16u stair band is tagged per triangle (texfx
 * isRiserFace), and a fan taller than a riser would lose the band.
 * (Measured on the arena: 235,587 cut triangles from 1402 polys, with 1409 distinct colours across all polys.)
 */
export function bakePoly(v: number[][]): BakedPoly {
  const cut = bakePolyCut(v)
  const c = cut.colors
  if (c.length === 0) return cut
  for (let i = 3; i < c.length; i += 3) if (c[i] !== c[0]) return cut
  const p = cut.positions
  for (let t = 0; t + 8 < p.length; t += 9)
    if (
      isRiserFace([
        [p[t], p[t + 1], p[t + 2]],
        [p[t + 3], p[t + 4], p[t + 5]],
        [p[t + 6], p[t + 7], p[t + 8]],
      ] as [number, number, number][])
    )
      return cut
  const g = c[0] as number
  const positions: number[] = []
  const colors: number[] = []
  for (let k = 1; k < v.length - 1; k++)
    for (const q of [v[0], v[k], v[k + 1]] as number[][]) {
      positions.push(q[0] as number, q[1] as number, q[2] as number)
      colors.push(g, g, g)
    }
  return { positions, colors }
}
