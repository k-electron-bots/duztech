import { TICK_RATE } from './constants'
import type { Rng } from './rng'
import type { Vec3 } from './vec'

/**
 * The attack state's retreat (cs_bot_attack.cpp:185-215) and CCSBot::TryToRetreat (cs_bot_statemachine.cpp:257-276). [R]
 * source-read. When the retreat check fires the retreat timer restarts (3 to 15 s, in attackStep) whether or not a spot is
 * found. TryToRetreat then searches the nav hiding spots within 1000u (FindNearbyRetreatSpot, botreload.ts); on a hit the
 * bot ignores enemies for 10 s, stands up, runs and Hides at the spot for RANDOM(3, 15) s from entry (the Hide state leaves
 * the attack state); on a miss nothing else happens ("no safe spots nearby") and the attack goes on. A bot that is ignoring
 * enemies starts no attack but still fires at the enemy it sees (cs_bot_update.cpp:485-488). Reaching the spot (within
 * 20u, cs_bot_hide.cpp:376-387) sets the disposition back to opportunity fire, which ends the ignoring; within 200u the bot crouches
 * (:371-374).
 * Not ported from the Hide state: the 50% ambush hold with its noise investigation, hurt-while-sitting re-search, and the
 * re-pick when the path fails (the replica hands the route to the nav follower and leaves when the hold time is up).
 * Known gap (row 1.192): the arena has no hiding spots, so on production data the search always misses and this is the
 * "no safe spots" branch.
 */
export const RETREAT_MAX_RANGE = 1000
/** FindNearbyRetreatSpot(200) of the ambush hide (cs_bot_attack.cpp:404). */
export const AMBUSH_SPOT_RANGE = 200
export const IGNORE_ENEMIES_TICKS = 10 * TICK_RATE
export const HIDE_HOLD_MIN_S = 3
export const HIDE_HOLD_MAX_S = 15
export const AT_SPOT_DIST = 20
export const CROUCH_SPOT_DIST = 200

export interface HideMem {
  spot: Vec3 | null
  /** The Hide state's duration ends here (counted from entry, travel included). */
  until: number
  /** IgnoreEnemies timer. */
  ignoreUntil: number
}
export const newHide = (): HideMem => ({ spot: null, until: 0, ignoreUntil: 0 })

export const isHiding = (h: HideMem, tick: number): boolean => h.spot !== null && tick < h.until
export const isIgnoringEnemies = (h: HideMem, tick: number): boolean => tick < h.ignoreUntil

/** TryToRetreat success (the ambush hide passes IgnoreEnemies(1) and its own range): IgnoreEnemies(10 s), Hide(spot, RANDOM(3, 15) s). */
export function startHide(
  h: HideMem,
  spot: Vec3,
  tick: number,
  rng: Rng,
  ignoreTicks: number = IGNORE_ENEMIES_TICKS,
): void {
  h.spot = spot
  h.ignoreUntil = tick + ignoreTicks
  h.until = tick + Math.round(rng.range(HIDE_HOLD_MIN_S, HIDE_HOLD_MAX_S) * TICK_RATE)
}

/** Per tick while hiding: distance to the spot decides crouching and arrival. Returns whether the bot is at the spot. */
export function hideTick(h: HideMem, pos: Vec3): { atSpot: boolean; crouch: boolean } {
  if (!h.spot) return { atSpot: false, crouch: false }
  const d = Math.hypot(h.spot[0] - pos[0], h.spot[1] - pos[1], h.spot[2] - pos[2])
  const atSpot = d < AT_SPOT_DIST
  if (atSpot) h.ignoreUntil = 0
  return { atSpot, crouch: d < CROUCH_SPOT_DIST }
}

/** The Hide state is over (duration out, or the bot died). */
export function endHide(h: HideMem): void {
  h.spot = null
  h.until = 0
}
