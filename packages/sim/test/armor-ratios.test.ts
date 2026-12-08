import { describe, expect, it } from 'vitest'
import { computeDamage } from '../src/damage'
import { weapon } from '../src/weapons'

// Issue #26 differential (reference rig, chest hitgroup, vest + helmet, 128u corridor).
// Rig raw damage is 31.99 / 30.99 / 113.99 (float noise); the sim's range step floors to 32 / 31 / 114.
const chest = (id: string, armor: number) =>
  computeDamage(weapon(id), 'chest', 128, { armor, helmet: true })

describe('per-weapon armor penetration ratios (issue #26)', () => {
  it('pins the ratios: USP 0.5, M4A1 0.7, AWP 0.975', () => {
    expect([weapon('usp').armorRatio, weapon('m4a1').armorRatio, weapon('awp').armorRatio]).toEqual(
      [0.5, 0.7, 0.975],
    )
  })

  it('USP chest vs armor 100: 16 hp, 8 armor', () => {
    const r = chest('usp', 100)
    expect(r.health).toBe(16)
    expect(r.armorLoss).toBeCloseTo(8, 9)
  })

  it('M4A1 chest vs armor 100: 21 hp, 5 armor per shot, consistent over 3 shots', () => {
    let armor = 100
    for (let i = 0; i < 3; i++) {
      const r = chest('m4a1', armor)
      expect(r.health).toBe(21) // int(0.7 x 31 = 21.7)
      expect(r.armorLoss).toBeCloseTo(4.65, 9) // float, never truncated
      armor -= r.armorLoss
    }
    expect(armor).toBeCloseTo(100 - 3 * 4.65, 9)
  })

  it('AWP chest vs armor 100 at 128u still one-shot kills 100 hp (111 hp)', () => {
    const r = chest('awp', 100)
    expect(r.health).toBe(111) // int(0.975 x 114 = 111.15)
    // rig float log: 1.4249 consumed from raw 113.99; sim raw 114 gives (114 - 111.15) x 0.5 = 1.425
    expect(r.armorLoss).toBeCloseTo(1.425, 9)
  })

  it('armor consumed is 0.5 x (raw - ratio x raw), float, from the untruncated health share', () => {
    for (const id of ['usp', 'm4a1', 'awp']) {
      const w = weapon(id)
      const raw = chest(id, 0).health
      const r = chest(id, 100)
      expect(r.armorLoss).toBeCloseTo((raw - raw * w.armorRatio) * 0.5, 9)
      expect(r.health).toBe(Math.trunc(raw * w.armorRatio))
    }
  })

  it('flinchDamage on an armored victim is the pre-armor float product (resolved, #32 review)', () => {
    const r = chest('m4a1', 100)
    expect(r.flinchDamage).toBe(31)
    expect(r.health).toBe(21)
    const stomach = computeDamage(weapon('m4a1'), 'stomach', 128, { armor: 100, helmet: true })
    expect(stomach.flinchDamage).toBeCloseTo(38.75, 9)
  })

  it('head + helmet M4A1 (raw 124): 86 hp (int of 86.8), armor 18.6, no extra helmet term', () => {
    const r = computeDamage(weapon('m4a1'), 'head', 128, { armor: 100, helmet: true })
    expect(r.health).toBe(86)
    expect(r.armorLoss).toBeCloseTo(18.6, 9)
  })

  it('no armor means full damage; armor running out spills the rest to health, floored at 0 armor', () => {
    expect(chest('m4a1', 0)).toEqual({ health: 31, armorLoss: 0, flinchDamage: 31 })
    const r = chest('m4a1', 2) // absorbs only 2 armor points worth
    expect(r.armorLoss).toBe(2)
    expect(r.health).toBe(31 - 2 * 2) // exhaustion: raw - 2 x pool (reference form)
  })

  it('depleting BULLET hit absorbs armor x 2: head at armor 7 absorbs 14 (judge 12-08)', () => {
    // The two source armor blocks disagree at depletion: blast absorbs armorvalue x 1, bullets
    // absorb armorvalue x (1/ARMOR_BONUS) = x 2 (player.cpp:1261-1291); the sim ports the bullet
    // block. M4A1 head (raw 124) into armor 7 + helmet: the would-be loss 18.6 exceeds the pool,
    // so 7 x 2 = 14 is absorbed -> health 110 (the blast x1 form would read 117).
    const r = computeDamage(weapon('m4a1'), 'head', 128, { armor: 7, helmet: true })
    expect(r.armorLoss).toBe(7)
    expect(r.health).toBe(110)
  })

  it('stored armor stays float; the display floors it (M4A1 100 -> 95.35 reads 95, AWP 98.575 reads 98)', () => {
    expect(100 - chest('m4a1', 100).armorLoss).toBeCloseTo(95.35, 9)
    expect(Math.floor(100 - chest('m4a1', 100).armorLoss)).toBe(95)
    expect(Math.floor(100 - chest('awp', 100).armorLoss)).toBe(98)
    expect(Math.floor(100 - chest('usp', 100).armorLoss)).toBe(92)
  })
})
