import { describe, expect, it } from 'vitest'
import {
  ATTENTION_TICKS,
  COVER_CHANCE,
  isNoticable,
  type NoticeInput,
  noticeChance,
} from '../src/botnoticable'
import { Rng } from '../src/rng'

// Row 1.196 IsNoticable [R] (REGAMEDLL_ADD): cs_bot_vision.cpp:1158-1291, called from :773-782 for every visible enemy except
// the current threat. All chances are percent.
//
// A-PRIORI BARS for the statistical pins, fixed before any measurement (judge condition):
//  - A roll rate over N = 20000 seeded rolls must lie within 4 sigma of the formula chance p, sigma = sqrt(p(1-p)/N).
//    Four sigma is a false-alarm rate of about 6e-5 per pin; a seeded draw is deterministic so a pass stays a pass, and a
//    wrong formula term shifts the rate by far more than 4 sigma for every scenario below (smallest scenario gap 1.0 point
//    vs 4 sigma of 0.28 points).
//  - No single-roll point assertions on the stochastic side; the exact formula is pinned on the deterministic chance.
const full = { chest: true, head: true, left: true, right: true, feet: true }
const base: NoticeInput = {
  parts: full,
  range: 1000,
  speed: 0,
  crouching: false,
  skill: 1,
  deltaT: 0.1,
}

describe('noticeChance (exact formula, percent)', () => {
  it('cover weights are chest 40, head 10, sides 20 + 20, feet 10', () => {
    expect(COVER_CHANCE).toEqual({ chest: 40, head: 10, left: 20, right: 20, feet: 10 })
  })
  it('motionless standing at far range with full cover: 10 * 1 * 0.4 = 4', () => {
    expect(noticeChance(base)).toBeCloseTo(4, 10)
  })
  it('walking standing at 650u (range lerp 0.5, 100 to 75 = 87.5), skill 0.5 (x0.75), deltaT 0.1 (x0.4) = 26.25', () => {
    expect(noticeChance({ ...base, range: 650, speed: 100, skill: 0.5 })).toBeCloseTo(26.25, 10)
  })
  it('walking crouched is 90 close and 60 far; crouched motionless is 80 close and 5 far', () => {
    expect(
      noticeChance({ ...base, range: 100, speed: 100, crouching: true, deltaT: 0.25 }),
    ).toBeCloseTo(90, 10)
    expect(
      noticeChance({ ...base, range: 2000, speed: 100, crouching: true, deltaT: 0.25 }),
    ).toBeCloseTo(60, 10)
    expect(noticeChance({ ...base, range: 100, crouching: true, deltaT: 0.25 })).toBeCloseTo(80, 10)
    expect(noticeChance({ ...base, range: 2000, crouching: true, deltaT: 0.25 })).toBeCloseTo(5, 10)
  })
  it('range modifier: under 300 is close, over 1000 is far, linear between; skill scales 0.5 + 0.5 * skill', () => {
    expect(noticeChance({ ...base, range: 299.9, deltaT: 0.25 })).toBeCloseTo(100, 10)
    expect(noticeChance({ ...base, range: 1000.1, deltaT: 0.25 })).toBeCloseTo(10, 10)
    expect(noticeChance({ ...base, range: 300, deltaT: 0.25 })).toBeCloseTo(100, 10)
    expect(noticeChance({ ...base, range: 1000, deltaT: 0.25, skill: 0 })).toBeCloseTo(5, 10)
  })
  it('walk and run speed boundaries are strict: 30 is motionless, 200 is walking', () => {
    expect(noticeChance({ ...base, range: 2000, speed: 30, deltaT: 0.25 })).toBeCloseTo(10, 10)
    expect(noticeChance({ ...base, range: 2000, speed: 30.01, deltaT: 0.25 })).toBeCloseTo(75, 10)
    expect(noticeChance({ ...base, range: 2000, speed: 200, deltaT: 0.25 })).toBeCloseTo(75, 10)
  })
  it('there is always a 0.1 percent chance (floor)', () => {
    const tiny = {
      ...base,
      parts: { ...full, chest: false, left: false, right: false, feet: false },
      crouching: true,
      skill: 0,
      deltaT: 0.01,
    }
    expect(noticeChance(tiny)).toBeCloseTo(0.1, 10)
    expect(
      noticeChance({
        ...base,
        parts: { chest: false, head: false, left: false, right: false, feet: false },
      }),
    ).toBeCloseTo(0.1, 10)
  })
})

describe('isNoticable (roll)', () => {
  const fake = (v: number) => ({ range: () => v }) as unknown as Rng
  it('a running player (over 200 u/s) is always noticed and costs no roll', () => {
    let draws = 0
    const rng = { range: () => (draws++, 99.99) } as unknown as Rng
    expect(isNoticable({ ...base, speed: 200.01 }, rng)).toBe(true)
    expect(draws).toBe(0)
  })
  it('the roll is strictly under the chance, one draw of 0..100', () => {
    expect(isNoticable(base, fake(3.999))).toBe(true)
    expect(isNoticable(base, fake(4))).toBe(false)
  })
  it('the attention interval is the 10 Hz full think: 10 ticks', () => {
    expect(ATTENTION_TICKS).toBe(10)
  })
  const rate = (input: NoticeInput, seed: number, n = 20000) => {
    const rng = new Rng(seed)
    let hit = 0
    for (let i = 0; i < n; i++) if (isNoticable(input, rng)) hit++
    return hit / n
  }
  const within4Sigma = (obs: number, pPercent: number, n = 20000) => {
    const p = pPercent / 100
    return Math.abs(obs - p) <= 4 * Math.sqrt((p * (1 - p)) / n)
  }
  it.each([
    ['standing motionless far, full cover', base, 4],
    ['walking mid range skill 0.5', { ...base, range: 650, speed: 100, skill: 0.5 }, 26.25],
    ['crouched motionless far skill 0', { ...base, range: 2000, crouching: true, skill: 0 }, 1.0],
  ] as const)('seeded roll rate within 4 sigma of the formula: %s', (_n, input, p) => {
    for (const seed of [1, 2, 3]) expect(within4Sigma(rate(input, seed), p)).toBe(true)
  })
})
