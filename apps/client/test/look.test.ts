import { describe, expect, it } from 'vitest'
import { applyMouseLook, DEFAULT_SENSITIVITY, M_PITCH, M_YAW, PITCH_CLAMP } from '../src/look'

const YAW = M_YAW * DEFAULT_SENSITIVITY
const PITCH = M_PITCH * DEFAULT_SENSITIVITY

describe('applyMouseLook', () => {
  it('moves yaw left when the mouse moves right (reference engine sign)', () => {
    const { yaw } = applyMouseLook(0, 0, 500, 0)
    expect(yaw).toBeCloseTo(-500 * YAW, 6)
  })

  it('moves pitch down (positive) when the mouse moves down', () => {
    const { pitch } = applyMouseLook(0, 0, 0, 300)
    expect(pitch).toBeCloseTo(300 * PITCH, 6)
  })

  it('clamps pitch at +89 no matter how far the mouse travels', () => {
    const { pitch } = applyMouseLook(0, 80, 0, 100000)
    expect(pitch).toBe(PITCH_CLAMP)
  })

  it('clamps pitch at -89 no matter how far the mouse travels', () => {
    const { pitch } = applyMouseLook(0, -80, 0, -100000)
    expect(pitch).toBe(-PITCH_CLAMP)
  })

  it('clamps from an already-saturated pitch', () => {
    expect(applyMouseLook(0, PITCH_CLAMP, 0, 500).pitch).toBe(PITCH_CLAMP)
    expect(applyMouseLook(0, -PITCH_CLAMP, 0, -500).pitch).toBe(-PITCH_CLAMP)
  })

  it('scales both axes by zoom factor', () => {
    const zoomed = applyMouseLook(0, 0, 100, 100, 0.4)
    expect(zoomed.yaw).toBeCloseTo(-100 * YAW * 0.4, 6)
    expect(zoomed.pitch).toBeCloseTo(100 * PITCH * 0.4, 6)
  })

  // Row 1.176: stock m_yaw = m_pitch = 0.022, sensitivity default 3, so 0.066 deg per count.
  it('pitch clamp is 89', () => {
    expect(PITCH_CLAMP).toBe(89)
  })

  it('stock defaults: 0.022 x 3 = 0.066 degrees per mouse count, both axes', () => {
    expect(M_YAW).toBe(0.022)
    expect(M_PITCH).toBe(0.022)
    expect(DEFAULT_SENSITIVITY).toBe(3)
    const r = applyMouseLook(0, 0, -1000, 1000)
    expect(r.yaw).toBeCloseTo(66, 6)
    expect(r.pitch).toBeCloseTo(66, 6)
  })

  it('a custom sensitivity scales linearly (no acceleration: result is linear in the delta)', () => {
    const a = applyMouseLook(0, 0, -100, 0, 1, 6)
    expect(a.yaw).toBeCloseTo(100 * 0.022 * 6, 6)
    const b = applyMouseLook(0, 0, -200, 0, 1, 6)
    expect(b.yaw).toBeCloseTo(2 * a.yaw, 9)
  })

  it('zoom multiplies the player sensitivity (stock: sens x fov/90 x 1.2)', () => {
    const r = applyMouseLook(0, 0, -100, 0, (40 / 90) * 1.2, 5)
    expect(r.yaw).toBeCloseTo(100 * 0.022 * 5 * (40 / 90) * 1.2, 6)
  })
})
