import { describe, expect, it } from 'vitest'
import { botThink } from '../src/bot'
import { Game } from '../src/game'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'

// Row 1.223 oracle-data eval (water share of alive bots), NOT a pin until the bar is met.
// Oracle: packages/sim/test/fixtures/oracle/kills-falls-drowning/run-1..6.txt, DUZJ samples every 2 s, 40 non-first rounds, time from the
// first non-Buy sample. Wet zone x -1925..-1650 and pos z < -80. Pooled share at 14-20 s: 345 of 1071 = 32.2% (30.4% at 16-18 s, n=332).
// A-priori bar (judge): the stack lands within 10 pp of 32.2%, pooled over >= 20 seeds of 6v6, sampled at 14, 16, 18 and 20 s after the
// freeze ends, rounds after the first. Measured 12-07: #656 alone 2.1% at 17.5 s, full stack 7.0% (3 seeds), so this is red by design.
// Enable condition: set WATER_SHARE_EVAL=1 (about 5 minutes). When the bar is met, change it.fails to it and drop the env gate.
const ORACLE_SHARE = 345 / 1071
const BAR_PP = 0.1
const SEEDS = 20
const wet = (x: number, z: number) => x > -1925 && x < -1650 && z < -80

const run = process.env.WATER_SHARE_EVAL ? it.fails : it.skip

describe('water share vs the oracle (row 1.223)', () => {
  run(
    'row 1.223: wet-zone share of alive bots at 14-20 s is within 10 pp of the oracle 32.2% over 20 seeds',
    () => {
      const at = [1400, 1600, 1800, 2000]
      let n = 0
      let w = 0
      for (let seed = 1; seed <= SEEDS; seed++) {
        const g = new Game(loadArena(), seed)
        g.awaitingStart = false
        const rng = new Rng(seed)
        for (let i = 0; i < 6; i++) {
          g.addPlayer(i + 1, `t${i}`, 'T', true)
          g.addPlayer(i + 101, `ct${i}`, 'CT', true)
        }
        let freeze = g.freezeUntilTick
        let round = 0
        for (let t = 0; t < 60000; t++) {
          for (const p of g.players.values()) if (p.alive) botThink(g, p, rng, 1)
          g.step()
          if (g.freezeUntilTick !== freeze) {
            freeze = g.freezeUntilTick
            round++
          }
          if (round >= 1 && at.includes(g.tick - g.freezeUntilTick))
            for (const p of g.players.values())
              if (p.alive) {
                n++
                if (wet(p.move.pos[0], p.move.pos[2])) w++
              }
        }
      }
      expect(n).toBeGreaterThan(1000)
      expect(Math.abs(w / n - ORACLE_SHARE)).toBeLessThanOrEqual(BAR_PP)
    },
    1800000,
  )
})
