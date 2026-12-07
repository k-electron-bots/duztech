/**
 * Team map sense, ported from the reference bot [R]. Each team keeps, per nav area, when a teammate last "cleared" it:
 * a bot clears the area it enters (cs_bot_update.cpp: "assume that we clear an area of enemies when we enter it").
 * Hunting (states/cs_bot_hunt.cpp:171-211) first picks the area of size 150 or more whose cleared time is oldest, but a
 * second unguarded loop there overwrites the pick with RANDOM_LONG(0, areaCount - 1), so the reference hunts at RANDOM:
 * the stalest-first intent is in its source, its behavior is not. The binary is the oracle, so our pick is the uniform
 * draw too [R binary] (1.145; the earlier stalest-first deviation measured faster finds but loses to the 1:1 rule).
 * The stamps are still kept, as the source keeps them; they just do not steer the pick. Our nodes stand for the
 * reference's areas, and each area is stood for by the nearest node (navcomp.areaNodes, [U mapping]): the draw is over all
 * 131 areas as the source's loop is (row 1.223). A bot's own node is not excluded: the source re-picks next
 * update when the pick is where it stands, our follower completes instantly and re-picks next tick. A failed path is
 * dropped and re-picked, as ComputePath failure re-picks in the source. Where a node is checked is sampled every
 * 0.1 s, the source bot think interval [R].
 */
import type { Game, TeamId } from './game'
import type { EdgeExtra } from './nav'
import { type NavGraph, navFor } from './nav'
import { areaNodes } from './navcomp'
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
 * The hunt target: a uniform draw over ALL .nav areas, 131 on aim_duztec (cs_bot_hunt.cpp:168-218: the unguarded
 * RANDOM_LONG(0, areaCount - 1) walk over TheNavAreaList overwrites the stalest-first pick, no size filter). Each area is
 * stood for by the sim node nearest its centre [U mapping] (navcomp.areaNodes). The draw is over areas, not waypoints, so
 * the share of goals in the other .nav component is the areas' (about 50%), not the waypoint split's (38% / 62%).
 */
export function huntTarget(g: NavGraph, rng: Rng): number {
  const an = areaNodes(g)
  if (!an.node.length) return -1
  return an.node[Math.floor(rng.next() * an.node.length)] as number
}
