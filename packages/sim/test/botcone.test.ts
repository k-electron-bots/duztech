import { describe, expect, it } from 'vitest'
import { botMemOf, botThink } from '../src/bot'
import { Game, type Player } from '../src/game'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'
import type { Vec3 } from '../src/vec'

// Sight is a view cone [R]: FInViewCone is a 2D test, dot(forward, toTarget) > 0.5, so +-60 degrees. A bot that is
// not looking at an enemy does not see him, and an enemy it already fights stays seen (the reference checks line of
// sight only for the current enemy).
describe('a bot sees only inside its view cone', () => {
  const map = loadArena()
  const world = map.world
  const make = () => {
    const g = new Game(map, 5)
    g.awaitingStart = false
    g.addPlayer(1, 'a', 'T', true)
    g.addPlayer(2, 'b', 'CT', false)
    g.step()
    const a = g.players.get(1) as Player
    const b = g.players.get(2) as Player
    a.move.pos = [-1540.68, 35, 224.03]
    a.move.onGround = true
    a.input.cmd = { ...a.input.cmd, yaw: 90 }
    a.move.yaw = 90
    return { g, a, b }
  }
  const clear = (a: Player, at: Vec3) => {
    const eye: Vec3 = [a.move.pos[0], a.move.pos[1], a.move.pos[2] + 64]
    const d = Math.hypot(at[0] - eye[0], at[1] - eye[1], at[2] + 48 - eye[2])
    return (
      world.raycast(
        eye,
        [(at[0] - eye[0]) / d, (at[1] - eye[1]) / d, (at[2] + 48 - eye[2]) / d],
        d,
      ) >=
      d - 1
    )
  }
  /** A spot with a clear line of sight at `offDeg` from the bot's view along +y (yaw 90). */
  const spotAt = (a: Player, offDeg: number): Vec3 | null => {
    for (const dist of [300, 400, 250, 500, 200]) {
      const r = ((90 + offDeg) * Math.PI) / 180
      const at: Vec3 = [
        a.move.pos[0] + Math.cos(r) * dist,
        a.move.pos[1] + Math.sin(r) * dist,
        a.move.pos[2],
      ]
      if (clear(a, at)) return at
    }
    return null
  }
  const engaged = (offDeg: number): boolean | null => {
    const { g, a, b } = make()
    const at = spotAt(a, offDeg)
    if (!at) return null
    b.move.pos = at
    botThink(g, a, new Rng(1), 0.6)
    return botMemOf(a)?.lastFoe === b
  }
  it('sees an enemy straight ahead and 50 degrees off', () => {
    expect(engaged(0)).toBe(true)
    expect(engaged(50)).toBe(true)
  })
  it('does not see one 70 degrees off, to the side, or behind, though the line is clear', () => {
    let tested = 0
    for (const off of [70, -70, 90, -90, 135, -135, 180]) {
      const e = engaged(off)
      if (e === null) continue
      tested++
      expect(e).toBe(false)
    }
    expect(tested).toBeGreaterThan(2)
  })
})
