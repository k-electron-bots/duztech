import type { Material } from './penetration'
import type { Vec3 } from './vec'

/** Axis-aligned solid: [minX,minY,minZ,maxX,maxY,maxZ]. */
export type Box = [number, number, number, number, number, number]

const CELL = 128
const key = (cx: number, cy: number) => `${cx},${cy}`

export interface SurfaceHit {
  dist: number
  material: Material
  /** Gap between `dist` and the true surface plane (the BSP trace backs off 0.03125). */
  inset: number
}

export interface RayWorld {
  raycast(o: Vec3, d: Vec3, maxDist: number): number
  /** Like raycast, with the surface material. Worlds without it are all concrete. */
  surface?(o: Vec3, d: Vec3, maxDist: number): SurfaceHit | null
  /** True when the point is inside solid geometry (rig #71: a trace starting inside solid ignores the containing solid). */
  inside?(p: Vec3): boolean
}

/** Box-list world, kept for unit tests of hit-scan. The game uses exact BSP collision (bsp.ts). */
export class World {
  readonly boxes: Box[]
  private grid = new Map<string, number[]>()
  constructor(boxes: Box[]) {
    this.boxes = boxes
    boxes.forEach((b, i) => {
      for (let cx = Math.floor(b[0] / CELL); cx <= Math.floor((b[3] - 1e-6) / CELL); cx++)
        for (let cy = Math.floor(b[1] / CELL); cy <= Math.floor((b[4] - 1e-6) / CELL); cy++) {
          const k = key(cx, cy)
          const arr = this.grid.get(k)
          if (arr) arr.push(i)
          else this.grid.set(k, [i])
        }
    })
  }

  /** Indices of boxes whose XY cells overlap the query XY range. */
  private candidates(x0: number, y0: number, x1: number, y1: number): number[] {
    const out = new Set<number>()
    for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++)
      for (let cy = Math.floor(y0 / CELL); cy <= Math.floor(y1 / CELL); cy++) {
        const arr = this.grid.get(key(cx, cy))
        if (arr) for (const i of arr) out.add(i)
      }
    return [...out]
  }

  /** True if the AABB (min,max) overlaps any solid with positive volume. */
  overlaps(mn: Vec3, mx: Vec3): boolean {
    for (const i of this.candidates(mn[0], mn[1], mx[0], mx[1])) {
      const b = this.boxes[i] as Box
      if (
        mn[0] < b[3] &&
        mx[0] > b[0] &&
        mn[1] < b[4] &&
        mx[1] > b[1] &&
        mn[2] < b[5] &&
        mx[2] > b[2]
      )
        return true
    }
    return false
  }

  /**
   * Sweep an AABB (given by min/max at start) along one axis by `delta`.
   * Returns the allowed travel (same sign as delta, |travel| <= |delta|) and whether it was blocked.
   */
  sweepAxis(mn: Vec3, mx: Vec3, axis: 0 | 1 | 2, delta: number): { travel: number; hit: boolean } {
    if (delta === 0) return { travel: 0, hit: false }
    const a = axis
    const o1 = (a + 1) % 3
    const o2 = (a + 2) % 3
    const lo = [mn[0], mn[1]]
    const hi = [mx[0], mx[1]]
    if (a < 2) {
      hi[a] = mx[a] + Math.max(delta, 0)
      lo[a] = mn[a] + Math.min(delta, 0)
    }
    let travel = delta
    let hit = false
    for (const i of this.candidates(
      lo[0] as number,
      lo[1] as number,
      hi[0] as number,
      hi[1] as number,
    )) {
      const b = this.boxes[i] as Box
      if (!(mn[o1] < (b[3 + o1] as number) && mx[o1] > (b[o1] as number))) continue
      if (!(mn[o2] < (b[3 + o2] as number) && mx[o2] > (b[o2] as number))) continue
      if (delta > 0) {
        const gap = (b[a] as number) - mx[a]
        if (gap >= -1e-4 && gap < travel) {
          travel = Math.max(gap, 0)
          hit = true
        }
      } else {
        const gap = (b[3 + a] as number) - mn[a]
        if (gap <= 1e-4 && gap > travel) {
          travel = Math.min(gap, 0)
          hit = true
        }
      }
    }
    return { travel, hit }
  }

  /** True when the point is strictly inside a solid box. */
  inside(p: Vec3): boolean {
    for (const i of this.candidates(p[0], p[1], p[0], p[1])) {
      const b = this.boxes[i] as Box
      if (p[0] > b[0] && p[0] < b[3] && p[1] > b[1] && p[1] < b[4] && p[2] > b[2] && p[2] < b[5])
        return true
    }
    return false
  }

  /** Ray vs world. Returns distance along dir (dir normalized) or Infinity. */
  raycast(o: Vec3, d: Vec3, maxDist: number): number {
    let best = Infinity
    // Walk candidate cells by sampling the ray's XY bounding box (map is small).
    const ex = o[0] + d[0] * maxDist
    const ey = o[1] + d[1] * maxDist
    for (const i of this.candidates(
      Math.min(o[0], ex),
      Math.min(o[1], ey),
      Math.max(o[0], ex),
      Math.max(o[1], ey),
    )) {
      const t = rayBox(o, d, this.boxes[i] as Box)
      if (t !== null && t < best && t <= maxDist) best = t
    }
    return best
  }
}

/** Slab test, exit side: distance to the far face (>= 0), or null when the ray misses.
 *  Used to continue a ray past a hit box (player-body penetration, row 1.119). */
export function rayBoxExit(o: Vec3, d: Vec3, b: Box): number | null {
  let tmin = 0
  let tmax = Number.POSITIVE_INFINITY
  for (let a = 0; a < 3; a++) {
    const da = d[a] as number
    const oa = o[a] as number
    if (Math.abs(da) < 1e-9) {
      if (oa < (b[a] as number) || oa > (b[3 + a] as number)) return null
    } else {
      let t1 = ((b[a] as number) - oa) / da
      let t2 = ((b[3 + a] as number) - oa) / da
      if (t1 > t2) [t1, t2] = [t2, t1]
      tmin = Math.max(tmin, t1)
      tmax = Math.min(tmax, t2)
      if (tmin > tmax) return null
    }
  }
  return tmax
}

/** Slab test. Returns entry distance (>=0) or null. */
export function rayBox(o: Vec3, d: Vec3, b: Box): number | null {
  let tmin = 0
  let tmax = Number.POSITIVE_INFINITY
  for (let a = 0; a < 3; a++) {
    const da = d[a] as number
    const oa = o[a] as number
    if (Math.abs(da) < 1e-9) {
      if (oa < (b[a] as number) || oa > (b[3 + a] as number)) return null
    } else {
      let t1 = ((b[a] as number) - oa) / da
      let t2 = ((b[3 + a] as number) - oa) / da
      if (t1 > t2) [t1, t2] = [t2, t1]
      tmin = Math.max(tmin, t1)
      tmax = Math.min(tmax, t2)
      if (tmin > tmax) return null
    }
  }
  return tmin
}
