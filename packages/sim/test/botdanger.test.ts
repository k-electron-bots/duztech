import { describe, expect, it } from 'vitest'
import { botMemOf, botThink } from '../src/bot'
import { newAgent } from '../src/botnav'
import { newRoam, pickWaypoint, roamPlan, roamStep } from '../src/botroam'
import { senseOf } from '../src/botsense'
import {
  DANGER_HALF_LIFE_SECONDS,
  DANGER_RADIUS,
  DANGER_RISE,
  addDeath,
  areaDanger,
  dangerCost,
  dangerFor,
  decayTo,
  newDangerMap,
} from '../src/botdanger'
import { botHear } from '../src/botsense'
import { TICK_RATE } from '../src/constants'
import { Game } from '../src/game'
import { newGun } from '../src/gun'
import { loadArena } from '../src/maps/arena'
import { newPlayerMove } from '../src/movement'
import { type NavEdge, type NavNode, finishGraph, navFor } from '../src/nav'
import { Rng } from '../src/rng'

const edge = (to: number, cost: number): NavEdge => ({
  to,
  cost,
  jump: false,
  jumpAt: 0,
  duckAt: -1,
  yaw: 0,
  risky: false,
})
/** Diamond: 0 (0,0) to 3 (500,0) by way of 1 (200,60) (short) or 2 (200,-300) (longer). All on one floor. */
const diamond = () => {
  const pos: [number, number, number][] = [
    [0, 0, 0],
    [200, 60, 0],
    [200, -300, 0],
    [500, 0, 0],
  ]
  const nodes: NavNode[] = pos.map((p, id) => ({ id, pos: p, edges: [] }))
  const link = (a: number, b: number) => {
    const c = Math.hypot(pos[a][0] - pos[b][0], pos[a][1] - pos[b][1])
    nodes[a].edges.push(edge(b, c))
    nodes[b].edges.push(edge(a, c))
  }
  link(0, 1)
  link(1, 3)
  link(0, 2)
  link(2, 3)
  return finishGraph(nodes)
}

const atNode = (game: Game): [number, number, number] => {
  const p = navFor(game.map).nodes[100]?.pos as [number, number, number]
  return [p[0], p[1], p[2]]
}

describe('danger layer', () => {
  it('pins the design constants [U]', () => {
    expect([DANGER_RADIUS, DANGER_RISE, DANGER_HALF_LIFE_SECONDS]).toEqual([300, 0.5, 30])
  })
  it('a death raises danger near it with a linear falloff and leaves far nodes at 0', () => {
    const g = diamond()
    const dm = newDangerMap(g.nodes.length)
    addDeath(dm, g, [200, 60, 0], 0)
    expect(areaDanger(dm, 1)).toBeCloseTo(DANGER_RISE, 6)
    // node 0 is 208.8u away
    const d0 = Math.hypot(200, 60)
    expect(areaDanger(dm, 0)).toBeCloseTo(DANGER_RISE * (1 - d0 / DANGER_RADIUS), 5)
    expect(areaDanger(dm, 2)).toBe(0) // 360u away, outside the radius
    expect(areaDanger(dm, 3)).toBe(0)
  })
  it('a death outside the radius does nothing and danger caps at 1', () => {
    const g = diamond()
    const dm = newDangerMap(g.nodes.length)
    addDeath(dm, g, [200, 60 + DANGER_RADIUS + 1, 0], 0)
    for (let i = 0; i < 4; i++) expect(areaDanger(dm, i)).toBe(0)
    for (let i = 0; i < 10; i++) addDeath(dm, g, [200, 60, 0], 0)
    expect(areaDanger(dm, 1)).toBe(1)
  })
  it('danger on another floor is not raised', () => {
    const g = diamond()
    const dm = newDangerMap(g.nodes.length)
    addDeath(dm, g, [200, 60, 200], 0)
    expect(areaDanger(dm, 1)).toBe(0)
  })
  it('danger halves over the half-life and is read at the tick it is asked for', () => {
    const g = diamond()
    const dm = newDangerMap(g.nodes.length)
    addDeath(dm, g, [200, 60, 0], 0)
    decayTo(dm, DANGER_HALF_LIFE_SECONDS * TICK_RATE)
    expect(areaDanger(dm, 1)).toBeCloseTo(DANGER_RISE / 2, 3)
    decayTo(dm, DANGER_HALF_LIFE_SECONDS * TICK_RATE * 2)
    expect(areaDanger(dm, 1)).toBeCloseTo(DANGER_RISE / 4, 3)
  })
  it('edge cost is zero without danger and follows (1 - 0.95 aggression) x 100 x danger x length', () => {
    const g = diamond()
    const dm = newDangerMap(g.nodes.length)
    const calm = dangerCost(dm, g, 0.5, 0)
    expect(calm(0, 1)).toBe(0)
    for (let i = 0; i < 10; i++) addDeath(dm, g, [200, 60, 0], 0)
    const len = Math.hypot(200, 60)
    expect(dangerCost(dm, g, 0.5, 0)(0, 1)).toBeCloseTo(len * (1 - 0.95 * 0.5) * 100, 3)
    expect(dangerCost(dm, g, 1, 0)(0, 1)).toBeCloseTo(len * 0.05 * 100, 3)
    expect(dangerCost(dm, g, 0, 0)(0, 1)).toBeCloseTo(len * 100, 3)
  })
  it('routes around a dangerous node when a way round exists, and still goes when none does', () => {
    const g = diamond()
    const dm = newDangerMap(g.nodes.length)
    expect(g.path(0, 3)).toEqual([0, 1, 3])
    for (let i = 0; i < 10; i++) addDeath(dm, g, [200, 60, 0], 0)
    const extra = dangerCost(dm, g, 0.5, 0)
    expect(g.path(0, 3, undefined, extra)).toEqual([0, 2, 3])
    // both ways dangerous: the cheapest still returns a route
    for (let i = 0; i < 10; i++) addDeath(dm, g, [200, -300, 0], 0)
    expect(g.path(0, 3, undefined, dangerCost(dm, g, 0.5, 0))).not.toBeNull()
    // the destination itself being dangerous does not block it
    expect(g.path(0, 1, undefined, extra)).toEqual([0, 1])
    // costsFrom takes the same penalty
    expect(g.costsFrom(0, extra)[1]).toBeGreaterThan((g.costsFrom(0)[1] as number) * 10)
  })
  it('a bot agent plans with the danger penalty it was given', () => {
    const g = diamond()
    const dm = newDangerMap(g.nodes.length)
    for (let i = 0; i < 10; i++) addDeath(dm, g, [200, 60, 0], 0)
    const m = newPlayerMove([0, 0, 0], 0)
    expect(newAgent(g, m, 3).f.path).toEqual([0, 1, 3])
    expect(newAgent(g, m, 3, dangerCost(dm, g, 0.5, 0)).f.path).toEqual([0, 2, 3])
  })
  it('a teammate kill feeds the victim team danger map at the victim spot, and only that team', () => {
    const game = new Game(loadArena(), 1)
    game.awaitingStart = false
    game.addPlayer(1, 'a', 'T', true)
    game.addPlayer(101, 'b', 'CT', true)
    const v = game.players.get(1)
    v?.move.pos.splice(0, 3, ...atNode(game))
    botHear(
      game,
      [{ t: 'kill', killer: 101, victim: 1, weapon: 'ak47', headshot: false }],
      new Rng(1),
    )
    const t = dangerFor(game, 'T')
    const ct = dangerFor(game, 'CT')
    expect(Math.max(...t.v)).toBeGreaterThan(0)
    expect(Math.max(...ct.v)).toBe(0)
  })
  it('a self kill (fall, drown) raises danger too, a telefrag victim likewise', () => {
    const game = new Game(loadArena(), 2)
    game.awaitingStart = false
    game.addPlayer(1, 'a', 'T', true)
    game.players.get(1)?.move.pos.splice(0, 3, ...atNode(game))
    botHear(
      game,
      [{ t: 'kill', killer: 1, victim: 1, weapon: 'fall', headshot: false }],
      new Rng(1),
    )
    expect(Math.max(...dangerFor(game, 'T').v)).toBeGreaterThan(0)
  })
  it('a bot hunting a heard clue routes round its own team danger, and a bot of the other team does not', () => {
    const map = loadArena()
    const g = navFor(map)
    // Find a pair of nodes whose plain route has a middle node that a danger penalty can route around.
    let pair: { a: number; b: number; mid: number } | null = null
    const dm0 = newDangerMap(g.nodes.length)
    for (let a = 0; a < g.nodes.length && !pair; a += 97) {
      const cost = g.costsFrom(a)
      for (let b = 0; b < g.nodes.length && !pair; b += 53) {
        if (!((cost[b] as number) > 1200 && (cost[b] as number) < 2500)) continue
        const plain = g.path(a, b)
        if (!plain || plain.length < 5) continue
        const mid = plain[Math.floor(plain.length / 2)] as number
        const dm = newDangerMap(g.nodes.length)
        const pos = (g.nodes[mid] as NavNode).pos
        for (let i = 0; i < 10; i++) addDeath(dm, g, pos, 0)
        const alt = g.path(a, b, undefined, dangerCost(dm, g, 0.5, 0))
        if (alt && !alt.includes(mid)) pair = { a, b, mid }
      }
    }
    expect(dm0.v.length).toBe(g.nodes.length)
    expect(pair).not.toBeNull()
    if (!pair) return
    const route = (team: 'T' | 'CT', poisoned: boolean) => {
      const game = new Game(map, 3)
      game.awaitingStart = false
      const p = game.addPlayer(1, 'x', team, true)
      game.step() // spawns the bot
      p.guns[1] = newGun('ak47') // armed: an unarmed bot walks to a pickup first
      const [x, y, z] = (g.nodes[pair.a] as NavNode).pos
      p.move.pos.splice(0, 3, x, y, z)
      const goal = (g.nodes[pair.b] as NavNode).pos
      senseOf(p).heard = { pos: [goal[0], goal[1], goal[2]], tick: game.tick }
      if (poisoned) {
        const dm = dangerFor(game, 'T')
        for (let i = 0; i < 10; i++) addDeath(dm, g, (g.nodes[pair.mid] as NavNode).pos, game.tick)
      }
      botThink(game, p, new Rng(1), 0.6)
      return botMemOf(p)?.roam.agent?.f.path ?? []
    }
    const plain = route('T', false)
    expect(plain).toContain(pair.mid)
    expect(route('T', true)).not.toContain(pair.mid)
    expect(route('CT', true)).toEqual(plain)
  })
  it('roaming with no goal plans its waypoint and its route with the penalty it is given', () => {
    const map = loadArena()
    const g = navFor(map)
    let calls = 0
    const spy = () => {
      calls++
      return 0
    }
    const pos = (g.nodes[0] as NavNode).pos
    const mem = newRoam(map)
    const cmd = roamStep(
      map,
      newPlayerMove([pos[0], pos[1], pos[2]], 0),
      mem,
      0,
      new Rng(5),
      -1,
      spy,
    )
    expect(cmd).not.toBeNull()
    expect(mem.agent?.extra).toBe(spy)
    expect(calls).toBeGreaterThan(0) // the waypoint draw ran its costs through it
    const w = pickWaypoint(g, roamPlan(g), 0, newRoam(map), 0, new Rng(5), spy)
    expect(w).toBeGreaterThanOrEqual(0)
    const before = calls
    pickWaypoint(g, roamPlan(g), 0, newRoam(map), 0, new Rng(5), spy)
    expect(calls).toBeGreaterThan(before)
  })
})
