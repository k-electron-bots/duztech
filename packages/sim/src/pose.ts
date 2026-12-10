import { aimSampleAt } from './aimframe'
import { CROUCH_CELLS } from './pose-grid-crouch'
import { ONEHANDED_GRID } from './pose-grid-data'
import { ELITE_GRID } from './pose-grid-elite'
import { FLINCH_GRID } from './pose-grid-flinch'
import { HEAD_FLINCH_GRID } from './pose-grid-head-flinch'
import { KNIFE_GRID } from './pose-grid-knife'
import { RIFLE_GRID } from './pose-grid-rifle'

/** The standing knife grid carries the animated ref_aim_knife frames (animIdx/animData); the crouch_aim_knife cells are static. */
const withoutAnim = <T extends object>(g: T) => {
  const {
    animIdx: _i,
    animData: _d,
    frames: _f,
    ...rest
  } = g as T & {
    animIdx?: unknown
    animData?: unknown
    frames?: unknown
  }
  return rest as unknown as typeof ONEHANDED_GRID
}

/** Per aim-class grid (ref_aim_* sequence); same bones, gaits and hitboxes, only the aim cells differ. */
export const POSE_GRIDS = {
  onehanded: ONEHANDED_GRID,
  rifle: RIFLE_GRID,
  knife: KNIFE_GRID,
  elite: ELITE_GRID,
  /** Seq 99 gut_flinch (pain), frame 0: the victim's pose for the ticks after a flinching hit. */
  flinch: FLINCH_GRID,
  /** Seq 100 head_flinch (head and chest hits), frame 0 (the sequence is static). */
  headFlinch: HEAD_FLINCH_GRID,
  /**
   * Ducked victims: the crouch_aim_* aim cells (seq 16 / 30 / 73) over the standing grid's bones, hitboxes and gaits table
   * (gaitsequence 2 crouch_idle is already there). The blend axes are live like the standing path (float m_flYaw b0, pitch byte b1);
   * the frame axis is invariant (the 2-frame aim cells decode identically across frames). Anchor originHalf 18 (the ducked origin).
   */
  crouchOnehanded: { ...ONEHANDED_GRID, cells: CROUCH_CELLS.onehanded },
  crouchRifle: { ...RIFLE_GRID, cells: CROUCH_CELLS.rifle },
  crouchKnife: { ...withoutAnim(KNIFE_GRID), cells: CROUCH_CELLS.knife },
} as const
export type LivePoseClass = keyof typeof POSE_GRIDS

/**
 * LIVE onehanded pose (docs/hitbox-live-pose.md; recipe in pose-grid-data.ts header). Port of the
 * measurement lane's tools/mdl/live_pose.py pose_grid: 3x3 aim grid at (b0, b1) with per-bone
 * bilinear position + slerped rotation, gait seq idle frame 0 for pelvis and the hip subtrees, FK,
 * then Ry(angles.x), Rz(gaitYaw) about the entity origin, z + 36.
 */
type Local = readonly [number, number, number, number, number, number]
type Q = [number, number, number, number]
export interface PoseBox {
  group: number
  bone: number
  /** body-to-world rotation (row-major 3x3) and translation of the bone, entity-origin frame */
  r: number[]
  t: [number, number, number]
  min: readonly number[]
  max: readonly number[]
}

const angleQuat = (p: number, r: number, y: number): Q => {
  const sy = Math.sin(y * 0.5)
  const cy = Math.cos(y * 0.5)
  const sp = Math.sin(p * 0.5)
  const cp = Math.cos(p * 0.5)
  const sr = Math.sin(r * 0.5)
  const cr = Math.cos(r * 0.5)
  return [
    sr * cp * cy - cr * sp * sy,
    sr * cp * sy + cr * sp * cy,
    cr * cp * sy - sr * sp * cy,
    cr * cp * cy + sr * sp * sy,
  ]
}
export const slerp = (p: Q, qIn: Q, t: number): Q => {
  let q = qIn
  let d2 = 0
  let s2 = 0
  for (let i = 0; i < 4; i++) {
    d2 += ((p[i] as number) - (q[i] as number)) ** 2
    s2 += ((p[i] as number) + (q[i] as number)) ** 2
  }
  if (d2 > s2) q = [-q[0], -q[1], -q[2], -q[3]]
  const c = p[0] * q[0] + p[1] * q[1] + p[2] * q[2] + p[3] * q[3]
  let a: number
  let b: number
  if (1 - c > 1e-6) {
    const om = Math.acos(Math.max(-1, Math.min(1, c)))
    const so = Math.sin(om)
    a = Math.sin((1 - t) * om) / so
    b = Math.sin(t * om) / so
  } else {
    a = 1 - t
    b = t
  }
  return [a * p[0] + b * q[0], a * p[1] + b * q[1], a * p[2] + b * q[2], a * p[3] + b * q[3]]
}
const q2m = (q: Q): number[] => {
  const [x, y, z, w] = q
  return [
    1 - 2 * (y * y + z * z),
    2 * (x * y - z * w),
    2 * (x * z + y * w),
    2 * (x * y + z * w),
    1 - 2 * (x * x + z * z),
    2 * (y * z - x * w),
    2 * (x * z - y * w),
    2 * (y * z + x * w),
    1 - 2 * (x * x + y * y),
  ]
}
const mm = (a: number[], b: number[]): number[] => {
  const o = new Array<number>(9).fill(0)
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++)
      o[3 * i + j] =
        (a[3 * i] as number) * (b[j] as number) +
        (a[3 * i + 1] as number) * (b[3 + j] as number) +
        (a[3 * i + 2] as number) * (b[6 + j] as number)
  return o
}
const mv = (a: number[], v: number[]): number[] =>
  [0, 1, 2].map(
    (i) =>
      (a[3 * i] as number) * (v[0] as number) +
      (a[3 * i + 1] as number) * (v[1] as number) +
      (a[3 * i + 2] as number) * (v[2] as number),
  )

interface Blended {
  pos: [number, number, number]
  q: Q
}
const quatOf = (l: Local): Q => angleQuat(l[4], l[3], l[5]) // HL ang order roll, pitch, yaw
const lerpBone = (a: Blended, b: Blended, w: number): Blended => ({
  pos: [0, 1, 2].map((k) => (a.pos[k] as number) * (1 - w) + (b.pos[k] as number) * w) as [
    number,
    number,
    number,
  ],
  q: slerp(a.q, b.q, w),
})
const toBlended = (l: Local): Blended => ({ pos: [l[0], l[1], l[2]], q: quatOf(l) })

interface AnimExtras {
  frames: number
  animIdx: readonly number[]
  animData: string
}
const animOf = (g: object): AnimExtras | null => ('animData' in g ? (g as AnimExtras) : null)
const animValuesCache = new WeakMap<object, Float32Array>()
/** animData: float32 LE, base64, animIdx.length rows of `frames` values. */
function animValues(a: AnimExtras): Float32Array {
  let v = animValuesCache.get(a)
  if (!v) {
    const bin = atob(a.animData)
    const dv = new DataView(new ArrayBuffer(bin.length))
    for (let i = 0; i < bin.length; i++) dv.setUint8(i, bin.charCodeAt(i))
    v = new Float32Array(bin.length / 4)
    for (let i = 0; i < v.length; i++) v[i] = dv.getFloat32(4 * i, true)
    animValuesCache.set(a, v)
  }
  return v
}
/** cells with the animated channels replaced by their value at integer frame k (cached per grid and frame). */
const frameCellsCache = new WeakMap<object, Map<number, Local[][]>>()
function cellsAtFrame(g: typeof ONEHANDED_GRID, a: AnimExtras, k: number): Local[][] {
  let m = frameCellsCache.get(g)
  if (!m) {
    m = new Map()
    frameCellsCache.set(g, m)
  }
  let c = m.get(k)
  if (!c) {
    const nb = g.parent.length
    const vals = animValues(a)
    c = (g.cells as unknown as Local[][]).map((cell) => cell.map((l) => [...l] as unknown as Local))
    for (let j = 0; j < a.animIdx.length; j++) {
      const idx = a.animIdx[j] as number
      const cell = Math.trunc(idx / (nb * 6))
      const bone = Math.trunc((idx % (nb * 6)) / 6)
      const ch = idx % 6
      ;((c[cell] as Local[])[bone] as unknown as number[])[ch] = vals[j * a.frames + k] as number
    }
    m.set(k, c)
  }
  return c
}

/** (b0, b1) aim blends -> per-bone aim locals (bilinear over the 3x3 grid; animated grids sampled at aimFrame first). */
function aimLocals(
  b0: number,
  b1: number,
  grid: typeof ONEHANDED_GRID,
  aimFrame: number,
): Blended[] {
  // SV_StudioSetupBones nine-way (animation.cpp): value <= 127 -> cells 0,1 with weight value*2/255; above -> cells 1,2 with weight
  // 2*(value - 127)/255 (not 2*value/255 - 1: a 1/255 step shift past the midpoint). Yaw uses m_flYaw (float), pitch the pev byte.
  const half = (v: number): [number, number] =>
    v <= 127 ? [0, (2 * v) / 255] : [1, Math.min(1, (2 * (v - 127)) / 255)]
  const [c0, wc] = half(b0)
  const [r0, wr] = half(b1)
  const nb = grid.parent.length
  const an = animOf(grid)
  let cells: Local[][]
  let cells1: Local[][] | null = null
  let frac = 0
  if (an) {
    // each of the 9 aim blend animations is interpolated between its two frames, then the cells are blended
    const s = aimSampleAt(aimFrame, { fps: 0, frames: an.frames })
    cells = cellsAtFrame(grid, an, s.i0)
    cells1 = cellsAtFrame(grid, an, s.i1)
    frac = s.frac
  } else cells = grid.cells as unknown as Local[][]
  const out: Blended[] = []
  for (let i = 0; i < nb; i++) {
    const at = (r: number, c: number) => {
      const k = 3 * r + c
      const b = toBlended((cells[k] as Local[])[i] as Local)
      return cells1 && frac > 0
        ? lerpBone(b, toBlended((cells1[k] as Local[])[i] as Local), frac)
        : b
    }
    const top = lerpBone(at(r0, c0), at(r0, c0 + 1), wc)
    if (wr <= 1e-9) {
      out.push(top)
      continue
    }
    const bot = lerpBone(at(r0 + 1, c0), at(r0 + 1, c0 + 1), wc)
    out.push(lerpBone(top, bot, wr))
  }
  return out
}

/**
 * Hitbox bone transforms for a standing onehanded victim.
 * gaitSeq: pev->gaitsequence (1 = idle1). anglesX = pev->angles.x (= -v_angle.x / 3 for players).
 */
function chainMats(
  b0: number,
  b1: number,
  gaitSeq: number,
  poseClass: LivePoseClass,
  aimFrame: number,
): { r: number[]; t: number[] }[] {
  const g = POSE_GRIDS[poseClass] as typeof ONEHANDED_GRID
  const gaitLocals = (g.gaits as Record<number, { locals: readonly Local[] }>)[gaitSeq]
  if (!gaitLocals) throw new Error(`no gait sequence ${gaitSeq}`)
  const aim = aimLocals(b0, b1, g, aimFrame)
  const mats: { r: number[]; t: number[] }[] = []
  let copy = true
  for (let i = 0; i < g.parent.length; i++) {
    const name = g.names[i] as string
    const par = g.parent[i] as number
    if (name === 'Bip01 Spine') copy = false
    else if (par >= 0 && g.names[par] === 'Bip01 Pelvis') copy = true
    const l = copy ? toBlended(gaitLocals.locals[i] as Local) : (aim[i] as Blended)
    let r = q2m(l.q)
    let t: number[] = l.pos
    if (par >= 0) {
      const p = mats[par] as { r: number[]; t: number[] }
      const pt = mv(p.r, t)
      t = [
        (pt[0] as number) + (p.t[0] as number),
        (pt[1] as number) + (p.t[1] as number),
        (pt[2] as number) + (p.t[2] as number),
      ]
      r = mm(p.r, r)
    }
    mats.push({ r, t })
  }
  return mats
}

const matsCache = new Map<string, { r: number[]; t: number[] }[]>()

/**
 * Same as poseBoxes with the bone chain recomputed every call (the reference for the cache's determinism pin).
 */
export function poseBoxesUncached(
  b0: number,
  b1: number,
  gaitYaw: number,
  anglesX: number,
  gaitSeq = 1,
  poseClass: LivePoseClass = 'onehanded',
  aimFrame = 0,
): PoseBox[] {
  return finishBoxes(chainMats(b0, b1, gaitSeq, poseClass, aimFrame), gaitYaw, anglesX, poseClass)
}

/**
 * Every bone origin in the entity-origin frame the boxes use (Rz(gaitYaw) Ry(anglesX), z + 36), for fitting the pose
 * against the rig's bone dumps (DUZBONE lines).
 * originHalf anchors at the body's live origin, exactly like liveBoxes (judge 12-08 backlog): +36 standing
 * or mid-transition, +18 for a settled-ducked fit. Parameterized before the first ducked fitting use.
 */
export function poseBoneOrigins(
  b0: number,
  b1: number,
  gaitYaw: number,
  anglesX: number,
  gaitSeq = 1,
  poseClass: LivePoseClass = 'onehanded',
  aimFrame = 0,
  originHalf = 36,
): [number, number, number][] {
  const mats = chainMats(b0, b1, gaitSeq, poseClass, aimFrame)
  const cy = Math.cos((gaitYaw * Math.PI) / 180)
  const sy = Math.sin((gaitYaw * Math.PI) / 180)
  const cp = Math.cos((anglesX * Math.PI) / 180)
  const sp = Math.sin((anglesX * Math.PI) / 180)
  const W = mm([cy, -sy, 0, sy, cy, 0, 0, 0, 1], [cp, 0, sp, 0, 1, 0, -sp, 0, cp])
  return mats.map((m) => {
    const t = mv(W, m.t)
    return [t[0] as number, t[1] as number, (t[2] as number) + originHalf]
  })
}

export function poseBoxes(
  b0: number,
  b1: number,
  gaitYaw: number,
  anglesX: number,
  gaitSeq = 1,
  poseClass: LivePoseClass = 'onehanded',
  aimFrame = 0,
  originHalf = 36,
): PoseBox[] {
  // Animated aim classes depend on the continuous aimFrame (pev->frame): not cached.
  if (animOf(POSE_GRIDS[poseClass]))
    return finishBoxes(
      chainMats(b0, b1, gaitSeq, poseClass, aimFrame),
      gaitYaw,
      anglesX,
      poseClass,
      originHalf,
    )
  // The bone chain depends only on the integer aim blends, the gait sequence and the class (<= 256*256*9*2
  // keys, a handful live in practice); gaitYaw and angles.x are a rigid rotation applied per call.
  const key = `${poseClass}|${gaitSeq}|${b0}|${b1}`
  let mats = matsCache.get(key)
  if (!mats) {
    if (matsCache.size > 4096) matsCache.clear()
    mats = chainMats(b0, b1, gaitSeq, poseClass, 0)
    matsCache.set(key, mats)
  }
  return finishBoxes(mats, gaitYaw, anglesX, poseClass, originHalf)
}

function finishBoxes(
  mats: { r: number[]; t: number[] }[],
  gaitYaw: number,
  anglesX: number,
  poseClass: LivePoseClass,
  originHalf = 36,
): PoseBox[] {
  const g = POSE_GRIDS[poseClass] as typeof ONEHANDED_GRID
  const cy = Math.cos((gaitYaw * Math.PI) / 180)
  const sy = Math.sin((gaitYaw * Math.PI) / 180)
  const cp = Math.cos((anglesX * Math.PI) / 180)
  const sp = Math.sin((anglesX * Math.PI) / 180)
  const Ry = [cp, 0, sp, 0, 1, 0, -sp, 0, cp]
  const Rz = [cy, -sy, 0, sy, cy, 0, 0, 0, 1]
  const W = mm(Rz, Ry)
  return (
    g.hitboxes as readonly {
      group: number
      bone: number
      min: readonly number[]
      max: readonly number[]
    }[]
  ).map((h) => {
    const m = mats[h.bone] as { r: number[]; t: number[] }
    const t = mv(W, m.t)
    return {
      group: h.group,
      bone: h.bone,
      r: mm(W, m.r),
      t: [t[0] as number, t[1] as number, (t[2] as number) + originHalf] as [
        number,
        number,
        number,
      ],
      min: h.min,
      max: h.max,
    }
  })
}

/**
 * Line / bullet trace against the live boxes. `o` and `d` are in the
 * +36 model offset handled here (o.z is height above the ENTITY ORIGIN, as the rig logs eye - origin).
 * epsilon inflates every bone-space box on every axis (TRACE_HITBOX_EPSILON, judge-ruled 12-06).
 * Returns the entry distance parameter t in units of |d| and the engine hitgroup, or null.
 */
export function traceLive(
  boxes: PoseBox[],
  o: readonly number[],
  d: readonly number[],
  epsilon: number,
  tMax = Number.POSITIVE_INFINITY,
  skipBones?: ReadonlySet<number>,
): { t: number; group: number; bone: number } | null {
  let best: { t: number; group: number; bone: number } | null = null
  for (const b of boxes) {
    if (skipBones?.has(b.bone)) continue
    // bone space: R^T (p - t)
    const p = [(o[0] as number) - b.t[0], (o[1] as number) - b.t[1], (o[2] as number) - b.t[2]]
    const rt = [b.r[0], b.r[3], b.r[6], b.r[1], b.r[4], b.r[7], b.r[2], b.r[5], b.r[8]] as number[]
    const lo = mv(rt, p)
    const ld = mv(rt, d as number[])
    let t0 = 0
    let t1 = tMax
    let ok = true
    for (let k = 0; k < 3; k++) {
      const mn = (b.min[k] as number) - epsilon
      const mx = (b.max[k] as number) + epsilon
      const lk = lo[k] as number
      const dk = ld[k] as number
      if (Math.abs(dk) < 1e-9) {
        if (lk < mn || lk > mx) {
          ok = false
          break
        }
      } else {
        let a = (mn - lk) / dk
        let c = (mx - lk) / dk
        if (a > c) [a, c] = [c, a]
        t0 = Math.max(t0, a)
        t1 = Math.min(t1, c)
        if (t0 > t1) {
          ok = false
          break
        }
      }
    }
    if (ok && (best === null || t0 < best.t)) best = { t: t0, group: b.group, bone: b.bone }
  }
  return best
}

/** Judge ruling 2026-12-06: one fitted tolerance on line/bullet traces vs player hitboxes, applied once at
 *  trace time, never baked into the tables; the hull path stays separate. [R]-measured, cause open. */
export const TRACE_HITBOX_EPSILON = 0.8

/** Engine hull rule for client line traces (SV_HullForStudioModel with sv_clienttrace 1: size = (1,1,1) * 0.5, then
 *  R_StudioHull pushes each of the 6 box planes out by |n . size| along its WORLD normal n). Half-extent 0.5 of a world
 *  cube, so a tilted face moves out by up to 0.5 * sqrt(3), an axis-aligned one by 0.5. */
export const CLIENT_TRACE_SIZE = 0.5
/** world.cpp DIST_EPSILON: the crosspoint of a plane split is put this far on the near side. */
const HULL_DIST_EPSILON = 0.03125
/** FireBullets3 traces to src + dir * flDistance (8192). */
export const BULLET_TRACE_LENGTH = 8192

interface HullPlane {
  n: [number, number, number]
  d: number
}

/** Structural minimum of a bone box the hull rule needs (PoseBox and the baked BoneBox tables both qualify). */
export interface HullBox {
  r: readonly number[]
  t: readonly number[]
  min: readonly number[]
  max: readonly number[]
}

export function hullPlanes(b: HullBox, size: number): HullPlane[] {
  const out: HullPlane[] = []
  for (let k = 0; k < 3; k++) {
    const n: [number, number, number] = [
      b.r[k] as number,
      b.r[3 + k] as number,
      b.r[6 + k] as number,
    ]
    const base = n[0] * b.t[0] + n[1] * b.t[1] + n[2] * b.t[2]
    const e = size * (Math.abs(n[0]) + Math.abs(n[1]) + Math.abs(n[2]))
    out.push({ n, d: base + (b.max[k] as number) + e }) // plane 2k: max face
    out.push({ n, d: base + (b.min[k] as number) - e }) // plane 2k+1: min face
  }
  return out
}

const planeDist = (pl: HullPlane, p: readonly number[]): number =>
  pl.n[0] * (p[0] as number) + pl.n[1] * (p[1] as number) + pl.n[2] * (p[2] as number) - pl.d

/** Child of clip node `num` on side s (R_InitStudioHull: children[i & 1] = EMPTY, the other = next plane or SOLID). */
const HULL_EMPTY = -1
const HULL_SOLID = -2
const hullChild = (num: number, s: number): number =>
  s === (num & 1) ? HULL_EMPTY : num < 5 ? num + 1 : HULL_SOLID

function hullContents(pl: HullPlane[], p: readonly number[], start: number): number {
  let num = start
  while (num >= 0) num = hullChild(num, planeDist(pl[num] as HullPlane, p) < 0 ? 1 : 0)
  return num
}

export interface HullTrace {
  fraction: number
  startSolid: boolean
  allSolid: boolean
}

/** SV_RecursiveHullCheck (world.cpp) on one 6-plane hitbox hull. */
export function hullCheck(
  pl: HullPlane[],
  num: number,
  p1f: number,
  p2f: number,
  p1: number[],
  p2: number[],
  tr: HullTrace,
): boolean {
  if (num < 0) {
    if (num !== HULL_SOLID) tr.allSolid = false
    else tr.startSolid = true
    return true
  }
  const plane = pl[num] as HullPlane
  const t1 = planeDist(plane, p1)
  const t2 = planeDist(plane, p2)
  if (t1 >= 0 && t2 >= 0) return hullCheck(pl, hullChild(num, 0), p1f, p2f, p1, p2, tr)
  if (t1 < 0 && t2 < 0) return hullCheck(pl, hullChild(num, 1), p1f, p2f, p1, p2, tr)
  let frac = t1 < 0 ? (t1 + HULL_DIST_EPSILON) / (t1 - t2) : (t1 - HULL_DIST_EPSILON) / (t1 - t2)
  frac = Math.min(1, Math.max(0, frac))
  let midf = p1f + (p2f - p1f) * frac
  const mid = p1.map((v, i) => v + frac * ((p2[i] as number) - v))
  const side = t1 < 0 ? 1 : 0
  if (!hullCheck(pl, hullChild(num, side), p1f, midf, p1, mid, tr)) return false
  if (hullContents(pl, mid, hullChild(num, side ^ 1)) !== HULL_SOLID)
    return hullCheck(pl, hullChild(num, side ^ 1), midf, p2f, mid, p2, tr)
  if (tr.allSolid) return false
  while (hullContents(pl, mid, 0) === HULL_SOLID) {
    frac -= 0.1
    if (frac < 0) {
      tr.fraction = midf
      return false
    }
    midf = p1f + (p2f - p1f) * frac
    for (let i = 0; i < 3; i++)
      mid[i] = (p1[i] as number) + frac * ((p2[i] as number) - (p1[i] as number))
  }
  tr.fraction = midf
  return false
}

/**
 * The engine's studio-hull line trace for a client: every hitbox is its own 6-plane hull, the nearest (lowest
 * fraction, strict) wins and its hit group is reported (SV_SingleClipMoveToEntity, numhulls > 1). `d` is a unit
 * direction; `t` is the traveled distance (fraction * trace length) at the engine's crosspoint, which is
 * DIST_EPSILON short of the face. Ports the rule that the fitted TRACE_HITBOX_EPSILON stood in for.
 */
/**
 * Faithful-artifact surface for the engine's clean-miss output contract (judge 2026-12-07): on a miss the
 * engine still writes hitgroup from hull 0 (the first box in iteration order: hitbox index 0, group 3) with
 * the ent unset. Opt-in: callers that pass this object receive the artifact; the trace still returns null
 * and no consumer reads it.
 */
export interface MissContract {
  missGroup?: number | string
  missBone?: number
}

export function traceLiveHull(
  boxes: PoseBox[],
  o: readonly number[],
  d: readonly number[],
  size = CLIENT_TRACE_SIZE,
  length = BULLET_TRACE_LENGTH,
  skipBones?: ReadonlySet<number>,
  contract?: MissContract,
): { t: number; group: number; bone: number; contains?: boolean } | null {
  const p1 = [o[0] as number, o[1] as number, o[2] as number]
  const p2 = p1.map((v, i) => v + length * (d[i] as number))
  let best: { fraction: number; group: number; bone: number; inside: boolean } | null = null
  let first = true
  for (const b of boxes) {
    if (skipBones?.has(b.bone)) continue
    const tr: HullTrace = { fraction: 1, startSolid: false, allSolid: true }
    hullCheck(hullPlanes(b, size), 0, 0, 1, p1, p2, tr)
    if (first || tr.allSolid || tr.startSolid || tr.fraction < (best?.fraction ?? 1)) {
      best = {
        fraction: tr.fraction,
        group: b.group,
        bone: b.bone,
        inside: tr.allSolid || tr.startSolid,
      }
      first = false
    }
  }
  // Containment registration [R] (judge 12-08, world.cpp SV_Move :1394-1442 / SV_ClipToLinks :1256,
  // per-hitbox loop :1085-1109), same rule as traceBoneBoxes: a containing box (startsolid/allsolid)
  // registers with fraction 1.0 and the hit group of the LAST containing box (the copy condition above
  // replaces unconditionally), and a nearer entry supersedes the fraction-1.0 registration. Live-path
  // oracle evidence (MEASURED, n=2, fixture oracle/duel/containment-cell ce-g-awp-r4/r4b, #943): a wall
  // penetration jump landing vecSrc inside the victim's expanded chest cluster still registers the rotated
  // left-arm entry 4.26411 u ahead (hg=4, frac 0.0007047, dmg 84), the entry superseding containment.
  // The hit materializes at the OUTER trace's stop: `contains` marks the registration, the caller applies
  // the world stop, and pure containment with no world stop in range (fraction 1.0 x 1.0) is a MISS
  // (cbase.cpp:1244, row 1.327). The old t=0 read dropped the segment's falloff step.
  if (best?.inside)
    return { t: best.fraction * length, group: best.group, bone: best.bone, contains: true }
  if (best && best.fraction < 1)
    return { t: best.fraction * length, group: best.group, bone: best.bone }
  if (contract && boxes.length > 0 && !skipBones?.has((boxes[0] as PoseBox).bone)) {
    contract.missGroup = (boxes[0] as PoseBox).group
    contract.missBone = (boxes[0] as PoseBox).bone
  }
  return null
}
