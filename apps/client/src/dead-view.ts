// Dead-player camera: death cam (mp_dying_time), then the observer modes (rows 1.89/1.15).
// This module is the real wiring main.ts drives; the observer state machine is observer.ts.
import { EYE_STAND, forwardOf } from '@duztech/sim'
import { DYING_TIME_S, type Observer, type ObserverInput } from './observer'

export type DeadViewKind = 'deathcam' | 'roam' | 'chase' | 'ineye'
export interface DeadView {
  kind: DeadViewKind
  /** Camera position. */
  pos: [number, number, number]
  /** Camera aim direction (unit-ish). */
  dir: [number, number, number]
  target: number | null
}

export interface DeadViewInput {
  nowMs: number
  dtSec: number
  deadAtMs: number
  deathPos: [number, number, number]
  input: ObserverInput
  players: { id: number; alive: boolean; team: 'T' | 'CT'; pos: [number, number, number] }[]
  myId: number
  /** Interpolated target pose for chase/in-eye: [x, y, z], yaw, pitch. */
  targetPose: (id: number) => { pos: [number, number, number]; yaw: number; pitch: number } | null
}

/** INTERPRETATION [U]: the roaming camera rides the observer origin plus a standing eye offset.
 * The original's spectator view offset is closed-client; 53 (EYE_STAND) keeps the view where
 * the eyes were at death instead of inside the floor. */
export const OBS_EYE = EYE_STAND

export function updateDeadView(
  o: Observer,
  on: boolean,
  a: DeadViewInput,
): { view: DeadView; on: boolean } {
  const sinceDeath = (a.nowMs - a.deadAtMs) / 1000
  if (sinceDeath < DYING_TIME_S) {
    return {
      view: {
        kind: 'deathcam',
        pos: [a.deathPos[0] - 40, a.deathPos[1], a.deathPos[2] + 120],
        dir: [40 / Math.hypot(40, 90), 0, -90 / Math.hypot(40, 90)],
        target: null,
      },
      on: false,
    }
  }
  if (!on) {
    on = true
    // Buttons already down at death (mid-spray, bunny hop) give no press edge.
    o.start(a.nowMs / 1000, a.deathPos, {
      jump: a.input.jump,
      attack: a.input.attack,
      attack2: a.input.attack2,
    })
  }
  // Pitch passes through unchanged: the client convention is negative = up, same as observer.ts.
  o.think(a.nowMs / 1000, a.dtSec, a.input, a.players, a.myId)
  if (o.mode === 'roam' || o.target === null) {
    const dir = forwardOf(a.input.yaw, a.input.pitch)
    return {
      view: { kind: 'roam', pos: [o.pos[0], o.pos[1], o.pos[2] + OBS_EYE], dir, target: o.target },
      on,
    }
  }
  const pose = a.targetPose(o.target)
  if (!pose) {
    const dir = forwardOf(a.input.yaw, a.input.pitch)
    return {
      view: { kind: 'roam', pos: [o.pos[0], o.pos[1], o.pos[2] + OBS_EYE], dir, target: o.target },
      on,
    }
  }
  if (o.mode === 'ineye') {
    const dir = forwardOf(pose.yaw, pose.pitch)
    return {
      view: {
        kind: 'ineye',
        pos: [pose.pos[0], pose.pos[1], pose.pos[2] + EYE_STAND],
        dir,
        target: o.target,
      },
      on,
    }
  }
  // Chase cam [U]: behind and above the followed player, looking at them.
  const f = forwardOf(pose.yaw, 0)
  const pos: [number, number, number] = [
    pose.pos[0] - f[0] * 110,
    pose.pos[1] - f[1] * 110,
    pose.pos[2] + 70,
  ]
  const dir: [number, number, number] = [
    pose.pos[0] - pos[0],
    pose.pos[1] - pos[1],
    pose.pos[2] + 40 - pos[2],
  ]
  return { view: { kind: 'chase', pos, dir, target: o.target }, on }
}
