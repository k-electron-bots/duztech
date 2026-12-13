import { describe, expect, it } from 'vitest'
import { Game, type GameEvent } from '../src/game'
import { loadArena, spawnYawOf } from '../src/maps/arena'

/**
 * Spawn rules, rows 1.123 + 1.135.
 * 1.123: spawn facing = the spawn entity's angles (map-data oracle; all 38 arena spawn entities
 * carry angles "0 0 0", i.e. yaw 0 = +x east).
 * 1.135 (source player.cpp SelectSpawnSpot/EntSelectSpawnPoint): per-team cycling FORWARD in map
 * entity order from the team's last spot (CT info_player_start, T info_player_deathmatch); a spot
 * is skipped when a living player is within 64.0u (MAX_PLAYER_USE_RADIUS, player.h:63); a full
 * circle TELEFRAGS (game.cpp:138 mp_kill_filled_spawn = "1", the add-on flag compiled in;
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
    expect(a.move.pos).toEqual(map.spawnAir.T[0])
    expect(b.move.pos).toEqual(map.spawnAir.T[1])
  })

  it('a living player 56u off the next spot blocks it and its 64u-grid neighbors', () => {
    const g = newGame()
    const blocker = g.addPlayer(1, 'x', 'CT')
    blocker.alive = true
    const near = map.spawns.T[1] as number[]
    blocker.move.pos = [near[0] + 56, near[1], near[2]] as typeof blocker.move.pos
    const a = g.addPlayer(2, 'a', 'T')
    const b = g.addPlayer(3, 'b', 'T')
    g.spawn(a) // takes T[0]
    // T[1] box 40, T[2] box 48, T[3] box 62.5: all blocked; T[4] is 105/80 box: free.
    g.spawn(b)
    expect(b.move.pos).toEqual(map.spawnAir.T[4])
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
    expect(b.move.pos).toEqual(map.spawnAir.T[4])
  })

  it('dead players do not block a spot (the fixes flag living-only check)', () => {
    const g = newGame()
    const corpse = g.addPlayer(1, 'x', 'CT')
    corpse.alive = false
    corpse.move.pos = map.spawns.T[1]
    const a = g.addPlayer(2, 'a', 'T')
    const b = g.addPlayer(3, 'b', 'T')
    g.spawn(a)
    g.spawn(b)
    expect(b.move.pos).toEqual(map.spawnAir.T[1])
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
    const events: GameEvent[] = []
    g.spawn(late, events)
    expect(late.alive).toBe(true)
    expect(late.move.pos).toEqual(map.spawnAir.T[0])
    // World damage (200 DMG_GENERIC; player.cpp:5616): the world loses a frag, not the victim
    // (multiplay_gamerules.cpp:4063-4066). Health clamps at 0 and armor is untouched.
    for (const id of [10, 50]) {
      const v = g.players.get(id)
      expect(v?.alive).toBe(false)
      expect(v?.health).toBe(0)
      expect(v?.armor).toBe(100)
      expect(v?.deaths).toBe(1)
      expect(v?.kills).toBe(0)
    }
    // T[3] sits at exactly 64.0u origin-to-origin, but the engine sphere test measures to the
    // BOX: 64 - 16 = 48 < 64, so that occupant is inside the sweep and dies too.
    for (const id of [13]) {
      const v = g.players.get(id)
      expect(v?.alive).toBe(false)
      expect(v?.health).toBe(0)
    }
    // Outside the box radius (T[1] is 90.5u origin / 67.9u box away): unharmed.
    expect(g.players.get(11)?.alive).toBe(true)
    // Exact replica producer payload; [R] world DeathMsg has killer 0, not victim ID.
    // Compare event counts and fields without assuming sweep order.
    expect(events.filter((e) => e.t === 'kill').sort((a, b) => a.victim - b.victim)).toEqual([
      { t: 'kill', killer: 10, victim: 10, weapon: 'telefrag', headshot: false },
      { t: 'kill', killer: 13, victim: 13, weapon: 'telefrag', headshot: false },
      { t: 'kill', killer: 50, victim: 50, weapon: 'telefrag', headshot: false },
    ])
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
      expect(b.move.pos).toEqual(map.spawnAir.T[ix])
    }
  })

  it('round-1 wedge fix: the 64.0u-adjacent spot is never taken while its neighbor is occupied', () => {
    // The arena T grid has 64.0u rows; origin-distance blocking (< 64) let teammates spawn on
    // adjacent spots, wedged shoulder to shoulder (live spectate pass 12-04). Box blocking skips
    // them: T[2] -> T[3] is exactly 64.0, so the fourth spawner lands past the pair.
    const g = newGame()
    const ps = [1, 2, 3, 4].map((id) => g.addPlayer(id, `p${id}`, 'T'))
    for (const p of ps) g.spawn(p)
    expect(ps[0]?.move.pos).toEqual(map.spawnAir.T[0])
    expect(ps[1]?.move.pos).toEqual(map.spawnAir.T[1]) // 90.5 from T[0]: box 74.5, free
    expect(ps[2]?.move.pos).toEqual(map.spawnAir.T[2]) // 90.5 from T[1]: free
    // T[3] is 64.0 from T[2] (box 48, blocked); T[4]/T[5]/T[6] are 71.6/64.0/64.0 from T[1] or
    // T[2] (all blocked); T[7] is 90.5 diagonal from T[1] and 128 from T[2]: free.
    expect(ps[3]?.move.pos).toEqual(map.spawnAir.T[7])
    // And pairwise: no two spawned players are closer than 80u origin-to-origin on flat ground.
    for (let i = 0; i < ps.length; i++)
      for (let j = i + 1; j < ps.length; j++) {
        const a = ps[i]?.move.pos as number[]
        const b = ps[j]?.move.pos as number[]
        expect(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])).toBeGreaterThan(79.99)
      }
  })

  it('box z axis: feet 63u directly above a spot block it (dz 63), 64u do not (strict <)', () => {
    // Row 1.218: the check point is the airborne spawn entity point (spawnAir), not the dropped point.
    const near = map.spawnAir.T[1] as number[]
    for (const [zoff, ix] of [
      [63, 2],
      [64, 1],
    ] as const) {
      const g = newGame()
      const blocker = g.addPlayer(1, 'x', 'CT')
      blocker.alive = true
      blocker.move.pos = [near[0], near[1], near[2] + zoff] as typeof blocker.move.pos
      const a = g.addPlayer(2, 'a', 'T')
      const b = g.addPlayer(3, 'b', 'T')
      g.spawn(a) // T[0]: 3D box distance to the blocker is 92.6: free
      g.spawn(b) // T[1] is directly below the box bottom by zoff; T[2] is 92.6: free
      expect(b.move.pos).toEqual(map.spawnAir.T[ix])
    }
  })

  it('box z axis: a DUCKED blocker 100u below BLOCKS - the engine ducked box is 50 tall, not 36', () => {
    // Row 1.218: offsets are measured from the airborne spawn entity point (spawnAir).
    const near = map.spawnAir.T[1] as number[]
    // The engine's ducked entity box is mins (-16,-16,-18) / maxs (16,16,32)
    // (client.cpp:5177-5181, util.h:86-87) with the origin dropped 18u by PM_Duck
    // (pm_shared.cpp:2176): a ducked player on the floor spans floor to floor+50, not the 36
    // movement hull. So 100u below: ducked box top sits 50u under the spot (50 < 64 -> blocked),
    // standing 28u under (blocked); 115u below: ducked 65u under (free), standing 43u (blocked).
    // 100u below with the old 36 box lands exactly on the strict-64 edge and is ulp-fragile
    // (63.9999... < 64), so the RED discriminator is the 105u row: free under a 36 box (69u
    // under the spot), blocked under the correct 50 box (55u under). The 100u rows pin the
    // fixed behavior on both sides; 115u pins the new far edge (65u under -> free).
    for (const [ducked, zoff, ix] of [
      [false, 100, 2],
      [true, 100, 2],
      [true, 105, 2],
      [true, 115, 1],
      [false, 115, 2],
    ] as const) {
      const g = newGame()
      const blocker = g.addPlayer(1, 'x', 'CT')
      blocker.alive = true
      blocker.move.ducked = ducked
      blocker.move.pos = [near[0], near[1], near[2] - zoff] as typeof blocker.move.pos
      const a = g.addPlayer(2, 'a', 'T')
      const b = g.addPlayer(3, 'b', 'T')
      g.spawn(a)
      g.spawn(b)
      expect(b.move.pos).toEqual(map.spawnAir.T[ix])
    }
  })
})

describe('1.218 spawn-validity sphere tests the spawn entity point (air), not the floor-dropped point', () => {
  // Row 1.218 (judge 1.207/#556 ruling): placement puts the player at the spawn entity origin + 1
  // (map.spawnAir, ~25u above the floor) and the source's IsSpawnPointValid sphere test reads the
  // same airborne spawn point. The blocked-scan and the telefrag sweep must both test map.spawnAir,
  // not the floor-dropped map.spawns. The discriminator is the 24.97u vertical gap: a box top 5u
  // under the dropped point is 60.2u from it (blocks the dropped check) but 67.1u from the air
  // point at 76u horizontal (free under the source check).
  it('the arena T spawns really float ~25u, so the gap discriminator is not vacuous', () => {
    const lift = map.spawnAir.T.map((s, i) => s[2] - (map.spawns.T[i] as number[])[2])
    expect(Math.min(...lift)).toBeGreaterThan(20)
  })

  it('blocked-scan: a box in the gap does NOT block the spot (spot taken)', () => {
    const g = newGame()
    // Gap blocker 76u west of T[0] (open map edge, no other spot interaction): 60.2 from the
    // dropped point (<64, blocks the old check) but 67.1 from the air point (free). T[0] is the
    // first candidate, so the fixed scan takes it; the dropped check skips past it.
    const blocker = g.addPlayer(50, 'gap', 'CT')
    blocker.alive = true
    const d = map.spawns.T[0] as number[]
    blocker.move.pos = [d[0] - 76, d[1], d[2] - 77] as typeof blocker.move.pos
    const b = g.addPlayer(99, 'b', 'T')
    g.spawn(b)
    expect(b.move.pos).toEqual(map.spawnAir.T[0])
  })

  it('telefrag sweep: a player in the gap near the first candidate is NOT fragged', () => {
    const g = newGame()
    // Occupy every T spot at its air point (blocks both check points), forcing a full circle.
    map.spawnAir.T.forEach((s, i) => {
      const o = g.addPlayer(10 + i, `x${i}`, 'CT')
      o.alive = true
      o.armor = 100
      o.move.pos = [...s] as typeof o.move.pos
    })
    // Victim 76u west of T[0], box top 5u under the dropped point: inside the dropped sphere
    // (60.2), outside the air sphere (67.1). x-76 is open map edge; no other spot interaction.
    const victim = g.addPlayer(50, 'victim', 'CT')
    victim.alive = true
    victim.armor = 100
    const d = map.spawns.T[0] as number[]
    victim.move.pos = [d[0] - 76, d[1], d[2] - 77] as typeof victim.move.pos
    const late = g.addPlayer(99, 'late', 'T')
    const events: GameEvent[] = []
    g.spawn(late, events)
    expect(late.move.pos).toEqual(map.spawnAir.T[0])
    expect(victim.alive).toBe(true)
    expect(victim.deaths).toBe(0)
    expect(events.filter((e) => e.t === 'kill').map((e) => e.victim)).not.toContain(50)
  })
})
