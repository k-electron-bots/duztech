import { describe, expect, it } from 'vitest'
import { aimSpotOffset } from '../src/botaimspot'

// Spec 010 B4c: head vs chest aim (cs_bot_update.cpp:60-105). Offsets from the enemy origin; feetOffset 36 standing.
const rifle = { pistol: false, sniper: false, lmg: false }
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
  it('an AWP or machine gun aims at the chest at any skill', () => {
    expect(
      aimSpotOffset({ pistol: false, sniper: true, lmg: false }, 1, false, all, 36, [1, 0]).dz,
    ).toBe(-9)
    expect(
      aimSpotOffset({ pistol: false, sniper: false, lmg: true }, 1, false, all, 36, [1, 0]).dz,
    ).toBe(-9)
  })
  it('high recoil aims at the chest, but not with a pistol or a sniper rifle', () => {
    expect(aimSpotOffset(rifle, 1, true, all, 36, [1, 0]).dz).toBe(-9)
    expect(
      aimSpotOffset({ pistol: true, sniper: false, lmg: false }, 1, true, all, 36, [1, 0]).dz,
    ).toBe(0)
  })
  it('the chest drop scales with the feet offset (crouched 18)', () => {
    expect(aimSpotOffset(rifle, 0.79, false, all, 18, [1, 0]).dz).toBe(-4.5)
  })
  it('only the head visible: even a low-skill bot aims at it (aimBlocked needs the chest)', () => {
    const p = { head: true, chest: false, left: false, right: false }
    expect(aimSpotOffset(rifle, 0.5, false, p, 36, [1, 0]).dz).toBe(0)
    expect(aimSpotOffset(rifle, 1, false, p, 36, [1, 0]).dz).toBe(0)
  })
  it('head hidden, chest visible: half the feet offset below the origin', () => {
    const p = { head: false, chest: true, left: false, right: false }
    expect(aimSpotOffset(rifle, 1, false, p, 36, [1, 0]).dz).toBe(-18)
  })
  it('only a side visible: 16u toward the side, half the feet offset down', () => {
    const left = { head: false, chest: false, left: true, right: false }
    expect(aimSpotOffset(rifle, 1, false, left, 36, [1, 0])).toEqual({ dx: -0, dy: 16, dz: -18 })
    const right = { head: false, chest: false, left: false, right: true }
    expect(aimSpotOffset(rifle, 1, false, right, 36, [0, 1])).toEqual({ dx: 16, dy: -0, dz: -18 })
  })
  it('only the feet visible: twice the feet offset down', () => {
    const p = { head: false, chest: false, left: false, right: false }
    expect(aimSpotOffset(rifle, 1, false, p, 36, [1, 0]).dz).toBe(-72)
    expect(aimSpotOffset(rifle, 1, false, p, 18, [1, 0]).dz).toBe(-36)
  })
})
