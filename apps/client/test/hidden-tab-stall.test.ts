import { describe, expect, it } from 'vitest'
import { MAX_FRAME_DT, MAX_TICKS_PER_FRAME, TICK, TickAccumulator } from '../src/sim-loop'

// Row E31: hidden-tab and frame-stall behavior, CLIENT timing side. The row's claims were
// INFERRED from code read; this file measures them against the REAL TickAccumulator and the
// REAL caller clamp: MAX_FRAME_DT is exported by sim-loop.ts and used by frame() in main.ts,
// so changing the clamp turns these tests red.
//
// Measured corrections to the row's inferred claims:
// - The drop threshold is 10 fps, not "~8 fps": the caller clamps dt at 0.1 s, so every frame
//   credits at most 10 ticks; below 10 fps real time outpaces credited time (slow-motion).
// - The 12-tick accumulator guard NEVER binds in production: residue after a drain is < 1 tick
//   (10 ms) and the clamp adds at most 0.1 s, so an advance never holds 12 ticks of credit.
//   The guard is reachable only if the caller's clamp changes. The inertness claim rests on
//   the shared MAX_FRAME_DT constant above plus the two halves of the guard test below
//   (never reached under the clamp, binds at MAX_TICKS_PER_FRAME without it); the reviewer
//   additionally verified it by mutation (MAX_TICKS_PER_FRAME 12 -> 8 fails all 4 tests).

const clamp = (dt: number) => Math.min(dt, MAX_FRAME_DT) // the same constant frame() applies

describe('E31 client timing: hidden tab and frame stalls', () => {
  it('hidden tab: a 60 s absence credits exactly one clamped frame (0.1 s) on resume', () => {
    const acc = new TickAccumulator()
    let ticks = 0
    // rAF stopped for 60 s (no advance calls at all), then one frame fires.
    const ran = acc.advance(clamp(60), () => ticks++)
    expect(ran).toBe(10) // 0.1 s credited, 59.9 s of sim time dropped
    expect(ticks).toBe(10)
  })

  it('a 200 ms stall credits 0.1 s and drops the other 0.1 s', () => {
    const acc = new TickAccumulator()
    let ticks = 0
    expect(acc.advance(clamp(0.2), () => ticks++)).toBe(10)
    expect(ticks).toBe(10)
    // And the next normal frame does not recover the dropped time.
    expect(acc.advance(clamp(1 / 60), () => ticks++)).toBe(1)
    expect(ticks).toBe(11)
  })

  it('sustained 8 fps runs the sim at 80% speed; 12 fps runs full speed', () => {
    const slow = new TickAccumulator()
    let slowTicks = 0
    for (let i = 0; i < 40; i++) slow.advance(clamp(1 / 8), () => slowTicks++) // 5 s real
    expect(slowTicks).toBe(400) // 4.0 s of sim = 80% of real time
    const fast = new TickAccumulator()
    let fastTicks = 0
    for (let i = 0; i < 60; i++) fast.advance(clamp(1 / 12), () => fastTicks++) // 5 s real
    // Full speed within float precision: 500 ticks ideal, the accumulator's double residue
    // leaves the last tick just under the boundary (observed 499, deficit < 1 tick in 5 s).
    // A bound, not an exact pin.
    expect(fastTicks).toBeGreaterThanOrEqual(499)
  })

  it('the 12-tick guard is inert under the caller clamp (max 10 ticks per frame)', () => {
    const acc = new TickAccumulator()
    let ticks = 0
    // Worst production case: clamp(0.1) every frame, residue < 1 tick.
    for (let i = 0; i < 100; i++) acc.advance(clamp(0.1), () => ticks++)
    expect(ticks).toBe(1000) // exactly 10 per frame, guard never reached
    // Directly (no clamp): the guard binds at MAX_TICKS_PER_FRAME and drops the rest.
    const raw = new TickAccumulator()
    let rawTicks = 0
    const ran = raw.advance(0.5, () => rawTicks++)
    expect(ran).toBe(MAX_TICKS_PER_FRAME)
    expect(rawTicks).toBe(12) // 0.38 s dropped in one advance
    // Sanity: TICK really is 10 ms (the numbers above rest on it).
    expect(TICK).toBeCloseTo(0.01, 10)
  })
})
