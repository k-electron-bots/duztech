import { rightOf, type Vec3 } from '@duztech/sim'

// Row 1.162: strafe view roll. Formula is [R] (PM_CalcRoll, pm_shared.cpp:2978-3002, applied x4 at 3059).
// rollangle and rollspeed are engine movevars cvars, not in the server dll. 0.65 / 200 are RECALLED stock
// defaults [U], not source-verified (the Xash3D reimplementation defaults rollangle to 0). Set ROLL_ANGLE to 0
// to switch the effect off.
export const ROLL_ANGLE = 0.65 // [U]
export const ROLL_SPEED = 200 // [U]
export const ROLL_VIEW_SCALE = 4 // [R] pm_shared.cpp:3059

/**
 * Camera roll in degrees from sideways motion: positive = leaning toward the player's right (same sign
 * convention as the landing roll in punch.ts). yaw is the view yaw including punch yaw. Roll never offsets aim.
 */
export function strafeRollDegrees(yaw: number, _pitch: number, vel: Vec3): number {
  const r = rightOf(yaw)
  const side = vel[0] * r[0] + vel[1] * r[1] + vel[2] * r[2]
  const mag = Math.abs(side)
  const value = mag < ROLL_SPEED ? (mag * ROLL_ANGLE) / ROLL_SPEED : ROLL_ANGLE
  return (side < 0 ? -value : value) * ROLL_VIEW_SCALE
}
