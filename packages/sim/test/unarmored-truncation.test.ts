import { describe, expect, it } from 'vitest'
import { HIT_MULT, computeDamage, victimFlinch } from '../src/damage'
import { weapon } from '../src/weapons'

// Issue #32. Reference rig, unarmored target, M4A1 raw chest 31.0 at 128u (sim range step floors to 31):
// stomach 38.75 -> 38 hp, legs 23.25 -> 23 hp, chest 31 -> 31 hp, head 124 -> 124 hp.
const bare = (group: 'head' | 'chest' | 'stomach' | 'arms' | 'legs', id = 'm4a1') =>
  computeDamage(weapon(id), group, 128, { armor: 0, helmet: false })

describe('unarmored hitgroup damage is int-truncated after the multiplier (issue #32)', () => {
  it('pins the multipliers the truncation applies to', () => {
    expect(HIT_MULT).toEqual({ head: 4, chest: 1, stomach: 1.25, arms: 1, legs: 0.75 })
  })

  it('stomach 38.75 -> 38 hp', () => {
    expect(bare('stomach').health).toBe(38)
  })

  it('legs 23.25 -> 23 hp', () => {
    expect(bare('legs').health).toBe(23)
  })

  it('chest stays 31 and head stays 124 (products already integer)', () => {
    expect(bare('chest').health).toBe(31)
    expect(bare('head').health).toBe(124)
  })

  it('health taken is always an integer, whichever weapon and group', () => {
    for (const id of ['usp', 'm4a1', 'awp'])
      for (const g of ['head', 'chest', 'stomach', 'legs'] as const)
        expect(Number.isInteger(bare(g, id).health)).toBe(true)
  })

  it('truncates toward zero, never rounds up: USP legs 32 x 0.75 = 24 exactly, M4A1 legs 23.25 not 24', () => {
    expect(bare('legs', 'usp').health).toBe(24)
    expect(bare('legs').health).not.toBe(24)
  })

  it('exposes the untruncated float damage for the flinch path', () => {
    expect(bare('stomach').flinchDamage).toBeCloseTo(38.75, 9)
    expect(bare('legs').flinchDamage).toBeCloseTo(23.25, 9)
    expect(bare('chest').flinchDamage).toBe(31)
  })

  it('armor is untouched when unarmored', () => {
    expect(bare('stomach').armorLoss).toBe(0)
  })
})

const none = { armor: 0, helmet: false }
const never = () => {
  throw new Error('no draw')
}

describe('flinch input is the pre-armor float damage (issue #32 / #18)', () => {
  it('stomach 38.75 flinches -3.875, not -3.8 from the truncated 38 hp', () => {
    const r = bare('stomach')
    expect(victimFlinch('stomach', r.flinchDamage, none, never)?.x).toBeCloseTo(-3.875, 9)
    expect(r.health).toBe(38)
  })

  it('armored M4A1 chest keeps flinchDamage 31 while taking 21 hp; the shot that zeroes the pool does not flinch, the next does', () => {
    const w = weapon('m4a1')
    let armor = 4.6485
    const first = computeDamage(w, 'chest', 128, { armor, helmet: false })
    expect(first.flinchDamage).toBe(31)
    expect(victimFlinch('chest', first.flinchDamage, { armor, helmet: false }, never)).toBeNull()
    armor = Math.max(0, armor - first.armorLoss)
    expect(armor).toBe(0)
    const second = computeDamage(w, 'chest', 128, { armor, helmet: false })
    expect(
      victimFlinch('chest', second.flinchDamage, { armor, helmet: false }, never)?.x,
    ).toBeCloseTo(-3.1, 9)
  })
})
