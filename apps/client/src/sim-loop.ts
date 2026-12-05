// The per-tick sim loop wiring of main.ts's simTicks, extracted so the frame-rate sweep tests
// (rows E2/E4/E5) pin the REAL code path instead of a hand-copied mirror: the 10 ms accumulator
// (guard MAX_TICKS_PER_FRAME per advance) and the sample -> wire cmd -> sim cmd mapping
// (InputSampler latch -> buildCmd -> toUser, incl. the fire/firePresses fields).
// The dt cap lives at the caller (frame() in main.ts) but the constant lives here as
// MAX_FRAME_DT, shared by both, so one advance call can never silently exceed
// MAX_TICKS_PER_FRAME and drop sim time without a test going red. That capped-credit behavior
// is the hidden-tab / long-stall behavior (row E31).
import type { Cmd } from '@duztech/protocol'
import type { UserCmd } from '@duztech/sim'
import { buildCmd } from './cmd'
import type { InputSampler, SampledInput } from './input'

export const TICK = 1 / 100
export const MAX_TICKS_PER_FRAME = 12
/** Caller-side dt cap applied by frame() in main.ts: one frame credits at most 0.1 s (10 ticks) of sim time. */
export const MAX_FRAME_DT = 0.1

export class TickAccumulator {
  private acc = 0

  /** Advance by dt seconds, running `tick` once per 10 ms sim tick, at most MAX_TICKS_PER_FRAME times. Returns the number of ticks run. */
  advance(dt: number, tick: () => void): number {
    this.acc += dt
    let guard = 0
    let ran = 0
    while (this.acc >= TICK && guard++ < MAX_TICKS_PER_FRAME) {
      this.acc -= TICK
      tick()
      ran++
    }
    return ran
  }
}

/** Fields main.ts supplies per tick (seq/yaw/pitch/seed/viewTick). */
export interface TickCtx {
  seq: number
  yaw: number
  pitch: number
  seed: number
  viewTick: number
}

/** main.ts toUser: the movement-relevant subset of a wire Cmd. */
export function toUser(c: Cmd): UserCmd {
  return {
    forward: c.forward,
    side: c.side,
    up: c.up,
    jump: c.jump,
    duck: c.duck,
    walk: c.walk,
    yaw: c.yaw,
    pitch: c.pitch,
    seed: c.seed,
  }
}

/** One sim tick of the real client input path: latch-sample, build the wire cmd, map to the sim cmd. */
export function sampleTickCmd(
  input: InputSampler,
  ctx: TickCtx,
): { inp: SampledInput; cmd: Cmd; user: UserCmd } {
  const inp = input.sample()
  const cmd = buildCmd(inp, ctx)
  return { inp, cmd, user: toUser(cmd) }
}

/**
 * Edge-latch policy across death and respawn (row E2 follow-up, judge ruling 2026-12-04). The
 * apply-forward frame snapshot accumulates latches until a tick consumes them, but no ticks run
 * while the player is dead - so without this gate an edge press captured before or during death
 * would fire once on the first post-respawn tick: a shot the player never fired (noise, position
 * giveaway) or a phantom jump. The reference has no accumulate-until-consumed latch: while dead,
 * observer.cpp HandleButtons consumes IN_JUMP, IN_ATTACK and IN_ATTACK2 as spectator controls,
 * reload/slot presses reach no weapon code at all (weapon code never runs for a dead player), and
 * on respawn only currently-held buttons count [R]. Call once per simTicks with the player's alive
 * state BEFORE advancing: while dead the frame snapshot's edge latches are consumed without
 * effect, and the first alive frame after a dead stretch does the same for presses made during the
 * final dead window. Continuously HELD state is not latched and is untouched: a player holding a
 * movement key, duck or fire at the respawn tick acts on it, also the reference behavior. main.ts
 * owns the dead-view ordering (the observer sample reads the LIVE sampler first, exactly as the
 * old loop); this gate owns the frame snapshot.
 */
export class FireLatchGate {
  private wasDead = false

  /** Returns whether the player is alive this frame (ticks may run). */
  onFrame(input: InputSampler, alive: boolean): boolean {
    if (!alive) {
      input.consumeEdges()
      this.wasDead = true
      return false
    }
    if (this.wasDead) {
      this.wasDead = false
      input.consumeEdges()
    }
    return true
  }
}
