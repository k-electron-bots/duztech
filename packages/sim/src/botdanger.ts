import { TICK_RATE } from './constants'
import type { Game, TeamId } from './game'
import { type EdgeExtra, type NavGraph, navFor } from './nav'
import type { Vec3 } from './vec'

/**
 * The danger layer: each team remembers where its own players died. Routes of that team's bots cost more through the
 * area, so they go round it when a way round exists. The cost shape follows the reference bot's SAFEST route type
 * [R] (relayed from a judge pass, unverified): length x (1 - 0.95 x aggression) x 100 x area danger, added to the
 * length. The constants below (radius, rise, half-life) are our choices [U], not measured numbers.
 *
 * A bot learns where a teammate died, never where an enemy stands: it is the place of a kill message, not a position
 * feed, so it adds no sight or sound knowledge.
 */
/** Nodes within this distance (u) of a death get danger, falling off linearly to 0 at the edge. [U] */
export const DANGER_RADIUS = 300
/** Danger a death adds at its own spot (the map caps at 1). [U] */
export const DANGER_RISE = 0.5
/** Danger halves every this many seconds. [U] */
export const DANGER_HALF_LIFE_SECONDS = 30
/** Only nodes within this height (u) of the death are raised: another floor is not the same place. [U] */
export const DANGER_FLOOR_DZ = 48

export interface DangerMap {
  /** Danger per nav node, 0 to 1. */
  v: Float32Array
  /** Tick the values were last decayed to. */
  at: number
}

export const newDangerMap = (nodes: number): DangerMap => ({ v: new Float32Array(nodes), at: 0 })

/** Decay the map to `tick`. Lazy: under a second of elapsed time does nothing and keeps the old stamp. */
export function decayTo(dm: DangerMap, tick: number): void {
  const elapsed = tick - dm.at
  if (elapsed < TICK_RATE) return
  const f = 0.5 ** (elapsed / (DANGER_HALF_LIFE_SECONDS * TICK_RATE))
  for (let i = 0; i < dm.v.length; i++) dm.v[i] = (dm.v[i] as number) * f
  dm.at = tick
}

export const areaDanger = (dm: DangerMap, node: number): number => dm.v[node] ?? 0

/** A death at `pos` raises the nodes around it. */
export function addDeath(dm: DangerMap, g: NavGraph, pos: Vec3, tick: number): void {
  decayTo(dm, tick)
  for (const n of g.nodes) {
    if (Math.abs(n.pos[2] - pos[2]) > DANGER_FLOOR_DZ) continue
    const d = Math.hypot(n.pos[0] - pos[0], n.pos[1] - pos[1])
    if (d >= DANGER_RADIUS) continue
    dm.v[n.id] = Math.min(1, (dm.v[n.id] as number) + DANGER_RISE * (1 - d / DANGER_RADIUS))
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
  const k = (1 - 0.95 * aggression) * 100
  return (u, v) => {
    const dv = dm.v[v] as number
    if (dv <= 0) return 0
    const a = g.nodes[u]?.pos as Vec3
    const b = g.nodes[v]?.pos as Vec3
    return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) * k * dv
  }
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
