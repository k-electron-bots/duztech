import { describe, expect, it } from 'vitest'
import { Game, type GameEvent, type PlayerInput } from '../src/game'
import { loadArena } from '../src/maps/arena'

// Row 1.41: the hit event carries the inflictor's origin (feet, not the muzzle) as the direction
// origin so the victim's client can draw the pain compass. Fall damage carries no origin at all
// (the reference sends (0,0,0) and no direction is shown).
const map = loadArena()
const mk = () => {
  const g = new Game(map, 5)
  g.awaitingStart = false
  const a = g.addPlayer(1, 'a', 'T')
  const b = g.addPlayer(2, 'b', 'CT')
  g.step() // both spawn
  return { g, a, b }
}
const aimAt = (
  g: Game,
  from: number,
  to: number,
  dzAim = 64,
  lateral = 0,
): Pick<PlayerInput['cmd'], 'yaw' | 'pitch'> => {
  const s = g.players.get(from)
  const t = g.players.get(to)
  if (!s || !t) throw new Error('x')
  const e = g.eyePos(s)
  const dx = t.move.pos[0] - e[0]
  const dy = t.move.pos[1] + lateral - e[1]
  const dz = t.move.pos[2] + dzAim - e[2]
  return {
    yaw: (Math.atan2(dy, dx) * 180) / Math.PI,
    pitch: (-Math.atan2(dz, Math.hypot(dx, dy)) * 180) / Math.PI,
  }
}

describe('damage direction origin (row 1.41)', () => {
  it('a hit event carries the attacker Center() (hull center), not the muzzle', () => {
    const { g, a, b } = mk()
    a.move.pos = [-2350, -416, -64]
    b.move.pos = [-2300, -416, -64] // 50u apart, open floor
    a.health = 100000
    for (let i = 0; i < 80; i++) g.step() // past the deploy delay
    const hits: GameEvent[] = []
    for (let i = 0; i < 20 && hits.length === 0; i++) {
      // re-aimed 12-06 for the live pose: head cells measured by first-hit grid (z60 x lateral -10..-3, z64 x -6..-3); (z60, lateral -6); was z64 centre
      const aim = aimAt(g, 2, 1, 60, -6)
      b.input = { ...b.input, fire: i % 5 === 0, cmd: { ...b.input.cmd, ...aim } }
      for (const e of g.step()) if (e.t === 'hit') hits.push(e)
    }
    expect(hits.length).toBeGreaterThan(0)
    const from = (hits[0] as { from?: [number, number, number] }).from
    expect(from).toEqual([b.move.pos[0], b.move.pos[1], b.move.pos[2] + 36])
  })

  it('fall damage events carry no direction origin', () => {
    const { g, a } = mk()
    a.move.pos = [-2300, -416, -64 + 300] // in the air: a damaging drop
    let fall: GameEvent | undefined
    for (let i = 0; i < 600 && !fall; i++) {
      for (const e of g.step()) if (e.t === 'fall') fall = e
    }
    expect(fall).toBeDefined()
    expect('from' in (fall as object)).toBe(false)
  })
})
