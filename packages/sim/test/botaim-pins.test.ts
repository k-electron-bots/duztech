import { describe, expect, it } from 'vitest'
import { aimAcquire, aimUpdate, newAim } from '../src/botaim'
import { TICK_RATE } from '../src/constants'
import { Rng } from '../src/rng'
import { CROUCH_FAR, attackStep, newAttack } from '../src/botattack'

// Pins for the source aim-error numbers (cs_bot_weapon.cpp:179-234, cs_bot_statemachine.cpp:360).
const RANGE = 1000
const maxGoal = (f: (rng: Rng) => number[]): number[] => {
  const m = [0, 0, 0]
  for (let s = 1; s <= 300; s++) {
    const g = f(new Rng(s))
    for (let i = 0; i < 3; i++) m[i] = Math.max(m[i] as number, Math.abs(g[i] as number))
  }
  return m
}

describe('aim error pins', () => {
  it('acquire: accuracy is skill / (1 + turn), turn = |dyaw| / 180', () => {
    const acquire = (skill: number, dyaw: number) =>
      maxGoal((rng) => {
        const a = newAim()
        aimAcquire(a, rng, 0, skill, dyaw, RANGE)
        return a.goal
      })
    // skill 1, no turn: accuracy 1, no error at all
    expect(acquire(1, 0)).toEqual([0, 0, 0])
    // skill 1, half turn: accuracy 1 / 1.5, bound RANGE x 0.1 x (1 - 2/3)
    for (const v of acquire(1, 90)) {
      expect(v).toBeLessThanOrEqual(RANGE * 0.1 * (1 / 3) + 1e-6)
      expect(v).toBeGreaterThan(RANGE * 0.1 * (1 / 3) * 0.9)
    }
    // skill 1, full turn: accuracy 0.5, bound RANGE x 0.05
    for (const v of acquire(1, 180)) {
      expect(v).toBeLessThanOrEqual(RANGE * 0.05 + 1e-6)
      expect(v).toBeGreaterThan(RANGE * 0.05 * 0.9)
    }
  })

  it('the error spreads on all three axes, z included', () => {
    const m = maxGoal((rng) => {
      const a = newAim()
      aimAcquire(a, rng, 0, 0, 0, RANGE)
      return a.goal
    })
    for (const v of m) expect(v).toBeGreaterThan(RANGE * 0.1 * 0.8) // skill 0: accuracy 0, bound RANGE x 0.1
  })

  it('focus helps at most up to accuracy 0.75 however long the view stays still', () => {
    const m = maxGoal((rng) => {
      const a = newAim()
      aimUpdate(a, rng, 1000 * TICK_RATE, 0, RANGE, 0)
      return a.goal
    })
    for (const v of m) {
      expect(v).toBeLessThanOrEqual(RANGE * 0.1 * 0.25 + 1e-6)
      expect(v).toBeGreaterThan(RANGE * 0.1 * 0.25 * 0.9)
    }
  })

  it('the offset eases toward the goal by 0.1 per Upkeep call (cs_bot_weapon.cpp:224-231)', () => {
    const a = newAim()
    a.goal = [10, -10, 4]
    a.next = 1e9
    aimUpdate(a, new Rng(1), 5, 0.5, RANGE, 0)
    // SUPERSEDED: k was 1 - 0.9^(30/tick rate) per 10 ms tick. aimUpdate now runs once per Upkeep (every 1/30 s), the source's own call rate.
    const k = 0.1
    expect(a.off[0]).toBeCloseTo(10 * k, 9)
    expect(a.off[1]).toBeCloseTo(-10 * k, 9)
    expect(a.off[2]).toBeCloseTo(4 * k, 9)
  })
})

describe('crouch-hold chance uses the bot aggression', () => {
  const holds = (aggression: number) => {
    let n = 0
    for (let s = 1; s <= 400; s++) {
      const a = newAttack()
      attackStep(a, new Rng(s), 1000, CROUCH_FAR - 100, 0, false, true, true, {
        outnumbered: false,
        aggression,
      })
      if (a.crouchHold) n++
    }
    return n
  }
  it('aggression 1 never holds close up, aggression 0 holds about 20%', () => {
    expect(holds(1)).toBe(0)
    const h0 = holds(0)
    expect(h0).toBeGreaterThan(50)
    expect(h0).toBeLessThan(110)
    expect(holds(0.5)).toBeLessThan(h0)
  })
})
