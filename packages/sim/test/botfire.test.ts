import { describe, expect, it } from 'vitest'
import { fireDelayTicks, onTargetGate, knifeOutInSafeTime } from '../src/botfire'
import type { Rng } from '../src/rng'

// Spec 010 B4: FireWeaponAtEnemy delay by weapon, skill and range (cs_bot_weapon.cpp:119-168) and the safe-time knife
// (states/cs_bot_idle.cpp:72). A roll of v puts a range(lo, hi) draw at lo + (hi - lo) x v.
const roll = (v: number) =>
  ({ next: () => v, range: (lo: number, hi: number) => lo + (hi - lo) * v }) as unknown as Rng
const pistol = { pistol: true, sniper: false, lmg: false }
const rifle = { pistol: false, sniper: false, lmg: false }
const awp = { pistol: false, sniper: true, lmg: false }
const m249 = { pistol: false, sniper: false, lmg: true }
// Seconds x 100, minus the 0.1 s think interval (10 ticks), never below 0.

describe('pistol: skill above 0.75 rapid fires, otherwise 0.15 to 0.4 s between shots', () => {
  it('skill 0.76 and 1: no delay, whatever the roll', () => {
    expect(fireDelayTicks(pistol, 0.76, 300, roll(0))).toBe(0)
    expect(fireDelayTicks(pistol, 1, 300, roll(0.999))).toBe(0)
  })
  it('skill 0.75 is not above 0.75: 5 to 30 ticks', () => {
    expect(fireDelayTicks(pistol, 0.75, 300, roll(0))).toBe(5)
    expect(fireDelayTicks(pistol, 0.75, 300, roll(1))).toBe(30)
    expect(fireDelayTicks(pistol, 0.2, 5000, roll(1))).toBe(30)
  })
})

describe('other weapons: spray under skill 0.5 or inside 400u, slow beyond 800u, short bursts between', () => {
  it('skill 0.49 sprays at any range', () => {
    expect(fireDelayTicks(rifle, 0.49, 900, roll(1))).toBe(0)
    expect(fireDelayTicks(awp, 0.49, 900, roll(1))).toBe(0)
  })
  it('range 399 sprays, 400 is a burst of 0.15 to 0.5 s', () => {
    expect(fireDelayTicks(rifle, 0.6, 399, roll(1))).toBe(0)
    expect(fireDelayTicks(rifle, 0.5, 400, roll(0))).toBe(5)
    expect(fireDelayTicks(rifle, 0.5, 400, roll(1))).toBe(40)
  })
  it('800 is still a burst, 801 is slow: 0.3 to 0.7 s', () => {
    expect(fireDelayTicks(rifle, 0.6, 800, roll(1))).toBe(40)
    expect(fireDelayTicks(rifle, 0.6, 801, roll(0))).toBe(20)
    expect(fireDelayTicks(rifle, 0.6, 801, roll(1))).toBe(60)
  })
  it('a sniper rifle is never in the slow far class', () => {
    expect(fireDelayTicks(awp, 0.6, 2000, roll(0))).toBe(5)
    expect(fireDelayTicks(awp, 0.6, 2000, roll(1))).toBe(40)
  })
})

describe('a machine gun always sprays (IsUsingMachinegun), even at skill 0.5 and above beyond 400u', () => {
  it('m249 at skill 0.9, 900u: no wait; the same bot with a rifle waits', () => {
    expect(fireDelayTicks(m249, 0.9, 900, roll(1))).toBe(0)
    expect(fireDelayTicks(m249, 0.5, 500, roll(1))).toBe(0)
    expect(fireDelayTicks(rifle, 0.9, 900, roll(1))).toBeGreaterThan(0)
  })
})

describe('the safe-time knife is for skill above 0.33', () => {
  it('0.33 stays on its weapon, 0.34 takes the knife', () => {
    expect(knifeOutInSafeTime(0.33)).toBe(false)
    expect(knifeOutInSafeTime(0.34)).toBe(true)
    expect(knifeOutInSafeTime(0)).toBe(false)
  })
})

describe('aim gate: range-dependent tolerance (cs_bot_weapon.cpp:61-79)', () => {
  // Tolerance angle = atan(halfSize / range): 32 u for rifles and pistols, 16 u for a sniper rifle.
  const edge = (r: number, half: number) => (Math.atan(half / r) * 180) / Math.PI
  it.each([
    [400, 4.5739],
    [800, 2.2906],
    [1000, 1.8326],
    [1200, 1.5274],
  ])('a rifle at %i u fires inside %f deg and holds outside it', (r, deg) => {
    expect(edge(r, 32)).toBeCloseTo(deg, 3)
    expect(onTargetGate(deg - 0.01, r, false)).toBe(true)
    expect(onTargetGate(deg + 0.01, r, false)).toBe(false)
  })
  it('a sniper rifle needs half the width: 1.146 deg at 800 u', () => {
    expect(onTargetGate(1.14, 800, true)).toBe(true)
    expect(onTargetGate(1.16, 800, true)).toBe(false)
    expect(onTargetGate(2, 800, false)).toBe(true) // same error is fine for a rifle
  })
  it('the gate is strict and shut at range 0', () => {
    expect(onTargetGate(edge(400, 32), 400, false)).toBe(false)
    expect(onTargetGate(0, 0, false)).toBe(false)
  })
})
