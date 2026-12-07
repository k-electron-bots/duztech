import { describe, expect, it } from 'vitest'
import { lookSpringStep, newLookSpring } from '../src/botspring'

// Hand-computed steps of CCSBot::UpdateLookAngles (cs_bot_vision.cpp:149-218), dt = 0.01 s.
describe('look spring', () => {
  it('idle yaw: accel clamps at 3000, vel 30 after one step, yaw 0.3; second step vel 60, yaw 0.9', () => {
    const s = newLookSpring()
    const a = lookSpringStep(s, 0, 0, 90, 0, false, 0.01)
    expect(a.yaw).toBeCloseTo(0.3, 9)
    expect(s.yawVel).toBeCloseTo(30, 9)
    const b = lookSpringStep(s, a.yaw, a.pitch, 90, 0, false, 0.01)
    expect(b.yaw).toBeCloseTo(0.9, 9)
    expect(s.yawVel).toBeCloseTo(60, 9)
  })
  it('unclamped step: diff 5, vel 0 -> accel 200*5 = 1000, vel 10, yaw 5 -> 0.1 along', () => {
    const s = newLookSpring()
    const a = lookSpringStep(s, 0, 0, 5, 0, false, 0.01)
    expect(s.yawVel).toBeCloseTo(10, 9)
    expect(a.yaw).toBeCloseTo(0.1, 9)
  })
  it('attacking uses stiffness 300 and damping 30: diff 5, vel 20 -> accel 1500-600 = 900, vel 29', () => {
    const s = newLookSpring()
    s.yawVel = 20
    lookSpringStep(s, 0, 0, 5, 0, true, 0.01)
    expect(s.yawVel).toBeCloseTo(29, 9)
    const t = newLookSpring()
    t.yawVel = 20
    lookSpringStep(t, 0, 0, 5, 0, false, 0.01) // 1000 - 500 = 500 -> 25
    expect(t.yawVel).toBeCloseTo(25, 9)
  })
  it('snaps and zeroes the velocity inside 1 deg, not at exactly 1', () => {
    const s = newLookSpring()
    s.yawVel = 40
    expect(lookSpringStep(s, 10, 0, 10.9, 0, false, 0.01).yaw).toBe(10.9)
    expect(s.yawVel).toBe(0)
    const u = newLookSpring()
    const r = lookSpringStep(u, 10, 0, 11, 0, false, 0.01)
    expect(r.yaw).not.toBe(11)
  })
  it('yaw takes the short way round the wrap', () => {
    const s = newLookSpring()
    const a = lookSpringStep(s, 170, 0, -170, 0, false, 0.01) // diff +20 -> accel 3000 clamp? 200*20=4000 -> 3000
    expect(s.yawVel).toBeCloseTo(30, 9)
    expect(a.yaw).toBeCloseTo(170.3, 9)
  })
  it('pitch has no snap and doubles the stiffness: diff 0.5 -> accel 2*200*0.5 = 200, vel 2', () => {
    const s = newLookSpring()
    const a = lookSpringStep(s, 0, 0, 0, 0.5, false, 0.01)
    expect(s.pitchVel).toBeCloseTo(2, 9)
    expect(a.pitch).toBeCloseTo(0.02, 9)
  })
  it('pitch clamps to +-89', () => {
    const s = newLookSpring()
    s.pitchVel = 1000
    expect(lookSpringStep(s, 0, 88.9, 0, 89, false, 0.01).pitch).toBe(89)
  })
})
