import { describe, expect, it } from 'vitest'
import {
  FLASH_FULL_DMG,
  FLASH_MAX,
  FLASH_MIN,
  FLASH_MS,
  flashOpacity,
} from '../src/damage-flash'

/**
 * Row 1.90: damage screen flash. TRIGGER [R] (player.cpp:7790): the reference's Damage message
 * covers every damage source (bullets, falls, drowning) and the client flash strength scales
 * with damage taken. The flash color and fade curve live in the closed client [U]; the replica
 * curve here is a recorded interpretation (chosen 12-04), linear from FLASH_MIN at 0 damage to
 * FLASH_MAX at FLASH_FULL_DMG, clamped past it.
 */
describe('1.90 damage flash strength scales with damage', () => {
  it('zero damage reads the floor, full damage the cap, linear between', () => {
    expect(flashOpacity(0)).toBeCloseTo(FLASH_MIN, 10)
    expect(flashOpacity(20)).toBeCloseTo(0.15 + 0.4 * 0.2, 10)
    expect(flashOpacity(FLASH_FULL_DMG)).toBeCloseTo(FLASH_MAX, 10)
  })
  it('clamps past full damage and at negative damage', () => {
    expect(flashOpacity(200)).toBeCloseTo(FLASH_MAX, 10)
    expect(flashOpacity(-5)).toBeCloseTo(FLASH_MIN, 10)
  })
  it('keeps the existing recorded interpretation constants', () => {
    expect(FLASH_MIN).toBe(0.15)
    expect(FLASH_MAX).toBe(0.55)
    expect(FLASH_FULL_DMG).toBe(100)
    expect(FLASH_MS).toBe(120)
  })
})
