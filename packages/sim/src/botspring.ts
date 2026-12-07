/**
 * CCSBot::UpdateLookAngles (cs_bot_vision.cpp:57-218) [R]: the view chases m_lookYaw / m_lookPitch through an angular spring.
 * Stiffer while attacking (:71-76: stiffness 300, damping 30), softer otherwise (:78-83: 200, 25); max accel 3000 deg/s^2 (:75, :82).
 * Yaw (:149-176): snap to the target inside 1 deg (velocity zeroed), else accel = stiffness*diff - damping*vel, clamped to
 * +-maxAccel, then vel += dt*accel and angle += dt*vel (the NEW velocity). Pitch (:196-216) has the snap disabled (`false &&`) and
 * doubles the stiffness; v_angle.x is clamped to +-89 (:219-222). `dt` is the bot command interval in seconds; the sim passes its
 * 0.01 s tick [U] (the source interval is 1/30 s at the rig's bot frame rate, not re-measured here).
 * Constants are the source's, not tuned.
 */
export interface LookSpring {
  yawVel: number
  pitchVel: number
}
export const newLookSpring = (): LookSpring => ({ yawVel: 0, pitchVel: 0 })
export const SPRING_ATTACK = { stiffness: 300, damping: 30, maxAccel: 3000 }
export const SPRING_IDLE = { stiffness: 200, damping: 25, maxAccel: 3000 }
export const SPRING_SNAP_DEG = 1
const norm = (a: number): number => ((((a + 180) % 360) + 360) % 360) - 180
const clamp = (v: number, lim: number): number => Math.max(-lim, Math.min(lim, v))

/** One UpdateLookAngles step; returns the new yaw and pitch (degrees, pitch positive down as the sim stores it). */
export function lookSpringStep(
  s: LookSpring,
  yaw: number,
  pitch: number,
  wantYaw: number,
  wantPitch: number,
  attacking: boolean,
  dt: number,
): { yaw: number; pitch: number } {
  const k = attacking ? SPRING_ATTACK : SPRING_IDLE
  const dy = norm(wantYaw - yaw)
  let ny = yaw
  if (dy < SPRING_SNAP_DEG && dy > -SPRING_SNAP_DEG) {
    s.yawVel = 0
    ny = wantYaw
  } else {
    s.yawVel += dt * clamp(k.stiffness * dy - k.damping * s.yawVel, k.maxAccel)
    ny = yaw + dt * s.yawVel
  }
  const dp = norm(wantPitch - pitch)
  s.pitchVel += dt * clamp(2 * k.stiffness * dp - k.damping * s.pitchVel, k.maxAccel)
  const np = Math.max(-89, Math.min(89, pitch + dt * s.pitchVel))
  return { yaw: ny, pitch: np }
}
