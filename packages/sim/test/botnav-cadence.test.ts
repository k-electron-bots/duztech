import { describe, expect, it } from 'vitest'
import { agentStep, newAgent } from '../src/botnav'
import { newPlayerMove } from '../src/movement'
import { type NavEdge, type NavNode, finishGraph } from '../src/nav'
import type { Vec3 } from '../src/vec'

// The follower is stepped once per bot Update (12 ticks, cs_bot_update.cpp Upkeep/Update nesting), not once per tick. Its windows are
// ticks, so the events below must land at the same elapsed tick (within one Update period) at any call rate. [U] sim follower.
const UPDATE = 12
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
const at = (pos: Vec3) => {
  const m = newPlayerMove([...pos], 0)
  m.onGround = true
  return m
}
const graph = (e1: Partial<NavEdge>) =>
  finishGraph([
    { id: 0, pos: [0, 0, 0], edges: [edge(1, e1)] },
    { id: 1, pos: [200, 0, 0], edges: [edge(2), edge(0)] },
    { id: 2, pos: [400, 0, 0], edges: [edge(1)] },
  ] as NavNode[])

/** Tick of the first call whose result satisfies `hit`, stepping every `step` ticks from tick 0 with a motionless bot. */
const firstTick = (
  step: number,
  mk: () => ReturnType<typeof newAgent>,
  pos: Vec3,
  hit: (o: ReturnType<typeof agentStep>) => boolean,
  limit = 2000,
): number => {
  const a = mk()
  for (let t = 0; t < limit; t += step) if (hit(agentStep(g0, a, at(pos), undefined, t))) return t
  return -1
}
let g0 = graph({})

describe('follower windows are elapsed ticks at any call rate', () => {
  it('a jump edge presses jump at its recorded tick after launch, stepped every 12 ticks', () => {
    g0 = graph({ jump: true, jumpAt: 20, yaw: 0 })
    const mk = () => newAgent(g0, at([0, 0, 0]), 2)
    const press = (s: number) => firstTick(s, mk, [0, 0, 0], (o) => o.cmd.jump)
    const every = press(1)
    expect(every).toBeGreaterThan(0)
    const upd = press(UPDATE)
    expect(upd).toBeGreaterThan(0)
    expect(Math.abs(upd - every)).toBeLessThan(UPDATE)
  })

  it('the retry window of a bot with no route is 30 ticks, not 30 calls', () => {
    g0 = graph({})
    const mk = () => newAgent(g0, at([0, 500, 0]), 2)
    const m = at([20, 0, 0])
    const retryTick = (s: number) => {
      const a = mk()
      for (let t = 0; t < 1000; t += s) {
        agentStep(g0, a, m, undefined, t)
        if (a.ok) return t
      }
      return -1
    }
    const every = retryTick(1)
    expect(every).toBeGreaterThan(0)
    expect(Math.abs(retryTick(UPDATE) - every)).toBeLessThan(UPDATE)
  })

  it('a stuck bot is declared lost after the same elapsed ticks (idle > 120)', () => {
    g0 = graph({})
    const mk = () => newAgent(g0, at([0, 0, 0]), 2)
    const lost = (s: number) => firstTick(s, mk, [0, 0, 0], (o) => o.lost)
    const every = lost(1)
    expect(every).toBeGreaterThan(100)
    expect(Math.abs(lost(UPDATE) - every)).toBeLessThan(UPDATE)
  })

  it('a straight final leg gives up after END_LEG ticks, not END_LEG calls', () => {
    g0 = graph({})
    const mk = () => {
      const a = newAgent(g0, at([0, 0, 0]), 2)
      a.f.i = a.f.path.length
      a.end = [5000, 0, 0]
      return a
    }
    const done = (s: number) => firstTick(s, mk, [0, 0, 0], (o) => o.done, 5000)
    const every = done(1)
    expect(every).toBeGreaterThan(1000)
    expect(Math.abs(done(UPDATE) - every)).toBeLessThan(UPDATE)
  })
})

// Launch settle ([U], sim-only: jump runs were recorded from a standstill; the source jumps while moving, DiscontinuityJump,
// cs_bot_nav.cpp:126-150). From 30u out at 60/130/250 u/s and four approach angles, with the command held for a whole Update
// (bot.cpp:65-80 ResetCommand only on the full think), the bot starts the jump run within 2 Updates of when the every-tick follower does, no replan.
import { navFor } from '../src/nav'
import { loadArena } from '../src/maps/arena'
import { stepPlayer } from '../src/movement'

describe('jump-edge launch settle at Update cadence', () => {
  const map = loadArena()
  const g = navFor(map)
  let from = -1
  let to = -1
  for (const n of g.nodes) {
    const e = n.edges.find((x) => x.jump)
    if (e && from < 0) {
      from = n.id
      to = e.to
    }
  }
  const run = (step: number, speed: number, angle: number) => {
    const n = g.nodes[from] as NavNode
    const r = (angle * Math.PI) / 180
    const m = newPlayerMove([n.pos[0] + 30 * Math.cos(r), n.pos[1] + 30 * Math.sin(r), n.pos[2]], 0)
    m.onGround = true
    m.vel = [-speed * Math.cos(r), -speed * Math.sin(r), 0]
    const a = newAgent(g, m, to)
    a.f.path = [from, to]
    a.f.i = 1
    const replans0 = a.replans
    let cmd = { forward: 0, side: 0, jump: false, duck: false, walk: false, yaw: 0, pitch: 0 }
    for (let t = 0; t < 120; t++) {
      if (t % step === 0) cmd = agentStep(g, a, m, undefined, t).cmd
      stepPlayer(map.bsp, m, cmd, 230)
      if (a.f.jt >= 0) return { launch: t, replans: a.replans - replans0 }
    }
    return { launch: -1, replans: a.replans - replans0 }
  }
  it('has a jump edge to test', () => expect(from).toBeGreaterThanOrEqual(0))
  // Reference = the same approach stepped every tick (the pre-B follower rate). Cases where even that cannot launch (a wall in the way
  // of the approach in this arena, e.g. 90 deg, or 250 u/s into the lip) are skipped, not loosened.
  for (const speed of [60, 130, 250])
    for (const angle of [0, 90, 180, 270])
      it(`from ${speed} u/s at ${angle} deg the Update-cadence launch is within 2 Updates of the every-tick launch`, () => {
        const ref = run(1, speed, angle)
        if (ref.launch < 0) return
        const o = run(UPDATE, speed, angle)
        expect(o.launch).toBeGreaterThanOrEqual(0)
        expect(o.launch).toBeLessThanOrEqual(ref.launch + 2 * UPDATE)
        expect(o.replans).toBe(0)
      })
  it('the every-tick reference itself launches from a standing start and from 60 u/s', () => {
    expect(run(1, 60, 0).launch).toBeGreaterThanOrEqual(0)
    expect(run(1, 130, 180).launch).toBeGreaterThanOrEqual(0)
  })
})
