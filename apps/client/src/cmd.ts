import type { Cmd } from '@duztech/protocol'
import type { SampledInput } from './input'

/** Builds the wire cmd for one sim tick from the sampled input. Every sampled field must reach the cmd. */
export function buildCmd(
  inp: SampledInput,
  ctx: { seq: number; yaw: number; pitch: number; seed: number; viewTick: number },
): Cmd {
  return {
    seq: ctx.seq,
    forward: inp.forward,
    side: inp.side,
    jump: inp.jump,
    duck: inp.duck,
    walk: inp.walk,
    yaw: ctx.yaw,
    pitch: ctx.pitch,
    seed: ctx.seed,
    fire: inp.fire,
    firePresses: inp.firePresses,
    reload: inp.reload,
    scope: inp.scope,
    drop: inp.drop,
    suicide: inp.suicide,
    flashlight: inp.flashlight,
    slot: inp.slot,
    lastinv: inp.lastinv,
    autoSwitch: inp.autoSwitch,
    viewTick: ctx.viewTick,
  }
}
