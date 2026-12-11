import { describe, expect, it } from 'vitest'
import { type FireInput, newGun, tickGun, tryFire } from '../src/gun'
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
      for (let t = 101; t <= 115; t++) tickGun(g, t) // drain the 0.15000000596 countdown like the game loop
      expect(tryFire(g, input(115, true))).toBeNull()
      tickGun(g, 116)
      expect(tryFire(g, input(116, true))).not.toBeNull()
    })
  }
})

// The source stores both fields at the cycle assignment, before PostThink.
const expectedCycles = [
  ['glock18', 0.15000000596046448],
  ['p228', 0.15000000596046448],
  ['fiveseven', 0.15000000596046448],
  ['usp', 0.14999999105930328],
  ['deagle', 0.22500000894069672],
  ['elites', 0.07500000298023224],
  ['famas', Math.fround(0.0825)],
] as const

it.each(expectedCycles)(
  '%s stores the float32 cycle in both timers and decrements it once',
  (id, cycle) => {
    const g = newGun(id)
    expect(tryFire(g, input(100, true))).not.toBeNull()
    expect(g.primaryCd).toBe(cycle)
    expect(g.secondaryCd).toBe(cycle)
    tickGun(g, 101)
    const after = Math.fround(cycle - Math.fround(0.01))
    expect(g.primaryCd).toBe(after)
    expect(g.secondaryCd).toBe(after)
  },
)
