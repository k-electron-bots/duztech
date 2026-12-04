import { describe, expect, it } from 'vitest'
import {
  FLASH_FULL_DMG,
  FLASH_MAX,
  FLASH_MIN,
  FLASH_MS,
  flashDmgFor,
  flashOpacity,
} from '../src/damage-flash'

/**
 * Row 1.90: damage screen flash. TRIGGER [R] (player.cpp:7785-7815): the reference's Damage
 * message covers every damage source (bullets, falls, drowning) and its payload carries the
 * damage taken. The flash SCALING and the color/fade curve live in the closed client [U]; the
 * replica curve here is a recorded interpretation (chosen 12-04), linear from FLASH_MIN at 0
 * damage to FLASH_MAX at FLASH_FULL_DMG, clamped past it.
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

describe('1.90 flash wiring (hit / fall / drown branches)', () => {
  it('a bullet hitting me flashes at its damage; others hits do not flash me', () => {
    expect(flashDmgFor({ t: 'hit', id: 2, target: 1, dmg: 27 }, 1)).toBe(27)
    expect(flashDmgFor({ t: 'hit', id: 1, target: 2, dmg: 27 }, 1)).toBeNull()
    expect(flashDmgFor({ t: 'hit', id: 2, target: 3, dmg: 27 }, 1)).toBeNull()
  })
  it('my own fall and drown flash at the truncated integer damage', () => {
    expect(flashDmgFor({ t: 'fall', id: 1, dmg: 16.7 }, 1)).toBe(16)
    expect(flashDmgFor({ t: 'drown', id: 1, dmg: 10.2 }, 1)).toBe(10)
  })
  it('someone elses fall or drown never flashes me', () => {
    expect(flashDmgFor({ t: 'fall', id: 2, dmg: 16.7 }, 1)).toBeNull()
    expect(flashDmgFor({ t: 'drown', id: 2, dmg: 10.2 }, 1)).toBeNull()
  })
})
