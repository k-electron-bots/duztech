import { weapon } from '@duztech/sim'

// Per-shot presentation: muzzle flash and viewmodel kick (issue #53). Presentation only, never feeds the sim.

/** [R] server flash intensity per weapon (BRIGHT 512, NORMAL 256, DIM 128). A silenced gun has none. */
const FLASH_INTENSITY: Record<string, number> = { m4a1: 512, usp: 128, glock18: 256, awp: 256 }
const DEFAULT_INTENSITY = 256

/** [U] flash lifetime in the closed client; 30-50 ms band, 40 used. */
export const MUZZLE_FLASH_MS = 40

export interface FlashSpec {
  intensity: number
  /** Sprite size in viewmodel units, proportional to intensity. [U] */
  size: number
}

export function flashFor(weaponId: string, silenced: boolean): FlashSpec | null {
  if (silenced || weaponId === 'knife') return null
  const intensity = FLASH_INTENSITY[weaponId] ?? DEFAULT_INTENSITY
  return { intensity, size: (intensity / 256) * 6 }
}

/** Kick duration: the weapon's fire cycle, capped at 300 ms, so it finishes before the next shot is allowed. */
export function kickDurationMs(weaponId: string): number {
  const w = weapon(weaponId)
  const ticks = w.cycleTicks ?? Math.max(1, Math.round((60 / w.rpm) * 100))
  return Math.min(ticks * 10, 300)
}

const KICK_BACK = 3 // viewmodel units toward the camera. [U]
const KICK_UP = 1.2 // [U]

/** Procedural kick: fast rise to the peak at 15% of the duration, then ease back to 0. */
export function kickOffset(sinceShotMs: number, durationMs: number): { back: number; up: number } {
  if (sinceShotMs < 0 || sinceShotMs >= durationMs) return { back: 0, up: 0 }
  const x = sinceShotMs / durationMs
  const k = x < 0.15 ? x / 0.15 : (1 - x) / 0.85
  const e = k * k * (3 - 2 * k)
  return { back: KICK_BACK * e, up: KICK_UP * e }
}
