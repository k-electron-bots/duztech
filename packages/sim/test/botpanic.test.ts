import { describe, expect, it } from 'vitest'
import { botMemOf, botThink } from '../src/bot'
import { newPanic, panicSpot, shouldPanic, surpriseDelayTicks } from '../src/botpanic'
import { Game, type Player } from '../src/game'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'
import type { Vec3 } from '../src/vec'

// CCSBot::TakeDamage (cs_bot.cpp:100-165) and CCSBot::Panic (cs_bot.cpp:443-500), [R] source-read.
/** An rng whose range() replays fixed values, in call order. */
const fixed = (...vals: number[]) => {
  let i = 0
  return {
    range: (lo: number, hi: number) => {
      const v = vals[i++] ?? 0
      return Math.min(hi, Math.max(lo, v))
    },
  }
}
const view = {
  surprised: false,
  isNewHit: true,
  attackerVisible: false,
  attacking: false,
  enemyVisible: false,
  skill: 0.5,
}

describe('shouldPanic', () => {
  it('panics when hurt by an enemy it cannot see and is not already surprised', () => {
    expect(shouldPanic(view, fixed())).toBe(true)
  })
  it('does not panic when already surprised (the 5 s lockout), on a repeat of the same hit, or when it sees the attacker', () => {
    expect(shouldPanic({ ...view, surprised: true }, fixed())).toBe(false)
    expect(shouldPanic({ ...view, isNewHit: false }, fixed())).toBe(false)
    expect(shouldPanic({ ...view, attackerVisible: true }, fixed())).toBe(false)
  })
  it('while attacking an enemy it can still see, it panics with chance (1 - skill)^2 x 50 percent', () => {
    const v = { ...view, attacking: true, enemyVisible: true, skill: 0 }
    expect(shouldPanic(v, fixed(49.9))).toBe(true) // roll 49.9 < 50
    expect(shouldPanic(v, fixed(50))).toBe(false) // the source gate is strict: chance > roll
    expect(shouldPanic(v, fixed(50.1))).toBe(false)
    const v5 = { ...v, skill: 0.5 } // 0.25 x 50 = 12.5
    expect(shouldPanic(v5, fixed(12.4))).toBe(true)
    expect(shouldPanic(v5, fixed(12.5))).toBe(false)
    expect(shouldPanic(v5, fixed(12.6))).toBe(false)
    expect(shouldPanic({ ...v, skill: 1 }, fixed(0.001))).toBe(false) // chance 0
  })
  it('while attacking but unable to see its current enemy, it always panics', () => {
    expect(
      shouldPanic({ ...view, attacking: true, enemyVisible: false, skill: 1 }, fixed(99)),
    ).toBe(true)
  })
})

describe('panicSpot', () => {
  const o: Vec3 = [100, 200, 300]
  it('skill >= 0.5: the spot is 100u toward the side the attacker is on, shifted along the other axis by rand(-75, 75)', () => {
    // facing +x (yaw 0): dir (1,0), perp (0,1). Attacker ahead (along > cos45): spot = origin + dir*100 + perp*shift
    const ahead = panicSpot(o, 0, [500, 200, 300], 0.5, fixed(40, 10))
    expect(ahead).toEqual([200, 240, 310])
    // attacker behind: origin - dir*100 + perp*shift
    const behind = panicSpot(o, 0, [-300, 200, 300], 0.5, fixed(-30, -20))
    expect(behind).toEqual([0, 170, 280])
    // attacker to the left (perp side): origin + perp*100 + dir*shift
    const left = panicSpot(o, 0, [100, 600, 300], 0.5, fixed(25, 0))
    expect(left).toEqual([125, 300, 300])
    // attacker to the right: origin - perp*100 + dir*shift
    const right = panicSpot(o, 0, [100, -200, 300], 0.5, fixed(25, 0))
    expect(right).toEqual([125, 100, 300])
  })
  it('the 45 degree cone edges pick the ahead/behind or side branch (source c45 = 0.7071f)', () => {
    // facing +x: an attacker at cos = 0.71 of the view yaw is inside the ahead cone; 0.705 is on the side
    const sq = (c: number) => Math.sqrt(1 - c * c)
    const ahead = panicSpot(o, 0, [100 + 400 * 0.71, 200 + 400 * sq(0.71), 300], 0.5, fixed(40, 10))
    expect(ahead).toEqual([200, 240, 310])
    const side = panicSpot(o, 0, [100 + 400 * 0.705, 200 + 400 * sq(0.705), 300], 0.5, fixed(25, 0))
    expect(side).toEqual([125, 300, 300])
    const behind = panicSpot(
      o,
      0,
      [100 - 400 * 0.71, 200 + 400 * sq(0.71), 300],
      0.5,
      fixed(-30, -20),
    )
    expect(behind).toEqual([0, 170, 280])
    const sideBack = panicSpot(
      o,
      0,
      [100 - 400 * 0.705, 200 + 400 * sq(0.705), 300],
      0.5,
      fixed(25, 0),
    )
    expect(sideBack).toEqual([125, 300, 300])
  })
  it('skill < 0.5: the spot is 200u BEHIND the bot, sideways by rand(-200, 200) x 2', () => {
    const s = panicSpot(o, 0, [500, 200, 300], 0.49, fixed(100, -5))
    expect(s).toEqual([100 - 200, 200 + 200, 295])
  })
})

describe('surprise delay', () => {
  it('is zero when not surprised, the stored delay for 5 s after a panic, then zero again', () => {
    const m = newPanic()
    expect(surpriseDelayTicks(m, 1000)).toBe(0)
    m.surprisedAt = 1000
    m.delay = 15
    expect(surpriseDelayTicks(m, 1000)).toBe(15)
    expect(surpriseDelayTicks(m, 1499)).toBe(15)
    expect(surpriseDelayTicks(m, 1500)).toBe(0)
  })
})

const map = loadArena()
function make() {
  const g = new Game(map, 5)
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
  g.tick = 5000
  b.move.pos = [a.move.pos[0], a.move.pos[1] - 400, a.move.pos[2]] // behind the bot: outside its view cone
  const prof = { skill: 0.6, aggression: 0.5, reactionTime: 0.2, attackDelay: 0, legacy: false }
  return { g, a, b, prof, rng: new Rng(3) }
}

describe('panic through botThink', () => {
  it('a hit from an enemy behind the bot makes it panic: a look spot is set', () => {
    const { g, a, b, prof, rng } = make()
    botThink(g, a, rng, prof)
    expect(botMemOf(a)?.look.spot).toBeNull()
    a.lastAttackerId = b.id
    a.lastAttackedTick = g.tick
    a.health -= 20
    botThink(g, a, rng, prof)
    expect(botMemOf(a)?.look.spot).not.toBeNull()
  })
  it('the same hit is not panicked on twice, and a hit within 5 s of a panic is ignored', () => {
    const { g, a, b, prof, rng } = make()
    botThink(g, a, rng, prof)
    a.lastAttackerId = b.id
    a.lastAttackedTick = g.tick
    botThink(g, a, rng, prof)
    const first = botMemOf(a)?.look.spot
    g.tick += 100 // 1 s later: a new hit, but still surprised
    a.lastAttackedTick = g.tick
    botThink(g, a, rng, prof)
    expect(botMemOf(a)?.look.spot).toEqual(first)
  })
  it('a hit from an enemy standing in plain view does not cause a panic', () => {
    const { g, a, b, prof, rng } = make()
    b.move.pos = [a.move.pos[0], a.move.pos[1] + 300, a.move.pos[2]]
    botThink(g, a, rng, prof)
    const mem = botMemOf(a)
    a.lastAttackerId = b.id
    a.lastAttackedTick = g.tick
    botThink(g, a, rng, prof)
    expect(mem?.panic.surprisedAt).toBeLessThan(0)
  })
})
