import { describe, it, expect } from 'vitest'
import { duelEnv, replayCell } from './support/diffloop'
import { parseIn } from './support/duel'
import { streamCsv, streamPairRows } from './support/streams'
import type { ResyncEvent } from './support/resync'

/**
 * Failing-first for the airborne gait-hold port (judge 12-09). s2-l4 ent2 row 1281: the rig
 * resolved hg=4 (left arm) at 558.30518 with punchx 0.0000; the pre-port sim recomputed the
 * gaitsequence live (walk 3 at ~5 u/s airborne xy) and resolved chest at 564.26453, punching
 * -1.691. The oracle holds the last dispatched value while airborne with xy velocity
 * (player.cpp:5457-5464 [R]); the victim's 1 was written by the xy-zero airborne dispatch after
 * the 212.25 flinch un-latched the jump's 6 (MEASURED: rig DUZPOSE prints + out2.csv).
 */
describe('airborne gait hold (s2-l4)', () => {
  const spec = { scenario: 'p1-glock-v2' as const, seed: 2, level: 4, msec: 10 }
  function runCell() {
    const { a, b } = streamPairRows(spec)
    const events: ResyncEvent[] = []
    return replayCell(
      's1t',
      'duel/stage1-capture/',
      'p1-glock-v2-s2-l4-m10-r1',
      10,
      duelEnv(),
      parseIn(streamCsv({ ...spec, client: 'b' }, b)),
      { events },
      parseIn(streamCsv({ ...spec, client: 'a' }, a)),
    )
  }

  it('row 1281 resolves the arm at the rig distance, no punch', { timeout: 300000 }, () => {
    const cell = runCell()
    const hit = cell.sim.hits.find((h) => h.row === 1281)
    expect(hit?.group).toBe('arms')
    expect(Math.abs((hit?.dist ?? 0) - 558.30518)).toBeLessThan(0.05)
    const out2 = cell.sim.out[1] as { rows: unknown[][] }
    for (let r = 1279; r <= 1283; r++)
      expect(Math.abs(Number((out2.rows[r] as unknown[])[19]))).toBe(0)
    const shot = cell.sim.shots.find((s) => s.row === 1281 && s.ent === 1)
    expect(shot?.pose.victim.gaitSeq).toBe(1)
  })
})
