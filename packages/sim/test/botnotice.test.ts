import { describe, expect, it } from 'vitest'
import { hidingHearsNoise, noiseReacted, reactedClue } from '../src/botnotice'

// Spec 010 B2: IsNoiseHeard (cs_bot.h:1136-1146) and the hiding-bot range (cs_bot_listen.cpp:73).
describe('noise reaction time: a noise counts once reaction time has elapsed (>=)', () => {
  it('reaction 0.25 s is 25 ticks: 24 not yet, 25 yes', () => {
    expect(noiseReacted(100, 124, 0.25)).toBe(false)
    expect(noiseReacted(100, 125, 0.25)).toBe(true)
    expect(noiseReacted(100, 126, 0.25)).toBe(true)
  })
  it('reaction 0.5 s is 50 ticks', () => {
    expect(noiseReacted(0, 49, 0.5)).toBe(false)
    expect(noiseReacted(0, 50, 0.5)).toBe(true)
  })
  it('reactedClue hides a clue until it has reacted, passes null through', () => {
    const c = { pos: [0, 0, 0] as [number, number, number], tick: 10, priority: 2 }
    expect(reactedClue(c, 34, 0.25)).toBeNull()
    expect(reactedClue(c, 35, 0.25)).toBe(c)
    expect(reactedClue(null, 99, 0.25)).toBeNull()
  })
})

describe('a hiding bot only reacts to noise within 100 + 400 x aggression', () => {
  it('aggression 0: 100u, aggression 1: 500u, aggression 0.5: 300u; the edge counts', () => {
    expect(hidingHearsNoise(100, 0)).toBe(true)
    expect(hidingHearsNoise(100.5, 0)).toBe(false)
    expect(hidingHearsNoise(500, 1)).toBe(true)
    expect(hidingHearsNoise(501, 1)).toBe(false)
    expect(hidingHearsNoise(300, 0.5)).toBe(true)
    expect(hidingHearsNoise(301, 0.5)).toBe(false)
  })
})
