import { describe, expect, it } from 'vitest'
import { autobalForFill, botsFromQuery, botsMsg, levelOptions, maxOptions } from '../src/botsetup'

describe('host bot setup', () => {
  it('builds the message from the controls and clamps the max to 1..6 / difficulty to 0..3', () => {
    expect(botsMsg('4', true, '3')).toEqual({
      t: 'bots',
      max: 4,
      fill: true,
      difficulty: 3,
      autobalance: true, // default on [R mp_autoteambalance]
    })
    expect(botsMsg(9, true, 7)).toEqual({
      t: 'bots',
      max: 6,
      fill: true,
      difficulty: 3,
      autobalance: true,
    })
    expect(botsMsg(0, false, -1)).toEqual({
      t: 'bots',
      max: 1,
      fill: false,
      difficulty: 0,
      autobalance: false,
    })
    expect(botsMsg('x', undefined, null)).toEqual({
      t: 'bots',
      max: 6,
      fill: true,
      difficulty: 0,
      autobalance: true,
    })
  })
  it('defaults: team max 6, fill on, Normal, auto balance on', () => {
    expect(botsFromQuery(new URLSearchParams(''))).toEqual({
      t: 'bots',
      max: 6,
      fill: true,
      difficulty: 1,
      autobalance: true,
    })
  })
  it('query: ?max sets the team max, ?fill=0 turns the fill off, ?level picks the difficulty', () => {
    expect(botsFromQuery(new URLSearchParams('max=3&level=2'))).toEqual({
      t: 'bots',
      max: 3,
      fill: true,
      difficulty: 2,
      autobalance: true,
    })
    expect(botsFromQuery(new URLSearchParams('max=3&fill=0'))).toEqual({
      t: 'bots',
      max: 3,
      fill: false,
      difficulty: 1,
      autobalance: false,
    })
  })
  it('query: legacy ?bots=N still sets the max and ?bots=0 turns the fill off', () => {
    expect(botsFromQuery(new URLSearchParams('bots=2'))).toEqual({
      t: 'bots',
      max: 2,
      fill: true,
      difficulty: 1,
      autobalance: true,
    })
    expect(botsFromQuery(new URLSearchParams('bots=0'))).toEqual({
      t: 'bots',
      max: 6,
      fill: false,
      difficulty: 1,
      autobalance: false,
    })
  })
  it('options mark the selected entry; the team max stops at 6', () => {
    expect(maxOptions(3)).toContain('<option selected>3</option>')
    expect(maxOptions(6)).toContain('<option selected>6</option>')
    expect(maxOptions(6)).not.toContain('<option>7</option>')
    expect(levelOptions(3)).toContain('value="3" selected>Expert')
  })
})

describe('auto balance flag', () => {
  it('defaults on and is only sent on while the fill is on', () => {
    expect(botsMsg(4, true, 1).autobalance).toBe(true) // default [R mp_autoteambalance]
    expect(botsMsg(4, true, 1, true).autobalance).toBe(true)
    expect(botsMsg(4, true, 1, false).autobalance).toBe(false) // the checkbox can turn it off
    expect(botsMsg(4, false, 1, true).autobalance).toBe(false) // never on without bots
  })
  it("checkbox state follows the fill but keeps the user's choice", () => {
    expect(autobalForFill(false, true)).toBe(false) // fill off forces the box off
    expect(autobalForFill(true, true)).toBe(true) // fill back on restores the user's on
    expect(autobalForFill(true, false)).toBe(false) // ...or their off
  })
})
