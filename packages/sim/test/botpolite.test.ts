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
