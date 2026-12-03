import type { Vec3 } from './vec'

/** Exact collision from the compiled map: clip hulls traced like the original engine's SV_RecursiveHullCheck. */
export const CONTENTS_EMPTY = -1
export const CONTENTS_SOLID = -2
export const CONTENTS_WATER = -3
const DIST_EPSILON = 0.03125

export interface BspData {
  planes: number[][] // [nx,ny,nz,dist,type]
  nodes: number[][] // [plane, child0, child1]; negative child = -(leaf+1)
  clipnodes: number[][] // [plane, child0, child1]; negative child = contents
  leafContents: number[]
  heads: number[] // model 0 head nodes: [render, hull1, hull2, hull3]
}

export interface Hull {
  head: number
  nodes: Int32Array // 3 ints per node: plane, c0, c1 (negative = contents)
  /** Offset from hull center to the player's feet origin (hull mins z is -offset). */
  offsetZ: number
  mins: Vec3
  maxs: Vec3
}

export interface Trace {
  allSolid: boolean
  startSolid: boolean
  inOpen: boolean
  inWater: boolean
  fraction: number
  endPos: Vec3
  normal: Vec3
  planeDist: number
}

export class Bsp {
  private px: Float64Array
  private py: Float64Array
  private pz: Float64Array
  private pd: Float64Array
  private pt: Uint8Array
  readonly hulls: Hull[]

  constructor(d: BspData) {
    const n = d.planes.length
    this.px = new Float64Array(n)
    this.py = new Float64Array(n)
    this.pz = new Float64Array(n)
    this.pd = new Float64Array(n)
    this.pt = new Uint8Array(n)
    d.planes.forEach((p, i) => {
      this.px[i] = p[0] as number
      this.py[i] = p[1] as number
      this.pz[i] = p[2] as number
      this.pd[i] = p[3] as number
      this.pt[i] = p[4] as number
    })
    // Hull 0: render nodes with leaves converted to contents.
    const h0 = new Int32Array(d.nodes.length * 3)
    d.nodes.forEach((nd, i) => {
      h0[i * 3] = nd[0] as number
      for (const k of [1, 2]) {
        const c = nd[k] as number
        h0[i * 3 + k] = c >= 0 ? c : (d.leafContents[-1 - c] as number)
      }
    })
    const hc = new Int32Array(d.clipnodes.length * 3)
    d.clipnodes.forEach((nd, i) => {
      hc[i * 3] = nd[0] as number
      hc[i * 3 + 1] = nd[1] as number
      hc[i * 3 + 2] = nd[2] as number
    })
    const h = d.heads
    this.hulls = [
      { head: h[0] as number, nodes: h0, offsetZ: 0, mins: [0, 0, 0], maxs: [0, 0, 0] },
      { head: h[1] as number, nodes: hc, offsetZ: 36, mins: [-16, -16, -36], maxs: [16, 16, 36] },
      { head: h[2] as number, nodes: hc, offsetZ: 32, mins: [-32, -32, -32], maxs: [32, 32, 32] },
      { head: h[3] as number, nodes: hc, offsetZ: 18, mins: [-16, -16, -18], maxs: [16, 16, 18] },
    ]
  }

  private dist(plane: number, p: Vec3): number {
    const t = this.pt[plane] as number
    if (t === 0) return (p[0] as number) - (this.pd[plane] as number)
    if (t === 1) return (p[1] as number) - (this.pd[plane] as number)
    if (t === 2) return (p[2] as number) - (this.pd[plane] as number)
    return (
      (this.px[plane] as number) * (p[0] as number) +
      (this.py[plane] as number) * (p[1] as number) +
      (this.pz[plane] as number) * (p[2] as number) -
      (this.pd[plane] as number)
    )
  }

  pointContents(hull: Hull, p: Vec3, from = hull.head): number {
    let num = from
    while (num >= 0) {
      const plane = hull.nodes[num * 3] as number
      num = hull.nodes[num * 3 + (this.dist(plane, p) < 0 ? 2 : 1)] as number
    }
    return num
  }

  /** Trace a point through the hull. Positions are hull-center coordinates. */
  trace(hull: Hull, start: Vec3, end: Vec3): Trace {
    const tr: Trace = {
      allSolid: true,
      startSolid: false,
      inOpen: false,
      inWater: false,
      fraction: 1,
      endPos: [end[0], end[1], end[2]],
      normal: [0, 0, 0],
      planeDist: 0,
    }
    this.recurse(hull, hull.head, 0, 1, start, end, tr)
    if (tr.allSolid) {
      // the engine reports a trace that never leaves solid as fraction 0 at the start
      tr.fraction = 0
      tr.endPos = [start[0], start[1], start[2]]
    }
    return tr
  }

  private recurse(
    hull: Hull,
    num: number,
    p1f: number,
    p2f: number,
    p1: Vec3,
    p2: Vec3,
    tr: Trace,
  ): boolean {
    if (num < 0) {
      if (num !== CONTENTS_SOLID) {
        tr.allSolid = false
        if (num === CONTENTS_EMPTY) tr.inOpen = true
        else tr.inWater = true
      } else tr.startSolid = true
      return true
    }
    const plane = hull.nodes[num * 3] as number
    const c0 = hull.nodes[num * 3 + 1] as number
    const c1 = hull.nodes[num * 3 + 2] as number
    const t1 = this.dist(plane, p1)
    const t2 = this.dist(plane, p2)
    if (t1 >= 0 && t2 >= 0) return this.recurse(hull, c0, p1f, p2f, p1, p2, tr)
    if (t1 < 0 && t2 < 0) return this.recurse(hull, c1, p1f, p2f, p1, p2, tr)

    const side = t1 < 0 ? 1 : 0
    let frac = side ? (t1 + DIST_EPSILON) / (t1 - t2) : (t1 - DIST_EPSILON) / (t1 - t2)
    frac = Math.min(1, Math.max(0, frac))
    let midf = p1f + (p2f - p1f) * frac
    let mid: Vec3 = [
      p1[0] + frac * (p2[0] - p1[0]),
      p1[1] + frac * (p2[1] - p1[1]),
      p1[2] + frac * (p2[2] - p1[2]),
    ]
    const near = side ? c1 : c0
    const far = side ? c0 : c1
    if (!this.recurse(hull, near, p1f, midf, p1, mid, tr)) return false
    if (this.pointContents(hull, mid, far) !== CONTENTS_SOLID)
      return this.recurse(hull, far, midf, p2f, mid, p2, tr)
    if (tr.allSolid) return false
    if (!side) {
      tr.normal = [this.px[plane] as number, this.py[plane] as number, this.pz[plane] as number]
      tr.planeDist = this.pd[plane] as number
    } else {
      tr.normal = [
        -(this.px[plane] as number),
        -(this.py[plane] as number),
        -(this.pz[plane] as number),
      ]
      tr.planeDist = -(this.pd[plane] as number)
    }
    while (this.pointContents(hull, mid, hull.head) === CONTENTS_SOLID) {
      frac -= 0.1
      if (frac < 0) {
        tr.fraction = midf
        tr.endPos = mid
        return false
      }
      midf = p1f + (p2f - p1f) * frac
      mid = [
        p1[0] + frac * (p2[0] - p1[0]),
        p1[1] + frac * (p2[1] - p1[1]),
        p1[2] + frac * (p2[2] - p1[2]),
      ]
    }
    tr.fraction = midf
    tr.endPos = mid
    return false
  }
}

/** Ray vs the render hull (exact surfaces). Returns distance or Infinity. */
export function bspRaycast(bsp: Bsp, o: Vec3, d: Vec3, maxDist: number): number {
  const end: Vec3 = [o[0] + d[0] * maxDist, o[1] + d[1] * maxDist, o[2] + d[2] * maxDist]
  const tr = bsp.trace(bsp.hulls[0] as Hull, o, end)
  if (tr.fraction >= 1) return Number.POSITIVE_INFINITY
  return tr.fraction * maxDist
}
