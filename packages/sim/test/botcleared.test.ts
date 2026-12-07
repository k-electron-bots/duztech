import { describe, expect, it } from 'vitest'
import { botMemOf, botThink } from '../src/bot'
import { CLEAR_SAMPLE_TICKS, clearedFor, huntTarget, noteEntered } from '../src/botcleared'
import { noticeAlways } from '../src/botnoticable'
import { HUNT_GIVE_UP_TICKS, newRoam, roamPlan, roamStep } from '../src/botroam'
import { Game } from '../src/game'
import { loadArena } from '../src/maps/arena'
import { newPlayerMove } from '../src/movement'
import { navFor } from '../src/nav'
import { AREA_COUNT, areaNodes, nodeComponents } from '../src/navcomp'
import { Rng } from '../src/rng'

// Legacy duel setups assume an enemy in view is noticed at once: this suite opts out of the IsNoticable roll (row 1.196).
noticeAlways()

describe('team cleared times and the hunt pick [R]', () => {
  const map = loadArena()
  const g = navFor(map)
  const plan = roamPlan(g)
  const from = areaNodes(g).node[0] as number

  it('each team has its own map, shared by its players, and a game has its own', () => {
    const game = new Game(map, 1)
    expect(clearedFor(game, 'T')).toBe(clearedFor(game, 'T'))
    expect(clearedFor(game, 'T')).not.toBe(clearedFor(game, 'CT'))
    expect(clearedFor(new Game(map, 1), 'T')).not.toBe(clearedFor(game, 'T'))
    expect(clearedFor(game, 'T').length).toBe(g.nodes.length)
  })

  it('the hunt pick is a uniform draw over all .nav areas [R binary] (row 1.223)', () => {
    // cs_bot_hunt.cpp:168-218: the stalest-first loop is overwritten by an unguarded RANDOM_LONG(0, areaCount - 1)
    // draw over TheNavAreaList. Supersedes the waypoint-uniform pin (spec 004 slice 4e): each of the 131 areas is
    // one slot, stood for by the node nearest its centre.
    const an = areaNodes(g)
    expect(an.node.length).toBe(AREA_COUNT)
    expect(AREA_COUNT).toBe(131)
    const counts = new Map<number, number>()
    const N = 26200
    for (let s = 1; s <= N; s++) {
      const t = huntTarget(g, new Rng(s))
      counts.set(t, (counts.get(t) ?? 0) + 1)
    }
    // every area's node is drawn, each about N/131 = 200 times (area-share, not waypoint-share)
    const share = new Map<number, number>()
    for (const n of an.node) share.set(n, (share.get(n) ?? 0) + 1)
    for (const [node, k] of share)
      expect(Math.abs((counts.get(node) ?? 0) - (k * N) / 131)).toBeLessThan(60 * k)
    for (const t of counts.keys()) expect(share.has(t)).toBe(true)
  })

  it('half of the hunt goals are in the other .nav component [R source-read, predicted]', () => {
    const comp = nodeComponents(g)
    const an = areaNodes(g)
    // a bot standing in component c draws a goal in the other component with the areas' share, 64/131 or 67/131
    let other0 = 0
    let other1 = 0
    for (const n of an.node)
      if (comp[n] === 0) other1++
      else other0++
    expect(other0 / an.node.length).toBeGreaterThan(0.45)
    expect(other0 / an.node.length).toBeLessThan(0.55)
    expect(other1 / an.node.length).toBeGreaterThan(0.45)
    expect(other1 / an.node.length).toBeLessThan(0.55)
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
    for (let s = 1; s <= 2000; s++)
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

  it('a bot in the world roams to a drawn area node, not the stalest one [R binary]', () => {
    const game = new Game(map, 3)
    game.awaitingStart = false
    const me = game.addPlayer(1, 'a', 'T', true)
    game.step()
    me.guns[1] = me.guns[1] ?? ({} as never) // armed, so it does not go for a pickup
    // One area node stamped far older than the rest: a stalest-first pick always lands there.
    const cleared = clearedFor(game, 'T')
    cleared.fill(1000)
    const stalest = areaNodes(g).node[AREA_COUNT - 1] as number
    cleared[stalest] = 0
    const mem = botMemOf(me)
    if (mem) mem.roam.target = -1
    botThink(game, me, new Rng(1), 0.6)
    const target = botMemOf(me)?.roam.target as number
    expect(Array.from(areaNodes(g).node)).toContain(target)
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
