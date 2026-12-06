// Headless per-frame overlay decision (sims-lane request, Dec 6): the exact visible/hidden
// calls main.ts makes for the normal crosshair and the scope overlay, as one pure function over
// the same snapshot-player state (no DOM). The sim-vs-sim scope-no-overlay detector drives this
// with per-frame state and compares against the live client; main.ts calls it too, so the two
// can never drift. The decisions themselves live in crosshair.ts (crosshairVisible, ported from
// cl_dll/ammo.cpp DrawCrosshair's gates) and scope.ts (scopedLevel, alive-gated); this module is
// the composition main.ts applies at the #scope/#cross display writes.

import { crosshairVisible } from './crosshair'
import { scopedLevel } from './scope'

/** The snapshot-player fields the overlay decisions read (a subset of the wire player shape). */
export interface OverlayMe {
  alive: boolean
  scoped: number
  weapon: string
}

export interface OverlayDecision {
  /** The legacy dynamic crosshair (#cross): living, unscoped, and the weapon draws one. */
  crosshairVisible: boolean
  /** The scope overlay (#scope, black surround + fine cross): scoped at any level, living. */
  scopeOverlayVisible: boolean
  /** The scope level the HUD acts on: the snapshot level for a living player, else 0. */
  scopedLevel: number
}

/**
 * Per-frame overlay decision for the local player. `me` is the local player's snapshot entry
 * (undefined while not in the room or before the first snapshot): the same value main.ts reads.
 * A dead player keeps no overlay state (scopedLevel 0 -> no overlay, no crosshair), matching the
 * reference: observer mode draws neither (ammo.cpp early return on !IsAlive).
 */
export function decideOverlay(me: OverlayMe | undefined): OverlayDecision {
  const level = scopedLevel(me)
  return {
    crosshairVisible: crosshairVisible(me),
    scopeOverlayVisible: level > 0,
    scopedLevel: level,
  }
}
