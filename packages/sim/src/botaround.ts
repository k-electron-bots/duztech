/**
 * Looking around, so that a view cone does not make a bot blind to everything but its heading. The reference
 * (cs_bot_vision.cpp UpdateLookAround) does three things a moving bot needs [R]:
 *  1. a high-priority enemy noise (gunfire) within 1000u, 3D, with a clear line to it and heard within 0.5 s, turns the
 *     view toward it, then looking around is inhibited for 2 to 4 s (while attacking it must also be 100u closer than the
 *     current enemy);
 *  2. just after losing sight of an enemy (0.25 s) the view turns to where he was;
 *  3. it glances at "encounter spots" along its route, after a pause of (1 - skill)^4 x rand(10, 30) s.
 * The reference reads encounter spots from the nav file's hiding spot data, which the arena does not have, so a glance
 * here goes to a random node 300 to 1500u away with a clear line of sight [U].  Glances are at least 0.5 s apart [U], and
 * the last-enemy look holds 2 to 3 s after arrival and a noise look 0.25 s [R]; a glance holds nothing [U].
 */
import type { ChaseMem } from './botchase'
import type { Clue } from './botsense'
import { TICK_RATE } from './constants'
import type { LookMem } from './botlook'
import { setLook } from './botlook'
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
/**
 * A noise this fresh turns the view (ticks, 0.25 s). [U] The reference uses 0.5 s (cs_bot_listen.cpp), reacts only to
 * PRIORITY_HIGH noise (gunfire, not footsteps), needs a clear line to the noise, and measures range in 3D. Ours takes any
 * noise in the sense layer, 2D range, no line check: not ported.
 */
export const NOISE_FRESH = Math.round(0.25 * TICK_RATE)
export const LAST_ENEMY_FRESH = Math.round(0.25 * TICK_RATE)
/** A noise look holds the view 0.25 s after arrival (recentThreatTime). [R] */
export const NOISE_HOLD = Math.round(0.25 * TICK_RATE)
export const LOOK_BUDGET = 3 * TICK_RATE
export const GLANCE_MIN_DIST = 300
export const GLANCE_MAX_DIST = 1500
export const GLANCE_TRIES = 8

/** Pause between glances: (1 - skill)^4 x rand(10, 30) s, never under GLANCE_MIN. */
export function glanceGap(skill: number, rng: Rng): number {
  const asleep = (1 - skill) ** 4
  return Math.max(GLANCE_MIN, Math.round(asleep * rng.range(10, 30) * TICK_RATE))
}

export interface AroundCtx {
  tick: number
  eye: Vec3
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
  if (
    heard &&
    ctx.tick - heard.tick <= NOISE_FRESH &&
    Math.hypot(heard.pos[0] - eye[0], heard.pos[1] - eye[1]) < NOISE_LOOK_RANGE
  ) {
    setLook(look, heard.pos, ctx.tick + LOOK_BUDGET, NOISE_HOLD)
    a.inhibitUntil = ctx.tick + Math.round(rng.range(2, 4) * TICK_RATE)
    return
  }
  const c = ctx.chase
  if (!look.spot && c.pos && ctx.tick - c.seenAt <= LAST_ENEMY_FRESH) {
    setLook(look, c.pos, ctx.tick + LOOK_BUDGET, Math.round(rng.range(2, 3) * TICK_RATE))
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
    setLook(look, spot, ctx.tick + LOOK_BUDGET)
    a.nextGlance = ctx.tick + glanceGap(ctx.skill, rng)
    return
  }
  a.nextGlance = ctx.tick + GLANCE_MIN
}
