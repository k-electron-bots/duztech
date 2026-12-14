import { describe, expect, it } from 'vitest'
import { EXTRAPOLATE_TICKS, TickClock, renderTickAt, sampleAt, viewTickAt } from '../src/interp'

// Row 1.72 / spec 009 S1. Entity interpolation on the SERVER tick timeline (10 ms per tick, snapshots every 5).
// Past the newest snapshot: linear extrapolation for at most 25 ticks (0.25 s), then hold. [U]: the cap is the
// Source cl_extrapolate_amount 0.25 default; the reference engine's client code is closed, so it is not verified for 1.6.
const P = (id: number, x: number, yaw = 0) => ({ id, pos: [x, 0, 0], yaw })
const snaps = [
  { tick: 100, players: [P(1, 0, 0)] },
  { tick: 105, players: [P(1, 50, 90)] },
  { tick: 110, players: [P(1, 100, 180)] },
]

describe('sampleAt', () => {
  it('is exact on a snapshot tick', () => {
    expect(sampleAt(snaps, 1, 105)?.pos[0]).toBe(50)
  })
  it('lerps position between two snapshots', () => {
    expect(sampleAt(snaps, 1, 102)?.pos[0]).toBeCloseTo(20, 9)
    expect(sampleAt(snaps, 1, 107.5)?.pos[0]).toBeCloseTo(75, 9)
  })
  it('interpolates yaw (was a 50 ms step)', () => {
    expect(sampleAt(snaps, 1, 102.5)?.yaw).toBeCloseTo(45, 9)
  })
  it('takes the short arc across the 360 wrap', () => {
    const w = [
      { tick: 0, players: [P(1, 0, 350)] },
      { tick: 5, players: [P(1, 0, 10)] },
    ]
    const y = sampleAt(w, 1, 2.5)?.yaw as number
    expect(((y % 360) + 360) % 360).toBeCloseTo(0, 9)
  })
  it('before the first snapshot returns the first', () => {
    expect(sampleAt(snaps, 1, 99)?.pos[0]).toBe(0)
  })
  it('extrapolates linearly past the newest snapshot', () => {
    expect(sampleAt(snaps, 1, 111)?.pos[0]).toBeCloseTo(110, 9)
  })
  it('extrapolation stops at 25 ticks: 25 moves, 26 holds', () => {
    expect(EXTRAPOLATE_TICKS).toBe(25)
    expect(sampleAt(snaps, 1, 135)?.pos[0]).toBeCloseTo(350, 9)
    expect(sampleAt(snaps, 1, 136)?.pos[0]).toBeCloseTo(350, 9)
    expect(sampleAt(snaps, 1, 500)?.pos[0]).toBeCloseTo(350, 9)
  })
  it('does not extrapolate yaw', () => {
    expect(sampleAt(snaps, 1, 115)?.yaw).toBe(180)
  })
  it('teleport over 300 units snaps to the newer snapshot', () => {
    const t = [
      { tick: 0, players: [P(1, 0)] },
      { tick: 5, players: [P(1, 300.01)] },
    ]
    expect(sampleAt(t, 1, 2)?.pos[0]).toBe(300.01)
    const ok = [
      { tick: 0, players: [P(1, 0)] },
      { tick: 5, players: [P(1, 300)] },
    ]
    expect(sampleAt(ok, 1, 2.5)?.pos[0]).toBeCloseTo(150, 9)
  })
  it('does not extrapolate across a teleport', () => {
    const t = [
      { tick: 0, players: [P(1, 0)] },
      { tick: 5, players: [P(1, 1000)] },
    ]
    expect(sampleAt(t, 1, 8)?.pos[0]).toBe(1000)
  })
  it('player missing from the newer snapshot is null; missing from the older snaps to the newer', () => {
    const m = [
      { tick: 0, players: [] as ReturnType<typeof P>[] },
      { tick: 5, players: [P(1, 40)] },
    ]
    expect(sampleAt(m, 1, 2)?.pos[0]).toBe(40)
    expect(sampleAt(m, 2, 2)).toBeNull()
  })
  it('empty buffer is null', () => {
    expect(sampleAt([], 1, 0)).toBeNull()
  })
})

describe('TickClock (maps the local clock to the server tick, smoothing arrival jitter)', () => {
  it('first snapshot sets the mapping exactly', () => {
    const c = new TickClock()
    c.onSnap(100, 5000)
    expect(c.tickAt(5000)).toBe(100)
    expect(c.tickAt(5100)).toBe(110)
  })
  it('a late snapshot slews at most 5 ms without jumping on arrival', () => {
    const c = new TickClock()
    c.onSnap(100, 5000)
    c.onSnap(105, 5090) // nominal 5050, 40 ms late
    expect(c.tickAt(5090)).toBeCloseTo(109, 9)
    expect(c.tickAt(5140)).toBeCloseTo(113.5, 9)
  })
  it('does not jerk a 250 u/s remote avatar when a snapshot lands between draw frames', () => {
    const c = new TickClock()
    const trail = Array.from({ length: 20 }, (_, i) => ({
      tick: 95 + i * 5,
      players: [P(1, i * 12.5)],
    }))
    c.onSnap(100, 5000)
    const draw = (ms: number) => sampleAt(trail, 1, viewTickAt(c, ms, 100))
    const x = (ms: number) => sampleAt(trail, 1, renderTickAt(c, ms, 100))?.pos[0] as number
    const before = x(5090)
    c.onSnap(105, 5090)
    expect(x(5090)).toBeCloseTo(before, 9)
    expect(x(5100) - before).toBeCloseTo(2.25, 9)
    expect(draw(5100)?.pos[0]).toBeLessThanOrEqual(x(5100))
  })

  it('keeps time increasing when multiple late snapshots arrive in a burst', () => {
    const c = new TickClock()
    c.onSnap(100, 5000)
    c.onSnap(105, 5090)
    const before = c.tickAt(5091)
    c.onSnap(110, 5091)
    c.onSnap(115, 5091)
    expect(c.tickAt(5091)).toBe(before)
    expect(c.tickAt(5092)).toBeGreaterThan(before)
    expect(c.tickAt(5101) - before).toBeCloseTo(1.1, 9)
  })

  it('converges to a steady shift with repeated samples', () => {
    const c = new TickClock()
    c.onSnap(0, 0)
    for (let i = 1; i <= 20; i++) c.onSnap(i * 5, i * 50 + 20)
    expect(c.tickAt(1020)).toBeCloseTo(100, 9)
  })
})

describe('sampleAt edge cases (review of #219)', () => {
  it('player only in the newest snapshot holds at its newest position, past the newest too', () => {
    const m = [
      { tick: 100, players: [] as ReturnType<typeof P>[] },
      { tick: 105, players: [P(1, 50, 30)] },
    ]
    expect(sampleAt(m, 1, 110)?.pos[0]).toBe(50)
    expect(sampleAt(m, 1, 110)?.yaw).toBe(30)
  })
  it('two snapshots with the same tick give a finite position, not NaN', () => {
    const d = [
      { tick: 0, players: [P(1, 0)] },
      { tick: 5, players: [P(1, 50)] },
      { tick: 5, players: [P(1, 60)] },
    ]
    expect(sampleAt(d, 1, 5)?.pos[0]).toBe(50)
  })
  it('two newest snapshots with the same tick: hold, no extrapolation', () => {
    const d = [
      { tick: 5, players: [P(1, 0)] },
      { tick: 5, players: [P(1, 50)] },
    ]
    expect(sampleAt(d, 1, 8)?.pos[0]).toBe(50)
  })
  it('z is extrapolated like x and y', () => {
    const z = [
      { tick: 0, players: [{ id: 1, pos: [0, 0, 10], yaw: 0 }] },
      { tick: 5, players: [{ id: 1, pos: [0, 0, 20], yaw: 0 }] },
    ]
    expect(sampleAt(z, 1, 10)?.pos[2]).toBeCloseTo(30, 9)
  })
})

describe('viewTickAt (the tick the shot is judged against: the one on screen)', () => {
  const clockAt = (tick: number, ms: number) => {
    const c = new TickClock()
    c.onSnap(tick, ms)
    return c
  }
  it('is the clock tick minus the interp delay', () => {
    expect(viewTickAt(clockAt(100, 5000), 5000, 100)).toBe(90)
    expect(viewTickAt(clockAt(100, 5000), 5010, 100)).toBe(91)
  })
  it('floors fractions', () => {
    expect(viewTickAt(clockAt(100, 5000), 5005, 100)).toBe(90) // 90.5
    expect(viewTickAt(clockAt(100, 5000), 5019, 100)).toBe(91) // 91.9
  })
  it('never goes below 0', () => {
    expect(viewTickAt(clockAt(5, 5000), 5000, 100)).toBe(0) // -5
    expect(viewTickAt(clockAt(10, 5000), 5000, 100)).toBe(0) // exactly 0
    expect(viewTickAt(clockAt(11, 5000), 5000, 100)).toBe(1)
  })
  it('after a reset (new room, tick restarts) the next snapshot sets the mapping again', () => {
    const c = clockAt(5000, 1000)
    c.onSnap(5005, 1050)
    c.reset()
    c.onSnap(20, 9000)
    expect(viewTickAt(c, 9000, 100)).toBe(10)
  })
  it('a snapshot feed with jitter keeps the view tick within 1 tick of steady', () => {
    const c = new TickClock()
    const jitter = [0, 30, -20, 40, 0, -10, 25]
    for (const [i, j] of jitter.entries()) c.onSnap(100 + i * 5, 5000 + i * 50 + j)
    expect(viewTickAt(c, 5000 + 6 * 50 + 25, 100)).toBeGreaterThanOrEqual(120)
    expect(viewTickAt(c, 5000 + 6 * 50 + 25, 100)).toBeLessThanOrEqual(123)
  })
})
