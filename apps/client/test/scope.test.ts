import { describe, expect, it } from 'vitest'
import { scopedFov, zoomSensitivityMultiplier } from '../src/look'
import { scopeSounds } from '../src/scope'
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
