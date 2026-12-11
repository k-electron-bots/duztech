import { type Cmd, expectedInput } from './applied-input'
import { parseClientMsg } from '@duztech/protocol'
import { commonReplaySequence, ReplayEvidenceRecorder, Room } from '@duztech/room'
import { ReplayStepController } from '../../../room/src/replay-step-controller'
import {
  type BytesRef,
  type Capture,
  type Identity,
  openSource,
  sha256,
  SourceCapture,
  verifyApplied,
} from './receipt-stream'

/** Dedicated test-only adapter. Never imported by the production server. No listener or clock loop. */
export function createPrivateReplica(
  identity: Identity,
  seed: number,
  cap: number,
  expectedStartTick: number,
  expectedPriorSeq = 0,
) {
  if (
    identity.side !== 'replica' ||
    !Number.isSafeInteger(cap) ||
    cap < 5 ||
    cap % 5 ||
    !Number.isSafeInteger(expectedStartTick) ||
    expectedStartTick < 1 ||
    !Number.isSafeInteger(seed) ||
    !Number.isSafeInteger(expectedPriorSeq) ||
    expectedPriorSeq < 0
  )
    throw Error('invalid private replica preset')
  const pinnedIdentity = { ...identity }
  let now = 0
  const room = new Room('PILOT', seed, () => now)
  const capture = new SourceCapture(pinnedIdentity)
  const map = Array.from({ length: 12 }, (_, i) => {
    const playerId = room.join(`seat${i + 1}`, { send: () => {} })
    const team = i % 2 === 0 ? 'T' : 'CT'
    if (playerId === null || !room.setTeam(playerId, team))
      throw Error('private room setup refused')
    return { playerId, seat: i + 1, team }
  })
  room.fillBotsOn = false
  room.setAutoBalance(false)
  const recorder = new ReplayEvidenceRecorder(cap)
  const controller = new ReplayStepController(recorder)
  const admitted = new Map<string, BytesRef>()
  const applied: { admission: BytesRef; consumption: BytesRef }[] = []
  const dequeued = new Map<
    number,
    Extract<Parameters<ReplayEvidenceRecorder['record']>[0], { kind: 'consumption' }>
  >()
  let operation = 0
  let ready = false
  let sealed: Capture | null = null
  let candidates = new Map<string, { packetHash: string; command: Cmd }>()
  const key = (id: number, seq: number) => `${id}:${seq}`
  function finish(reason: 'first-round-end' | 'command-cap' | 'invalid') {
    if (!sealed) {
      capture.record({
        stage: 'close',
        operation,
        reason,
        pending: recorder.outstanding,
        problems: recorder.problems,
      })
      sealed = capture.seal(reason, room.game.tick)
    }
  }
  function run(body: () => void) {
    if (sealed) throw Error('private replica sealed')
    try {
      body()
    } catch (error) {
      finish('invalid')
      throw error
    }
  }
  return {
    // One explicit ordinary warm-up step only. Matching native start/freeze is a separate gate.
    start() {
      run(() => {
        if (ready || operation) throw Error('duplicate private start')
        now += 10
        room.tick()
        if (
          room.game.awaitingStart ||
          room.game.phase !== 'freeze' ||
          room.game.tick !== expectedStartTick ||
          room.game.players.size !== 12 ||
          map.some(({ playerId, team }) => {
            const p = room.game.players.get(playerId)
            return !p || p.team !== team || p.bot
          })
        )
          throw Error('private start differs from preset')
        room.attachReplayEvidence(
          map.map((s) => s.playerId),
          (row) => {
            recorder.record(row)
            if (row.kind === 'baseline') {
              capture.record({ stage: 'baseline', operation, value: row.value, map })
              if (
                row.value.tick !== expectedStartTick ||
                commonReplaySequence(row.value, cap) !== expectedPriorSeq ||
                row.value.seats.some((seat, i) => seat.playerId !== map[i].playerId)
              )
                throw Error('actual pre-command baseline differs from approved start')
            } else if (row.kind === 'admission') {
              const id = key(row.playerId, row.command.seq)
              const candidate = candidates.get(id)
              if (!candidate || JSON.stringify(candidate.command) !== JSON.stringify(row.command))
                throw Error('admission has no matching packet')
              const ref = capture.record({
                ...row,
                stage: 'admission',
                operation,
                seq: row.command.seq,
                packetHash: candidate.packetHash,
                expectedInput: expectedInput(candidate.command),
              })
              if (row.accepted) admitted.set(id, ref)
            } else if (row.kind === 'consumption') {
              dequeued.set(row.playerId, row)
              capture.record({ ...row, stage: row.kind, operation })
            } else if (row.kind === 'applied') {
              const current = dequeued.get(row.playerId)
              if (
                current?.kind !== 'consumption' ||
                current.tick !== row.tick ||
                current.mode !== 'fresh' ||
                !current.command
              )
                throw Error('no fresh consumed command')
              const id = key(row.playerId, current.command.seq)
              const admission = admitted.get(id)
              const candidate = candidates.get(id)
              if (
                !admission ||
                !candidate ||
                JSON.stringify(expectedInput(candidate.command)) !== JSON.stringify(row.input)
              )
                throw Error('applied payload differs from admitted intent')
              const consumption = capture.record({
                ...row,
                stage: 'applied',
                operation,
                seq: current.command.seq,
              })
              applied.push({ admission, consumption })
              admitted.delete(id)
            } else {
              capture.record({ ...row, stage: row.kind, operation })
            }
          },
        )
        if (!recorder.started) throw Error('private start baseline invalid')
        ready = true
      })
    },
    admit(packets: readonly Uint8Array[]) {
      run(() => {
        if (!ready || packets.length !== 12 || admitted.size)
          throw Error('not a fresh twelve-seat batch boundary')
        operation++
        candidates = new Map()
        const batch = packets.map((packet, i) => {
          const raw = Buffer.from(packet)
          const msg = parseClientMsg(new TextDecoder('utf-8', { fatal: true }).decode(raw))
          if (
            msg?.t !== 'input' ||
            msg.cmds.length !== 5 ||
            msg.cmds.some((cmd, j) => cmd.reload && j !== 0)
          )
            throw Error('invalid private packet')
          const playerId = map[i].playerId
          const packetHash = sha256(raw)
          capture.record({
            stage: 'packet',
            operation,
            tick: room.game.tick,
            playerId,
            packetHash,
            rawBase64: raw.toString('base64'),
          })
          for (const command of msg.cmds)
            candidates.set(key(playerId, command.seq), { packetHash, command })
          return { playerId, cmds: msg.cmds }
        })
        controller.admitBatch(() => {
          for (const { playerId, cmds } of batch) room.pushInput(playerId, cmds)
        })
      })
    },
    step() {
      run(() => {
        if (!ready) throw Error('private replica has not started')
        operation++
        const before = applied.length
        dequeued.clear()
        const result = controller.stepOnce(() => {
          now += 10
          room.tick()
        })
        if (applied.length - before !== 12) throw Error('missing applied receipts')
        if (result) finish(result.kind)
      })
    },
    status() {
      return structuredClone({
        sealed: sealed !== null,
        terminal: recorder.terminal,
        problems: recorder.problems,
      })
    },
    rawCapture() {
      if (!sealed) throw Error('private capture not sealed')
      return structuredClone(sealed)
    },
    evidence() {
      if (!sealed) throw Error('private capture not sealed')
      const source = openSource(sealed, pinnedIdentity)
      for (const { admission, consumption } of applied)
        verifyApplied(source, admission, consumption)
      return structuredClone({
        capture: sealed,
        applied,
        queuedTail: recorder.outstanding,
        terminal: recorder.terminal,
        problems: recorder.problems,
      })
    },
  }
}
