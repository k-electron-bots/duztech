import { huntTarget } from './botcleared'
import { agentStep, type FloorProbe, type NavAgent, newAgent } from './botnav'
import type { GameMap } from './maps/arena'
import type { PlayerMove, UserCmd } from './movement'
import { type EdgeExtra, floorProbe, type NavGraph, type NavNode, navFor } from './nav'
import type { Rng } from './rng'

/** Spacing of roam waypoints: one per cell, so a bot's tour covers the arena instead of one corridor. */
export const ROAM_CELL = 192
/** Hunting this long drops the bot to Idle in the source, which in the arena lands back on a fresh
 * hunt pick: the target is dropped and re-drawn, and the timer restarts (cs_bot_hunt.cpp:49-58). [R] */
export const HUNT_GIVE_UP_TICKS = 30 * 100
export interface RoamPlan {
  /** Node ids a bot may pick as a roam target: safe footing, spread over the arena. */
  waypoints: number[]
}

const plans = new WeakMap<NavGraph, RoamPlan>()

/** Waypoints: no node touching a risky (lip) edge, one per ROAM_CELL cell. */
export function roamPlan(g: NavGraph): RoamPlan {
  const hit = plans.get(g)
  if (hit) return hit
  const risky = new Set<number>()
  for (const n of g.nodes)
    for (const e of n.edges)
      if (e.risky) {
        risky.add(n.id)
        risky.add(e.to)
      }
  const cells = new Map<string, number>()
  for (const n of g.nodes as NavNode[]) {
    if (risky.has(n.id)) continue
    const k = `${Math.floor(n.pos[0] / ROAM_CELL)},${Math.floor(n.pos[1] / ROAM_CELL)},${Math.round(n.pos[2] / 64)}`
    if (!cells.has(k)) cells.set(k, n.id)
  }
  const plan = { waypoints: [...cells.values()].sort((a, b) => a - b) }
  plans.set(g, plan)
  return plan
}

export interface RoamMem {
  agent: NavAgent | null
  target: number
  /** Tick each waypoint was last reached or aborted (only those two are recorded), for the "go somewhere new" bias. */
  seen: Map<number, number>
  probe: FloorProbe
  lastFrom: number
  /** True while the bot is under fire: its follower does not start a jump edge run. [U] */
  hold: boolean
  /** Tick the current hunt episode began, -1 when not hunting. [R] cs_bot_hunt.cpp:49-58. */
  huntSince: number
}

export function newRoam(map: GameMap): RoamMem {
  return {
    agent: null,
    target: -1,
    seen: new Map(),
    probe: floorProbe(map),
    lastFrom: -1,
    hold: false,
    huntSince: -1,
  }
}

/**
 * Pick the next waypoint: a weighted draw that prefers places not visited lately and a medium walk
 * (a tour across the arena, not a shuffle next to the current spot).
 */
export function pickWaypoint(
  g: NavGraph,
  plan: RoamPlan,
  from: number,
  mem: RoamMem,
  tick: number,
  rng: Rng,
  extra?: EdgeExtra,
): number {
  const cost = g.costsFrom(from, extra)
  let total = 0
  const w: [number, number][] = []
  for (const id of plan.waypoints) {
    const c = cost[id] as number
    if (!Number.isFinite(c) || c < 250) continue
    const age = tick - (mem.seen.get(id) ?? -100000)
    const fresh = Math.min(1, age / 3600) // fully "new" after a minute at 60 Hz
    const near = 1 / (1 + c / 1500)
    const weight = 0.01 + fresh * near
    w.push([id, weight])
    total += weight
  }
  if (!w.length) return -1
  let r = rng.next() * total
  for (const [id, wt] of w) {
    r -= wt
    if (r <= 0) return id
  }
  return (w[w.length - 1] as [number, number])[0]
}

/** One tick of roaming: returns the movement command, or null when the nav graph has no route. */
export function roamStep(
  map: GameMap,
  m: PlayerMove,
  mem: RoamMem,
  tick: number,
  rng: Rng,
  goalNode = -1,
  extra?: EdgeExtra,
  cleared?: Int32Array,
): UserCmd | null {
  const g = navFor(map)
  const plan = roamPlan(g)
  // m_lastKnownArea follows the area the bot stands in and is kept while it is off the graph (cs_bot_update.cpp:296).
  const here = g.nearest(m.pos, 96)
  if (here >= 0) mem.lastFrom = here
  // The give-up timer only runs while hunting (roaming with no goal): a chase, heard clue, pickup or
  // camp walk is its own state in the source and resets it (cs_bot_hunt.cpp:49-58).
  if (goalNode >= 0) mem.huntSince = -1
  else {
    if (mem.huntSince < 0) mem.huntSince = tick
    // Strict: the source gives up only past 30.0 s (cs_bot_hunt.cpp:53, gpGlobals->time - stamp > 30.0f),
    // so a hunt exactly 3000 ticks old keeps going.
    if (tick - mem.huntSince > HUNT_GIVE_UP_TICKS) {
      mem.huntSince = tick
      mem.agent = null
      mem.target = -1
    }
  }
  // A jump edge in flight is never restarted: a goal that moves (a heard clue) would reset the follower mid-air and drop
  // the bot off the lip (seeds 2, 10 and 11 of the in-world test). The new goal is taken up once it lands.
  const midJump = mem.agent !== null && mem.agent.f.jt >= 0
  // A goal that moves a little (a seen enemy) does not restart the route every tick.
  const moved =
    !midJump &&
    goalNode >= 0 &&
    mem.target >= 0 &&
    Math.hypot(
      (g.nodes[goalNode] as NavNode).pos[0] - (g.nodes[mem.target] as NavNode).pos[0],
      (g.nodes[goalNode] as NavNode).pos[1] - (g.nodes[mem.target] as NavNode).pos[1],
    ) > 96
  if (!midJump && goalNode >= 0 && mem.target !== goalNode && (mem.target < 0 || moved)) {
    mem.target = goalNode
    mem.agent = newAgent(g, m, goalNode, extra, mem.lastFrom)
  }
  if (!mem.agent || mem.agent.goal !== mem.target) {
    const from = here >= 0 ? here : mem.lastFrom
    if (from < 0) return null
    const t = cleared ? huntTarget(g, rng) : pickWaypoint(g, plan, from, mem, tick, rng, extra)
    if (t < 0) return null
    mem.target = t
    mem.agent = newAgent(g, m, t, extra, mem.lastFrom)
  }
  mem.agent.f.hold = mem.hold
  const o = agentStep(g, mem.agent, m, mem.probe)
  if (o.done) {
    mem.seen.set(mem.target, tick)
    mem.agent = null
    mem.target = -1
  } else if (mem.agent && !mem.agent.ok) {
    // No route from here (stuck outside the graph): try another target next tick.
    mem.seen.set(mem.target, tick)
    mem.agent = null
    mem.target = -1
  }
  return o.cmd
}
