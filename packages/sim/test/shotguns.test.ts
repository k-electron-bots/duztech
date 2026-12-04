import { describe, expect, it } from 'vitest'
import { type FireInput, currentSpread, newGun, tryFire } from '../src/gun'
import { Rng } from '../src/rng'
import { weapon } from '../src/weapons'

// Row 1.158, source: wpn_m3.cpp / wpn_xm1014.cpp (FireBuckshots).
// M3: 9 pellets, cone 0.0675, 20 per pellet, cycle 0.875 s. XM1014: 6 pellets, cone 0.0725,
// 20 per pellet, cycle 0.25 s (240 rpm). The cone is the same on the ground, moving, ducked
// and in the air (the Fire bodies pass one constant vector).
const base = (o: Partial<FireInput> = {}): FireInput => ({
  tick: 100,
  seed: 0,
  speed2d: 0,
  onGround: true,
  ducked: false,
  yaw: 0,
  pitch: 0,
  trigger: true,
  triggerEdge: true,
  rng: new Rng(1),
  ...o,
})

describe('shotguns (1.158)', () => {
  it('m3: 9 pellets x 20 damage, cone 0.0675, 0.875 s cycle', () => {
    const w = weapon('m3')
    expect(w.pellets).toBe(9)
    expect(w.damage).toBe(20)
    expect(w.spreadStand).toBe(0.0675)
    expect(Math.round((60 / w.rpm) * 100)).toBe(88)
    const g = newGun('m3')
    tryFire(g, base({ tick: 100 }))
    expect(tryFire(g, base({ tick: 187 }))).toHaveLength(0)
    expect(tryFire(g, base({ tick: 188 }))).toHaveLength(9)
  })
  it('xm1014: 6 pellets x 20 damage, cone 0.0725, 0.25 s cycle', () => {
    const w = weapon('xm1014')
    expect(w.pellets).toBe(6)
    expect(w.damage).toBe(20)
    expect(w.spreadStand).toBe(0.0725)
    const g = newGun('xm1014')
    tryFire(g, base({ tick: 100 }))
    expect(tryFire(g, base({ tick: 124 }))).toHaveLength(0)
    expect(tryFire(g, base({ tick: 125 }))).toHaveLength(6)
  })
  it.each([
    ['m3', 0.0675],
    ['xm1014', 0.0725],
  ])('%s cone does not vary with stance', (id, cone) => {
    for (const o of [{}, { speed2d: 250 }, { ducked: true }, { onGround: false }])
      expect(currentSpread(weapon(id), newGun(id), base(o))).toBe(cone)
  })
})
