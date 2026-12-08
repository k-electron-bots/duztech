import { describe, expect, it } from 'vitest'
import { FREEZE_SECONDS, TICK_RATE } from '../src/constants'
import { Game, type Player } from '../src/game'
import { loadArena } from '../src/maps/arena'

// CHalfLifeMultiplay::FPlayerCanRespawn (multiplay_gamerules.cpp:3862-3915, [R] source-read, the reference dll).
// GetIntoGame (player.cpp:10739-10768) asks it once, when a player enters the game:
//   - m_iNumSpawns > 0 -> no (a player never spawns twice in a round);
//   - both teams have players AND gpGlobals->time > m_fRoundStartTime + mp_roundrespawn_time (20) -> no;
//   - otherwise yes.
// m_fRoundStartTime is re-stamped when the freeze ends (OnRoundFreezeEnd :2820, called from CheckFreezePeriodExpired
// :2883-2889), over the RestartRound stamp, so the 20 s run from FREEZE END. A refused joiner becomes an observer
// until the next round (no retry).
const map = loadArena()
const FREEZE = FREEZE_SECONDS * TICK_RATE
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
  it('a joiner 4 s after the freeze ends spawns alive at once', () => {
    const g = setup()
    stepN(g, FREEZE + 4 * TICK_RATE)
    expect(g.phase).toBe('live')
    const late = g.addPlayer(9, 'late', 'CT')
    g.step()
    expect(late.alive).toBe(true)
    expect(late.health).toBe(100)
  })

  it('the window is 20 s from the END of the freeze: 26 s after the restart still spawns, one tick later does not', () => {
    const inside = setup()
    stepN(inside, FREEZE + WINDOW - 1)
    const a = inside.addPlayer(9, 'in', 'CT')
    inside.step() // evaluated at freeze end + exactly 20 s: not strictly more
    expect(a.alive).toBe(true)

    const outside = setup()
    stepN(outside, FREEZE + WINDOW)
    const b = outside.addPlayer(9, 'out', 'CT')
    outside.step()
    expect(b.alive).toBe(false)
  })

  it('a joiner after the window waits for the next round', () => {
    const g = setup()
    stepN(g, FREEZE + WINDOW + 50)
    const late = g.addPlayer(9, 'late', 'T')
    stepN(g, 500)
    expect(late.alive).toBe(false)
  })

  it('joinTried: a joiner refused after the window is not retried when the other team later empties', () => {
    const g = setup()
    stepN(g, FREEZE + WINDOW + 50)
    const late = g.addPlayer(9, 'late', 'T')
    g.step()
    expect(late.alive).toBe(false)
    g.removePlayer(3)
    g.removePlayer(4) // CT is empty now: the 20 s rule would no longer apply to a fresh ask
    stepN(g, 50)
    expect(late.alive).toBe(false)
  })

  it('numSpawns: a player who spawned this round is refused inside the window even when asked again', () => {
    const g = setup()
    stepN(g, FREEZE + 2 * TICK_RATE)
    const died = g.players.get(3) as Player
    expect(died.numSpawns).toBe(1)
    died.alive = false
    died.health = 0
    died.joinTried = false // isolate numSpawns: the once-only ask would otherwise be what blocks it
    stepN(g, 200)
    expect(died.alive).toBe(false)
    died.numSpawns = 0 // control: with no spawn recorded the same player is let back in
    died.joinTried = false
    g.step()
    expect(died.alive).toBe(true)
  })

  it('the 20 s limit applies only while both teams have players', () => {
    const g = setup()
    g.removePlayer(3)
    g.removePlayer(4)
    stepN(g, FREEZE + WINDOW + 500)
    const joiner = g.addPlayer(11, 'new', 'CT')
    g.step()
    expect(joiner.alive).toBe(false) // both teams have players: the limit applies

    const g2 = setup()
    for (const id of [1, 2, 3, 4]) g2.removePlayer(id)
    stepN(g2, FREEZE + WINDOW + 500)
    const solo = g2.addPlayer(12, 'solo', 'T')
    g2.step()
    expect(solo.alive).toBe(true) // CT has nobody: the 20 s rule is skipped
  })

  it('a restart gives a refused joiner their spawn, and counts it once', () => {
    const g = setup()
    stepN(g, FREEZE + 30 * TICK_RATE)
    const late = g.addPlayer(9, 'late', 'T')
    stepN(g, 10)
    expect(late.alive).toBe(false)
    expect(late.numSpawns).toBe(0)
    g.startRound()
    expect(late.alive).toBe(true)
    expect(late.numSpawns).toBe(1) // reset to 0 at the restart, then the spawn counts
  })
})
