import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { decayStepRows } from '../src/gun'
import { parseCsv } from './support/divergence'

// Judge ruling 2026-12-07, bar (3) and its flinch-large cross-check: the float32 idle-decay model (deadline
// f32(time + 0.4) stamped on the button-up frame, step when f32(time) > deadline, re-anchor CURRENT time +
// 0.0225, frame k working with the time printed at row k-1) must reproduce the captures' step placements
// offline, fed their own frame times. akfire's edge+39 placement (grid ~0.0102 s, release at t=20.6034) was
// classified CONDITION MISMATCH (capture grid jitter) against the old fitted +39/+40 integer anchors; this
// replay closes it if the model lands every step. If any step misses, the model is wrong, not the data.
function times(path: string): number[] {
  const csv = parseCsv(readFileSync(new URL(path, import.meta.url), 'utf8'))
  const ti = csv.header.indexOf('time')
  return csv.rows.map((r) => (r as number[])[ti] as number)
}

describe('shots idle decay, offline float32 replay (judge bar 3)', () => {
  it('akfire: button-up at row 140, steps at 179/182/185/188/191/194/197', () => {
    const t = times('./fixtures/oracle/akfire.out.csv')
    expect(decayStepRows(t, 140, 7)).toEqual([179, 182, 185, 188, 191, 194, 197])
  })
  it('flinch-large m4a1: button-up at row 95, steps at 135/138/141/144', () => {
    const t = times('./fixtures/oracle/duel/flinch-large/lf-m4a1-s1-r1.out1.csv')
    expect(decayStepRows(t, 95, 4)).toEqual([135, 138, 141, 144])
  })

  // Judge bar 2 (#891 fixtures): the same flinch-large cell under DUZ_TIMEBASE 200 (default clock) and 20.60
  // (shifted clock). The rig places every decay step at the same rows in both bases (every out1 column except
  // `time` byte-identical, n=2 each). The float32 model must reproduce that base-invariance: on both bases
  // the release-edge deadline lands exactly one f32 ulp below the step frame's time (tb200: deadline
  // 201.3499908447 vs frame 201.3500061035; tbs2060: 21.9499988556 vs 21.9500007629), so the +40 placement
  // (not +41) holds with one ulp of headroom in both bases. That resolves the +40 vs +41 detail under
  // decay model (b): +40 in both, by one ulp, matching the rig.
  it('DUZ_TIMEBASE pair: tb200 and tbs2060 land the same step rows 135/138/141/144 (base-invariant)', () => {
    for (const f of ['tb200-r1', 'tb200-r2', 'tbs2060-r1', 'tbs2060-r2']) {
      const t = times(`./fixtures/oracle/duel/timebase/${f}.out1.csv`)
      expect(decayStepRows(t, 95, 4), f).toEqual([135, 138, 141, 144])
    }
  })
})
