import { describe, expect, it } from 'vitest'
import {
  AIR_OVERSHOOT,
  agentStep,
  airCorrection,
  follow,
  HOLD_MAX,
  hopSafe,
  newAgent,
  newFollow,
  replan,
} from '../src/botnav'
import { loadArena } from '../src/maps/arena'
import { newPlayerMove } from '../src/movement'
import { type NavEdge, type NavNode, finishGraph, navFor } from '../src/nav'
import type { Vec3 } from '../src/vec'

const edge = (to: number, o: Partial<NavEdge> = {}): NavEdge => ({
  to,
  cost: 100,
  jump: false,
  jumpAt: 0,
  duckAt: -1,
  yaw: 0,
  risky: false,
  ...o,
})
const pair = (e: Partial<NavEdge>, bPos: Vec3 = [200, 0, 0]) =>
  finishGraph([
    { id: 0, pos: [0, 0, 0], edges: [edge(1, e)] },
    { id: 1, pos: bPos, edges: [edge(0)] },
  ] as NavNode[])
const onGround = (pos: Vec3, vel: Vec3 = [0, 0, 0]) => {
  const m = newPlayerMove([...pos], 0)
  m.onGround = true
  m.vel = [...vel]
  return m
}

describe('follower unit behavior (slice 1)', () => {
  it('nearest() only returns nodes inside the radius', () => {
    const g = navFor(loadArena())
    const p = (g.nodes[100] as NavNode).pos
    expect(g.nearest([...p] as Vec3, 40)).toBeGreaterThanOrEqual(0)
    // A point near the graph but farther than the radius from every node: found with a wide radius, not a narrow one.
    let probed = 0
    for (let k = 0; k < g.nodes.length && probed === 0; k += 7) {
      const q = (g.nodes[k] as NavNode).pos
      for (const d of [
        [70, 0],
        [-70, 0],
        [0, 70],
        [0, -70],
      ]) {
        const at: Vec3 = [q[0] + (d[0] as number), q[1] + (d[1] as number), q[2]]
        if (g.nearest(at, 40) === -1 && g.nearest(at, 160) >= 0) probed++
      }
    }
    expect(probed).toBeGreaterThan(0)
  })

  it('brakes instead of running off a ledge with momentum', () => {
    const g = pair({})
    const m = onGround([60, 0, 0], [200, 0, 0])
    const blocked = follow(g, newFollow([0, 1]), m, () => false)
    expect(blocked.cmd.forward).toBe(-1)
    const open = follow(g, newFollow([0, 1]), m, () => true)
    expect(open.cmd.forward).toBeGreaterThan(0)
  })

  it('a jump edge launches only from the launch node, standing still', () => {
    const g = pair({ jump: true, jumpAt: 3, yaw: 90 })
    // 8u away from the launch node: walks back to it, does not take the recorded heading.
    const off = follow(g, newFollow([0, 1]), onGround([8, 0, 0]))
    expect(off.cmd.yaw).toBeCloseTo(180, 5)
    expect(off.cmd.jump).toBe(false)
    // On the node but still moving: waits.
    const moving = follow(g, newFollow([0, 1]), onGround([0, 0, 0], [60, 0, 0]))
    expect(moving.cmd.forward).toBe(0)
    // On the node, settled: takes the recorded heading.
    const ready = follow(g, newFollow([0, 1]), onGround([0, 0, 0]))
    expect(ready.cmd.yaw).toBe(90)
  })

  it('a jump edge presses jump at the recorded tick and crouches in the air after it', () => {
    const g = pair({ jump: true, jumpAt: 5, duckAt: 4, yaw: 45 })
    const f = newFollow([0, 1])
    f.jt = 5
    expect(follow(g, f, onGround([0, 0, 0])).cmd.jump).toBe(true)
    const air = onGround([0, 0, 40])
    air.onGround = false
    const early = newFollow([0, 1])
    early.jt = 8
    expect(follow(g, early, air).cmd.duck).toBe(false)
    const late = newFollow([0, 1])
    late.jt = 9
    expect(follow(g, late, air).cmd.duck).toBe(true)
  })

  it('a careful (risky) edge only arrives inside its tight radius', () => {
    const g = pair({ risky: true })
    // 40u out on a careful edge: not arrived (a wide radius would cut the corner over the drop).
    expect(follow(g, newFollow([0, 1]), onGround([160, 0, 0])).done).toBe(false)
    // 4u out: arrived, path complete.
    expect(follow(g, newFollow([0, 1]), onGround([196, 0, 0])).done).toBe(true)
  })

  it('an agent that stops making progress replans from where it is', () => {
    const g = pair({})
    const a = newAgent(g, onGround([0, 0, 0]), 1)
    const before = a.replans
    const f = newFollow([0, 1])
    f.idle = 200 // no progress for 200 ticks
    f.best = 50 // and not closer than the best-so-far, so idle keeps counting
    a.f = f
    const o = agentStep(g, a, onGround([150, 0, 0]))
    expect(o.lost).toBe(true)
    expect(a.replans).toBe(before + 1)
  })

  it('an agent knocked far off the route in z replans from where it landed', () => {
    const g = pair({})
    const a = newAgent(g, onGround([0, 0, 0]), 1)
    const before = a.replans
    // Fell 100u below the route: the old path no longer applies.
    const o = agentStep(g, a, onGround([50, 0, -100]))
    expect(a.replans).toBe(before + 1)
    expect(o.done).toBe(false)
  })

  it('an off-line bot aims at the lookahead point on the segment, not straight at the node', () => {
    const g = pair({})
    // 50u off the line, 40u along it: lookahead is at along+20 = 60, so yaw points at (60,0), not (200,0).
    const o = follow(g, newFollow([0, 1]), onGround([40, 50, 0]))
    const lookaheadYaw = (Math.atan2(-50, 20) * 180) / Math.PI
    const nodeYaw = (Math.atan2(-50, 160) * 180) / Math.PI
    expect(o.cmd.yaw).toBeCloseTo(lookaheadYaw, 5)
    expect(Math.abs(o.cmd.yaw - nodeYaw)).toBeGreaterThan(10)
  })

  it('careful edges are walked, ordinary edges are not', () => {
    const careful = follow(pair({ risky: true }), newFollow([0, 1]), onGround([100, 0, 0]))
    expect(careful.cmd.walk).toBe(true)
    const plain = follow(pair({}), newFollow([0, 1]), onGround([100, 0, 0]))
    expect(plain.cmd.walk).toBe(false)
  })

  it('a bot badly off the line eases off instead of running at full speed', () => {
    const g = pair({})
    const off = follow(g, newFollow([0, 1]), onGround([40, 50, 0]))
    expect(off.cmd.forward).toBe(0.3)
    const on = follow(g, newFollow([0, 1]), onGround([40, 0, 0]))
    expect(on.cmd.forward).toBe(1)
  })

  it('a bot stuck against a riser aims straight at the node and hops', () => {
    const g = pair({})
    const f = newFollow([0, 1])
    f.idle = 39 // becomes 40 this tick: past the stuck threshold, and a hop tick (40 % 20 === 0)
    f.best = 50
    const o = follow(g, f, onGround([50, 30, 0]))
    expect(o.cmd.jump).toBe(true)
    // Stuck steering ignores the lookahead and points straight at the target node.
    expect(o.cmd.yaw).toBeCloseTo((Math.atan2(-30, 150) * 180) / Math.PI, 5)
  })

  it('a jump edge launch waits while the bot is under fire, and goes once the hold ends', () => {
    const g = pair({ jump: true, jumpAt: 3, yaw: 90 })
    const f = newFollow([0, 1])
    f.hold = true
    const held = follow(g, f, onGround([0, 0, 0]))
    expect(f.jt).toBe(-1)
    expect(held.cmd.forward).toBe(0)
    expect(held.cmd.yaw).not.toBe(90)
    f.hold = false
    const go = follow(g, f, onGround([0, 0, 0]))
    expect(f.jt).toBe(0)
    expect(go.cmd.yaw).toBe(90)
  })

  it('a hold under sustained fire delays the launch by at most HOLD_MAX ticks, then the bot launches', () => {
    const g = pair({ jump: true, jumpAt: 3, yaw: 90 })
    const f = newFollow([0, 1])
    const m = onGround([0, 0, 0])
    for (let i = 0; i < HOLD_MAX; i++) {
      f.hold = true // re-armed every tick, as a hit every 30 ticks does
      follow(g, f, m)
      expect(f.jt).toBe(-1)
    }
    f.hold = true
    const out = follow(g, f, m)
    expect(f.jt).toBe(0)
    expect(out.cmd.yaw).toBe(90)
    // The next launch (jt reset, as after a landing and a replan onto another edge) gets a fresh allowance.
    f.jt = -1
    f.hold = true
    follow(g, f, m)
    expect(f.jt).toBe(-1)
  })

  it('a jump edge is not launched from high above the launch node', () => {
    const g = pair({ jump: true, jumpAt: 3, yaw: 90 })
    // 20u above the launch node (on a slope over it): still settling, not on the recorded heading.
    const o = follow(g, newFollow([0, 1]), onGround([0, 0, 20]))
    expect(o.cmd.yaw).not.toBe(90)
    expect(o.cmd.jump).toBe(false)
  })

  it('a jump edge counts as done only when it touches down near its target', () => {
    const g = pair({ jump: true, jumpAt: 3, yaw: 90 }, [400, 0, 0])
    const land = (pos: Vec3) => {
      const f = newFollow([0, 1])
      f.jt = 10
      f.airborne = true
      const o = follow(g, f, onGround(pos))
      return { lost: o.lost, i: f.i }
    }
    expect(land([100, 0, 0])).toEqual({ lost: true, i: 1 }) // 300u short
    expect(land([330, 0, 0])).toEqual({ lost: true, i: 1 }) // 70u short: past the 56u envelope
    expect(land([400, 0, 40])).toEqual({ lost: true, i: 1 }) // 40u too high: past the 32u envelope
    expect(land([350, 0, 0])).toEqual({ lost: false, i: 2 }) // 50u short: inside it
    expect(land([400, 0, 28])).toEqual({ lost: false, i: 2 }) // 28u high: inside it
  })

  it('an agent routes around a jump edge it keeps missing, but not before the third miss', () => {
    const g = finishGraph([
      {
        id: 0,
        pos: [0, 0, 0],
        edges: [edge(1, { jump: true, cost: 100 }), edge(2, { cost: 150 })],
      },
      { id: 1, pos: [300, 0, 0], edges: [edge(0)] },
      { id: 2, pos: [0, 200, 0], edges: [edge(1, { cost: 150 })] },
    ] as NavNode[])
    const m = onGround([0, 0, 0])
    const a = newAgent(g, m, 1)
    expect(a.f.path).toEqual([0, 1])
    for (let miss = 1; miss <= 3; miss++) {
      a.f.i = 1 // standing at node 0, heading for 1 over the jump edge
      replan(g, a, m)
      expect(a.f.path).toEqual(miss < 3 ? [0, 1] : [0, 2, 1])
    }
  })

  it('an agent that starts off the graph walks to the nearest node first; too far off, it has no route', () => {
    const g = pair({})
    const near = newAgent(g, onGround([40, 30, 0]), 1) // 50u from node 0
    expect(near.ok).toBe(true)
    expect(near.f.i).toBe(0)
    expect(agentStep(g, near, onGround([40, 30, 0])).cmd.forward).toBe(1)
    expect(newAgent(g, onGround([0, 150, 0]), 1).ok).toBe(true) // past 96u: still finds a node within 320u
    expect(newAgent(g, onGround([0, 500, 0]), 1).ok).toBe(false) // nothing within reach
  })

  it('an agent with no route retries from where it stands instead of staying lost', () => {
    const g = pair({})
    const a = newAgent(g, onGround([0, 500, 0]), 1)
    expect(a.ok).toBe(false)
    const near = onGround([20, 0, 0]) // moved (or was moved) back onto the graph
    for (let t = 0; t < 29; t++) expect(agentStep(g, a, near).lost).toBe(true)
    expect(a.ok).toBe(false) // not before the retry interval
    agentStep(g, a, near)
    expect(a.ok).toBe(true)
  })

  it('arrival requires matching the node height', () => {
    const g = pair({}, [0, 0, 100])
    // Directly under the target node, 100u below it: not arrived.
    expect(follow(g, newFollow([0, 1]), onGround([0, 0, 0])).done).toBe(false)
    const near = pair({}, [0, 0, 20])
    // 20u above: inside the height tolerance, arrived.
    expect(follow(near, newFollow([0, 1]), onGround([0, 0, 0])).done).toBe(true)
  })

  describe('hopSafe floor ring', () => {
    const at = (floor: (x: number, y: number) => boolean) => hopSafe(onGround([0, 0, 0]), 0, floor)
    it('hops on open floor', () => {
      expect(at(() => true)).toBe(true)
    })
    it('needs floor all the way out to JUMP_FLOOR_RING in every direction, not only ahead', () => {
      expect(at((x) => x < 100)).toBe(false) // lip ahead
      expect(at((x) => x > -100)).toBe(false) // lip behind
      expect(at((_x, y) => y < 170)).toBe(false) // lip to the side, inside the ring
      expect(at((_x, y) => y < 190)).toBe(true) // outside the ring
    })
    it('a 30u gap inside the ring blocks the hop even with floor on both sides', () => {
      expect(at((x) => x < 130 || x > 170)).toBe(false)
    })
    it('a diagonal lip blocks it', () => {
      expect(at((x, y) => !(Math.abs(x - 84.8) < 1 && Math.abs(y - 84.8) < 1))).toBe(false)
    })
  })

  describe('approach hop to a jump edge launch node', () => {
    // Walking to the launch node, the follower hops now and then to get over a snag. It must not hop while moving or at a lip.
    const hopAt = (vel: Vec3, probe: () => boolean) => {
      const g = pair({ jump: true })
      const f = newFollow([0, 1])
      f.idle = 49
      return follow(g, f, onGround([-100, 0, 0], vel), probe).cmd.jump
    }
    it('hops when truly stuck on open floor', () => {
      expect(hopAt([0, 0, 0], () => true)).toBe(true)
    })
    it('does not hop while it is moving (a hop at speed carries it off a lip)', () => {
      expect(hopAt([55, 0, 0], () => true)).toBe(false)
    })
    it('does not hop with no floor ahead, even when stuck', () => {
      expect(hopAt([0, 0, 0], () => false)).toBe(false)
    })
  })

  it('does not start a jump edge run while still airborne from a hop at the launch node', () => {
    const g = pair({ jump: true })
    const f = newFollow([0, 1])
    const m = onGround([0, 0, 3])
    m.onGround = false
    follow(g, f, m, () => true)
    expect(f.jt).toBe(-1)
    follow(g, f, onGround([0, 0, 0]), () => true)
    expect(f.jt).toBe(0)
  })

  describe('walked edge hop', () => {
    const walkHop = (vel: Vec3, probe: () => boolean) => {
      const g = pair({})
      const f = newFollow([0, 1])
      f.idle = 39
      f.best = 0
      return follow(g, f, onGround([0, 0, 0], vel), probe).cmd.jump
    }
    it('hops when stuck on open floor', () => {
      expect(walkHop([0, 0, 0], () => true)).toBe(true)
    })
    it('does not hop while moving: a hop at run speed carried a bot off the plateau lip (void falls)', () => {
      expect(walkHop([115, 0, 0], () => true)).toBe(false)
    })
    it('does not hop with no floor ahead', () => {
      expect(walkHop([0, 0, 0], () => false)).toBe(false)
    })
  })

  describe('jump edge launch and flight under a hit', () => {
    const jumpG = () => pair({ jump: true, jumpAt: 0, yaw: 0 }, [31, 0, 0])
    it('does not launch when a hit leaves speed between the settle check and the press', () => {
      const g = jumpG()
      const f = newFollow([0, 1])
      follow(g, f, onGround([0, 0, 0]))
      expect(f.jt).toBe(0)
      const o = follow(g, f, onGround([0, 0, 0], [171, 36, 0]))
      expect(f.jt).toBe(-1)
      expect(o.cmd.jump).toBe(false)
      expect(o.cmd.forward).toBe(0)
    })
    it('launches from a standstill', () => {
      const g = jumpG()
      const f = newFollow([0, 1])
      follow(g, f, onGround([0, 0, 0]))
      expect(follow(g, f, onGround([0, 0, 0])).cmd.jump).toBe(true)
    })
    const flight = (vel1: Vec3) => {
      const g = jumpG()
      const f = newFollow([0, 1])
      follow(g, f, onGround([0, 0, 0]))
      follow(g, f, onGround([0, 0, 0]))
      const air = (vel: Vec3) => {
        const m = newPlayerMove([5, 0, 20], 0)
        m.onGround = false
        m.vel = [...vel]
        return m
      }
      follow(g, f, air([30, 0, 250]))
      return { f, out: follow(g, f, air(vel1)) }
    }
    it('keeps running when the air speed is the run', () => {
      const { f, out } = flight([32, 0, 240])
      expect(f.knocked).toBe(false)
      expect(out.cmd.forward).toBe(1)
    })
    it('leaves an unhit run alone even when it would overshoot (recorded edges are not second-guessed)', () => {
      const { f, out } = flight([70, 0, 240])
      expect(f.knocked).toBe(false)
      expect(
        airCorrection(
          Object.assign(newPlayerMove([5, 0, 20], 0), {
            onGround: false,
            vel: [70, 0, 240] as Vec3,
          }),
          [31, 0, 0],
          0,
        ).forward,
      ).toBe(-1)
      expect(out.cmd.forward).toBe(1)
    })
    it('brakes after a hit knocked it past the target', () => {
      const { f, out } = flight([200, 0, 240])
      expect(f.knocked).toBe(true)
      expect(out.cmd.forward).toBe(-1)
    })
  })

  describe('airCorrection', () => {
    const air = (pos: Vec3, vel: Vec3) => {
      const m = newPlayerMove([...pos], 0)
      m.onGround = false
      m.vel = [...vel]
      return m
    }
    const tgt: Vec3 = [100, 0, 0]
    it('runs while the landing is on the target', () => {
      expect(airCorrection(air([0, 0, 50], [100, 0, 0]), tgt, 0)).toEqual({ forward: 1, side: 0 })
    })
    it('brakes when the landing is past the target', () => {
      expect(airCorrection(air([0, 0, 50], [400, 0, 0]), tgt, 0).forward).toBe(-1)
    })
    it('stays inside the overshoot margin', () => {
      // fall time from 50u at vz 0: sqrt(2*50/800) s
      const T = Math.sqrt(100 / 800)
      const near = (100 + AIR_OVERSHOOT - 1) / T
      const far = (100 + AIR_OVERSHOOT + 1) / T
      expect(airCorrection(air([0, 0, 50], [near, 0, 0]), tgt, 0).forward).toBe(1)
      expect(airCorrection(air([0, 0, 50], [far, 0, 0]), tgt, 0).forward).toBe(-1)
    })
    it('counter-strafes against drift: left drift is answered with right (+1)', () => {
      expect(airCorrection(air([0, 0, 50], [100, 300, 0]), tgt, 0).side).toBe(1)
      expect(airCorrection(air([0, 0, 50], [100, -300, 0]), tgt, 0).side).toBe(-1)
      expect(airCorrection(air([0, 0, 50], [100, 0, 0]), tgt, 0).side).toBe(0)
    })
    it('cannot reach the target height: keeps the run', () => {
      expect(airCorrection(air([0, 0, 0], [400, 0, 0]), [100, 0, 500], 0)).toEqual({
        forward: 1,
        side: 0,
      })
    })
    it('brakes a knocked flight predicted a few units past the node (in-world seed 35, skill 0.6)', () => {
      // A long-range hit pushed the bot to 85 u/s over a 32 u gap. It was predicted about 6 u past the node, inside the old
      // 10 u margin, and the next hit then carried it off the 10 u of floor behind the node. The margin is 3 u.
      const m = air([-904, -23, 263], [85, -5, -95])
      expect(airCorrection(m, [-892, -23, 224], 0).forward).toBe(-1)
      expect(AIR_OVERSHOOT).toBeLessThanOrEqual(3)
    })
  })
})
