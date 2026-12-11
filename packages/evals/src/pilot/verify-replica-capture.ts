import { parseClientMsg } from '@duztech/protocol'
import { commonReplaySequence, type ReplayBaseline } from '@duztech/room'
import { type Cmd, expectedInput } from './applied-input'
import {
  type BytesRef,
  type Capture,
  type Identity,
  openSource,
  sha256,
  verifyApplied,
} from './receipt-stream'

export type ReplicaSideManifest = { identity: Identity; captureSha256: string; commandCap: number }

function check(ok: unknown, reason: string): asserts ok {
  if (!ok) throw Error(reason)
}
const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** Independent scan: no caller-supplied receipt list, counters, or expected inputs. */
export function verifyReplicaCapture(capture: Capture, manifest: ReplicaSideManifest) {
  const { identity, captureSha256, commandCap } = manifest
  check(
    identity.side === 'replica' &&
      /^[a-f0-9]{64}$/.test(captureSha256) &&
      capture.hash === captureSha256,
    'capture differs from side manifest',
  )
  check(
    Number.isSafeInteger(commandCap) && commandCap >= 5 && commandCap % 5 === 0,
    'bad manifest cap',
  )
  const source = openSource(capture, identity)
  check(source.end.reason !== 'invalid', 'invalid capture cannot pass')
  const rows = source.records()
  const baselineRow = rows[0].row
  check(baselineRow.stage === 'baseline' && baselineRow.operation === 0, 'missing start baseline')
  const baseline = baselineRow.value as ReplayBaseline
  const first = commonReplaySequence(baseline, commandCap)
  const ids = baseline.seats.map((s) => s.playerId)
  check(
    equal(
      baselineRow.map,
      ids.map((playerId, i) => ({ playerId, seat: i + 1, team: i % 2 === 0 ? 'T' : 'CT' })),
    ),
    'seat map does not bind baseline',
  )
  let tick = baseline.tick
  let i = 1
  let operation = 0
  let winner: string | null = null
  let steps = 0
  const chains: { admission: BytesRef; consumption: BytesRef }[] = []
  const queues = ids.map(() => [] as { command: Cmd; admission: BytesRef }[])
  const cap = tick + commandCap

  function take(stage: string) {
    const result = rows[i++]
    check(
      result && result.row.stage === stage && result.row.operation === operation,
      `missing, duplicate or misplaced ${stage} row`,
    )
    return result
  }

  while (tick < cap && !winner) {
    if (queues.every((q) => !q.length)) {
      operation++
      const packets = ids.map((id) => {
        const { row } = take('packet')
        check(
          row.playerId === id && row.tick === tick && typeof row.rawBase64 === 'string',
          'invalid raw packet identity',
        )
        const bytes = Buffer.from(row.rawBase64, 'base64')
        check(
          bytes.toString('base64') === row.rawBase64 && sha256(bytes) === row.packetHash,
          'raw packet digest mismatch',
        )
        const msg = parseClientMsg(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
        check(
          msg?.t === 'input' &&
            msg.cmds.length === 5 &&
            msg.cmds.every(
              (c, j) =>
                c.seq === first + 1 + tick - baseline.tick + j &&
                c.viewTick === tick &&
                (j === 0 || !c.reload),
            ),
          'raw packet commands do not match cadence',
        )
        return { hash: row.packetHash, commands: msg.cmds }
      })
      for (const [seat, playerId] of ids.entries()) {
        for (const cmd of packets[seat].commands) {
          const { row, ref } = take('admission')
          check(
            row.accepted === true &&
              row.reason === null &&
              row.playerId === playerId &&
              row.seq === cmd.seq &&
              row.packetHash === packets[seat].hash &&
              row.tick === tick &&
              equal(row.command, cmd) &&
              equal(row.expectedInput, expectedInput(cmd)),
            'admission differs from independently parsed packet',
          )
          queues[seat].push({ command: cmd, admission: ref })
        }
      }
    }
    operation++
    for (const [seat, playerId] of ids.entries()) {
      const { row } = take('consumption')
      const q = queues[seat][0]
      check(
        q &&
          row.tick === tick &&
          row.playerId === playerId &&
          row.mode === 'fresh' &&
          equal(row.droppedSeqs, []) &&
          equal(row.command, q.command),
        'consumption differs from admitted command',
      )
    }
    for (const [seat, playerId] of ids.entries()) {
      const q = queues[seat].shift()
      const { row, ref } = take('applied')
      check(
        q &&
          row.playerId === playerId &&
          row.seq === q.command.seq &&
          row.tick === tick &&
          equal(row.input, expectedInput(q.command)),
        'applied payload differs from admitted intent',
      )
      verifyApplied(source, q.admission, ref)
      chains.push({ admission: q.admission, consumption: ref })
    }
    const { row } = take('step')
    check(
      row.fromTick === tick && row.toTick === tick + 1 && Array.isArray(row.events),
      'invalid raw step receipt',
    )
    const stops = row.events.filter((e) => e?.t === 'roundEnd')
    check(
      stops.length <= 1 && (!stops.length || ['T', 'CT', 'draw'].includes(stops[0].winner)),
      'invalid round-end evidence',
    )
    if (stops.length) winner = stops[0].winner
    tick++
    steps++
  }
  const tail = ids.map((playerId, seat) => ({
    playerId,
    sequences: queues[seat].map((q) => q.command.seq),
  }))
  const reason = winner ? 'first-round-end' : 'command-cap'
  const { row: close } = take('close')
  check(
    i === rows.length &&
      close.reason === reason &&
      equal(close.pending, tail) &&
      equal(close.problems, []) &&
      source.end.reason === reason &&
      source.end.tick === tick &&
      (winner || tail.every((s) => !s.sequences.length)),
    'trailer or final tail differs from raw stop evidence',
  )
  return { reason, tick, winner, steps, chains, tail }
}
