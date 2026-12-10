import { describe, expect, it } from 'vitest'
import { type FireInput, newGun, tryFire } from '../src/gun'
import { Rng } from '../src/rng'

/**
 * Failing-first for the 12-10 ruling (c) p228/fiveseven semi cycle correction (15 -> 16).
 * The source stores 0.2f - 0.05f = 0.15000000596 (wpn_p228.cpp:103; fiveseven's 0.05 is a DOUBLE
 * literal, wpn_fiveseven.cpp:103, storing the same value through the double promotion); the float32
 * countdown crosses <= 0 one frame past the float64 floor of 15 (fire-countdown.test.ts pins), so a
 * press 15 frames after the last shot is refused and the press at +16 fires. The pre-port sim
 * derives 15 from rpm (round(6000/400)), one frame early - the same class as the glock's 1.201 fix.
 */
const rng = new Rng(1)
const input = (tick: number, edge: boolean): FireInput => ({
  tick,
  seed: 0,
  speed2d: 0,
  onGround: true,
  ducked: false,
  yaw: 0,
  pitch: 0,
  trigger: edge,
  triggerEdge: edge,
  rng,
})

describe('p228/fiveseven semi cycle: +15 refused, +16 fires (0.15000000596 crosses at 16)', () => {
  for (const id of ['p228', 'fiveseven']) {
    it(`${id}: press at +15 is refused, +16 fires`, () => {
      const g = newGun(id)
      expect(tryFire(g, input(100, true))).not.toBeNull()
      expect(tryFire(g, input(115, true))).toBeNull()
      expect(tryFire(g, input(116, true))).not.toBeNull()
    })
  }
})
