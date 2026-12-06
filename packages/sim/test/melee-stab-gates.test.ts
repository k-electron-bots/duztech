import { describe, expect, it } from 'vitest'
import { KNIFE_HULL_TRACE_EPS, KNIFE_STAB_RANGE } from '../src/constants'
import { Game, type Player } from '../src/game'
import { loadArena } from '../src/maps/arena'

// Directed pins for the two stab-port gates (wpn_knife.cpp Stab :471-586, rig-verified via melee-stab-linepath):
//  1. damage lands iff the FINAL trace frac < 1.0: a trace "hit" at frac 1.0 deals nothing (rig: frac-1.0 hits deal nothing).
//  2. a LINE trace that starts inside a victim hitbox (startsolid) is a frac-1.0 whiff.
// Mutants: removing `finalFrac < 1` (game.ts melee) turns pin 1 red; forcing hitboxContains false turns pin 2 red.
const FLOOR = -64
const A: [number, number, number] = [-2350, -416, FLOOR]
interface Trace {
  startSolid: boolean
  finalFrac: number
  viaHull: boolean
}
const mk = () => {
  const g = new Game(loadArena(), 5)
  g.awaitingStart = false
  const a = g.addPlayer(1, 'a', 'T') as Player
  const b = g.addPlayer(2, 'b', 'CT') as Player
  g.step()
  for (let i = 0; i < 100; i++) g.step() // land (the respawn is airborne) and settle
  a.slot = 3
  a.move.pos = [...A]
  a.move.vel = [0, 0, 0]
  b.armor = 0
  b.helmet = false
  b.health = 300
  return { g, a, b }
}
const stab = (g: Game, a: Player) => {
  a.input = {
    ...a.input,
    fire: false,
    firePresses: 0,
    scope: true,
    cmd: { ...a.input.cmd, yaw: 0, pitch: 0 },
  }
  g.step()
  return (g as unknown as { lastMeleeTrace: Trace }).lastMeleeTrace
}

describe('knife stab gates', () => {
  it('a stab whose final frac is 1.0 deals no damage; just inside 1.0 it does (gate: finalFrac < 1)', () => {
    for (const [extra, dmg] of [
      [0, 0], // hull contact at range + backoff: final frac (d - EPS) / range = 1.0
      [-0.5, 1], // 0.5u inside: final frac < 1, damage lands
    ] as const) {
      const { g, a, b } = mk()
      b.move.pos = [A[0] + 200, A[1] + 200, FLOOR] // far off the ray: the line trace and the real hull miss
      const priv = g as unknown as { meleeHullTrace: (...x: unknown[]) => unknown }
      priv.meleeHullTrace = () => ({
        kind: 'player',
        target: 2,
        group: 'chest',
        dist: KNIFE_STAB_RANGE + KNIFE_HULL_TRACE_EPS + extra,
      })
      const t = stab(g, a)
      expect(t.viaHull).toBe(true)
      expect(t.finalFrac).toBe(extra === 0 ? 1 : (KNIFE_STAB_RANGE + extra) / KNIFE_STAB_RANGE)
      expect(300 - b.health, `extra ${extra}`).toBeGreaterThanOrEqual(dmg)
      if (dmg === 0) expect(b.health).toBe(300)
    }
  })

  it('a stab that starts inside the victim hitbox is a startsolid whiff: no hit, no damage', () => {
    const { g, a, b } = mk()
    b.move.pos = [A[0], A[1], FLOOR + 10] // 10u above the attacker: the attacker eye (feet + 53) sits inside the victim's body boxes (probed: dx 0..6, dz +10)
    b.move.vel = [0, 0, 0]
    for (let i = 0; i < 30; i++) g.step() // the trace reads the body from the tick history: let it settle
    const t = stab(g, a)
    expect(t.startSolid).toBe(true)
    expect(t.finalFrac).toBe(1)
    expect(b.health).toBe(300)
  })
})
