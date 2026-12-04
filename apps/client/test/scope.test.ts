import { describe, expect, it } from 'vitest'
import { scopedFov, zoomSensitivityMultiplier } from '../src/look'
import {
  SCOPE_TOGGLE_WINDOW_MS,
  newScopeTrack,
  scopedLevel,
  scopeSounds,
  scopeToggleInput,
  scopeTrackReset,
  scopeTrackUpdate,
} from '../src/scope'
import { SOUND_SPECS } from '../src/sfx'

// Karim (Dec 3, 6:49 PM via main): the scoped reticle must be the reference scope - black
// borders, fine crosshair lines, correct zoom levels/FOV, scope in/out sound, movement
// penalties. FOV levels are rig-VERIFIED (row 1.83: 90 -> 40 -> 10 -> 90, same-frame changes,
// 0.3 s toggle cooldown); the sensitivity formula is [R] from the public client SDK (row 1.63);
// the overlay look and the zoom sample are [U] (closed client art), the sample a labelled
// placeholder.

describe('scope zoom levels and sensitivity (row 1.83 VERIFIED, row 1.63 [R])', () => {
  it('AWP: FOV 90 -> 40 -> 10 -> 90 on successive scope levels', () => {
    const scope = [40, 10] // VERIFIED (weapons.ts, rig awp5-awp7)
    expect(scopedFov(scope, 0)).toBe(90)
    expect(scopedFov(scope, 1)).toBe(40)
    expect(scopedFov(scope, 2)).toBe(10)
    // level past the list (the sim cycles back to 0) reads unscoped
    expect(scopedFov(scope, 3)).toBe(90)
  })

  it('zoom sensitivity: fov/90 x 1.2 when zoomed, exactly 1 at FOV 90 (client SDK)', () => {
    expect(zoomSensitivityMultiplier(90)).toBe(1)
    expect(zoomSensitivityMultiplier(40)).toBeCloseTo(0.5333, 3)
    expect(zoomSensitivityMultiplier(10)).toBeCloseTo(0.1333, 3)
  })
})

describe('scope in/out sound (placeholder [U])', () => {
  it('plays on every level change: in, deeper, and out', () => {
    expect(scopeSounds(0, 1)).toEqual(['scope'])
    expect(scopeSounds(1, 2)).toEqual(['scope'])
    expect(scopeSounds(2, 0)).toEqual(['scope'])
    expect(scopeSounds(1, 1)).toEqual([])
    expect(scopeSounds(0, 0)).toEqual([])
  })

  it('the scope sample is a registered placeholder spec', () => {
    expect(SOUND_SPECS.scope).toBeDefined()
    expect(SOUND_SPECS.scope.durMs).toBeLessThanOrEqual(500) // a short mechanical click-whirr
  })
})

// PR #83 review: gate the overlay/sound on the living player, and play the zoom sound
// only for the player's own toggle - forced unscopes (shot, reload, weapon switch,
// spawn, round reset, death) stay silent.
describe('scopedLevel (overlay gated on alive)', () => {
  it('is the snapshot level for a live player, 0 when dead or no player', () => {
    expect(scopedLevel({ alive: true, scoped: 2 })).toBe(2)
    expect(scopedLevel({ alive: true, scoped: 1 })).toBe(1)
    expect(scopedLevel({ alive: false, scoped: 2 })).toBe(0)
    expect(scopedLevel(undefined)).toBe(0)
  })
})

describe('scope sound tracker (own zoom toggle only)', () => {
  it('sounds when the level changes right after the player toggled zoom, once per change', () => {
    const t = newScopeTrack()
    scopeToggleInput(t, 1000)
    expect(scopeTrackUpdate(t, 1, 1010)).toEqual(['scope'])
    expect(scopeTrackUpdate(t, 1, 1020)).toEqual([]) // mutant killer: prev carried, no repeat
    expect(scopeTrackUpdate(t, 2, 1000 + SCOPE_TOGGLE_WINDOW_MS)).toEqual(['scope']) // window edge inclusive
  })

  it('stays silent on forced unscopes (shot, reload, switch, spawn, round reset) and still carries prev', () => {
    const t = newScopeTrack()
    scopeToggleInput(t, 1000)
    expect(scopeTrackUpdate(t, 2, 1005)).toEqual(['scope'])
    expect(scopeTrackUpdate(t, 0, 5000)).toEqual([]) // forced drop long after the toggle
    scopeToggleInput(t, 6000)
    expect(scopeTrackUpdate(t, 1, 6005)).toEqual(['scope']) // prev was carried: a fresh own change
  })

  it('a toggle that changes nothing makes no sound', () => {
    const t = newScopeTrack()
    scopeToggleInput(t, 1000)
    expect(scopeTrackUpdate(t, 0, 1005)).toEqual([])
  })

  it('death mid-scope is silent; re-scoping after respawn without a toggle is silent', () => {
    const t = newScopeTrack()
    scopeToggleInput(t, 1000)
    expect(scopeTrackUpdate(t, scopedLevel({ alive: true, scoped: 2 }), 1005)).toEqual(['scope'])
    expect(scopeTrackUpdate(t, scopedLevel({ alive: false, scoped: 2 }), 2000)).toEqual([])
    expect(scopeTrackUpdate(t, scopedLevel({ alive: true, scoped: 0 }), 6000)).toEqual([])
    expect(scopeTrackUpdate(t, scopedLevel({ alive: true, scoped: 1 }), 6001)).toEqual([])
  })

  it('reset on room leave/rejoin clears the level and the pending toggle', () => {
    const t = newScopeTrack()
    scopeToggleInput(t, 1000)
    scopeTrackUpdate(t, 2, 1005)
    scopeTrackReset(t)
    expect(scopeTrackUpdate(t, 2, 1010)).toEqual([]) // rejoin already scoped: silent, prev carried
    expect(scopeTrackUpdate(t, 2, 1020)).toEqual([])
  })
})
