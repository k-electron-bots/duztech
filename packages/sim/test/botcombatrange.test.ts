import { describe, expect, it } from 'vitest'
import { botMemOf, botThink } from '../src/bot'
import { attackStep, combatRangeFor, newAttack } from '../src/botattack'
import { ORACLE_DEFAULT_PROFILE } from '../src/botprofile'
import { Game } from '../src/game'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'

// CCSBot::Initialize: m_combatRange = RANDOM_FLOAT(325, 425), once per bot (cs_bot_init.cpp:161) [R]. The attack
// state's range band is combatRange +/- 125 (cs_bot_attack.cpp:494-497).
describe('per-bot combat range', () => {
  it('is uniform in [325, 425), deterministic, and not constant', () => {
    const xs: number[] = []
    for (let seed = 1; seed <= 100; seed++)
      for (let id = 1; id <= 12; id++) xs.push(combatRangeFor(seed, id))
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(325)
    expect(Math.max(...xs)).toBeLessThan(425)
    expect(combatRangeFor(7, 3)).toBe(combatRangeFor(7, 3))
    const quart = [0, 0, 0, 0]
    for (const x of xs) quart[Math.min(3, Math.floor((x - 325) / 25))] += 1
    for (const q of quart) expect(q / xs.length).toBeGreaterThan(0.2) // each quarter holds about 25%
    const mean = xs.reduce((a, b) => a + b, 0) / xs.length
    expect(mean).toBeGreaterThan(370)
    expect(mean).toBeLessThan(380)
  })
  it('the band uses the bot own range', () => {
    // skill .5 dodger, enemy in sight at 520 u: past 325+125 = 450, inside 425+125 = 550.
    const run = (range: number) => {
      const a = newAttack(range)
      a.dodges = true
      a.lastTick = 99 // inside the fight (no re-entry)
      a.pinnedAt = 1e9 // no pinned-down retreat
      return attackStep(a, new Rng(1), 100, 520, 0.5, false, false, true).forward
    }
    expect(run(325)).toBe(1)
    expect(run(425)).toBe(0)
  })
  it('a bot keeps its range for life, including across a respawn', () => {
    const g = new Game(loadArena(), 5)
    g.awaitingStart = false
    const rng = new Rng(5)
    g.addPlayer(1, 't', 'T', true)
    g.addPlayer(101, 'ct', 'CT', true)
    for (let t = 0; t < 50; t++) {
      for (const p of g.players.values()) botThink(g, p, rng, ORACLE_DEFAULT_PROFILE)
      g.step()
    }
    const p1 = g.players.get(1)
    if (!p1) throw new Error('player 1 missing')
    const rangeOf = () => botMemOf(p1)?.attack.combatRange
    expect(rangeOf()).toBe(combatRangeFor(5, 1))
    const before = rangeOf()
    // die and respawn
    p1.alive = false
    for (let t = 0; t < 3000; t++) {
      for (const p of g.players.values()) botThink(g, p, rng, ORACLE_DEFAULT_PROFILE)
      g.step()
      if (!p1.alive && g.phase === 'live') break
    }
    for (let t = 0; t < 4000; t++) {
      for (const p of g.players.values()) botThink(g, p, rng, ORACLE_DEFAULT_PROFILE)
      g.step()
    }
    expect(rangeOf()).toBe(before)
  })
})
