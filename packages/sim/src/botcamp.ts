import { TICK_RATE } from './constants'
import type { GameMap } from './maps/arena'
import type { NavGraph } from './nav'
import type { RoamPlan } from './botroam'
import type { Rng } from './rng'
import type { Vec3 } from './vec'

/**
 * Round-start safe time and camping. All numbers are our own tuning [U], shaped by the unverified [R] rows
 * in docs/specs/004-bot-navigation.md: 15 + 5 x aggression seconds of safe time, 10% of sniper carriers camp,
 * the hide spot is within 2000u, the hold lasts 10 to 30 s.
 */
export const SAFE_BASE_SECONDS = 15
export const AGGRESSION = 0.5
export const CAMP_CHANCE = 0.1
export const CAMP_RANGE = 2000
export const CAMP_HOLD_SECONDS: [number, number] = [10, 30]
const COVER_RAYS = 12
const COVER_LEN = 600

export const safeTimeTicks = (aggression = AGGRESSION): number =>
  Math.round((SAFE_BASE_SECONDS + 5 * aggression) * TICK_RATE)

/**
 * CCSBot::AdjustSafeTime (cs_bot.cpp:839-846) [R]: a bot that meets a threat while elapsed round time is still under its safe time
 * lowers the safe time to elapsed minus 2 s. It only ever lowers it. The safe time itself is set ONCE when the bot is created
 * (CCSBot::Initialize, cs_bot_init.cpp:167, 15 + 5 x aggression) and is not reset per round, so the window ratchets down across
 * rounds. Elapsed is `tick - freezeUntilTick`, negative during freeze (m_roundStartTimestamp = time + freezetime, cs_bot_manager.cpp:129).
 */
export const adjustSafeTicks = (safeTicks: number, elapsedTicks: number): number =>
  safeTicks > elapsedTicks ? elapsedTicks - 2 * TICK_RATE : safeTicks

/** Fraction of 12 horizontal sight lines of 600u from standing eye height that a wall blocks (1 = fully enclosed). */
export function coverScore(map: GameMap, pos: Vec3): number {
  const eye: Vec3 = [pos[0], pos[1], pos[2] + 56]
  let blocked = 0
  for (let i = 0; i < COVER_RAYS; i++) {
    const a = (i / COVER_RAYS) * Math.PI * 2
    const d: Vec3 = [Math.cos(a), Math.sin(a), 0]
    if (map.world.raycast(eye, d, COVER_LEN) < COVER_LEN) blocked++
  }
  return blocked / COVER_RAYS
}

/** A random covered roam waypoint within CAMP_RANGE route cost of `from`, or -1. */
export function campSpot(
  map: GameMap,
  g: NavGraph,
  plan: RoamPlan,
  from: number,
  rng: Rng,
): number {
  const cost = g.costsFrom(from)
  const ok = plan.waypoints.filter((id) => {
    const c = cost[id] as number
    return (
      Number.isFinite(c) &&
      c >= 150 &&
      c <= CAMP_RANGE &&
      coverScore(map, (g.nodes[id] as { pos: Vec3 }).pos) >= 0.5
    )
  })
  if (!ok.length) return -1
  return ok[Math.min(ok.length - 1, Math.floor(rng.next() * ok.length))] as number
}

export const campHoldTicks = (rng: Rng): number =>
  Math.round(rng.range(CAMP_HOLD_SECONDS[0], CAMP_HOLD_SECONDS[1]) * TICK_RATE)
