/**
 * Friend in the way and the polite wait, ported from the reference bot [R]: IsFriendInTheWay (cs_bot_pathfind.cpp:1097-1166)
 * and the wait in the path follower (:1484-1525). A bot not attacking checks every 0.5 s whether a living teammate is
 * ahead of it along its line to the current path point, inside 100u (personal space) and within 30u of that line
 * (friends behind it are ignored). While one is, it stops moving for 5 - 3 * aggression seconds. Then it drops its path
 * (a repath), resets the stuck monitor and moves that tick; the next check can start a new wait. The feeler reflex
 * (:1169-1230) is not part of this port. The stuck wiggle runs only outside the wait (:1520).
 */
import { TICK_RATE } from './constants'
import type { Vec3 } from './vec'

/** Re-check interval, 0.5 s (avoidFriendInterval) [R]. */
export const FRIEND_RECHECK_TICKS = Math.round(0.5 * TICK_RATE)
/** Personal space, 100u (personalSpace) [R]. */
export const FRIEND_SPACE = 100
/** A friend this close to the line of movement blocks, 30u (friendRadius) [R]. */
export const FRIEND_RADIUS = 30

/** Polite wait in ticks: 5 - 3 * aggression seconds [R]. */
export const politeTicks = (aggression: number): number => Math.round((5 - 3 * aggression) * TICK_RATE)

export interface FriendMem {
  nextCheck: number
  inWay: boolean
  waiting: boolean
  politeUntil: number
}
export const newFriend = (): FriendMem => ({ nextCheck: 0, inWay: false, waiting: false, politeUntil: 0 })

/** True when a friend (living teammate position) is in the way toward goal. Throttled to every 0.5 s. */
export function friendInTheWay(mem: FriendMem, tick: number, pos: Vec3, goal: Vec3, friends: readonly Vec3[]): boolean {
  if (tick < mem.nextCheck) return mem.inWay
  mem.nextCheck = tick + FRIEND_RECHECK_TICKS
  mem.inWay = false
  const dx = goal[0] - pos[0]
  const dy = goal[1] - pos[1]
  const dz = goal[2] - pos[2]
  const length = Math.hypot(dx, dy, dz)
  const ux = length > 0 ? dx / length : 0
  const uy = length > 0 ? dy / length : 0
  const uz = length > 0 ? dz / length : 0
  for (const f of friends) {
    const tx = f[0] - pos[0]
    const ty = f[1] - pos[1]
    const tz = f[2] - pos[2]
    if (Math.hypot(tx, ty, tz) > FRIEND_SPACE) continue
    const along = tx * ux + ty * uy + tz * uz
    if (along <= 0) continue
    const t = along >= length ? 1 : along
    const px = along >= length ? goal[0] : pos[0] + t * ux
    const py = along >= length ? goal[1] : pos[1] + t * uy
    const pz = along >= length ? goal[2] : pos[2] + t * uz
    if (Math.hypot(px - f[0], py - f[1], pz - f[2]) < FRIEND_RADIUS) {
      mem.inWay = true
      break
    }
  }
  return mem.inWay
}

export interface PoliteOut {
  /** Do not move this tick. */
  hold: boolean
  /** Patience ran out: drop the path, reset the stuck monitor. */
  repath: boolean
}

/** The wait state machine around a friend in the way. Call once per tick the bot is routing. */
export function politeStep(mem: FriendMem, tick: number, inWay: boolean, aggression: number): PoliteOut {
  let repath = false
  if (inWay) {
    if (!mem.waiting) {
      mem.waiting = true
      mem.politeUntil = tick + politeTicks(aggression)
    } else if (tick >= mem.politeUntil) {
      mem.waiting = false
      repath = true
    }
  } else if (mem.waiting) {
    mem.waiting = false
  }
  return { hold: mem.waiting && tick < mem.politeUntil, repath }
}
