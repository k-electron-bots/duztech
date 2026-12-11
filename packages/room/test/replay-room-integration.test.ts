import type { Cmd, ServerMsg } from '@duztech/protocol'
import type { GameEvent } from '@duztech/sim'
import { expect, it, vi } from 'vitest'
import { Room } from '../src/room'
import { ReplayEvidenceRecorder, type ReplayEvidenceRow } from '../src/replay-evidence'

// Replace the engine constructor before Room initializes; no real Game or socket is used.
vi.mock('@duztech/sim', async (original) => {
  const sim = await original<typeof import('@duztech/sim')>()
  class FakeGame {
    tick = 300
    awaitingStart = false
    players = new Map<number, { id: number; bot: boolean; team: string; input?: unknown }>()
    steps: { tick: number; inputs: unknown[] }[] = []
    outputs: GameEvent[][] = []
    step() {
      this.steps.push({
        tick: this.tick,
        inputs: [...this.players.values()].map((p) => structuredClone(p.input)),
      })
      this.tick++
      const events: GameEvent[] =
        this.tick === 301 ? [{ t: 'reload', id: 1 }] : [{ t: 'roundEnd', winner: 'CT' }]
      this.outputs.push(events)
      return events
    }
  }
  return { ...sim, Game: FakeGame, loadArena: () => ({}), botHear: () => {} }
})

type Fake = {
  tick: number
  players: Map<number, { id: number; bot: boolean; team: string; input?: unknown }>
  steps: { tick: number; inputs: unknown[] }[]
  outputs: GameEvent[][]
}
const cmd = (seq: number, seat: number): Cmd => ({
  seq,
  viewTick: 300,
  forward: seat / 16,
  side: -0.25,
  jump: true,
  duck: false,
  walk: true,
  yaw: 45,
  pitch: -5,
  fire: true,
  reload: seq === 1,
  scope: false,
  slot: 2,
})

function execute(observe: boolean, includeStale: boolean) {
  const room = new Room('ABCDE', 1, () => 0)
  room.fillBotsOn = false
  const g = room.game as unknown as Fake
  const messages: ServerMsg[] = []
  const ids = Array.from({ length: 12 }, (_, i) => {
    const id = room.join(`seat${i + 1}`, { send: (m) => messages.push(structuredClone(m)) })
    if (id === null) throw Error('test seat refused')
    g.players.set(id, { id, bot: false, team: i % 2 === 0 ? 'T' : 'CT' })
    return id
  })
  const recorder = new ReplayEvidenceRecorder(5)
  const observations: ReplayEvidenceRow[] = []
  if (observe)
    room.attachReplayEvidence(ids, (row) => {
      observations.push(row)
      recorder.record(row)
      if (row.kind === 'step') row.events.length = 0 // Verify the Room gave the observer a detached copy.
      if (row.kind === 'admission' || row.kind === 'consumption') {
        if (row.command) row.command.forward = 1
      }
    })
  if (includeStale) room.pushInput(ids[0], [cmd(0, 1)])
  for (const id of ids)
    room.pushInput(
      id,
      [1, 2, 3, 4, 5].map((seq) => cmd(seq, id)),
    )
  while (!g.outputs.some((events) => events.some((e) => e.t === 'roundEnd'))) {
    if (g.tick >= 302) throw Error('fake game did not terminate at its expected step')
    room.tick()
  }
  return { g, messages, recorder, observations }
}

it('observes actual admission, applied Room inputs and the first terminal without altering Room state or scheduling', () => {
  const control = execute(false, true)
  const observed = execute(true, true)
  expect(observed.g.tick).toBe(control.g.tick)
  expect(observed.g.players).toEqual(control.g.players)
  expect(observed.g.steps).toEqual(control.g.steps)
  expect(observed.g.outputs).toEqual(control.g.outputs)
  expect(observed.messages).toEqual(control.messages)
  expect(observed.g.steps.map((s) => s.tick)).toEqual([300, 301])
  expect(observed.g.outputs).toEqual([[{ t: 'reload', id: 1 }], [{ t: 'roundEnd', winner: 'CT' }]])
  const rows = observed.recorder.rows
  expect(rows[0]).toEqual({
    kind: 'baseline',
    value: {
      tick: 300,
      seats: Array.from({ length: 12 }, (_, i) => ({
        seat: i + 1,
        playerId: i + 1,
        lastSeq: 0,
        queued: 0,
      })),
    },
  })
  const admitted = rows.filter((r) => r.kind === 'admission')
  expect(admitted.filter((r) => r.accepted)).toHaveLength(60)
  expect(admitted.filter((r) => !r.accepted)).toEqual([
    {
      kind: 'admission',
      tick: 300,
      playerId: 1,
      command: cmd(0, 1),
      accepted: false,
      reason: 'stale',
    },
  ])
  const consumed = rows.filter((r) => r.kind === 'consumption')
  expect(consumed).toHaveLength(24)
  for (const r of consumed) {
    const expected = cmd(r.tick - 299, r.playerId)
    expect(r.mode).toBe('fresh')
    expect(r.droppedSeqs).toEqual([])
    expect(r.command).toEqual(expected)
    expect(observed.g.steps[r.tick - 300].inputs[r.playerId - 1]).toMatchObject({
      cmd: {
        forward: expected.forward,
        side: expected.side,
        yaw: expected.yaw,
        pitch: expected.pitch,
        jump: true,
        walk: true,
      },
      fire: true,
      reload: expected.reload,
      slot: 2,
      hold: false,
      viewTick: 300,
    })
  }
  expect(rows.filter((r) => r.kind === 'step').map((r) => r.events)).toEqual(observed.g.outputs)
  expect(observed.recorder.terminal).toEqual({
    tick: 302,
    winner: 'CT',
    unconsumed: Array.from({ length: 12 }, (_, i) => ({ playerId: i + 1, sequences: [3, 4, 5] })),
  })
  expect(observed.recorder.problems).toEqual(['rejected, duplicate or out-of-range admission'])
  expect(execute(true, false).recorder.problems).toEqual([])
})
