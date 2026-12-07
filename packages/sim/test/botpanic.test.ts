import { afterEach, describe, expect, it } from 'vitest'
import { attackerSeen, botMemOf, botThink } from '../src/bot'
import { cadenceEveryFrame, cadenceReset } from './support/cadence-seam'
import { newPanic, panicSpot, shouldPanic, surpriseDelayTicks } from '../src/botpanic'
import { Game, type Player } from '../src/game'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'
import type { Vec3 } from '../src/vec'
import { noticeAlways } from '../src/botnoticable'

// Legacy duel setups assume an enemy in view is noticed at once: this suite opts out of the IsNoticable roll (row 1.196).
noticeAlways()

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

// Seam policy (judge 12-07): the decision-logic tests below (a look spot is set, a plain-view hit is consumed, the stun length roll) opt in to the
// every-frame seam (cadenceEveryFrame, default OFF, reset after each test) because they hand-set g.tick and call botThink without stepping, which
// real cadence reads as non-Update frames; none asserts a duration, rate or tick count under the seam. The two timing tests run at REAL cadence
// with g.step and no seam, and a seam-off headline test below proves a hit from behind panics within one Update period.
afterEach(() => cadenceReset())
const UPDATE = 12

describe('panic through botThink', () => {
  it('a hit from an enemy behind the bot makes it panic: a look spot is set', () => {
    cadenceEveryFrame()
    const { g, a, b, prof, rng } = make()
    botThink(g, a, rng, prof)
    expect(botMemOf(a)?.look.spot).toBeNull()
    a.lastAttackerId = b.id
    a.lastAttackedTick = g.tick
    a.health -= 20
    botThink(g, a, rng, prof)
    expect(botMemOf(a)?.look.spot).not.toBeNull()
  })
  // Real cadence, no seam. A panic draws the stun length, rand(0.1, 0.2) s: counting those draws counts panics. The first hit panics (one draw,
  // within one Update period), and a new hit one Update later is inside the 5 s lockout (a hit 1 s later would not test it: the stun has cleared by then) (cs_bot.cpp TakeDamage), so there is no second draw. (The old
  // assertion compared look.spot, which now finishes arriving within that second; surprisedAt clears when the stun ends.)
  it('headline at real cadence: a hit from behind panics within one Update period; the same hit is not panicked on twice, a hit within 5 s is ignored', () => {
    const { g, a, b, prof } = make()
    const rng = new Rng(3)
    let stunDraws = 0
    const real = rng.range.bind(rng)
    rng.range = (lo: number, hi: number) => {
      if (lo === 0.1 && hi === 0.2) stunDraws++
      return real(lo, hi)
    }
    for (let t = 0; t < 2 * UPDATE; t++) {
      botThink(g, a, rng, prof)
      g.step()
    }
    expect(stunDraws).toBe(0)
    const hit = g.tick
    a.lastAttackerId = b.id
    a.lastAttackedTick = hit
    let t = 0
    for (; t < UPDATE + 1 && stunDraws === 0; t++) {
      botThink(g, a, rng, prof)
      g.step()
    }
    expect(stunDraws).toBe(1)
    expect(g.tick - hit).toBeLessThanOrEqual(UPDATE + 1)
    for (let i = 0; i < UPDATE + 1; i++) {
      botThink(g, a, rng, prof)
      g.step()
    }
    a.lastAttackedTick = g.tick // a new hit one Update later, inside the 5 s lockout
    for (let i = 0; i < 2 * UPDATE; i++) {
      botThink(g, a, rng, prof)
      g.step()
    }
    expect(stunDraws).toBe(1)
  })
  it('a hit from an enemy standing in plain view does not cause a panic', () => {
    cadenceEveryFrame()
    const { g, a, b, prof, rng } = make()
    b.move.pos = [a.move.pos[0], a.move.pos[1] + 300, a.move.pos[2]]
    botThink(g, a, rng, prof)
    const mem = botMemOf(a)
    a.lastAttackerId = b.id
    a.lastAttackedTick = g.tick
    botThink(g, a, rng, prof)
    expect(mem?.panic.seenHit).toBe(g.tick) // the hit was consumed
    expect(mem?.panic.surprisedAt).toBeLessThan(0)
    expect(mem?.look.spot).toBeNull()
  })
  it('a teammate hit does not stamp the victim, an enemy hit does (damage())', () => {
    const { g, a, b } = make()
    const dmg = (att: Player, vic: Player) =>
      (g as unknown as { damage: (...x: unknown[]) => void }).damage(
        att,
        vic,
        5,
        0,
        'chest',
        'usp',
        [],
      )
    b.team = a.team
    dmg(b, a)
    expect(a.lastAttackerId).toBe(-1)
    expect(a.lastAttackedTick).toBe(-1)
    b.team = a.team === 'T' ? 'CT' : 'T'
    dmg(b, a)
    expect(a.lastAttackerId).toBe(b.id)
    expect(a.lastAttackedTick).toBe(g.tick)
  })
  it('a dead attacker is ignored: no panic', () => {
    const { g, a, b, prof, rng } = make()
    botThink(g, a, rng, prof)
    a.lastAttackerId = b.id
    a.lastAttackedTick = g.tick
    b.alive = false
    botThink(g, a, rng, prof)
    expect(botMemOf(a)?.look.spot).toBeNull()
    expect(botMemOf(a)?.panic.surprisedAt).toBeLessThan(0)
  })
  it('the attacker check uses the view cone: in front is seen, behind is not', () => {
    const { g, a, b } = make()
    b.move.pos = [a.move.pos[0], a.move.pos[1] + 300, a.move.pos[2]]
    const eye = g.eyePos(a)
    expect(attackerSeen(g, eye, 90, b)).toBe(true)
    expect(attackerSeen(g, eye, -90, b)).toBe(false) // facing away: every spot is outside the cone
  })
})

describe('the stun delays the first shot', () => {
  // Real cadence, no seam: acquire the enemy through real ticks, then stamp the stun and run real ticks until the first pull.
  function firstFire(delay: number) {
    const { g, a, b } = make()
    const prof = { skill: 0.6, aggression: 0.5, reactionTime: 0, attackDelay: 0, legacy: false }
    const rng = new Rng(3)
    b.move.pos = [a.move.pos[0], a.move.pos[1] + 300, a.move.pos[2]] // in plain view
    const m0 = () => botMemOf(a)
    for (let i = 0; i < 4 * UPDATE && (m0()?.seenSince ?? -1) < 0; i++) {
      botThink(g, a, rng, prof)
      g.step()
    }
    const m = m0()
    if (!m) throw new Error('no mem')
    const seen = m.seenSince
    m.panic.surprisedAt = g.tick
    m.panic.delay = delay
    let fired = -1
    for (let i = 0; i < 400 && fired < 0; i++) {
      botThink(g, a, rng, prof)
      if (a.input.fire) fired = g.tick
      g.step()
    }
    return { fired, seen, m }
  }
  it('no shot until the delay ticks after the enemy was acquired, then it fires and the surprise clears', () => {
    const base = firstFire(0)
    expect(base.fired).toBeGreaterThan(0)
    const d = 80 // a burst window opens at 80 ticks (100 Hz), so the stun is the only gate at that tick
    const r = firstFire(d)
    // SUPERSEDED: was toBe(seen + d) (the rapid-fire toggle was on every tick). The toggle is Upkeep content (cs_bot_update.cpp:37-38),
    // flipped every 1/30 s = 4 frames of 10 ms (bot.cpp:65-80), so after the stun ends the pull waits at most one off period (<= 4 frames)
    // beyond the delay, and never fires before it. Old 5080, new 5086 on this fixture.
    const UPKEEP_FRAMES = Math.ceil(1 / 30 / 0.01)
    expect(r.fired).toBeGreaterThanOrEqual(r.seen + d)
    // Real cadence: the decision that pulls is made on an Update frame (up to 12 ticks after the stun ends), then the Upkeep toggle's off period.
    expect(r.fired).toBeLessThanOrEqual(r.seen + d + UPDATE + 2 * UPKEEP_FRAMES)
    expect(r.fired).toBeGreaterThan(base.fired) // the stun really delayed it
    expect(r.m.panic.surprisedAt).toBeLessThan(0) // ClearSurpriseDelay
    expect(r.m.panic.delay).toBe(0)
  })
})

describe('the stun length roll', () => {
  it('a panic rolls the stun from rand(0.1, 0.2) s', () => {
    cadenceEveryFrame()
    const { g, a, b, prof } = make()
    const rng = new Rng(3)
    const calls: [number, number][] = []
    const real = rng.range.bind(rng)
    rng.range = (lo: number, hi: number) => {
      calls.push([lo, hi])
      return real(lo, hi)
    }
    botThink(g, a, rng, prof)
    a.lastAttackerId = b.id
    a.lastAttackedTick = g.tick
    botThink(g, a, rng, prof)
    expect(calls).toContainEqual([0.1, 0.2])
    const d = botMemOf(a)?.panic.delay ?? 0
    expect(d).toBeGreaterThanOrEqual(10)
    expect(d).toBeLessThanOrEqual(20)
  })
})
