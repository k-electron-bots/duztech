import { expect, it } from 'vitest'
import { botThink } from '../src/bot'
import { ORACLE_DEFAULT_PROFILE } from '../src/botprofile'
import { noticeConfig } from '../src/botnoticable'
import { botHear } from '../src/botsense'
import { Game } from '../src/game'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'

// Named bar (#735, stock exchange, judge 12-07): stock kills per alive bot-minute 1.69-2.17 per run, cluster mean 1.92. ONE scenario for sim-vs-stock
// numbers (judge 12-07): the default profile (ORACLE_DEFAULT_PROFILE), 12 bots, seeds 1-20, window ticks 3000-15000 (the stock t30-150 s), botHear on
// the shared step events, module defaults (no noticeAlways), as the fire samplers. Status MISS: pooled 1.620 at 5f14ed5, 437 kills (1.589 at 33f66d0 SUPERSEDED; per seed 1.05-2.10 at 33f66d0, not re-read; the low
// tail is seed 8 at 1.09 and seed 11 at 1.05; no per-seed bar). It stays it.fails so the bar cannot vanish; the plain `it` replaces it when the
// exchange work lands.
// MUST NOT import or call noticeAlways: that is a test convenience, not stock. The same 20 seeds give 1.589 live and 1.715 under noticeAlways
// (+0.13 kills per alive bot-minute, MEASURED), so a stock comparison is only valid on live notice. The guard below is a plain `it` because the
// scenario is an it.fails and would hide a red guard.
it('guard: live notice mode is on (noticeAlways is never set in this file)', () => {
  expect(noticeConfig.always).toBe(false)
})

it.fails('kills per alive bot-minute reach the stock cluster band 1.69-2.17 (#735), single scenario', () => {
  let kills = 0
  let aliveTicks = 0
  for (let seed = 1; seed <= 20; seed++) {
    const g = new Game(loadArena(), seed)
    g.awaitingStart = false
    const rng = new Rng(seed)
    for (let i = 0; i < 6; i++) {
      g.addPlayer(i + 1, `t${i}`, 'T', true)
      g.addPlayer(i + 101, `ct${i}`, 'CT', true)
    }
    for (let t = 0; t < 15000; t++) {
      for (const p of g.players.values()) botThink(g, p, rng, ORACLE_DEFAULT_PROFILE)
      const ev = g.step()
      botHear(g, ev, rng)
      if (t < 3000) continue
      for (const e of ev) if (e.t === 'kill') kills++
      for (const p of g.players.values()) if (p.alive) aliveTicks++
    }
  }
  const perBotMin = kills / (aliveTicks / 100 / 60)
  console.log(
    `single scenario: ${perBotMin.toFixed(3)} kills per alive bot-minute (stock band 1.69-2.17), ${kills} kills`,
  )
  expect(perBotMin).toBeGreaterThanOrEqual(1.69)
  expect(perBotMin).toBeLessThanOrEqual(2.17)
}, 300000)
