import { describe, expect, it } from 'vitest'
import { ambushing, attackStep, loseEnemy, newAttack } from '../src/botattack'
import { TICK_RATE } from '../src/constants'
import { Rng } from '../src/rng'

/** One fight per seed: `ticks` consecutive calls with the enemy in sight. */
function fight(
  d: number,
  skill: number,
  seed: number,
  knife = false,
  facing = true,
  moving = true,
  ticks = 300,
) {
  const a = newAttack()
  const rng = new Rng(seed)
  const out = []
  const starts: number[] = []
  for (let t = 0; t < ticks; t++) {
    out.push(attackStep(a, rng, t + 100, d, skill, knife, facing, moving))
    if (starts[starts.length - 1] !== a.start) starts.push(a.start)
  }
  return { out, starts, a }
}
const fights = (d: number, skill: number, n = 300, knife = false, facing = true, moving = true) =>
  Array.from({ length: n }, (_, i) => fight(d, skill, i + 1, knife, facing, moving))
const dodged = (f: { out: { side: number; jump: boolean }[] }) =>
  f.out.some((c) => c.side !== 0 || c.jump)
const frac = (xs: boolean[]) => xs.filter(Boolean).length / xs.length

describe('attack movement', () => {
  it('a zero-skill bot never dodges', () => {
    for (const f of fights(600, 0, 50)) expect(dodged(f)).toBe(false)
  })
  it('no dodging beyond 2000u', () => {
    for (const f of fights(2100, 1, 50)) expect(dodged(f)).toBe(false)
  })
  it('dodging is rolled once per fight: a fight either dodges in every state or never', () => {
    const fs = fights(600, 0.6)
    const rate = frac(fs.map(dodged))
    expect(rate).toBeGreaterThan(0.4)
    expect(rate).toBeLessThan(0.56) // 0.8 x 0.6 = 0.48
    for (const f of fs) {
      const states = new Set<number>()
      for (let i = 0; i < f.out.length; i++) if (f.starts.includes(i + 100)) states.add(i)
      if (dodged(f))
        for (const i of states) expect(f.out[i]?.side !== 0 || f.out[i]?.jump).toBe(true)
    }
  })
  it('dodge skill scales with skill, and knife users dodge more', () => {
    const lo = frac(fights(600, 0.3).map(dodged))
    const hi = frac(fights(600, 0.9).map(dodged))
    expect(hi).toBeGreaterThan(lo + 0.3)
    expect(frac(fights(600, 0.3, 300, true).map(dodged))).toBeGreaterThan(lo + 0.15)
  })
  it('a dodging fight slides both ways and a state never repeats the one before', () => {
    const f = fight(600, 1, 3, false, true, true, 3000)
    const sides: number[] = []
    for (let i = 0; i < f.out.length; i++)
      if (f.starts.includes(i + 100) && !f.out[i]?.jump) sides.push(f.out[i]?.side)
    expect(sides.some((s) => s === 1) && sides.some((s) => s === -1)).toBe(true)
    for (let i = 1; i < sides.length; i++) expect(sides[i]).not.toBe(sides[i - 1])
  })
  it('a jump only opens a fight, needs skill above 0.5 and movement, and is about a third', () => {
    const fs = fights(600, 1)
    let first = 0
    for (const f of fs) {
      const js = f.out.map((c, i) => (c.jump ? i : -1)).filter((i) => i >= 0)
      expect(js.length).toBeLessThanOrEqual(1)
      if (js.length) {
        expect(js[0]).toBe(0)
        first++
      }
    }
    const share = first / fs.filter(dodged).length // of the fights that dodge
    expect(share).toBeGreaterThan(0.25)
    expect(share).toBeLessThan(0.42)
    for (const f of fights(600, 0.5)) expect(f.out.some((c) => c.jump)).toBe(false)
    for (const f of fights(600, 1, 60, false, true, false))
      expect(f.out.some((c) => c.jump)).toBe(false)
  })
  it('no dodging while the enemy faces away', () => {
    for (const f of fights(600, 1, 60, false, false)) expect(dodged(f)).toBe(false)
  })
  it('a move state holds between 0.3 s and 1 s', () => {
    const f = fight(600, 1, 4, false, true, true, 6000)
    expect(f.starts.length).toBeGreaterThan(50)
    for (let i = 1; i < f.starts.length; i++) {
      const gap = (f.starts[i] as number) - (f.starts[i - 1] as number)
      expect(gap).toBeGreaterThanOrEqual(Math.round(0.3 * TICK_RATE))
      expect(gap).toBeLessThanOrEqual(Math.round(1 * TICK_RATE))
    }
  })
  it('a jump is a single press, never held across ticks', () => {
    for (const f of fights(600, 1, 60))
      for (let t = 1; t < f.out.length; t++)
        expect(f.out[t]?.jump && f.out[t - 1]?.jump).toBe(false)
  })
  it('crouch-hold is rolled once per fight, holds the whole fight, about half the time at long range', () => {
    const far = fights(900, 0)
    const r = frac(far.map((f) => f.out[0]?.duck))
    expect(r).toBeGreaterThan(0.42)
    expect(r).toBeLessThan(0.58)
    for (const f of far) expect(f.out.every((c) => c.duck === f.out[0]?.duck)).toBe(true)
    const near = frac(fights(400, 0).map((f) => f.out[0]?.duck))
    expect(near).toBeLessThan(0.18) // 0.2 x (1 - aggression) = 0.1
    expect(near).toBeGreaterThan(0.03)
    for (const f of fights(900, 0.6))
      for (const c of f.out)
        if (c.duck) expect(c.side === 0 && !c.jump && c.forward === 0).toBe(true)
  })
  it('a new fight after a gap in sight rolls again', () => {
    const a = newAttack()
    const rng = new Rng(9)
    const ducks = new Set<boolean>()
    for (let k = 0; k < 40; k++) ducks.add(attackStep(a, rng, k * 1000, 900, 0, false).duck)
    expect(ducks.size).toBe(2)
  })
  it('closes in when far, backs off when close, holds between, for a bot under skill 0.66', () => {
    const at = (d: number) =>
      fights(d, 0, 40)
        .filter((f) => !f.out[0]?.duck)
        .map((f) => f.out[4]?.forward)
    expect(at(900).every((x) => x === 1)).toBe(true)
    expect(at(150).every((x) => x === -1)).toBe(true)
    expect(at(400).every((x) => x === 0)).toBe(true)
    expect(at(500).every((x) => x === 0)).toBe(true)
    expect(at(300).every((x) => x === 0)).toBe(true)
    expect(at(526).every((x) => x === 1)).toBe(true)
    expect(at(274).every((x) => x === -1)).toBe(true)
  })
  it('a bot at skill 0.66 or more has no forward/back band', () => {
    for (const f of fights(150, 0.7, 40)) expect(f.out.every((c) => c.forward === 0)).toBe(true)
    for (const f of fights(900, 1, 40)) expect(f.out.every((c) => c.forward === 0)).toBe(true)
  })
})

describe('retreat and ambush', () => {
  /** Run one continuous fight at 450u (inside the hold band, so only a retreat can make forward -1). */
  function fight(skill: number, outnumbered: boolean, seed = 1, secs = 30) {
    const a = newAttack()
    const rng = new Rng(seed)
    const back: boolean[] = []
    for (let t = 0; t < secs * TICK_RATE; t++)
      back.push(
        attackStep(a, rng, t, 450, skill, false, true, true, { seenFor: t, outnumbered })
          .forward === -1,
      )
    return back
  }
  const firstTrue = (xs: boolean[]) => xs.indexOf(true)
  const runLen = (xs: boolean[], from: number) => {
    let n = 0
    while (from + n < xs.length && xs[from + n]) n++
    return n
  }

  it('a bot pinned in one fight for 7 to 10 s falls back for 3 to 15 s', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const back = fight(0.8, false, seed, 28)
      const at = firstTrue(back)
      expect(at).toBeGreaterThanOrEqual(7 * TICK_RATE)
      expect(at).toBeLessThanOrEqual(10 * TICK_RATE + 1)
      const len = runLen(back, at)
      expect(len).toBeGreaterThanOrEqual(3 * TICK_RATE)
      expect(len).toBeLessThanOrEqual(15 * TICK_RATE)
    }
  })

  it('an outnumbered coward falls back at once; a confident bot does not', () => {
    expect(firstTrue(fight(0.2, true))).toBeLessThanOrEqual(1)
    expect(firstTrue(fight(0.8, true))).toBeGreaterThanOrEqual(7 * TICK_RATE)
    expect(firstTrue(fight(0.2, false))).toBeGreaterThanOrEqual(7 * TICK_RATE)
    // One fall-back per fight: the outnumbered trigger does not re-arm when the first one ends.
    const back = fight(0.2, true, 3, 40)
    let runs = 0
    for (let t = 0; t < back.length; t++) if (back[t] && !back[t - 1]) runs++
    expect(runs).toBe(1)
    expect(back.filter(Boolean).length).toBeLessThanOrEqual(15 * TICK_RATE)
  })

  it('a new fight (seenFor back to 0) starts a fresh pin clock', () => {
    const a = newAttack()
    const rng = new Rng(3)
    for (let t = 0; t < 12 * TICK_RATE; t++)
      attackStep(a, rng, t, 450, 0.8, false, true, true, { seenFor: t, outnumbered: false })
    const base = 12 * TICK_RATE
    let early = false
    for (let k = 0; k < 5 * TICK_RATE; k++)
      if (
        attackStep(a, rng, base + 20 * TICK_RATE + k, 450, 0.8, false, true, true, {
          seenFor: k,
          outnumbered: false,
        }).forward === -1
      )
        early = true
    expect(early).toBe(false)
  })

  it('after losing the enemy a bot ambushes about a third of the time, for 3 to 15 s', () => {
    let n = 0
    const trials = 600
    for (let s = 1; s <= trials; s++) {
      const a = newAttack()
      const rng = new Rng(s)
      loseEnemy(a, rng, 100)
      if (!ambushing(a, 100)) continue
      n++
      expect(ambushing(a, 100 + 3 * TICK_RATE - 1)).toBe(true)
      expect(ambushing(a, 100 + 15 * TICK_RATE + 1)).toBe(false)
    }
    expect(n / trials).toBeGreaterThan(0.27)
    expect(n / trials).toBeLessThan(0.39)
  })

  it('a retreat ends a crouch-hold', () => {
    let seen = 0
    for (let seed = 1; seed <= 40; seed++) {
      const a = newAttack()
      const rng = new Rng(seed)
      let ducked = false
      for (let t = 0; t < 12 * TICK_RATE; t++) {
        const m = attackStep(a, rng, t, 900, 0.1, false, true, true, {
          seenFor: t,
          outnumbered: false,
        })
        if (t < 7 * TICK_RATE && t > 0 && m.duck) ducked = true
        if (ducked && t < a.retreatUntil) expect(m.duck).toBe(false)
        if (ducked && t === 7 * TICK_RATE - 1) seen++
      }
    }
    expect(seen).toBeGreaterThan(5)
  })
})
