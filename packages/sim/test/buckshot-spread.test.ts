import { describe, expect, it } from 'vitest'
import { type FireInput, newGun, tryFire } from '../src/gun'
import { Rng, buckshotSpread } from '../src/rng'

// Row 1.144, source: cbase.cpp FireBuckshots / legacy FireBullets (lines ~1040-1060, ~1195-1205).
// Shotgun pellets draw x = U(-0.5,0.5) + U(-0.5,0.5), same for y, and REDRAW while
// x*x + y*y > 1. Player FireBullets3 (rifles, pistols) has no rejection for players.
describe('buckshot pellet spread (1.144)', () => {
  it('never returns a draw outside the unit disc; the draw is the triangular sum otherwise', () => {
    const rng = new Rng(7)
    let beyondAxis = 0
    let seen = 0
    for (let n = 0; n < 50000; n++) {
      const [x, y] = buckshotSpread(rng)
      expect(x * x + y * y).toBeLessThanOrEqual(1)
      expect(Math.abs(x)).toBeLessThanOrEqual(1)
      if (Math.abs(x) > 0.5) beyondAxis++
      seen++
    }
    // the triangular shape still reaches past 0.5 on an axis (a plain uniform draw could not)
    expect(beyondAxis / seen).toBeGreaterThan(0.2)
    expect(beyondAxis / seen).toBeLessThan(0.3)
  })
  it('m3 pellets stay inside the cone radius through the real fire path', () => {
    const rng = new Rng(3)
    let worst = 0
    for (let s = 0; s < 3000; s++) {
      const g = newGun('m3')
      const i: FireInput = {
        tick: 100,
        seed: s,
        speed2d: 0,
        onGround: true,
        ducked: false,
        yaw: 0,
        pitch: 0,
        trigger: true,
        triggerEdge: true,
        rng,
      }
      for (const d of tryFire(g, i) ?? []) {
        // yaw 0 forward is +x: offset radius over forward component equals cone * hypot(x,y) / 1
        worst = Math.max(worst, Math.hypot(d[1], d[2]) / d[0])
      }
    }
    expect(worst).toBeLessThanOrEqual(0.0675 * 1.0000001 + 1e-9)
    expect(worst).toBeGreaterThan(0.0675 * 0.95)
  })
})
