import { describe, expect, it } from 'vitest'
import { agentStep, newAgent } from '../src/botnav'
import { loadArena } from '../src/maps/arena'
import { newPlayerMove, stepPlayer } from '../src/movement'
import { navFor } from '../src/nav'
import { nodeComponents } from '../src/navcomp'

// Row 1.223: a goal in the other .nav component has no route; the reference path ends at the closest reachable area and the
// bot then walks straight to the goal (cs_bot_pathfind.cpp:1608-1700 [R]).
const map = loadArena()
const g = navFor(map)
const comp = nodeComponents(g)
const flat = (n: { pos: number[] }) => n.pos as [number, number, number]

function run(startId: number, goalId: number, ticks = 3000) {
  const start = flat(g.nodes[startId] as { pos: number[] })
  const m = newPlayerMove([...start], 0)
  const a = newAgent(g, m, goalId)
  let firstWet = -1
  let done = false
  for (let t = 0; t < ticks; t++) {
    const o = agentStep(g, a, m)
    stepPlayer(map.bsp, m, o.cmd, 230)
    if (m.waterLevel > 0 && firstWet < 0) firstWet = m.pos[0]
    if (o.done) {
      done = true
      break
    }
  }
  return { a, m, firstWet, done }
}

describe('unreachable goal falls back to the closest area (row 1.223)', () => {
  it('a same-component goal never takes the fallback', () => {
    const ids = g.nodes.filter((n) => comp[n.id] === 0).map((n) => n.id)
    for (let i = 0; i + 1 < 40; i++) {
      const a = newAgent(
        g,
        newPlayerMove(flat(g.nodes[ids[i * 3] as number] as { pos: number[] }), 0),
        ids[i * 3 + 7] as number,
      )
      expect(a.end).toBeNull()
    }
  })

  it('a cross-component goal ends at the closest same-component node and keeps the goal as the end position', () => {
    const a0 = g.nodes.filter((n) => comp[n.id] === 0)
    const b = g.nodes.filter((n) => comp[n.id] === 1 && n.pos[2] < 0)
    const goal = b[Math.floor(b.length / 2)] as { id: number; pos: number[] }
    const start = a0[Math.floor(a0.length / 3)] as { id: number; pos: number[] }
    const a = newAgent(g, newPlayerMove(flat(start), 0), goal.id)
    expect(a.end).toEqual(goal.pos)
    const last = a.f.path[a.f.path.length - 1] as number
    expect(comp[last]).toBe(0)
    for (const id of a.f.path) expect(comp[id]).toBe(0)
    // closest: no other component-0 node is nearer the goal in 3D
    const d = (p: number[]) =>
      Math.hypot(p[0] - goal.pos[0], p[1] - goal.pos[1], p[2] - goal.pos[2])
    const best = Math.min(...a0.map((n) => d(n.pos)))
    expect(d((g.nodes[last] as { pos: number[] }).pos)).toBeCloseTo(best, 6)
  })
})

describe('closest node is by 3D distance, not xy (row 1.223)', () => {
  it('for some cross pair the 3D-nearest node differs from the xy-nearest, and the route ends at the 3D one', () => {
    const c0 = g.nodes.filter((n) => comp[n.id] === 0)
    const c1 = g.nodes.filter((n) => comp[n.id] === 1)
    const nearest = (set: typeof c0, p: number[], z: boolean) =>
      set.reduce((b, n) => {
        const d = (q: number[]) => Math.hypot(q[0] - p[0], q[1] - p[1], z ? q[2] - p[2] : 0)
        return d(n.pos) < d(b.pos) ? n : b
      })
    let found = 0
    for (let i = 0; i < c1.length && found < 5; i += 5) {
      const goal = c1[i] as (typeof c1)[number]
      const by3 = nearest(c0, goal.pos, true)
      const byXy = nearest(c0, goal.pos, false)
      if (by3.id === byXy.id) continue
      found++
      const a = newAgent(g, newPlayerMove(flat(c0[0] as { pos: number[] }), 0), goal.id)
      expect(a.f.path[a.f.path.length - 1]).toBe(by3.id)
    }
    expect(found).toBeGreaterThanOrEqual(1)
  })
})

describe('fallback route stays inside the start component (row 1.223)', () => {
  it('200 cross-component pairs never route over the other component', () => {
    let n = 0
    for (let i = 0; i < g.nodes.length && n < 200; i += 7) {
      const j = (i * 31 + 5) % g.nodes.length
      if (comp[i] === comp[j]) continue
      n++
      const a = newAgent(g, newPlayerMove(flat(g.nodes[i] as { pos: number[] }), 0), j)
      if (a.f.path.length === 0) continue
      for (const id of a.f.path) expect(comp[id]).toBe(comp[i])
    }
    expect(n).toBeGreaterThan(50)
  })
})

describe('follower drives into the channel (row 1.223)', () => {
  // East-bank start nodes (z -64 bank) at five spread y values, each aimed at the west-bank node of the other component
  // nearest in y (within 60 u): the straight leg crosses the channel. The south rim (y < -880) is excluded: a dry bridge.
  const east = g.nodes.filter(
    (n) =>
      n.pos[0] > -1650 &&
      n.pos[0] < -1500 &&
      n.pos[2] < -50 &&
      n.pos[2] > -80 &&
      n.pos[1] > -800 &&
      n.pos[1] < -100,
  )
  const west = g.nodes.filter(
    (n) => n.pos[0] < -1925 && n.pos[0] > -2100 && n.pos[2] > -20 && n.pos[2] < 20,
  )
  const ys = east.map((n) => n.pos[1]).sort((a, b) => a - b)
  const pairs: [number, number, number][] = []
  for (const f of [0.1, 0.3, 0.5, 0.7, 0.9]) {
    const y = ys[Math.floor((ys.length - 1) * f)] as number
    const s0 = east.reduce((b, n) => (Math.abs(n.pos[1] - y) < Math.abs(b.pos[1] - y) ? n : b))
    const cand = west.filter(
      (n) => comp[n.id] !== comp[s0.id] && Math.abs(n.pos[1] - s0.pos[1]) < 60,
    )
    if (!cand.length) continue
    const g0 = cand.reduce((b, n) => (Math.abs(n.pos[1] - y) < Math.abs(b.pos[1] - y) ? n : b))
    pairs.push([s0.id, g0.id, y])
  }
  it('has at least three cross-component pairs', () =>
    expect(pairs.length).toBeGreaterThanOrEqual(3))
  for (const [s0, g0, y] of pairs) {
    it(`east start to west goal at y ${Math.round(y)} ends with the bot wet inside the channel`, () => {
      const r = run(s0, g0)
      expect(r.a.end).not.toBeNull()
      expect(r.firstWet).toBeLessThan(-1650)
      expect(r.firstWet).toBeGreaterThan(-1925)
    })
    it(`west start to east goal at y ${Math.round(y)} ends with the bot wet inside the channel`, () => {
      const r = run(g0, s0)
      expect(r.a.end).not.toBeNull()
      expect(r.firstWet).toBeGreaterThan(-1925)
      expect(r.firstWet).toBeLessThan(-1650)
    })
  }
})
