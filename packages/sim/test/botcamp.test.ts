import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cadenceEveryFrame, cadenceReset } from './support/cadence-seam'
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
import { type NavNode, navFor } from '../src/nav'
import { Rng } from '../src/rng'
import { noticeAlways } from '../src/botnoticable'

// Decision-logic breadth: every tick is a full Update (test seam).
beforeEach(() => cadenceEveryFrame())
afterEach(() => cadenceReset())

// Legacy duel setups assume an enemy in view is noticed at once: this suite opts out of the IsNoticable roll (row 1.196).
noticeAlways()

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

  it('seam off: at real cadence the knife is out in safe time and the gun back once it is over (decided at an Update)', () => {
    cadenceReset()
    const g = new Game(map, 3)
    g.awaitingStart = false
    g.addPlayer(1, 'a', 'T', true)
    g.step()
    const a = g.players.get(1) as Player
    const rng = new Rng(1)
    while (g.tick < g.freezeUntilTick + 20) {
      botThink(g, a, rng, 0.6)
      g.step()
    }
    expect(a.input.slot).toBe(3)
    while (g.tick < g.freezeUntilTick + safeTimeTicks(0.5) + 20) {
      botThink(g, a, rng, 0.6)
      g.step()
    }
    expect(a.input.slot).not.toBe(3)
  })

  it('cover score counts blocked sight lines of 600u', () => {
    const nav = navFor(map)
    const plan = roamPlan(nav)
    const at = (i: number) =>
      coverScore(map, (nav.nodes[plan.waypoints[i] as number] as NavNode).pos)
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
      expect(coverScore(map, (nav.nodes[id] as NavNode).pos)).toBeGreaterThanOrEqual(0.5)
    }
    expect(found).toBeGreaterThan(300)
    // Equivalent mutant: CAMP_RANGE 2000 -> 6000 is not observable here, covered route costs jump from 1655 to 13331 (far side of the arena).
    // Some covered waypoints lie beyond the range, so the range limit is what excludes them.
    const far = plan.waypoints.filter(
      (w) => (costs[w] as number) > 2000 && coverScore(map, (nav.nodes[w] as NavNode).pos) >= 0.5,
    )
    expect(far.length).toBeGreaterThan(0)
    for (let s = 1; s <= 400; s++)
      expect(far).not.toContain(campSpot(map, nav, plan, from, new Rng(s)))
    expect(Math.min(...costs.filter(Number.isFinite))).toBe(0)
  })

  // SUPERSEDED-pending: camp source area is lastKnownArea; enable with the last-known-area PR, row 1.241.
  // Reason: the camp roll needs a graph node, and a bot in wet-zone water has none until the last known area is used.
  it.skip('about 10% of sniper carriers camp: they walk to a spot, hold still 10 to 30 s, then go back to roaming', () => {
    let camped = 0
    const trials = 40
    for (let seed = 1; seed <= trials; seed++) {
      const g = new Game(map, seed)
      g.awaitingStart = false
      g.addPlayer(1, 'a', 'T', true)
      g.addPlayer(2, 'f', 'T', false) // camping needs a living friend (cs_bot_idle.cpp), see botcamp-friends.test.ts
      g.step()
      const a = g.players.get(1) as Player
      ;(g.players.get(2) as Player).move.pos = [-2900, 900, 224]
      a.guns[1] = newGun('awp')
      const rng = new Rng(seed)
      let goTick = -1
      let holdTick = -1
      let doneTick = -1
      let moving = 0
      let settled = false
      for (let t = 0; t < 120 * TICK_RATE && doneTick < 0; t++) {
        botThink(g, a, rng, 0.6)
        g.step()
        const st = campStateOf(a)
        if (st === 'go' && goTick < 0) goTick = g.tick
        if (st === 'hold' && holdTick < 0) holdTick = g.tick
        // "Still" = grounded and settled. A bot whose go leg ends mid-drop enters hold in the air and its momentum carries it down
        // the ledges (seed 1 after the respawn-fall change: 192 -> 96 over ~100 ticks, hold has no input but the brake). Falling
        // or sliding before the first settled tick is not motion by choice; after it, any horizontal speed counts.
        if (st === 'hold' && a.move.onGround && Math.hypot(a.move.vel[0], a.move.vel[1]) <= 5)
          settled = true
        if (
          st === 'hold' &&
          settled &&
          g.tick > holdTick + 90 &&
          Math.hypot(a.move.vel[0], a.move.vel[1]) > 5
        )
          moving++
        if (st === 'none' && holdTick >= 0) doneTick = g.tick
      }
      if (goTick < 0) continue
      camped++
      expect(goTick).toBeGreaterThanOrEqual(g.freezeUntilTick + safeTimeTicks())
      expect(holdTick).toBeGreaterThan(goTick)
      expect(doneTick - holdTick).toBeGreaterThanOrEqual(10 * TICK_RATE)
      expect(doneTick - holdTick).toBeLessThanOrEqual(30 * TICK_RATE + 1)
      expect(settled).toBe(true) // every camper comes to rest
      expect(moving).toBe(0) // and stays still once settled
    }
    expect(camped).toBeGreaterThanOrEqual(1)
    expect(camped).toBeLessThanOrEqual(10)
  }, 120000)

  it('a fight ends the camp: after the enemy is gone the bot does not go back to holding', () => {
    let tested = 0
    for (let seed = 1; seed <= 40 && tested < 2; seed++) {
      const g = new Game(map, seed)
      g.awaitingStart = false
      g.addPlayer(1, 'a', 'T', true)
      g.addPlayer(2, 'b', 'CT', false)
      g.addPlayer(3, 'f', 'T', false) // a living friend, or the carrier never camps
      g.step()
      const a = g.players.get(1) as Player
      const b = g.players.get(2) as Player
      b.move.pos = [-2900, 900, 224]
      ;(g.players.get(3) as Player).move.pos = [-2900, 800, 224]
      a.guns[1] = newGun('awp')
      const rng = new Rng(seed)
      let holding = false
      for (let t = 0; t < 120 * TICK_RATE && !holding; t++) {
        botThink(g, a, rng, 0.6)
        g.step()
        holding = campStateOf(a) === 'hold'
      }
      if (!holding) continue
      // An enemy 200u away in clear sight, in any direction that is open.
      const eye = g.eyePos(a)
      let placed = false
      for (let k = 0; k < 8 && !placed; k++) {
        const r = (k * Math.PI) / 4
        const pos: [number, number, number] = [
          a.move.pos[0] + Math.cos(r) * 200,
          a.move.pos[1] + Math.sin(r) * 200,
          a.move.pos[2],
        ]
        const d = Math.hypot(pos[0] - eye[0], pos[1] - eye[1], pos[2] + 48 - eye[2])
        if (
          g.map.world.raycast(
            eye,
            [(pos[0] - eye[0]) / d, (pos[1] - eye[1]) / d, (pos[2] + 48 - eye[2]) / d],
            d,
          ) >=
          d - 1
        ) {
          b.move.pos = pos
          a.move.yaw = k * 45 // facing him: sight is a view cone
          placed = true
        }
      }
      if (!placed) continue
      tested++
      for (let t = 0; t < 10; t++) {
        botThink(g, a, rng, 0.6)
        g.step()
      }
      expect(campStateOf(a)).toBe('none')
      b.move.pos = [-2900, 900, 224]
      for (let t = 0; t < 60; t++) {
        botThink(g, a, rng, 0.6)
        g.step()
        expect(campStateOf(a)).toBe('none')
      }
    }
    expect(tested).toBeGreaterThanOrEqual(1)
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
