import { describe, expect, it } from 'vitest'
import {
  MUZZLE_LIGHT_DECAY,
  MUZZLE_LIGHT_MS,
  MUZZLE_HOLD_DISTANCE,
  MUZZLE_LIGHT_PEAK,
  MuzzleLight,
} from '../src/muzzle-light'

// Row 1.128 [U]: a short warm local light per shot; the look is an interpretation.
describe('MuzzleLight', () => {
  it('falls off with distance (decay 1) instead of washing the whole radius flat', () => {
    expect(MUZZLE_LIGHT_DECAY).toBe(1)
  })
  it('does not saturate a surface at the first-person muzzle distance (live check: close surfaces blew out)', () => {
    // three 0.170 point light, decay 1: irradiance = peak / d; a Lambert surface returns albedo / PI.
    // At the 24-unit muzzle offset a white-ish surface (albedo 0.8) must stay under 0.7.
    const lit = ((MUZZLE_LIGHT_PEAK / MUZZLE_HOLD_DISTANCE) * 0.8) / Math.PI
    expect(lit).toBeLessThanOrEqual(0.7)
    // ... while a surface 100 units out still gets a visible amount (not tuned away).
    expect(((MUZZLE_LIGHT_PEAK / 100) * 0.8) / Math.PI).toBeGreaterThan(0.1)
  })
  it('is idle before any shot', () => {
    expect(new MuzzleLight().state(0).intensity).toBe(0)
  })
  it('peaks at the shot and fades linearly to zero at 100 ms', () => {
    const l = new MuzzleLight()
    l.onShot(1000, 'm4a1', false, [1, 2, 3])
    expect(MUZZLE_LIGHT_MS).toBe(100)
    expect(l.state(1000).intensity).toBe(MUZZLE_LIGHT_PEAK)
    expect(l.state(1050).intensity).toBeCloseTo(MUZZLE_LIGHT_PEAK / 2, 9)
    expect(l.state(1099.9).intensity).toBeGreaterThan(0)
    expect(l.state(1100).intensity).toBe(0)
    expect(l.position()).toEqual([1, 2, 3])
  })
  it('radius follows the server flash intensity', () => {
    const l = new MuzzleLight()
    l.onShot(0, 'm4a1', false, [0, 0, 0])
    expect(l.state(0).distance).toBe(192)
    l.onShot(0, 'usp', false, [0, 0, 0])
    expect(l.state(0).distance).toBe(48)
  })
  it('silenced and knife shots give no light', () => {
    const l = new MuzzleLight()
    l.onShot(0, 'usp', true, [0, 0, 0])
    expect(l.state(0).intensity).toBe(0)
    l.onShot(0, 'knife', false, [0, 0, 0])
    expect(l.state(0).intensity).toBe(0)
  })
  it('a silenced shot does not cancel a light already running', () => {
    const l = new MuzzleLight()
    l.onShot(0, 'm4a1', false, [5, 5, 5])
    l.onShot(10, 'usp', true, [9, 9, 9])
    expect(l.position()).toEqual([5, 5, 5])
    expect(l.state(10).intensity).toBeGreaterThan(0)
  })
  it('the newest shot restarts the fade', () => {
    const l = new MuzzleLight()
    l.onShot(0, 'm4a1', false, [0, 0, 0])
    l.onShot(90, 'm4a1', false, [7, 0, 0])
    expect(l.state(90).intensity).toBe(MUZZLE_LIGHT_PEAK)
    expect(l.state(150).intensity).toBeGreaterThan(0)
    expect(l.position()).toEqual([7, 0, 0])
  })
})
