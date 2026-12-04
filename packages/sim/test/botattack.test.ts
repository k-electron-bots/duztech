import { describe, expect, it } from 'vitest'
import { TICK_RATE } from '../src/constants'
import { newAttack, attackStep } from '../src/botattack'
import { Rng } from '../src/rng'

function run(d: number, skill: number, knife = false, ticks = 6000, seed = 1) {
  const a = newAttack()
  const rng = new Rng(seed)
  const out = []
  for (let t = 0; t < ticks; t++) out.push(attackStep(a, rng, t, d, skill, knife))
  return out
}
const frac = (xs: boolean[]) => xs.filter(Boolean).length / xs.length

describe('attack movement', () => {
  it('a zero-skill bot never dodges', () => {
    const o = run(600, 0)
    expect(o.every((c) => c.side === 0 && !c.jump)).toBe(true)
  })
  it('no dodging beyond 2000u', () => {
    const o = run(2100, 1)
    expect(o.every((c) => c.side === 0 && !c.jump)).toBe(true)
  })
  it('a skilled bot dodges most of the time in a mid-range fight, with slides and jumps', () => {
    const o = run(600, 1)
    expect(frac(o.map((c) => c.side !== 0 || c.jump))).toBeGreaterThan(0.6)
    expect(o.some((c) => c.side === 1)).toBe(true)
    expect(o.some((c) => c.side === -1)).toBe(true)
    expect(o.some((c) => c.jump)).toBe(true)
  })
  it('dodge skill scales with skill, and knife users dodge more', () => {
    const lo = frac(run(600, 0.3).map((c) => c.side !== 0 || c.jump))
    const hi = frac(run(600, 0.9).map((c) => c.side !== 0 || c.jump))
    expect(hi).toBeGreaterThan(lo + 0.2)
    const k = frac(run(600, 0.3, true).map((c) => c.side !== 0 || c.jump))
    expect(k).toBeGreaterThan(lo + 0.15)
  })
  it('a move state holds between 0.3 s and 1 s', () => {
    const a = newAttack()
    const rng = new Rng(4)
    const starts: number[] = []
    for (let t = 0; t < 6000; t++) {
      attackStep(a, rng, t, 600, 1, false)
      if (starts[starts.length - 1] !== a.start) starts.push(a.start)
    }
    expect(starts.length).toBeGreaterThan(50)
    for (let i = 1; i < starts.length; i++) {
      const gap = starts[i] - starts[i - 1]
      expect(gap).toBeGreaterThanOrEqual(Math.round(0.3 * TICK_RATE))
      expect(gap).toBeLessThanOrEqual(Math.round(1 * TICK_RATE))
    }
  })
  it('a jump is a single press, never held across ticks', () => {
    const o = run(600, 1)
    expect(o.some((c) => c.jump)).toBe(true)
    for (let t = 1; t < o.length; t++) expect(o[t].jump && o[t - 1].jump).toBe(false)
  })
  it('crouch-holds only while standing still, about half the time at long range', () => {
    const far = run(900, 0)
    expect(frac(far.map((c) => c.duck))).toBeGreaterThan(0.42)
    expect(frac(far.map((c) => c.duck))).toBeLessThan(0.58)
    const near = run(400, 0)
    expect(frac(near.map((c) => c.duck))).toBeLessThan(0.25)
    for (const c of run(900, 0.6)) if (c.duck) expect(c.side === 0 && !c.jump).toBe(true)
  })
  it('closes in when far, backs off when close, holds between, with hysteresis band', () => {
    expect(run(900, 0, false, 5)[4].forward).toBe(1)
    expect(run(150, 0, false, 5)[4].forward).toBe(-1)
    expect(run(400, 0, false, 5)[4].forward).toBe(0)
    expect(run(500, 0, false, 5)[4].forward).toBe(0)
    expect(run(300, 0, false, 5)[4].forward).toBe(0)
  })
})
