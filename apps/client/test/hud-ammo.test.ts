import { describe, expect, it } from 'vitest'
import { ammoText } from '../src/hud-ammo'

// WEAPON_NOCLIP weapons report clip/reserve -1 (source m_iClip; oracle session fixture f1089): the
// HUD hides the counters instead of rendering the sentinel.
describe('HUD ammo line', () => {
  it('hides the counters for the knife (no "-1 / -1")', () => {
    expect(ammoText({ weapon: 'knife', ammo: -1, reserve: -1, reloading: false })).toBe('KNIFE')
  })
  it('renders clip and reserve for a firearm', () => {
    expect(ammoText({ weapon: 'm4a1', ammo: 30, reserve: 90, reloading: false })).toBe(
      'M4A1  30 / 90',
    )
  })
  it('renders the reload state for a firearm', () => {
    expect(ammoText({ weapon: 'usp', ammo: 0, reserve: 100, reloading: true })).toBe(
      'USP  reloading / 100',
    )
  })
})
