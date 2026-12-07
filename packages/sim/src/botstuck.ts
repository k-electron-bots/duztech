/**
 * Stuck monitor and wiggle, ported from the reference bot (cs_bot_nav.cpp StuckCheck and Wiggle, cs_bot_pathfind.cpp).
 * [R] values: the bot is stuck when its average speed over the last 5 samples is under 20 u/s; it stays stuck until it
 * is more than 75u from where it got stuck; while stuck, every 0.5 to 1.5 s it picks one of left, right, forward or
 * backward at random and holds it; it tries a jump after rand(0, 0.5) s, then every rand(1, 2) s; a crouching bot just
 * resets the monitor. The source samples once per bot think; the 0.1 s sample step is the source's bot think interval [R] (g_flBotFullThinkInterval), so the
 * stuck window is 0.5 s. Ladders are not in this game, so the ladder speed (10) is not ported.
 */

import { TICK_RATE } from './constants'
import type { Rng } from './rng'
import type { Vec3 } from './vec'

/** Speed samples averaged (MAX_VEL_SAMPLES) [R]. */
export const STUCK_SAMPLES = 5
/** Sample step in ticks: 0.1 s, the source's bot think interval. [R] */
export const STUCK_SAMPLE_TICKS = 10
/** Average speed (u/s) under which the bot is stuck [R]. */
export const STUCK_SPEED = 20
/** Distance (u) from the stuck spot at which the bot counts as free again [R]. */
export const UNSTUCK_RANGE = 75

export interface StuckMem {
  stuck: boolean
  spot: Vec3
  last: Vec3
  vel: number[]
  idx: number
  count: number
  jumpAt: number
  dir: number
  dirUntil: number
  /** Tick of the last wiggle jump (CBot::m_jumpTimestamp). */
  jumpTs: number
}
export const newStuck = (): StuckMem => ({
  stuck: false,
  spot: [0, 0, 0],
  last: [0, 0, 0],
  vel: new Array<number>(STUCK_SAMPLES).fill(0),
  idx: 0,
  count: 0,
  jumpAt: 0,
  dir: 0,
  dirUntil: 0,
  jumpTs: -1e9,
})

export function resetStuck(s: StuckMem, pos: Vec3): void {
  s.stuck = false
  s.idx = 0
  s.count = 0
  s.last = [...pos] as Vec3
}

/** CBot::IsJumping (game_shared/bot/bot.cpp:153-168) [R]: true for 1 s after a jump, and until the ground is hit up to 3 s. */
export function isJumping(s: StuckMem, tick: number, airborne: boolean): boolean {
  const dt = (tick - s.jumpTs) / TICK_RATE
  if (dt > 3) return false
  if (dt < 1) return true
  return airborne
}

export interface Wiggle {
  forward: number
  side: number
  jump: boolean
}

/** One tick. Returns the wiggle command while stuck, else null. `airborne` ignores the height change in the speed sample [R]. */
export function stuckStep(
  s: StuckMem,
  tick: number,
  pos: Vec3,
  crouching: boolean,
  airborne: boolean,
  rng: Rng,
): Wiggle | null {
  if (tick % STUCK_SAMPLE_TICKS === 0) {
    if (s.stuck) {
      if (Math.hypot(pos[0] - s.spot[0], pos[1] - s.spot[1], pos[2] - s.spot[2]) > UNSTUCK_RANGE)
        resetStuck(s, pos)
    } else {
      const dz = airborne ? 0 : pos[2] - s.last[2]
      const d = Math.hypot(pos[0] - s.last[0], pos[1] - s.last[1], dz)
      s.vel[s.idx++] = d / (STUCK_SAMPLE_TICKS / TICK_RATE)
      if (s.idx === STUCK_SAMPLES) s.idx = 0
      if (s.count < STUCK_SAMPLES) s.count++
      else if (s.vel.reduce((a, b) => a + b, 0) / s.count < STUCK_SPEED) {
        s.stuck = true
        s.spot = [...pos] as Vec3
        s.jumpAt = tick + Math.round(rng.next() * 0.5 * TICK_RATE)
        s.dirUntil = 0
      }
    }
    s.last = [...pos] as Vec3
  }
  if (!s.stuck) return null
  if (crouching) {
    resetStuck(s, pos)
    return null
  }
  // PathFollow wiggles only when stuck and not IsJumping (cs_bot_pathfind.cpp:1521).
  if (isJumping(s, tick, airborne)) return null
  if (tick >= s.dirUntil) {
    s.dir = Math.floor(rng.next() * 4)
    s.dirUntil = tick + Math.round((0.5 + rng.next()) * TICK_RATE)
  }
  let jump = false
  if (tick >= s.jumpAt) {
    jump = true
    s.jumpTs = tick
    s.jumpAt = tick + Math.round((1 + rng.next()) * TICK_RATE)
  }
  return {
    forward: s.dir === 2 ? 1 : s.dir === 3 ? -1 : 0,
    side: s.dir === 0 ? -1 : s.dir === 1 ? 1 : 0,
    jump,
  }
}
