/**
 * Friend in the way and the polite wait, ported from the reference bot [R].
 * cs_bot_pathfind.cpp IsFriendInTheWay (:1097-1167): every 0.5 s, a living friend within 100u whose position projects
 * ahead on the line to the goal, and whose distance to that point is under 30u, is in the way. UpdatePathMovement
 * (:1484-1510): a bot that is not attacking and has a friend in the way stops moving for 5 - 3 x aggression seconds,
 * then resets its stuck monitor, drops its path and moves on. The friend leaving ends the wait. Replaces the sim's own
 * body-block sidestep (botjam.ts) on routed bots. [R]
 */
import { TICK_RATE } from './constants'
import type { Vec3 } from './vec'

/** Friend distance limit (u) [R] :1124. */
export const PERSONAL_SPACE = 100
/** Overlap radius of a friend with the line (u) [R] :1156. */
export const FRIEND_RADIUS = 30
/** Re-check interval, 0.5 s [R] :1103. */
export const AVOID_FRIEND_TICKS = Math.round(0.5 * TICK_RATE)

/** Wait length in ticks: 5 - 3 x aggression seconds [R] :1490. */
export const politeDuration = (aggression: number): number =>
  Math.round((5 - 3 * aggression) * TICK_RATE)

export function friendInTheWay(pos: Vec3, goal: Vec3, friends: readonly Vec3[]): boolean {
  let dx = goal[0] - pos[0]
  let dy = goal[1] - pos[1]
  let dz = goal[2] - pos[2]
  const length = Math.hypot(dx, dy, dz)
  if (length > 0) {
    dx /= length
    dy /= length
    dz /= length
  }
  for (const f of friends) {
    const tx = f[0] - pos[0]
    const ty = f[1] - pos[1]
    const tz = f[2] - pos[2]
    if (Math.hypot(tx, ty, tz) > PERSONAL_SPACE) continue
    const along = tx * dx + ty * dy + tz * dz
    if (along <= 0) continue
    const k = along >= length ? length : along
    const px = pos[0] + k * dx
    const py = pos[1] + k * dy
    const pz = pos[2] + k * dz
    if (Math.hypot(px - f[0], py - f[1], pz - f[2]) < FRIEND_RADIUS) return true
  }
  return false
}

export interface PoliteMem {
  waiting: boolean
  until: number
}
export const newPolite = (): PoliteMem => ({ waiting: false, until: 0 })

export interface PoliteOut {
  /** Send no movement this tick. */
  wait: boolean
  /** Patience ran out: reset the stuck monitor and drop the path. */
  repath: boolean
}

/** One tick. `blocked` is the (0.5 s cached) friend-in-the-way result; `routed` is false while attacking. */
export function politeStep(
  m: PoliteMem,
  tick: number,
  aggression: number,
  routed: boolean,
  blocked: boolean,
): PoliteOut {
  if (routed && blocked) {
    if (!m.waiting) {
      m.waiting = true
      m.until = tick + politeDuration(aggression)
    } else if (tick >= m.until) {
      m.waiting = false
      return { wait: false, repath: true }
    }
    return { wait: tick < m.until, repath: false }
  }
  m.waiting = false
  return { wait: false, repath: false }
}
