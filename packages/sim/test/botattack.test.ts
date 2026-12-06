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
  it('dodging is rolled once per fight: 80 x skill of the fights, and a fight that rolled none never moves sideways', () => {
    const fs = fights(600, 0.6)
    const rate = frac(fs.map((f) => f.a.dodges))
    expect(rate).toBeGreaterThan(0.4)
    expect(rate).toBeLessThan(0.56) // 0.8 x 0.6 = 0.48
    for (const f of fs) if (!f.a.dodges) expect(dodged(f)).toBe(false)
  })
  it('dodge skill scales with skill, and knife users dodge more', () => {
    const rate = (skill: number, knife = false) =>
      frac(fights(600, skill, 300, knife).map((f) => f.a.dodges))
    const lo = rate(0.3)
    const hi = rate(0.9)
    expect(hi).toBeGreaterThan(lo + 0.3)
    expect(rate(0.3, true)).toBeGreaterThan(lo + 0.15)
  })
  it('dodging fights slide both ways, and a state never repeats the one before', () => {
    let left = 0
    let right = 0
    for (let seed = 1; seed <= 60; seed++) {
      const f = fight(600, 1, seed, false, true, true, 3000)
      if (!f.a.dodges || f.a.crouchHold) continue
      const states: number[] = []
      for (let i = 0; i < f.out.length; i++)
        if (f.starts.includes(i + 100)) states.push(f.out[i]?.side as number)
      for (const sd of states) {
        if (sd === -1) left++
        if (sd === 1) right++
      }
    }
    expect(left).toBeGreaterThan(50)
    expect(right).toBeGreaterThan(50)
  })
  it('a jump only opens a fight, needs skill above 0.5 and movement, and is about a twelfth of the dodging fights', () => {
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
    expect(share).toBeGreaterThan(0.05)
    expect(share).toBeLessThan(0.12)
    for (const f of fights(600, 0.5)) expect(f.out.some((c) => c.jump)).toBe(false)
    for (const f of fights(600, 1, 60, false, true, false))
      expect(f.out.some((c) => c.jump)).toBe(false)
  })
  it('no dodging while the enemy faces away', () => {
    for (const f of fights(600, 1, 60, false, false)) expect(dodged(f)).toBe(false)
  })
  it('a move state holds between 0.3 s and 1 s', () => {
    let total = 0
    for (let seed = 1; seed <= 40; seed++) {
      const f = fight(600, 1, seed, false, true, true, 650) // before the 7 s pin
      if (!f.a.dodges || f.a.crouchHold) continue
      total += f.starts.length
      for (let i = 1; i < f.starts.length; i++) {
        const gap = (f.starts[i] as number) - (f.starts[i - 1] as number)
        expect(gap).toBeGreaterThanOrEqual(Math.round(0.3 * TICK_RATE))
        expect(gap).toBeLessThanOrEqual(Math.round(1 * TICK_RATE))
      }
    }
    expect(total).toBeGreaterThan(100)
  })
  it('a jump is a single press, never held across ticks', () => {
    for (const f of fights(600, 1, 60))
      for (let t = 1; t < f.out.length; t++)
        expect(f.out[t]?.jump && f.out[t - 1]?.jump).toBe(false)
  })
  it('crouch-hold is rolled once per fight and held the whole fight, about half the time at long range', () => {
    const far = fights(900, 0)
    const r = frac(far.map((f) => f.out[0]?.duck))
    expect(r).toBeGreaterThan(0.42)
    expect(r).toBeLessThan(0.58)
    for (const f of far) expect(f.out.every((c) => c.duck === f.out[0]?.duck)).toBe(true)
    const near = frac(fights(400, 0).map((f) => f.out[0]?.duck))
    expect(near).toBeLessThan(0.18) // 0.2 x (1 - aggression) = 0.1
    expect(near).toBeGreaterThan(0.03)
  })
  it('the crouch roll does not depend on the dodge roll (attack.cpp:52-105): skill 1 still crouches half the time far away', () => {
    const r = frac(fights(900, 1, 400).map((f) => f.out[0]?.duck))
    expect(r).toBeGreaterThan(0.42)
    expect(r).toBeLessThan(0.58)
  })
  it('a crouch-holding bot never moves, even when its dodge roll succeeded', () => {
    let both = 0
    for (const f of fights(900, 1, 400)) {
      if (f.a.crouchHold && f.a.dodges) both++
      if (f.a.crouchHold)
        for (const c of f.out) expect(c.side === 0 && !c.jump && c.forward === 0).toBe(true)
    }
    expect(both).toBeGreaterThan(50)
  })
  it('a sniper crouches half the time at any range, and never dodges', () => {
    let crouched = 0
    for (let s = 1; s <= 400; s++) {
      const a = newAttack()
      const rng = new Rng(s)
      for (let t = 0; t < 200; t++) {
        const m = attackStep(a, rng, t + 100, 300, 1, false, true, true, {
          outnumbered: false,
          sniper: true,
        })
        expect(m.side === 0 && !m.jump).toBe(true)
      }
      if (a.crouchHold) crouched++
    }
    expect(crouched / 400).toBeGreaterThan(0.42)
    expect(crouched / 400).toBeLessThan(0.58)
  })
  it('a new fight after a gap in sight rolls again', () => {
    const a = newAttack()
    const rng = new Rng(9)
    const ducks = new Set<boolean>()
    for (let k = 0; k < 40; k++) ducks.add(attackStep(a, rng, k * 1000, 900, 0, false).duck)
    expect(ducks.size).toBe(2)
  })
  it('the range band belongs to the dodge block: only a dodging, standing bot under skill 0.66 moves in it', () => {
    const band = (d: number, skill: number) =>
      fights(d, skill, 800)
        .filter((f) => f.a.dodges && !f.a.crouchHold)
        .map((f) => f.out[4]?.forward)
    expect(band(900, 0.3).length).toBeGreaterThan(20)
    expect(band(900, 0.3).every((x) => x === 1)).toBe(true)
    expect(band(150, 0.3).every((x) => x === -1)).toBe(true)
    expect(band(400, 0.3).every((x) => x === 0)).toBe(true)
    expect(band(526, 0.3).every((x) => x === 1)).toBe(true)
    expect(band(525, 0.3).every((x) => x === 0)).toBe(true)
    expect(band(275, 0.3).every((x) => x === 0)).toBe(true)
    expect(band(274, 0.3).every((x) => x === -1)).toBe(true)
    // A bot that rolled no dodge stands still at any range.
    for (const d of [150, 400, 900])
      for (const f of fights(d, 0.3, 300).filter((g) => !g.a.dodges && !g.a.crouchHold))
        expect(f.out.every((c) => c.forward === 0)).toBe(true)
  })
  it('a bot at skill 0.66 or more has no forward/back band, and 0.65 does', () => {
    for (const f of fights(150, 0.7, 40)) expect(f.out.every((c) => c.forward === 0)).toBe(true)
    for (const f of fights(900, 1, 40)) expect(f.out.every((c) => c.forward === 0)).toBe(true)
    const f65 = fights(900, 0.65, 800).filter((f) => f.a.dodges && !f.a.crouchHold)
    expect(f65.length).toBeGreaterThan(10)
    expect(f65.every((f) => f.out[4]?.forward === 1)).toBe(true)
    const f66 = fights(900, 0.66, 800).filter((f) => f.a.dodges && !f.a.crouchHold)
    expect(f66.every((f) => f.out[4]?.forward === 0)).toBe(true)
  })
})

/** A rng that always returns v (range() too): boundary rolls for the per-fight decisions. */
const constRng = (v: number) =>
  ({ next: () => v, range: (lo: number, hi: number) => lo + (hi - lo) * v }) as unknown as Rng
const first = (
  skill: number,
  v: number,
  knife = false,
  ctx: Parameters<typeof attackStep>[8] = { outnumbered: false },
  dist = 600,
) => {
  const a = newAttack()
  attackStep(a, constRng(v), 100, dist, skill, knife, true, true, ctx)
  return a
}

describe('the per-fight rolls, at their literal boundaries (attack.cpp:120-139)', () => {
  it('dodge chance is 80 x skill: skill 0.5 gives 40, strict less-than', () => {
    expect(first(0.5, 0.399).dodges).toBe(true)
    expect(first(0.5, 0.4).dodges).toBe(false)
  })
  it('a knife doubles it: skill 0.25 gives 40', () => {
    expect(first(0.25, 0.399, true).dodges).toBe(true)
    expect(first(0.25, 0.4, true).dodges).toBe(false)
    expect(first(0.25, 0.399, false).dodges).toBe(false) // 80 x 0.25 = 20
    expect(first(0.25, 0.2, false).dodges).toBe(false) // 80 x 0.25 = 20
  })
  it('skill above 0.5 and outnumbered always dodges; skill 0.5 exactly does not', () => {
    expect(first(0.51, 0.999, false, { outnumbered: true, aggression: 1 }).dodges).toBe(true)
    expect(first(0.5, 0.999, false, { outnumbered: true, aggression: 1 }).dodges).toBe(false)
    expect(first(0.51, 0.999, false, { outnumbered: false }).dodges).toBe(false)
  })
  it('coward when the roll is above aggression (strict), not by skill', () => {
    expect(first(0.9, 0.51, false, { outnumbered: false, aggression: 0.5 }).coward).toBe(true)
    expect(first(0.9, 0.5, false, { outnumbered: false, aggression: 0.5 }).coward).toBe(false)
    expect(first(0.0, 0.1, false, { outnumbered: false, aggression: 0.5 }).coward).toBe(false)
  })
  it('crouch chance 20 x (1 - aggression) near, 50 far (strict at 750), and none for a knife', () => {
    const c = (v: number, dist: number, aggression: number, knife = false, sniper = false) =>
      first(0, v, knife, { outnumbered: false, aggression, sniper }, dist).crouchHold
    expect(c(0.099, 400, 0.5)).toBe(true) // 20 x 0.5 = 10
    expect(c(0.1, 400, 0.5)).toBe(false)
    expect(c(0.499, 751, 0.5)).toBe(true)
    expect(c(0.5, 751, 0.5)).toBe(false)
    expect(c(0.499, 750, 1)).toBe(false) // 750 is not beyond the far range: 20 x 0 = 0
    expect(c(0.499, 300, 1, false, true)).toBe(true) // sniper: 50 at any range
    expect(c(0.0, 900, 0.5, true)).toBe(false) // knife: no crouch-hold
  })
})

describe('the dodge state machine (attack.cpp:512-534)', () => {
  const runs = (seed: number, skill = 1, secs = 200) => {
    const a = newAttack()
    const rng = new Rng(seed)
    const states: number[] = []
    for (let t = 0; t < secs * TICK_RATE; t++) {
      attackStep(a, rng, t + 100, 600, skill, false, true, true, {
        outnumbered: true,
        aggression: 1,
      })
      if (a.start === t + 100) states.push(a.dodgeState)
    }
    return { states, a }
  }
  it('picks among steady, left and right (0 to 2), never the state it is in, and sometimes holds steady', () => {
    let n = 0
    let steady = 0
    for (let seed = 1; seed <= 60; seed++) {
      const { states } = runs(seed, 1, 6)
      for (let i = 0; i < states.length; i++) {
        n++
        if (states[i] === 0) steady++
        if (i > 0) expect(states[i]).not.toBe(states[i - 1])
        if (i > 0) expect(states[i]).toBeLessThanOrEqual(2) // jump only in the first state
      }
    }
    expect(n).toBeGreaterThan(300)
    expect(steady / n).toBeGreaterThan(0.25)
    expect(steady / n).toBeLessThan(0.42)
  })
  it('steady means no strafe and no jump; left and right strafe opposite ways', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const a = newAttack()
      const rng = new Rng(seed)
      for (let t = 0; t < 3000; t++) {
        const m = attackStep(a, rng, t + 100, 600, 1, false, true, true, {
          outnumbered: true,
          aggression: 1,
        })
        if (a.dodgeState === 0) expect(m.side === 0 && !m.jump).toBe(true)
        if (a.dodgeState === 1) expect(m.side).toBe(-1)
        if (a.dodgeState === 2) expect(m.side).toBe(1)
      }
    }
  })
  it('the first state is a jump about 1/3 x 1/4 of the time (a third take the 0..3 draw, a quarter of those land on jump)', () => {
    let j = 0
    for (let seed = 1; seed <= 600; seed++) {
      const a = newAttack()
      attackStep(a, new Rng(seed), 100, 600, 1, false, true, true, {
        outnumbered: true,
        aggression: 1,
      })
      if (a.dodgeState === 3) j++
    }
    expect(j / 600).toBeGreaterThan(0.05)
    expect(j / 600).toBeLessThan(0.12)
  })
  it('leaving the dodge range or an enemy facing away resets to steady', () => {
    const a = newAttack()
    const rng = new Rng(2)
    for (let t = 0; t < 400; t++)
      attackStep(a, rng, t + 100, 600, 1, false, true, true, { outnumbered: true, aggression: 1 })
    const m = attackStep(a, rng, 500, 2001, 1, false, true, true, {
      outnumbered: true,
      aggression: 1,
    })
    expect(a.dodgeState).toBe(0)
    expect(m.side).toBe(0)
  })
})

describe('dodge range boundary', () => {
  it('at exactly 2000u a dodge state still holds; at 2001u it resets', () => {
    const run = (d: number) => {
      const a = newAttack()
      const rng = new Rng(2)
      for (let t = 0; t < 400; t++)
        attackStep(a, rng, t + 100, 600, 1, false, true, true, { outnumbered: true, aggression: 1 })
      // keep a non-steady state going at the boundary distance
      let nonSteady = 0
      for (let t = 0; t < 400; t++) {
        attackStep(a, rng, t + 500, d, 1, false, true, true, { outnumbered: true, aggression: 1 })
        if (a.dodgeState !== 0) nonSteady++
      }
      return nonSteady
    }
    expect(run(2000)).toBeGreaterThan(50)
    expect(run(2001)).toBe(0)
  })
})

describe('retreat and ambush', () => {
  const T = TICK_RATE
  type Ctx = Parameters<typeof attackStep>[8]
  /** Retreat flags per tick of one fight at 450u (inside the hold band). `v` is the constant roll. */
  function fight(v: number, ctx: Ctx, secs = 30, skill = 0.8) {
    const a = newAttack()
    const rng = constRng(v)
    const back: boolean[] = []
    // The retreat timer (m_retreatTimer, running after each check) is the observable. Before the TryToRetreat port the
    // check also pushed the bot backwards (forward -1, no source basis); that push is gone, the check and the timer are unchanged.
    for (let t = 0; t < secs * T; t++) {
      attackStep(a, rng, t, 450, skill, false, true, true, ctx)
      back.push(t < a.retreatUntil)
    }
    return back
  }
  const firstTrue = (xs: boolean[]) => xs.indexOf(true)

  it('pinned down: nothing before 7 s, falls back right after, and keeps falling back (timer 3 s then re-armed)', () => {
    const back = fight(0, { outnumbered: false, aggression: 1 }, 20)
    expect(back[7 * T]).toBe(false)
    expect(back[7 * T + 1]).toBe(true)
    for (let t = 7 * T + 1; t < 20 * T; t++) expect(back[t]).toBe(true)
  })
  it('the pin time is 7 to 10 s', () => {
    expect(firstTrue(fight(0.9999, { outnumbered: false, aggression: 1 }, 14))).toBe(10 * T + 1)
    expect(firstTrue(fight(0, { outnumbered: false, aggression: 1 }, 14))).toBe(7 * T + 1)
  })
  it('an outnumbered coward falls back at once, for at least the 3 s of the retreat timer', () => {
    const back = fight(0.51, { outnumbered: true, aggression: 0.5 }, 4)
    expect(firstTrue(back)).toBe(0)
    expect(back.every(Boolean)).toBe(true)
  })
  it('a confident bot (not a coward) that is outnumbered by one does not fall back', () => {
    const back = fight(0.5, { outnumbered: true, aggression: 0.5 }, 6)
    expect(back.some(Boolean)).toBe(false)
  })
  it('outnumbered by 2 or more falls back unless aggression is 1, coward or not', () => {
    const c2 = (aggression: number) =>
      fight(0, { outnumbered: true, outnumberedCount: 2, aggression }, 3)
    expect(firstTrue(c2(0.99))).toBe(0)
    expect(firstTrue(c2(1))).toBe(-1)
    expect(
      firstTrue(fight(0, { outnumbered: true, outnumberedCount: 1, aggression: 0.5 }, 3)),
    ).toBe(-1)
  })
  it('not outnumbered: the coward roll alone does nothing', () => {
    expect(fight(0.99, { outnumbered: false, aggression: 0.5 }, 6).some(Boolean)).toBe(false)
  })
  it('a new fight (a gap in sight) starts a fresh pin clock', () => {
    const a = newAttack()
    const rng = constRng(0)
    for (let t = 0; t < 12 * T; t++)
      attackStep(a, rng, t, 450, 0.8, false, true, true, { outnumbered: false, aggression: 1 })
    const base = 12 * T + 500
    let early = false
    for (let k = 0; k < 7 * T; k++)
      if (
        attackStep(a, rng, base + k, 450, 0.8, false, true, true, {
          outnumbered: false,
          aggression: 1,
        }).retreatCheck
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
      expect(ambushing(a, 100 + 3 * T - 1)).toBe(true)
      expect(ambushing(a, 100 + 15 * T + 1)).toBe(false)
    }
    expect(n / trials).toBeGreaterThan(0.27)
    expect(n / trials).toBeLessThan(0.39)
  })

  it('a retreat timer alone keeps a crouch-hold (superseded: StandUp is on a found spot only)', () => {
    let checked = 0
    for (let seed = 1; seed <= 60; seed++) {
      const a = newAttack()
      const rng = new Rng(seed)
      for (let t = 0; t < 12 * T; t++) {
        const m = attackStep(a, rng, t, 900, 0.1, false, true, true, {
          outnumbered: false,
          aggression: 1,
        })
        // SUPERSEDED: the retreat timer no longer ends a crouch-hold by itself (the source stands the bot up only when
        // TryToRetreat finds a spot, pinned in botretreat.test.ts). attackStep's duck now follows the crouch-hold flag.
        if (a.crouchHold && t < a.retreatUntil && t >= 7 * T) {
          expect(m.duck).toBe(true)
          checked++
        }
      }
    }
    expect(checked).toBeGreaterThan(100)
  })
})
