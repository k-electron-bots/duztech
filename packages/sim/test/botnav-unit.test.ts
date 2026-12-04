import { describe, expect, it } from 'vitest'
import { follow, newFollow } from '../src/botnav'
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
})
