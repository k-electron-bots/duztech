import { describe, expect, it } from 'vitest'
import { flinchHoldTicks, painSeqFor, startFlinch } from '../src/game'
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
  it('sequence by hit group: head and chest head_flinch (100), shield none, the rest gut_flinch (99)', () => {
    expect(['arms', 'stomach', 'legs'].map(painSeqFor)).toEqual([99, 99, 99])
    expect(['head', 'chest', 'shield'].map(painSeqFor)).toEqual([100, 100, 0])
  })
  // INFERRED law (PR #827 README, judge Dec 7): 6 ticks at 10 ms, 3 commands at 40 and 50 ms (frame 0, 0, 255, then idle).
  it('hold ticks: 10 ms 6; 40 ms 3 commands (traces at +40/+80, idle at +120); 50 ms 3 commands', () => {
    expect(flinchHoldTicks(10)).toBe(6)
    expect(flinchHoldTicks(40)).toBe(9)
    expect(flinchHoldTicks(50)).toBe(11)
  })
  it('a hit with the same sequence running does not restart it; a different sequence restarts it', () => {
    const v = { painSeq: 0 as 0 | 99 | 100, painUntilTick: 0, cmdMs: 10 }
    startFlinch(v, 100, 99)
    expect(v.painUntilTick).toBe(106)
    startFlinch(v, 103, 99) // same sequence mid-run: unchanged
    expect(v.painUntilTick).toBe(106)
    startFlinch(v, 104, 100) // head_flinch replaces gut_flinch: restarts
    expect([v.painSeq, v.painUntilTick]).toEqual([100, 110])
    startFlinch(v, 111, 100) // ended: a new hit starts again
    expect(v.painUntilTick).toBe(117)
  })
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
