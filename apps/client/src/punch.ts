// Client-side view punch: presents the sim's punch state on the rendered camera.
// The sim (packages/sim/src/gun.ts) owns the values and the recorded evidence; this file
// only maps them to the camera and recovers them between snapshots.

import { DT, forwardOf, type Vec3 } from '@duztech/sim'
import { PITCH_CLAMP } from './look'
import { strafeRollDegrees } from './viewroll'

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

/** The punch the snapshot carries for the local player, as the renderer's decay input (pitch, yaw and roll all wired). */
export function punchFromSnap(me: {
  punchPitch: number
  punchYaw: number
  punchRoll: number
}): ViewPunch {
  return { pitch: me.punchPitch, yaw: me.punchYaw, roll: me.punchRoll }
}

/**
 * Radians to rotate the camera about its view axis (three.js `rotateZ`) for a landing roll. Magnitude is VERIFIED
 * (fallVelocity x 0.013 degrees). The SIGN (which way it leans) is [R]: unverified, the rig gives no direction.
 */
export function cameraRollRadians(p: ViewPunch): number {
  return -((p.roll ?? 0) * Math.PI) / 180
}

/** Apply the landing roll to a camera after it has been aimed (lookAt resets roll, so this must come last). */
export function applyCameraRoll(camera: { rotateZ(rad: number): unknown }, p: ViewPunch): void {
  camera.rotateZ(cameraRollRadians(p))
}

export interface PunchCamera {
  position: { x: number; y: number; z: number }
  lookAt(x: number, y: number, z: number): unknown
  rotateZ(rad: number): unknown
}

/**
 * The whole per-frame punch step for a living player, called by main.ts: decay the snapshot punch, aim the
 * camera at (yaw, pitch) plus the pitch/yaw kick, then roll about the view axis LAST (lookAt resets roll).
 * Returns the decayed punch for the debug state.
 */
export function updateViewCamera(
  camera: PunchCamera,
  me: { punchPitch: number; punchYaw: number; punchRoll: number },
  yaw: number,
  pitch: number,
  seconds: number,
  /** Predicted velocity for the strafe roll (row 1.162); omitted = no strafe roll. */
  vel?: Vec3,
): ViewPunch {
  const vp = decayViewPunch(punchFromSnap(me), seconds)
  const view = applyViewPunch(yaw, pitch, vp)
  const f = forwardOf(view.yaw, view.pitch)
  camera.lookAt(camera.position.x + f[0], camera.position.y + f[1], camera.position.z + f[2])
  // Row 1.162: strafe roll adds to the landing roll (the source reads the punched view angles).
  const strafe = vel ? strafeRollDegrees(view.yaw, view.pitch, vel) : 0
  applyCameraRoll(camera, { ...vp, roll: (vp.roll ?? 0) + strafe })
  return vp
}
