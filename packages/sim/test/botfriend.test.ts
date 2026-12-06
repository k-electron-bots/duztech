import { describe, expect, it } from 'vitest'
import {
  FRIEND_RADIUS,
  FRIEND_RECHECK_TICKS,
  FRIEND_SPACE,
  friendInTheWay,
  newFriend,
  politeStep,
  politeTicks,
} from '../src/botfriend'

/** Row 1.0xx friend in the way [R]: cs_bot_pathfind.cpp:1097-1166 (check), :1484-1525 (polite wait). */
describe('friend in the way constants [R]', () => {
  it('uses the source constants', () => {
    expect(FRIEND_RECHECK_TICKS).toBe(50) // 0.5 s at 100 Hz
    expect(FRIEND_SPACE).toBe(100)
    expect(FRIEND_RADIUS).toBe(30)
  })
  it('polite wait is 5 - 3 * aggression seconds', () => {
    expect(politeTicks(0)).toBe(500)
    expect(politeTicks(1)).toBe(200)
    expect(politeTicks(0.5)).toBe(350)
  })
})

describe('friendInTheWay', () => {
  const me: [number, number, number] = [0, 0, 0]
  const goal: [number, number, number] = [300, 0, 0]
  it('a friend ahead on the line, inside 100u, blocks', () => {
    expect(friendInTheWay(newFriend(), 0, me, goal, [[60, 0, 0]])).toBe(true)
  })
  it('a friend beyond 100u does not', () => {
    expect(friendInTheWay(newFriend(), 0, me, goal, [[101, 0, 0]])).toBe(false)
    expect(friendInTheWay(newFriend(), 0, me, goal, [[99, 0, 0]])).toBe(true)
  })
  it('a friend 30u or more off the line does not; under 30u does', () => {
    expect(friendInTheWay(newFriend(), 0, me, goal, [[60, 30, 0]])).toBe(false)
    expect(friendInTheWay(newFriend(), 0, me, goal, [[60, 29, 0]])).toBe(true)
  })
  it('a friend behind is ignored', () => {
    expect(friendInTheWay(newFriend(), 0, me, goal, [[-40, 0, 0]])).toBe(false)
  })
  it('re-checks only every 0.5 s and returns the last answer between', () => {
    const f = newFriend()
    expect(friendInTheWay(f, 0, me, goal, [[60, 0, 0]])).toBe(true)
    expect(friendInTheWay(f, 49, me, goal, [])).toBe(true)
    expect(friendInTheWay(f, 50, me, goal, [])).toBe(false)
  })
})

describe('politeStep', () => {
  it('waits, then after the polite time repaths and moves that tick, then waits again', () => {
    const f = newFriend()
    const n = politeTicks(0.5)
    expect(politeStep(f, 0, true, 0.5)).toEqual({ hold: true, repath: false })
    expect(politeStep(f, n - 1, true, 0.5)).toEqual({ hold: true, repath: false })
    expect(politeStep(f, n, true, 0.5)).toEqual({ hold: false, repath: true })
    expect(politeStep(f, n + 1, true, 0.5)).toEqual({ hold: true, repath: false })
  })
  it('the wait ends the moment the friend is gone', () => {
    const f = newFriend()
    politeStep(f, 0, true, 0.5)
    expect(politeStep(f, 10, false, 0.5)).toEqual({ hold: false, repath: false })
  })
})
