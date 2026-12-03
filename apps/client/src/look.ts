// Mouse-look math shared by the pointer-lock handler and the __duz test hook,
// so scripted playthroughs and real mice follow identical rules.

// Reference engine m_yaw/m_pitch 0.022 x sensitivity (UNVERIFIED default feel).
export const MOUSE_SENS_BASE = 0.022
export const MOUSE_SENS_MULT = 2.2
export const PITCH_CLAMP = 89

export function applyMouseLook(
  yaw: number,
  pitch: number,
  movementX: number,
  movementY: number,
  zoom = 1,
): { yaw: number; pitch: number } {
  const sens = MOUSE_SENS_BASE * MOUSE_SENS_MULT * zoom
  return {
    yaw: yaw - movementX * sens,
    pitch: Math.max(-PITCH_CLAMP, Math.min(PITCH_CLAMP, pitch + movementY * sens)),
  }
}
