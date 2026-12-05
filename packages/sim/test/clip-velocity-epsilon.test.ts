import { describe, expect, it } from 'vitest'
import { clipVelocity } from '../src/movement'
import type { Vec3 } from '../src/world'

// PM_ClipVelocity (pm_shared.cpp:563-600): out = in - n*backoff, each component zeroed when
// strictly inside (-STOP_EPSILON, STOP_EPSILON), STOP_EPSILON 0.1.
const clip = (v: Vec3, n: Vec3, ob = 1): Vec3 => {
  const out: Vec3 = [9, 9, 9]
  clipVelocity(v, n, out, ob)
  return out
}
describe('clipVelocity STOP_EPSILON', () => {
  it('zeroes a residual under 0.1 on the tangent axis', () => {
    expect(clip([-5, 0.09, 0], [1, 0, 0])).toEqual([0, 0, 0])
    expect(clip([-5, -0.0999, 0], [1, 0, 0])).toEqual([0, 0, 0])
  })
  it('keeps exactly 0.1 and larger (strict inequality)', () => {
    expect(clip([-5, 0.1, 0], [1, 0, 0])[1]).toBe(0.1)
    expect(clip([-5, -0.1, 0], [1, 0, 0])[1]).toBe(-0.1)
    expect(clip([-5, 0.11, 0], [1, 0, 0])[1]).toBe(0.11)
  })
  it('overbounce 1 leaves zero into-wall speed and tangent speed untouched', () => {
    expect(clip([-100, 50, 20], [1, 0, 0])).toEqual([0, 50, 20])
  })
})
