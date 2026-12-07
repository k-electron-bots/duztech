import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cadenceEveryFrame, cadenceReset } from './support/cadence-seam'
import { botMemOf, botThink } from '../src/bot'
import { acquiredFor, acquireUpdate, newAcquire } from '../src/botacquire'
import { equipAllowed, reloadDecision, shouldRearm } from '../src/botreload'
import { Game, type Player } from '../src/game'
import { newGun } from '../src/gun'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'
import type { Vec3 } from '../src/vec'
import { noticeAlways } from '../src/botnoticable'

// Single-call fixtures: every tick is a full Update frame (test seam, later frames run the real cadence).
beforeEach(() => cadenceEveryFrame())
afterEach(() => cadenceReset())

// Legacy duel setups assume an enemy in view is noticed at once: this suite opts out of the IsNoticable roll (row 1.196).
noticeAlways()

// CCSBot::SetEnemy (cs_bot.cpp:370-377): the acquire stamp moves only when the enemy pointer changes; m_enemy is cleared
// by the idle state (cs_bot_idle.cpp:40) and on awareness of the enemy's death (cs_bot_update.cpp:430-436).
// CCSBot::DoEquip / EquipBestWeapon / EquipPistol (cs_bot_weapon.cpp:415-480): a 5 s throttle from the last equip.
describe('acquire stamp (SetEnemy semantics)', () => {
  it('a new enemy stamps the tick; the same enemy re-sighted keeps the first stamp', () => {
    const a = newAcquire()
    expect(acquiredFor(a, 100)).toBe(-1)
    acquireUpdate(a, 100, 7, true, false)
    expect(acquiredFor(a, 130)).toBe(30)
    acquireUpdate(a, 131, 7, true, false)
    expect(acquiredFor(a, 150)).toBe(50)
  })
  it('a brief sight loss while the chase is on keeps the stamp, and a re-sight does not restart it', () => {
    const a = newAcquire()
    acquireUpdate(a, 100, 7, true, false)
    acquireUpdate(a, 110, null, true, true)
    acquireUpdate(a, 300, null, true, true)
    expect(acquiredFor(a, 300)).toBe(200)
    acquireUpdate(a, 301, 7, true, true)
    expect(acquiredFor(a, 320)).toBe(220)
  })
  it('a different enemy restamps', () => {
    const a = newAcquire()
    acquireUpdate(a, 100, 7, true, false)
    acquireUpdate(a, 200, 8, true, false)
    expect(acquiredFor(a, 250)).toBe(50)
  })
  it('the enemy dying, or the chase ending, clears it, so the next sighting stamps afresh', () => {
    const dead = newAcquire()
    acquireUpdate(dead, 100, 7, true, false)
    acquireUpdate(dead, 110, null, false, true)
    expect(acquiredFor(dead, 120)).toBe(-1)
    acquireUpdate(dead, 400, 7, true, false)
    expect(acquiredFor(dead, 450)).toBe(50)
    const idle = newAcquire()
    acquireUpdate(idle, 100, 7, true, false)
    acquireUpdate(idle, 110, null, true, false)
    expect(acquiredFor(idle, 120)).toBe(-1)
  })
})

describe('equip throttle (minEquipInterval 5 s)', () => {
  it('equipping is refused for 5 s (500 ticks) after the last equip, and always allowed before the first', () => {
    expect(equipAllowed(499)).toBe(false)
    expect(equipAllowed(500)).toBe(true)
    expect(equipAllowed(0)).toBe(false)
    expect(equipAllowed(1e9)).toBe(true)
  })
  const base = {
    enemiesRemaining: 1,
    reloading: false,
    clip: 0,
    clipMax: 30,
    isPistol: false,
    isAwp: false,
    pistolHasAmmo: true,
    skill: 0.6,
    attacking: true,
    sinceSawEnemy: 0,
    equipOk: true,
  }
  it('a throttled pistol swap does nothing at all: it does not fall back to reloading', () => {
    expect(reloadDecision(base)).toBe('pistol')
    expect(reloadDecision({ ...base, equipOk: false })).toBe('none')
  })
  it('the throttle does not touch plain reloads', () => {
    expect(reloadDecision({ ...base, equipOk: false, skill: 0.4 })).toBe('reload')
  })
  it('a throttled rearm stays on the pistol', () => {
    expect(shouldRearm(true, false, true, 501, true)).toBe(true)
    expect(shouldRearm(true, false, true, 501, false)).toBe(false)
  })
})

const map = loadArena()
function make(skill: number) {
  const g = new Game(map, 5)
  g.awaitingStart = false
  g.addPlayer(1, 'a', 'T', true)
  g.addPlayer(2, 'b', 'CT', false)
  g.addPlayer(3, 'c', 'CT', false)
  g.step()
  const a = g.players.get(1) as Player
  const b = g.players.get(2) as Player
  const c = g.players.get(3) as Player
  a.move.pos = [-1540.68, 35, 224.03]
  a.move.onGround = true
  a.move.yaw = 90
  a.input.cmd = { ...a.input.cmd, yaw: 90 }
  g.freezeUntilTick = 0
  g.phase = 'live'
  const prof = { skill, aggression: 0.5, reactionTime: 0.2, attackDelay: 0, legacy: false }
  const rifle = newGun('m4a1')
  rifle.reserve = 60
  a.guns[1] = rifle
  a.slot = 1
  c.move.pos = [a.move.pos[0], a.move.pos[1] - 1500, a.move.pos[2] - 1000] as Vec3
  return { g, a, b, c, prof, rifle, rng: new Rng(3) }
}
const behind = (b: Player, a: Player) => {
  b.move.pos = [a.move.pos[0], a.move.pos[1] - 400, a.move.pos[2]] as Vec3
}
const ahead = (b: Player, a: Player) => {
  b.move.pos = [a.move.pos[0], a.move.pos[1] + 300, a.move.pos[2]] as Vec3
}

describe('acquire stamp through botThink', () => {
  it('a sight loss and re-sight of the same enemy keeps the stamp; the enemy dying clears it', () => {
    const { g, a, b, prof, rng } = make(0.5)
    g.tick = 1000
    ahead(b, a)
    botThink(g, a, rng, prof)
    const m = botMemOf(a)
    if (!m) throw new Error('no mem')
    expect(m.acquire.at).toBe(1000)
    behind(b, a)
    g.tick = 1100
    botThink(g, a, rng, prof)
    expect(m.acquire.foe).toBe(b.id) // still its enemy while it chases
    ahead(b, a)
    g.tick = 1150
    botThink(g, a, rng, prof)
    expect(m.acquire.at).toBe(1000)
    behind(b, a)
    b.alive = false
    g.tick = 1200
    botThink(g, a, rng, prof)
    // Overshoot (row 1.199): it has not noticed the death yet, so the body stays its enemy.
    expect(m.acquire.foe).toBe(b.id)
    g.tick = 1250 // exactly 1 - skill s after the noticed death: still not aware (strict >)
    botThink(g, a, rng, prof)
    expect(m.acquire.foe).toBe(b.id)
    g.tick = 1251
    botThink(g, a, rng, prof)
    expect(m.acquire.foe).toBe(-1)
  })
})

describe('equip throttle through botThink', () => {
  function pistolSwap(sinceEquip: number) {
    const { g, a, b, prof, rifle, rng } = make(0.6)
    behind(b, a)
    g.tick = 1000
    botThink(g, a, rng, prof)
    const m = botMemOf(a)
    if (!m) throw new Error('no mem')
    m.equipAt = g.tick - sinceEquip
    rifle.ammo = 0
    ahead(b, a)
    g.tick++
    botThink(g, a, rng, prof)
    return { a, m }
  }
  it('stamp: an empty-clip swap to the pistol 499 ticks after the last equip is refused, 500 is allowed', () => {
    const early = pistolSwap(500) // one tick passes in the helper: 501 elapsed
    expect(early.a.input.slot).toBe(2)
    const late = pistolSwap(498) // 499 elapsed
    expect(late.a.input.slot).not.toBe(2)
    expect(late.a.input.reload).toBe(false)
    const edge = pistolSwap(499) // 500 elapsed
    expect(edge.a.input.slot).toBe(2)
  })
  it('a successful swap stamps the equip time', () => {
    const r = pistolSwap(1000)
    expect(r.m.equipAt).toBe(1001)
  })
})

describe('the surprise stun counts from the acquire stamp', () => {
  // A latency pin: real cadence (seam off for this block), the shot comes at the first Update after the stun ends.
  beforeEach(() => cadenceReset())
  it('a 10 tick sight loss does not restart the stun clock: first shot at acquire + delay', () => {
    const { g, a, b, prof, rng } = make(0.6)
    const p0 = { ...prof, reactionTime: 0 }
    g.tick = 5000
    ahead(b, a)
    botThink(g, a, rng, p0)
    const m = botMemOf(a)
    if (!m) throw new Error('no mem')
    m.panic.surprisedAt = g.tick
    m.panic.delay = 100
    let fired = -1
    for (let i = 1; i <= 300 && fired < 0; i++) {
      g.tick++
      if (i < 10) b.move.pos = [a.move.pos[0], a.move.pos[1], a.move.pos[2] - 1000] as Vec3
      else ahead(b, a)
      botThink(g, a, rng, p0)
      if (a.input.fire) fired = g.tick
    }
    // SUPERSEDED: toBe(5100) (a decision every tick). The stun is a time compare at an Update frame, so the first shot is the first Update at or after it.
    expect(fired).toBeGreaterThanOrEqual(5100)
    expect(fired).toBeLessThanOrEqual(5100 + 2 * 12) // one Update for the stun, one for the aim gate after re-sight (observed 5120)
  })
})

// "stamp" tests are game-time arithmetic (cs_bot_weapon.cpp:415-480 compares gpGlobals->time with the equip stamp), cadence independent, so they
// run under the every-frame seam. The seam-off counterparts below check the same event lands within [N, N + 12 frames] of the stamp time.
describe('equip throttle at real cadence (seam off)', () => {
  beforeEach(() => cadenceReset())
  const EQUIP_TICKS = 500 // the 5 s throttle, cs_bot_weapon.cpp
  const UPDATE_FRAMES = 12
  /** Frames from the stamp time until the bot asks for the pistol (slot 2), or -1 within 3 Update periods after the throttle opens. */
  const swapAfter = (elapsedAtStart: number) => {
    const { g, a, b, prof, rifle, rng } = make(0.6)
    behind(b, a)
    g.tick = 1000
    botThink(g, a, rng, prof) // spawn stamps
    const m = botMemOf(a)
    if (!m) throw new Error('no mem')
    const stamp = g.tick - elapsedAtStart
    m.equipAt = stamp
    rifle.ammo = 0
    ahead(b, a)
    const frames = Math.max(0, EQUIP_TICKS - elapsedAtStart) + 3 * UPDATE_FRAMES
    for (let i = 0; i < frames; i++) {
      g.tick++
      botThink(g, a, rng, prof)
      if (a.input.slot === 2) return g.tick - stamp
    }
    return -1
  }
  it('open throttle: the swap comes at the first Update (within 12 frames); at 499 elapsed it waits for the throttle, then the next Update', () => {
    const open = swapAfter(1000)
    expect(open).toBeGreaterThan(1000)
    expect(open).toBeLessThanOrEqual(1000 + UPDATE_FRAMES + 1)
    const gated = swapAfter(EQUIP_TICKS - 1)
    // SUPERSEDED (seam-on stamp test: allowed at exactly 500 elapsed): the swap is decided at an Update frame at or after the stamp opens.
    expect(gated).toBeGreaterThanOrEqual(EQUIP_TICKS)
    expect(gated).toBeLessThanOrEqual(EQUIP_TICKS + UPDATE_FRAMES + 1)
  })
})

describe('equip timer wiring through botThink', () => {
  const hidden = (b: Player, a: Player) => {
    b.move.pos = [a.move.pos[0], a.move.pos[1], a.move.pos[2] - 1000] as Vec3
  }
  /** On the pistol after an empty-clip swap, then unseen for 700 ticks with the equip timer `since` ticks old each tick. */
  function rearm(since: number) {
    const { g, a, b, prof, rifle, rng } = make(0.6)
    g.tick = 1000
    ahead(b, a)
    b.health = 1e6
    rifle.ammo = 0
    botThink(g, a, rng, prof)
    const m = botMemOf(a)
    if (!m) throw new Error('no mem')
    expect(m.pistolHold).toBe(true)
    a.slot = 2 // the swap the bot asked for
    hidden(b, a)
    let rearmedAt = -1
    for (let i = 0; i < 700 && rearmedAt < 0; i++) {
      g.tick++
      m.equipAt = g.tick - since
      botThink(g, a, rng, prof)
      if (!m.pistolHold) rearmedAt = g.tick
    }
    return { m, rearmedAt }
  }
  it('stamp: a rearm at 500 ticks since the last equip goes through and stamps the equip time', () => {
    const r = rearm(500)
    expect(r.rearmedAt).toBeGreaterThan(0)
    expect(r.m.equipAt).toBe(r.rearmedAt)
  })
  it('stamp: a rearm at 499 ticks since the last equip is refused: it stays on the pistol', () => {
    const r = rearm(499)
    expect(r.rearmedAt).toBe(-1)
    expect(r.m.pistolHold).toBe(true)
  })
  it('death and a new round both invalidate the equip timer', () => {
    const { g, a, b, prof, rng } = make(0.6)
    g.tick = 1000
    ahead(b, a)
    botThink(g, a, rng, prof)
    const m = botMemOf(a)
    if (!m) throw new Error('no mem')
    m.equipAt = 1000
    g.freezeUntilTick += 777
    botThink(g, a, rng, prof)
    expect(m.equipAt).toBe(-1e9)
    m.equipAt = 1001
    a.alive = false
    botThink(g, a, rng, prof)
    expect(m.equipAt).toBe(-1e9)
  })
})
