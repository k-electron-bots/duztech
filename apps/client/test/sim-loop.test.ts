import { describe, expect, it } from 'vitest'
import { MAX_TICKS_PER_FRAME, TICK, TickAccumulator } from '../src/sim-loop'

// Pins the real accumulator wiring used by main.ts simTicks (extracted to src/sim-loop.ts):
// 10 ms ticks, remainder carried, MAX_TICKS_PER_FRAME guard, dropped time on overflow (row E31).
describe('TickAccumulator', () => {
  it('runs floor(dt/TICK) ticks and carries the remainder', () => {
    const a = new TickAccumulator()
    expect(a.advance(0.025, () => {})).toBe(2) // 25 ms -> 2 ticks, 5 ms carried
    expect(a.advance(0.006, () => {})).toBe(1) // 5+6=11 ms -> 1 tick, 1 ms carried
    expect(a.advance(0.009, () => {})).toBe(1) // 1+9=10 ms -> 1 tick
    expect(a.advance(0, () => {})).toBe(0)
  })

  it('runs at most MAX_TICKS_PER_FRAME per advance; the overflow stays in the accumulator', () => {
    const a = new TickAccumulator()
    let n = 0
    const ran = a.advance(0.5, () => n++)
    expect(ran).toBe(MAX_TICKS_PER_FRAME)
    expect(n).toBe(12)
    // The dropped time is NOT lost from the accumulator: the next calls keep catching up.
    let m = 0
    expect(a.advance(0, () => m++)).toBe(12)
    expect(a.advance(0, () => m++)).toBe(12)
    expect(a.advance(0, () => m++)).toBe(12)
    // Drain: 0.5 s = 50 ticks, minus up to 1 tick of float64 subtraction drift on `acc -= TICK`.
    a.advance(0, () => m++)
    a.advance(0, () => m++)
    expect(n + m).toBeGreaterThanOrEqual(49)
    expect(n + m).toBeLessThanOrEqual(50)
    expect(a.advance(0, () => {})).toBe(0)
  })

  it('TICK is the 100 Hz sim quantum', () => {
    expect(TICK).toBe(0.01)
  })
})
