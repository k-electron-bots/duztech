import { describe, expect, it } from 'vitest'
import { Game } from '../src/game'
import { newGun } from '../src/gun'
import { loadArena } from '../src/maps/arena'
import { weapon } from '../src/weapons'

/**
 * Group A verification, batch 2: rows 1.24, 1.26.
 * Label: reviewed (source-derived) pending. NOT VERIFIED (reserved for rig/binary rows).
 * Every expected value below is transcribed from the ReGameDLL_CS source (rehlds/ReGameDLL_CS,
 * regamedll/dlls, stock build: no REGAMEDLL_FIXES, no BUILD_LATEST_FIXES) or from a rig number
 * recorded in docs/fidelity-coverage.md. None comes from a replica constant. Where the replica
 * diverges, the case is pinned with it.fails and recorded in the row.
 */

// ---- 1.24 per-weapon max speed: weapons.h *_MAX_SPEED, *_MAX_SPEED_ZOOM; GetMaxSpeed overrides in wpn_*.cpp
const RUN: Record<string, number> = {
  knife: 250,
  glock18: 250,
  usp: 250,
  p228: 250,
  deagle: 250,
  elites: 250,
  fiveseven: 250,
  m3: 230,
  xm1014: 240,
  mac10: 250,
  tmp: 250,
  mp5: 250,
  ump45: 250,
  p90: 245,
  galil: 240,
  famas: 240,
  ak47: 221,
  m4a1: 230,
  sg552: 235,
  aug: 240,
  scout: 260,
  awp: 210,
  g3sg1: 210,
  sg550: 210,
  m249: 220,
}
// Only these five have a zoom branch in GetMaxSpeed (wpn_sg552.cpp:228, awp:238, g3sg1:242, scout:224, sg550:240).
const ZOOM: Record<string, number> = { sg552: 200, awp: 150, g3sg1: 150, scout: 220, sg550: 150 }

describe('1.24 per-weapon maxspeed (weapons.h)', () => {
  it.each(Object.entries(RUN))('%s runs at %d', (id, v) => {
    expect(weapon(id).speed).toBe(v)
  })
  const zoomedCap = (g: Game, id: string) => {
    const p = g.addPlayer(1, 'a', 'T')
    const gun = newGun(id)
    gun.scoped = 1
    p.guns[1] = gun
    p.slot = 1
    const ws = (g as unknown as Record<string, (q: unknown) => number>).weaponSpeed as (
      q: unknown,
    ) => number
    const zs = (g as unknown as Record<string, (q: unknown) => number>).zoomSpeed as (
      q: unknown,
    ) => number
    return Math.min(ws.call(g, p), zs.call(g, p))
  }
  it('a zoomed sniper/SG552 is capped at its source zoom speed through the game', () => {
    for (const [id, v] of Object.entries(ZOOM)) {
      const g = new Game(loadArena(), 3)
      g.awaitingStart = false
      expect(zoomedCap(g, id)).toBe(v)
    }
  })
  // Source: CAUG has no zoom branch (weapons.h:781 GetMaxSpeed returns AUG_MAX_SPEED unconditionally).
  it.fails('a zoomed AUG keeps its run speed 240 (no zoom-speed branch in the source)', () => {
    const g = new Game(loadArena(), 3)
    g.awaitingStart = false
    expect(zoomedCap(g, 'aug')).toBe(240)
  })
})

// ---- 1.26 reserve ammo rules: weapontype.h MaxAmmoType (251-260) + iMaxAmmo1 in each wpn_*.cpp GetItemInfo
const CARRY: Record<string, number> = {
  m3: 32,
  xm1014: 32,
  glock18: 120,
  elites: 120,
  tmp: 120,
  mp5: 120,
  usp: 100,
  mac10: 100,
  ump45: 100,
  galil: 90,
  famas: 90,
  m4a1: 90,
  sg552: 90,
  aug: 90,
  sg550: 90,
  m249: 200,
  ak47: 90,
  scout: 90,
  g3sg1: 90,
  deagle: 35,
  awp: 30,
  p90: 100,
  fiveseven: 100,
  p228: 52,
}
describe('1.26 max carry per ammo type', () => {
  it.each(Object.entries(CARRY))('%s carries %d reserve', (id, v) => {
    expect(weapon(id).reserve).toBe(v)
  })
  it('covers every firearm in the table', () => {
    const ids = Object.keys(CARRY).sort()
    const fire = [
      'glock18',
      'usp',
      'p228',
      'deagle',
      'elites',
      'fiveseven',
      'm3',
      'xm1014',
      'mac10',
      'tmp',
      'mp5',
      'ump45',
      'p90',
      'galil',
      'famas',
      'ak47',
      'm4a1',
      'sg552',
      'aug',
      'scout',
      'awp',
      'g3sg1',
      'sg550',
      'm249',
    ].sort()
    expect(ids).toEqual(fire)
  })
})
