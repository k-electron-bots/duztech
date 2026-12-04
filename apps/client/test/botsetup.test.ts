import { describe, expect, it } from 'vitest'
import { botsFromQuery, botsMsg, countOptions, levelOptions } from '../src/botsetup'

describe('host bot setup', () => {
  it('builds the message from the three controls and clamps to 0..5 / 0..3', () => {
    expect(botsMsg('2', '4', '3')).toEqual({
      t: 'bots',
      T: 2,
      CT: 4,
      difficulty: 3,
      autobalance: false,
    })
    expect(botsMsg(9, -2, 7)).toEqual({ t: 'bots', T: 5, CT: 0, difficulty: 3, autobalance: false })
    expect(botsMsg('x', undefined, null)).toEqual({
      t: 'bots',
      T: 5,
      CT: 5,
      difficulty: 0,
      autobalance: false,
    })
  })
  it('defaults: 5 per side, Normal', () => {
    expect(botsFromQuery(new URLSearchParams(''))).toEqual({
      t: 'bots',
      T: 5,
      CT: 5,
      difficulty: 1,
      autobalance: false,
    })
  })
  it('query: ?bots sets both sides, ?botsT / ?botsCT override, ?level picks the difficulty', () => {
    expect(botsFromQuery(new URLSearchParams('bots=2&level=2'))).toEqual({
      t: 'bots',
      T: 2,
      CT: 2,
      difficulty: 2,
      autobalance: false,
    })
    expect(botsFromQuery(new URLSearchParams('bots=2&botsCT=0'))).toEqual({
      t: 'bots',
      T: 2,
      CT: 0,
      difficulty: 1,
      autobalance: false,
    })
  })
  it('options mark the selected entry; counts stop at 5', () => {
    expect(countOptions(3)).toContain('<option selected>3</option>')
    expect(countOptions(3)).not.toContain('<option>6</option>')
    expect(levelOptions(3)).toContain('value="3" selected>Expert')
  })
})

describe('auto balance flag', () => {
  it('is only sent on when there are bots', () => {
    expect(botsMsg(2, 0, 1, true).autobalance).toBe(true)
    expect(botsMsg(0, 0, 1, true).autobalance).toBe(false)
    expect(botsMsg(3, 3, 1).autobalance).toBe(false)
  })
})
