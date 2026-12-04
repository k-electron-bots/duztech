import { describe, expect, it } from 'vitest'
import { weapon } from '../src/weapons'

// Source constants (ReGameDLL_CS regamedll/dlls/weapons.h: P90_DAMAGE 21 / P90_RANGE_MODIFER 0.885,
// FIVESEVEN_DAMAGE 20 / FIVESEVEN_RANGE_MODIFER 0.885, SG552_DAMAGE 33 / SG552_RANGE_MODIFER 0.955).
// They agree with the rig predictions recorded in coverage rows 1.35 and 1.111 (found by Group A replay).
describe('weapon damage table vs source (rows 1.35 / 1.111)', () => {
  it('P90 21 x 0.885', () => {
    expect(weapon('p90').damage).toBe(21)
    expect(weapon('p90').rangeMod).toBe(0.885)
  })
  it('Five-SeveN 20 x 0.885', () => {
    expect(weapon('fiveseven').damage).toBe(20)
    expect(weapon('fiveseven').rangeMod).toBe(0.885)
  })
  it('SG552 33 x 0.955', () => {
    expect(weapon('sg552').damage).toBe(33)
    expect(weapon('sg552').rangeMod).toBe(0.955)
  })
})
