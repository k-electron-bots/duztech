import { flashFor } from './shot-fx'

// Row 1.128 [U]: the reference client lights nearby geometry for a moment on each shot. Closed
// client, so the look is an interpretation: one warm point light, linear fade over 100 ms, radius
// from the server flash intensity (BRIGHT 512 / NORMAL 256 / DIM 128 world units). A silenced gun
// has none. The light itself and the silenced rule are interpretations, not source verified. Cost: ONE pooled light that always exists (intensity 0 when idle), so the shader light
// count never changes and no material recompiles; no shadow casting.
export const MUZZLE_LIGHT_MS = 100
/** Reach = server flash intensity x this (512 -> 192 units for the brightest gun). [U] */
export const MUZZLE_LIGHT_REACH = 0.375
export const MUZZLE_LIGHT_COLOR = 0xffb060
/** decay 1 (linear fall-off) with a reach window: decay 0 was a flat wash over the whole radius (live screenshot 12-04). */
export const MUZZLE_LIGHT_DECAY = 1
/** First-person muzzle offset in front of the camera (world units). */
export const MUZZLE_HOLD_DISTANCE = 24
/** [U] Lowered from 120 (live check 12-04: close surfaces saturated; at 24 units 120 gave irradiance 5). */
export const MUZZLE_LIGHT_PEAK = 60

export interface MuzzleLightState {
  /** 0 when idle. */
  intensity: number
  /** Light reach in world units. */
  distance: number
}

export class MuzzleLight {
  private pos: [number, number, number] = [0, 0, 0]
  private start = Number.NEGATIVE_INFINITY
  private radius = 0

  /** A shot: the newest shot owns the light (one pooled light). Silenced and knife shots do nothing. */
  onShot(nowMs: number, weaponId: string, silenced: boolean, pos: [number, number, number]): void {
    const f = flashFor(weaponId, silenced)
    if (!f) return
    this.start = nowMs
    this.radius = f.intensity * MUZZLE_LIGHT_REACH
    this.pos = pos
  }

  position(): [number, number, number] {
    return this.pos
  }

  state(nowMs: number): MuzzleLightState {
    const age = nowMs - this.start
    if (age < 0 || age >= MUZZLE_LIGHT_MS) return { intensity: 0, distance: this.radius }
    return { intensity: MUZZLE_LIGHT_PEAK * (1 - age / MUZZLE_LIGHT_MS), distance: this.radius }
  }
}
