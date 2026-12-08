import { describe, expect, it } from 'vitest'
import { weapon } from '../src/weapons'

// Row 1.26, source: reference dll weapontype.h MAX_AMMO_* (lines 251-260) and the per-weapon ammo type
// in weapons.cpp's armoury table (2657-2686). Full reserve of a bought weapon = the max carry.
const MAX_CARRY: Record<string, number> = {
  m3: 32,
  xm1014: 32, // buckshot
  glock18: 120,
  elites: 120,
  tmp: 120,
  mp5: 120, // 9mm
  galil: 90,
  famas: 90,
  m4a1: 90,
  sg552: 90,
  aug: 90,
  sg550: 90, // 556nato
  m249: 200, // 556natobox
  ak47: 90,
  scout: 90,
  g3sg1: 90, // 762nato
  usp: 100,
  mac10: 100,
  ump45: 100, // 45acp
  deagle: 35, // 50ae
  awp: 30, // 338magnum
  p90: 100,
  fiveseven: 100, // 57mm
  p228: 52, // 357sig
}

describe('reserve ammo equals the source max carry per ammo type', () => {
  for (const [id, v] of Object.entries(MAX_CARRY))
    it(`${id} carries ${v}`, () => expect(weapon(id).reserve).toBe(v))
  it('the knife carries none', () => expect(weapon('knife').reserve).toBe(0))
})
