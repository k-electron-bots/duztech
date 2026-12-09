import { describe, expect, it } from 'vitest'
import { botThink } from '../src/bot'
import { noticeLive } from '../src/botnoticable'
import { Game } from '../src/game'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'

// PR B validation pin: run-length distributions of the command buttons and speeds, sim vs the stock capture.
// Stock: DUZCMD column of run 1 (stock rig, 12 bots, 64,941 commands, mean msec 41.12 excluding the 55 ThrottledMsec 255 rows), runs counted
// per bot over alive commands only. The sim has one command per 10 ms tick (PR C moves it to the engine's command msec), so a sim run of
// k ticks is compared as k * 10 ms / 41.12 ms commands.
// Stock (VERIFIED, run 1): median run in commands and share of 1-command runs.
const STOCK = {
  attack: { median: 3, share1: 0.016 },
  jump: { median: 3, share1: 0.014 },
  duck: { median: 12, share1: 0.004 },
  fwd: { median: 9, share1: 0.009 },
  side: { median: 9, share1: 0.008 },
}
const CMD_MS = 41.12
// A-priori tolerance (judge, set before measuring): median within 1 command, share of 1-command runs within 10 pp.
const MEDIAN_TOL = 1
const SHARE_TOL = 0.1

const quant = (v: number) => (v > 0.25 ? 1 : v < -0.25 ? -1 : 0)
let aliveTicks = 0
const rawForward = new Set<number>()
function measure(seeds: number[], ticks: number) {
  noticeLive()
  const runs: Record<keyof typeof STOCK, number[]> = {
    attack: [],
    jump: [],
    duck: [],
    fwd: [],
    side: [],
  }
  const pick: Record<
    keyof typeof STOCK,
    (p: Game['players'] extends Map<number, infer P> ? P : never) => number
  > = {
    attack: (p) => (p.input.fire ? 1 : 0),
    jump: (p) => (p.input.cmd.jump ? 1 : 0),
    duck: (p) => (p.input.cmd.duck ? 1 : 0),
    // Quantized like the source's MoveTowardsPosition (a direction counts as pressed past 0.25 of the unit move, cs_bot_nav.cpp): the sim's
    // route command is analog (existing gap, own row), which would otherwise change value on every Update as the view turns.
    fwd: (p) => quant(p.input.cmd.forward),
    side: (p) => quant(p.input.cmd.side),
  }
  const keys = Object.keys(pick) as (keyof typeof STOCK)[]
  for (const seed of seeds) {
    const g = new Game(loadArena(), seed)
    g.awaitingStart = false
    const rng = new Rng(seed)
    for (let i = 0; i < 6; i++) {
      g.addPlayer(i + 1, `t${i}`, 'T', true)
      g.addPlayer(i + 101, `ct${i}`, 'CT', true)
    }
    const last = new Map<number, Record<string, number>>()
    const len = new Map<number, Record<string, number>>()
    const flush = (id: number, k: string) => {
      const l = len.get(id)
      if (
        l &&
        l[k] > 0 &&
        (k === 'attack' || k === 'jump' || k === 'duck' ? last.get(id)?.[k] === 1 : true)
      )
        runs[k as keyof typeof STOCK].push(l[k])
      if (l) l[k] = 0
    }
    for (let t = 0; t < ticks; t++) {
      for (const p of g.players.values()) {
        botThink(g, p, rng, 0.6)
        const id = p.id
        if (!p.alive) {
          for (const k of keys) flush(id, k)
          last.delete(id)
          continue
        }
        aliveTicks++
        rawForward.add(Math.round(p.input.cmd.forward * 1000) / 1000)
        rawForward.add(Math.round(p.input.cmd.side * 1000) / 1000)
        const lv = last.get(id) ?? {}
        const ln = len.get(id) ?? Object.fromEntries(keys.map((k) => [k, 0]))
        for (const k of keys) {
          const v = pick[k](p)
          const isButton = k === 'attack' || k === 'jump' || k === 'duck'
          if (isButton) {
            if (v === 1) ln[k] = (ln[k] ?? 0) + 1
            else if (ln[k] > 0) {
              runs[k].push(ln[k])
              ln[k] = 0
            }
          } else if (lv[k] === v) ln[k] = (ln[k] ?? 0) + 1
          else {
            if (ln[k] > 0) runs[k].push(ln[k])
            ln[k] = 1
          }
          lv[k] = v
        }
        last.set(id, lv)
        len.set(id, ln)
      }
      g.step()
    }
  }
  return runs
}
const median = (a: number[]) => {
  const s = [...a].sort((x, y) => x - y)
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2
}

describe('button and speed run lengths vs the stock capture (run 1)', () => {
  const r = measure([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20], 3600)
  const stats = (k: keyof typeof STOCK) => {
    const cmds = r[k].map((x) => (x * 10) / CMD_MS)
    return {
      n: r[k].length,
      median: median(cmds),
      share1: r[k].filter((x) => (x * 10) / CMD_MS <= 1.5).length / Math.max(1, r[k].length),
    }
  }
  // Judge ruling: forward-hold and duck are their own ledger rows (movement parity; attack-entry crouch roll, cs_bot_attack.cpp:72-113).
  // (duck median hold now passes after the tick-modulo conversion, 11.67 vs 12; its entry-rate bar is the it.fails below.) Their pins stay in the repo as it.fails with the named a-priori bars so they cannot vanish; they turn red-for-real (fails -> passes) when
  // the owning PR lands, and that PR flips them to plain it.
  //   fwd bar : median forward-hold within 1 command of the stock AND every command speed in the stock discrete set (analog 0.5/0.9 is not).
  //   duck bar: median duck hold within 1 command AND the entry rate (runs per bot-second) within 10 pp of the stock.
  // duck median: the bar (within 1 command = 4.1 ticks) is narrower than one Update (12 ticks = 2.92 commands), so the run lengths sit on a 12-tick grid
  // and the plain pin passes or fails by one Update (judge 12-07, ruling b): it.fails with the bar unchanged. 60-seed pooled median 17.51 commands (n=141) at 5f14ed5; earlier 14.59 (n=131) at b3b09f3 SUPERSEDED, 11.67 (n=176) at da5a026. The median moves with the node pass-by rule and the seed set. The real gap is row 1.257 (ducks ~20x less than stock); re-evaluate in Update units as a
  // distribution vs stock by bot-run cluster after the duck entry PR.
  // duck median FLIPPED to plain it at b2159510 (judge 12-09, same rule as the kills-band at #975): measured median 11.67 commands,
  // share1 0.017, 59 runs (20 seeds x 3600 ticks) at the gait-airborne-hold head - in the a priori bar by cascade, no bot change,
  // a 60-seed median that moved when an oracle-correct gait port shifted combat outcomes, not a fix and not parity. Bar and
  // assertions byte-identical; the :148 entry-rate it.fails (row 1.257) stays as is.
  const OWN_ROW = new Set<string>(['fwd'])
  const STOCK_DISCRETE = new Set([-1, 0, 1])
  for (const k of Object.keys(STOCK) as (keyof typeof STOCK)[]) {
    const test = OWN_ROW.has(k) ? it.fails : it
    test(`${k}: median run within ${MEDIAN_TOL} command of the stock, 1-command share within ${SHARE_TOL * 100} pp`, () => {
      const s = stats(k)
      console.log(
        `RUNS ${k} n=${s.n} median=${s.median.toFixed(2)} share1=${s.share1.toFixed(3)} stock ${STOCK[k].median} ${STOCK[k].share1}`,
      )
      expect(s.n).toBeGreaterThanOrEqual(30) // self-coverage: enough runs for the median to mean anything
      expect(Math.abs(s.median - STOCK[k].median)).toBeLessThanOrEqual(MEDIAN_TOL)
      expect(Math.abs(s.share1 - STOCK[k].share1)).toBeLessThanOrEqual(SHARE_TOL)
    })
  }
  it.fails('fwd (own row): every commanded forward and side value is in the stock discrete set {-1, 0, 1} (stock 250/0/-250 and the 230/245/100/98 speed scales)', () => {
    expect([...rawForward].filter((v) => !STOCK_DISCRETE.has(v))).toEqual([])
  })
  it.fails('duck (own row): entry rate per bot-second within 10 pp of the stock 0.1545 (250 entries over 1617.9 alive bot-seconds, run 1)', () => {
    const rate = r.duck.length / (aliveTicks / 100)
    console.log(`RUNS duck entry rate ${rate.toFixed(4)} per bot-second (stock 0.1545)`)
    expect(Math.abs(rate - 0.1545)).toBeLessThanOrEqual(0.1)
  })
})
