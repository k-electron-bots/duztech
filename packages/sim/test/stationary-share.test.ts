// LABEL: superseded by fixtures/measured/stationary-share-4c49075.json (merged-head 20-seed run, pooled <10 u/s 0.371). This fb2c173 file is kept as history only.
// LABEL: the committed output fixtures/measured/stationary-share-fb2c173.json is MEASURED at fb2c173, superseded by the merged-head 20-seed run when CPU allows. Do not quote its 0.366 as current.
// MEASURED harness (not a parity claim). Run: STAT=1 SEEDS=20 OUT=<file> npx vitest run test/stationary-share.test.ts. Live notice + real cadence (set explicitly below).
// Output committed at fixtures/measured/stationary-share-fb2c173.json (sim head fb2c173). Basis: per-tick positions vs stock ~10 Hz samples; tick window 3000-15000, not round phase; no buy phase.
import { writeFileSync } from 'node:fs'
import { describe, it } from 'vitest'
import { botThink } from '../src/bot'
import { noticeLive } from '../src/botnoticable'
import { ORACLE_DEFAULT_PROFILE } from '../src/botprofile'
import { botHear } from '../src/botsense'
import { Game } from '../src/game'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'
import { cadenceReset } from './support/cadence-seam'

// Stationary share, stock definition (stock_extra.py section 3): alive bot, xy speed over the forward 0.5 s (net displacement / 0.5 s)
// below 5 / 10 / 20 u/s; sample every tick in the window, alive at both ends. Measurement only.
const TH = [5, 10, 20]
describe.skipIf(!process.env.STAT)('stationary', () => {
  it('measures', () => {
    noticeLive()
    cadenceReset()
    const seeds = Number(process.env.SEEDS ?? 20)
    const T0 = 3000
    const T1 = 15000
    const H = 50
    const out: Record<string, unknown>[] = []
    for (let seed = 1; seed <= seeds; seed++) {
      const g = new Game(loadArena(), seed)
      g.awaitingStart = false
      const rng = new Rng(seed)
      for (let i = 0; i < 6; i++) {
        g.addPlayer(i + 1, `t${i}`, 'T', true)
        g.addPlayer(i + 101, `ct${i}`, 'CT', true)
      }
      const rec = new Map<number, { a: boolean; x: number; y: number }[]>()
      for (let t = 0; t < T1 + H; t++) {
        for (const p of g.players.values()) botThink(g, p, rng, ORACLE_DEFAULT_PROFILE)
        botHear(g, g.step(), rng)
        if (t < T0) continue
        for (const p of g.players.values()) {
          const a = rec.get(p.id) ?? []
          a.push({ a: p.alive, x: p.move.pos[0], y: p.move.pos[1] })
          rec.set(p.id, a)
        }
      }
      const perBot: Record<string, { n: number; c: number[] }> = {}
      const run = { n: 0, c: TH.map(() => 0) }
      for (const [id, a] of rec) {
        const b = { n: 0, c: TH.map(() => 0) }
        for (let i = 0; i + H < a.length && i < T1 - T0; i++) {
          const s = a[i]
          const e = a[i + H]
          if (!s || !e || !s.a || !e.a) continue
          const sp = Math.hypot(e.x - s.x, e.y - s.y) / (H * 0.01)
          b.n++
          run.n++
          TH.forEach((th, k) => {
            if (sp < th) {
              b.c[k]++
              run.c[k]++
            }
          })
        }
        perBot[String(id)] = b
      }
      out.push({ seed, run, perBot })
    }
    writeFileSync(process.env.OUT ?? '/tmp/stat.json', JSON.stringify(out))
  })
})
