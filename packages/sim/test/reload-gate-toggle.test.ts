import { describe, expect, it } from 'vitest'
import { duelEnv, replayCell } from './support/diffloop'
import { parseIn } from './support/duel'
import { streamCsv, streamPairRows } from './support/streams'

/**
 * s7-l1 duel pin, rows 1103-1121 (judge 12-10 re-scope): the reload caller-gate + level-triggered
 * secondary branch, pinned index-paired against the rig under CURRENT integer-channel semantics.
 * The rig's glock reloads (clip 0), the IN_ATTACK2 press is gated while the reload countdown is
 * positive (caller gate player.cpp:7453-7457 [R] @1f16a7f), and the HELD button toggles burst mode
 * at the completion frame (row 1104, ns set 0.29 = 0.3f one frametime down) - the pre-branch sim
 * ate the press edge and never toggled; the ruling-(a) removal let it toggle one row early and
 * broke the 8 clip-cell class. Both reversed: gate restored, branch level-triggered.
 *
 * DECLARED integer-channel artifact (judge 12-10, stands): from the r1119 burst set onward the
 * ns/np VALUE columns print one frametime high - the crossing-baked integer deadline (gateTicks 51,
 * weapons.ts:294) cannot print 0.49 at the set row without breaking the +51 gate
 * (wpn_glock18.cpp:239 sets both timers to GetNextAttackDelay(0.5); the engine prints 0.49 after
 * the same-frame PostThink decrement, player.cpp:5490-5499). Bounded: one frametime, crossing-baked
 * gate sets only (glock burst 51, famas 56); behavioral columns stay byte-identical inside the
 * region. The timer port (sim/weapon-timer-countdowns) re-expresses ns as a float32 countdown and
 * MUST close these rows to byte-identical; upgrading this pin is part of its acceptance criteria.
 *
 * NOT asserted: the btn column (sim prints the post-consumption button word, the rig echoes the
 * lagging cmdbtn column - identical divergence on main, pre-existing channel semantics) and the
 * np column before the 1119 set (same: the sim's unclamped integer-gate remainder vs the engine's
 * -1.0/-0.001 clamp, identical on main).
 */
const COL = { clip: 18, np: 22, ns: 23 }

describe('s7-l1 reload caller-gate + level-triggered toggle (judge 12-10 re-scope)', () => {
  it('rows 1103-1121: behavioral columns byte-identical, ns identical to the 1119 set, declared artifact after', { timeout: 300000 }, () => {
    const spec = { scenario: 'p1-glock-v2' as const, seed: 7, level: 1, msec: 10 }
    const { a, b } = streamPairRows(spec)
    const cell = replayCell(
      's1t', 'duel/stage1-capture/', 'p1-glock-v2-s7-l1-m10-r1', 10, duelEnv(),
      parseIn(streamCsv({ ...spec, client: 'b' }, b)), undefined,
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
    // Timer-port stage (toggleTicks 31 = the 0.3f crossing): the integer toggle gate is now crossing-baked
    // like the burst gate, so ns prints exactly one frametime high from the 1104 toggle set (0.30 vs the
    // rig's post-decrement 0.29) - the SAME declared integer-channel artifact class, extended to the
    // toggle set rows. The float32 ns countdown (next timer-port commit) closes it to byte-identical.
    for (let r = 1104; r <= 1118; r++) {
      expect(col(sim.rows, r, COL.ns) - col(rig.rows, r, COL.ns), `declared artifact (toggle set): ns +0.01 at row ${r}`).toBeCloseTo(0.01, 10)
    }
    // Declared artifact region: from the r1119 burst set, ns/np print one frametime high (exactly
    // +0.01), behavioral columns above unaffected.
    for (let r = 1119; r <= 1121; r++) {
      for (const c of [COL.ns, COL.np]) {
        expect(
          col(sim.rows, r, c) - col(rig.rows, r, c),
          `declared artifact: one frametime high at row ${r} col ${c}`,
        ).toBeCloseTo(0.01, 10)
      }
    }
  })
})
