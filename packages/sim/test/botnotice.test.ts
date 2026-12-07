import { afterEach, describe, expect, it } from 'vitest'
import { hidingHearsNoise, noiseReacted, reactedClue } from '../src/botnotice'

// Spec 010 B2: IsNoiseHeard (cs_bot.h:1136-1146) and the hiding-bot range (cs_bot_listen.cpp:73).
describe('noise reaction time: a noise counts once reaction time has elapsed (>=)', () => {
  it('reaction 0.25 s is 25 ticks: 24 not yet, 25 yes', () => {
    expect(noiseReacted(100, 124, 0.25)).toBe(false)
    expect(noiseReacted(100, 125, 0.25)).toBe(true)
    expect(noiseReacted(100, 126, 0.25)).toBe(true)
  })
  it('reaction 0.29 s is reached at tick 29, not 28 (seconds compared as is)', () => {
    expect(noiseReacted(0, 28, 0.29)).toBe(false)
    expect(noiseReacted(0, 29, 0.29)).toBe(true)
    expect(noiseReacted(0, 28, 0.285)).toBe(false)
    expect(noiseReacted(0, 29, 0.285)).toBe(true)
  })
  it('reaction 0.5 s is 50 ticks', () => {
    expect(noiseReacted(0, 49, 0.5)).toBe(false)
    expect(noiseReacted(0, 50, 0.5)).toBe(true)
  })
  it('reactedClue hides a clue until it has reacted, passes null through', () => {
    const c = { pos: [0, 0, 0] as [number, number, number], tick: 10, priority: 2 }
    expect(reactedClue(c, 34, 0.25)).toBeNull()
    expect(reactedClue(c, 35, 0.25)).toBe(c)
    expect(reactedClue(null, 99, 0.25)).toBeNull()
  })
})

describe('a hiding bot only reacts to noise within 100 + 400 x aggression', () => {
  it('aggression 0: 100u, aggression 1: 500u, aggression 0.5: 300u; the edge counts', () => {
    expect(hidingHearsNoise(100, 0)).toBe(true)
    expect(hidingHearsNoise(100.5, 0)).toBe(false)
    expect(hidingHearsNoise(500, 1)).toBe(true)
    expect(hidingHearsNoise(501, 1)).toBe(false)
    expect(hidingHearsNoise(300, 0.5)).toBe(true)
    expect(hidingHearsNoise(301, 0.5)).toBe(false)
  })
})

// botThink wiring (literals).
import { botMemOf, botThink } from '../src/bot'
import { cadenceEveryFrame, cadenceReset } from './support/cadence-seam'
import { senseOf } from '../src/botsense'
import { Game, type Player } from '../src/game'
import { newGun } from '../src/gun'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'

// Seam policy (judge 12-07): the hold/leave and 3D hold-distance tests are decision logic (which spot a noise sends the bot to), not durations,
// so they opt in to the every-frame seam (default OFF, reset after each test; every call is a full Update). The two reaction-time tests assert a
// time, so they run at REAL cadence with g.step and no seam, at Update-frame resolution: never earlier than the reaction age, at most one Update
// period (12 ticks) after it (the first Update frame at or after the clue is 20 ticks old).
afterEach(() => cadenceReset())
const UPDATE = 12
const REACT = 20 // reaction 0.2 s at 100 Hz

const prof = (aggression: number) => ({
  skill: 0.5,
  aggression,
  reactionTime: 0.2,
  attackDelay: 0,
  legacy: false,
})
function alone() {
  const g = new Game(loadArena(), 5)
  g.awaitingStart = false
  g.addPlayer(1, 'a', 'T', true)
  g.step()
  g.freezeUntilTick = 0
  g.phase = 'live'
  g.tick = 1000
  const a = g.players.get(1) as Player
  a.move.pos = [-1544, -1030, 224]
  a.move.onGround = true
  a.guns[1] = newGun('m4a1')
  a.slot = 1
  return { g, a }
}
const clueAt = (a: Player, tick: number, dx: number, dy: number, dz = 0) => {
  senseOf(a).heard = {
    pos: [a.move.pos[0] + dx, a.move.pos[1] + dy, a.move.pos[2] + dz],
    tick,
    priority: 2,
  }
}

describe('botThink: noise reaction time (hunt clue reached and cleared only after the bot reacted)', () => {
  it('a clue under the bot is cleared no earlier than 20 ticks old, and by the first Update frame after that', () => {
    const { g, a } = alone()
    const t0 = g.tick
    clueAt(a, t0, 30, 0)
    const rng = new Rng(1)
    let clearedAge = -1
    for (let i = 0; i < REACT + 3 * UPDATE && clearedAge < 0; i++) {
      botThink(g, a, rng, prof(0.5))
      if (senseOf(a).heard === null) clearedAge = g.tick - t0
      g.step()
    }
    expect(clearedAge).toBeGreaterThanOrEqual(REACT) // never before it has reacted (the old 19 case)
    expect(clearedAge).toBeLessThanOrEqual(REACT + UPDATE) // the old 20 case, at Update resolution
  })
})

// "Reacted" below means age 30: the reaction-time constant is 20 ticks (REACT) and a bot only reads a clue at an Update frame (every 12 ticks), so a
// clue is never acted on before age 20 and at most 12 ticks after it (age 32); 30 sits inside that window.
describe('botThink: a hiding bot', () => {
  const hold = (aggr: number, dist: number, age: number) => {
    cadenceEveryFrame()
    const { g, a } = alone()
    botThink(g, a, new Rng(1), prof(aggr))
    const m = botMemOf(a)
    if (!m) throw new Error('no mem')
    m.camp = { round: g.freezeUntilTick, state: 'hold', node: -1, until: g.tick + 100000 }
    clueAt(a, g.tick - age, dist, 0)
    botThink(g, a, new Rng(1), prof(aggr))
    return m.camp.state
  }
  it('stays at its spot for a noise beyond 100 + 400 x aggression, leaves for one inside', () => {
    expect(hold(1, 400, 30)).toBe('none')
    expect(hold(1, 600, 30)).toBe('hold')
    expect(hold(0, 150, 30)).toBe('hold')
    expect(hold(0, 90, 30)).toBe('none')
  })
  // A time assertion, so real cadence and no seam: a clue 5 ticks old stays unreacted for the next 12 real ticks (age 5 to 17, under 20), so a
  // hold camp stays put through a whole Update period.
  it('ignores a noise it has not reacted to yet', () => {
    const { g, a } = alone()
    const rng = new Rng(1)
    for (let i = 0; i < 2 * UPDATE; i++) {
      botThink(g, a, rng, prof(1))
      g.step()
    }
    const m = botMemOf(a)
    if (!m) throw new Error('no mem')
    m.camp = { round: g.freezeUntilTick, state: 'hold', node: -1, until: g.tick + 100000 }
    clueAt(a, g.tick - 5, 300, 0)
    for (let i = 0; i < UPDATE; i++) {
      botThink(g, a, rng, prof(1))
      expect(m.camp.state).toBe('hold')
      g.step()
    }
  })
})

describe('botThink: look-around and the hold distance', () => {
  // Real cadence, no seam: the bot turns to the noise at the first Update frame at which the clue is 20 ticks old (reaction 0.2 s), never before.
  it('a bot with nothing else to do turns to a noise only once it has reacted (20 ticks at reaction 0.2), by the next Update frame after', () => {
    const { g, a } = alone()
    const t0 = g.tick
    clueAt(a, t0, 300, 0)
    const rng = new Rng(1)
    let turnedAge = -1
    for (let i = 0; i < REACT + 3 * UPDATE && turnedAge < 0; i++) {
      botThink(g, a, rng, prof(0.5))
      if (botMemOf(a)?.look.spot != null) turnedAge = g.tick - t0
      g.step()
    }
    expect(turnedAge).toBeGreaterThanOrEqual(REACT)
    expect(turnedAge).toBeLessThanOrEqual(REACT + UPDATE)
  })
  it('the hold distance is 3D: 250u across and 200u up is 320u, beyond the 300u of aggression 0.5', () => {
    const run = (dz: number) => {
      cadenceEveryFrame()
      const { g, a } = alone()
      botThink(g, a, new Rng(1), prof(0.5))
      const m = botMemOf(a)
      if (!m) throw new Error('no mem')
      m.camp = { round: g.freezeUntilTick, state: 'hold', node: -1, until: g.tick + 100000 }
      clueAt(a, g.tick - 30, 250, 0, dz)
      botThink(g, a, new Rng(1), prof(0.5))
      return m.camp.state
    }
    expect(run(0)).toBe('none')
    expect(run(200)).toBe('hold')
  })
})

// IsAwareOfEnemyDeath (cs_bot.h:1460-1471): the bot notices once the enemy has been dead for more than 1 - skill seconds.
import { enemyDeathAware } from '../src/botnotice'
describe('enemy-death awareness: dead for more than 1 - skill seconds (strict)', () => {
  it('skill 0.5: not aware at 50 ticks, aware at 51', () => {
    expect(enemyDeathAware(100, 150, 0.5)).toBe(false)
    expect(enemyDeathAware(100, 151, 0.5)).toBe(true)
    expect(enemyDeathAware(100, 100, 0.5)).toBe(false)
  })
  it('skill 0.75: not aware at 25 ticks, aware at 26', () => {
    expect(enemyDeathAware(0, 25, 0.75)).toBe(false)
    expect(enemyDeathAware(0, 26, 0.75)).toBe(true)
  })
  it('skill 1 notices on the next tick, skill 0 needs more than a second', () => {
    expect(enemyDeathAware(10, 10, 1)).toBe(false)
    expect(enemyDeathAware(10, 11, 1)).toBe(true)
    expect(enemyDeathAware(0, 100, 0)).toBe(false)
    expect(enemyDeathAware(0, 101, 0)).toBe(true)
  })
  it('no recorded death is not awareness of one', () => {
    expect(enemyDeathAware(-1, 500, 0.5)).toBe(false)
  })
})
