// Mouse-look math shared by the pointer-lock handler and the __duz test hook,
// so scripted playthroughs and real mice follow identical rules.

// Reference engine m_yaw/m_pitch 0.022 x sensitivity (UNVERIFIED default feel).
export const MOUSE_SENS_BASE = 0.022
export const MOUSE_SENS_MULT = 2.2
export const PITCH_CLAMP = 89

/** Default (unzoomed) field of view. */
export const DEFAULT_FOV = 90
/** zoom_sensitivity_ratio default, public client SDK hud.cpp. [R], row 1.63. */
export const ZOOM_SENSITIVITY_RATIO = 1.2

/** FOV for a snapshot zoom level (0 = unscoped, else 1-based index into the weapon's scope list). */
export function scopedFov(scope: number[] | undefined, level: number): number {
  if (!scope || level < 1) return DEFAULT_FOV
  return scope[level - 1] ?? DEFAULT_FOV
}

/**
 * Mouse-sensitivity multiplier at a given FOV: (fov / 90) x zoom_sensitivity_ratio when zoomed,
 * exactly 1 at the default FOV. [R] from the public client SDK (row 1.63), no rig oracle.
 */
export function zoomSensitivityMultiplier(fov: number): number {
  return fov === DEFAULT_FOV ? 1 : (fov / DEFAULT_FOV) * ZOOM_SENSITIVITY_RATIO
}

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
