import { describe, expect, it } from 'vitest'
import { applyMouseLook, MOUSE_SENS_BASE, MOUSE_SENS_MULT, PITCH_CLAMP } from '../src/look'

const SENS = MOUSE_SENS_BASE * MOUSE_SENS_MULT

describe('applyMouseLook', () => {
  it('moves yaw left when the mouse moves right (reference engine sign)', () => {
    const { yaw } = applyMouseLook(0, 0, 500, 0)
    expect(yaw).toBeCloseTo(-500 * SENS, 6)
  })

  it('moves pitch down (positive) when the mouse moves down', () => {
    const { pitch } = applyMouseLook(0, 0, 0, 300)
    expect(pitch).toBeCloseTo(300 * SENS, 6)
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
    expect(zoomed.yaw).toBeCloseTo(-100 * SENS * 0.4, 6)
    expect(zoomed.pitch).toBeCloseTo(100 * SENS * 0.4, 6)
  })
})
