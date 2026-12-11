import type { ReplayEvidenceRecorder } from './replay-evidence'

type Completion =
  | { kind: 'first-round-end'; evidence: NonNullable<ReplayEvidenceRecorder['terminal']> }
  | { kind: 'command-cap'; tick: number }

/** Offline controller seam. Its caller supplies a single-step function; it opens no sockets. */
export class ReplayStepController {
  private completion: Completion | null = null
  private failure: string | null = null
  private pendingSteps = 0
  private busy = false

  constructor(private readonly recorder: ReplayEvidenceRecorder) {}

  get result() {
    return this.completion
  }

  private assertOpen(): number {
    if (this.failure) throw Error(`replay aborted: ${this.failure}`)
    if (this.completion) throw Error(`replay stopped: ${this.completion.kind}`)
    if (this.busy) throw Error('reentrant replay callback')
    if (!this.recorder.started || this.recorder.problems.length || this.recorder.terminal)
      return this.abort('invalid recorder state before next operation')
    const tick = this.recorder.currentTick
    const cap = this.recorder.commandCapTick
    if (tick === null || cap === null || tick >= cap) return this.abort('invalid tick or cap')
    return tick
  }

  private abort(reason: string): never {
    this.failure = reason
    throw Error(`replay aborted: ${reason}`)
  }

  admitBatch(dispatch: () => void): void {
    const tick = this.assertOpen()
    const cap = this.recorder.commandCapTick as number
    if (this.pendingSteps || this.recorder.outstanding.some((s) => s.sequences.length))
      this.abort('prior batch not consumed')
    if (cap - tick < 5) this.abort('command cap must leave room for the complete batch')
    this.busy = true
    try {
      dispatch()
    } catch (error) {
      this.abort(String(error))
    } finally {
      this.busy = false
    }
    if (
      this.recorder.problems.length ||
      this.recorder.currentTick !== tick ||
      this.recorder.terminal ||
      this.recorder.outstanding.length !== 12 ||
      this.recorder.outstanding.some((s) => s.sequences.length !== 5)
    )
      this.abort('batch admission not attested for all twelve seats')
    this.pendingSteps = 5
  }

  stepOnce(step: () => void): Completion | null {
    const tick = this.assertOpen()
    if (!this.pendingSteps) this.abort('no admitted batch to step')
    this.busy = true
    try {
      step()
    } catch (error) {
      this.abort(String(error))
    } finally {
      this.busy = false
    }
    const end = this.recorder.currentTick
    const terminal = this.recorder.terminal
    if (this.recorder.problems.length || end !== tick + 1)
      this.abort('invalid single-step evidence')
    this.pendingSteps--
    if (this.recorder.outstanding.some((s) => s.sequences.length !== this.pendingSteps))
      this.abort('wrong number of admitted-but-unconsumed commands')
    if (terminal) this.completion = { kind: 'first-round-end', evidence: terminal }
    else if (end === this.recorder.commandCapTick) {
      if (this.pendingSteps) this.abort('cannot attest a cap with pending commands')
      this.completion = { kind: 'command-cap', tick: end }
    }
    return this.completion
  }
}
