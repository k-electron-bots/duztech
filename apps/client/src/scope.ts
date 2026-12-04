// Scope overlay + sound hooks (Karim ruling Dec 3, row 1.62). The reference scope look is closed
// client art, so the overlay (black surround, fine crosshair lines) and the zoom sample are [U]
// recorded interpretations; the zoom FOV levels are rig-VERIFIED (row 1.83) and the sensitivity
// formula is [R] (row 1.63, look.ts).
import type { SoundId } from './sfx'

/** One placeholder zoom sound on any scope-level change (in, deeper, or out). */
export function scopeSounds(prev: number, cur: number): SoundId[] {
  return prev !== cur ? ['scope'] : []
}

/** Scope level the HUD shows: the snapshot level for a living player, 0 when dead or gone. */
export function scopedLevel(me: { alive: boolean; scoped: number } | undefined): number {
  return me?.alive ? me.scoped : 0
}

/** A scoped-level change within this window after a local zoom-toggle input is the player's own. */
export const SCOPE_TOGGLE_WINDOW_MS = 400

export interface ScopeTrack {
  prev: number
  lastToggleAt: number
}

export function newScopeTrack(): ScopeTrack {
  return { prev: 0, lastToggleAt: -Infinity }
}

/** Record a local zoom-toggle input (right-click edge). */
export function scopeToggleInput(t: ScopeTrack, now: number): void {
  t.lastToggleAt = now
}

/** Room leave/rejoin: drop the carried level and any pending toggle so rejoining scoped is silent. */
export function scopeTrackReset(t: ScopeTrack): void {
  t.prev = 0
  t.lastToggleAt = -Infinity
}

/**
 * Advance the tracker with the latest HUD level. The placeholder zoom sound plays only when the
 * player's own toggle input caused the change: forced unscopes (shot, reload, weapon switch,
 * spawn, round reset) and death/spectate transitions stay silent. prev always moves forward.
 */
export function scopeTrackUpdate(t: ScopeTrack, level: number, now: number): SoundId[] {
  if (level === t.prev) return []
  const prev = t.prev
  t.prev = level
  return now - t.lastToggleAt <= SCOPE_TOGGLE_WINDOW_MS ? scopeSounds(prev, level) : []
}
