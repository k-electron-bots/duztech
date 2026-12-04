import { describe, expect, it } from 'vitest'
import { AMMO } from '../src/penetration'
import { weapon } from '../src/weapons'

/**
 * FireBullets3 call sites (source wpn_*.cpp) and the CBaseEntity::FireBullets3 ammo switch
 * (cbase.cpp) - the source-of-truth penetration counts, ranges and bullet types (row 1.118,
 * issue #122). Shotguns use the legacy FireBullets path with iPenetration 0 (m3 3000u,
 * xm1014 3048u) - the fire spec still matters for the range cap.
 */
const FIRE: Record<string, { range: number; penetration: number; bullet: string }> = {
  glock18: { range: 8192, penetration: 1, bullet: '9mm' },
  usp: { range: 4096, penetration: 1, bullet: '45acp' },
  p228: { range: 4096, penetration: 1, bullet: '357sig' },
  deagle: { range: 4096, penetration: 2, bullet: '50ae' },
  elites: { range: 8192, penetration: 1, bullet: '9mm' },
  fiveseven: { range: 4096, penetration: 1, bullet: '57mm' },
  m3: { range: 3000, penetration: 0, bullet: 'buckshot' },
  xm1014: { range: 3048, penetration: 0, bullet: 'buckshot' },
  mac10: { range: 8192, penetration: 1, bullet: '45acp' },
  tmp: { range: 8192, penetration: 1, bullet: '9mm' },
  mp5: { range: 8192, penetration: 1, bullet: '9mm' },
  ump45: { range: 8192, penetration: 1, bullet: '45acp' },
  p90: { range: 8192, penetration: 1, bullet: '57mm' },
  galil: { range: 8192, penetration: 2, bullet: '556mm' },
  famas: { range: 8192, penetration: 2, bullet: '556mm' },
  ak47: { range: 8192, penetration: 2, bullet: '762mm' },
  m4a1: { range: 8192, penetration: 2, bullet: '556mm' },
  sg552: { range: 8192, penetration: 2, bullet: '556mm' },
  aug: { range: 8192, penetration: 2, bullet: '556mm' },
  scout: { range: 8192, penetration: 3, bullet: '762mm' },
  awp: { range: 8192, penetration: 3, bullet: '338mag' },
  g3sg1: { range: 8192, penetration: 3, bullet: '762mm' },
  sg550: { range: 8192, penetration: 2, bullet: '556mm' },
  m249: { range: 8192, penetration: 2, bullet: '556mm' },
}
/** The CBaseEntity::FireBullets3 ammo switch (cbase.cpp): power / penetration distance. */
const AMMO_TABLE: Record<string, { power: number; distance: number }> = {
  '9mm': { power: 21, distance: 800 },
  '45acp': { power: 15, distance: 500 },
  '50ae': { power: 30, distance: 1000 },
  '762mm': { power: 39, distance: 5000 },
  '556mm': { power: 35, distance: 4000 },
  '338mag': { power: 45, distance: 8000 },
  '57mm': { power: 30, distance: 2000 },
  '357sig': { power: 25, distance: 800 },
  buckshot: { power: 0, distance: 0 },
}

describe('fire specs match the source FireBullets3 call sites (#122)', () => {
  for (const [id, f] of Object.entries(FIRE)) {
    it(id, () => {
      expect(weapon(id).fire).toEqual(f)
    })
  }
})

describe('AMMO matches the source ammo switch (#122)', () => {
  for (const [id, a] of Object.entries(AMMO_TABLE)) {
    it(id, () => {
      expect(AMMO[id]).toEqual(a)
    })
  }
})

describe('fire-cycle quantization (#123)', () => {
  // Source cycle times (wpn_famas.cpp FamasFire 0.0825 auto, wpn_sg552.cpp 0.0825 unzoomed /
  // 0.135 zoomed, wpn_m249.cpp 0.1) at the 100-tick rate. The rpm-derived rounding gives
  // famas/sg552 9 ticks (too slow) and m249 8 ticks (20% fast). sg552's zoomed 0.135s cycle
  // is unmodeled - the zoom state is not wired to firing.
  it('famas cycle is the source 0.0825s = 8.25 frames, gate next<=time = 9 ticks', () => {
    expect(weapon('famas').cycleTicks).toBe(9)
  })
  it('sg552 cycle is 9 ticks unzoomed (0.0825 s, gate next<=time)', () => {
    expect(weapon('sg552').cycleTicks).toBe(9)
  })
  it('m249 cycle is the source 0.1s = 10 ticks, not the rpm-derived 8', () => {
    expect(weapon('m249').cycleTicks).toBe(10)
  })
})
