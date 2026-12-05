// Row E21/E22: main.ts's reconcile() extracted UNCHANGED so the prediction harness exercises the
// REAL reconciliation path (drop acked, replay pending from the snapshot state, measure the
// correction, snap/smooth blend), never a hand-copied mirror. main.ts owns the diagnostics and
// the look-yaw reset via the callbacks.
import type { Cmd, ServerMsg } from '@duztech/protocol'
import { newPlayerMove, type Bsp, type PlayerMove } from '@duztech/sim'
import { toUser } from './sim-loop'
import { predictStep } from './solid-others'

export type SnapMsg = Extract<ServerMsg, { t: 'snap' }>

/** Client prediction state the reconciliation mutates. */
export interface PredState {
  pred: PlayerMove
  predInit: boolean
  pending: Cmd[]
}

export interface ReconcileCtx {
  bsp: Bsp
  myId: number
  /** lastSnap?.players: the solid-others source (snapshot positions, not interpolated). */
  players: SnapMsg['players'] | undefined
  maxSpeedFor: (weapon: string) => number
  /** First snapshot after spawn/death resets the look yaw in main.ts. */
  onFirstSnap?: (yaw: number) => void
  /** main.ts diag counters: err, snap/smooth/ok classification, unacked backlog length, and the
   * per-axis components of the replayed-vs-predicted difference (E22 diagnostics). */
  onCorrection?: (
    err: number,
    kind: 'snap' | 'smooth' | 'ok',
    pending: number,
    dxyz?: [number, number, number],
  ) => void
}

export function reconcileSnap(s: PredState, m: SnapMsg, ctx: ReconcileCtx): void {
  const me = m.players.find((p) => p.id === ctx.myId)
  if (!me) return
  if (!me.alive) {
    s.predInit = false
    s.pending.length = 0
    return
  }
  if (!s.predInit) {
    s.pred = newPlayerMove([...me.pos] as [number, number, number], me.yaw)
    s.pred.vel = [...me.vel] as [number, number, number]
    s.pred.ducked = me.ducked
    s.pred.ducking = me.ducked
    s.pred.duckTime = 0
    ctx.onFirstSnap?.(me.yaw)
    s.predInit = true
    s.pending.length = 0
    return
  }
  while (s.pending.length && (s.pending[0] as Cmd).seq <= m.ack) s.pending.shift()
  const p: PlayerMove = {
    pos: [...me.pos] as [number, number, number],
    vel: [...me.vel] as [number, number, number],
    yaw: me.yaw,
    pitch: me.pitch,
    // Exact restart from the server's transition state at the acked cmd (E21/E22 fix): ducking,
    // duckTime, duckRise, onGround, jumpHeld and jumpSlow all come from the snapshot. Restarting
    // them from the predictor's CURRENT values instead replayed jumps with the slowdown timer
    // already running (25% lower jumps + ground slowdown -> up to 39 u phantom corrections) and
    // restarted duck transitions mid-flight (+-18 u vertical bounce).
    onGround: me.onGround,
    ducked: me.ducked,
    ducking: me.ducking,
    duckTime: me.duckTime,
    duckRise: me.duckRise,
    jumpHeld: me.jumpHeld,
    jumpSlow: me.jumpSlow,
    // Recomputed by checkWater inside the first replayed step; carried for continuity like duckTime.
    waterLevel: s.pred.waterLevel,
    waterJump: s.pred.waterJump,
    waterJumpDir: [...s.pred.waterJumpDir] as [number, number, number],
    // Matches the server's end-of-step value while airborne. Fall damage is server-only; the `fall` event has no client handling yet.
    fallVelocity: Math.max(0, -me.vel[2]),
    landed: 0,
    // Tagging (row 1.130) is not yet carried in the client snapshot: prediction assumes an
    // unslowed player and the server correction absorbs the difference. Follow-up: sync velMod.
    velMod: 1,
  }
  // Weapon switches are predicted locally (judge 2026-12-05 [R]: the reference's SelectItem
  // calls Deploy + ResetMaxSpeed in the same call, so the new weapon's speed applies the tick the
  // switch is processed - player.cpp:6397-6401, 8106-8138): the replay applies each pending
  // switch cmd's speed from that cmd on, exactly like the server (game.ts). Empty slots are
  // rejected on both sides (the server's p.guns[...] check; the inv lookup here).
  let w = me.weapon
  for (const c of s.pending) {
    if (c.slot >= 1 && c.slot <= 3) {
      const cw = me.inv?.[(c.slot - 1) as 0 | 1 | 2]
      if (cw) w = cw
    }
    predictStep(ctx.bsp, p, toUser(c), ctx.maxSpeedFor(w), ctx.players, ctx.myId)
  }
  const err = Math.hypot(
    p.pos[0] - s.pred.pos[0],
    p.pos[1] - s.pred.pos[1],
    p.pos[2] - s.pred.pos[2],
  )
  ctx.onCorrection?.(err, err > 64 ? 'snap' : err > 0.5 ? 'smooth' : 'ok', s.pending.length, [
    p.pos[0] - s.pred.pos[0],
    p.pos[1] - s.pred.pos[1],
    p.pos[2] - s.pred.pos[2],
  ])
  if (err > 64) s.pred = p
  else if (err > 0.5) {
    for (let i = 0; i < 3; i++)
      (s.pred.pos as number[])[i] += ((p.pos[i] as number) - (s.pred.pos[i] as number)) * 0.3
  }
}
