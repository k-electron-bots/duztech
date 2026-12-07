import { describe, expect, it } from 'vitest'
import { adjustSafeTicks, safeTimeTicks } from '../src/botcamp'

// CCSBot::AdjustSafeTime (cs_bot.cpp:839-846) [R]: lowers only, to elapsed - 2 s.
describe('AdjustSafeTime', () => {
  const safe = safeTimeTicks(0.5) // 17.5 s
  it('lowers to elapsed minus 2 s when the threat comes before the safe time ends', () => {
    expect(adjustSafeTicks(safe, 500)).toBe(300)
  })
  it('never raises: a threat after the safe time leaves it alone', () => {
    expect(adjustSafeTicks(300, 500)).toBe(300)
    expect(adjustSafeTicks(500, 500)).toBe(500) // strict: equal is not lowered
  })
  it('elapsed is negative in freeze time, so safe time drops below zero', () => {
    expect(adjustSafeTicks(safe, -100)).toBe(-300)
  })
})
