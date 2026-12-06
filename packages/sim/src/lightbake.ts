/**
 * Own sun bake for the arena (row 1.65, issue #336; Karim 12-04 option 3, judge 12-05 a priori rulings).
 * Pure and deterministic: our geometry (arena-boxes) only. No original lightmap or texture data is read,
 * extracted or bundled (ADR 0003/0004).
 *
 * Model: one horizontal sun travelling +x (judge 12-05: entity pitch 0), light value 0-255 per luxel:
 *   value = ambient(normal) + SUN_DIRECT * max(0, n . toSun) * visible(luxel)
 * Luxels are 16u cells in the face plane (the reference density), so shade edges are hard at 16u.
 *
 * CONSTANTS, each pinned by one docs/lighting-spec.md column A number (frozen before any E33 reference
 * value is seen; no iteration after results):
 *   AMBIENT_SIDE_UP  72  <- floors (+z) 72.3, rounded. Floors are the surface class the E33 probes
 *                          stand on and the largest luxel class. (Not the mean of the side orientations:
 *                          that mean of 72.3/74.6/75.7/68.8 is 72.85, which would round to 73. The value
 *                          is pinned by the floor number alone; judge-confirmed a priori, 12-05.)
 *   AMBIENT_DOWN     95  <- down-facing (-z) faces 95.2
 *   LIT_PEAK        230  <- brightest west-wall luxel 230 (a fully lit, unoccluded -x luxel)
 *   SUN_DIRECT = LIT_PEAK - AMBIENT_SIDE_UP = 158 (a lit -x luxel, n . toSun = 1, reads the measured peak)
 * Not modeled (stated, not hidden): the reference's 7 in deep floor shade (strong bounce falloff) and its
 * 101 floor maximum near lit walls. The flat ambient reads 72 in shade. If E33 shows this matters it is a
 * documented fail or accepted-as-unknown, not a retune.
 */
import boxesData from './maps/arena-boxes.json'
import type { Vec3 } from './vec'

export const LUXEL = 16
export const AMBIENT_SIDE_UP = 72
export const AMBIENT_DOWN = 95
export const LIT_PEAK = 230
export const SUN_DIRECT = LIT_PEAK - AMBIENT_SIDE_UP
/** Direction TO the sun: the sun travels +x, so it sits to the west (-x), pitch 0. */
export const TO_SUN: Vec3 = [-1, 0, 0]

type Box = [number, number, number, number, number, number]
const BOXES = (boxesData as { boxes: number[][] }).boxes.map((b) => b.slice(0, 6) as Box)

/** Slab test: does the ray o + t*d, 0 < t < tMax, hit the box interior? */
function rayBox(o: Vec3, d: Vec3, b: Box, tMax: number): boolean {
  let t0 = 0
  let t1 = tMax
  for (let i = 0; i < 3; i++) {
    const lo = b[i] as number
    const hi = b[i + 3] as number
    const oi = o[i] as number
    const di = d[i] as number
    if (Math.abs(di) < 1e-9) {
      if (oi <= lo || oi >= hi) return false
      continue
    }
    let a = (lo - oi) / di
    let c = (hi - oi) / di
    if (a > c) [a, c] = [c, a]
    t0 = Math.max(t0, a)
    t1 = Math.min(t1, c)
    if (t0 >= t1) return false
  }
  return true
}

/** Snap a point on a face to its luxel center (in-plane axes only; the normal axis keeps its value). */
export function luxelCenter(p: Vec3, n: Vec3): Vec3 {
  const out: Vec3 = [p[0], p[1], p[2]]
  const ax = [Math.abs(n[0]), Math.abs(n[1]), Math.abs(n[2])]
  const dom = ax[0] >= ax[1] && ax[0] >= ax[2] ? 0 : ax[1] >= ax[2] ? 1 : 2
  for (let i = 0; i < 3; i++)
    if (i !== dom) out[i] = (Math.floor((p[i] as number) / LUXEL) + 0.5) * LUXEL
  return out
}

/** True when nothing between the point (lifted off the surface) and the open west blocks the sun. */
export function sunVisible(p: Vec3, n: Vec3): boolean {
  const o: Vec3 = [p[0] + n[0] * 0.5, p[1] + n[1] * 0.5, p[2] + n[2] * 0.5]
  for (const b of BOXES) if (rayBox(o, TO_SUN, b, 1e5)) return false
  return true
}

export function ambientFor(n: Vec3): number {
  return n[2] < -0.5 ? AMBIENT_DOWN : AMBIENT_SIDE_UP
}

/** Baked light value 0-255 at a point on a face with unit normal n. */
export function bakedLight(point: Vec3, n: Vec3): number {
  const c = luxelCenter(point, n)
  const cosSun = Math.max(0, n[0] * TO_SUN[0] + n[1] * TO_SUN[1] + n[2] * TO_SUN[2])
  const direct = cosSun > 0 && sunVisible(c, n) ? SUN_DIRECT * cosSun : 0
  return Math.min(255, ambientFor(n) + direct)
}

/** True when the point lies strictly inside one of the arena's solid boxes. */
export function solidAt(p: Vec3): boolean {
  for (const b of BOXES)
    if (p[0] > b[0] && p[0] < b[3] && p[1] > b[1] && p[1] < b[4] && p[2] > b[2] && p[2] < b[5])
      return true
  return false
}
