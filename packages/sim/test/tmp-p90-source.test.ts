import { describe, expect, it } from 'vitest'
import { newGun, startReload } from '../src/gun'
import { weapon } from '../src/weapons'

// Source: the reference source tree dlls/weapons.h:1564-1566 (P90) and 1711-1713 (TMP), stock build.
// Rows 1.151 / 1.153, issue #111.
describe('TMP and P90 constants per weapons.h', () => {
  it('TMP: damage 20, range modifier 0.85, reload 2.12 s', () => {
    const w = weapon('tmp')
    expect(w.damage).toBe(20)
    expect(w.rangeMod).toBe(0.85)
    expect(w.reload).toBe(2.12)
  })
  it('P90: damage 21, range modifier 0.885, reload 3.4 s', () => {
    const w = weapon('p90')
    expect(w.damage).toBe(21)
    expect(w.rangeMod).toBe(0.885)
    expect(w.reload).toBe(3.4)
  })
  it('a started reload completes after the source reload time (213 / 341 float32-countdown frames)', () => {
    // Source m_flNextAttack countdown loses gpGlobals->frametime (float32 0.01) per frame and fires at <= 0, so both land
    // one frame past ticksOf (AK 2.45 -> 246 in the oracle session fixture).
    for (const [id, frames] of [
      ['tmp', 213],
      ['p90', 341],
    ] as const) {
      const g = newGun(id)
      g.ammo = 0
      startReload(g, 1000)
      expect(g.reloadDoneTick - 1000).toBe(frames)
    }
  })
})
