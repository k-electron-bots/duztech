import { DEFAULT_SENSITIVITY } from './sensitivity'

// Mouse-look math shared by the pointer-lock handler and the __duz test hook,
// so scripted playthroughs and real mice follow identical rules.

// Stock look: degrees per mouse count = m_yaw (or m_pitch) x sensitivity. [R] row 1.176.
// m_yaw/m_pitch default 0.022 (cs16-client cl_dll/input.cpp:984-985); sensitivity cvar default 3.
// Raw input, no acceleration, no smoothing (engine m_rawinput on, no m_filter/accel in the client).
export const M_YAW = 0.022
export const M_PITCH = 0.022
export { DEFAULT_SENSITIVITY }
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
  sensitivity: number = DEFAULT_SENSITIVITY,
): { yaw: number; pitch: number } {
  const k = sensitivity * zoom
  return {
    yaw: yaw - movementX * M_YAW * k,
    pitch: Math.max(-PITCH_CLAMP, Math.min(PITCH_CLAMP, pitch + movementY * M_PITCH * k)),
  }
}

/** Stock arrow / page-key look speeds, degrees per second (cl_yawspeed 210, cl_pitchspeed 225) and the
 * +speed angle scale (cl_anglespeedkey 0.67). [R] default key config of the stock client (keyboard audit 12-05, no ledger row yet). */
export const CL_YAWSPEED = 210
export const CL_PITCHSPEED = 225
export const CL_ANGLESPEEDKEY = 0.67

/**
 * Keyboard look: LEFTARROW +left / RIGHTARROW +right turn at cl_yawspeed, PGUP +lookup / PGDN +lookdown
 * pitch at cl_pitchspeed, both scaled by cl_anglespeedkey while +speed (Shift) is held. With ALT
 * (+strafe) held the arrows strafe instead of turning (see InputSampler), so they do not turn here.
 * END is force_centerview (pitch to 0).
 */
export function keyLook(
  yaw: number,
  pitch: number,
  held: ReadonlySet<string>,
  dt: number,
): { yaw: number; pitch: number } {
  const scale = held.has('ShiftLeft') || held.has('ShiftRight') ? CL_ANGLESPEEDKEY : 1
  const strafe = held.has('AltLeft') || held.has('AltRight')
  let y = yaw
  let p = pitch
  if (!strafe) {
    if (held.has('ArrowLeft')) y += CL_YAWSPEED * scale * dt
    if (held.has('ArrowRight')) y -= CL_YAWSPEED * scale * dt
  }
  if (held.has('PageUp')) p -= CL_PITCHSPEED * scale * dt
  if (held.has('PageDown')) p += CL_PITCHSPEED * scale * dt
  if (held.has('End')) p = 0
  return { yaw: y, pitch: Math.max(-PITCH_CLAMP, Math.min(PITCH_CLAMP, p)) }
}
