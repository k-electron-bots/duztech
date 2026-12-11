import type { parseClientMsg } from '@duztech/protocol'

export type Cmd = Extract<
  NonNullable<ReturnType<typeof parseClientMsg>>,
  { t: 'input' }
>['cmds'][number]

// Match the audited Room fresh-input projection, not the packet's transport representation.
export function expectedInput(c: Cmd) {
  return {
    cmd: {
      forward: c.forward,
      side: c.side,
      up: c.up,
      jump: c.jump,
      duck: c.duck,
      walk: c.walk,
      yaw: c.yaw,
      pitch: c.pitch,
      seed: c.seed,
    },
    fire: c.fire,
    firePresses: c.firePresses ?? 0,
    reload: c.reload,
    scope: c.scope,
    drop: c.drop,
    suicide: c.suicide,
    flashlight: c.flashlight,
    slot: c.slot,
    lastinv: c.lastinv,
    autoSwitch: c.autoSwitch,
    viewTick: c.viewTick,
    hold: false,
  }
}
