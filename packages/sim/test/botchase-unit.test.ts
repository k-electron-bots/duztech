import { describe, expect, it } from 'vitest'
import {
  CHASE_ARRIVE,
  CHASE_ARRIVE_Z,
  CHASE_GIVE_UP,
  chaseGoal,
  chaseTicks,
  newChase,
  seeEnemy,
} from '../src/botchase'
import { TICK_RATE } from '../src/constants'

describe('chase timing and ending [R] [U]', () => {
  const far: [number, number, number] = [1000, 0, 0]
  const seen: [number, number, number] = [0, 0, 0]
  const fresh = () => {
    const c = newChase()
    seeEnemy(c, seen, 100)
    return c
  }
  it('chase time is 2 + 2(1 - aggression) s, one second more crouching [R]', () => {
    expect(chaseTicks(false)).toBe(3 * TICK_RATE)
    expect(chaseTicks(true)).toBe(4 * TICK_RATE)
    expect(chaseTicks(false, 1)).toBe(2 * TICK_RATE)
    expect(chaseTicks(false, 0)).toBe(4 * TICK_RATE)
  })
  it('waits out the chase time, then returns the last seen spot', () => {
    const c = fresh()
    expect(chaseGoal(c, far, 100 + 3 * TICK_RATE, false, true)).toBeNull()
    expect(chaseGoal(c, far, 101 + 3 * TICK_RATE, false, true)).toEqual(seen)
    expect(chaseGoal(c, far, 101 + 3 * TICK_RATE, true, true)).toBeNull() // crouching waits a second more
    expect(chaseGoal(c, far, 101 + 4 * TICK_RATE, true, true)).toEqual(seen)
  })
  it('keeps a copy of the spot, not the enemy position object', () => {
    const c = newChase()
    const p: [number, number, number] = [5, 6, 7]
    seeEnemy(c, p, 0)
    p[0] = 99
    expect(c.pos).toEqual([5, 6, 7])
  })
  it('nothing seen, nothing to chase', () => {
    expect(chaseGoal(newChase(), far, 100000, false, true)).toBeNull()
  })
  it('ends and forgets when the foe is dead', () => {
    const c = fresh()
    expect(chaseGoal(c, far, 1000, false, false)).toBeNull()
    expect(chaseGoal(c, far, 1000, false, true)).toBeNull()
  })
  it('ends on arrival, by distance and by height [U]', () => {
    for (const [me, ends] of [
      [[CHASE_ARRIVE - 1, 0, 0], true],
      [[CHASE_ARRIVE + 1, 0, 0], false],
      [[0, 0, CHASE_ARRIVE_Z - 1], true],
      [[0, 0, CHASE_ARRIVE_Z + 1], false],
    ] as [[number, number, number], boolean][]) {
      const c = fresh()
      const g = chaseGoal(c, me, 1000, false, true)
      expect(g === null).toBe(ends)
      expect(c.pos === null).toBe(ends)
    }
  })
  it('gives up after the cap [U]', () => {
    const c = fresh()
    expect(chaseGoal(c, far, 100 + CHASE_GIVE_UP, false, true)).toEqual(seen)
    expect(chaseGoal(c, far, 101 + CHASE_GIVE_UP, false, true)).toBeNull()
    expect(c.pos).toBeNull()
  })
})

describe('every arm of the chase trigger (cs_bot_attack.cpp:439-461) [R]', () => {
  // The thresholds are 2.0 / 4.0 / 3.0 s at aggression 1 / 0 / 0.5, +3 s with a sniper rifle, else +1 s
  // crouching; the 1.5 / 2.7 / 3.5 / 4.7 s figures in the superseded end-to-end pin were sample points, not
  // thresholds. chaseGoal fires strictly past the threshold: one tick either side is pinned.
  const far: [number, number, number] = [1000, 0, 0]
  const spot: [number, number, number] = [0, 0, 0]
  const fresh = (seenAt = 100) => {
    const c = newChase()
    seeEnemy(c, spot, seenAt)
    return c
  }
  it('threshold 2.0 s at aggression 1, strict >, one tick either side', () => {
    expect(chaseGoal(fresh(), far, 100 + 2 * TICK_RATE, false, true, 1)).toBeNull()
    expect(chaseGoal(fresh(), far, 101 + 2 * TICK_RATE, false, true, 1)).toEqual(spot)
  })
  it('threshold 4.0 s at aggression 0, strict >, one tick either side', () => {
    expect(chaseGoal(fresh(), far, 100 + 4 * TICK_RATE, false, true, 0)).toBeNull()
    expect(chaseGoal(fresh(), far, 101 + 4 * TICK_RATE, false, true, 0)).toEqual(spot)
  })
  it('threshold 3.0 s at the 0.5 default, strict >, one tick either side', () => {
    expect(chaseGoal(fresh(), far, 100 + 3 * TICK_RATE, false, true)).toBeNull()
    expect(chaseGoal(fresh(), far, 101 + 3 * TICK_RATE, false, true)).toEqual(spot)
  })
  it('+3 s with a sniper rifle, superseding the crouch second, strict >, one tick either side', () => {
    // aggression 1 with a sniper: 2 + 0 + 3 = 5 s; crouching does not add on top.
    expect(chaseGoal(fresh(), far, 100 + 5 * TICK_RATE, false, true, 1, true)).toBeNull()
    expect(chaseGoal(fresh(), far, 101 + 5 * TICK_RATE, false, true, 1, true)).toEqual(spot)
    expect(chaseGoal(fresh(), far, 100 + 5 * TICK_RATE, true, true, 1, true)).toBeNull()
    expect(chaseGoal(fresh(), far, 101 + 5 * TICK_RATE, true, true, 1, true)).toEqual(spot)
  })
  it('+1 s crouching when not sniping, strict >, one tick either side', () => {
    // aggression 1 crouched: 2 + 0 + 1 = 3 s.
    expect(chaseGoal(fresh(), far, 100 + 3 * TICK_RATE, true, true, 1)).toBeNull()
    expect(chaseGoal(fresh(), far, 101 + 3 * TICK_RATE, true, true, 1)).toEqual(spot)
  })
  it('a fresh sighting restarts the wait (the visible case never chases)', () => {
    // While the enemy is visible the caller refreshes the spot and never calls chaseGoal; the next
    // hidden stretch is timed from the newest sighting.
    const c = fresh()
    seeEnemy(c, spot, 400)
    expect(chaseGoal(c, far, 400 + 2 * TICK_RATE, false, true, 1)).toBeNull()
    expect(chaseGoal(c, far, 401 + 2 * TICK_RATE, false, true, 1)).toEqual(spot)
  })
  it('an enemy never seen has no spot to chase: the heard-clue branch in bot.ts owns that case and starts at once', () => {
    // !haveSeenEnemy in the source fires the move at once; the sim has no last-seen position without a
    // sighting, so the unseen enemy is hunted through reactedClue (bot.ts hunt branch), not chaseGoal.
    expect(chaseGoal(newChase(), far, 100000, false, true, 0)).toBeNull()
  })
})
