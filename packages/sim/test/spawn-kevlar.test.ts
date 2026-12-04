import { describe, expect, it } from 'vitest'
import { Game } from '../src/game'
import { loadArena } from '../src/maps/arena'

/**
 * Spawn kevlar [U]: the reference gives nothing at spawn, a player buys armor. This replica has no
 * buy phase (Karim's ruling), so every player who gets the default loadout also gets Kevlar
 * (armor 100, NO helmet). Survivors skip the default-items reset in the source, so they keep the
 * armor they carry into the next round (row 1.36 note, docs/fidelity/round-flow.md).
 */
const map = loadArena()
const make = () => {
  const g = new Game(map, 8)
  g.awaitingStart = false
  const t = g.addPlayer(1, 't', 'T')
  const ct = g.addPlayer(2, 'ct', 'CT')
  return { g, t, ct }
}

describe('spawn kevlar [U]', () => {
  it('a fresh spawn has armor 100 and no helmet', () => {
    const { g, t } = make()
    g.spawn(t)
    expect(t.armor).toBe(100)
    expect(t.helmet).toBe(false)
  })

  it('a round start gives a dead or new player armor 100 without a helmet', () => {
    const { g, t, ct } = make()
    g.startRound()
    t.alive = false
    t.armor = 0
    ct.alive = false
    ct.armor = 12
    ct.helmet = true
    g.startRound()
    expect(t.armor).toBe(100)
    expect(t.helmet).toBe(false)
    expect(ct.armor).toBe(100)
    expect(ct.helmet).toBe(false)
  })

  it('a survivor keeps the armor and helmet state it carried (source: survivors skip the default items)', () => {
    const { g, t, ct } = make()
    g.startRound()
    t.armor = 37.5
    t.helmet = true
    ct.armor = 0
    g.startRound()
    expect(t.armor).toBe(37.5)
    expect(t.helmet).toBe(true)
    expect(ct.armor).toBe(0)
    expect(ct.helmet).toBe(false)
  })

  it('a player who joins during freeze enters with armor 100 and no helmet', () => {
    const { g } = make()
    g.startRound()
    const late = g.addPlayer(3, 'late', 'T')
    g.step()
    expect(late.alive).toBe(true)
    expect(late.armor).toBe(100)
    expect(late.helmet).toBe(false)
  })
})

describe('spawn kevlar through the join and team-switch paths', () => {
  it('a bot added during freeze enters with armor 100, no helmet', () => {
    const { g } = make()
    g.startRound()
    const bot = g.addPlayer(1001, 'Bot 1', 'CT', true)
    g.step()
    expect(bot.alive).toBe(true)
    expect(bot.armor).toBe(100)
    expect(bot.helmet).toBe(false)
  })

  it('a player who switches team during freeze respawns with armor 100, no helmet', () => {
    const { g, t } = make()
    g.startRound()
    t.armor = 3
    t.helmet = true
    t.team = 'CT'
    t.alive = false // what Room.setTeam does: re-enters at the next freeze spawn
    g.step()
    expect(t.alive).toBe(true)
    expect(t.armor).toBe(100)
    expect(t.helmet).toBe(false)
  })
})
