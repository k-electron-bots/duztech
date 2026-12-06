import { describe, expect, it } from 'vitest'
import { decideOverlay } from '../src/overlay-decision'

// Sims-lane headless detector contract (Dec 6): the per-frame crosshair/scope-overlay/scoped-level
// decision, pinned against the gates the live client uses (main.ts #scope/#cross display writes).
// Mutations this file is known to go red under (demonstrated locally, not committed):
//  - dropping the alive gate from scopedLevel (dead-scoped case flips to visible)
//  - crosshairVisible without the NO_CROSSHAIR set (unscoped AWP draws a crosshair)
//  - scopeOverlayVisible = level >= 0 (always true: overlay over everything)
//  - crosshairVisible missing the scoped gate (crosshair over the scope overlay)

describe('decideOverlay (headless per-frame overlay decision)', () => {
  it('living, unscoped, crosshair weapon: crosshair only', () => {
    expect(decideOverlay({ alive: true, scoped: 0, weapon: 'usp' })).toEqual({
      crosshairVisible: true,
      scopeOverlayVisible: false,
      scopedLevel: 0,
    })
  })

  it('living, scoped level 1: scope overlay only, crosshair replaced', () => {
    expect(decideOverlay({ alive: true, scoped: 1, weapon: 'awp' })).toEqual({
      crosshairVisible: false,
      scopeOverlayVisible: true,
      scopedLevel: 1,
    })
  })

  it('living, scoped level 2 (deeper zoom): overlay stays, level reported', () => {
    expect(decideOverlay({ alive: true, scoped: 2, weapon: 'awp' })).toEqual({
      crosshairVisible: false,
      scopeOverlayVisible: true,
      scopedLevel: 2,
    })
  })

  it('living, UNSCOPED AWP: no crosshair at all (ammo.cpp:1624-1631 early return)', () => {
    expect(decideOverlay({ alive: true, scoped: 0, weapon: 'awp' })).toEqual({
      crosshairVisible: false,
      scopeOverlayVisible: false,
      scopedLevel: 0,
    })
  })

  it('a scoped crosshair weapon still loses the crosshair (the overlay replaces it)', () => {
    // No in-map crosshair weapon scopes today; the detector may still feed this state, and it is
    // the only case that pins the scoped gate independently of the NO_CROSSHAIR set.
    expect(decideOverlay({ alive: true, scoped: 1, weapon: 'usp' })).toEqual({
      crosshairVisible: false,
      scopeOverlayVisible: true,
      scopedLevel: 1,
    })
  })

  it('dead while scoped: neither overlay, level 0 (observer draws neither)', () => {
    expect(decideOverlay({ alive: false, scoped: 2, weapon: 'awp' })).toEqual({
      crosshairVisible: false,
      scopeOverlayVisible: false,
      scopedLevel: 0,
    })
  })

  it('no local player (pre-snapshot / not in the room): all clear', () => {
    expect(decideOverlay(undefined)).toEqual({
      crosshairVisible: false,
      scopeOverlayVisible: false,
      scopedLevel: 0,
    })
  })
})

it('a corrupt negative scoped level hides both overlays and reports the level', () => {
  // Defensive pin: an out-of-domain snapshot value must not show either overlay
  // (level > 0 gates the scope overlay; !scoped gates the crosshair).
  expect(decideOverlay({ alive: true, scoped: -1, weapon: 'awp' })).toEqual({
    crosshairVisible: false,
    scopeOverlayVisible: false,
    scopedLevel: -1,
  })
})
