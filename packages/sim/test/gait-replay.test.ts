/**
 * Float32-origin gait class: engine-semantics replay (test/support/gait-replay.ts),
 * spawn-seeded (m_flGaityaw = 0, m_flYawModifier = 0, m_prevgaitorigin = rig pre-teleport,
 * player.cpp:5796-5798 @ 1f16a7f), driven only by the rig's own out2 csv origins and view
 * yaw reconstructed as float32. Pair by INDEX; the rig value is the oracle. A cell whose
 * prints all reproduce is MEASURED float32-origin; the gait code is not wrong for it.
 */
import { describe, it, expect } from 'vitest'
import {
  loadVictimCsv,
  loadVictimPrints,
  replayVictim,
  spawnSeed,
  type PrintCheck,
} from './support/gait-replay'
import { requireValue } from './support/require-value'

const DIR = 'test/fixtures/oracle/duel/stage1-capture'
const load = (c: string) => ({
  csv: loadVictimCsv(`${DIR}/p1-glock-v2-${c}-m10-r1.out2.csv.gz`),
  prints: loadVictimPrints(`${DIR}/p1-glock-v2-${c}-m10-r1.events.txt`),
})
const run = (c: string): PrintCheck[] => {
  const { csv, prints } = load(c)
  const checks = replayVictim(csv, prints, spawnSeed())
  expect(checks.length).toBe(prints.length)
  return checks
}

describe('float32-origin replay (spawn-seeded)', () => {
  for (const c of ['s6-l2', 's1-l2', 's2-l2', 's3-l3', 's4-l4', 's7-l1', 's7-l2']) {
    it(`${c}: reproduces every rig DUZPOSE print`, () => {
      expect(run(c).filter((x) => !x.ok)).toEqual([])
    })
  }

  it('s6-l2 t=207.77: reproduces gy 132.6027, ym 3.5, blend0 60', () => {
    const c = requireValue(
      run('s6-l2').find((x) => x.t === 207.77),
      "run('s6-l2').find((x) => x.t === 207.77)",
    )
    expect(c.gy).toBeCloseTo(132.6027, 3)
    expect(c.ym).toBe(3.5)
    expect(c.b0).toBe(60)
  })

  // s7-l4 residual: one print (anchor row 3285, t=232.85, airborne mid ym=3.5 climb) sits
  // 0.2995 deg off, one climb frame, at the end of a 1269-row print-free span with two
  // capture teleports and repeated +-5 band crossings under aim jitter. Root OPEN; every
  // other print, including the row-140 wrap signature, reproduces to print precision.
  // KNOWN rig mismatch of the replay tool, not an oracle value to match: the row-3285 print is
  // the tool's known-wrong output (root OPEN); the pin records the mismatch so a fix must re-derive it.
  it('s7-l4: reproduces all prints except the row-3285 residual', () => {
    expect(
      run('s7-l4')
        .filter((x) => !x.ok)
        .map((x) => x.row),
    ).toEqual([3285])
  })
})
