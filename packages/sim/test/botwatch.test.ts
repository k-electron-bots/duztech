import { describe, expect, it } from 'vitest'
import { isOutnumbered, newWatch, noteSeen, outnumberedCount, watchCounts } from '../src/botwatch'

// cs_bot_vision.cpp:874-897 (counts of players seen in the last 3 s, dead ones too until the 3 s run out),
// cs_bot.cpp:659-673 (outnumbered: friends < enemies - 1; the count is enemies - 1 - friends).
describe('watch counts', () => {
  it('a player seen at tick 0 counts through tick 299 and not at tick 300 (strict 3 s)', () => {
    const w = newWatch()
    noteSeen(w, 7, true, 0)
    expect(watchCounts(w, 299)).toEqual({ enemies: 1, friends: 0 })
    expect(watchCounts(w, 300)).toEqual({ enemies: 0, friends: 0 })
  })
  it('enemies and friends are counted apart, and a new sighting refreshes the stamp', () => {
    const w = newWatch()
    noteSeen(w, 1, true, 0)
    noteSeen(w, 2, true, 0)
    noteSeen(w, 3, false, 0)
    expect(watchCounts(w, 10)).toEqual({ enemies: 2, friends: 1 })
    noteSeen(w, 1, true, 250)
    expect(watchCounts(w, 320)).toEqual({ enemies: 1, friends: 0 })
  })
  it('the same player seen again keeps one entry (a player is not counted twice)', () => {
    const w = newWatch()
    noteSeen(w, 1, true, 0)
    noteSeen(w, 1, true, 5)
    expect(watchCounts(w, 6).enemies).toBe(1)
  })
})

describe('outnumbered', () => {
  it('friends < enemies - 1: 2 enemies vs 0 friends is, 2 vs 1 is not, 3 vs 1 is', () => {
    expect(isOutnumbered({ enemies: 2, friends: 0 })).toBe(true)
    expect(isOutnumbered({ enemies: 2, friends: 1 })).toBe(false)
    expect(isOutnumbered({ enemies: 1, friends: 0 })).toBe(false)
    expect(isOutnumbered({ enemies: 3, friends: 1 })).toBe(true)
  })
  it('the count is enemies - 1 - friends when outnumbered, else 0', () => {
    expect(outnumberedCount({ enemies: 2, friends: 0 })).toBe(1)
    expect(outnumberedCount({ enemies: 3, friends: 0 })).toBe(2)
    expect(outnumberedCount({ enemies: 3, friends: 1 })).toBe(1)
    expect(outnumberedCount({ enemies: 2, friends: 1 })).toBe(0)
    expect(outnumberedCount({ enemies: 0, friends: 0 })).toBe(0)
  })
})
