import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { botMemOf, botThink } from '../src/bot'
import { noticeAlways } from '../src/botnoticable'
import { Game, type Player } from '../src/game'
import { newGun } from '../src/gun'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'
import type { Vec3 } from '../src/vec'
import { cadenceEveryFrame, cadenceReset } from './support/cadence-seam'

// GetTimeSinceLastSawEnemy (cs_bot.h:1244) reads m_lastSawEnemyTimestamp, stamped (a) every Update while the CURRENT enemy passes IsVisible
// with no FOV check (cs_bot_update.cpp:436-446; m_enemy persists through a sight loss) and (b) at attack entry (cs_bot_statemachine.cpp:338);
// CCSBot::Reset zeroes it (cs_bot_init.cpp:229). ReloadCheck, the rearm check and the silencer check read it (cs_bot_weapon.cpp:688-757,
// cs_bot_update.cpp:547). The sim used to stamp only while engaging (in view cone and noticed), so an enemy in plain line of sight behind the bot
// did not count as seen.
beforeEach(() => cadenceEveryFrame())
afterEach(() => cadenceReset())
noticeAlways()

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
  const prof = { skill: 0.4, aggression: 0.5, reactionTime: 0.2, attackDelay: 0, legacy: false }
  const rifle = newGun('m4a1')
  rifle.reserve = 60
  rifle.ammo = 12 // 40% of 30: at or under the 0.6 reload ratio
  a.guns[1] = rifle
  a.slot = 1
  // the enemy behind the bot: outside its view cone, in plain line of sight (the arena spot the reload tests use)
  b.move.pos = [a.move.pos[0], a.move.pos[1] - 400, a.move.pos[2]] as Vec3
  return { g, a, b, prof, rng: new Rng(3) }
}
const mem = (a: Player) => {
  const m = botMemOf(a)
  if (!m) throw new Error('no bot mem')
  return m
}

describe('m_lastSawEnemyTimestamp stamps (sinceSaw port)', () => {
  it('the current enemy in line of sight but outside the view cone, bot not engaging: the stamp advances and no reload starts', () => {
    const { g, a, b, prof, rng } = make()
    g.tick = 1000
    botThink(g, a, rng, prof) // creates the mem; no enemy pointer yet, 2000 ticks unseen: a 40% clip reloads
    expect(a.input.reload).toBe(true)
    const m = mem(a)
    m.acquire = { foe: b.id, at: 900 } // m_enemy persists
    m.lastEngaged = -1000
    m.wasEngaging = false
    m.lastFoe = null
    m.lastSaw = -1000
    a.input.reload = false
    a.prevReload = false
    g.tick = 1001
    botThink(g, a, rng, prof)
    expect(m.lastSaw).toBe(1001)
    expect(a.input.reload).toBe(false)
  })
  it('the same state without an enemy pointer stamps nothing and reloads', () => {
    const { g, a, prof, rng } = make()
    g.tick = 1000
    botThink(g, a, rng, prof)
    const m = mem(a)
    m.acquire = { foe: -1, at: 0 }
    m.lastEngaged = -1000
    m.wasEngaging = false
    m.lastFoe = null
    m.lastSaw = -1000
    a.input.reload = false
    a.prevReload = false
    g.tick = 1001
    botThink(g, a, rng, prof)
    expect(m.lastSaw).toBe(-1000)
    expect(a.input.reload).toBe(true)
  })
  it('a 40% clip: seen 2.0 s ago does not reload, seen 3.2 s ago does (enemy pointer cleared, so nothing re-stamps)', () => {
    const run = (agoTicks: number) => {
      const { g, a, prof, rng } = make()
      g.tick = 1000
      botThink(g, a, rng, prof)
      const m = mem(a)
      m.acquire = { foe: -1, at: 0 }
      m.wasEngaging = false
      m.lastFoe = null
      m.lastSaw = 1001 - agoTicks
      m.lastEngaged = 1001 - agoTicks
      a.input.reload = false
      a.prevReload = false
      g.tick = 1001
      botThink(g, a, rng, prof)
      return a.input.reload
    }
    expect(run(200)).toBe(false)
    expect(run(299)).toBe(false)
    expect(run(301)).toBe(true)
    expect(run(320)).toBe(true)
  })
  it('the stamp is independent of the engagement clock: a long-ago engagement with a fresh stamp does not reload', () => {
    const { g, a, prof, rng } = make()
    g.tick = 1000
    botThink(g, a, rng, prof)
    const m = mem(a)
    m.acquire = { foe: -1, at: 0 }
    m.wasEngaging = false
    m.lastFoe = null
    m.lastEngaged = -1000
    m.lastSaw = 1001 - 150
    a.input.reload = false
    a.prevReload = false
    g.tick = 1001
    botThink(g, a, rng, prof)
    expect(a.input.reload).toBe(false)
  })
  it('attack entry stamps it: an enemy in view and noticed sets the stamp to now', () => {
    const { g, a, b, prof, rng } = make()
    b.move.pos = [a.move.pos[0], a.move.pos[1] + 300, a.move.pos[2]] as Vec3
    g.tick = 1000
    botThink(g, a, rng, prof)
    expect(mem(a).lastSaw).toBe(1000)
  })
  it('CCSBot::Reset at a new round clears it (cs_bot_init.cpp:229)', () => {
    const { g, a, prof, rng } = make()
    g.tick = 1000
    botThink(g, a, rng, prof)
    const m = mem(a)
    m.acquire = { foe: -1, at: 0 }
    m.lastSaw = 1000
    g.freezeUntilTick = 5000 // a new round
    g.tick = 1001
    botThink(g, a, rng, prof)
    expect(m.lastSaw).toBe(-1000)
  })
})
