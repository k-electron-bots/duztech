import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cadenceEveryFrame, cadenceReset } from './support/cadence-seam'
import { botMemOf, botThink } from '../src/bot'
import { newPlayerMove } from '../src/movement'
import { newRoam, roamStep } from '../src/botroam'
import { CLEAR_SAMPLE_TICKS, clearedFor, huntTarget, noteEntered } from '../src/botcleared'
import { Game, type Player } from '../src/game'
import { frameTime, spawnCadence, stepCadence } from '../src/botcadence'
import { loadArena } from '../src/maps/arena'
import { navFor } from '../src/nav'
import { HUNT_GIVE_UP_TICKS, roamPlan } from '../src/botroam'
import { Rng } from '../src/rng'
import { noticeAlways } from '../src/botnoticable'

// Decision-logic breadth: every tick is a full Update (test seam); the real-cadence headline is in the last describe.
beforeEach(() => cadenceEveryFrame())
afterEach(() => cadenceReset())

// Legacy duel setups assume an enemy in view is noticed at once: this suite opts out of the IsNoticable roll (row 1.196).
noticeAlways()

describe('team cleared times and the hunt pick [R]', () => {
  const map = loadArena()
  const g = navFor(map)
  const plan = roamPlan(g)
  const from = plan.waypoints[0] as number

  it('each team has its own map, shared by its players, and a game has its own', () => {
    const game = new Game(map, 1)
    expect(clearedFor(game, 'T')).toBe(clearedFor(game, 'T'))
    expect(clearedFor(game, 'T')).not.toBe(clearedFor(game, 'CT'))
    expect(clearedFor(new Game(map, 1), 'T')).not.toBe(clearedFor(game, 'T'))
    expect(clearedFor(game, 'T').length).toBe(g.nodes.length)
  })

  it('the hunt pick is a uniform draw over the waypoints [R binary]', () => {
    // cs_bot_hunt.cpp:174-211: the stalest-first loop is overwritten by an unguarded
    // RANDOM_LONG(0, areaCount - 1) draw, so the reference hunts at random (the binary is the
    // oracle). Waypoints stand for its areas (spec 004 slice 4e); the bot's own node is not
    // excluded - the source re-picks next update when the pick is where it stands.
    expect(plan.waypoints.length).toBeGreaterThan(3)
    const picks = new Set<number>()
    for (let s = 1; s <= 40; s++) picks.add(huntTarget(plan, new Rng(s)))
    expect(picks.size).toBeGreaterThan(5)
    for (const t of picks) expect(plan.waypoints).toContain(t)
    expect(huntTarget({ waypoints: [] }, new Rng(1))).toBe(-1)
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
      if (huntTarget(plan, new Rng(s)) === from) {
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

  it('a bot in the world roams to a drawn waypoint, not the stalest one [R binary]', () => {
    const game = new Game(map, 3)
    game.awaitingStart = false
    const me = game.addPlayer(1, 'a', 'T', true)
    game.step()
    me.guns[1] = me.guns[1] ?? ({} as never) // armed, so it does not go for a pickup
    // One waypoint stamped far older than the rest: a stalest-first pick always lands there.
    const cleared = clearedFor(game, 'T')
    cleared.fill(1000)
    const stalest = plan.waypoints[plan.waypoints.length - 1] as number
    cleared[stalest] = 0
    const mem = botMemOf(me)
    if (mem) mem.roam.target = -1
    botThink(game, me, new Rng(1), 0.6)
    const target = botMemOf(me)?.roam.target as number
    expect(plan.waypoints).toContain(target)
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

describe('real cadence (seam off): node clearing is once per Update call (cs_bot_update.cpp:288-298)', () => {
  beforeEach(() => cadenceReset())
  it('a roaming bot clears nodes for its team, and only on Update frames', () => {
    const g = new Game(loadArena(), 3)
    g.awaitingStart = false
    g.addPlayer(1, 'a', 'T', true)
    g.step()
    const a = g.players.get(1) as Player
    const rng = new Rng(2)
    const first = g.tick
    const stamps = new Set<number>()
    const full = new Set<number>()
    const c = spawnCadence(frameTime(first))
    for (let t = 0; t < 900; t++) {
      if (stepCadence(c, frameTime(g.tick)).full) full.add(g.tick)
      botThink(g, a, rng, 0.6)
      for (const v of clearedFor(g, 'T')) if (v >= 0) stamps.add(v)
      g.step()
    }
    expect(stamps.size).toBeGreaterThan(2)
    for (const tk of stamps) expect(full.has(tk) || tk <= first).toBe(true)
  })
})
