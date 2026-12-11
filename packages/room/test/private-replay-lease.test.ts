import { createHash } from 'node:crypto'
import { parseClientMsg } from '@duztech/protocol'
import { expect, it, vi } from 'vitest'
import { privateReplayLease } from './support/private-replay-lease'

const baseline = {
  tick: 300,
  seats: Array.from({ length: 12 }, (_, i) => ({
    seat: i + 1,
    playerId: i + 101,
    lastSeq: 41,
    queued: 0,
  })),
}
const packet = Buffer.from(
  JSON.stringify({
    t: 'input',
    cmds: Array.from({ length: 5 }, (_, i) => ({
      seq: i + 42,
      forward: 0,
      side: 0,
      jump: false,
      duck: false,
      walk: false,
      yaw: 0,
      pitch: 0,
      fire: false,
      reload: i === 0,
      scope: false,
      slot: 0,
      viewTick: 300,
    })),
  }),
)
const packets = Array.from({ length: 12 }, () => packet)
const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
type Receive = Parameters<Parameters<typeof privateReplayLease>[3]>[0]

function fixture(
  mode:
    | 'early'
    | 'cap'
    | 'partial'
    | 'late'
    | 'wrong-tick'
    | 'duplicate'
    | 'wrong-payload' = 'early',
) {
  let receive!: Receive
  const parsed = parseClientMsg(packet.toString())
  if (parsed?.t !== 'input') throw Error('bad test packet')
  const payloads = parsed.cmds.map((cmd) => sha(Buffer.from(JSON.stringify(cmd))))
  let advance = 0
  let last!: Parameters<Receive>[0]
  const admit = vi.fn((operation: number, tick: number, input: readonly Uint8Array[]) => {
    receive({
      kind: 'admission',
      operation,
      tick,
      seats: input
        .slice(mode === 'partial' ? 1 : 0)
        .map((p, i) => ({ playerId: i + 101, hash: sha(p), accepted: [42, 43, 44, 45, 46] })),
    })
  })
  const step = vi.fn((operation: number, tick: number) => {
    advance++
    last = {
      kind: 'step',
      operation,
      tick: tick + (mode === 'wrong-tick' ? 2 : 1),
      seats: baseline.seats.map(({ playerId }) => ({
        playerId,
        applied: 41 + advance,
        appliedPayloadHash: mode === 'wrong-payload' ? '0'.repeat(64) : payloads[advance - 1],
      })),
      ...(mode === 'early' && advance === 2 ? { terminal: 'CT' as const } : {}),
    }
    if (mode !== 'late') receive(last)
    if (mode === 'duplicate') receive(last)
  })
  const lease = privateReplayLease(baseline, 5, 30, (sink) => {
    receive = sink
    return { admit, stepOne: step }
  })
  return { lease, admit, step, deliverLate: () => receive(last) }
}

it('seals on an early terminal and keeps each admitted but unconsumed tail', async () => {
  const { lease, admit, step } = fixture()
  await lease.admit(packets)
  await lease.step()
  await lease.step()
  expect(lease.inspect()).toMatchObject({
    tick: 302,
    sealed: 'first-round-end',
    batch: Array.from({ length: 12 }, () => [44, 45, 46]),
  })
  await expect(lease.step()).rejects.toThrow('first-round-end')
  await expect(lease.admit(packets)).rejects.toThrow('first-round-end')
  expect(step).toHaveBeenCalledTimes(2)
  expect(admit).toHaveBeenCalledTimes(1)
})

it('seals at the cap only after all five receipts clear', async () => {
  const { lease, step } = fixture('cap')
  await lease.admit(packets)
  for (let i = 0; i < 5; i++) await lease.step()
  expect(lease.inspect()).toMatchObject({ tick: 305, sealed: 'command-cap', batch: [] })
  await expect(lease.step()).rejects.toThrow('command-cap')
  expect(step).toHaveBeenCalledTimes(5)
})

it.each(['wrong-tick', 'duplicate'] as const)(
  'seals on %s and rejects all further calls',
  async (mode) => {
    const { lease, step } = fixture(mode)
    await lease.admit(packets)
    await expect(lease.step()).rejects.toThrow('unexpected, duplicate or out-of-order receipt')
    await expect(lease.step()).rejects.toThrow()
    await expect(lease.admit(packets)).rejects.toThrow()
    expect(step).toHaveBeenCalledTimes(1)
  },
)

it('rejects partial admission, malformed packets, and stepping without a batch', async () => {
  const partial = fixture('partial')
  await expect(partial.lease.admit(packets)).rejects.toThrow('invalid admission receipt')
  await expect(partial.lease.step()).rejects.toThrow()
  expect(partial.step).not.toHaveBeenCalled()
  const bad = fixture()
  await expect(bad.lease.admit([Buffer.from('{'), ...packets.slice(1)])).rejects.toThrow(
    'invalid input packet',
  )
  expect(bad.admit).not.toHaveBeenCalled()
  const bypass = fixture()
  await expect(bypass.lease.step()).rejects.toThrow('no fully admitted batch')
  expect(bypass.step).not.toHaveBeenCalled()
})

it('seals rather than running overlapping steps; a late receipt cannot reopen it', async () => {
  const { lease, step, deliverLate } = fixture('late')
  await lease.admit(packets)
  const first = expect(lease.step()).rejects.toThrow('overlapping operation')
  await expect(lease.step()).rejects.toThrow('overlapping operation')
  await first
  deliverLate()
  expect(lease.inspect()).toMatchObject({ tick: 300, sealed: 'overlapping operation' })
  await expect(lease.step()).rejects.toThrow('overlapping operation')
  expect(step).toHaveBeenCalledTimes(1)
})

it('awaits a timed-out receipt and never accepts it late', async () => {
  const { lease, step, deliverLate } = fixture('late')
  await lease.admit(packets)
  await expect(lease.step()).rejects.toThrow('missing step receipt')
  deliverLate()
  expect(lease.inspect()).toMatchObject({ tick: 300, sealed: 'missing step receipt' })
  await expect(lease.step()).rejects.toThrow('missing step receipt')
  expect(step).toHaveBeenCalledTimes(1)
})

it('rejects unchanged sequence with a wrong applied payload digest', async () => {
  const { lease, step } = fixture('wrong-payload')
  await lease.admit(packets)
  await expect(lease.step()).rejects.toThrow('invalid step receipt')
  await expect(lease.step()).rejects.toThrow('invalid step receipt')
  expect(step).toHaveBeenCalledTimes(1)
})

it.each([
  ['missing seats', (operation: number, tick: number) => ({ kind: 'step', operation, tick })],
  [
    'non-array seats',
    (operation: number, tick: number) => ({ kind: 'step', operation, tick, seats: {} }),
  ],
  ['malformed JSON', () => '{'],
  [
    'throwing receipt accessor',
    () => ({
      get seats() {
        throw Error('unreadable')
      },
    }),
  ],
] as const)('seals on %s before letting any later operation run', async (_name, broken) => {
  const admit = vi.fn()
  const step = vi.fn()
  const lease = privateReplayLease(baseline, 5, 30, (receive) => ({
    admit: (operation, tick, input) => {
      admit()
      receive({
        kind: 'admission',
        operation,
        tick,
        seats: input.map((p, i) => ({
          playerId: i + 101,
          hash: sha(p),
          accepted: [42, 43, 44, 45, 46],
        })),
      })
    },
    stepOne: (operation, tick) => {
      step()
      receive(broken(operation, tick + 1))
    },
  }))
  await lease.admit(packets)
  await expect(lease.step()).rejects.toThrow('malformed receipt')
  await expect(lease.step()).rejects.toThrow('malformed receipt')
  await expect(lease.admit(packets)).rejects.toThrow('malformed receipt')
  expect(lease.inspect()).toMatchObject({
    tick: 300,
    sealed: expect.stringContaining('malformed receipt'),
  })
  expect(admit).toHaveBeenCalledTimes(1)
  expect(step).toHaveBeenCalledTimes(1)
})
