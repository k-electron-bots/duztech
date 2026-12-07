import { describe, expect, it } from 'vitest'
import { Game } from '../src/game'
import { loadArena } from '../src/maps/arena'

// Standalone fall pins (row 1.223, fall-damage reconciliation): no bot logic, one player dropped straight down onto the pit
// floor or onto flooded floor. p.move.pos is FEET (hull origin = feet + 36). The oracle pit floor is origin z -28.0 (feet -64,
// docs/plateau-lip-oracle.md); the plateau top is feet 224 (origin 260). The damage is pinned by independent arithmetic written
// here, not by calling fallDamage: source FlPlayerFallDamage = (v - 500) * (100 / 600) * 1.25 for v > 500, health takes trunc(dmg).
const expected = (v: number) => (((v - 500) * 100) / 600) * 1.25

function drop(x: number, y: number, startFeet: number) {
  const g = new Game(loadArena(), 1)
  g.awaitingStart = false
  const p = g.addPlayer(1, 'p', 'T')
  g.step()
  g.freezeUntilTick = 0
  g.phase = 'live'
  p.move.pos = [x, y, startFeet]
  p.move.vel = [0, 0, 0]
  p.move.onGround = false
  let fall: { velocity: number; dmg: number } | null = null
  for (let i = 0; i < 600 && !(p.move.onGround && i > 2); i++) {
    for (const e of g.step()) if (e.t === 'fall') fall = e
  }
  return { p, fall }
}

describe('standalone fall pins', () => {
  it('pit drop from feet 188 (origin 224): v 632, dmg 27.5, hp 73, touchdown on the oracle pit floor', () => {
    const { p, fall } = drop(-1200, 24, 188)
    expect(fall).not.toBeNull()
    expect(fall?.velocity).toBeCloseTo(632, 0)
    expect(fall?.dmg).toBeCloseTo(expected(632), 1)
    expect(expected(632)).toBeCloseTo(27.5, 1)
    expect(p.health).toBe(100 - Math.trunc(expected(632)))
    expect(p.health).toBe(73)
    expect((p.move.pos[2] ?? 0) + 36).toBeCloseTo(-28, 1) // hull-origin floor of the oracle pit
    expect(p.move.waterLevel).toBe(0)
  })

  it('plateau drop from feet 224 (origin 260, the plateau stand height): v 672, dmg 35.8, hp 65', () => {
    const { p, fall } = drop(-1200, 24, 224)
    expect(fall?.velocity).toBeCloseTo(672, 0)
    expect(fall?.dmg).toBeCloseTo(expected(672), 1)
    expect(expected(672)).toBeCloseTo(35.83, 1)
    expect(p.health).toBe(100 - Math.trunc(expected(672)))
    expect(p.health).toBe(65)
    expect((p.move.pos[2] ?? 0) + 36).toBeCloseTo(-28, 1)
  })

  it('drop onto flooded floor (feet -256, swimming): no fall event, no damage (source: no damage in water)', () => {
    const { p, fall } = drop(-1880, -980, -256 + 288)
    expect(fall).toBeNull()
    expect(p.health).toBe(100)
    expect(p.move.waterLevel).toBeGreaterThanOrEqual(1)
  })
})
