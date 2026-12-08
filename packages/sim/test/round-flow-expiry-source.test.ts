import { describe, expect, it } from 'vitest'
import { FREEZE_SECONDS, ROUND_TIME_SECONDS, TICK_RATE } from '../src/constants'
import { Game, type GameEvent } from '../src/game'
import { loadArena } from '../src/maps/arena'

/**
 * Row 1.46 round-timer expiry [R + oracle: with a 12 s round time, expiry ended nothing, docs/roundtime-spawns-oracle.md,
 * PR #542]. Source: the reference source tree
 * multiplay_gamerules.cpp CheckRoundTimeExpired 3027-3112 and HasRoundTimeExpired 3170-3195. On a map
 * with no bomb target, hostage, escape zone or VIP zone every scenario branch is skipped (the
 * roundover cvar is add-on-flag only), so expiry has no winner, no banner and no score: it only
 * sets m_fRoundStartTime = time + 60, which re-arms the clock (remaining = roundtime + 60), and
 * the same no-op repeats at every later expiry. aim_duztec carries none of those entities.
 */
const map = loadArena()

describe('round timer expiry on an objective-less map', () => {
  it('stays inert across several expiry windows (300 s, then re-armed 360 s windows), and elimination still ends the round', () => {
    const g = new Game(map, 7)
    g.awaitingStart = false
    const t = [g.addPlayer(1, 't1', 'T'), g.addPlayer(2, 't2', 'T')]
    const ct = [g.addPlayer(3, 'c1', 'CT'), g.addPlayer(4, 'c2', 'CT')]
    g.startRound()
    const ev: GameEvent[] = []
    const horizon = (FREEZE_SECONDS + ROUND_TIME_SECONDS + 2 * 360 + 30) * TICK_RATE
    for (let i = 0; i < horizon; i++) ev.push(...g.step())
    expect(ev.filter((e) => e.t === 'roundEnd')).toEqual([])
    expect(g.phase).toBe('live')
    expect(g.score).toEqual({ T: 0, CT: 0 })
    for (const p of t) {
      p.alive = false
      p.health = 0
    }
    const after: GameEvent[] = []
    for (let i = 0; i < 5; i++) after.push(...g.step())
    expect(after.filter((e) => e.t === 'roundEnd')).toEqual([{ t: 'roundEnd', winner: 'CT' }])
    expect(ct.every((p) => p.alive)).toBe(true)
  })
})
