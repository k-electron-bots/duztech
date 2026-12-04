import { describe, expect, it } from 'vitest'
import { Game } from '../src/game'
import { loadArena, spawnYawOf } from '../src/maps/arena'

/**
 * Spawn rules, rows 1.123 + 1.135.
 * 1.123: spawn facing = the spawn entity's angles (map-data oracle; all 38 arena spawn entities
 * carry angles "0 0 0", i.e. yaw 0 = +x east).
 * 1.135 (source player.cpp SelectSpawnSpot/EntSelectSpawnPoint): per-team cycling FORWARD in map
 * entity order from the team's last spot (CT info_player_start, T info_player_deathmatch); a spot
 * is skipped when a living player is within 64.0u (MAX_PLAYER_USE_RADIUS, player.h:63); a full
 * circle TELEFRAGS (game.cpp:138 mp_kill_filled_spawn = "1", REGAMEDLL_ADD compiled in;
 * player.cpp:5602-5622): every living player within 64u of the first candidate takes world
 * damage (200 DMG_GENERIC, no attacker) and the spawner takes the spot.
 */
const map = loadArena()

const newGame = (): Game => {
  const g = new Game(map, 8)
  g.awaitingStart = false
  return g
}

describe('1.123 spawn facing = the entity angles (all zero in the arena)', () => {
  it('parses the yaw out of nonzero entity angles ("15 90 0" -> yaw 90), so the all-zero arena is not vacuous', () => {
    expect(spawnYawOf('15 90 0')).toBe(90)
    expect(spawnYawOf('0 270 0')).toBe(270)
    expect(spawnYawOf(undefined)).toBe(0)
  })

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

  it('a full circle telefrags: living players within 64u of the first candidate die to the world', () => {
    const g = newGame()
    // Occupy every T spot with a living CT.
    map.spawns.T.forEach((s, i) => {
      const o = g.addPlayer(10 + i, `x${i}`, 'CT')
      o.alive = true
      o.armor = 100 // placed by hand, so give the armor a telefrag must not consume
      o.move.pos = [...s] as typeof o.move.pos
    })
    // A second victim 40u off the first candidate: the frag is a radius sweep, not a spot check.
    const near = g.addPlayer(50, 'near', 'CT')
    near.alive = true
    near.armor = 100
    const t0 = map.spawns.T[0] as number[]
    near.move.pos = [t0[0] + 40, t0[1], t0[2]] as typeof near.move.pos
    const late = g.addPlayer(99, 'late', 'T')
    g.spawn(late)
    expect(late.alive).toBe(true)
    expect(late.move.pos).toEqual(map.spawns.T[0])
    // World damage (200 DMG_GENERIC, no attacker; player.cpp:5618): house world-death convention
    // is suicide frags -1, health clamps at 0, armor untouched (DMG_GENERIC skips kevlar).
    for (const id of [10, 50]) {
      const v = g.players.get(id)
      expect(v?.alive).toBe(false)
      expect(v?.health).toBe(0)
      expect(v?.armor).toBe(100)
      expect(v?.deaths).toBe(1)
      expect(v?.kills).toBe(-1)
    }
    // Outside the radius (T[1] is 90.5u away): unharmed. T[3] sits at exactly 64.0u; the source
    // sphere test's edge behavior at exactly 64 is unmeasured, so that occupant stays unpinned.
    expect(g.players.get(11)?.alive).toBe(true)
  })

  it('radius boundary vs a fixed blocker: 63u blocks the next spot, 65u leaves it free', () => {
    for (const [dist, ix] of [
      [63, 2],
      [65, 1],
    ] as const) {
      const g = newGame()
      const blocker = g.addPlayer(1, 'x', 'CT')
      blocker.alive = true
      const near = map.spawns.T[1] as number[]
      blocker.move.pos = [near[0] + dist, near[1], near[2]] as typeof blocker.move.pos
      const a = g.addPlayer(2, 'a', 'T')
      const b = g.addPlayer(3, 'b', 'T')
      g.spawn(a) // takes T[0]
      g.spawn(b)
      expect(b.move.pos).toEqual(map.spawns.T[ix])
    }
  })
})
