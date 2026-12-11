import { describe, expect, it } from 'vitest'
import { duelEnv, replayCell } from './support/diffloop'
import type { Csv } from './support/divergence'
import { ledgerLine, type ResyncEvent } from './support/resync'
import { parsePoseRows, POSE_CSV_HEADER, type PoseRow } from './support/resync-pose'
import { requireValue } from './support/require-value'

const header = ['row', 'ent', 'time', 'msec']
const sample =
  '0,1,0,200.009995,10,166.439392,3.5,0,-1929.99,-988.6183,-27.96875,108.5,108,127,1,19,0,200,0,3'
const other = sample.replace('0,1,', '0,2,')
const rig: [Csv, Csv] = [1, 2].map((ent) => ({ header, rows: [[0, ent, 200.01, 10]] })) as [
  Csv,
  Csv,
]
const csv = (...lines: string[]) => [POSE_CSV_HEADER, ...lines].join('\n')

describe('Stage 1 pose sidecar validator (synthetic data, not rig evidence)', () => {
  it('keys by entity and exact command row and preserves the float blend and raw frame', () => {
    const rows = parsePoseRows(csv(other, sample), rig)
    expect(rows[0].get(0)).toMatchObject({
      ent: 1,
      cmdIndex: 0,
      yawBlend: 108.5,
      blend0: 108,
      frame: 0,
    })
    expect(rows[1].get(0)?.ent).toBe(2)
  })
  it.each([
    [csv(sample), /incomplete/],
    [csv(sample, sample, other), /duplicate/],
    [csv(sample.replace('200.009995', '200.0200'), other), /align/],
    [csv(sample.replace('0,1,0,', '0,1,1,'), other), /command key/],
    [csv(sample.replace('108.5', ''), other), /invalid fields/],
  ])('rejects malformed or mismatched input rather than guessing a row', (text, err) => {
    expect(() => parsePoseRows(text, rig)).toThrow(err)
  })
})

it('opt-in pose callback receives the divergent entity and row after CSV injection; no v1 tag change', () => {
  const cell = (opts: Parameters<typeof replayCell>[6]) =>
    replayCell('pose-seam', 'duel/p1-glock-v2/', 'f10-s0-r1', 10, duelEnv(), undefined, opts)
  const events: ResyncEvent[] = []
  const row = { row: 20, ent: 1, cmdIndex: 20, gaitYaw: 123.5 } as PoseRow
  const calls: number[][] = []
  const mutate: NonNullable<NonNullable<Parameters<typeof replayCell>[6]>['mutate']> = (
    captures,
  ) => {
    const ox = captures[0].header.indexOf('ox')
    const row = requireValue(captures[0].rows[20], 'capture row 20')
    row[ox] = requireValue(row[ox], 'capture origin X') + 5
  }
  cell({
    events,
    mutate,
    pose: {
      rows: [
        new Map([
          [20, row],
          [21, { ...row, row: 21, cmdIndex: 21 }],
        ]),
        new Map(),
      ],
      apply: (p, sample, tick) => {
        expect(sample.ent).toBe(p.id)
        calls.push([p.id, sample.row, tick, p.move.pos[0]])
        p.gait.yaw = sample.gaitYaw
      },
    },
  })
  expect(calls[0]).toEqual([1, 20, events[0]?.tick, events[0]?.rig])
  expect(ledgerLine('test', requireValue(events[0], 'events[0]'))).toContain(
    'injection=out.csv+pose pose=injected',
  )
  const v1: ResyncEvent[] = []
  cell({ events: v1, mutate })
  expect(ledgerLine('test', requireValue(v1[0], 'v1[0]'))).toContain(
    'injection=out.csv-only pose=not-injected',
  )
})
