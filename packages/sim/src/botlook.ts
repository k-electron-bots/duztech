/**
 * Look-at override. The reference bot's view is steered separately from its walk (SetLookAt in cs_bot_vision.cpp): it
 * turns its head toward a spot while its feet keep following the route. Our route follower drives the walk through the
 * view yaw (forward along the yaw, side to its right), so looking elsewhere means turning the yaw and re-expressing
 * forward and side so the world walking direction stays what it was.
 *
 * [R] Each look carries its angle tolerance (SetLookAt's angleTolerance, default 5 degrees, cs_bot.h:603; an
 * encounter-spot glance passes 10, cs_bot_vision.cpp:580): it only moves a look from turning toward the spot to holding
 * on it, and the view stays on the spot for the look's duration after arrival. Looks also carry their priority
 * (bot_util.h:37-40); the last-enemy look uses it (cs_bot_vision.cpp:429).
 * [U] Ours drops a look on arrival, and the tick budget counts from when the look is set. The turn speed is the bot's own
 * aim turn rate. Not ported yet: a pitch test (ours is yaw only), the general SetLookAt preemption rule, re-requesting
 * the same spot, clearIfClose, and view drift.
 */
import type { Vec3 } from './vec'

export interface LookMem {
  spot: Vec3 | null
  /** Tick at which the look is dropped whether or not it was reached. */
  until: number
  /** Ticks the view stays on the spot after arriving at it, counted from arrival. [R] */
  hold: number
  /** Tick the hold ends once arrived, else -1. */
  heldUntil: number
  /** The look just ended and the view is turning back to where the walk faces (never snaps, [U]). */
  ret: boolean
  /** Priority of the active look (bot_util.h:37-40), -1 when there is none. [R] */
  pri: number
  /** Degrees within which the view counts as facing the spot (SetLookAt's angleTolerance). [R] */
  tolerance: number
}
export const newLook = (): LookMem => ({
  spot: null,
  until: -1,
  hold: 0,
  heldUntil: -1,
  ret: false,
  pri: -1,
  tolerance: LOOK_TOLERANCE,
})

/** Degrees within which the view counts as facing the spot (SetLookAt's default, cs_bot.h:603). [R] */
export const LOOK_TOLERANCE = 5
/** Look priorities (bot_util.h:37-40). [R] */
export const LOOK_PRI_LOW = 0
export const LOOK_PRI_MED = 1
export const LOOK_PRI_HIGH = 2

export function setLook(
  l: LookMem,
  spot: Vec3,
  until: number,
  hold = 0,
  pri = LOOK_PRI_LOW,
  tolerance = LOOK_TOLERANCE,
): void {
  l.spot = [spot[0], spot[1], spot[2]]
  l.until = until
  l.hold = hold
  l.pri = pri
  l.tolerance = tolerance
  l.heldUntil = -1
  l.ret = false
}

export const wrapDeg = (a: number): number => ((((a + 180) % 360) + 360) % 360) - 180

/**
 * One tick of the look: the yaw to use after turning from `prevYaw` toward the spot by at most `turn` degrees, or null
 * when there is no look (none set, expired, or already facing the spot). With `home` (the yaw the walk wants) the view
 * also turns back to it at the same rate once a look ends, instead of snapping. [U]
 */
export function lookYaw(
  l: LookMem,
  eye: Vec3,
  prevYaw: number,
  turn: number,
  tick: number,
  home?: number,
): number | null {
  if (l.spot) {
    if (tick >= l.until) {
      l.spot = null
      l.ret = home !== undefined
    } else {
      const want = (Math.atan2(l.spot[1] - eye[1], l.spot[0] - eye[0]) * 180) / Math.PI
      const err = wrapDeg(want - prevYaw)
      const arrived = Math.abs(err) < l.tolerance
      if (arrived && l.hold > 0 && l.heldUntil < 0) l.heldUntil = tick + l.hold
      const holdOver = l.heldUntil >= 0 && tick >= l.heldUntil
      if (!holdOver && (!arrived || l.heldUntil >= 0))
        return prevYaw + Math.max(-turn, Math.min(turn, err))
      l.spot = null
      l.ret = home !== undefined
    }
  }
  if (l.ret && home !== undefined) {
    const err = wrapDeg(home - prevYaw)
    if (Math.abs(err) < LOOK_TOLERANCE) {
      l.ret = false
      return null
    }
    return prevYaw + Math.max(-turn, Math.min(turn, err))
  }
  return null
}

/** The same world walking direction expressed against a new yaw. */
export function keepWalk(
  cmd: { yaw: number; forward: number; side: number },
  yaw: number,
): { yaw: number; forward: number; side: number } {
  const r = (cmd.yaw * Math.PI) / 180
  const wx = Math.cos(r) * cmd.forward + Math.sin(r) * cmd.side
  const wy = Math.sin(r) * cmd.forward - Math.cos(r) * cmd.side
  const n = (yaw * Math.PI) / 180
  return {
    yaw,
    forward: wx * Math.cos(n) + wy * Math.sin(n),
    side: wx * Math.sin(n) - wy * Math.cos(n),
  }
}

/** cos of the half view cone: FInViewCone passes when dot(forward, toTarget) > 0.5, so 60 degrees either side. [R] */
export const CONE_DOT = 0.5

/** The reference's view cone test: 2D, so the cone is infinitely tall. */
export function inViewCone(yaw: number, eye: Vec3, pos: Vec3): boolean {
  const dx = pos[0] - eye[0]
  const dy = pos[1] - eye[1]
  const len = Math.hypot(dx, dy)
  if (len < 1e-6) return false // the reference normalizes a zero vector to zero, so dot = 0
  const r = (yaw * Math.PI) / 180
  return (dx * Math.cos(r) + dy * Math.sin(r)) / len > CONE_DOT
}
