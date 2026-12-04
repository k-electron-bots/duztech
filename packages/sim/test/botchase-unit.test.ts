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
