import { describe, expect, it } from 'vitest'
import { JAM_DETECT_TICKS, jamStep, newJam } from '../src/botjam'

// jamStep runs once per full think (12 ticks apart at real cadence, bot.cpp:65-80). The detector window is JAM_DETECT_TICKS ticks, so a
// pushing, slow, blocked bot starts its sidestep at the same elapsed tick whatever the call rate (within one Update). Before this
// the detector counted calls: 30 calls = 360 ticks, 12x slower in game time (seed 6 of bot-body-jam, a 5-bot corridor pile-up). [U]
const UPDATE = 12
function firstSidestep(step: number): number {
  const j = newJam()
  for (let t = 0; t < 2000; t += step) {
    const o = jamStep(j, t, true, 0, true)
    if (o.side !== 0 || o.forward !== null) return t
  }
  return -1
}
describe('body-jam detector window is elapsed ticks', () => {
  it('every 12 ticks starts the sidestep within one Update of every tick', () => {
    const every = firstSidestep(1)
    expect(every).toBeGreaterThanOrEqual(JAM_DETECT_TICKS - 1)
    const upd = firstSidestep(UPDATE)
    expect(upd).toBeGreaterThan(0)
    expect(Math.abs(upd - every)).toBeLessThanOrEqual(UPDATE)
  })
  it('a bot that stops pushing resets the window at any call rate', () => {
    const j = newJam()
    for (let t = 0; t < 24; t += UPDATE) jamStep(j, t, true, 0, true)
    expect(jamStep(j, 24, false, 0, true).side).toBe(0)
    expect(j.ticks).toBe(0)
  })
  it('a gap over 13 ticks (death, freeze, a sidestep phase) counts as 1 tick, not as blocked time: a 40-tick gap adds 1', () => {
    const j = newJam()
    jamStep(j, 0, true, 0, true)
    jamStep(j, 40, true, 0, true)
    expect(j.ticks).toBe(2) // 1 for the first call, 1 (not 40) for the call after the gap
    expect(jamStep(j, 40 + UPDATE, true, 0, true).side).toBe(0)
    expect(j.ticks).toBe(2 + UPDATE)
  })
})
