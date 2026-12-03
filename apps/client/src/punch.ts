// Client-side view punch: presents the sim's punch state on the rendered camera.
// The sim (packages/sim/src/gun.ts) owns the values and the recorded evidence; this file
// only maps them to the camera and recovers them between snapshots.

import { DT } from '@duztech/sim'
import { PITCH_CLAMP } from './look'

export interface ViewPunch {
  pitch: number // degrees, positive = view kicked up (sim GunState.punchPitch)
  yaw: number // degrees (sim GunState.punchYaw)
  roll?: number // degrees, camera roll from a landing (sim GunState.punchRoll); absent = 0
}

/**
 * Same rule the sim runs every tick (reference PM_DropPunchAngle, VERIFIED on the USP replay):
 * len -= (10 + len * 0.5) * frametime, clamped at 0. Stepped at the sim tick so the client
 * recovery between snapshots follows the sim's own curve; the remainder is a partial step.
 */
export function decayViewPunch(p: ViewPunch, seconds: number): ViewPunch {
  let { pitch, yaw } = p
  let roll = p.roll
  let left = Math.max(0, seconds)
  while (left > 1e-9) {
    const step = Math.min(DT, left)
    left -= step
    const len = Math.hypot(pitch, yaw, roll ?? 0)
    if (len === 0) break
    const k = Math.max(0, len - (10 + len * 0.5) * step) / len
    pitch *= k
    yaw *= k
    if (roll !== undefined) roll *= k
  }
  return roll === undefined ? { pitch, yaw } : { pitch, yaw, roll }
}

/**
 * Camera angles with the punch applied. Uses the same mapping the sim applies to the fire
 * direction (gun.ts: pitch - punchPitch, yaw + punchYaw), so the view points where shots go.
 * Pitch convention: positive looks down.
 */
export function applyViewPunch(
  yaw: number,
  pitch: number,
  p: ViewPunch,
): { yaw: number; pitch: number } {
  return {
    yaw: yaw + p.yaw,
    pitch: Math.max(-PITCH_CLAMP, Math.min(PITCH_CLAMP, pitch - p.pitch)),
  }
}
