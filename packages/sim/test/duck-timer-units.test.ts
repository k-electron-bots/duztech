import { describe, expect, it } from 'vitest'
import { commandDt, throttledMsec } from '../src/botcadence'
import { DT, TICK_RATE } from '../src/constants'

// Guard for the Math.round(dt * 1000) in the duck timer (movement.ts): the engine subtracts an integer cmd.msec (pm_shared.cpp:3103), so every dt
// the sim can pass must be a whole number of milliseconds up to float noise. A fractional dt would be hidden by the rounding, so this fails first.
const NOISE = 1e-9
describe('every dt the sim steps with is a whole number of milliseconds', () => {
  it('the Game default tick', () => {
    expect(TICK_RATE).toBe(100)
    expect(Math.abs(DT * 1000 - Math.round(DT * 1000))).toBeLessThan(NOISE)
  })
  it('bot command dt for every throttled msec 1-255 and arbitrary stamps', () => {
    for (let ms = 1; ms <= 255; ms++) {
      const dt = ms / 1000
      expect(Math.abs(dt * 1000 - ms)).toBeLessThan(NOISE)
    }
    for (let i = 0; i < 5000; i++) {
      const prev = i * 0.0137
      const now = prev + (i % 97) * 0.0031
      const ms = throttledMsec(now, prev)
      expect(Number.isInteger(ms)).toBe(true)
      const dt = commandDt(now, prev)
      if (dt !== undefined) expect(Math.abs(dt * 1000 - Math.round(dt * 1000))).toBeLessThan(NOISE)
    }
  })
})
