/**
 * What a bot has seen of other players recently (CSBot m_watchInfo, cs_bot_vision.cpp:735-760 stamps, :874-897 counts).
 * A player stamped within the last 3 s counts as a nearby enemy or friend, dead or not. [R] source-read.
 */
import { TICK_RATE } from './constants'

export interface Watch {
  seen: Map<number, { tick: number; isEnemy: boolean }>
}
export const newWatch = (): Watch => ({ seen: new Map() })

/** recentTime = 3.0 s. */
const RECENT_TICKS = 3 * TICK_RATE

export function noteSeen(w: Watch, id: number, isEnemy: boolean, tick: number): void {
  w.seen.set(id, { tick, isEnemy })
}

export function watchCounts(w: Watch, tick: number): { enemies: number; friends: number } {
  let enemies = 0
  let friends = 0
  for (const s of w.seen.values()) {
    if (tick - s.tick >= RECENT_TICKS) continue
    if (s.isEnemy) enemies++
    else friends++
  }
  return { enemies, friends }
}

/** CCSBot::IsOutnumbered (cs_bot.cpp:659-662). */
export const isOutnumbered = (c: { enemies: number; friends: number }): boolean =>
  c.friends < c.enemies - 1

/** CCSBot::OutnumberedCount (cs_bot.cpp:665-673). */
export const outnumberedCount = (c: { enemies: number; friends: number }): number =>
  isOutnumbered(c) ? c.enemies - 1 - c.friends : 0
