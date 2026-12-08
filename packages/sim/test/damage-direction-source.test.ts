import { describe, expect, it } from 'vitest'
import { Game, type GameEvent, type PlayerInput } from '../src/game'
import { loadArena } from '../src/maps/arena'

// Row 1.41, source-derived. The reference source tree, player.cpp:7790-7815 (UpdateClientData): the damage
// message origin is CBaseEntity::Instance(pev->dmg_inflictor)->Center(), and Center() is
// (pev->absmin + pev->absmax) * 0.5 (cbase.h). The replica position is the FEET; the source origin
// is the hull center. Standing: origin = feet+36, box -36..+36 -> center = feet+36.
// Ducked: origin = feet+18, box -18..+32 (util.h:86-87, client.cpp:5177) -> center = origin+7 = feet+25.
const map = loadArena()
const run = (ducked: boolean) => {
  const g = new Game(map, 5)
  g.awaitingStart = false
  const a = g.addPlayer(1, 'a', 'T')
  const b = g.addPlayer(2, 'b', 'CT')
  g.step()
  a.move.pos = [-2350, -416, -64]
  b.move.pos = [-2300, -416, -64]
  b.move.ducked = ducked
  a.health = 100000
  for (let i = 0; i < 80; i++) g.step()
  const hits: GameEvent[] = []
  for (let i = 0; i < 20 && hits.length === 0; i++) {
    const e0 = g.eyePos(b)
    const dz = a.move.pos[2] + 40 - e0[2]
    const dx = a.move.pos[0] - e0[0]
    const dy = a.move.pos[1] - e0[1]
    const aim: Pick<PlayerInput['cmd'], 'yaw' | 'pitch'> = {
      yaw: (Math.atan2(dy, dx) * 180) / Math.PI,
      pitch: (-Math.atan2(dz, Math.hypot(dx, dy)) * 180) / Math.PI,
    }
    b.input = { ...b.input, fire: i % 5 === 0, cmd: { ...b.input.cmd, ...aim } }
    for (const e of g.step()) if (e.t === 'hit') hits.push(e)
  }
  expect(hits.length).toBeGreaterThan(0)
  return { from: (hits[0] as { from: number[] }).from, pos: [...b.move.pos] }
}

describe('damage origin is the inflictor Center() (row 1.41, source)', () => {
  it('standing attacker: x,y = origin, z = feet + 36', () => {
    const { from, pos } = run(false)
    expect(from).toEqual([pos[0], pos[1], (pos[2] as number) + 36])
  })
  it('ducked attacker: z = feet + 25 (box -18..+32 around origin feet+18)', () => {
    const { from, pos } = run(true)
    expect(from).toEqual([pos[0], pos[1], (pos[2] as number) + 25])
  })
})
