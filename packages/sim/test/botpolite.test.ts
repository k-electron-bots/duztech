import { describe, expect, it } from 'vitest'
import {
  AVOID_FRIEND_TICKS,
  FRIEND_RADIUS,
  PERSONAL_SPACE,
  friendInTheWay,
  newPolite,
  politeDuration,
  politeStep,
} from '../src/botpolite'

// Source: cs_bot_pathfind.cpp IsFriendInTheWay :1097-1167 and the polite wait in UpdatePathMovement :1484-1510.
describe('friendInTheWay [R]', () => {
  const me: [number, number, number] = [0, 0, 0]
  const goal: [number, number, number] = [400, 0, 0]
  it('constants: 100u personal space, 30u radius, 0.5 s re-check', () => {
    expect([PERSONAL_SPACE, FRIEND_RADIUS, AVOID_FRIEND_TICKS]).toEqual([100, 30, 50])
  })
  it('a friend on the line within 100u blocks', () => {
    expect(friendInTheWay(me, goal, [[60, 0, 0]])).toBe(true)
  })
  it('a friend 31u off the line does not, 29u does', () => {
    expect(friendInTheWay(me, goal, [[60, 31, 0]])).toBe(false)
    expect(friendInTheWay(me, goal, [[60, 29, 0]])).toBe(true)
  })
  it('a friend behind does not block', () => {
    expect(friendInTheWay(me, goal, [[-40, 0, 0]])).toBe(false)
  })
  it('a friend beyond 100u does not block, 99u does', () => {
    expect(friendInTheWay(me, goal, [[101, 0, 0]])).toBe(false)
    expect(friendInTheWay(me, goal, [[99, 0, 0]])).toBe(true)
  })
  it('past the goal the distance is taken to the goal itself', () => {
    expect(friendInTheWay(me, [50, 0, 0], [[90, 0, 0]])).toBe(false)
    expect(friendInTheWay(me, [50, 0, 0], [[75, 0, 0]])).toBe(true)
  })
})

describe('politeStep [R]', () => {
  const blockedAt = (m: ReturnType<typeof newPolite>, t: number, aggr = 0.5) =>
    politeStep(m, t, aggr, true, true)
  it('wait lasts 5 - 3 x aggression seconds', () => {
    expect(politeDuration(0)).toBe(500)
    expect(politeDuration(1)).toBe(200)
    expect(politeDuration(0.5)).toBe(350)
  })
  it('waits (no movement) until the timer elapses, then moves and asks for a new path', () => {
    const m = newPolite()
    expect(blockedAt(m, 0)).toEqual({ wait: true, repath: false })
    expect(blockedAt(m, 349)).toEqual({ wait: true, repath: false })
    expect(blockedAt(m, 350)).toEqual({ wait: false, repath: true })
  })
  it('the friend leaving ends the wait at once and moves', () => {
    const m = newPolite()
    blockedAt(m, 0)
    expect(politeStep(m, 60, 0.5, true, false)).toEqual({ wait: false, repath: false })
  })
  it('an attacking bot never waits', () => {
    const m = newPolite()
    expect(politeStep(m, 0, 0.5, false, true)).toEqual({ wait: false, repath: false })
  })
})

describe('mutual head-on wait ends at the source bound (:1486-1500)', () => {
  it("two bots in each other's way both wait 5 - 3 x aggression s, then both repath", () => {
    const aggr = 0.5
    const a = newPolite()
    const b = newPolite()
    // Two bots head-on: each is the other's blocker for as long as neither moves.
    expect(friendInTheWay([0, 0, 0], [200, 0, 0], [[60, 0, 0]])).toBe(true)
    expect(friendInTheWay([60, 0, 0], [-140, 0, 0], [[0, 0, 0]])).toBe(true)
    const bound = politeDuration(aggr)
    expect(bound).toBe(Math.round(3.5 * 100))
    let waitedA = 0
    let waitedB = 0
    let repathA = -1
    let repathB = -1
    for (let t = 0; t < bound + 50; t++) {
      const ra = politeStep(a, t, aggr, true, true)
      const rb = politeStep(b, t, aggr, true, true)
      if (ra.wait && repathA < 0) waitedA++
      if (rb.wait && repathB < 0) waitedB++
      if (ra.repath && repathA < 0) repathA = t
      if (rb.repath && repathB < 0) repathB = t
    }
    expect(waitedA).toBe(bound)
    expect(waitedB).toBe(bound)
    expect(repathA).toBe(bound)
    expect(repathB).toBe(bound)
  })
  it('after the repath a bot that is still blocked starts a fresh wait, never an unbounded one', () => {
    const a = newPolite()
    const bound = politeDuration(0.5)
    let run = 0
    let longest = 0
    for (let t = 0; t < 5 * bound; t++) {
      const r = politeStep(a, t, 0.5, true, true)
      run = r.wait ? run + 1 : 0
      longest = Math.max(longest, run)
    }
    expect(longest).toBeLessThanOrEqual(bound)
  })
})
