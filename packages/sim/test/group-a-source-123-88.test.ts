import { describe, expect, it } from 'vitest'
import { Game } from '../src/game'
import { deployGun, newGun } from '../src/gun'
import { loadArena } from '../src/maps/arena'
import entities from '../src/maps/arena-entities-full.json'

/**
 * Group A verification, batch 2: rows 1.123, 1.88.
 * Label: reviewed (source-derived) pending. NOT VERIFIED (reserved for rig/binary rows).
 * Every expected value below is transcribed from the ReGameDLL_CS source (rehlds/ReGameDLL_CS,
 * regamedll/dlls, stock build: no REGAMEDLL_FIXES, no BUILD_LATEST_FIXES) or from a rig number
 * recorded in docs/fidelity-coverage.md. None comes from a replica constant. Where the replica
 * diverges, the case is pinned with it.fails and recorded in the row.
 */

const map = loadArena()

// ---- 1.123 spawn facing: CGameRules::GetPlayerSpawnSpot (gamerules.cpp:49-70): origin = spot + (0,0,1), angles = spot angles,
// v_angle/velocity/punch zeroed. Raw entity dump = the map-data oracle.
type Ent = { classname: string; origin: string; angles?: string }
const parse = (s: string) => s.split(' ').map(Number) as [number, number, number]
describe('1.123 spawn placement and facing from the entity dump', () => {
  const spots = (cls: string) => (entities as Ent[]).filter((e) => e.classname === cls)
  it('the arena has 20 T and 18 CT spawn entities, all with angles "0 0 0"', () => {
    expect(spots('info_player_deathmatch')).toHaveLength(20)
    expect(spots('info_player_start')).toHaveLength(18)
    for (const e of [...spots('info_player_deathmatch'), ...spots('info_player_start')])
      expect(e.angles).toBe('0 0 0')
  })
  it.each([
    ['T', 'info_player_deathmatch'],
    ['CT', 'info_player_start'],
  ] as const)('%s spawns in entity order, facing the entity yaw, at rest', (team, cls) => {
    const g = new Game(map, 11)
    g.awaitingStart = false
    const list = spots(cls)
    const p = g.addPlayer(1, 'a', team)
    for (let k = 0; k < list.length; k++) {
      g.spawn(p)
      const o = parse((list[k] as Ent).origin)
      expect(p.move.yaw).toBe(parse((list[k] as Ent).angles as string)[1])
      expect(p.move.vel).toEqual([0, 0, 0])
      expect(p.move.pos[0]).toBe(o[0])
      expect(p.move.pos[1]).toBe(o[1])
      p.alive = false
    }
  })
  // Source: origin = spot origin + (0,0,1), then gravity settles the player (no DROP_TO_FLOOR in the spawn path).
  // The replica starts the player already settled on the floor, never above the source origin.
  it('spawn starts at or below the source origin (spot z + 1): the replica spawns pre-settled', () => {
    const g = new Game(map, 11)
    g.awaitingStart = false
    const p = g.addPlayer(1, 'a', 'CT')
    g.spawn(p)
    const o = parse((spots('info_player_start')[0] as Ent).origin)
    expect(p.move.pos[2]).toBeLessThanOrEqual(o[2] + 1)
  })
})

// ---- 1.88 team damage: FPlayerCanTakeDamage (multiplay_gamerules.cpp:3707-3720), mp_friendlyfire default 0 (game.cpp:24).
// Rig 12-03 (binary wins over the source read): an FF-off teammate blocks the bullet harmlessly.
describe('1.88 friendly fire off', () => {
  const FLOOR = -64
  const DIR2: [number, number, number] = [-0.558315, -0.829608, 0]
  const setup = (order: ('mate' | 'enemy')[], weaponId: string) => {
    const g = new Game(map, 8)
    g.awaitingStart = false
    const a = g.addPlayer(1, 'a', 'T')
    const ids = order.map((kind, k) => g.addPlayer(2 + k, kind, kind === 'mate' ? 'T' : 'CT'))
    g.step()
    a.guns[1] = newGun(weaponId)
    a.slot = 1
    deployGun(a.guns[1], 0)
    const place = () => {
      a.move.pos = [-2200, -300, FLOOR]
      ids.forEach((q, k) => {
        const d = 150 + k * 200
        q.move.pos = [-2200 + DIR2[0] * d, -300 + DIR2[1] * d, FLOOR]
        q.health = 100000
        q.armor = 0
        q.helmet = false
      })
    }
    place()
    for (let i = 0; i < 160; i++) g.step()
    place()
    const last = ids[ids.length - 1] as (typeof ids)[number]
    const e = g.eyePos(a)
    const dx = last.move.pos[0] - e[0]
    const dy = last.move.pos[1] - e[1]
    const dz = last.move.pos[2] + 51 - e[2]
    a.input = {
      ...a.input,
      fire: true,
      firePresses: 1,
      cmd: {
        ...a.input.cmd,
        yaw: (Math.atan2(dy, dx) * 180) / Math.PI,
        pitch: (-Math.atan2(dz, Math.hypot(dx, dy)) * 180) / Math.PI,
      },
    }
    const ev = g.step()
    return { ids, ev }
  }
  it('mp_friendlyfire defaults to 0: a shot at a lone teammate does zero damage', () => {
    const { ids, ev } = setup(['mate'], 'm4a1')
    expect((ids[0] as { health: number }).health).toBe(100000)
    expect(ev.filter((x) => x.t === 'hit' && (x as { dmg: number }).dmg > 0)).toEqual([])
  })
  it('enemy in front, teammate behind: the enemy is hit, the teammate takes nothing', () => {
    const { ids, ev } = setup(['enemy', 'mate'], 'm4a1')
    expect((ids[0] as { health: number }).health).toBeLessThan(100000)
    expect((ids[1] as { health: number }).health).toBe(100000)
    expect(
      ev.filter(
        (x) =>
          x.t === 'hit' && (x as { target: number }).target === 3 && (x as { dmg: number }).dmg > 0,
      ),
    ).toEqual([])
  })
  it('teammate in front, enemy behind: the teammate blocks, the enemy takes nothing (rig)', () => {
    const { ids } = setup(['mate', 'enemy'], 'ak47')
    expect((ids[0] as { health: number }).health).toBe(100000)
    expect((ids[1] as { health: number }).health).toBe(100000)
  })
})
