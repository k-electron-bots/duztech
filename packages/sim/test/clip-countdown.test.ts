import { describe, it, expect } from 'vitest'
import { duelEnv, replayCell } from './support/diffloop'
import { parseIn } from './support/duel'
import { streamCsv, streamPairRows } from './support/streams'
import type { ResyncEvent } from './support/resync'

/**
 * Failing-first for the clip countdown port (judge 12-09, conditions for the clip countdown PR).
 * s1-l1 ent1 rows 1833-1836: the rig's glock burst refires on the HELD attack button the frame the
 * float32 m_flNextPrimaryAttack countdown crosses <=0 (set+51 at row 1833, rig out1 np print; source
 * weapons.cpp:1074-1099 held-IN_ATTACK branch, wpn_glock18.cpp:114-133, :239 set, :249-253
 * FireRemaining [R] @1f16a7f). The pre-port sim gates on an integer tick +51 AND demands a fresh
 * trigger edge in burst mode (gun.ts tryFire), so the burst refire lands one row late, only via
 * resync-synthesized firePresses (MEASURED: sim gun-state dump + resync events, 12-09).
 */
const CELLS: { seed: number; level: number; rows: [number, number]; note: string }[] = [
  { seed: 1, level: 1, rows: [1833, 1836], note: 'held burst refire at set+51' },
  { seed: 1, level: 4, rows: [3368, 3371], note: 'first clip divergence pre-port' },
  { seed: 5, level: 4, rows: [3473, 3476], note: 'first clip divergence pre-port' },
  { seed: 6, level: 4, rows: [3444, 3447], note: 'first clip divergence pre-port' },
  {
    seed: 4,
    level: 1,
    rows: [2113, 2116],
    note: 'reload ladder cell, same primitive (held-fire + countdown)',
  },
]

describe('clip countdown (paired clip vs rig, by index)', () => {
  for (const c of CELLS) {
    it(`s${c.seed}-l${c.level} rows ${c.rows[0]}-${c.rows[1]}: ${c.note}`, {
      timeout: 300000,
    }, () => {
      const spec = { scenario: 'p1-glock-v2' as const, seed: c.seed, level: c.level, msec: 10 }
      const { a, b } = streamPairRows(spec)
      const events: ResyncEvent[] = []
      const cell = replayCell(
        's1t',
        'duel/stage1-capture/',
        `p1-glock-v2-s${c.seed}-l${c.level}-m10-r1`,
        10,
        duelEnv(),
        parseIn(streamCsv({ ...spec, client: 'b' }, b)),
        { events },
        parseIn(streamCsv({ ...spec, client: 'a' }, a)),
      )
      const simOut = cell.sim.out[0] as { rows: unknown[][] }
      const rig = cell.rig[0] as unknown as { rows: unknown[][] }
      for (let r = c.rows[0]; r <= c.rows[1]; r++) {
        expect(Number((simOut.rows[r] as unknown[])[18]), `clip row ${r}`).toBe(
          Number((rig.rows[r] as unknown[])[18]),
        )
      }
    })
  }
})

/**
 * Held-button dry-fire cadence (new cause behind the cleared clip divergence, 12-09). With the burst
 * press edge requirement gone, a held trigger on an EMPTY magazine re-clicked every tick in the sim
 * (the dry-fire branch armed only the integer lock, which the burst gate no longer read), and each
 * click stepped m_flAccuracy. The source stores GetNextAttackDelay(0.2) on the click
 * (wpn_glock18.cpp:197 [R]) - the same relative float32 countdown (1.357, ported 12-10), crossing at
 * set+20 - and the gate reads it. The six pinned 21-row re-click pairs are the 0.5 burst write crossing
 * at set+51 (s1-l4 4431->4482): the pair rows print chain(31) = 0.19 of the 0.5 write and chain(1) =
 * 0.19 of the dry write. Rig: np 0.19 -> 0.18 -> 0.17 after the click, acc stays 0.9 (s1-l4 rows 4482-4486).
 */
const DRY: { seed: number; level: number; rows: [number, number] }[] = [
  { seed: 1, level: 4, rows: [4482, 4486] },
  { seed: 5, level: 4, rows: [3906, 3909] },
  { seed: 6, level: 4, rows: [3862, 3865] },
]

describe('held dry-fire cadence (paired acc + nextprimary vs rig, by index)', () => {
  for (const c of DRY) {
    it(`s${c.seed}-l${c.level} rows ${c.rows[0]}-${c.rows[1]}`, { timeout: 300000 }, () => {
      const spec = { scenario: 'p1-glock-v2' as const, seed: c.seed, level: c.level, msec: 10 }
      const { a, b } = streamPairRows(spec)
      const events: ResyncEvent[] = []
      const cell = replayCell(
        's1t',
        'duel/stage1-capture/',
        `p1-glock-v2-s${c.seed}-l${c.level}-m10-r1`,
        10,
        duelEnv(),
        parseIn(streamCsv({ ...spec, client: 'b' }, b)),
        { events },
        parseIn(streamCsv({ ...spec, client: 'a' }, a)),
      )
      const simOut = cell.sim.out[0] as { rows: unknown[][] }
      const rig = cell.rig[0] as unknown as { rows: unknown[][] }
      for (let r = c.rows[0]; r <= c.rows[1]; r++) {
        const x = simOut.rows[r] as unknown[]
        const y = rig.rows[r] as unknown[]
        expect(Number(x[16]), `acc row ${r}`).toBeCloseTo(Number(y[16]), 4)
        expect(Number(x[22]), `nextprimary row ${r}`).toBeCloseTo(Number(y[22]), 2)
      }
    })
  }
})
