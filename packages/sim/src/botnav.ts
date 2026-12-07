import { GRAVITY } from './constants'
import type { PlayerMove, UserCmd } from './movement'
import type { EdgeExtra, NavEdge, NavGraph, NavNode } from './nav'
import { nodeComponents } from './navcomp'
import type { Vec3 } from './vec'

const ARRIVE_XY = 14
/** A node counts as passed only when the bot is within this many u of the segment prev->tgt (a fight dodge far off the line is not path progress). [U] */
const PASS_CROSS_TRACK = 40
/** ...and at most this far beyond it along the segment. Measured over 8267 pass-bys (60 jam seeds, d1d4c30): p50 7.6 u, p99 134.7 u, max 580.1 u unbounded, so a 100 u cap. [U] */
const PASS_OVERSHOOT = 100
const ARRIVE_Z = 26
/** Jump edges were verified from the exact node on its own floor: launching from a slope 20u above it is a different, weaker jump. */
const LAUNCH_Z = 6
/** A jump edge is done only when the landing is near its target: jumpRobust keeps touchdowns within 44u XY / 20u z of it. */
const LAND_XY = 56
const LAND_Z = 32
const yawTo = (dx: number, dy: number) => (Math.atan2(dy, dx) * 180) / Math.PI

export interface FollowState {
  path: number[]
  /** Index in path of the node being walked toward. */
  i: number
  /** Ticks since the current jump edge started its run (summed dt per call), -1 when not jumping. */
  jt: number
  airborne: boolean
  /** Horizontal velocity at the previous jump tick, and whether a hit knocked the bot during this jump. */
  pv: [number, number]
  knocked: boolean
  /** True while the bot is under fire: a jump edge run is not started (a hit in flight drifts the bot off the lip). [U] */
  hold: boolean
  /** Ticks this edge's launch has been held; past HOLD_MAX the hold is ignored so sustained fire cannot pin a bot forever. */
  held: number
  /** Ticks since progress was last made (for replanning). */
  idle: number
  best: number
  /**
   * Ticks since the previous follow() call (1 when called every tick; 12 at Update cadence). Every counter below is in ticks: a call adds this,
   * it never adds 1, so a window means the same game time at any call rate. agentStep sets it from its tick stamp. [U]
   */
  dt: number
}

export const newFollow = (path: number[]): FollowState => ({
  path,
  i: 1,
  jt: -1,
  airborne: false,
  pv: [0, 0],
  knocked: false,
  hold: false,
  held: 0,
  idle: 0,
  best: Number.POSITIVE_INFINITY,
  dt: 1,
})

/** True when a counter that grew by `dt` to `v` passed a multiple of `every` (a stamp form of `v % every === 0` that survives dt > 1). */
export const crossed = (v: number, dt: number, every: number): boolean =>
  Math.floor(v / every) > Math.floor((v - dt) / every)

export function edgeBetween(g: NavGraph, a: number, b: number): NavEdge | undefined {
  return (g.nodes[a] as NavNode).edges.find((e) => e.to === b)
}

export interface FollowOut {
  cmd: UserCmd
  done: boolean
  /** True when the follower is lost (no progress) and the caller should replan from the current spot. */
  lost: boolean
}

/** True when there is floor under the point within 20u of the player's feet height (used as a ledge guard). */
export type FloorProbe = (x: number, y: number, z: number) => boolean

/**
 * Floor needed around a hop (u). Hits in flight push a hopping bot: two long-range hits drifted one 138u (in-world seed 1
 * of the danger-layer branch), so the ring is 180u, a step above that trace. [U]
 */
export const JUMP_FLOOR_RING = 180

/** Floor under every 30u step out to JUMP_FLOOR_RING in 8 directions (a gap inside the ring counts, not only a lip). */
export function floorRingClear(floor: FloorProbe, pos: Vec3): boolean {
  for (let k = 0; k < 8; k++) {
    const c = Math.cos((k * Math.PI) / 4)
    const s = Math.sin((k * Math.PI) / 4)
    for (let d = 30; d <= JUMP_FLOOR_RING; d += 30)
      if (!floor(pos[0] + c * d, pos[1] + s * d, pos[2])) return false
  }
  return true
}

/**
 * The snag hop on the way to a launch node, and the walked-edge unstick hop: only when really stuck (barely moving) and
 * with floor all round (floorRingClear), else the hop carries a bot off a lip (found when a heavy-rifle bot walked off the
 * z=224 plateau and fell out of the arena).
 */
export function hopSafe(m: PlayerMove, speed: number, probe?: FloorProbe): boolean {
  if (speed > 20) return false
  if (!probe) return true
  return floorRingClear(probe, m.pos)
}

/** Most ticks one jump edge launch is held for a hit (150 = 2.5 s). Then the bot launches under fire. [U] */
export const HOLD_MAX = 150

/** Horizontal speed (u/s) above which a jump edge run is not started. */
export const LAUNCH_SPEED = 12

/** A one-tick change in horizontal speed past this (u/s) is a hit knocking the bot, not the run (air accel adds at most about 33). [U] */
export const KNOCK_DV = 60

/** Margin past the target (u) the predicted landing may overshoot or drift before the follower corrects in the air. Small: a second hit in flight needs the floor behind the node. [U] */
export const AIR_OVERSHOOT = 3

/**
 * Air control for a jump edge in flight. Returns the forward and side commands (relative to the edge heading): the run
 * (1, 0) while the predicted landing at the target's height is within AIR_OVERSHOOT of it, otherwise brake along the
 * heading and counter-strafe across it.
 */
export function airCorrection(
  m: PlayerMove,
  tgt: Vec3,
  yaw: number,
): { forward: number; side: number } {
  const vz = m.vel[2]
  const disc = vz * vz - 1600 * (tgt[2] - m.pos[2])
  if (disc < 0) return { forward: 1, side: 0 }
  const T = (vz + Math.sqrt(disc)) / GRAVITY
  const r = (yaw * Math.PI) / 180
  const ux = Math.cos(r)
  const uy = Math.sin(r)
  const along = m.vel[0] * ux + m.vel[1] * uy
  const lateral = -m.vel[0] * uy + m.vel[1] * ux
  const dx = tgt[0] - m.pos[0]
  const dy = tgt[1] - m.pos[1]
  const remAlong = dx * ux + dy * uy
  const remLat = -dx * uy + dy * ux
  const overAlong = along * T - remAlong
  const overLat = lateral * T - remLat
  return {
    forward: overAlong > AIR_OVERSHOOT ? -1 : 1,
    side: Math.abs(overLat) > AIR_OVERSHOOT ? (overLat > 0 ? 1 : -1) : 0,
  }
}

/** Steer along a node path with real player controls. Pure given (state, move). */
export function follow(g: NavGraph, f: FollowState, m: PlayerMove, probe?: FloorProbe): FollowOut {
  const base: UserCmd = {
    forward: 0,
    side: 0,
    jump: false,
    duck: false,
    walk: false,
    yaw: m.yaw,
    pitch: 0,
  }
  if (f.i >= f.path.length) return { cmd: base, done: true, lost: false }
  const prev = g.nodes[f.path[f.i - 1] as number] as NavNode
  const tgt = g.nodes[f.path[f.i] as number] as NavNode
  const edge = edgeBetween(g, prev.id, tgt.id)
  const dx = tgt.pos[0] - m.pos[0]
  const dy = tgt.pos[1] - m.pos[1]
  const dz = tgt.pos[2] - m.pos[2]
  const d = Math.hypot(dx, dy)

  if (f.jt >= 0 && edge) {
    // Jump edge in progress: face the recorded heading, run, press jump at the recorded tick.
    // The run starts from a standstill. A hit between the settle check and the press (knockback) leaves speed the edge
    // was never built for: stand down and settle again instead of launching.
    if (f.jt === 0 && Math.hypot(m.vel[0], m.vel[1]) > LAUNCH_SPEED) {
      f.jt = -1
      return { cmd: { ...base, forward: 0 }, done: false, lost: false }
    }
    // jt is the ticks the run has been under way at the previous call; this call is dt ticks later (the first call after launch is 1 tick
    // in, so t = 0 at one call per tick, 11 at Update cadence).
    const t = f.jt + f.dt - 1
    const prevT = f.jt - 1
    f.jt += f.dt
    if (!m.onGround) f.airborne = true
    // A hit mid-run (flinch knockback) or an unseen bump leaves the bot with speed the edge never had. The recorded run
    // keeps pushing in the air, so it overshoots the far side. Predict where it comes down at the target's height and
    // brake or counter-strafe when that is past the target.
    const air = !m.onGround && t > edge.jumpAt
    if (t > 0 && Math.hypot(m.vel[0] - f.pv[0], m.vel[1] - f.pv[1]) > KNOCK_DV) f.knocked = true
    f.pv = [m.vel[0], m.vel[1]]
    const brake = air && f.knocked ? airCorrection(m, tgt.pos, edge.yaw) : { forward: 1, side: 0 }
    const cmd: UserCmd = {
      ...base,
      forward: brake.forward,
      side: brake.side,
      yaw: edge.yaw,
      jump: prevT < edge.jumpAt && edge.jumpAt <= t, // the first call at or after the recorded tick (== t at one call per tick)
      duck: edge.duckAt >= 0 && t >= edge.jumpAt + edge.duckAt && !m.onGround,
    }
    if (f.airborne && m.onGround) {
      // Landing far from the target means the jump failed (banked off a wall, fell short): say so
      // instead of silently advancing, or the next edge is walked from a spot it was never built for.
      if (
        Math.hypot(tgt.pos[0] - m.pos[0], tgt.pos[1] - m.pos[1]) > LAND_XY ||
        Math.abs(tgt.pos[2] - m.pos[2]) > LAND_Z
      )
        return { cmd: base, done: false, lost: true }
      f.jt = -1
      f.airborne = false
      f.i++
      f.idle = 0
      f.best = Number.POSITIVE_INFINITY
    } else if (t > 180) return { cmd: base, done: false, lost: true }
    return { cmd, done: false, lost: false }
  }

  if (edge?.jump) {
    // Settle on the launch node first (jump edges were generated from a standstill there).
    const fromD = Math.hypot(prev.pos[0] - m.pos[0], prev.pos[1] - m.pos[1])
    const speed = Math.hypot(m.vel[0], m.vel[1])
    if (fromD > (f.idle > 60 ? 6 : 3) || Math.abs(prev.pos[2] - m.pos[2]) > LAUNCH_Z) {
      const yaw = yawTo(prev.pos[0] - m.pos[0], prev.pos[1] - m.pos[1])
      f.idle += f.dt
      return {
        cmd: {
          ...base,
          yaw,
          // Held for a whole Update, so coast when the run would carry past the node before the next call. [U]
          forward: fromD > 40 ? 1 : f.dt > 1 && speed * f.dt > fromD ? 0 : 0.4,
          jump: f.idle > 30 && crossed(f.idle, f.dt, 25) && hopSafe(m, speed, probe),
        },
        done: false,
        lost: f.idle > 400,
      }
    }
    // A jump edge starts on the ground: a snag hop still in the air would carry the run off the lip.
    const holding = f.hold && f.held < HOLD_MAX
    if (holding) f.held += f.dt
    if (holding || speed > LAUNCH_SPEED || !m.onGround)
      return { cmd: { ...base, forward: 0 }, done: false, lost: false }
    f.jt = 0
    f.held = 0
    f.airborne = false
    f.knocked = false
    f.pv = [m.vel[0], m.vel[1]]
    return { cmd: { ...base, yaw: edge.yaw }, done: false, lost: false }
  }

  // Ledge guard: if momentum would carry the hull off the floor and this edge is not a deliberate drop, brake.
  if (probe && m.onGround) {
    const sp = Math.hypot(m.vel[0], m.vel[1])
    if (sp > 40 && tgt.pos[2] > m.pos[2] - 20) {
      const L = Math.min(34, Math.max(10, sp * 0.16))
      const px = m.pos[0] + (m.vel[0] / sp) * L
      const py = m.pos[1] + (m.vel[1] / sp) * L
      if (!probe(px, py, m.pos[2])) {
        return {
          cmd: { ...base, yaw: yawTo(m.vel[0], m.vel[1]), forward: -1 },
          done: false,
          lost: false,
        }
      }
    }
  }

  // Walked edge: head for the node, advance on arrival. Edges that touch a lip are walked at walking
  // pace with a tight arrival radius, so a corner is never cut over the drop.
  const nextEdge =
    f.i + 1 < f.path.length ? edgeBetween(g, tgt.id, f.path[f.i + 1] as number) : undefined
  const careful = edge?.risky === true || nextEdge?.risky === true
  const arrive = careful ? 5 : ARRIVE_XY
  // A node is also reached once the bot's projection on prev->tgt is at or past it: at Update cadence a running bot covers about 50 u per
  // call and steps over the 14 u disc. The source cursor follows the bot's closest point on the path (cs_bot_pathfind.cpp FindPathPoint,
  // closeEpsilon 20 u at :836-860), not a node disc, so this is a [U] stand-in for the area-based cursor. Not on risky (lip) edges.
  const psx = tgt.pos[0] - prev.pos[0]
  const psy = tgt.pos[1] - prev.pos[1]
  const psl = Math.hypot(psx, psy)
  const passed =
    !careful &&
    psl > 0 &&
    ((m.pos[0] - prev.pos[0]) * psx + (m.pos[1] - prev.pos[1]) * psy) / psl >= psl &&
    ((m.pos[0] - prev.pos[0]) * psx + (m.pos[1] - prev.pos[1]) * psy) / psl - psl <=
      PASS_OVERSHOOT &&
    Math.abs(-(m.pos[0] - prev.pos[0]) * (psy / psl) + (m.pos[1] - prev.pos[1]) * (psx / psl)) <=
      PASS_CROSS_TRACK
  if ((d < arrive + (f.idle > 40 ? 6 : 0) || passed) && Math.abs(dz) < ARRIVE_Z) {
    f.i++
    f.idle = 0
    f.best = Number.POSITIVE_INFINITY
    return follow(g, f, m, probe)
  }
  if (d < f.best - 1) {
    f.best = d
    f.idle = 0
  } else f.idle += f.dt
  // Stay on the segment prev -> tgt: aim a short lookahead past the player's projection, so a bot
  // that landed or turned off-line is pulled back before the next ledge, not cut across it.
  const sx = tgt.pos[0] - prev.pos[0]
  const sy = tgt.pos[1] - prev.pos[1]
  const sl = Math.hypot(sx, sy) || 1
  const ux = sx / sl
  const uy = sy / sl
  const along = (m.pos[0] - prev.pos[0]) * ux + (m.pos[1] - prev.pos[1]) * uy
  const lat = -(m.pos[0] - prev.pos[0]) * uy + (m.pos[1] - prev.pos[1]) * ux
  const aheadAlong = Math.min(sl, Math.max(along, 0) + (careful ? 8 : 20))
  const ax = prev.pos[0] + ux * aheadAlong
  const ay = prev.pos[1] + uy * aheadAlong
  // Stuck against a riser or a corner: aim straight at the node and hop.
  const unstick = f.idle > 25
  const yaw = unstick ? yawTo(dx, dy) : yawTo(ax - m.pos[0], ay - m.pos[1])
  const speed = Math.hypot(m.vel[0], m.vel[1])
  // Ease off when badly off the line, or when running fast into a short edge.
  const slow =
    Math.abs(lat) > (careful ? 4 : 10) || (d < 40 && speed > 150) || (careful && speed > 140)
  return {
    cmd: {
      ...base,
      yaw,
      forward: slow && !unstick ? 0.3 : 1,
      walk: careful && !unstick,
      jump: unstick && crossed(f.idle, f.dt, 20) && hopSafe(m, speed, probe),
    },
    done: false,
    lost: f.idle > 120,
  }
}

export const nodePos = (g: NavGraph, id: number): Vec3 => (g.nodes[id] as NavNode).pos

/** A bot's route to one goal node: follows the path, replans from where it actually is when lost or knocked off it. */
export interface NavAgent {
  goal: number
  f: FollowState
  replans: number
  /** Failed attempts per jump edge (from*65536+to). Past MAX_MISSES the edge is routed around. */
  misses: Map<number, number>
  /** False when no route from the current spot exists. */
  ok: boolean
  /** Ticks since a failed plan: a bot with no route retries from where it is now. */
  retry: number
  /** Danger penalty added to route costs; a route that cannot avoid it still goes. */
  extra?: EdgeExtra
  /**
   * Final position when the goal has no route in the oracle .nav graph: the route ends at the closest reachable node and the
   * bot then walks straight to the goal position (cs_bot_pathfind.cpp:1648-1652 [R], effectiveGoalArea = closestArea when no path exists, and the
   * end position :1712-1716 stays the goal's). Null when the goal is reachable.
   */
  end: Vec3 | null
  /** Ticks spent on the straight final leg. A replan resets it, so repeated replans mid-leg restart the cap [U]. */
  endTicks: number
  /** Tick of the previous agentStep call, -1 before the first. */
  lastTick: number
}

export function newAgent(g: NavGraph, m: PlayerMove, goal: number, extra?: EdgeExtra): NavAgent {
  const a: NavAgent = {
    goal,
    f: newFollow([]),
    replans: -1,
    ok: false,
    misses: new Map(),
    retry: 0,
    extra,
    end: null,
    endTicks: 0,
    lastTick: -1,
  }
  replan(g, a, m)
  return a
}

export const MAX_MISSES = 3
/** Cap on the straight final leg so a bot pinned against a wall gives the goal up. [U] */
export const END_LEG_TICKS = 1200
/** Radius for finding a node to rejoin the graph from when none is within 96u. */
const REPLAN_FAR = 320

export function replan(g: NavGraph, a: NavAgent, m: PlayerMove): void {
  a.replans++
  // A replan while on a jump edge counts as a miss of that edge.
  const prevId = a.f.path[a.f.i - 1]
  const tgtId = a.f.path[a.f.i]
  if (prevId !== undefined && tgtId !== undefined && edgeBetween(g, prevId, tgtId)?.jump) {
    const key = prevId * 65536 + tgtId
    a.misses.set(key, (a.misses.get(key) ?? 0) + 1)
  }
  // Off the graph (a ledge no jump landing made a node for): walk to the nearest node within a wider radius.
  let from = g.nearest(m.pos, 96)
  if (from < 0) from = g.nearest(m.pos, REPLAN_FAR)
  let goal = a.goal
  let confine = (_u: number, _v: number) => false
  a.end = null
  if (from >= 0) {
    // The reference searches the .nav graph, which has two components; a goal in the other one has no route and the
    // path ends at the closest area the search reached (NavAreaBuildPath closestArea: the visited area whose centre is nearest the goal by 3D length, nav_area.h:622-690; used at cs_bot_pathfind.cpp:1648-1652 [R]). Replica: the same-component node nearest the goal node, 3D [U].
    const comp = nodeComponents(g)
    const fc = comp[from] as number
    if (comp[a.goal] !== fc) {
      const gp = nodePos(g, a.goal)
      let bd = Number.POSITIVE_INFINITY
      for (const n of g.nodes) {
        if (comp[n.id] !== fc) continue
        const d = Math.hypot(n.pos[0] - gp[0], n.pos[1] - gp[1], n.pos[2] - gp[2])
        if (d < bd) {
          bd = d
          goal = n.id
        }
      }
      a.end = [gp[0], gp[1], gp[2]]
      confine = (_u, v) => comp[v] !== fc
    }
  }
  a.endTicks = 0
  const avoid = (u: number, v: number) =>
    confine(u, v) || (a.misses.get(u * 65536 + v) ?? 0) >= MAX_MISSES
  const confined = (u: number, v: number) => confine(u, v)
  const path =
    from >= 0 ? (g.path(from, goal, avoid, a.extra) ?? g.path(from, goal, confined)) : null
  a.ok = path !== null
  a.f = newFollow(path ?? [])
  // Head for the first node first (index 0 is where we are standing).
  a.f.i = path && path.length > 1 ? 1 : 0
  if (path && path.length > 1) {
    const p0 = (g.nodes[path[0] as number] as NavNode).pos
    if (Math.hypot(p0[0] - m.pos[0], p0[1] - m.pos[1]) > ARRIVE_XY) a.f.i = 0
  }
}

/** Longest gap one call is credited with: an agent not stepped for a while (the bot was fighting) resumes as one Update later, not as a long stall. */
const MAX_DT = 13

/**
 * Steering for the agent, once per call. `done` once the goal is reached. `tick` is the game tick of this call: the follower's windows
 * (idle, retry, end leg, jump timeline, launch hold) are in ticks, so a call at Update cadence (12 ticks apart) advances them by 12, not 1.
 * Without `tick` every call is one tick later than the last, as before. [U]
 */
export function agentStep(
  g: NavGraph,
  a: NavAgent,
  m: PlayerMove,
  probe?: FloorProbe,
  tick?: number,
): FollowOut {
  const now = tick ?? a.lastTick + 1
  const dt = a.lastTick < 0 ? 1 : Math.min(MAX_DT, Math.max(1, now - a.lastTick))
  a.lastTick = now
  const none: UserCmd = {
    forward: 0,
    side: 0,
    jump: false,
    duck: false,
    walk: false,
    yaw: m.yaw,
    pitch: 0,
  }
  if (!a.ok) {
    // No route last time: try again from where the bot stands now (every half second) instead of staying lost forever.
    a.retry += dt
    if (a.retry >= 30) {
      a.retry = 0
      replan(g, a, m)
    }
    if (!a.ok) return { cmd: none, done: false, lost: true }
  }
  const f = a.f
  f.dt = dt
  if (f.i >= f.path.length) {
    if (!a.end) return { cmd: none, done: true, lost: false }
    // Straight leg to the unreachable goal, no floor or water checks: the source bot has none (row 1.223).
    const dx = a.end[0] - m.pos[0]
    const dy = a.end[1] - m.pos[1]
    a.endTicks += dt
    if (Math.hypot(dx, dy) < ARRIVE_XY || a.endTicks > END_LEG_TICKS)
      return { cmd: none, done: true, lost: false }
    return { cmd: { ...none, yaw: yawTo(dx, dy), forward: 1 }, done: false, lost: false }
  }
  if (f.i === 0) {
    // Walk to the nearest path node first, then run the path proper.
    const n = g.nodes[f.path[0] as number] as NavNode
    const d = Math.hypot(n.pos[0] - m.pos[0], n.pos[1] - m.pos[1])
    if (d < ARRIVE_XY || f.idle > 60) f.i = 1
    else {
      f.idle += f.dt
      return {
        cmd: { ...none, yaw: yawTo(n.pos[0] - m.pos[0], n.pos[1] - m.pos[1]), forward: 1 },
        done: false,
        lost: f.idle > 120,
      }
    }
    f.idle = 0
    if (f.i >= f.path.length && !a.end) return { cmd: none, done: true, lost: false }
    if (f.i >= f.path.length) return { cmd: none, done: false, lost: false }
  }
  const tgt = g.nodes[f.path[f.i] as number] as NavNode
  const prev = g.nodes[f.path[f.i - 1] as number] as NavNode
  // Knocked far off the route (fell, got pushed): replan from here.
  if (m.onGround && f.jt < 0) {
    const off = Math.min(Math.abs(m.pos[2] - tgt.pos[2]), Math.abs(m.pos[2] - prev.pos[2]))
    if (off > 48) {
      replan(g, a, m)
      return { cmd: none, done: false, lost: false }
    }
  }
  const o = follow(g, f, m, probe)
  if (o.lost) {
    replan(g, a, m)
    return { cmd: none, done: false, lost: true }
  }
  // Route finished at the closest area: the straight leg to the goal position follows (next tick).
  if (o.done && a.end) return { ...o, done: false }
  return o
}
