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
 * Ported from the update loop: with enemies no longer ignored (timer out, or arrival reset the disposition) a visible threat starts
 * Attack, which replaces the Hide state (cs_bot_update.cpp:355-405, OnExit cs_bot_hide.cpp:452); a knife bot that is hiding waits
 * until the threat is within 250 (:381-388). The Hide duration check waits for a reload to finish (cs_bot_hide.cpp:74-76).
 * Not ported from the Hide state (named gaps, rows 1.219 and 1.220): (1) the en-route occupied-spot re-pick, up to 3 retries then
 * Idle (cs_bot_hide.cpp:343-363) and the path-failure re-pick (:395+) are row 1.219; they are what bounds travel time in the source.
 * Row 1.220, the rest: (2) EquipPistol 5 s throttle (cs_bot_weapon.cpp:471-481); (3) EquipBestWeapon on arrival (hide.cpp:379);
 * (4) the arrival look-angle scan (hide.cpp:389-410); (5) the 50% hold-position roll with noise investigation (:43-57, :240-262);
 * (6) hurt-while-sitting Idle (:327-332). Trigger for 1.220: the stack gate misses and the state breakdown points at Hide.
 * Known gap (row 1.192): an empty list is the "no safe spots" branch.
 */
export const RETREAT_MAX_RANGE = 1000
/** HidingSpot flags (nav_area.h:151-153). */
export const SPOT_IN_COVER = 1
export const SPOT_GOOD_SNIPER = 2
export const SPOT_IDEAL_SNIPER = 4
/** Hide(spot) sets the state's search range to 750 (cs_bot_statemachine.cpp:187-198); Hide(area) takes the 750 default (cs_bot.h:341). */
export const HIDE_REPICK_RANGE = 750
/** Hide(area) with duration -1: "infinite" becomes RANDOM_FLOAT(30, 60) s on entry (cs_bot_hide.cpp:36-40). */
export const HIDE_OPEN_HOLD_MIN_S = 30
export const HIDE_OPEN_HOLD_MAX_S = 60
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
  /** Route progress (m_areaEnteredTimestamp, cs_bot_pathfind.cpp:1549): the nav node the bot is in and since when. */
  areaNode: number
  areaSince: number
}
export const newHide = (): HideMem => ({
  spot: null,
  until: 0,
  ignoreUntil: 0,
  areaNode: -1,
  areaSince: 0,
})

/** UpdatePathMovement gives up when no new nav area was entered for 5 s (giveUpDuration, cs_bot_pathfind.cpp:1549-1566). */
export const PATH_GIVE_UP_TICKS = 5 * TICK_RATE

/**
 * Route progress on the Hide trip: entering a new node restarts the clock; true once 5 s passed without one. A bot off the
 * graph (node < 0) neither progresses nor resets.
 */
export function hideStalled(h: HideMem, node: number, tick: number): boolean {
  if (node >= 0 && node !== h.areaNode) {
    h.areaNode = node
    h.areaSince = tick
    return false
  }
  return tick - h.areaSince > PATH_GIVE_UP_TICKS
}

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
  h.areaNode = -1
  h.areaSince = tick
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

/**
 * FindNearbyHidingSpot (nav_area.cpp:3239-3290, CollectHidingSpotsFunctor :3150-3232), flattened to the spot list: spots
 * beyond maxRange (strict >, 3D) or occupied (IsSpotOccupied, 75u) are dropped; a sniper collects IDEAL_SNIPER spots, then
 * GOOD_SNIPER, then falls through; everyone else collects IN_COVER spots. One is picked at random. Unlike the retreat search it
 * has no line-of-fire, enemy-sight or closest-to-enemy filter. Gap: the source walks nav areas by path distance from the start
 * area (SearchSurroundingAreas); this uses the straight 3D range only.
 */
export function findNearbyHidingSpot(
  spots: readonly Vec3[],
  flags: readonly number[],
  origin: Vec3,
  maxRange: number,
  occupied: (pos: Vec3) => boolean,
  isSniper: boolean,
  pick: (count: number) => number,
): Vec3 | null {
  const collect = (mask: number): Vec3[] => {
    const out: Vec3[] = []
    spots.forEach((s, i) => {
      if (!((flags[i] ?? SPOT_IN_COVER) & mask)) return
      if (Math.hypot(s[0] - origin[0], s[1] - origin[1], s[2] - origin[2]) > maxRange) return
      if (occupied(s)) return
      out.push(s)
    })
    return out
  }
  if (isSniper) {
    const ideal = collect(SPOT_IDEAL_SNIPER)
    if (ideal.length > 0) return ideal[pick(ideal.length)] as Vec3
    const good = collect(SPOT_GOOD_SNIPER)
    if (good.length > 0) return good[pick(good.length)] as Vec3
  }
  const cover = collect(SPOT_IN_COVER)
  return cover.length > 0 ? (cover[pick(cover.length)] as Vec3) : null
}
