import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  GLANCE_MIN,
  LAST_ENEMY_FRESH,
  LOOK_BUDGET,
  NOISE_HOLD,
  type AroundCtx,
  glanceGap,
  lookAround,
  newAround,
} from '../src/botaround'
import { newChase } from '../src/botchase'
import { noticeAlways } from '../src/botnoticable'
import { LOOK_PRI_HIGH, LOOK_PRI_LOW, LOOK_PRI_MED, newLook, setLook } from '../src/botlook'
import { TICK_RATE } from '../src/constants'
import type { NavGraph, NavNode } from '../src/nav'
import { Rng } from '../src/rng'
import type { Vec3 } from '../src/vec'

// Legacy duel setups assume an enemy in view is noticed at once: this suite opts out of the IsNoticable roll (row 1.196).
noticeAlways()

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
  attacking: false,
  enemy: null,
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
      { pos: [500, 0, 0] as Vec3, tick: 1000 - 50 - 1, priority: 2 }, // strictly older than 0.5 s (50 ticks)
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
      ctx({ heard: { pos: [999, 0, 0], tick: 1000 - 50, priority: 2 } }), // exactly 0.5 s old still counts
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

  it('only gunfire turns the view: a PRIORITY_MEDIUM noise within range and line does not', () => {
    const a = newAround(0)
    a.nextGlance = 1e9
    const l = newLook()
    lookAround(a, l, ctx({ heard: { pos: [500, 0, 0], tick: 1000, priority: 1 } }), new Rng(1))
    expect(l.spot).toBeNull()
    lookAround(a, l, ctx({ heard: { pos: [500, 0, 0], tick: 1000, priority: 2 } }), new Rng(1))
    expect(l.spot).toEqual([500, 0, 36])
  })

  it('the line check and the look aim at the noise +36 z, not the noise origin', () => {
    const a = newAround(0)
    a.nextGlance = 1e9
    const l = newLook()
    let seen: Vec3 | null = null
    // A wall from z 0 up to and including z 36 blocks the noise origin; the +36 spot clears it.
    lookAround(
      a,
      l,
      ctx({
        heard: { pos: [500, 0, 10], tick: 1000, priority: 2 },
        clear: (to) => {
          seen = to
          return to[2] > 36
        },
      }),
      new Rng(1),
    )
    expect(seen).toEqual([500, 0, 46])
    expect(l.spot).toEqual([500, 0, 46])
  })

  it('while attacking with a live enemy, gunfire turns the view only 100u closer than that enemy', () => {
    const mk = () => {
      const a = newAround(0)
      a.nextGlance = 1e9
      return { a, l: newLook() }
    }
    // 229 vs 250: 229^2 = 52441 <= 62500 - 10000; 230^2 = 52900 > 52500.
    let { a, l } = mk()
    lookAround(
      a,
      l,
      ctx({
        attacking: true,
        enemy: [250, 0, 0],
        heard: { pos: [229, 0, 0], tick: 1000, priority: 2 },
      }),
      new Rng(1),
    )
    expect(l.spot).toEqual([229, 0, 36])
    ;({ a, l } = mk())
    lookAround(
      a,
      l,
      ctx({
        attacking: true,
        enemy: [250, 0, 0],
        heard: { pos: [230, 0, 0], tick: 1000, priority: 2 },
      }),
      new Rng(1),
    )
    expect(l.spot).toBeNull()
    // Exactly 100u closer still turns the view (the source rejects only a strictly greater distance): 240^2 = 260^2 - 100^2.
    ;({ a, l } = mk())
    lookAround(
      a,
      l,
      ctx({
        attacking: true,
        enemy: [260, 0, 0],
        heard: { pos: [240, 0, 0], tick: 1000, priority: 2 },
      }),
      new Rng(1),
    )
    expect(l.spot).toEqual([240, 0, 36])
    // A 99u margin would pass 173.5 (30276.25 > 30199 fails, wait) - pin the 100: 173.5^2 = 30072.25 > 200^2 - 100^2 = 30000.
    ;({ a, l } = mk())
    lookAround(
      a,
      l,
      ctx({
        attacking: true,
        enemy: [200, 0, 0],
        heard: { pos: [173.5, 0, 0], tick: 1000, priority: 2 },
      }),
      new Rng(1),
    )
    expect(l.spot).toBeNull()
    // Not attacking, or no enemy: the gate does not apply.
    ;({ a, l } = mk())
    lookAround(
      a,
      l,
      ctx({
        attacking: false,
        enemy: [250, 0, 0],
        heard: { pos: [230, 0, 0], tick: 1000, priority: 2 },
      }),
      new Rng(1),
    )
    expect(l.spot).toEqual([230, 0, 36])
    ;({ a, l } = mk())
    lookAround(
      a,
      l,
      ctx({ attacking: true, enemy: null, heard: { pos: [230, 0, 0], tick: 1000, priority: 2 } }),
      new Rng(1),
    )
    expect(l.spot).toEqual([230, 0, 36])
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

  it('a fresh last-enemy sighting does not replace a medium-or-higher look already running', () => {
    const a = newAround(0)
    a.nextGlance = 1e9
    const l = newLook()
    setLook(l, [1, 2, 3], 1e9, 0, LOOK_PRI_MED)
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

// Wiring through botThink: the look-around ctx carries feet, the fight state and the live enemy (bot.ts).
import { botThink, botMemOf } from '../src/bot'
import { cadenceEveryFrame, cadenceFirstFrameDue, cadenceReset } from './support/cadence-seam'
import { senseOf } from '../src/botsense'
import { Game, type Player } from '../src/game'
import { newGun } from '../src/gun'
import { loadArena } from '../src/maps/arena'
const wmap = loadArena()
function wmake() {
  const g = new Game(wmap, 5)
  g.awaitingStart = false
  g.addPlayer(1, 'a', 'T', true)
  g.addPlayer(2, 'b', 'CT', false)
  g.step()
  const a = g.players.get(1) as Player
  const b = g.players.get(2) as Player
  a.move.pos = [-1540.68, 35, 224.03]
  a.move.onGround = true
  a.move.yaw = 90
  a.input.cmd = { ...a.input.cmd, yaw: 90 }
  g.freezeUntilTick = 0
  g.phase = 'live'
  const prof = { skill: 0.5, aggression: 0.5, reactionTime: 0.2, attackDelay: 0, legacy: false }
  a.guns[1] = newGun('m4a1')
  a.slot = 1
  return { g, a, b, prof, rng: new Rng(3) }
}

describe('noise look through botThink', () => {
  // Where the view turns is decision logic read on hand-set ticks: every think is a full Update (test seam). The seam-off test below runs the
  // fight-gap pin at real cadence from a fresh bot (first think due, then Updates 12 apart).
  beforeEach(() => cadenceEveryFrame())
  afterEach(() => cadenceReset())
  it('the 1000u range is measured 3D from the feet: 999 behind turns the view, 1001 does not', () => {
    const look = (dy: number) => {
      const { g, a, b, prof, rng } = wmake()
      b.move.pos = [a.move.pos[0], a.move.pos[1] + dy, a.move.pos[2]] as Vec3
      g.tick = 1000
      botThink(g, a, rng, prof) // creates the bot mem
      const m = botMemOf(a)
      if (!m) throw new Error('no bot mem')
      senseOf(a).heard = { pos: [...b.move.pos] as Vec3, tick: 1000, priority: 2 }
      g.tick = 1020 // past the 0.2 s reaction time
      botThink(g, a, rng, prof)
      return m.look.spot
    }
    // feet 999 <= 1000 turns the view; a measurement from the eye (eye +56) would read 1001.57 and not.
    expect(look(-999)).toEqual([-1540.68, 35 - 999, 224.03 + 36])
    expect(look(-1001)).toBeNull()
  })

  const fightGapLook = (noiseY: number) => {
    {
      const { g, a, b, prof, rng } = wmake()
      b.move.pos = [a.move.pos[0], a.move.pos[1] + 300, a.move.pos[2]] as Vec3
      g.tick = 1000
      botThink(g, a, rng, prof) // engages b (visible ahead): the fight is on
      const m = botMemOf(a)
      if (!m) throw new Error('no bot mem')
      if (m.lastFoe !== b) throw new Error('b was not engaged')
      // b slips out of sight below the platform edge at [ax, ay+100, az-50] (its feet+48 sight point is
      // blocked from a's eye), 111.80 from a. Gunfire sounds at noiseY ahead. 111.80^2 - 100^2 = 2500:
      // 49^2 = 2401 passes, 51^2 = 2601 fails.
      b.move.pos = [a.move.pos[0], a.move.pos[1] + 100, a.move.pos[2] - 50] as Vec3
      m.chase = { pos: null, seenAt: 0, round: 0 }
      senseOf(a).heard = {
        pos: [a.move.pos[0], a.move.pos[1] + noiseY, a.move.pos[2]] as Vec3,
        tick: 1000,
        priority: 2,
      }
      g.tick = 1020 // 20 <= FIGHT_GAP: still attacking; past the reaction time
      botThink(g, a, rng, prof)
      return m.look.spot
    }
  }
  it('in a fight gap, gunfire turns the view only when 100u closer than the enemy being fought', () => {
    expect(fightGapLook(51)).toBeNull()
    expect(fightGapLook(49)).toEqual([-1540.68, 35 + 49, 224.03 + 36])
  })
  it('seam off: the same fight-gap pin at real cadence (fresh bot first think due, next Update 20 ticks later)', () => {
    cadenceFirstFrameDue()
    expect(fightGapLook(51)).toBeNull()
    expect(fightGapLook(49)).toEqual([-1540.68, 35 + 49, 224.03 + 36])
  })
})

describe('last-enemy look through botThink', () => {
  // Same: decision logic on hand-set ticks under the seam, one seam-off test at real cadence.
  beforeEach(() => cadenceEveryFrame())
  afterEach(() => cadenceReset())
  // Wiring pins: bot.ts hands m.chase to lookAround (bot.ts:760). Nulling that field passes every
  // unit-level pin, so the look has to be produced and blocked through botThink itself.
  const sightThenLose = (preLook: boolean, secondTick = 1010) => {
    const { g, a, b, prof, rng } = wmake()
    b.move.pos = [a.move.pos[0], a.move.pos[1] + 300, a.move.pos[2]] as Vec3
    g.tick = 1000
    botThink(g, a, rng, prof) // b in plain view ahead: the fight is on and the sighting is recorded
    const m = botMemOf(a)
    if (!m) throw new Error('no bot mem')
    if (m.lastFoe !== b) throw new Error('b was not engaged')
    expect(m.chase.pos).toEqual([-1540.68, 35 + 300, 224.03])
    expect(m.chase.seenAt).toBe(1000)
    // b slips out of sight below the platform edge (the fight-gap pin's hide spot)
    b.move.pos = [a.move.pos[0], a.move.pos[1] + 100, a.move.pos[2] - 50] as Vec3
    if (preLook) setLook(m.look, [9, 9, 9], 1e9, 0, LOOK_PRI_MED)
    g.tick = secondTick // 10 ticks since the sighting: fresh (LAST_ENEMY_FRESH is 25)
    botThink(g, a, rng, prof)
    return m.look
  }

  it('a fresh last-enemy sighting turns the view to where he was last seen (cs_bot_vision.cpp:429-439)', () => {
    const look = sightThenLose(false)
    expect(look.spot).toEqual([-1540.68, 35 + 300, 224.03])
    expect(look.pri).toBe(1) // PRIORITY_MEDIUM
    expect(look.hold).toBeGreaterThanOrEqual(2 * TICK_RATE)
    expect(look.hold).toBeLessThanOrEqual(3 * TICK_RATE)
  })

  it('seam off: at real cadence the fresh sighting turns the view at the next Update (12 ticks after the first think)', () => {
    cadenceFirstFrameDue()
    const look = sightThenLose(false, 1012)
    expect(look.spot).toEqual([-1540.68, 35 + 300, 224.03])
    expect(look.pri).toBe(1)
  })

  it('a medium-or-higher look already running blocks it (cs_bot_vision.cpp:429 IsLookingAtSpot(PRIORITY_MEDIUM))', () => {
    const look = sightThenLose(true)
    expect(look.spot).toEqual([9, 9, 9])
  })

  it('look priorities are the source PriorityType values, ordered for IsLookingAtSpot (bot_util.h:37-40, cs_bot.h:605)', () => {
    expect(LOOK_PRI_LOW).toBe(0) // PRIORITY_LOW
    expect(LOOK_PRI_MED).toBe(1) // PRIORITY_MEDIUM
    expect(LOOK_PRI_HIGH).toBe(2) // PRIORITY_HIGH
  })
})

describe('the last-enemy look and the look it interrupts (cs_bot_vision.cpp:429-443)', () => {
  const freshChase = () => {
    const c = newChase()
    c.pos = [300, 0, 0]
    c.seenAt = 1000
    return c
  }

  it('a gunshot noise look is PRIORITY_HIGH (cs_bot_vision.cpp:421)', () => {
    const a = newAround(0)
    a.nextGlance = 1e9
    const l = newLook()
    lookAround(a, l, ctx({ heard: { pos: [500, 0, 0], tick: 1000, priority: 2 } }), new Rng(1))
    expect(l.pri).toBe(LOOK_PRI_HIGH)
  })

  it('a glance is a PRIORITY_LOW look with the 10 degree encounter tolerance (cs_bot_vision.cpp:580)', () => {
    const a = newAround(0)
    const l = newLook()
    lookAround(a, l, ctx(), new Rng(1))
    expect(l.spot).toEqual([800, 0, 56])
    expect(l.pri).toBe(LOOK_PRI_LOW)
    expect(l.tolerance).toBe(10)
  })

  it('the last-enemy look takes over a low-priority glance', () => {
    const a = newAround(0)
    a.nextGlance = 1e9
    const l = newLook()
    setLook(l, [0, 900, 56], 1e9, 0, LOOK_PRI_LOW, 10) // an active glance
    lookAround(a, l, ctx({ chase: freshChase() }), new Rng(1))
    expect(l.spot).toEqual([300, 0, 0]) // the last-enemy spot replaced the glance
    expect(l.pri).toBe(LOOK_PRI_MED)
    expect(l.hold).toBeGreaterThanOrEqual(2 * TICK_RATE)
    expect(l.hold).toBeLessThanOrEqual(3 * TICK_RATE)
  })

  it('the last-enemy look is skipped while a high-priority noise look holds', () => {
    const a = newAround(0)
    a.nextGlance = 1e9
    const l = newLook()
    setLook(l, [500, 0, 36], 1e9, 25, LOOK_PRI_HIGH) // an active noise look
    lookAround(a, l, ctx({ chase: freshChase() }), new Rng(1))
    expect(l.spot).toEqual([500, 0, 36]) // untouched
    expect(l.pri).toBe(LOOK_PRI_HIGH)
  })

  it('the last-enemy look is skipped while another last-enemy look holds', () => {
    const a = newAround(0)
    a.nextGlance = 1e9
    const l = newLook()
    setLook(l, [600, 0, 0], 1e9, 200, LOOK_PRI_MED) // an active last-enemy look
    lookAround(a, l, ctx({ chase: freshChase() }), new Rng(1))
    expect(l.spot).toEqual([600, 0, 0]) // untouched
    expect(l.pri).toBe(LOOK_PRI_MED)
  })
})
