import { describe, expect, it } from 'vitest'
import { Game } from '../src/game'
import { loadArena } from '../src/maps/arena'

// Row 1.326 (judge-ruled 2026-12-08, domain split): the knife hull fallback's ducked-victim target box is
// the ENTITY duck box - 50 tall, -18/+32 around the origin stepped +18 (VEC_DUCK_HULL util.h:86-87, origin
// step pm_shared.cpp:2175-2183) - expanded by the sweep hull (16 xy / 18 z, rig-verified row 1.166). The WORLD
// hull 3 (36 tall, bsp) is a separate domain and unchanged. A stab whose fallback contact lands 54-68u
// above a ducked victim's feet hits in the reference; the 36-tall target box missed it. ENTITY-domain cell.
const FLOOR = -64
const A: [number, number, number] = [-2350, -416, FLOOR]

const mk = () => {
  const g = new Game(loadArena(), 5)
  g.awaitingStart = false
  const a = g.addPlayer(1, 'a', 'T')
  const b = g.addPlayer(2, 'b', 'CT')
  g.step()
  a.slot = 3
  a.move.pos = [...A]
  a.move.vel = [0, 0, 0]
  b.armor = 0
  b.helmet = false
  return { g, a, b }
}

describe('knife hull fallback vs ducked victims (row 1.326)', () => {
  it('hits when the fallback contact lands 54-68u above the ducked victim feet (ENTITY box top 50 + 18 sweep)', () => {
    const { g, a, b } = mk()
    b.move.pos = [A[0] + 48, A[1], FLOOR]
    b.move.vel = [0, 0, 0]
    // Facing the attacker (no backstab), duck held: the ground transition snaps at ~0.42 s.
    b.input = { ...b.input, cmd: { ...b.input.cmd, yaw: 180, duck: true } }
    for (let i = 0; i < 50; i++) g.step()
    expect(b.move.ducked).toBe(true)
    // Attacker eye at victim feet +60 (standing eye 53 on feet +7): above the old 36-box fallback top
    // (feet+54), inside the ENTITY duck box top (feet+50+18 = 68). The ray enters the box side from
    // outside (16u to the face), so the ported startsolid quirk does not fire; the level ray passes
    // over every crouch hitbox, so only the hull fallback can land this stab.
    a.move.pos = [A[0], A[1], FLOOR + 7]
    a.move.vel = [0, 0, 0]
    a.input = { ...a.input, scope: false, cmd: { ...a.input.cmd, yaw: 0, pitch: 0 } }
    g.step()
    a.input = { ...a.input, scope: true, cmd: { ...a.input.cmd, yaw: 0, pitch: 0 } }
    g.step()
    expect(b.health).toBe(35) // stab hull path: 65 x1 (chest), no armour
  })
})
