import { describe, expect, it } from 'vitest'
import { computeDamage } from '../src/damage'
import { weapon } from '../src/weapons'

// Issue #26 differential (reference rig, chest hitgroup, vest + helmet, 128u corridor).
// Rig raw damage is 31.99 / 30.99 / 113.99 (float noise); the sim's range step floors to 32 / 31 / 114.
const chest = (id: string, armor: number) =>
  computeDamage(weapon(id), 'chest', 128, { armor, helmet: true })

describe('per-weapon armor penetration ratios (issue #26)', () => {
  it('pins the ratios: USP 0.5, M4A1 0.677, AWP 0.974', () => {
    expect([weapon('usp').armorRatio, weapon('m4a1').armorRatio, weapon('awp').armorRatio]).toEqual(
      [0.5, 0.677, 0.974],
    )
  })

  it('USP chest vs armor 100: 16 hp, 8 armor', () => {
    const r = chest('usp', 100)
    expect(r.health).toBeCloseTo(16, 1)
    expect(r.armorLoss).toBeCloseTo(8, 1)
  })

  it('M4A1 chest vs armor 100: 21 hp, 5 armor per shot, consistent over 3 shots', () => {
    let armor = 100
    for (let i = 0; i < 3; i++) {
      const r = chest('m4a1', armor)
      expect(r.health).toBeCloseTo(21, 1)
      expect(r.armorLoss).toBeCloseTo(5, 1)
      armor -= r.armorLoss
    }
    expect(armor).toBeCloseTo(85, 1)
  })

  it('AWP chest vs armor 100 at 128u still one-shot kills 100 hp (111 hp)', () => {
    const r = chest('awp', 100)
    expect(r.health).toBeCloseTo(111, 0)
    expect(r.health).toBeGreaterThanOrEqual(100)
    // Rig read 2.0 armor consumed; the stated model (raw - health) x 0.5 gives about 1.48.
    expect(r.armorLoss).toBeCloseTo(1.48, 1)
  })

  it('armor points are 0.5x the absorbed damage', () => {
    for (const id of ['usp', 'm4a1', 'awp']) {
      const w = weapon(id)
      const raw = chest(id, 0).health
      const r = chest(id, 100)
      expect(r.armorLoss).toBeCloseTo((raw - raw * w.armorRatio) * 0.5, 9)
      expect(r.health + r.armorLoss * 2).toBeCloseTo(raw, 9)
    }
  })

  it('no armor means full damage; armor running out spills the rest to health, floored at 0 armor', () => {
    expect(chest('m4a1', 0)).toEqual({ health: 31, armorLoss: 0 })
    const r = chest('m4a1', 2) // absorbs only 2 armor points worth
    expect(r.armorLoss).toBe(2)
    expect(r.health).toBeCloseTo(31 - 2 * 2, 9)
  })
})
