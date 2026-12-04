import { describe, expect, it } from 'vitest'
import { TICK_RATE } from '../src/constants'
import { Game, type Player } from '../src/game'
import { loadArena } from '../src/maps/arena'

// CHalfLifeMultiplay::FPlayerCanRespawn (multiplay_gamerules.cpp:3862-3915, [R] source-read, ReGameDLL).
// GetIntoGame (player.cpp:10739-10768) asks it once, when a player enters the game:
//   - m_iNumSpawns > 0 -> no (a player never spawns twice in a round);
//   - both teams have players AND gpGlobals->time > m_fRoundStartTime + mp_roundrespawn_time (20) -> no;
//   - otherwise yes. m_fRoundStartTime is stamped at RestartRound (:2820), so freeze counts inside the 20 s.
// A refused joiner becomes an observer until the next round (no retry).
const map = loadArena()
const WINDOW = 20 * TICK_RATE

function setup() {
  const g = new Game(map, 7)
  g.awaitingStart = false
  g.addPlayer(1, 't1', 'T')
  g.addPlayer(2, 't2', 'T')
  g.addPlayer(3, 'c1', 'CT')
  g.addPlayer(4, 'c2', 'CT')
  g.startRound()
  return g
}
const stepN = (g: Game, n: number) => {
  for (let i = 0; i < n; i++) g.step()
}

describe('respawn window for joiners (FPlayerCanRespawn)', () => {
  it('a joiner 10 s into the round (freeze 6 s + 4 s live) spawns alive at once', () => {
    const g = setup()
    stepN(g, 10 * TICK_RATE)
    expect(g.phase).toBe('live')
    const late = g.addPlayer(9, 'late', 'CT')
    g.step()
    expect(late.alive).toBe(true)
    expect(late.health).toBe(100)
  })

  it('the window is 20 s from the round restart: last tick inside spawns, the next tick after does not', () => {
    const inside = setup()
    stepN(inside, WINDOW - 1)
    const a = inside.addPlayer(9, 'in', 'CT')
    inside.step()
    expect(a.alive).toBe(true)

    const outside = setup()
    stepN(outside, WINDOW)
    const b = outside.addPlayer(9, 'out', 'CT')
    outside.step()
    expect(b.alive).toBe(false)
  })

  it('a joiner after the window waits for the next round and is not retried while the round runs', () => {
    const g = setup()
    stepN(g, WINDOW + 50)
    const late = g.addPlayer(9, 'late', 'T')
    stepN(g, 500)
    expect(late.alive).toBe(false)
  })

  it('a player who already spawned this round (numSpawns > 0) is not respawned inside the window', () => {
    const g = setup()
    stepN(g, 10 * TICK_RATE)
    const died = g.players.get(3) as Player
    died.alive = false
    died.health = 0
    stepN(g, 200)
    expect(died.alive).toBe(false)
  })

  it('the 20 s limit applies only while both teams have players', () => {
    const g = setup()
    g.removePlayer(3)
    g.removePlayer(4)
    stepN(g, WINDOW + 500)
    const joiner = g.addPlayer(11, 'new', 'CT')
    // both teams have players: the limit applies
    g.step()
    expect(joiner.alive).toBe(false)
    const g2 = setup()
    g2.removePlayer(1)
    g2.removePlayer(2)
    g2.removePlayer(3)
    g2.removePlayer(4)
    stepN(g2, WINDOW + 500)
    const solo = g2.addPlayer(12, 'solo', 'T')
    g2.step()
    expect(solo.alive).toBe(true) // CT has nobody: the 20 s rule is skipped
  })

  it('the next round clears numSpawns: everyone spawns at the restart', () => {
    const g = setup()
    stepN(g, 30 * TICK_RATE)
    const late = g.addPlayer(9, 'late', 'T')
    stepN(g, 10)
    expect(late.alive).toBe(false)
    g.startRound()
    expect(late.alive).toBe(true)
  })
})
