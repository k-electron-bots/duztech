import { describe, expect, it } from 'vitest'
import { HIT_MULT, computeDamage, flinchPitch } from '../src/damage'
import { weapon } from '../src/weapons'

// Issue #32. Reference rig, unarmored target, M4A1 raw chest 31.0 at 128u (sim range step floors to 31):
// stomach 38.75 -> 38 hp, legs 23.25 -> 23 hp, chest 31 -> 31 hp, head 124 -> 124 hp.
const bare = (group: 'head' | 'chest' | 'stomach' | 'legs', id = 'm4a1') =>
  computeDamage(weapon(id), group, 128, { armor: 0, helmet: false })

describe('unarmored hitgroup damage is int-truncated after the multiplier (issue #32)', () => {
  it('pins the multipliers the truncation applies to', () => {
    expect(HIT_MULT).toEqual({ head: 4, chest: 1, stomach: 1.25, legs: 0.75 })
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

const none = { armor: 0 }

describe('flinch pitch uses float damage; legs never flinch (issue #32)', () => {
  it('stomach 38.75 -> -3.875 (rig -3.874), not -3.8 from the truncated 38', () => {
    const p = flinchPitch('stomach', 38.75, none)
    expect(p).toBeCloseTo(-3.875, 9)
    expect(p).not.toBeCloseTo(-3.8, 3)
  })

  it('chest is -0.1 x damage (rig glock chest 22.99 -> -2.299)', () => {
    expect(flinchPitch('chest', 22.99, none)).toBeCloseTo(-2.299, 9)
  })

  it('chest/stomach clamp at -4', () => {
    expect(flinchPitch('chest', 40, none)).toBe(-4)
    expect(flinchPitch('stomach', 55.5, none)).toBe(-4)
    expect(flinchPitch('chest', 39.9, none)).toBeCloseTo(-3.99, 9)
  })

  it('legs produce no flinch at any damage', () => {
    expect(flinchPitch('legs', 23.25, none)).toBe(0)
    expect(flinchPitch('legs', 500, none)).toBe(0)
  })

  it('kevlar EQUIPPED suppresses chest/stomach flinch whatever the remaining value (builder rig answer, #32 review)', () => {
    expect(flinchPitch('chest', 31, { armor: 100 })).toBe(0)
    expect(flinchPitch('stomach', 38.75, { armor: 100 })).toBe(0)
    expect(flinchPitch('chest', 31, { armor: 0.0001 })).toBe(0)
  })

  it('the shot that zeroes the pool does not flinch, the next one does (armor read before the shot)', () => {
    let armor = 4.6485 // M4A1 chest hit consumes 4.65: pool exhausted by this shot
    const w = weapon('m4a1')
    const first = computeDamage(w, 'chest', 128, { armor, helmet: false })
    expect(flinchPitch('chest', first.flinchDamage, { armor })).toBe(0)
    armor = Math.max(0, armor - first.armorLoss)
    expect(armor).toBe(0)
    const second = computeDamage(w, 'chest', 128, { armor, helmet: false })
    expect(flinchPitch('chest', second.flinchDamage, { armor })).toBeCloseTo(-3.1, 9)
  })

  it('flinch uses the pre-armor float damage: armored M4A1 chest keeps flinchDamage 31 while taking 21 hp', () => {
    const r = computeDamage(weapon('m4a1'), 'chest', 128, { armor: 100, helmet: true })
    expect(r.flinchDamage).toBe(31)
    expect(r.health).toBe(21)
    expect(flinchPitch('chest', r.flinchDamage, { armor: 0 })).toBeCloseTo(-3.1, 9)
  })

  it('head is not ported here (ticket #18)', () => {
    expect(flinchPitch('head', 124, none)).toBeNull()
  })
})
