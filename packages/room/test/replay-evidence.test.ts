import type { Cmd } from '@duztech/protocol'
import { describe, expect, it } from 'vitest'
import {
  commonReplaySequence,
  type ReplayBaseline,
  ReplayEvidenceRecorder,
} from '../src/replay-evidence'

const baseline = (): ReplayBaseline => ({
  tick: 300,
  seats: Array.from({ length: 12 }, (_, i) => ({
    seat: i + 1,
    playerId: 101 + i,
    lastSeq: 41,
    queued: 0,
  })),
})
const command = (seq: number): Cmd => ({
  seq,
  viewTick: 300,
  forward: 0,
  side: 0,
  jump: false,
  duck: false,
  walk: false,
  yaw: 0,
  pitch: 0,
  fire: false,
  reload: false,
  scope: false,
  slot: 0,
})

describe('paired replay evidence contract (no Room or server starts)', () => {
  it('requires twelve distinct mapped seats with equal server-side sequence and empty queues', () => {
    expect(commonReplaySequence(baseline(), 5)).toBe(41)
    const failures = [
      (b: ReplayBaseline) => b.seats.pop(),
      (b: ReplayBaseline) => {
        b.seats[11].lastSeq++
      },
      (b: ReplayBaseline) => {
        b.seats[11].queued++
      },
      (b: ReplayBaseline) => {
        b.seats[11].playerId = b.seats[0].playerId
      },
      (b: ReplayBaseline) => {
        for (const s of b.seats) s.lastSeq = Number.MAX_SAFE_INTEGER - 1
      },
    ]
    for (const alter of failures) {
      const b = baseline()
      alter(b)
      expect(() => commonReplaySequence(b, 5)).toThrow()
    }
  })

  it('keeps admitted-but-unconsumed tail when engine orders a first-round end mid-batch', () => {
    const recorder = new ReplayEvidenceRecorder(5)
    const b = baseline()
    recorder.record({ kind: 'baseline', value: b })
    expect(recorder.started).toBe(true)
    for (const { playerId } of b.seats)
      for (const seq of [42, 43, 44, 45, 46])
        recorder.record({
          kind: 'admission',
          tick: 300,
          playerId,
          command: command(seq),
          accepted: true,
          reason: null,
        })
    expect(recorder.terminal).toBeNull()
    for (let n = 0; n < 2; n++) {
      for (const { playerId } of b.seats)
        recorder.record({
          kind: 'consumption',
          tick: 300 + n,
          playerId,
          mode: 'fresh',
          command: command(42 + n),
          droppedSeqs: [],
        })
      recorder.record({
        kind: 'step',
        fromTick: 300 + n,
        toTick: 301 + n,
        events: n === 0 ? [] : [{ t: 'roundEnd', winner: 'T' }],
      })
    }
    expect(recorder.terminal).toEqual({
      tick: 302,
      winner: 'T',
      unconsumed: b.seats.map(({ playerId }) => ({ playerId, sequences: [44, 45, 46] })),
    })
    expect(recorder.rows.filter((r) => r.kind === 'admission')).toHaveLength(60)
    expect(recorder.rows.filter((r) => r.kind === 'consumption')).toHaveLength(24)
    expect(recorder.problems).toEqual([])
    recorder.record({ kind: 'step', fromTick: 302, toTick: 303, events: [] })
    expect(recorder.problems).toContain('evidence after first terminal')
  })
})
