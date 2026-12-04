import { describe, expect, it } from 'vitest'
import { botMemOf, botThink } from '../src/bot'
import { newPlayerMove } from '../src/movement'
import { newRoam, roamStep } from '../src/botroam'
import { CLEAR_SAMPLE_TICKS, clearedFor, noteEntered, oldestWaypoint } from '../src/botcleared'
import { Game } from '../src/game'
import { loadArena } from '../src/maps/arena'
import { navFor } from '../src/nav'
import { roamPlan } from '../src/botroam'
import { Rng } from '../src/rng'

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

  it('picks the reachable waypoint cleared longest ago, never the one the bot is on', () => {
    const cleared = new Int32Array(g.nodes.length).fill(500)
    const cost = g.costsFrom(from)
    const reach = plan.waypoints.filter((id) => id !== from && Number.isFinite(cost[id] as number))
    expect(reach.length).toBeGreaterThan(3)
    const target = reach[2] as number
    cleared[target] = 10
    cleared[from] = 0 // oldest of all, but it is where the bot is
    expect(oldestWaypoint(g, plan, from, cleared, 1000, new Rng(1))).toBe(target)
    cleared[target] = 400
    cleared[reach[1] as number] = 20
    expect(oldestWaypoint(g, plan, from, cleared, 1000, new Rng(1))).toBe(reach[1])
  })

  it('an unreachable waypoint is not picked however old it is', () => {
    const cleared = new Int32Array(g.nodes.length).fill(500)
    const cost = g.costsFrom(from)
    const dead = plan.waypoints.find((id) => !Number.isFinite(cost[id] as number))
    const ok = plan.waypoints.find(
      (id) => id !== from && Number.isFinite(cost[id] as number),
    ) as number
    if (dead !== undefined) cleared[dead] = -100000
    cleared[ok] = 0
    expect(oldestWaypoint(g, plan, from, cleared, 1000, new Rng(1))).toBe(ok)
  })

  it('ties are broken by the draw, so a fresh team does not all pick one node [U]', () => {
    const cleared = new Int32Array(g.nodes.length).fill(-1)
    const picks = new Set<number>()
    for (let s = 1; s <= 30; s++) picks.add(oldestWaypoint(g, plan, from, cleared, 0, new Rng(s)))
    expect(picks.size).toBeGreaterThan(5)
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

  it('roaming with a cleared map heads for the stalest waypoint; without one it draws as before', () => {
    const cleared = new Int32Array(g.nodes.length).fill(900)
    const cost = g.costsFrom(from)
    const reach = plan.waypoints.filter((id) => id !== from && Number.isFinite(cost[id] as number))
    const target = reach[reach.length - 1] as number
    cleared[target] = 5
    const fp = (g.nodes[from] as { pos: [number, number, number] }).pos
    const m = newPlayerMove(fp)
    m.onGround = true
    const mem = newRoam(map)
    roamStep(map, m, mem, 1000, new Rng(1), -1, undefined, cleared)
    expect(mem.target).toBe(target)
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

  it('with no way to any waypoint nothing is picked', () => {
    const cleared = new Int32Array(g.nodes.length).fill(0)
    expect(
      oldestWaypoint(g, plan, from, cleared, 1000, new Rng(1), () => Number.POSITIVE_INFINITY),
    ).toBe(-1)
  })

  it('a bot in the world roams to the stalest waypoint of its team map', () => {
    const game = new Game(map, 3)
    game.awaitingStart = false
    const me = game.addPlayer(1, 'a', 'T', true)
    game.step()
    me.guns[1] = me.guns[1] ?? ({} as never) // armed, so it does not go for a pickup
    const cleared = clearedFor(game, 'T')
    cleared.fill(game.tick)
    botThink(game, me, new Rng(1), 0.6)
    const start = g.nearest(me.move.pos, 96)
    const cost = g.costsFrom(start)
    const target = plan.waypoints.find(
      (id) => id !== start && Number.isFinite(cost[id] as number),
    ) as number
    cleared[target] = -1
    const mem = botMemOf(me)
    if (mem) mem.roam.target = -1
    botThink(game, me, new Rng(1), 0.6)
    expect(botMemOf(me)?.roam.target).toBe(target)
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
