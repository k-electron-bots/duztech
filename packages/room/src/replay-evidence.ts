import type { Cmd } from '@duztech/protocol'
import type { GameEvent, PlayerInput } from '@duztech/sim'

export type ReplayBaseline = {
  tick: number
  seats: { seat: number; playerId: number; lastSeq: number; queued: number }[]
}
export type ReplayEvidenceRow =
  | { kind: 'baseline'; value: ReplayBaseline }
  | {
      kind: 'admission'
      tick: number
      playerId: number
      command: Cmd
      accepted: boolean
      reason: 'stale' | 'queue-full' | null
    }
  | {
      kind: 'consumption'
      tick: number
      playerId: number
      mode: 'fresh' | 'fallback' | 'idle'
      command: Cmd | null
      droppedSeqs: number[]
    }
  | { kind: 'applied'; tick: number; playerId: number; input: PlayerInput }
  | { kind: 'step'; fromTick: number; toTick: number; events: GameEvent[] }

export function commonReplaySequence(b: ReplayBaseline, commandCount: number) {
  if (
    !Number.isSafeInteger(b.tick) ||
    b.tick < 0 ||
    b.seats.length !== 12 ||
    !Number.isSafeInteger(commandCount) ||
    commandCount < 1 ||
    !Number.isSafeInteger(b.tick + commandCount)
  )
    throw Error('incomplete replay baseline or unsafe command range')
  const prior = b.seats[0].lastSeq
  if (
    !Number.isSafeInteger(prior) ||
    prior < 0 ||
    !Number.isSafeInteger(prior + commandCount) ||
    new Set(b.seats.map((s) => s.playerId)).size !== 12 ||
    b.seats.some(
      (s, i) =>
        s.seat !== i + 1 ||
        !Number.isSafeInteger(s.playerId) ||
        s.playerId < 1 ||
        s.lastSeq !== prior ||
        s.queued !== 0,
    )
  )
    throw Error('missing, unequal or nonempty replay seat baselines, or unsafe sequence range')
  return prior
}

/** In-memory test recorder only. It receives copies; it never controls an engine or a clock. */
export class ReplayEvidenceRecorder {
  readonly rows: ReplayEvidenceRow[] = []
  private readonly pending = new Map<number, Map<number, Cmd>>()
  private tick: number | null = null
  private consumed = new Set<number>()
  private seen = new Map<number, number>()
  private lastConsumed = new Map<number, number>()
  private initial: ReplayBaseline | null = null
  terminal: {
    tick: number
    winner: 'T' | 'CT' | 'draw'
    unconsumed: { playerId: number; sequences: number[] }[]
  } | null = null
  private readonly issues: string[] = []

  constructor(private readonly commandCount: number) {}

  get currentTick(): number | null {
    return this.tick
  }

  get commandCapTick(): number | null {
    return this.initial ? this.initial.tick + this.commandCount : null
  }

  get outstanding() {
    return (this.initial?.seats ?? []).map(({ playerId }) => ({
      playerId,
      sequences: [...(this.pending.get(playerId)?.keys() ?? [])],
    }))
  }

  get problems(): readonly string[] {
    return this.issues
  }
  get started(): boolean {
    return this.initial !== null && this.issues.length === 0
  }

  record = (source: ReplayEvidenceRow) => {
    const row = structuredClone(source)
    this.rows.push(row)
    if (this.terminal) {
      this.issues.push('evidence after first terminal')
      return
    }
    if (row.kind === 'baseline') {
      if (this.initial) {
        this.issues.push('duplicate baseline')
        return
      }
      try {
        commonReplaySequence(row.value, this.commandCount)
        this.initial = row.value
        this.tick = row.value.tick
      } catch (e) {
        this.issues.push(String(e))
      }
      return
    }
    if (!this.initial) {
      this.issues.push('command or step before valid baseline')
      return
    }
    if (row.kind === 'applied') return // Bound to the exact input separately by the adapter.
    if (row.kind === 'admission' || row.kind === 'consumption') {
      if (!this.initial.seats.some((s) => s.playerId === row.playerId)) {
        this.issues.push('unmapped seat')
        return
      }
      if (this.tick !== row.tick) this.issues.push('command recorded outside current tick')
      const pending = this.pending.get(row.playerId) ?? new Map<number, Cmd>()
      this.pending.set(row.playerId, pending)
      if (row.kind === 'admission') {
        const base = this.initial.seats.find((s) => s.playerId === row.playerId)?.lastSeq ?? -1
        const high = this.seen.get(row.playerId) ?? base
        if (
          !row.accepted ||
          row.command.seq !== high + 1 ||
          row.command.seq > base + this.commandCount
        )
          this.issues.push('rejected, duplicate or out-of-range admission')
        if (row.accepted) {
          this.seen.set(row.playerId, row.command.seq)
          pending.set(row.command.seq, row.command)
        }
      } else {
        if (this.consumed.has(row.playerId))
          this.issues.push('multiple commands consumed in one tick')
        this.consumed.add(row.playerId)
        const prior =
          this.lastConsumed.get(row.playerId) ??
          this.initial.seats.find((s) => s.playerId === row.playerId)?.lastSeq
        if (!row.command || prior === undefined || row.command.seq !== prior + 1)
          this.issues.push('non-contiguous consumed sequence')
        if (row.command) this.lastConsumed.set(row.playerId, row.command.seq)
        const expected = row.command && pending.get(row.command.seq)
        if (
          row.mode !== 'fresh' ||
          !row.command ||
          !expected ||
          JSON.stringify(expected) !== JSON.stringify(row.command)
        )
          this.issues.push('fallback, idle or payload without matching admission')
        if (row.command) pending.delete(row.command.seq)
        if (row.droppedSeqs.length) {
          this.issues.push('catch-up dropped or merged commands')
          for (const seq of row.droppedSeqs) pending.delete(seq)
        }
      }
      return
    }
    if (row.fromTick !== this.tick || row.toTick !== row.fromTick + 1 || this.consumed.size !== 12)
      this.issues.push('step without exact tick progression and twelve consumed seat rows')
    this.tick = row.toTick
    this.consumed.clear()
    const result = row.events.find((e) => e.t === 'roundEnd')
    if (result?.t === 'roundEnd')
      this.terminal = {
        tick: row.toTick,
        winner: result.winner,
        unconsumed: this.outstanding,
      }
  }
}
