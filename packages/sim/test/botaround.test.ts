import { describe, expect, it } from 'vitest'
import {
  GLANCE_MIN,
  LAST_ENEMY_FRESH,
  LOOK_BUDGET,
  NOISE_FRESH,
  NOISE_HOLD,
  type AroundCtx,
  glanceGap,
  lookAround,
  newAround,
} from '../src/botaround'
import { newChase } from '../src/botchase'
import { newLook } from '../src/botlook'
import { TICK_RATE } from '../src/constants'
import type { NavGraph, NavNode } from '../src/nav'
import { Rng } from '../src/rng'
import type { Vec3 } from '../src/vec'

// Looking around [R] (cs_bot_vision.cpp UpdateLookAround): noise look, last-enemy look, glances.
const eye: Vec3 = [0, 0, 56]
const node = (id: number, x: number, y: number): NavNode =>
  ({ id, pos: [x, y, 0], edges: [] }) as unknown as NavNode
const graph = (nodes: NavNode[]): NavGraph => ({ nodes }) as unknown as NavGraph
const ctx = (over: Partial<AroundCtx> = {}): AroundCtx => ({
  tick: 1000,
  eye,
  pos: [0, 0, 0],
  skill: 0.6,
  heard: null,
  chase: newChase(),
  graph: graph([node(0, 800, 0)]),
  clear: () => true,
  ...over,
})

describe('looking around', () => {
  it('a new bot waits 0.5 s before its first glance', () => {
    expect(newAround(200).nextGlance).toBe(200 + GLANCE_MIN)
    expect(GLANCE_MIN).toBe(50)
  })

  it('turns toward a fresh gunshot within 1000u at +36 z, holds 0.25 s, then inhibits looking for 2 to 4 s', () => {
    const a = newAround(0)
    a.nextGlance = 1e9
    const l = newLook()
    lookAround(a, l, ctx({ heard: { pos: [500, 0, 0], tick: 1000, priority: 2 } }), new Rng(1))
    expect(l.spot).toEqual([500, 0, 36])
    expect(l.until).toBe(1000 + LOOK_BUDGET)
    expect(l.hold).toBe(NOISE_HOLD)
    expect(a.inhibitUntil).toBeGreaterThanOrEqual(1000 + 2 * TICK_RATE)
    expect(a.inhibitUntil).toBeLessThanOrEqual(1000 + 4 * TICK_RATE)
    // Inhibited: a second noise does nothing.
    const l2 = newLook()
    lookAround(
      a,
      l2,
      ctx({ tick: 1100, heard: { pos: [0, 500, 0], tick: 1100, priority: 0 } }),
      new Rng(1),
    )
    expect(l2.spot).toBeNull()
  })

  it('the freshness window is 0.5 s: a 50-tick-old gunshot turns the view, a 51-tick-old one does not', () => {
    const fresh = newAround(0)
    fresh.nextGlance = 1e9
    const lf = newLook()
    lookAround(fresh, lf, ctx({ heard: { pos: [500, 0, 0], tick: 950, priority: 2 } }), new Rng(1))
    expect(lf.spot).toEqual([500, 0, 36])
    const stale = newAround(0)
    stale.nextGlance = 1e9
    const ls = newLook()
    lookAround(stale, ls, ctx({ heard: { pos: [500, 0, 0], tick: 949, priority: 2 } }), new Rng(1))
    expect(ls.spot).toBeNull()
  })

  it('ignores a stale noise, a far noise, and no noise', () => {
    for (const heard of [
      { pos: [500, 0, 0] as Vec3, tick: 1000 - NOISE_FRESH - 1, priority: 2 },
      { pos: [1001, 0, 0] as Vec3, tick: 1000, priority: 2 },
    ]) {
      const a = newAround(0)
      a.nextGlance = 1e9
      const l = newLook()
      lookAround(a, l, ctx({ heard }), new Rng(1))
      expect(l.spot).toBeNull()
    }
    const edge = newAround(0)
    edge.nextGlance = 1e9
    const l = newLook()
    lookAround(
      edge,
      l,
      ctx({ heard: { pos: [999, 0, 0], tick: 1000 - NOISE_FRESH, priority: 2 } }),
      new Rng(1),
    )
    expect(l.spot).not.toBeNull() // exactly the freshness limit still counts
  })

  it('only gunfire turns the view: a footstep at the same spot does not, and draws no inhibit roll', () => {
    const a = newAround(0)
    a.nextGlance = 1e9
    const l = newLook()
    let draws = 0
    const rng = new Rng(1)
    lookAround(a, l, ctx({ heard: { pos: [500, 0, 0], tick: 1000, priority: 0 } }), {
      next: () => {
        draws++
        return rng.next()
      },
      range(lo: number, hi: number) {
        return lo + (hi - lo) * this.next()
      },
    } as Rng)
    expect(l.spot).toBeNull()
    expect(a.inhibitUntil).toBe(-1)
    expect(draws).toBe(0)
  })

  it('the noise range is 3D from the feet: 1000u counts, beyond does not, even when flat-near', () => {
    const within = newAround(0)
    within.nextGlance = 1e9
    const lw = newLook()
    lookAround(
      within,
      lw,
      ctx({ heard: { pos: [600, 0, 800], tick: 1000, priority: 2 } }),
      new Rng(1),
    )
    expect(lw.spot).toEqual([600, 0, 836]) // hypot(600, 0, 800) = 1000 exactly, look at +36 z
    const beyond = newAround(0)
    beyond.nextGlance = 1e9
    const lb = newLook()
    lookAround(
      beyond,
      lb,
      ctx({ heard: { pos: [600, 0, 800.1], tick: 1000, priority: 2 } }),
      new Rng(1),
    )
    expect(lb.spot).toBeNull()
  })

  it('a noise behind a wall does not turn the view (CanSeeNoisePosition)', () => {
    const a = newAround(0)
    a.nextGlance = 1e9
    const l = newLook()
    lookAround(
      a,
      l,
      ctx({ heard: { pos: [500, 0, 0], tick: 1000, priority: 2 }, clear: () => false }),
      new Rng(1),
    )
    expect(l.spot).toBeNull()
    expect(a.inhibitUntil).toBe(-1)
  })

  it('looks where it last saw an enemy, just after losing him, holding 2 to 3 s', () => {
    const a = newAround(0)
    a.nextGlance = 1e9
    const l = newLook()
    const chase = { pos: [0, 600, 0] as Vec3, seenAt: 1000 - LAST_ENEMY_FRESH, round: 0 }
    lookAround(a, l, ctx({ chase }), new Rng(1))
    expect(l.spot).toEqual([0, 600, 0])
    expect(l.hold).toBeGreaterThanOrEqual(2 * TICK_RATE)
    expect(l.hold).toBeLessThanOrEqual(3 * TICK_RATE)
    // Too long ago: no look.
    const l2 = newLook()
    lookAround(a, l2, ctx({ chase: { ...chase, seenAt: 1000 - LAST_ENEMY_FRESH - 1 } }), new Rng(1))
    expect(l2.spot).toBeNull()
  })

  it('a fresh last-enemy sighting does not replace a look already running', () => {
    const a = newAround(0)
    a.nextGlance = 1e9
    const l = newLook()
    l.spot = [1, 2, 3]
    lookAround(a, l, ctx({ chase: { pos: [0, 600, 0], seenAt: 1000, round: 0 } }), new Rng(1))
    expect(l.spot).toEqual([1, 2, 3])
  })

  it('does not start a new look while one is running or the view is returning', () => {
    const a = newAround(0)
    a.nextGlance = 0
    const l = newLook()
    l.spot = [1, 2, 3]
    lookAround(a, l, ctx(), new Rng(1))
    expect(l.spot).toEqual([1, 2, 3])
    const l2 = newLook()
    l2.ret = true
    lookAround(a, l2, ctx(), new Rng(1))
    expect(l2.spot).toBeNull()
  })

  it('glances at a node 300 to 1500u away in clear sight, no hold, then waits the gap', () => {
    const a = newAround(0)
    a.nextGlance = 0
    const l = newLook()
    lookAround(a, l, ctx(), new Rng(1))
    expect(l.spot).toEqual([800, 0, 56])
    expect(l.hold).toBe(0)
    expect(a.nextGlance).toBeGreaterThanOrEqual(1000 + GLANCE_MIN)
  })

  it('does not glance before its time', () => {
    const a = newAround(0)
    a.nextGlance = 1001
    const l = newLook()
    lookAround(a, l, ctx(), new Rng(1))
    expect(l.spot).toBeNull()
  })

  it('skips nodes too near, too far, on another floor, or behind a wall, and retries soon', () => {
    const nodes = [
      node(0, 299, 0),
      node(1, 1501, 0),
      { ...node(2, 800, 0), pos: [800, 0, 400] as Vec3 } as NavNode,
      node(3, 0, 800),
    ]
    const a = newAround(0)
    a.nextGlance = 0
    const l = newLook()
    lookAround(a, l, ctx({ graph: graph(nodes), clear: () => false }), new Rng(1))
    expect(l.spot).toBeNull()
    expect(a.nextGlance).toBe(1000 + GLANCE_MIN)
    // Only the walled-off node is excluded by clear: with clear, the lone eligible node is taken.
    const only = [nodes[0], nodes[1], nodes[2], nodes[3]] as NavNode[]
    const l2 = newLook()
    a.nextGlance = 0
    lookAround(a, l2, ctx({ graph: graph(only) }), new Rng(2))
    expect(l2.spot).toEqual([0, 800, 56])
  })

  it('a glance never goes to a node nearer than 300u', () => {
    const a = newAround(0)
    a.nextGlance = 0
    const l = newLook()
    lookAround(a, l, ctx({ graph: graph([node(0, 299, 0)]) }), new Rng(1))
    expect(l.spot).toBeNull()
    a.nextGlance = 0
    lookAround(a, l, ctx({ graph: graph([node(0, 300, 0)]) }), new Rng(1))
    expect(l.spot).toEqual([300, 0, 56])
  })

  it('glance gap is (1 - skill)^4 x 10 to 30 s with a floor of 0.5 s', () => {
    const r = new Rng(3)
    for (let i = 0; i < 50; i++) {
      expect(glanceGap(0, r)).toBeGreaterThanOrEqual(10 * TICK_RATE)
      expect(glanceGap(0, r)).toBeLessThanOrEqual(30 * TICK_RATE)
      expect(glanceGap(1, r)).toBe(GLANCE_MIN)
      const g6 = glanceGap(0.6, r)
      expect(g6).toBeGreaterThanOrEqual(GLANCE_MIN)
      expect(g6).toBeLessThanOrEqual(Math.round(0.4 ** 4 * 30 * TICK_RATE))
    }
    expect(glanceGap(0.3, new Rng(1))).toBeGreaterThan(2 * TICK_RATE) // 0.7^4 = 0.24, so 2.4 to 7.2 s
  })
})
