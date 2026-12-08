import { describe, expect, it } from 'vitest'
import { PAIN_POSE_TICKS, painPoseFor } from '../src/game'
import { duelEnv, replayCell } from './support/diffloop'

// The victim's flinch pose (seq 99 gut_flinch) on the burst follow-ups. Source: SetAnimation(PLAYER_FLINCH) picks gut_flinch for every
// hit group except head and chest (player.cpp:2937-2970); the trace of the NEXT server frame sees it (rig DUZVF, PR #818: hit tick
// traces seq 19, ticks +1..+5 seq 99, +6 back to seq 19). Rig hit lines: DUZHITF of s12345 t=210.76/.77/.78 (path 2, MEASURED).
const RIG: Record<number, { hg: string; end: [number, number, number] }> = {
  1076: { hg: 'arms', end: [-1946.3582, -991.7089, -20.2155] }, // seq 19 (first shot of the burst)
  1077: { hg: 'arms', end: [-1940.2627, -994.2563, -26.5497] }, // seq 99 frame 0
  1078: { hg: 'arms', end: [-1940.2651, -994.2563, -26.5496] }, // seq 99 frame 76.9 (the pose moves <= 0.003 u)
}

describe('seq 99 pain pose on the s12345 burst (10 ms)', () => {
  const cell = replayCell('p1-glock-v2', 'duel/p1-glock-v2/', 'f10-s12345-r1', 10, duelEnv())
  it('gut_flinch groups only: head and chest keep the idle pose [U], arms/stomach/legs flinch', () => {
    expect(['arms', 'stomach', 'legs'].map(painPoseFor)).toEqual([true, true, true])
    expect(['head', 'chest', 'shield'].map(painPoseFor)).toEqual([false, false, false])
  })
  it('holds 6 ticks', () => expect(PAIN_POSE_TICKS).toBe(6))
  for (const row of [1076, 1077, 1078]) {
    it(`row ${row}: hit group ${RIG[row]?.hg}, end within 0.05 u of the rig`, () => {
      const h = cell.sim.hits.find((x) => x.row === row)
      expect(h?.group).toBe(RIG[row]?.hg)
      const rig = RIG[row]?.end as [number, number, number]
      const e = h?.end as [number, number, number]
      expect(Math.hypot(e[0] - rig[0], e[1] - rig[1], e[2] - rig[2])).toBeLessThan(0.05)
    })
  }
})
