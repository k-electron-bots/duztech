import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { loadArena } from '../src/maps/arena'
import { newPlayerMove, stepPlayer } from '../src/movement'

// Row 1.305: duck pressed while walking off the west plateau lip (rig fixtures duel/duck-ledge, #838). Walker ent 1 at (-2657, 37) origin z 260.0312, yaw 180,
// forward 100, speed cap 250 (usp), one command per row, dt = that row's msec. Source: PM_Duck finishes at once when not on the ground (pm_shared.cpp:2164
// `|| onground == -1`); PM_CategorizePosition runs before PM_Duck in the frame (:3196, :3224), so the finish lands on the frame AFTER the first airborne row.
// Measured n=2, r1 = r2, in all five mid-transition cells: first airborne row N, FL_DUCKING on row N + 1.
const D = './fixtures/oracle/duel/duck-ledge/'
const FL_DUCKING = 16384
const FL_ONGROUND = 512
const CELLS: [string, number][] = [
  ['p680-m10-r1', 178],
  ['p700-m10-r1', 175],
  ['p720-m10-r1', 174],
  ['p640-m40-r1', 42],
  ['p680-m40-r1', 42],
]
function load(cell: string) {
  const csv = (f: string) =>
    readFileSync(new URL(`${D}${f}`, import.meta.url), 'utf8')
      .trim()
      .split('\n')
  const inp = csv(`${cell}.in1.csv`).map((l) => l.split(',').map(Number))
  const raw = csv(`${cell}.out1.csv`)
  const h = (raw[0] as string).split(',')
  const out = raw.slice(1).map((l) => l.split(',').map(Number))
  const col = (n: string) => h.indexOf(n)
  const ev = new Map<number, { bInDuck: number; flDuckTime: number; minsz: number }>()
  for (const l of csv(`${cell}.events.txt`)) {
    const mt = /^DUZDUCK .* row=(\d+) .* bInDuck=(\d) flDuckTime=(-?\d+) minsz=(-?[\d.]+)/.exec(l)
    if (mt)
      ev.set(Number(mt[1]), {
        bInDuck: Number(mt[2]),
        flDuckTime: Number(mt[3]),
        minsz: Number(mt[4]),
      })
  }
  return { inp, out, col, ev }
}
function run(cell: string, rowsAfter: number, firstAir: number) {
  const { inp, out, col, ev } = load(cell)
  const bsp = loadArena().bsp
  const m = newPlayerMove([-2657, 37, 260.0312 - 36], 0)
  let flagMiss = 0
  let firstFlagMiss = -1
  let maxZ = 0
  let timerMiss = 0
  let bInMiss = 0
  let hullMiss = 0
  let airRow = -1
  const end = firstAir + rowsAfter
  for (let i = 0; i <= end; i++) {
    const r = inp[i] as number[]
    stepPlayer(
      bsp,
      m,
      {
        forward: (r[0] as number) / 400,
        side: 0,
        jump: false,
        duck: ((r[3] as number) & 4) !== 0,
        walk: false,
        yaw: 180,
        pitch: 0,
      },
      250,
      (r[6] as number) / 1000,
    )
    const o = out[i] as number[]
    const fl = o[col('flags')] as number
    const refDuck = (fl & FL_DUCKING) !== 0
    if (airRow < 0 && i > 20 && !m.onGround) airRow = i
    if (m.ducked !== refDuck) {
      flagMiss++
      if (firstFlagMiss < 0) firstFlagMiss = i
    }
    const refZ = (o[col('oz')] as number) - (refDuck ? 18 : 36)
    maxZ = Math.max(maxZ, Math.abs(m.pos[2] - refZ))
    const e = ev.get(i)
    if (e) {
      if (m.duckTime !== e.flDuckTime) timerMiss++
      if (Number(m.ducking && !m.ducked) !== e.bInDuck) bInMiss++
      if (m.ducked !== (e.minsz === -18)) hullMiss++ // usehull 3 exactly while FL_DUCKING (pm_shared.cpp:2166)
    }
    if (i > 20 && (fl & FL_ONGROUND) === 0 && airRow < 0) airRow = -2
  }
  return { flagMiss, firstFlagMiss, maxZ, timerMiss, bInMiss, hullMiss, airRow }
}
describe('duck pressed while walking off a ledge: replica vs rig rows (duck-ledge, row 1.305)', () => {
  for (const [cell, air] of CELLS) {
    it(`${cell}: leaves the ground on row ${air}, FL_DUCKING exactly one row later, z within 0.5 u, flDuckTime and bInDuck exact`, () => {
      const r = run(cell, 12, air)
      console.log('LEDGE', cell, JSON.stringify(r))
      expect(r.airRow).toBe(air)
      expect(r.flagMiss).toBe(0)
      expect(r.maxZ).toBeLessThan(0.5)
      expect(r.timerMiss).toBe(0)
      expect(r.bInMiss).toBe(0)
    })
  }
  // Row 1.325, FIXED. hull selection timing, measured with an ENTITY probe: the rig keeps the STANDING hull (minsz -36, maxsz 36) through the whole ground
  // transition and switches to the duck hull only when PM_Duck finishes (usehull = 1 at pm_shared.cpp:2166, DUZDUCK minsz -18 from the FL_DUCKING row). The
  // sim's hull follows m.ducked (FL_DUCKING), not the key press (m.ducking). The mover hull choice is pmove state, so the duck-ledge rows (airborne, usehull at once)
  // and the duck-hull cells (WORLD state machine, duck-hull-oracle.test.ts) agree. This test scores the state (m.ducked equals minsz -18 on every DUZDUCK row);
  // the traced hull itself is asserted in duck-hull-oracle.test.ts.
  it('row 1.325 hull: standing until the duck finishes (rig minsz -36 through the transition)', () => {
    for (const [cell, air] of CELLS) expect(run(cell, 12, air).hullMiss).toBe(0)
  })
})
