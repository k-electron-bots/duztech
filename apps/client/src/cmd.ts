import type { Cmd } from '@duztech/protocol'
import type { SampledInput } from './input'

/**
 * Neutral keepalive cmd for the dead and lobby states (row E34, judge ruling 2026-12-05):
 * zero movement, no buttons, current view angles, seq'd like any cmd. The reference streams
 * usercmds in all client states; the server drops a seat after 30 s without cmds, so a healthy
 * client must keep talking. A hidden tab stops rAF, so no keepalives flow and the seat drops
 * (the ratified hidden-tab default). Keepalives never enter the prediction pending list.
 */
export function keepaliveCmd(ctx: { seq: number; yaw: number; pitch: number }): Cmd {
  return {
    seq: ctx.seq,
    forward: 0,
    side: 0,
    jump: false,
    duck: false,
    walk: false,
    yaw: ctx.yaw,
    pitch: ctx.pitch,
    seed: 0,
    fire: false,
    firePresses: 0,
    reload: false,
    scope: false,
    drop: false,
    suicide: false,
    flashlight: false,
    slot: 0,
    lastinv: false,
    viewTick: 0,
  }
}

/** Builds the wire cmd for one sim tick from the sampled input. Every sampled field must reach the cmd. */
export function buildCmd(
  inp: SampledInput,
  ctx: { seq: number; yaw: number; pitch: number; seed: number; viewTick: number },
): Cmd {
  return {
    seq: ctx.seq,
    forward: inp.forward,
    side: inp.side,
    up: inp.up,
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
