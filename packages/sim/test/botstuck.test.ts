import { describe, expect, it } from 'vitest'
import {
  newStuck,
  STUCK_SAMPLE_TICKS,
  STUCK_SAMPLES,
  STUCK_SPEED,
  stuckStep,
  UNSTUCK_RANGE,
} from '../src/botstuck'
import { Rng } from '../src/rng'
import type { Vec3 } from '../src/vec'

/** Run `n` ticks at a fixed position (or one that moves `v` u/s along x), returning the last wiggle seen. */
function run(
  s: ReturnType<typeof newStuck>,
  from: number,
  n: number,
  pos: () => Vec3,
  rng: Rng,
  crouch = false,
  air = false,
) {
  let last = null as ReturnType<typeof stuckStep>
  for (let t = from; t < from + n; t++) last = stuckStep(s, t, pos(), crouch, air, rng)
  return last
}
const WINDOW = STUCK_SAMPLE_TICKS * (STUCK_SAMPLES + 1)

describe('stuck monitor and wiggle [R]', () => {
  it('pins the [R] numbers and the [U] sample step', () => {
    expect([STUCK_SPEED, UNSTUCK_RANGE, STUCK_SAMPLES, STUCK_SAMPLE_TICKS]).toEqual([20, 75, 5, 10])
  })
  it('the newest sample does not decide alone: a fast sample judged last among still ones is still stuck', () => {
    const s = newStuck()
    const rng = new Rng(8)
    for (let t = 0; t <= 50; t++) stuckStep(s, t, [t === 50 ? 3 : 0, 0, 0], false, false, rng)
    expect(s.stuck).toBe(true)
  })
  it('old samples drop out: fast then still becomes stuck within five still samples', () => {
    const s = newStuck()
    const rng = new Rng(9)
    let x = 0
    for (let t = 0; t < 60; t++) {
      x += 0.25 // 25 u/s
      stuckStep(s, t, [x, 0, 0], false, false, rng)
    }
    expect(s.stuck).toBe(false)
    for (let t = 60; t < 130; t++) stuckStep(s, t, [x, 0, 0], false, false, rng)
    expect(s.stuck).toBe(true)
  })
  it('free again counts height too: 76u straight up is out of range', () => {
    const s = newStuck()
    const rng = new Rng(10)
    run(s, 0, 100, () => [0, 0, 0], rng)
    expect(s.stuck).toBe(true)
    run(s, 100, 20, () => [0, 0, UNSTUCK_RANGE + 1], rng)
    expect(s.stuck).toBe(false)
  })
  it('the first jump comes within 0.5 s of getting stuck, for any draw', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const s = newStuck()
      const rng = new Rng(seed)
      let began = -1
      let first = -1
      for (let t = 0; t < 200; t++) {
        const w = stuckStep(s, t, [0, 0, 0], false, false, rng)
        if (s.stuck && began < 0) began = t
        if (w?.jump && first < 0) first = t
      }
      expect(first - began).toBeLessThanOrEqual(50)
    }
  })
  it('a bot standing still is stuck after the sample window and wiggles', () => {
    const s = newStuck()
    const rng = new Rng(1)
    expect(run(s, 0, WINDOW - STUCK_SAMPLE_TICKS - 1, () => [0, 0, 0], rng)).toBeNull()
    expect(s.stuck).toBe(false)
    const w = run(s, WINDOW - STUCK_SAMPLE_TICKS - 1, STUCK_SAMPLE_TICKS + 2, () => [0, 0, 0], rng)
    expect(s.stuck).toBe(true)
    expect(w).not.toBeNull()
  })
  it('a bot moving at 25 u/s is not stuck, at 15 u/s it is (average under 20)', () => {
    for (const [v, stuck] of [
      [25, false],
      [15, true],
    ] as const) {
      const s = newStuck()
      const rng = new Rng(2)
      let x = 0
      for (let t = 0; t < 200; t++) {
        x += v / 100
        stuckStep(s, t, [x, 0, 0], false, false, rng)
      }
      expect(s.stuck).toBe(stuck)
    }
  })
  it('the speed is an average: one fast sample among slow ones still counts as stuck', () => {
    const s = newStuck()
    const rng = new Rng(3)
    let x = 0
    for (let t = 0; t < 100; t++) {
      if (t === 40) x += 3 // 30 u/s for one 0.1 s sample, the rest 0
      stuckStep(s, t, [x, 0, 0], false, false, rng)
    }
    expect(s.stuck).toBe(true)
  })
  it('height change counts in the speed unless airborne', () => {
    for (const [air, stuck] of [
      [false, false],
      [true, true],
    ] as const) {
      const s = newStuck()
      const rng = new Rng(4)
      let z = 0
      for (let t = 0; t < 200; t++) {
        z += 0.5 // 50 u/s straight up
        stuckStep(s, t, [0, 0, z], false, air, rng)
      }
      expect(s.stuck).toBe(stuck)
    }
  })
  it('free again only past 75u from the stuck spot, then the monitor starts over', () => {
    const s = newStuck()
    const rng = new Rng(5)
    run(s, 0, 100, () => [0, 0, 0], rng)
    expect(s.stuck).toBe(true)
    run(s, 100, 20, () => [UNSTUCK_RANGE, 0, 0], rng)
    expect(s.stuck).toBe(true)
    run(s, 120, 20, () => [UNSTUCK_RANGE + 1, 0, 0], rng)
    expect(s.stuck).toBe(false)
    expect(s.count).toBeLessThan(STUCK_SAMPLES)
  })
  it('crouching resets the monitor and gives no wiggle', () => {
    const s = newStuck()
    const rng = new Rng(6)
    run(s, 0, 100, () => [0, 0, 0], rng)
    expect(s.stuck).toBe(true)
    expect(run(s, 100, 1, () => [0, 0, 0], rng, true)).toBeNull()
    expect(s.stuck).toBe(false)
  })
  it('the wiggle holds one direction for 0.5 to 1.5 s, uses all four, and jumps first within 0.5 s then every 1 to 2 s', () => {
    const s = newStuck()
    const rng = new Rng(7)
    const jumps: number[] = []
    let began = -1
    for (let t = 0; t < 100; t++) {
      const w0 = stuckStep(s, t, [0, 0, 0], false, false, rng)
      if (s.stuck && began < 0) began = t
      if (w0?.jump) jumps.push(t)
    }
    const dirs = new Set<string>()
    const runs: number[] = []
    let cur = ''
    let len = 0
    let broken = false
    for (let t = 100; t < 100 + 6000; t++) {
      const w = stuckStep(s, t, [0, 0, 0], false, false, rng)
      if (!w) {
        // IsJumping: no wiggle for 1 s after a jump (cs_bot_pathfind.cpp:1521, bot.cpp:153-168)
        expect(t - (jumps[jumps.length - 1] as number)).toBeLessThan(100)
        broken = true // a path-driven gap: this run's length is not measured
        continue
      }
      const key = `${w.forward},${w.side}`
      dirs.add(key)
      if (key !== cur) {
        if (len && !broken) runs.push(len)
        broken = false
        cur = key
        len = 0
      }
      len++
      if (w.jump) jumps.push(t)
    }
    expect(dirs).toEqual(new Set(['0,-1', '0,1', '1,0', '-1,0']))
    expect((jumps[0] as number) - began).toBeLessThanOrEqual(50) // the first jump comes within 0.5 s of getting stuck
    for (let i = 1; i < jumps.length; i++) {
      const gap = (jumps[i] as number) - (jumps[i - 1] as number)
      expect(gap).toBeGreaterThanOrEqual(100)
      expect(gap).toBeLessThanOrEqual(200)
    }
    expect(jumps.length).toBeGreaterThan(30)
    // a held direction is at least 0.5 s unless the next draw repeats it (runs merge), so no run is shorter than 50
    for (const r of runs.slice(1, -1)) expect(r).toBeGreaterThanOrEqual(50)
  })
  it('no wiggle while IsJumping: 1 s after a jump, and up to 3 s while airborne (CBot::IsJumping)', () => {
    const mk = () => {
      const s = newStuck()
      const rng = new Rng(11)
      let t = 0
      let w = null as ReturnType<typeof stuckStep>
      for (; t < 400 && !w?.jump; t++) w = stuckStep(s, t, [0, 0, 0], false, false, rng)
      return { s, rng, t: t - 1 }
    }
    const a = mk()
    expect(stuckStep(a.s, a.t + 50, [0, 0, 0], false, false, a.rng)).toBeNull()
    expect(stuckStep(a.s, a.t + 99, [0, 0, 0], false, false, a.rng)).toBeNull()
    expect(stuckStep(a.s, a.t + 101, [0, 0, 0], false, false, a.rng)).not.toBeNull()
    const b = mk()
    expect(stuckStep(b.s, b.t + 150, [0, 0, 0], false, true, b.rng)).toBeNull()
    expect(stuckStep(b.s, b.t + 299, [0, 0, 0], false, true, b.rng)).toBeNull()
    expect(stuckStep(b.s, b.t + 301, [0, 0, 0], false, true, b.rng)).not.toBeNull()
  })
})
