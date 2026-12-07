import { describe, expect, it } from 'vitest'
import { botMemOf, botThink } from '../src/bot'
import { newPlayerMove } from '../src/movement'
import { newRoam, roamStep } from '../src/botroam'
import { CLEAR_SAMPLE_TICKS, clearedFor, huntTarget, noteEntered } from '../src/botcleared'
import navComponents from '../src/maps/arena-nav-components.json'
import { areaGoalNodes, nodeComponents } from '../src/navcomp'
import { Game } from '../src/game'
import { loadArena } from '../src/maps/arena'
import { navFor } from '../src/nav'
import { HUNT_GIVE_UP_TICKS, roamPlan } from '../src/botroam'
import { Rng } from '../src/rng'
import { noticeAlways } from '../src/botnoticable'

// Legacy duel setups assume an enemy in view is noticed at once: this suite opts out of the IsNoticable roll (row 1.196).
noticeAlways()

describe('team cleared times and the hunt pick [R]', () => {
  const map = loadArena()
  const g = navFor(map)
  const plan = roamPlan(g)
  const from = areaGoalNodes(g).find((n) => n >= 0) as number // a node some area's draw lands on

  it('each team has its own map, shared by its players, and a game has its own', () => {
    const game = new Game(map, 1)
    expect(clearedFor(game, 'T')).toBe(clearedFor(game, 'T'))
    expect(clearedFor(game, 'T')).not.toBe(clearedFor(game, 'CT'))
    expect(clearedFor(new Game(map, 1), 'T')).not.toBe(clearedFor(game, 'T'))
    expect(clearedFor(game, 'T').length).toBe(g.nodes.length)
  })

  it('the hunt pick is a uniform draw over the 131 .nav areas, not over waypoints [R binary]', () => {
    // cs_bot_hunt.cpp:197-211: an unguarded RANDOM_LONG(0, areaCount - 1) over the whole TheNavAreaList overwrites the stalest-first
    // pick. Large areas must not be drawn more often (the waypoint-uniform draw gave a T bot 62.0% cross-component vs 64/131 = 48.9%).
    const goals = areaGoalNodes(g)
    expect(goals.length).toBe(131)
    // self-coverage: every area has a goal node, in the area's own component (floor 125 of 131 so the pin cannot pass on a stub)
    const compOf = nodeComponents(g)
    const areaComp = navComponents.areas.map((a) => a[1] as number)
    expect(goals.filter((n) => n >= 0).length).toBeGreaterThanOrEqual(125)
    goals.forEach((n, i) => {
      if (n >= 0) expect(compOf[n]).toBe(areaComp[i])
    })
    // chi-square of the draws against uniform-over-areas (nodes shared by k areas expect k/131). Fixed stream, p floor 0.001
    // (Wilson-Hilferty critical value, z = 3.09), set before the run.
    const exp = new Map<number, number>()
    for (const n of goals) if (n >= 0) exp.set(n, (exp.get(n) ?? 0) + 1)
    const valid = [...exp.values()].reduce((x, y) => x + y, 0)
    const N = 26200
    const rng = new Rng(7)
    const obs = new Map<number, number>()
    for (let i = 0; i < N; i++) {
      const t = huntTarget(g, rng)
      obs.set(t, (obs.get(t) ?? 0) + 1)
    }
    for (const t of obs.keys()) expect(exp.has(t)).toBe(true)
    let chi = 0
    for (const [n, k] of exp) chi += ((obs.get(n) ?? 0) - (N * k) / valid) ** 2 / ((N * k) / valid)
    const df = exp.size - 1
    const crit = df * (1 - 2 / (9 * df) + 3.09 * Math.sqrt(2 / (9 * df))) ** 3
    console.log(`HUNT chi-square ${chi.toFixed(1)} df ${df} critical(p=0.001) ${crit.toFixed(1)} N ${N}`)
    expect(chi).toBeLessThan(crit)
  })

  it('the goal table follows the graph it is given: goals are valid node ids of that graph, and another graph does not reuse the cached table', () => {
    // A re-cut graph (e.g. #666) numbers its nodes differently. Fake graph: every other node, renumbered 0..n-1.
    const base = areaGoalNodes(g)
    const half = g.nodes.filter((n) => n.id % 2 === 0).map((n, i) => ({ ...n, id: i }))
    const other = { ...g, nodes: half } as unknown as typeof g
    const goals = areaGoalNodes(other)
    expect(goals.length).toBe(131)
    const comps = nodeComponents(other)
    const areaComp = navComponents.areas.map((a) => a[1] as number)
    goals.forEach((n, i) => {
      expect(n).toBeGreaterThanOrEqual(0)
      expect(n).toBeLessThan(half.length)
      expect(comps[n]).toBe(areaComp[i])
    })
    expect(goals).not.toEqual(base) // node ids differ, so a reused table would be wrong
    expect(areaGoalNodes(g)).toBe(base) // and the original graph keeps its own table
    expect(huntTarget(other, new Rng(3))).toBeLessThan(half.length)
    for (const n of base) expect(g.nodes[n]).toBeDefined()
  })

  it('the goal node stays on the area tier: within 36 u of the area centre height, so a below-lip area is not sent onto the lip', () => {
    // Measured: 0 of 131 goals are more than 36 u from the centre z (an xy-only nearest node would put 4 areas 40-56 u off, e.g. the
    // z -64 floor areas onto the z 0 lip: areas 166, 191, 294, 316).
    const goals = areaGoalNodes(g)
    navComponents.areas.forEach((a, i) => {
      const cz = ((a[4] as number) + (a[7] as number)) / 2
      expect(Math.abs((g.nodes[goals[i] as number] as { pos: number[] }).pos[2] - cz)).toBeLessThanOrEqual(36)
    })
    // known below-lip areas keep their tier (dropping the z weight puts them on z 0 or -32 instead)
    for (const [id, z] of [[166, -32], [191, -64], [294, -32], [316, -32]] as const) {
      const i = navComponents.areas.findIndex((a) => a[0] === id)
      expect((g.nodes[goals[i] as number] as { pos: number[] }).pos[2]).toBeCloseTo(z, 0)
    }
  })

  it('cross-component share of hunt draws is within 5 pp of the exact area fraction, for both teams, over 10000 draws', () => {
    const compOf = nodeComponents(g)
    const share = (botComp: number, seed: number) => {
      const rng = new Rng(seed)
      let cross = 0
      for (let i = 0; i < 10000; i++) if (compOf[huntTarget(g, rng)] !== botComp) cross++
      return cross / 10000
    }
    // T bot (component 1) crosses to the 64 component-0 areas, CT bot (component 0) to the 67 component-1 areas
    expect(Math.abs(share(1, 11) - 64 / 131)).toBeLessThan(0.05)
    expect(Math.abs(share(0, 12) - 67 / 131)).toBeLessThan(0.05)
    // mutant (run by hand): a draw that lands on a T-half area one time in five moves the T share to 39% and fails this check
  })

  it('roaming ignores the cleared stamps: the same draw whatever the ages [R binary]', () => {
    const fp = (g.nodes[from] as { pos: [number, number, number] }).pos
    const run = (fill: (i: number) => number) => {
      const cleared = new Int32Array(g.nodes.length)
      for (let i = 0; i < cleared.length; i++) cleared[i] = fill(i)
      const m = newPlayerMove(fp)
      m.onGround = true
      const mem = newRoam(map)
      roamStep(map, m, mem, 1000, new Rng(1), -1, undefined, cleared)
      return mem.target
    }
    expect(run(() => 500)).toBeGreaterThanOrEqual(0)
    expect(run(() => 500)).toBe(run((i) => i * 7)) // a stalest-first pick would follow the ramp
    expect(run(() => 500)).toBe(run((i) => 10000 - i * 13))
  })

  it('30 s into a hunt the target is dropped for a fresh pick (give-up, cs_bot_hunt.cpp:49-58)', () => {
    expect(HUNT_GIVE_UP_TICKS).toBe(3000)
    const cleared = new Int32Array(g.nodes.length).fill(500)
    const fp = (g.nodes[from] as { pos: [number, number, number] }).pos
    const m = newPlayerMove(fp)
    m.onGround = true
    const mem = newRoam(map)
    roamStep(map, m, mem, 1000, new Rng(1), -1, undefined, cleared)
    expect(mem.huntSince).toBe(1000)
    roamStep(map, m, mem, 1000 + HUNT_GIVE_UP_TICKS - 1, new Rng(2), -1, undefined, cleared)
    expect(mem.huntSince).toBe(1000) // 29.99 s: still the same episode
    roamStep(map, m, mem, 1000 + HUNT_GIVE_UP_TICKS, new Rng(3), -1, undefined, cleared)
    expect(mem.huntSince).toBe(1000) // exactly 30.00 s: the source gives up on strict > 30.0f only (:53)
    roamStep(map, m, mem, 1000 + HUNT_GIVE_UP_TICKS + 1, new Rng(4), -1, undefined, cleared)
    expect(mem.huntSince).toBe(1001 + HUNT_GIVE_UP_TICKS) // 30.01 s: gave up, re-picked, timer restarted
  })

  it('a goal (chase, clue, pickup, camp) is not hunting: the give-up timer resets', () => {
    const cleared = new Int32Array(g.nodes.length).fill(500)
    const fp = (g.nodes[from] as { pos: [number, number, number] }).pos
    const m = newPlayerMove(fp)
    m.onGround = true
    const mem = newRoam(map)
    roamStep(map, m, mem, 1000, new Rng(1), -1, undefined, cleared)
    expect(mem.huntSince).toBe(1000)
    const goal = plan.waypoints[plan.waypoints.length - 1] as number
    roamStep(map, m, mem, 1001, new Rng(2), goal, undefined, cleared)
    expect(mem.huntSince).toBe(-1)
  })

  it('entering a node clears it for the team, once per entry', () => {
    const cleared = new Int32Array(g.nodes.length).fill(-1)
    const last = { node: -1 }
    const n = plan.waypoints[3] as number
    const pos = (g.nodes[n] as { pos: [number, number, number] }).pos
    noteEntered(g, cleared, last, pos, 77)
    expect(last.node).toBe(n)
    expect(cleared[n]).toBe(77)
    noteEntered(g, cleared, last, pos, 99) // still in the same node: no new stamp
    expect(cleared[n]).toBe(77)
  })

  it('pins the sample step', () => {
    expect(CLEAR_SAMPLE_TICKS).toBe(10)
  })

  it('a living bot clears the node it stands on for its own team only, within one sample step', () => {
    const game = new Game(map, 3)
    game.awaitingStart = false
    const me = game.addPlayer(1, 'a', 'T', true)
    game.addPlayer(101, 'b', 'CT', true)
    game.step()
    const rng = new Rng(1)
    for (let t = 0; t < 4 * CLEAR_SAMPLE_TICKS; t++) {
      botThink(game, me, rng, 0.6)
      game.step()
    }
    const mem = botMemOf(me)
    const node = mem?.lastClear.node as number
    expect(node).toBeGreaterThanOrEqual(0)
    expect(clearedFor(game, 'T')[node]).toBeGreaterThan(0)
    expect(Array.from(clearedFor(game, 'CT')).some((v) => v >= 0)).toBe(false) // the CT bot did not think, nothing cleared for CT
  })

  it('drawing the node the bot stands on completes instantly and re-picks next tick', () => {
    // Mirrors cs_bot_hunt.cpp:171: the source re-picks when GetLastKnownArea() == m_huntArea.
    const cleared = new Int32Array(g.nodes.length).fill(0)
    const fp = (g.nodes[from] as { pos: [number, number, number] }).pos
    let seed = -1
    for (let s = 1; s <= 5000; s++)
      if (huntTarget(g, new Rng(s)) === from) {
        seed = s
        break
      }
    expect(seed).toBeGreaterThan(0)
    const m = newPlayerMove(fp)
    m.onGround = true
    const mem = newRoam(map)
    roamStep(map, m, mem, 1000, new Rng(seed), -1, undefined, cleared)
    expect(mem.target).toBe(-1)
    expect(mem.agent).toBeNull()
  })

  it('a bot in the world roams to a drawn area goal, not the stalest one [R binary]', () => {
    const game = new Game(map, 3)
    game.awaitingStart = false
    const me = game.addPlayer(1, 'a', 'T', true)
    game.step()
    me.guns[1] = me.guns[1] ?? ({} as never) // armed, so it does not go for a pickup
    // One waypoint stamped far older than the rest: a stalest-first pick always lands there.
    const cleared = clearedFor(game, 'T')
    cleared.fill(1000)
    const goals = areaGoalNodes(g).filter((n) => n >= 0)
    const stalest = goals[goals.length - 1] as number
    cleared[stalest] = 0
    const mem = botMemOf(me)
    if (mem) mem.roam.target = -1
    botThink(game, me, new Rng(1), 0.6)
    const target = botMemOf(me)?.roam.target as number
    expect(goals).toContain(target)
    expect(target).not.toBe(stalest) // a stalest-first pick fails here: the reference hunts at random
  })

  it('a bot that dies and respawns clears its node again', () => {
    const game = new Game(map, 3)
    game.awaitingStart = false
    const me = game.addPlayer(1, 'a', 'T', true)
    game.step()
    for (let t = 0; t < 2 * CLEAR_SAMPLE_TICKS; t++) {
      botThink(game, me, new Rng(1), 0.6)
      game.step()
    }
    me.alive = false
    botThink(game, me, new Rng(1), 0.6)
    expect(botMemOf(me)?.lastClear.node).toBe(-1)
  })
})

describe('botThink hunt give-up wiring [R]', () => {
  const wmap = loadArena()
  const setup = () => {
    const game = new Game(wmap, 3)
    game.awaitingStart = false
    const me = game.addPlayer(1, 'a', 'T', true)
    game.step()
    me.guns[1] = me.guns[1] ?? ({} as never)
    clearedFor(game, 'T').fill(game.tick)
    botThink(game, me, new Rng(1), 0.6) // creates the bot memory
    return { game, me, mem: botMemOf(me) as NonNullable<ReturnType<typeof botMemOf>> }
  }

  it('a hunt that has run 30 s in botThink drops the target and restarts the timer (cs_bot_hunt.cpp:49-58)', () => {
    const { game, me, mem } = setup()
    mem.roam.huntSince = game.tick - HUNT_GIVE_UP_TICKS - 1 // past the strict 30.0f boundary (:53)
    mem.roam.target = -1
    botThink(game, me, new Rng(2), 0.6)
    expect(mem.roam.huntSince).toBe(game.tick)
    expect(mem.roam.target).toBeGreaterThanOrEqual(0)
  })

  it('a camp hold is not hunting: the give-up timer resets', () => {
    const { game, me, mem } = setup()
    mem.camp.round = game.freezeUntilTick
    mem.camp.state = 'hold'
    mem.camp.until = game.tick + 1000
    mem.roam.huntSince = 12345
    botThink(game, me, new Rng(2), 0.6)
    expect(mem.roam.huntSince).toBe(-1)
  })

  it('retreating from a fight is not hunting: the give-up timer resets', () => {
    const { game, me, mem } = setup()
    const foe = game.addPlayer(2, 'b', 'CT', false)
    game.step() // spawns the enemy
    me.move.pos = [-1544, -1030, 224]
    me.move.yaw = 90
    foe.move.pos = [-1544, -630, 224]
    mem.attack.retreatUntil = game.tick + 100
    mem.roam.huntSince = 12345
    botThink(game, me, new Rng(2), 0.6)
    expect(mem.roam.huntSince).toBe(-1)
  })

  it('fighting an enemy in sight is not hunting: the give-up timer resets', () => {
    const { game, me, mem } = setup()
    const foe = game.addPlayer(2, 'b', 'CT', false)
    game.step() // spawns the enemy
    // In plain view 400u ahead of the bot (the fight-brake test's plateau line of sight).
    me.move.pos = [-1544, -1030, 224]
    me.move.yaw = 90
    foe.move.pos = [-1544, -630, 224]
    mem.roam.huntSince = 12345
    botThink(game, me, new Rng(2), 0.6)
    expect(mem.roam.huntSince).toBe(-1)
  })
})
