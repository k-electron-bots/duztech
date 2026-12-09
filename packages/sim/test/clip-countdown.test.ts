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
describe('clip countdown (s1-l1)', () => {
  const spec = { scenario: 'p1-glock-v2' as const, seed: 1, level: 1, msec: 10 }
  function runCell() {
    const { a, b } = streamPairRows(spec)
    const events: ResyncEvent[] = []
    return replayCell(
      's1t', 'duel/stage1-capture/', 'p1-glock-v2-s1-l1-m10-r1', 10, duelEnv(),
      parseIn(streamCsv({ ...spec, client: 'b' }, b)), { events },
      parseIn(streamCsv({ ...spec, client: 'a' }, a)),
    )
  }

  it('burst refire rows 1833-1836 match the rig clip (paired by index)', { timeout: 300000 }, () => {
    const cell = runCell()
    const simOut = cell.sim.out[0] as { rows: unknown[][] }
    const rig = cell.rig[0] as unknown as { rows: unknown[][] }
    for (let r = 1833; r <= 1836; r++) {
      expect(Number((simOut.rows[r] as unknown[])[18]), `clip row ${r}`).toBe(
        Number((rig.rows[r] as unknown[])[18]),
      )
    }
  })
})
