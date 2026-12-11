import { expect, it, vi } from 'vitest'
import { Room } from '@duztech/room'
import { createPrivateReplica } from '../src/pilot/private-replica'
import { openSource, sha256, verifyApplied } from '../src/pilot/receipt-stream'
import { verifyReplicaCapture } from '../src/pilot/verify-replica-capture'

vi.mock('@duztech/sim', async (original) => {
  const sim = await original<typeof import('@duztech/sim')>()
  class FakeGame {
    tick = 0
    awaitingStart = false
    phase = 'freeze'
    players = new Map()
    addPlayer(id: number, name: string, team: string) {
      this.players.set(id, { id, name, team, bot: false })
    }
    teamCounts() {
      return {
        T: [...this.players.values()].filter((p) => p.team === 'T').length,
        CT: [...this.players.values()].filter((p) => p.team === 'CT').length,
      }
    }
    step() {
      return ++this.tick === 3 ? [{ t: 'roundEnd', winner: 'CT' }] : []
    }
  }
  return { ...sim, Game: FakeGame, loadArena: () => ({}), botHear: () => {} }
})

function fixture() {
  const identity = {
    attempt: 'offline',
    side: 'replica',
    build: 'fake',
    producer: 'fake-room',
  } as const
  const driver = createPrivateReplica(identity, 1, 5, 1)
  expect(Object.keys(driver).sort()).toEqual([
    'admit',
    'evidence',
    'rawCapture',
    'start',
    'status',
    'step',
  ])
  driver.start()
  const packet = Buffer.from(
    JSON.stringify({
      t: 'input',
      cmds: Array.from({ length: 5 }, (_, i) => ({
        seq: i + 1,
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
        viewTick: 1,
      })),
    }),
  )
  driver.admit(Array.from({ length: 12 }, () => packet))
  driver.step()
  driver.step()
  expect(() => driver.step()).toThrow('private replica sealed')
  return { identity, result: driver.evidence() }
}

it('uses a closed private Room with a fake engine and derives complete receipt chains from pinned bytes', () => {
  const { identity, result } = fixture()
  const source = openSource(result.capture, identity)
  expect(source.end).toEqual({ reason: 'first-round-end', tick: 3 })
  expect(result.applied).toHaveLength(24)
  for (const pair of result.applied) verifyApplied(source, pair.admission, pair.consumption)
  expect(result.queuedTail.every(({ sequences }) => sequences.join(',') === '3,4,5')).toBe(true)
  const verified = verifyReplicaCapture(result.capture, {
    identity,
    captureSha256: result.capture.hash,
    commandCap: 5,
  })
  expect(verified).toMatchObject({
    reason: 'first-round-end',
    tick: 3,
    winner: 'CT',
    steps: 2,
    tail: result.queuedTail,
  })
  expect(verified.chains).toEqual(result.applied)
})

it.each([
  ['missing applied', 'applied'],
  ['duplicate applied', 'applied'],
  ['forged raw packet', 'raw packet digest'],
  ['different applied payload', 'applied payload'],
  ['forged closure', 'trailer or final tail'],
  ['forged tail', 'trailer or final tail'],
] as const)('rejects %s even when new bytes are rehashed', (kind, error) => {
  const { identity, result } = fixture()
  const lines = Buffer.from(result.capture.bytes)
    .toString('utf8')
    .trimEnd()
    .split('\n')
    .map((line) => JSON.parse(line))
  const applied = lines.findIndex((r) => r.stage === 'applied')
  if (kind === 'missing applied') lines.splice(applied, 1)
  if (kind === 'duplicate applied') lines.splice(applied, 0, { ...lines[applied] })
  if (kind === 'forged raw packet')
    lines.find((r) => r.stage === 'packet').rawBase64 = Buffer.from('bogus').toString('base64')
  if (kind === 'different applied payload') lines[applied].input.fire = true
  if (kind === 'forged closure') lines.at(-1).tick++
  if (kind === 'forged tail') lines.find((r) => r.stage === 'close').pending[0].sequences = []
  for (let i = 1; i < lines.length - 1; i++) lines[i].ordinal = i - 1
  lines.at(-1).count = lines.length - 2
  const bytes = Buffer.from(lines.map((r) => JSON.stringify(r)).join('\n') + '\n')
  const hash = sha256(bytes)
  expect(() =>
    verifyReplicaCapture(
      { identity, bytes, hash },
      { identity, captureSha256: hash, commandCap: 5 },
    ),
  ).toThrow(error)
})

it('rejects an independently pinned side-manifest digest mismatch', () => {
  const { identity, result } = fixture()
  expect(() =>
    verifyReplicaCapture(result.capture, {
      identity,
      captureSha256: '0'.repeat(64),
      commandCap: 5,
    }),
  ).toThrow('side manifest')
})

it('retains sealed partial raw evidence after a rejected pre-cap operation', () => {
  const identity = {
    attempt: 'offline-invalid',
    side: 'replica',
    build: 'fake',
    producer: 'fake-room',
  } as const
  const driver = createPrivateReplica(identity, 1, 5, 1)
  driver.start()
  expect(() => driver.admit([])).toThrow('not a fresh twelve-seat batch boundary')
  const raw = driver.rawCapture()
  expect(openSource(raw, identity).end).toEqual({ reason: 'invalid', tick: 1 })
  expect(() => driver.step()).toThrow('private replica sealed')
  expect(driver.rawCapture().hash).toBe(raw.hash)
})

it('seals before admission when the actual common server baseline differs from the plan', () => {
  const attach = Room.prototype.attachReplayEvidence
  const admission = vi.spyOn(Room.prototype, 'pushInput')
  const shim = vi.spyOn(Room.prototype, 'attachReplayEvidence').mockImplementation(function (
    this: Room,
    ids,
    sink,
  ) {
    return attach.call(this, ids, (row) => {
      if (row.kind === 'baseline') for (const seat of row.value.seats) seat.lastSeq = 7
      sink(row)
    })
  })
  try {
    const driver = createPrivateReplica(
      { attempt: 'bad-baseline', side: 'replica', build: 'fake', producer: 'fake-room' },
      1,
      5,
      1,
      0,
    )
    expect(() => driver.start()).toThrow('actual pre-command baseline')
    expect(() => driver.admit(Array.from({ length: 12 }, () => Buffer.from('unused')))).toThrow(
      'private replica sealed',
    )
    expect(admission).not.toHaveBeenCalled()
    expect(driver.status().sealed).toBe(true)
  } finally {
    shim.mockRestore()
    admission.mockRestore()
  }
})
