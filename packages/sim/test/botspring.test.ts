import { describe, expect, it } from 'vitest'
import { lookSpringStep, newLookSpring } from '../src/botspring'

// Hand-computed steps of CCSBot::UpdateLookAngles (cs_bot_vision.cpp:149-218), dt = 1/30 s: UpdateLookAngles runs inside Upkeep with deltaT = g_flBotCommandInterval (cs_bot_vision.cpp:59, bot.h:34).
// SUPERSEDED: these pins were hand-computed at dt 0.01 s (the sim tick); every value below is the same arithmetic at the source interval.
const DT = 1 / 30
describe('look spring', () => {
  it('idle yaw: accel clamps at 3000, vel 100 after one step, yaw 3.333; second step vel 200, yaw 10', () => {
    const s = newLookSpring()
    const a = lookSpringStep(s, 0, 0, 90, 0, false, DT)
    expect(a.yaw).toBeCloseTo(100 / 30, 9)
    expect(s.yawVel).toBeCloseTo(100, 9)
    const b = lookSpringStep(s, a.yaw, a.pitch, 90, 0, false, DT)
    expect(b.yaw).toBeCloseTo(10, 9)
    expect(s.yawVel).toBeCloseTo(200, 9)
  })
  it('unclamped step: diff 5, vel 0 -> accel 200*5 = 1000, vel 33.33, yaw 1.111 along', () => {
    const s = newLookSpring()
    const a = lookSpringStep(s, 0, 0, 5, 0, false, DT)
    expect(s.yawVel).toBeCloseTo(1000 / 30, 9)
    expect(a.yaw).toBeCloseTo(1000 / 900, 9)
  })
  it('attacking uses stiffness 300 and damping 30: diff 5, vel 20 -> accel 1500-600 = 900, vel 50', () => {
    const s = newLookSpring()
    s.yawVel = 20
    lookSpringStep(s, 0, 0, 5, 0, true, DT)
    expect(s.yawVel).toBeCloseTo(20 + 900 / 30, 9)
    const t = newLookSpring()
    t.yawVel = 20
    lookSpringStep(t, 0, 0, 5, 0, false, DT) // 1000 - 500 = 500 -> 20 + 500/30
    expect(t.yawVel).toBeCloseTo(20 + 500 / 30, 9)
  })
  it('snaps and zeroes the velocity inside 1 deg, not at exactly 1', () => {
    const s = newLookSpring()
    s.yawVel = 40
    expect(lookSpringStep(s, 10, 0, 10.9, 0, false, DT).yaw).toBe(10.9)
    expect(s.yawVel).toBe(0)
    const u = newLookSpring()
    const r = lookSpringStep(u, 10, 0, 11, 0, false, DT)
    expect(r.yaw).not.toBe(11)
  })
  it('yaw takes the short way round the wrap', () => {
    const s = newLookSpring()
    const a = lookSpringStep(s, 170, 0, -170, 0, false, DT) // diff +20 -> accel 3000 clamp? 200*20=4000 -> 3000
    expect(s.yawVel).toBeCloseTo(100, 9)
    expect(a.yaw).toBeCloseTo(170 + 100 / 30, 9)
  })
  it('pitch has no snap and doubles the stiffness: diff 0.5 -> accel 2*200*0.5 = 200, vel 6.67', () => {
    const s = newLookSpring()
    const a = lookSpringStep(s, 0, 0, 0, 0.5, false, DT)
    expect(s.pitchVel).toBeCloseTo(200 / 30, 9)
    expect(a.pitch).toBeCloseTo(200 / 900, 9)
  })
  it('pitch clamps to +-89', () => {
    const s = newLookSpring()
    s.pitchVel = 1000
    expect(lookSpringStep(s, 0, 88.9, 0, 89, false, DT).pitch).toBe(89)
  })
})
