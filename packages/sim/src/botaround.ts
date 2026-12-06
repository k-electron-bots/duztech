/**
 * Looking around, so that a view cone does not make a bot blind to everything but its heading. The reference
 * (cs_bot_vision.cpp UpdateLookAround) does three things a moving bot needs [R]:
 *  1. a high-priority enemy noise (gunfire) within 1000u, 3D, with a clear line to it and heard within 0.5 s, turns the
 *     view toward it, then looking around is inhibited for 2 to 4 s (while attacking it must also be 100u closer than the
 *     current enemy);
 *  2. just after losing sight of an enemy (0.25 s) the view turns to where he was;
 *  3. it glances at "encounter spots" along its route, after a pause of (1 - skill)^4 x rand(10, 30) s.
 * The reference reads encounter spots from the nav file's hiding spot data (the arena's list is now loaded, but the encounter-spot
 * glance does not read it yet, row 1.192), so a glance
 * here goes to a random node 300 to 1500u away with a clear line of sight [U].  Glances are at least 0.5 s apart [U], and
 * the last-enemy look holds 2 to 3 s after arrival and a noise look 0.25 s [R]; a glance holds nothing [U].
 * Looks carry the source's priorities (bot_util.h:37-40): noise HIGH (:421), last-enemy MEDIUM (:439), glance LOW.
 * The last-enemy look is skipped only while a medium-or-higher look holds and takes over a glance (:429), and a
 * glance arrives within 10 degrees, not the 5 degree default (:580). [R]
 */
import type { ChaseMem } from './botchase'
import type { Clue } from './botsense'
import { TICK_RATE } from './constants'
import type { LookMem } from './botlook'
import { LOOK_PRI_HIGH, LOOK_PRI_LOW, LOOK_PRI_MED, setLook } from './botlook'
import type { NavGraph } from './nav'
import type { Rng } from './rng'
import type { Vec3 } from './vec'

/** Shortest gap between glances, and a new bot's wait before its first one: a short time to look where it is going. [U] */
export const GLANCE_MIN = Math.round(0.5 * TICK_RATE)

export interface AroundMem {
  /** No look-around before this tick (inhibited after a noise look). */
  inhibitUntil: number
  /** Next glance not before this tick. */
  nextGlance: number
}
export const newAround = (tick = 0): AroundMem => ({
  inhibitUntil: -1,
  nextGlance: tick + GLANCE_MIN,
})

export const NOISE_LOOK_RANGE = 1000
/** Only enemy gunfire (PRIORITY_HIGH) turns the view (CanHearNearbyEnemyGunfire). [R] */
export const NOISE_GUNFIRE_PRIORITY = 2
/** The look and the line check aim at the noise + HalfHumanHeight (nav.h:38). [R] */
export const NOISE_SPOT_Z = 36
/**
 * A noise this fresh turns the view (ticks, 0.5 s; the source forgets a noise strictly older than 0.5 s here).
 * [R] cs_bot_listen.cpp:107-108, cs_bot_vision.cpp:413-424. The replica's sense layer keeps a clue 3 s; the look gates
 * on this freshness window. Only PRIORITY_HIGH noise (gunfire) in 3D range with a clear line counts.
 */
export const NOISE_FRESH = Math.round(0.5 * TICK_RATE)
/** While attacking, gunfire turns the view only this much closer than the current enemy (cs_bot_listen.cpp:120-129). [R] */
export const NOISE_MUCH_CLOSER = 100
export const LAST_ENEMY_FRESH = Math.round(0.25 * TICK_RATE)
/** A noise look holds the view 0.25 s after arrival (recentThreatTime). [R] */
export const NOISE_HOLD = Math.round(0.25 * TICK_RATE)
export const LOOK_BUDGET = 3 * TICK_RATE
export const GLANCE_MIN_DIST = 300
export const GLANCE_MAX_DIST = 1500
export const GLANCE_TRIES = 8
/** The encounter-spot glance arrives within 10 degrees, not the 5 degree default (cs_bot_vision.cpp:580). [R] */
export const GLANCE_TOLERANCE = 10

/** Pause between glances: (1 - skill)^4 x rand(10, 30) s, never under GLANCE_MIN. */
export function glanceGap(skill: number, rng: Rng): number {
  const asleep = (1 - skill) ** 4
  return Math.max(GLANCE_MIN, Math.round(asleep * rng.range(10, 30) * TICK_RATE))
}

export interface AroundCtx {
  tick: number
  eye: Vec3
  /** The bot's feet (the source measures the noise range from pev->origin, 3D). */
  pos: Vec3
  /** In a fight (the source's IsAttacking), with the live feet of the enemy being fought, when there is one. */
  attacking: boolean
  enemy: Vec3 | null
  skill: number
  heard: Clue | null
  /** Where this bot last saw an enemy, and when. */
  chase: ChaseMem
  graph: NavGraph
  /** True when the line from the eye to a point is clear. */
  clear: (to: Vec3) => boolean
}

/** One tick of looking around, for a bot with no enemy in view. Sets a look when one is due. */
export function lookAround(a: AroundMem, look: LookMem, ctx: AroundCtx, rng: Rng): void {
  if (ctx.tick < a.inhibitUntil) return
  const { heard, eye } = ctx
  if (heard && ctx.tick - heard.tick <= NOISE_FRESH && heard.priority >= NOISE_GUNFIRE_PRIORITY) {
    const spot: Vec3 = [heard.pos[0], heard.pos[1], heard.pos[2] + NOISE_SPOT_Z]
    const d = Math.hypot(
      heard.pos[0] - ctx.pos[0],
      heard.pos[1] - ctx.pos[1],
      heard.pos[2] - ctx.pos[2],
    )
    // While attacking with a live enemy, gunfire is only threatening 100u closer than that enemy:
    // gunfireDistSq > enemyDistSq - 100^2 returns false (cs_bot_listen.cpp:121-129).
    const closer =
      ctx.attacking && ctx.enemy
        ? d * d <=
          (ctx.enemy[0] - ctx.pos[0]) ** 2 +
            (ctx.enemy[1] - ctx.pos[1]) ** 2 +
            (ctx.enemy[2] - ctx.pos[2]) ** 2 -
            NOISE_MUCH_CLOSER * NOISE_MUCH_CLOSER
        : true
    if (d <= NOISE_LOOK_RANGE && closer && ctx.clear(spot)) {
      setLook(look, spot, ctx.tick + LOOK_BUDGET, NOISE_HOLD, LOOK_PRI_HIGH)
      a.inhibitUntil = ctx.tick + Math.round(rng.range(2, 4) * TICK_RATE)
      return
    }
  }
  // Skipped only while a medium-or-higher look holds (a noise look, or a last-enemy look already set):
  // it takes over a low-priority glance (cs_bot_vision.cpp:429 IsLookingAtSpot(PRIORITY_MEDIUM)).
  const c = ctx.chase
  if ((!look.spot || look.pri < LOOK_PRI_MED) && c.pos && ctx.tick - c.seenAt <= LAST_ENEMY_FRESH) {
    setLook(
      look,
      c.pos,
      ctx.tick + LOOK_BUDGET,
      Math.round(rng.range(2, 3) * TICK_RATE),
      LOOK_PRI_MED,
    )
    return
  }
  if (look.spot || look.ret || ctx.tick < a.nextGlance) return
  const nodes = ctx.graph.nodes
  for (let i = 0; i < GLANCE_TRIES; i++) {
    const n = nodes[Math.floor(rng.next() * nodes.length)]
    if (!n) continue
    const d = Math.hypot(n.pos[0] - eye[0], n.pos[1] - eye[1])
    if (d < GLANCE_MIN_DIST || d > GLANCE_MAX_DIST || Math.abs(n.pos[2] + 56 - eye[2]) > 100)
      continue
    const spot: Vec3 = [n.pos[0], n.pos[1], n.pos[2] + 56]
    if (!ctx.clear(spot)) continue
    setLook(look, spot, ctx.tick + LOOK_BUDGET, 0, LOOK_PRI_LOW, GLANCE_TOLERANCE)
    a.nextGlance = ctx.tick + glanceGap(ctx.skill, rng)
    return
  }
  a.nextGlance = ctx.tick + GLANCE_MIN
}
