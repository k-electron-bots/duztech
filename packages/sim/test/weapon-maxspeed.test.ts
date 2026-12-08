import { describe, expect, it } from 'vitest'
import { DEFAULT_ZOOM_SPEED, weapon } from '../src/weapons'

// Row 1.24, source: reference dll weapons.h *_MAX_SPEED / *_MAX_SPEED_ZOOM constants.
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
const ZOOM: Record<string, number> = { scout: 220, awp: 150, g3sg1: 150, sg550: 150, sg552: 200 }

describe('weapon max run speed matches the source constants', () => {
  for (const [id, v] of Object.entries(RUN))
    it(`${id} runs at ${v}`, () => expect(weapon(id).speed).toBe(v))
  for (const [id, v] of Object.entries(ZOOM))
    it(`${id} zoomed runs at ${v}`, () =>
      expect(weapon(id).zoomSpeed ?? DEFAULT_ZOOM_SPEED).toBe(v))
})
