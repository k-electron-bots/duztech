import type { Cmd, ServerMsg } from '@duztech/protocol'
import type { GameEvent } from '@duztech/sim'
import { expect, it, vi } from 'vitest'
import { Room } from '../src/room'
import { ReplayStepController } from '../src/replay-step-controller'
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
    terminalAt = 302
    step() {
      this.steps.push({
        tick: this.tick,
        inputs: [...this.players.values()].map((p) => structuredClone(p.input)),
      })
      this.tick++
      const events: GameEvent[] =
        this.tick === 301
          ? [{ t: 'reload', id: 1 }]
          : this.tick === this.terminalAt
            ? [{ t: 'roundEnd', winner: 'CT' }]
            : []
      this.outputs.push(events)
      return events
    }
  }
  return { ...sim, Game: FakeGame, loadArena: () => ({}), botHear: () => {} }
})

type Fake = {
  tick: number
  terminalAt: number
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

function setup(observe: boolean) {
  const room = new Room('ABCDE', 1, () => 0)
  room.fillBotsOn = false
  const g = room.game as unknown as Fake
  const messages: ServerMsg[] = []
  // No network receiver is exercised. Stub the snapshot side so the cap case can cross a broadcast tick.
  vi.spyOn(room as unknown as { broadcast: () => void }, 'broadcast').mockImplementation(() => {})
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
  const dispatch = () => {
    for (const id of ids)
      room.pushInput(
        id,
        [1, 2, 3, 4, 5].map((seq) => cmd(seq, id)),
      )
  }
  return { g, messages, recorder, observations, room, ids, dispatch }
}

function execute(observe: boolean, includeStale: boolean) {
  const result = setup(observe)
  const { room, ids, g, dispatch } = result
  if (includeStale) room.pushInput(ids[0], [cmd(0, 1)])
  dispatch()
  while (!g.outputs.some((events) => events.some((e) => e.t === 'roundEnd'))) {
    if (g.tick >= 302) throw Error('fake game did not terminate at its expected step')
    room.tick()
  }
  return result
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
    expect(observed.g.steps[r.tick - 300].inputs[r.playerId - 1]).toStrictEqual({
      cmd: {
        forward: expected.forward,
        side: expected.side,
        up: undefined,
        jump: true,
        duck: false,
        walk: true,
        yaw: expected.yaw,
        pitch: expected.pitch,
        seed: undefined,
      },
      fire: true,
      firePresses: 0,
      reload: expected.reload,
      scope: false,
      drop: undefined,
      suicide: undefined,
      flashlight: undefined,
      slot: 2,
      lastinv: undefined,
      autoSwitch: undefined,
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

it('lets the recorder drive an early terminal and disables any extra step or dispatch', () => {
  const { room, g, recorder, dispatch } = setup(true)
  const controller = new ReplayStepController(recorder)
  controller.admitBatch(dispatch)
  expect(controller.stepOnce(() => room.tick())).toBeNull()
  expect(controller.stepOnce(() => room.tick())).toEqual({
    kind: 'first-round-end',
    evidence: {
      tick: 302,
      winner: 'CT',
      unconsumed: Array.from({ length: 12 }, (_, i) => ({ playerId: i + 1, sequences: [3, 4, 5] })),
    },
  })
  const extra = vi.fn(() => room.tick())
  expect(() => controller.stepOnce(extra)).toThrow('replay stopped: first-round-end')
  expect(extra).not.toHaveBeenCalled()
  expect(() => controller.admitBatch(extra)).toThrow('replay stopped: first-round-end')
  expect(g.steps).toHaveLength(2)
})

it('attests the cap only after five exact ticks with no terminal or pending commands', () => {
  const { room, g, recorder, dispatch } = setup(true)
  g.terminalAt = 999
  const controller = new ReplayStepController(recorder)
  controller.admitBatch(dispatch)
  for (let i = 0; i < 4; i++) expect(controller.stepOnce(() => room.tick())).toBeNull()
  expect(controller.stepOnce(() => room.tick())).toEqual({ kind: 'command-cap', tick: 305 })
  expect(recorder.outstanding.every((s) => s.sequences.length === 0)).toBe(true)
  const extra = vi.fn()
  expect(() => controller.stepOnce(extra)).toThrow('replay stopped: command-cap')
  expect(extra).not.toHaveBeenCalled()
})

it('invalid admission aborts before any later batch or step callback runs', () => {
  const { room, ids, g, recorder, dispatch } = setup(true)
  const controller = new ReplayStepController(recorder)
  expect(() =>
    controller.admitBatch(() => {
      room.pushInput(ids[0], [cmd(0, 1)])
      dispatch()
    }),
  ).toThrow('batch admission not attested')
  const extra = vi.fn()
  expect(() => controller.stepOnce(extra)).toThrow('replay aborted:')
  expect(() => controller.admitBatch(extra)).toThrow('replay aborted:')
  expect(extra).not.toHaveBeenCalled()
  expect(g.steps).toHaveLength(0)
})

it('aborts when a dispatched batch gets no step receipt and invokes no later callback', () => {
  const { g, recorder, dispatch } = setup(true)
  const controller = new ReplayStepController(recorder)
  controller.admitBatch(dispatch)
  const missingReceipt = vi.fn()
  expect(() => controller.stepOnce(missingReceipt)).toThrow('invalid single-step evidence')
  expect(missingReceipt).toHaveBeenCalledTimes(1)
  expect(g.steps).toHaveLength(0)
  expect(recorder.outstanding.every((s) => s.sequences.join(',') === '1,2,3,4,5')).toBe(true)
  const forbidden = vi.fn()
  expect(() => controller.stepOnce(forbidden)).toThrow(
    'replay aborted: invalid single-step evidence',
  )
  expect(() => controller.admitBatch(forbidden)).toThrow(
    'replay aborted: invalid single-step evidence',
  )
  expect(forbidden).not.toHaveBeenCalled()
})
