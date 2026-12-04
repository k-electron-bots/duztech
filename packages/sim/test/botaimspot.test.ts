import { describe, expect, it } from 'vitest'
import { aimSpotOffset } from '../src/botaimspot'

// Spec 010 B4c: head vs chest aim (cs_bot_update.cpp:47-105). Offsets from the enemy origin; feetOffset is the
// AIMING bot's own origin height above its feet (36 standing, 18 crouched), not the target's.
const rifle = { pistol: false, awp: false, shotgun: false, lmg: false, sniper: false }
const scout = { pistol: false, awp: false, shotgun: false, lmg: false, sniper: true }
const awpW = { pistol: false, awp: true, shotgun: false, lmg: false, sniper: true }
const m3 = { pistol: false, awp: false, shotgun: true, lmg: false, sniper: false }
const m249 = { pistol: false, awp: false, shotgun: false, lmg: true, sniper: false }
const usp = { pistol: true, awp: false, shotgun: false, lmg: false, sniper: false }
const all = { head: true, chest: true, left: true, right: true }

describe('the aim spot in the hull (spec 010 B4c)', () => {
  it('a sharpshooter (skill 0.8 and up) with a rifle aims at the origin when the head is visible', () => {
    expect(aimSpotOffset(rifle, 0.8, false, all, 36, [1, 0])).toEqual({ dx: 0, dy: 0, dz: 0 })
    expect(aimSpotOffset(rifle, 1, false, all, 36, [1, 0])).toEqual({ dx: 0, dy: 0, dz: 0 })
  })
  it('skill under 0.8 (strict) aims a quarter of the feet offset below the origin when the chest is visible', () => {
    expect(aimSpotOffset(rifle, 0.79, false, all, 36, [1, 0]).dz).toBe(-9)
    expect(aimSpotOffset(rifle, 0, false, all, 36, [1, 0]).dz).toBe(-9)
  })
  it('an AWP, a shotgun or the machine gun aims at the chest at any skill (cs_bot_update.cpp:63)', () => {
    expect(aimSpotOffset(awpW, 1, false, all, 36, [1, 0]).dz).toBe(-9)
    expect(aimSpotOffset(awpW, 0, false, all, 36, [1, 0]).dz).toBe(-9)
    expect(aimSpotOffset(m3, 1, false, all, 36, [1, 0]).dz).toBe(-9)
    expect(aimSpotOffset(m249, 1, false, all, 36, [1, 0]).dz).toBe(-9)
  })
  it('a sniper rifle that is not the AWP (scout, g3sg1, sg550) keeps the origin at skill 0.8 and up', () => {
    // Only IsUsingAWP blocks the aim; the other sniper rifles are exempt like any sharpshooter.
    expect(aimSpotOffset(scout, 1, false, all, 36, [1, 0]).dz).toBe(0)
    expect(aimSpotOffset(scout, 0.8, false, all, 36, [1, 0]).dz).toBe(0)
  })
  it('high recoil aims at the chest, but not with a pistol or any sniper rifle', () => {
    expect(aimSpotOffset(rifle, 1, true, all, 36, [1, 0]).dz).toBe(-9)
    expect(aimSpotOffset(usp, 1, true, all, 36, [1, 0]).dz).toBe(0)
    expect(aimSpotOffset(scout, 1, true, all, 36, [1, 0]).dz).toBe(0)
    // The AWP is blocked with or without recoil.
    expect(aimSpotOffset(awpW, 1, true, all, 36, [1, 0]).dz).toBe(-9)
  })
  it('the drops scale with the aiming bot’s own feet offset (its crouch, not the target’s)', () => {
    expect(aimSpotOffset(rifle, 0.79, false, all, 18, [1, 0]).dz).toBe(-4.5)
    expect(aimSpotOffset(awpW, 1, false, all, 18, [1, 0]).dz).toBe(-4.5)
  })
  it('the block needs the chest visible: AWP with only the head in view keeps the origin', () => {
    const p = { head: true, chest: false, left: false, right: false }
    expect(aimSpotOffset(awpW, 1, false, p, 36, [1, 0]).dz).toBe(0)
    expect(aimSpotOffset(rifle, 0.5, false, p, 36, [1, 0]).dz).toBe(0)
  })
  it('head hidden, chest visible: half the feet offset below the origin', () => {
    const p = { head: false, chest: true, left: false, right: false }
    expect(aimSpotOffset(rifle, 1, false, p, 36, [1, 0]).dz).toBe(-18)
  })
  it('only a side visible: 16u toward the side, half the feet offset down (axis and diagonal)', () => {
    const left = { head: false, chest: false, left: true, right: false }
    expect(aimSpotOffset(rifle, 1, false, left, 36, [1, 0])).toEqual({ dx: -0, dy: 16, dz: -18 })
    const right = { head: false, chest: false, left: false, right: true }
    expect(aimSpotOffset(rifle, 1, false, right, 36, [0, 1])).toEqual({ dx: 16, dy: -0, dz: -18 })
    // Non axis-aligned: to = (0.6, 0.8); LEFT subtracts to.y and adds to.x (cs_bot_update.cpp:84-92).
    const dl = aimSpotOffset(rifle, 1, false, left, 36, [0.6, 0.8])
    expect(dl.dx).toBeCloseTo(-12.8, 10)
    expect(dl.dy).toBeCloseTo(9.6, 10)
    expect(dl.dz).toBe(-18)
    const mag = aimSpotOffset(rifle, 1, false, right, 36, [0.6, 0.8])
    expect(Math.hypot(mag.dx, mag.dy)).toBeCloseTo(16, 10)
  })
  it('only the feet visible: twice the feet offset down', () => {
    const p = { head: false, chest: false, left: false, right: false }
    expect(aimSpotOffset(rifle, 1, false, p, 36, [1, 0]).dz).toBe(-72)
    expect(aimSpotOffset(rifle, 1, false, p, 18, [1, 0]).dz).toBe(-36)
  })
})
