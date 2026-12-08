import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'
import { flinchFrame, flinchSwitches, painSeqFor, startFlinch } from '../src/game'
import { duelEnv, replayCell } from './support/diffloop'

// 20 and 25 ms flinch cells (PR #842, rig MEASURED, n=2 each, r1 = r2) as bars, and the restart rule (judge, Dec 7 9:41 PM, [R] player.cpp ~3174-3180):
// a hit restarts the flinch iff the desired sequence differs from the running one. Seed 0 has an arm, head, arm burst 20 ms apart (99, 100, 99).
//
// Predictions registered before capture (docs/pain-pose-time-law-prediction.md, commit 4a7cd87) next to the measured values:
//   20 ms: frames 0, 0, 153, 255, seq 19 at T+80.   measured 0, 0, 153.52, 255, seq 19 at T+80.
//   25 ms: frames 0, 0, 191.25, 255, seq 19 at T+100. measured 0, 0, 191.95, 255, seq 19 at T+100 (frame 0.70 off: per-tick dt is not exactly 25 ms).
const D = 'duel/flinch-pose/'
const GROUP: Record<number, string> = {
  1: 'head',
  2: 'chest',
  3: 'stomach',
  4: 'arms',
  5: 'arms',
  6: 'legs',
  7: 'legs',
}
const dist = (a: number[], b: number[]) =>
  Math.hypot(
    (a[0] as number) - (b[0] as number),
    (a[1] as number) - (b[1] as number),
    (a[2] as number) - (b[2] as number),
  )
const F = (n: string) =>
  readFileSync(new URL(`./fixtures/oracle/${D}${n}`, import.meta.url), 'utf8')

function badHits(stem: string, msec: number): { n: [number, number]; bad: string[] } {
  const env = {
    ...duelEnv(),
    DUZ_GIVE2: 'weapon_usp',
    DUZ_POS1: '-2129.99,-987.99,-27.9688',
    DUZ_HP2: '9999',
    DUZ_ARMOR2: '0',
  }
  const cell = replayCell('flinch-pose', D, stem, msec, env)
  const rig = F(`${stem}.events.txt`)
    .split('\n')
    .filter((l) => l.startsWith('DUZHITF'))
    .map((l) => ({
      t: Number(/ t=(\S+)/.exec(l)?.[1]),
      hg: Number(/ hg=(\d+)/.exec(l)?.[1]),
      end: (/ end=(\S+)/.exec(l)?.[1] ?? '').split(',').map(Number),
    }))
  const bad: string[] = []
  for (const r of rig) {
    const near = cell.sim.hits
      .map((h) => ({ h, d: dist(h.end, r.end) }))
      .sort((a, b) => a.d - b.d)[0]
    if (!(near && near.d < 0.05 && near.h.group === GROUP[r.hg]))
      bad.push(`${stem} t=${r.t} hg=${r.hg} nearest ${near?.d?.toFixed(3)} ${near?.h.group}`)
  }
  if (cell.sim.hits.length !== rig.length)
    bad.push(`${stem} hits sim ${cell.sim.hits.length} rig ${rig.length}`)
  return { n: [cell.sim.hits.length, rig.length], bad }
}

afterEach(() => {
  flinchSwitches.restart = 'sequence'
})

// r1 is replayed (the harness convention). r2 of f20-s0 ends two chest hits earlier than r1 (10 hits vs 12), so it is not a replay bar for the hit count.
// The 25 ms cells are not replayable: the sim tick is 10 ms and the harness refuses a 25 ms command row (see the sequence model below for 20 ms).
const CELLS: [string, number][] = [
  ['f20-s1-r1', 20],
  ['f20-s1-r2', 20],
  ['f20-s0-r1', 20],
]
describe('20/25 ms flinch cells: every rig hit reproduced (restart iff the sequence differs)', () => {
  for (const [stem, ms] of CELLS)
    it(stem, () => {
      expect(badHits(stem, ms).bad).toEqual([])
    })
})

// Per-tick victim sequence: the real startFlinch state machine driven by the rig's own hit list (DUZHITF t, hg), read at each DUZVF grid tick
// after the hits of that tick, against the rig's logged seq. The hit-level replay above cannot tell restart rules apart (hit outcomes are the
// same under all three), this can.
function seqMismatches(file: string, ms: number): { rows: number; bad: string[] } {
  const lines = F(file).split('\n')
  const hits = new Map<number, number[]>()
  for (const l of lines) {
    const m = /^DUZHITF t=(\S+) .* hg=(\d+) /.exec(l)
    if (m)
      hits.set(Math.round(Number(m[1]) * 100), [
        ...(hits.get(Math.round(Number(m[1]) * 100)) ?? []),
        Number(m[2]),
      ])
  }
  const v = { painSeq: 0 as 0 | 99 | 100, painUntilTick: 0, cmdMs: ms }
  let rows = 0
  const bad: string[] = []
  for (const l of lines) {
    const m = /^DUZVF .* grid=(\S+) seq=(\d+)/.exec(l)
    if (!m) continue
    const tick = Math.round(Number(m[1]) * 100)
    for (const hg of hits.get(tick) ?? []) startFlinch(v, tick, painSeqFor(GROUP[hg] as string))
    const model = tick < v.painUntilTick ? v.painSeq : 19
    rows++
    if (model !== Number(m[2])) bad.push(`${file} grid=${m[1]} model ${model} rig ${m[2]}`)
  }
  return { rows, bad }
}
describe('per-tick victim sequence vs DUZVF (20 ms cells, 10 ms fl-* cells)', () => {
  const CELL_FILES: [string, number][] = [
    ['f20-s1-r1.events-raw.txt', 20],
    ['f20-s1-r2.events-raw.txt', 20],
    ['f20-s0-r1.events-raw.txt', 20],
    ['f20-s0-r2.events-raw.txt', 20],
    ['fl-s1-a0.events-raw.txt', 10],
    ['fl-s0-a100.events-raw.txt', 10],
  ]
  it('restart iff the sequence differs: every tick matches', () => {
    for (const [f, ms] of CELL_FILES) {
      const r = seqMismatches(f, ms)
      expect(r.rows).toBeGreaterThan(20)
      expect(r.bad).toEqual([])
    }
  })
  it('mutant: never-restart fails on the mixed cell', () => {
    flinchSwitches.restart = 'never'
    expect(seqMismatches('f20-s0-r1.events-raw.txt', 20).bad.length).toBeGreaterThan(0)
  })
  it('mutant: always-restart fails on the mixed cell', () => {
    flinchSwitches.restart = 'always'
    expect(seqMismatches('f20-s0-r1.events-raw.txt', 20).bad.length).toBeGreaterThan(0)
  })
})

describe('frame model vs DUZVF at 20 ms (predicted 153, measured 153.52 / 153.63)', () => {
  it('frames 0, 0, ~153, 255', () => {
    expect([0, 1, 2, 3].map((i) => Math.round(flinchFrame(i, 20)))).toEqual([0, 0, 153, 255])
  })
})

// 25 ms cells stay at RIG-LOG level, informational (judge, Dec 7 9:43 PM): the product never runs at 25 ms, and the rig's 25 ms is a 20/30 ms
// frame-grid alternation, so the sim does not get non-uniform tick support. The 20 ms cells are the sim-replay test of the law at a non-10 ms
// multiple. The hold is 4 commands at both 20 and 25 ms, checked against the rig log directly (every flinch run, not 19, is 4 DUZVF rows).
describe('hold length in commands at 20 and 25 ms, rig log only', () => {
  for (const f of ['f20-s1-r1', 'f20-s0-r1', 'f25-s1-r1', 'f25-s0-r1']) {
    it(`${f}: every cycle ends after the last hit's 4 commands`, () => {
      const lines = F(`${f}.events-raw.txt`).split('\n')
      let n = 0
      const lens: number[] = []
      for (const l of lines) {
        const m = /^DUZVF .* seq=(\d+)/.exec(l)
        if (!m) continue
        if (m[1] !== '19') {
          n++
        } else if (n) {
          lens.push(n)
          n = 0
        }
      }
      expect(lens.length).toBeGreaterThan(2)
      // single-sequence cycles are 4 commands; the mixed cycle (seed 0) is 4 after the last hit: 6 rows in all
      for (const x of lens) expect([4, 6]).toContain(x)
    })
  }
})
