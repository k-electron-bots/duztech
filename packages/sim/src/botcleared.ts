/**
 * Team map sense, ported from the reference bot [R]. Each team keeps, per nav area, when a teammate last "cleared" it:
 * a bot clears the area it enters (cs_bot_update.cpp: "assume that we clear an area of enemies when we enter it").
 * Hunting (states/cs_bot_hunt.cpp:171-211) first picks the area of size 150 or more whose cleared time is oldest, but a
 * second unguarded loop there overwrites the pick with RANDOM_LONG(0, areaCount - 1), so the reference hunts at RANDOM:
 * the stalest-first intent is in its source, its behavior is not. The binary is the oracle, so our pick is the uniform
 * draw too over the 131 areas [R binary] (1.145; the earlier stalest-first deviation measured faster finds but loses to the 1:1 rule).
 * The stamps are still kept, as the source keeps them; they just do not steer the pick. Our nodes stand for the
 * reference's areas, and our waypoints (spread, safe footing) for its areas [U mapping]: the source's random loop
 * draws uniformly over every area (1.223: the earlier waypoint-uniform draw favoured large areas, 62.0% cross-component for a T bot
 * against 64/131 = 48.9%), so ours draws over the areas and walks to the node nearest each centre. A bot's own node is not excluded: the source re-picks next
 * update when the pick is where it stands, our follower completes instantly and re-picks next tick. A failed path is
 * dropped and re-picked, as ComputePath failure re-picks in the source. Where a node is checked is sampled every
 * 0.1 s, the source bot think interval [R].
 */
import type { Game, TeamId } from './game'
import { type NavGraph, navFor } from './nav'
import { areaGoalNodes } from './navcomp'
import type { EdgeExtra } from './nav'
import type { Rng } from './rng'
import type { Vec3 } from './vec'

/** How often (ticks) a bot checks which node it stands in. [U] */
export const CLEAR_SAMPLE_TICKS = 10

const maps = new WeakMap<Game, Partial<Record<TeamId, Int32Array>>>()
/** Tick each node was last cleared by this team (-1 never). */
export function clearedFor(game: Game, team: TeamId): Int32Array {
  let m = maps.get(game)
  if (!m) {
    m = {}
    maps.set(game, m)
  }
  let c = m[team]
  if (!c) {
    c = new Int32Array(navFor(game.map).nodes.length).fill(-1)
    m[team] = c
  }
  return c
}

/** Stamp the node under `pos` when the bot has just entered a new one. `last.node` is the bot's previous node. */
export function noteEntered(
  g: NavGraph,
  cleared: Int32Array,
  last: { node: number },
  pos: Vec3,
  tick: number,
): void {
  const here = g.nearest(pos, 96)
  if (here < 0 || here === last.node) return
  last.node = here
  cleared[here] = tick
}

/**
 * The hunt target: a uniform draw over the oracle's .nav areas (cs_bot_hunt.cpp:197-211, RANDOM_LONG(0, areaCount - 1) over the whole
 * TheNavAreaList, 131 areas), mapped to the node nearest the area's centre (row 1.223). Large areas are not drawn more often. An
 * area with no node in its component is re-drawn from the next area index [U]. -1 when there are no nodes.
 */
export function huntTarget(g: NavGraph, rng: Rng): number {
  const goals = areaGoalNodes(g)
  const n = goals.length
  if (!n) return -1
  const k = Math.floor(rng.next() * n)
  for (let i = 0; i < n; i++) {
    const t = goals[(k + i) % n] as number
    if (t >= 0) return t
  }
  return -1
}
