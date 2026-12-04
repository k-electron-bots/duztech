import type { NavEdge, NavGraph, NavNode } from './nav'
import type { PlayerMove, UserCmd } from './movement'
import type { Vec3 } from './vec'

const ARRIVE_XY = 14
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
  /** Ticks since the current jump edge started its run, -1 when not jumping. */
  jt: number
  airborne: boolean
  /** Ticks since progress was last made (for replanning). */
  idle: number
  best: number
}

export const newFollow = (path: number[]): FollowState => ({
  path,
  i: 1,
  jt: -1,
  airborne: false,
  idle: 0,
  best: Number.POSITIVE_INFINITY,
})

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
 * The snag hop on the way to a launch node: only when really stuck (barely moving) and with floor 60u ahead, else the hop
 * carries a moving bot off a lip (found when a heavy-rifle bot walked off the z=224 plateau and fell out of the arena).
 */
export function hopSafe(
  m: PlayerMove,
  speed: number,
  yaw: number,
  fromD: number,
  probe?: FloorProbe,
): boolean {
  if (speed > 20) return false
  if (!probe) return true
  const r = (yaw * Math.PI) / 180
  const d = Math.min(60, fromD)
  return probe(m.pos[0] + Math.cos(r) * d, m.pos[1] + Math.sin(r) * d, m.pos[2])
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
    const t = f.jt++
    if (!m.onGround) f.airborne = true
    const cmd: UserCmd = {
      ...base,
      forward: 1,
      yaw: edge.yaw,
      jump: t === edge.jumpAt,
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
      f.idle++
      return {
        cmd: {
          ...base,
          yaw,
          forward: fromD > 40 ? 1 : 0.4,
          jump: f.idle > 30 && f.idle % 25 === 0 && hopSafe(m, speed, yaw, fromD, probe),
        },
        done: false,
        lost: f.idle > 400,
      }
    }
    if (speed > 12) return { cmd: { ...base, forward: 0 }, done: false, lost: false }
    f.jt = 0
    f.airborne = false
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
  if (d < arrive + (f.idle > 40 ? 6 : 0) && Math.abs(dz) < ARRIVE_Z) {
    f.i++
    f.idle = 0
    f.best = Number.POSITIVE_INFINITY
    return follow(g, f, m, probe)
  }
  if (d < f.best - 1) {
    f.best = d
    f.idle = 0
  } else f.idle++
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
      jump: unstick && f.idle % 20 === 0,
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
}

export function newAgent(g: NavGraph, m: PlayerMove, goal: number): NavAgent {
  const a: NavAgent = {
    goal,
    f: newFollow([]),
    replans: -1,
    ok: false,
    misses: new Map(),
    retry: 0,
  }
  replan(g, a, m)
  return a
}

export const MAX_MISSES = 3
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
  const avoid = (u: number, v: number) => (a.misses.get(u * 65536 + v) ?? 0) >= MAX_MISSES
  const path = from >= 0 ? (g.path(from, a.goal, avoid) ?? g.path(from, a.goal)) : null
  a.ok = path !== null
  a.f = newFollow(path ?? [])
  // Head for the first node first (index 0 is where we are standing).
  a.f.i = path && path.length > 1 ? 1 : 0
  if (path && path.length > 1) {
    const p0 = (g.nodes[path[0] as number] as NavNode).pos
    if (Math.hypot(p0[0] - m.pos[0], p0[1] - m.pos[1]) > ARRIVE_XY) a.f.i = 0
  }
}

/** One tick of steering for the agent. `done` once the goal is reached. */
export function agentStep(g: NavGraph, a: NavAgent, m: PlayerMove, probe?: FloorProbe): FollowOut {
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
    if (++a.retry >= 30) {
      a.retry = 0
      replan(g, a, m)
    }
    if (!a.ok) return { cmd: none, done: false, lost: true }
  }
  const f = a.f
  if (f.i >= f.path.length) return { cmd: none, done: true, lost: false }
  if (f.i === 0) {
    // Walk to the nearest path node first, then run the path proper.
    const n = g.nodes[f.path[0] as number] as NavNode
    const d = Math.hypot(n.pos[0] - m.pos[0], n.pos[1] - m.pos[1])
    if (d < ARRIVE_XY || f.idle > 60) f.i = 1
    else {
      f.idle++
      return {
        cmd: { ...none, yaw: yawTo(n.pos[0] - m.pos[0], n.pos[1] - m.pos[1]), forward: 1 },
        done: false,
        lost: f.idle > 120,
      }
    }
    f.idle = 0
    if (f.i >= f.path.length) return { cmd: none, done: true, lost: false }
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
  return o
}
