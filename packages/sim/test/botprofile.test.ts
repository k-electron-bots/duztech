import { describe, expect, it } from 'vitest'
import {
  BOT_DIFFICULTIES,
  BOT_TEMPLATES,
  DIFFICULTY_POOLS,
  legacyProfile,
  pickProfile,
  poolSize,
} from '../src/botprofile'
import { Rng } from '../src/rng'

// Stock BotProfile.db (ReGameDLL regamedll/extra/zBot/bot_profiles.zip), counted by template per Difficulty flag.
describe('bot profile pools [R]', () => {
  it('has four levels in reference order', () => {
    expect(BOT_DIFFICULTIES).toEqual(['EASY', 'NORMAL', 'HARD', 'EXPERT'])
  })
  it('pool sizes: 59 easy, 65 normal, 38 hard, 21 expert profiles', () => {
    expect([0, 1, 2, 3].map((d) => poolSize(d as 0))).toEqual([59, 65, 38, 21])
  })
  it('template values match the db (skill, aggression, db reaction time, attack delay)', () => {
    const v = (n: string) => {
      const t = BOT_TEMPLATES[n]
      return [t?.skill, t?.aggression, t?.dbReactionTime, t?.attackDelay]
    }
    expect(v('Elite')).toEqual([1, 1, 0.2, 0])
    expect(v('Expert')).toEqual([0.9, 0.9, 0.2, 0])
    expect(v('VeryHard')).toEqual([0.8, 0.8, 0.25, 0])
    expect(v('Hard')).toEqual([0.75, 0.75, 0.25, 0])
    expect(v('Tough')).toEqual([0.6, 0.6, 0.3, 0.35])
    expect(v('Normal')).toEqual([0.5, 0.5, 0.4, 0.7])
    expect(v('Fair')).toEqual([0.25, 0.3, 0.4, 1])
    expect(v('Easy')).toEqual([0, 0.2, 0.5, 1.5])
  })
  it('each level draws only from its templates (Tough is in both NORMAL and HARD, Fair in EASY and NORMAL)', () => {
    const names = (d: 0 | 1 | 2 | 3) => (DIFFICULTY_POOLS[d] ?? []).map(([n]) => n).sort()
    expect(names(0)).toEqual(['Easy', 'Fair'])
    expect(names(1)).toEqual(['Fair', 'Normal', 'Tough'])
    expect(names(2)).toEqual(['Hard', 'Tough', 'VeryHard'])
    expect(names(3)).toEqual(['Elite', 'Expert'])
  })
})

describe('pickProfile', () => {
  it('subtracts the 0.1 s think interval from the db reaction time, in whole 0.1 s steps', () => {
    const seen = new Map<number, number>()
    const rng = new Rng(3)
    for (let i = 0; i < 400; i++) {
      const p = pickProfile(3, rng)
      seen.set(p.reactionTime, (seen.get(p.reactionTime) ?? 0) + 1)
    }
    expect([...seen.keys()]).toEqual([0.1]) // expert tiers are 0.2 in the db
    const easy = new Set<number>()
    for (let i = 0; i < 400; i++) easy.add(pickProfile(0, rng).reactionTime)
    expect([...easy].sort()).toEqual([0.3, 0.4]) // db 0.4 -> 0.3, db 0.5 -> 0.4
    const hard = new Set<number>()
    for (let i = 0; i < 400; i++) hard.add(pickProfile(2, rng).reactionTime)
    expect([...hard].sort()).toEqual([0.2]) // db 0.25 -> 0.15 -> 2 steps; db 0.3 -> 0.2 -> 2 steps
  })
  it('expert bots are all skill 0.9 or better, easy bots never above 0.25', () => {
    const rng = new Rng(9)
    for (let i = 0; i < 300; i++) expect(pickProfile(3, rng).skill).toBeGreaterThanOrEqual(0.9)
    for (let i = 0; i < 300; i++) expect(pickProfile(0, rng).skill).toBeLessThanOrEqual(0.25)
  })
  it('carries the template attack delay (expert 0 s, easy at least 1 s) [R]', () => {
    const rng = new Rng(11)
    for (let i = 0; i < 200; i++) expect(pickProfile(3, rng).attackDelay).toBe(0)
    for (let i = 0; i < 200; i++) expect(pickProfile(0, rng).attackDelay).toBeGreaterThanOrEqual(1)
  })
  it('mean skill rises with the level (about 0.10, 0.44, 0.68, 0.95)', () => {
    const rng = new Rng(4)
    const mean = (d: 0 | 1 | 2 | 3) => {
      let s = 0
      for (let i = 0; i < 4000; i++) s += pickProfile(d, rng).skill
      return s / 4000
    }
    expect(mean(0)).toBeCloseTo(0.097, 1)
    expect(mean(1)).toBeCloseTo(0.442, 1)
    expect(mean(2)).toBeCloseTo(0.676, 1)
    expect(mean(3)).toBeCloseTo(0.952, 1)
  })
  it('is deterministic for a seed', () => {
    const a = [1, 2, 3, 4, 5].map(() => pickProfile(1, new Rng(11)))
    expect(a.every((p) => p.skill === a[0]?.skill)).toBe(true)
  })
})

describe('legacyProfile keeps the old numeric skill behavior', () => {
  it('reaction (0.45 - 0.2 x skill) s, no attack delay, aggression 0.5', () => {
    const p = legacyProfile(0.4)
    expect(p.skill).toBe(0.4)
    expect(p.aggression).toBe(0.5)
    expect(p.attackDelay).toBe(0)
    expect(p.reactionTime).toBeCloseTo(0.37, 9)
    expect(p.legacy).toBe(true)
  })
})

import { ORACLE_DEFAULT_PROFILE as ODP } from '../src/botprofile'
describe('oracle Default profile (harness) [R]', () => {
  it('is the rig Default block: skill .5, aggression .5, reaction 0.5 db -> 0.4 s, attack delay 0, not legacy', () => {
    expect(ODP).toEqual({
      skill: 0.5,
      aggression: 0.5,
      reactionTime: 0.4,
      attackDelay: 0,
      prefersSilencer: false,
      legacy: false,
    })
  })
})
