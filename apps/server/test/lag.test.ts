import { describe, expect, it, vi } from 'vitest'
import { makeLag, mulberry32 } from '../src/lag'

// Rows E27/E28 (tooling): packet-loss and jitter injectors on the real transport, deterministic
// per stream via a seeded PRNG. Unit pins drive the injector with a fake timer so the exact
// delay/drop sequences are asserted without wall-clock flakiness.

describe('E27/E28 lag injector (unit, deterministic)', () => {
  it('E27: seeded loss drops the same messages on every run', () => {
    const runPattern = () => {
      const lag = makeLag({ lossRate: 0.5, seed: 7 })
      const delivered: number[] = []
      vi.useFakeTimers()
      for (let i = 0; i < 20; i++) lag.outbound(() => delivered.push(i))
      vi.runAllTimers()
      vi.useRealTimers()
      return delivered
    }
    const a = runPattern()
    const b = runPattern()
    expect(a).toEqual(b) // deterministic for the seed
    expect(a.length).toBeGreaterThan(0) // some delivered
    expect(a.length).toBeLessThan(20) // some dropped
    expect(a).toEqual([...a].sort((x, y) => x - y)) // delivery order preserved
  })

  it('E27: lossRate 1 drops everything, 0 drops nothing', () => {
    vi.useFakeTimers()
    const all = makeLag({ lossRate: 1 })
    let n = 0
    all.inbound(() => n++)
    all.outbound(() => n++)
    vi.runAllTimers()
    expect(n).toBe(0)
    const none = makeLag({ lossRate: 0 })
    none.inbound(() => n++)
    vi.runAllTimers()
    expect(n).toBe(1)
    vi.useRealTimers()
  })

  it('E28: jitter adds a seeded variable delay on top of the base latency', () => {
    const delays = (seed: number) => {
      const lag = makeLag({ latencyMs: 50, jitterMs: 40, seed })
      const d: number[] = []
      vi.useFakeTimers()
      const orig = globalThis.setTimeout
      vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void, ms?: number) => {
        d.push(ms ?? -1)
        return orig(fn, 0)
      }) as typeof setTimeout)
      for (let i = 0; i < 10; i++) lag.outbound(() => {})
      vi.runAllTimers()
      vi.restoreAllMocks()
      vi.useRealTimers()
      return d
    }
    const a = delays(3)
    const b = delays(3)
    expect(a).toEqual(b) // deterministic for the seed
    for (const ms of a) {
      expect(ms).toBeGreaterThanOrEqual(50) // base latency is the floor
      expect(ms).toBeLessThan(90) // base + jitter is the cap
    }
    expect(new Set(a).size).toBeGreaterThan(1) // actually varies
  })

  it('E26 base: fixed latency with no loss/jitter stays FIFO and exact', () => {
    const lag = makeLag({ latencyMs: 50 })
    const seen: number[] = []
    vi.useFakeTimers()
    for (let i = 0; i < 5; i++) lag.inbound(() => seen.push(i))
    vi.advanceTimersByTime(49)
    expect(seen).toEqual([])
    vi.advanceTimersByTime(1)
    expect(seen).toEqual([0, 1, 2, 3, 4])
    vi.useRealTimers()
  })

  it('inbound and outbound draw from independent seeded streams', () => {
    // Interleaving outbound calls must not shift the inbound sequence (per-direction PRNGs).
    const cap = (fn: () => void): number => {
      let ms = -1
      const orig = globalThis.setTimeout
      vi.spyOn(globalThis, 'setTimeout').mockImplementationOnce(((f: () => void, m?: number) => {
        ms = m ?? -1
        return orig(f, 0)
      }) as typeof setTimeout)
      fn()
      vi.restoreAllMocks()
      return ms
    }
    const seq = (interleave: boolean) => {
      const lag = makeLag({ jitterMs: 100, seed: 11 })
      const din: number[] = []
      for (let i = 0; i < 8; i++) {
        din.push(cap(() => lag.inbound(() => {})))
        if (interleave) cap(() => lag.outbound(() => {}))
      }
      return din
    }
    expect(seq(true)).toEqual(seq(false))
  })

  it('pins the exact PRNG sequence (guards an accidental mulberry32 change)', () => {
    // Hard-coded vectors, generated once from mulberry32 and frozen here (reviewer #285.2):
    const r = mulberry32(1)
    expect([r(), r(), r(), r(), r()]).toEqual([
      0.6270739405881613, 0.002735721180215478, 0.5274470399599522, 0.9810509674716741,
      0.9683778982143849,
    ])
    // First outbound delay of makeLag({ latencyMs: 50, jitterMs: 40, seed: 3 }):
    const lag = makeLag({ latencyMs: 50, jitterMs: 40, seed: 3 })
    let ms = -1
    const orig = globalThis.setTimeout
    vi.spyOn(globalThis, 'setTimeout').mockImplementationOnce(((f: () => void, m?: number) => {
      ms = m ?? -1
      return orig(f, 0)
    }) as typeof setTimeout)
    lag.outbound(() => {})
    vi.restoreAllMocks()
    expect(ms).toBeCloseTo(56.25180679373443, 10)
  })

  it('E28: jitter can break FIFO within a stream (the reorder the row claims)', () => {
    // Seeded draws for seed 1 outbound: 0.9236 then 0.3330 -> the second message gets the
    // shorter delay and is delivered first, like a real network.
    const lag = makeLag({ jitterMs: 100, seed: 1 })
    const order: string[] = []
    vi.useFakeTimers()
    lag.outbound(() => order.push('first-sent'))
    lag.outbound(() => order.push('second-sent'))
    vi.runAllTimers()
    vi.useRealTimers()
    expect(order).toEqual(['second-sent', 'first-sent'])
  })
})
