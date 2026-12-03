// Scope overlay + sound hooks (Karim ruling Dec 3, row 1.62). The reference scope look is closed
// client art, so the overlay (black surround, fine crosshair lines) and the zoom sample are [U]
// recorded interpretations; the zoom FOV levels are rig-VERIFIED (row 1.83) and the sensitivity
// formula is [R] (row 1.63, look.ts).
import type { SoundId } from './sfx'

/** One placeholder zoom sound on any scope-level change (in, deeper, or out). */
export function scopeSounds(prev: number, cur: number): SoundId[] {
  return prev !== cur ? ['scope'] : []
}
