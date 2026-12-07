import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { botMemOf, botThink } from '../src/bot'
import { cadenceEveryFrame, cadenceReset } from './support/cadence-seam'
import {
  keepCurrentThreat,
  SIGNIFICANT_RANGE_FRACTION,
  significantlyCloser,
} from '../src/botthreat'
import { Game, type Player } from '../src/game'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'

// Row 1.196 threat stickiness [R] (REGAMEDLL_ADD): cs_bot_vision.cpp:988-1006 keeps the current threat unless a visible rival
// is under 0.7 of its range (IsSignificantlyCloser, cs_bot.h:1376, strict).
describe('significantlyCloser / keepCurrentThreat (pure)', () => {
  it('the fraction is 0.7 and the boundary is strict', () => {
    expect(SIGNIFICANT_RANGE_FRACTION).toBe(0.7)
    expect(significantlyCloser(69.9, 100)).toBe(true)
    expect(significantlyCloser(70, 100)).toBe(false)
    expect(significantlyCloser(70.1, 100)).toBe(false)
  })
  it('a missing reference counts as closer', () => {
    expect(significantlyCloser(500, null)).toBe(true)
  })
  it('keeps the current threat while it is visible and no rival is significantly closer', () => {
    expect(keepCurrentThreat(1000, [])).toBe(true)
    expect(keepCurrentThreat(1000, [701, 900])).toBe(true)
    expect(keepCurrentThreat(1000, [700])).toBe(true)
  })
  it('drops it when a visible rival is under 0.7x, or when the current threat is not visible', () => {
    expect(keepCurrentThreat(1000, [699.9])).toBe(false)
    expect(keepCurrentThreat(1000, [900, 400])).toBe(false)
    expect(keepCurrentThreat(null, [])).toBe(false)
  })
})

const prof = { skill: 0.9, aggression: 1, reactionTime: 0.2, attackDelay: 0, legacy: false }
// Two visible foes, one the bot was already fighting at 600u; the rival's range decides whether it switches.
function twoFoes(rivalRange: number) {
  const g = new Game(loadArena(), 5)
  g.awaitingStart = false
  g.addPlayer(1, 'a', 'T', true)
  g.addPlayer(2, 'b', 'CT', false)
  g.addPlayer(3, 'c', 'CT', false)
  g.step()
  g.freezeUntilTick = 0
  g.phase = 'live'
  const a = g.players.get(1) as Player
  const cur = g.players.get(2) as Player
  const rival = g.players.get(3) as Player
  a.move.pos = [-1544, -1030, 224]
  a.move.onGround = true
  a.move.yaw = 90
  a.input.cmd = { ...a.input.cmd, yaw: 90 }
  const hold = () => {
    for (const [f, r, dx] of [
      [cur, 600, 0],
      [rival, rivalRange, 40],
    ] as const) {
      f.move.pos = [a.move.pos[0] + dx, a.move.pos[1] + r, a.move.pos[2]]
      f.move.vel = [0, 0, 0]
      f.health = 100000
    }
  }
  hold()
  const rng = new Rng(3)
  botThink(g, a, rng, prof)
  const m = botMemOf(a)
  if (!m) throw new Error('no mem')
  m.wasEngaging = true
  m.lastFoe = cur
  return { g, a, cur, rival, hold, rng, m }
}

describe('threat stickiness wired into botThink', () => {
  // Who the bot fights is decision logic: every tick is a full Update (test seam); the last test runs at real cadence.
  beforeEach(() => cadenceEveryFrame())
  afterEach(() => cadenceReset())
  it('a rival only a little closer (0.8x) does not take the bot off its current enemy', () => {
    const { g, a, cur, hold, rng, m } = twoFoes(480)
    for (let i = 0; i < 20; i++) {
      hold()
      botThink(g, a, rng, prof)
      g.step()
    }
    expect(m.lastFoe).toBe(cur)
  })
  it('a rival significantly closer (0.6x) takes it', () => {
    const { g, a, rival, hold, rng, m } = twoFoes(360)
    for (let i = 0; i < 20; i++) {
      hold()
      botThink(g, a, rng, prof)
      g.step()
    }
    expect(m.lastFoe).toBe(rival)
  })
  it('seam off: at real cadence a rival at 0.6x takes the threat within four Update periods, one at 0.8x never does', () => {
    cadenceReset()
    const near = twoFoes(360)
    const far = twoFoes(480)
    for (let i = 0; i < 48; i++) {
      near.hold()
      botThink(near.g, near.a, near.rng, prof)
      near.g.step()
      far.hold()
      botThink(far.g, far.a, far.rng, prof)
      far.g.step()
    }
    expect(near.m.lastFoe).toBe(near.rival)
    expect(far.m.lastFoe).toBe(far.cur)
  })
})
