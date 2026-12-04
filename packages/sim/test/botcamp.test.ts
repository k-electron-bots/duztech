import { describe, expect, it } from 'vitest'
import { botThink, campStateOf } from '../src/bot'
import {
  CAMP_CHANCE,
  campHoldTicks,
  SAFE_BASE_SECONDS,
  campSpot,
  coverScore,
  safeTimeTicks,
} from '../src/botcamp'
import { TICK_RATE } from '../src/constants'
import { Game, type Player } from '../src/game'
import { newGun } from '../src/gun'
import { loadArena } from '../src/maps/arena'
import { roamPlan } from '../src/botroam'
import { navFor } from '../src/nav'
import { Rng } from '../src/rng'

const map = loadArena()

describe('safe time and camping (slice 4b)', () => {
  it('safe time is 15 s plus 5 s per point of aggression, from the end of the freeze', () => {
    expect(SAFE_BASE_SECONDS).toBe(15)
    expect(safeTimeTicks(0)).toBe(15 * TICK_RATE)
    expect(safeTimeTicks(1)).toBe(20 * TICK_RATE)
    expect(safeTimeTicks(0.5)).toBe(Math.round(17.5 * TICK_RATE))
  })

  it('during safe time a bot with nothing in sight holds the knife, then goes back to its gun', () => {
    const g = new Game(map, 3)
    g.awaitingStart = false
    g.addPlayer(1, 'a', 'T', true)
    g.step()
    const a = g.players.get(1) as Player
    expect(g.phase === 'freeze' || g.phase === 'live').toBe(true)
    // Jump the clock to just after the freeze ends.
    while (g.tick < g.freezeUntilTick + 5) {
      botThink(g, a, new Rng(1), 0.6)
      g.step()
    }
    botThink(g, a, new Rng(1), 0.6)
    expect(a.input.slot).toBe(3)
    while (g.tick < g.freezeUntilTick + safeTimeTicks(0.5) + 5) {
      botThink(g, a, new Rng(1), 0.6)
      g.step()
    }
    botThink(g, a, new Rng(1), 0.6)
    expect(a.input.slot).not.toBe(3)
  })

  it('cover score counts blocked sight lines of 600u', () => {
    const nav = navFor(map)
    const plan = roamPlan(nav)
    const at = (i: number) => coverScore(map, nav.nodes[plan.waypoints[i] as number]!.pos)
    expect(at(0)).toBeCloseTo(11 / 12)
    expect(at(1)).toBeCloseTo(1)
    expect(at(plan.waypoints.length - 1)).toBe(0)
    expect(at(27)).toBeCloseTo(4 / 12)
  })

  it('camp spots are covered waypoints within 2000u of the route start, or none', () => {
    const nav = navFor(map)
    const plan = roamPlan(nav)
    const from = nav.nearest(map.spawns.T[0] as [number, number, number], 96)
    const costs = nav.costsFrom(from)
    let found = 0
    for (let s = 1; s <= 400; s++) {
      const id = campSpot(map, nav, plan, from, new Rng(s))
      if (id < 0) continue
      found++
      expect(plan.waypoints).toContain(id)
      expect(costs[id]).toBeLessThanOrEqual(2000)
      expect(costs[id]).toBeGreaterThanOrEqual(150)
      expect(coverScore(map, nav.nodes[id]!.pos)).toBeGreaterThanOrEqual(0.5)
    }
    expect(found).toBeGreaterThan(300)
    // Equivalent mutant: CAMP_RANGE 2000 -> 6000 is not observable here, covered route costs jump from 1655 to 13331 (far side of the arena).
    // Some covered waypoints lie beyond the range, so the range limit is what excludes them.
    const far = plan.waypoints.filter(
      (w) => (costs[w] as number) > 2000 && coverScore(map, nav.nodes[w]!.pos) >= 0.5,
    )
    expect(far.length).toBeGreaterThan(0)
    for (let s = 1; s <= 400; s++)
      expect(far).not.toContain(campSpot(map, nav, plan, from, new Rng(s)))
    expect(Math.min(...costs.filter(Number.isFinite))).toBe(0)
  })

  it('about 10% of sniper carriers camp: they walk to a spot, hold still 10 to 30 s, then go back to roaming', () => {
    let camped = 0
    const trials = 40
    for (let seed = 1; seed <= trials; seed++) {
      const g = new Game(map, seed)
      g.awaitingStart = false
      g.addPlayer(1, 'a', 'T', true)
      g.step()
      const a = g.players.get(1) as Player
      a.guns[1] = newGun('awp')
      const rng = new Rng(seed)
      let goTick = -1
      let holdTick = -1
      let doneTick = -1
      let moving = 0
      for (let t = 0; t < 120 * TICK_RATE && doneTick < 0; t++) {
        botThink(g, a, rng, 0.6)
        g.step()
        const st = campStateOf(a)
        if (st === 'go' && goTick < 0) goTick = g.tick
        if (st === 'hold' && holdTick < 0) holdTick = g.tick
        if (st === 'hold' && g.tick > holdTick + 90 && Math.hypot(a.move.vel[0], a.move.vel[1]) > 5)
          moving++
        if (st === 'none' && holdTick >= 0) doneTick = g.tick
      }
      if (goTick < 0) continue
      camped++
      expect(goTick).toBeGreaterThanOrEqual(g.freezeUntilTick + safeTimeTicks())
      expect(holdTick).toBeGreaterThan(goTick)
      expect(doneTick - holdTick).toBeGreaterThanOrEqual(10 * TICK_RATE)
      expect(doneTick - holdTick).toBeLessThanOrEqual(30 * TICK_RATE + 1)
      expect(moving).toBe(0) // still, once it has slid to a stop (first 1.5 s)
    }
    expect(camped).toBeGreaterThanOrEqual(1)
    expect(camped).toBeLessThanOrEqual(10)
  }, 120000)

  it('hold lasts 10 to 30 s and covers the whole range', () => {
    const r = new Rng(5)
    const t = Array.from({ length: 400 }, () => campHoldTicks(r))
    expect(Math.min(...t)).toBeGreaterThanOrEqual(10 * TICK_RATE)
    expect(Math.max(...t)).toBeLessThanOrEqual(30 * TICK_RATE)
    expect(Math.min(...t)).toBeLessThan(11 * TICK_RATE)
    expect(Math.max(...t)).toBeGreaterThan(29 * TICK_RATE)
  })

  it('only about 10% of sniper carriers camp', () => {
    expect(CAMP_CHANCE).toBe(0.1)
  })
})
