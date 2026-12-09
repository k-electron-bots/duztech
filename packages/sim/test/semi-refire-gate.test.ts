import { describe, expect, it } from 'vitest'
import { duelEnv, replayCell } from './support/diffloop'
import { parseIn } from './support/duel'
import { streamCsv, streamPairRows } from './support/streams'

// Classification: semi-auto gated-press re-fire (judge 12-08, acc/clip class, 18 ent1-first cells;
// failing-first on s0-l1 row 684 as approved). Mechanism, MEASURED against the r1 capture plus code-read:
// the reference's semi-auto gate is m_iShotsFired, not press edges. A press landing while the 16-frame
// refire gate is closed is ignored for that frame, and the first HELD frame after the gate opens fires
// because the counter was zeroed at release (rig s0-l1: press edge at stream row 683 = 668 + 15 < 668 +
// 16; the rig's shot lands at row 684 = 668 + countdownFrames(0.15) = 668 + 16, clip 8 -> 7). The sim
// consumes the press edge while its gate is closed (cycleTicks 16 from its own shot, gun.ts:728 and the
// weapons.ts glock18 def) and requires a fresh triggerEdge to fire, so the held frames after the gate
// opens only bump its shotsFired mirror (1, 2, 3 on rows 684-686, no clip/acc/nextprimary change) and the
// shot is lost (clip stays 8 at row 684). The channel that moves first is the fire pattern (its
// uniform-0..100 ms gap draws create sub-gate press spacings; the L0 base cadence is a fixed 200 ms, which
// never presses inside the gate, which is why all eight L0 cells pass byte-exact).
// Expected values are the RIG's (judge condition 1: never the sim's). No tolerance added. If the fix is
// hard this test is not re-pinned.
describe('semi-auto gated-press re-fire (acc/clip class, s0-l1 row 684)', () => {
  it('the sim fires the shot the rig fired at row 684: clip 7, not 8', () => {
    const spec = { scenario: 'p1-glock-v2' as const, seed: 0, level: 1, msec: 10 }
    const { a, b } = streamPairRows(spec)
    const cell = replayCell(
      'semi-refire',
      'duel/stage1-capture/',
      'p1-glock-v2-s0-l1-m10-r1',
      10,
      duelEnv(),
      parseIn(streamCsv({ ...spec, client: 'b' }, b)),
      undefined,
      parseIn(streamCsv({ ...spec, client: 'a' }, a)),
    )
    const clip = cell.sim.out[0].header.indexOf('clip')
    expect(cell.sim.out[0].rows[684]?.[clip]).toBe(7) // RIG clip at row 684 (stage1-capture s0-l1 r1)
  })
})
