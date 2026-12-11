import { describe, expect, it } from 'vitest'
import { duelEnv, replayCell } from './support/diffloop'
import { parseIn } from './support/duel'
import { streamCsv, streamPairRows } from './support/streams'

/**
 * Compare the rig and sim at the same row index. The reload caller gate opens at row 1104,
 * where held IN_ATTACK2 sets the 0.3f secondary timer (0.2900 after PostThink).
 * The burst at row 1119 sets both timers (0.4900 after PostThink); FireRemaining must not
 * reset them on rows 1120-1121. Assert exact four-decimal timer fields including the floors.
 * The button echo is not in this pin: the two capture channels print different phases.
 */
const COL = { clip: 18, np: 22, ns: 23 }

describe('s7-l1 reload caller-gate + level-triggered toggle (judge 12-10 re-scope)', () => {
  it('rows 1103-1121: clip and both timer fields byte-identical', { timeout: 300000 }, () => {
    const spec = { scenario: 'p1-glock-v2' as const, seed: 7, level: 1, msec: 10 }
    const { a, b } = streamPairRows(spec)
    const cell = replayCell(
      's1t',
      'duel/stage1-capture/',
      'p1-glock-v2-s7-l1-m10-r1',
      10,
      duelEnv(),
      parseIn(streamCsv({ ...spec, client: 'b' }, b)),
      undefined,
      parseIn(streamCsv({ ...spec, client: 'a' }, a)),
    )
    const sim = cell.sim.out[0] as { rows: unknown[][] }
    const rig = cell.rig[0] as unknown as { rows: unknown[][] }
    const col = (rows: unknown[][], r: number, c: number) => Number((rows[r] as unknown[])[c])
    for (let r = 1103; r <= 1121; r++) {
      expect(col(sim.rows, r, COL.clip), `clip row ${r}`).toBe(col(rig.rows, r, COL.clip))
    }
    // The completion frame: clip 0 -> 20 at row 1104 on both clocks, and the HELD button's toggle
    // lands there (ns set 0.29), not at the 1103 press and never dropped.
    expect(col(sim.rows, 1104, COL.clip), 'reload completes at the rig row 1104').toBe(20)
    for (let r = 1103; r <= 1121; r++) {
      for (const c of [COL.np, COL.ns]) {
        expect(col(sim.rows, r, c).toFixed(4), `timer row ${r} col ${c}`).toBe(
          col(rig.rows, r, c).toFixed(4),
        )
      }
    }
  })
})
