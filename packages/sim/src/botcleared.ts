/**
 * Team map sense, ported from the reference bot [R]. Each team keeps, per nav area, when a teammate last "cleared" it:
 * a bot clears the area it enters (cs_bot_update.cpp: "assume that we clear an area of enemies when we enter it").
 * Hunting (states/cs_bot_hunt.cpp) first picks the area of size 150 or more whose cleared time is oldest, but a second
 * unguarded loop there overwrites it with a random area, so the reference hunts at random. Picking the stalest area is our
 * deliberate choice [U] (intent [R], behavior [U]); it paths to it, and
 * picks again on reaching it or when the path fails. Because the stamps are shared, a team spreads out over the places
 * nobody has been to lately. Our nodes stand for the reference's areas, and our waypoints (spread, safe footing) for its
 * areas of size 150 or more [U]. A pick among equally old nodes is a random draw [U] (the source takes the first in its
 * list, which would send a whole fresh team to one spot). Where a node is checked is sampled every 0.1 s, the source bot think interval [R].
 */
import type { Game, TeamId } from './game'
import { type NavGraph, navFor } from './nav'
import type { RoamPlan } from './botroam'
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

/** The reachable waypoint cleared longest ago (not the bot's own node); equally old ones are drawn at random. -1 when none. */
export function oldestWaypoint(
  g: NavGraph,
  plan: RoamPlan,
  from: number,
  cleared: Int32Array,
  tick: number,
  rng: Rng,
  extra?: EdgeExtra,
): number {
  const cost = g.costsFrom(from, extra)
  let oldest = Number.NEGATIVE_INFINITY
  let tied: number[] = []
  for (const id of plan.waypoints) {
    if (id === from || !Number.isFinite(cost[id] as number)) continue
    const age = tick - (cleared[id] as number)
    if (age > oldest) {
      oldest = age
      tied = [id]
    } else if (age === oldest) tied.push(id)
  }
  if (!tied.length) return -1
  return tied[Math.floor(rng.next() * tied.length)] as number
}

/** Red stub: the old stalest-first pick under the new name, so the new tests fail on behavior, not on a
 * missing API. Behaviour-identical to the old roam pick (own node excluded, unreachable skipped, ties
 * drawn at random). The real port (uniform draw, cs_bot_hunt.cpp:197-211) lands in the fix commit. */
export function huntTarget(
  plan: RoamPlan,
  rng: Rng,
  cleared?: Int32Array,
  g?: NavGraph,
  from?: number,
  tick?: number,
  extra?: EdgeExtra,
): number {
  if (!plan.waypoints.length) return -1
  if (cleared && g && from !== undefined && tick !== undefined)
    return oldestWaypoint(g, plan, from, cleared, tick, rng, extra)
  return plan.waypoints[0] as number
}
