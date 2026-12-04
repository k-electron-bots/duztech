import { describe, expect, it } from 'vitest'
import { Game } from '../src/game'
import { loadArena } from '../src/maps/arena'

/**
 * Spawn rules, rows 1.123 + 1.135.
 * 1.123: spawn facing = the spawn entity's angles (map-data oracle; all 38 arena spawn entities
 * carry angles "0 0 0", i.e. yaw 0 = +x east).
 * 1.135 (source player.cpp SelectSpawnSpot/EntSelectSpawnPoint): per-team cycling FORWARD in map
 * entity order from the team's last spot (CT info_player_start, T info_player_deathmatch); a spot
 * is skipped when a living player is within 64.0u (MAX_PLAYER_USE_RADIUS, player.h:63); a full
 * circle falls back to the first candidate - shared spot, no telefrag (the kill cvar is a
 * ReGameDLL addon, default off).
 */
const map = loadArena()

const newGame = (): Game => {
  const g = new Game(map, 8)
  g.awaitingStart = false
  return g
}

describe('1.123 spawn facing = the entity angles (all zero in the arena)', () => {
  it('every spawn faces the entity yaw 0, both teams', () => {
    const g = newGame()
    const t = g.addPlayer(1, 't', 'T')
    const ct = g.addPlayer(2, 'ct', 'CT')
    g.spawn(t)
    g.spawn(ct)
    expect(t.move.yaw).toBe(0)
    expect(ct.move.yaw).toBe(0)
  })
})

describe('1.135 spawn-point selection (source cycling)', () => {
  it('consecutive spawns cycle forward in entity order from the last spot', () => {
    const g = newGame()
    const a = g.addPlayer(1, 'a', 'T')
    const b = g.addPlayer(2, 'b', 'T')
    g.spawn(a)
    g.spawn(b)
    expect(a.move.pos).toEqual(map.spawns.T[0])
    expect(b.move.pos).toEqual(map.spawns.T[1])
  })

  it('a living player within 64u of the next spot skips it (56u: blocked)', () => {
    const g = newGame()
    const blocker = g.addPlayer(1, 'x', 'CT')
    blocker.alive = true
    const near = map.spawns.T[1] as number[]
    blocker.move.pos = [near[0] + 56, near[1], near[2]] as typeof blocker.move.pos
    const a = g.addPlayer(2, 'a', 'T')
    const b = g.addPlayer(3, 'b', 'T')
    g.spawn(a) // takes T[0]
    g.spawn(b) // T[1] blocked at 56u -> T[2]
    expect(b.move.pos).toEqual(map.spawns.T[2])
  })

  it('64u boundary: a living player 70u away does NOT block the spot', () => {
    const g = newGame()
    const blocker = g.addPlayer(1, 'x', 'CT')
    blocker.alive = true
    const near = map.spawns.T[1] as number[]
    blocker.move.pos = [near[0] + 70, near[1], near[2]] as typeof blocker.move.pos
    const a = g.addPlayer(2, 'a', 'T')
    const b = g.addPlayer(3, 'b', 'T')
    g.spawn(a)
    g.spawn(b)
    expect(b.move.pos).toEqual(map.spawns.T[1])
  })

  it('dead players do not block a spot (ReGameDLL_FIXES living-only check)', () => {
    const g = newGame()
    const corpse = g.addPlayer(1, 'x', 'CT')
    corpse.alive = false
    corpse.move.pos = map.spawns.T[1]
    const a = g.addPlayer(2, 'a', 'T')
    const b = g.addPlayer(3, 'b', 'T')
    g.spawn(a)
    g.spawn(b)
    expect(b.move.pos).toEqual(map.spawns.T[1])
  })

  it('a full circle falls back to the first candidate: shared spot, nobody dies', () => {
    const g = newGame()
    // Occupy every T spot with a living CT.
    map.spawns.T.forEach((s, i) => {
      const o = g.addPlayer(10 + i, `x${i}`, 'CT')
      o.alive = true
      o.move.pos = [...s] as typeof o.move.pos
    })
    const late = g.addPlayer(99, 'late', 'T')
    g.spawn(late)
    expect(late.alive).toBe(true)
    expect(late.move.pos).toEqual(map.spawns.T[0]) // shared first candidate, no telefrag
    expect(g.players.get(10)?.alive).toBe(true) // the occupant is unharmed
  })
})
