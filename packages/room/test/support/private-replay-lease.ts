import { createHash } from 'node:crypto'
import { parseClientMsg } from '@duztech/protocol'
import { commonReplaySequence, type ReplayBaseline } from '../../src/replay-evidence'

type Receipt = { operation: number; tick: number } & (
  | { kind: 'admission'; seats: { playerId: number; hash: string; accepted: number[] }[] }
  | {
      kind: 'step'
      seats: { playerId: number; applied: number; appliedPayloadHash: string }[]
      terminal?: 'T' | 'CT' | 'draw'
    }
)

type FakePort = {
  admit: (operation: number, tick: number, packets: readonly Uint8Array[]) => void
  stepOne: (operation: number, tick: number) => void
}

type Pending = {
  operation: number
  tick: number
  kind: Receipt['kind']
  resolve: (r: Receipt) => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout>
}

/** Fake-operation test harness. No Room, clock, or connection capability leaves the factory. */
export function privateReplayLease(
  baseline: ReplayBaseline,
  commandCount: number,
  timeoutMs: number,
  createFakePort: (receive: (receipt: Receipt) => void) => FakePort,
) {
  const base = structuredClone(baseline)
  const prior = commonReplaySequence(base, commandCount)
  if (commandCount % 5 || !Number.isSafeInteger(timeoutMs) || timeoutMs < 1)
    throw Error('invalid full-batch cap or receipt timeout')
  let tick = base.tick
  let operation = 0
  let pending: Pending | null = null
  let busy = false
  let sealed: string | null = null
  let batch: number[][] = []
  let payloadHashes: string[][] = []
  const receipts: Receipt[] = []
  const cap = tick + commandCount

  function abort(reason: string) {
    sealed ??= reason
    const active = pending
    pending = null
    if (active) {
      clearTimeout(active.timer)
      active.reject(Error(sealed))
    }
  }

  const port = createFakePort((source) => {
    const r = structuredClone(source)
    receipts.push(r)
    if (sealed) return // Preserve late evidence; never let it reopen the lease.
    const active = pending
    if (
      !active ||
      active.operation !== r.operation ||
      active.kind !== r.kind ||
      active.tick !== r.tick
    ) {
      abort('unexpected, duplicate or out-of-order receipt')
      return
    }
    clearTimeout(active.timer)
    pending = null
    active.resolve(r)
  })

  function assertOpen() {
    if (sealed) throw Error(sealed)
    if (busy) {
      abort('overlapping operation')
      throw Error('overlapping operation')
    }
    busy = true
  }

  function request(kind: Receipt['kind'], at: number, call: (id: number) => void) {
    return new Promise<Receipt>((resolve, reject) => {
      const id = ++operation
      const timer = setTimeout(() => abort(`missing ${kind} receipt`), timeoutMs)
      pending = { operation: id, tick: at, kind, timer, resolve, reject }
      try {
        call(id)
      } catch (e) {
        abort(String(e))
      }
    })
  }

  function require(ok: boolean, problem: string) {
    if (!ok) {
      abort(problem)
      throw Error(problem)
    }
  }

  return {
    async admit(source: readonly Uint8Array[]) {
      assertOpen()
      try {
        require(!batch.length &&
          cap - tick >= 5 &&
          source.length === 12, 'invalid batch boundary or seat count')
        const packets = source.map((bytes) => Uint8Array.from(bytes))
        const expected = Array.from({ length: 5 }, (_, i) => prior + 1 + tick - base.tick + i)
        const hashes = packets.map((bytes) => createHash('sha256').update(bytes).digest('hex'))
        const expectedPayloads: string[][] = []
        for (const bytes of packets) {
          const msg = parseClientMsg(Buffer.from(bytes).toString('utf8'))
          require(msg?.t === 'input' &&
            msg.cmds.length === 5 &&
            msg.cmds.every(
              (c, i) => c.seq === expected[i] && (i === 0 || !c.reload),
            ), 'invalid input packet')
          if (msg?.t === 'input')
            expectedPayloads.push(
              msg.cmds.map((cmd) => createHash('sha256').update(JSON.stringify(cmd)).digest('hex')),
            )
        }
        const r = await request('admission', tick, (id) => port.admit(id, tick, packets))
        require(!sealed, sealed ?? 'sealed after admission')
        require(r.kind === 'admission' &&
          r.seats.length === 12 &&
          r.seats.every(
            (s, i) =>
              s.playerId === base.seats[i].playerId &&
              s.hash === hashes[i] &&
              s.accepted.length === 5 &&
              s.accepted.every((seq, j) => seq === expected[j]),
          ), 'invalid admission receipt')
        batch = base.seats.map(() => [...expected])
        payloadHashes = expectedPayloads
      } finally {
        busy = false
      }
    },
    async step() {
      assertOpen()
      try {
        require(batch.length === 12 && batch.every((s) => s.length > 0), 'no fully admitted batch')
        const r = await request('step', tick + 1, (id) => port.stepOne(id, tick))
        require(!sealed, sealed ?? 'sealed after step')
        require(r.kind === 'step' &&
          r.seats.length === 12 &&
          r.seats.every(
            (s, i) =>
              s.playerId === base.seats[i].playerId &&
              s.applied === batch[i][0] &&
              s.appliedPayloadHash === payloadHashes[i][0],
          ) &&
          (r.terminal === undefined ||
            ['T', 'CT', 'draw'].includes(r.terminal)), 'invalid step receipt')
        tick++
        batch = batch.map((seat) => seat.slice(1))
        payloadHashes = payloadHashes.map((seat) => seat.slice(1))
        if (r.kind === 'step' && r.terminal) sealed = 'first-round-end'
        else if (tick === cap) {
          require(batch.every((seat) => !seat.length), 'cap has queued tail')
          sealed = 'command-cap'
        }
        if (batch.every((seat) => !seat.length)) batch = []
      } finally {
        busy = false
      }
    },
    inspect: () => structuredClone({ tick, sealed, batch, receipts }),
  }
}
