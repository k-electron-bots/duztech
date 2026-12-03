import { describe, expect, it } from 'vitest'
import { FALL_DAMAGE_SCALE, FALL_SAFE_VELOCITY } from '../src/constants'
import { fallDamage } from '../src/damage'
import { loadArena } from '../src/maps/arena'
import { newPlayerMove, stepPlayer } from '../src/movement'

// Differential check against the reference-server rig profile in issue #21 (drop height -> damage).
// Measured damage values are the oracle; fall velocity is integrated per tick on the real arena floor.
const bsp = loadArena().bsp
const FLOOR = -64
const idle = { forward: 0, side: 0, jump: false, duck: false, walk: false, yaw: 180, pitch: 0 }

function dropVelocity(height: number, x = -2300): number {
  const m = newPlayerMove([x, -416, FLOOR + height])
  for (let i = 0; i < 600; i++) {
    stepPlayer(bsp, m, idle, 250)
    if (m.landed > 0) return m.landed
  }
  throw new Error(`no landing from ${height}`)
}

describe('fall damage formula', () => {
  it('is zero at and under the 500 u/s safe threshold', () => {
    expect(fallDamage(0)).toBe(0)
    expect(fallDamage(400)).toBe(0)
    expect(fallDamage(500)).toBe(0)
    expect(fallDamage(500.01)).toBeGreaterThan(0)
  })
  it('matches the worked example (v=800 -> 300 x 100/600 x 1.25 = 62.5)', () => {
    expect(fallDamage(800)).toBeCloseTo(62.5, 6)
    expect(FALL_DAMAGE_SCALE).toBeCloseTo(0.208333, 5)
    expect(FALL_SAFE_VELOCITY).toBe(500)
  })
})

describe('landing fall velocity (integrated per tick) vs rig profile', () => {
  const profile: [number, number][] = [
    [100, 0], // fv ~400: no event
    [159, 0], // threshold edge
    [200, 12.49],
    [319, 44.16],
    [449, 70.83],
    [700, 115.83],
  ]
  for (const [h, measured] of profile) {
    it(`drop ${h}u -> ${measured} hp (within 0.05)`, () => {
      expect(Math.abs(fallDamage(dropVelocity(h)) - measured)).toBeLessThan(0.05)
    })
  }
  it('fall velocity runs under the closed-form free-fall value (frame quantization)', () => {
    for (const h of [200, 449, 700]) {
      const closed = Math.sqrt(2 * 800 * h)
      const v = dropVelocity(h)
      expect(v).toBeLessThan(closed)
      expect(v).toBeGreaterThan(closed * 0.985)
    }
  })
  it('landing on a different floor height follows the same rule (stairs level)', () => {
    // same fall distance from the same height above any walkable floor gives the same velocity
    expect(dropVelocity(200, -2300)).toBeCloseTo(dropVelocity(200, -2250), 6)
  })
  it('landed is 0 on every step that is not a landing', () => {
    const m = newPlayerMove([-2300, -416, FLOOR + 200])
    let landings = 0
    for (let i = 0; i < 300; i++) {
      stepPlayer(bsp, m, idle, 250)
      if (m.landed > 0) landings++
    }
    expect(landings).toBe(1)
  })
})
