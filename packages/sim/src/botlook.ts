/**
 * Look-at override. The reference bot's view is steered separately from its walk (SetLookAt in cs_bot_vision.cpp): it
 * turns its head toward a spot while its feet keep following the route. Our route follower drives the walk through the
 * view yaw (forward along the yaw, side to its right), so looking elsewhere means turning the yaw and re-expressing
 * forward and side so the world walking direction stays what it was.
 *
 * [R] The angle tolerance is 5 degrees (SetLookAt default): in the reference it only moves a look from turning toward the
 * spot to holding on it, and the view stays on the spot for the look's duration after arrival (cs_bot_update.cpp,
 * SetLookAt in cs_bot_vision.cpp).
 * [U] Ours drops a look on arrival, and the tick budget counts from when the look is set. The turn speed is the bot's own
 * aim turn rate. Not ported yet: hold-after-arrival (next slice), a pitch test (ours is yaw only), the look priority rule,
 * re-requesting the same spot, clearIfClose, and view drift.
 */
import type { Vec3 } from './vec'

export interface LookMem {
  spot: Vec3 | null
  /** Tick at which the look is dropped whether or not it was reached. */
  until: number
}
export const newLook = (): LookMem => ({ spot: null, until: -1 })

/** Degrees within which the view counts as facing the spot. [R] */
export const LOOK_TOLERANCE = 5

export function setLook(l: LookMem, spot: Vec3, until: number): void {
  l.spot = [spot[0], spot[1], spot[2]]
  l.until = until
}

export const wrapDeg = (a: number): number => ((((a + 180) % 360) + 360) % 360) - 180

/**
 * One tick of the look: the yaw to use after turning from `prevYaw` toward the spot by at most `turn` degrees, or null
 * when there is no look (none set, expired, or already facing the spot).
 */
export function lookYaw(
  l: LookMem,
  eye: Vec3,
  prevYaw: number,
  turn: number,
  tick: number,
): number | null {
  if (!l.spot) return null
  if (tick >= l.until) {
    l.spot = null
    return null
  }
  const want = (Math.atan2(l.spot[1] - eye[1], l.spot[0] - eye[0]) * 180) / Math.PI
  const err = wrapDeg(want - prevYaw)
  if (Math.abs(err) < LOOK_TOLERANCE) {
    l.spot = null
    return null
  }
  return prevYaw + Math.max(-turn, Math.min(turn, err))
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
