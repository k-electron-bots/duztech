import { describe, expect, it } from 'vitest'
import { countdownOpen, decPrimary, setCountdown } from '../src/fire-countdown'

/**
 * Judge 12-09 track A condition 3: the first sub-zero frame of the float32 countdown, pinned
 * before the port. The chain applies one PostThink-end decrement per frame starting on the set
 * frame (the set row already prints one down). The fire gate reads the value at frame start,
 * i.e. after the previous frame's decrement: fire at set+F where F is the first count of
 * decrements that crosses <= 0.
 */
const chain = (v0: number, n: number): number => {
  let v = v0
  for (let k = 0; k < n; k++) v = decPrimary(v)
  return v
}

describe('weapon fire countdown (float32, player.cpp:5496-5497 + weapons.cpp:887/1073)', () => {
  it('glock burst 0.5 s: positive through 50 decrements, crosses at 51 (fire at set+51)', () => {
    const v0 = setCountdown(0.5)
    expect(chain(v0, 50)).toBeGreaterThan(0)
    expect(countdownOpen(chain(v0, 51))).toBe(true)
    expect(chain(v0, 51)).toBeLessThanOrEqual(0)
  })

  it('usp 0.14999999106 s: positive through 14, crosses at 15 (fire at set+15)', () => {
    // The rig-printed usp cycle value (judge 12-09 condition 3).
    const v0 = 0.14999999106
    expect(chain(v0, 14)).toBeGreaterThan(0)
    expect(chain(v0, 15)).toBeLessThanOrEqual(0)
  })

  it('glock semi 0.2f - 0.05f = 0.15000000596: crosses at 16 (weapons.ts:290 comment)', () => {
    const v0 = Math.fround(Math.fround(0.2) - Math.fround(0.05))
    expect(chain(v0, 15)).toBeGreaterThan(0)
    expect(chain(v0, 16)).toBeLessThanOrEqual(0)
  })

  // Judge 12-10 ruling (c): the remaining per-cycle crossings, pinned before the port lands them.
  it('glock burst TOGGLE 0.3f: positive through 30, crosses at 31 (wpn_glock18.cpp:111 sets +0.3f)', () => {
    const v0 = setCountdown(0.3)
    expect(chain(v0, 30)).toBeGreaterThan(0)
    expect(chain(v0, 31)).toBeLessThanOrEqual(0)
  })

  it('p228 semi 0.2f - 0.05f = 0.15000000596: crosses at 16 (wpn_p228.cpp:103)', () => {
    const v0 = Math.fround(Math.fround(0.2) - Math.fround(0.05))
    expect(chain(v0, 15)).toBeGreaterThan(0)
    expect(chain(v0, 16)).toBeLessThanOrEqual(0)
  })

  it('fiveseven semi (0.05 DOUBLE literal, wpn_fiveseven.cpp:103): f32(0.2f - 0.05) = 0.15000000596, crosses at 16', () => {
    // C++ float - double promotes to double; the float store rounds the double difference to the
    // same 0.15000000596 the float subtraction gives.
    const v0 = Math.fround(Math.fround(0.2) - 0.05)
    expect(v0).toBe(Math.fround(Math.fround(0.2) - Math.fround(0.05)))
    expect(chain(v0, 15)).toBeGreaterThan(0)
    expect(chain(v0, 16)).toBeLessThanOrEqual(0)
  })

  it('famas burst 0.55f: positive through 55, crosses at 56 (wpn_famas.cpp:117)', () => {
    const v0 = setCountdown(0.55)
    expect(chain(v0, 55)).toBeGreaterThan(0)
    expect(chain(v0, 56)).toBeLessThanOrEqual(0)
  })
})
