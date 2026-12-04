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
 * "Within 64.0u" is the engine's FIND_ENTITY_IN_SPHERE (Xash3D sv_game.c pfnFindEntityInSphere):
 * distance from the spot to the player's BOX (absmin/absmax, 0 inside), strictly below 64. A
 * standing player is +-16 x/y and 72 tall (36 ducked), so on flat ground a player blocks spots up
 * to 79.99u origin-to-origin - the 64.0u-adjacent arena spots are always blocked, which is the
 * round-1 teammate-wedge fix (players land >=128u apart on the 64u grid rows).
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

  it('box reach: a living player 70u away (54u box distance) BLOCKS the spot', () => {
    const g = newGame()
    const blocker = g.addPlayer(1, 'x', 'CT')
    blocker.alive = true
    const near = map.spawns.T[1] as number[]
    blocker.move.pos = [near[0] + 70, near[1], near[2]] as typeof blocker.move.pos
    const a = g.addPlayer(2, 'a', 'T')
    const b = g.addPlayer(3, 'b', 'T')
    g.spawn(a) // takes T[0]
    // T[1] blocked by the blocker (54); T[2] blocked too (box 48); T[3] blocked by a (48); T[4] free.
    g.spawn(b)
    expect(b.move.pos).toEqual(map.spawns.T[4])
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
    // T[3] sits at exactly 64.0u origin-to-origin, but the engine sphere test measures to the
    // BOX: 64 - 16 = 48 < 64, so that occupant is inside the sweep and dies too.
    for (const id of [13]) {
      const v = g.players.get(id)
      expect(v?.alive).toBe(false)
      expect(v?.health).toBe(0)
    }
    // Outside the box radius (T[1] is 90.5u origin / 74.5u box away): unharmed.
    expect(g.players.get(11)?.alive).toBe(true)
  })

  it('box boundary vs a fixed blocker: 79u origin (63u box) blocks, 80u origin (64u box) leaves free (engine strict <)', () => {
    for (const [dist, ix] of [
      [79, 4],
      [80, 1],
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

  it('round-1 wedge fix: the 64.0u-adjacent spot is never taken while its neighbor is occupied', () => {
    // The arena T grid has 64.0u rows; origin-distance blocking (< 64) let teammates spawn on
    // adjacent spots, wedged shoulder to shoulder (live spectate pass 12-04). Box blocking skips
    // them: T[2] -> T[3] is exactly 64.0, so the fourth spawner lands past the pair.
    const g = newGame()
    const ps = [1, 2, 3, 4].map((id) => g.addPlayer(id, `p${id}`, 'T'))
    for (const p of ps) g.spawn(p)
    expect(ps[0]?.move.pos).toEqual(map.spawns.T[0])
    expect(ps[1]?.move.pos).toEqual(map.spawns.T[1]) // 90.5 from T[0]: box 74.5, free
    expect(ps[2]?.move.pos).toEqual(map.spawns.T[2]) // 90.5 from T[1]: free
    // T[3] is 64.0 from T[2] (box 48, blocked); T[4]/T[5]/T[6] are 71.6/64.0/64.0 from T[1] or
    // T[2] (all blocked); T[7] is 90.5 diagonal from T[1] and 128 from T[2]: free.
    expect(ps[3]?.move.pos).toEqual(map.spawns.T[7])
    // And pairwise: no two spawned players are closer than 80u origin-to-origin on flat ground.
    for (let i = 0; i < ps.length; i++)
      for (let j = i + 1; j < ps.length; j++) {
        const a = ps[i]?.move.pos as number[]
        const b = ps[j]?.move.pos as number[]
        expect(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])).toBeGreaterThan(79.99)
      }
  })

  it('box z axis: a standing player 135u above the row blocks every spot (telefrag), 136u does not', () => {
    const g = newGame()
    const blocker = g.addPlayer(1, 'x', 'CT')
    blocker.alive = true
    blocker.armor = 100
    const near = map.spawns.T[1] as number[]
    blocker.move.pos = [near[0], near[1], near[2] + 135] as typeof blocker.move.pos // dz 63 to a 72 box
    const a = g.addPlayer(2, 'a', 'T')
    const b = g.addPlayer(3, 'b', 'T')
    g.spawn(a) // T[0]: 90.5 origin but dz 63 + dx 74.5 -> box hypot(74.5, 63) = 97.6, free... a blocks nothing
    g.spawn(b) // every spot is dz 63 under the blocker: full circle, telefrag, b takes T[1]
    expect(blocker.alive).toBe(false)
    expect(b.move.pos).toEqual(map.spawns.T[1])
    const g2 = newGame()
    const high = g2.addPlayer(1, 'x', 'CT')
    high.alive = true
    high.move.pos = [near[0], near[1], near[2] + 136] as typeof high.move.pos // dz 64: strict < leaves free
    const a2 = g2.addPlayer(2, 'a', 'T')
    const b2 = g2.addPlayer(3, 'b', 'T')
    g2.spawn(a2)
    g2.spawn(b2)
    expect(high.alive).toBe(true)
    expect(b2.move.pos).toEqual(map.spawns.T[1])
  })

  it('box z axis: a DUCKED player 100u above leaves the spot free (36 box) where standing (72) would block', () => {
    const g = newGame()
    const duck = g.addPlayer(1, 'x', 'CT')
    duck.alive = true
    duck.move.ducked = true
    const near = map.spawns.T[1] as number[]
    duck.move.pos = [near[0], near[1], near[2] + 100] as typeof duck.move.pos // dz 64 to a 36 box: free
    const a = g.addPlayer(2, 'a', 'T')
    const b = g.addPlayer(3, 'b', 'T')
    g.spawn(a)
    g.spawn(b)
    expect(duck.alive).toBe(true)
    expect(b.move.pos).toEqual(map.spawns.T[1])
  })
})
