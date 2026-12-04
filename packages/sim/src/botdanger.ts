import { TICK_RATE } from './constants'
import type { Game, TeamId } from './game'
import { type EdgeExtra, type NavGraph, type NavNode, navFor } from './nav'
import type { Vec3 } from './vec'

/**
 * The danger layer, ported from the reference nav-area and bot code [R] (source-read; see spec 004 slice 4c and fidelity
 * row 1.146). Each team keeps a danger value per nav node:
 * - a bot's death raises it (CCSBot::Killed: amount 1.0, radius 500u): the death area gets the full amount and each
 *   area reached through it within the radius gets amount x distance / radius, where the distance is from the death
 *   spot (so a farther area gets more: odd, but ported as it is). There is no cap;
 * - it decays linearly, 1 per 120 s, never below 0 (DecayDanger);
 * - a route costs, per edge, length x (1 - 0.95 x aggression) x 100 x danger of the area entered (the SAFEST route cost).
 * Deviations: our nav nodes stand for the reference areas, and an area more than 48u above or below the death gets
 * none (our own floor filter [U]; the search still goes through it). The reference raises danger only when a bot dies;
 * so does this (a human death does not).
 *
 * A bot learns where a teammate died, never where an enemy stands now: it is the place of a kill, not a position feed,
 * so it adds no sight or sound knowledge.
 */
/** Areas within this distance (u) of a death are reached by the search. */
export const DANGER_RADIUS = 500
/** Danger the death area gets (the neighbours get this x distance / radius). */
export const DANGER_RISE = 1
/** Linear decay per second. */
export const DANGER_DECAY_PER_SECOND = 1 / 120
/** Only nodes within this height (u) of the death receive danger: another floor is not the same place. [U] */
export const DANGER_FLOOR_DZ = 48

export interface DangerMap {
  /** Danger per nav node, 0 and up. */
  v: Float32Array
  /** Tick the values were last decayed to. */
  at: number
  /** The edge cost for one aggression, reused by every bot of the team (it reads the live values, so decay and deaths show). */
  cache?: { aggression: number; fn: EdgeExtra }
}

export const newDangerMap = (nodes: number): DangerMap => ({ v: new Float32Array(nodes), at: 0 })

/** Decay the map to `tick`. Lazy: under a second of elapsed time does nothing and keeps the old stamp. */
export function decayTo(dm: DangerMap, tick: number): void {
  const elapsed = tick - dm.at
  if (elapsed < TICK_RATE) return
  const drop = (DANGER_DECAY_PER_SECOND * elapsed) / TICK_RATE
  for (let i = 0; i < dm.v.length; i++) dm.v[i] = Math.max(0, (dm.v[i] as number) - drop)
  dm.at = tick
}

export const areaDanger = (dm: DangerMap, node: number): number => dm.v[node] ?? 0

/** A bot death at `pos` raises the node it stood at and the nodes reached through it within the radius. */
export function addDeath(dm: DangerMap, g: NavGraph, pos: Vec3, tick: number): void {
  decayTo(dm, tick)
  const start = g.nearest(pos)
  if (start < 0) return
  const seen = new Set<number>([start])
  const queue = [start]
  dm.v[start] = (dm.v[start] as number) + DANGER_RISE
  for (let qi = 0; qi < queue.length; qi++) {
    const u = g.nodes[queue[qi] as number] as NavNode
    for (const e of u.edges) {
      if (seen.has(e.to)) continue
      const n = g.nodes[e.to] as NavNode
      const d = Math.hypot(n.pos[0] - pos[0], n.pos[1] - pos[1], n.pos[2] - pos[2])
      if (d > DANGER_RADIUS) continue
      seen.add(e.to)
      queue.push(e.to)
      if (Math.abs(n.pos[2] - pos[2]) > DANGER_FLOOR_DZ) continue
      dm.v[e.to] = (dm.v[e.to] as number) + (DANGER_RISE * d) / DANGER_RADIUS
    }
  }
}

/** Extra route cost for one team's bots: edge length x (1 - 0.95 aggression) x 100 x danger at the edge's far node. */
export function dangerCost(
  dm: DangerMap,
  g: NavGraph,
  aggression: number,
  tick: number,
): EdgeExtra {
  decayTo(dm, tick)
  if (dm.cache && dm.cache.aggression === aggression) return dm.cache.fn
  const k = (1 - 0.95 * aggression) * 100
  const fn: EdgeExtra = (u, v) => {
    const dv = dm.v[v] as number
    if (dv <= 0) return 0
    const a = g.nodes[u]?.pos as Vec3
    const b = g.nodes[v]?.pos as Vec3
    return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) * k * dv
  }
  dm.cache = { aggression, fn }
  return fn
}

const maps = new WeakMap<Game, Partial<Record<TeamId, DangerMap>>>()
/** The danger map of one team in one game. */
export function dangerFor(game: Game, team: TeamId): DangerMap {
  let m = maps.get(game)
  if (!m) {
    m = {}
    maps.set(game, m)
  }
  let dm = m[team]
  if (!dm) {
    dm = newDangerMap(navFor(game.map).nodes.length)
    m[team] = dm
  }
  return dm
}
