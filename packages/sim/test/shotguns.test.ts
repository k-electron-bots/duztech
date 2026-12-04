import { describe, expect, it } from 'vitest'
import {
  type FireInput,
  currentSpread,
  isReloading,
  newGun,
  shotgunIdle,
  startReload,
  tryFire,
} from '../src/gun'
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
    expect(tryFire(g, base({ tick: 187 }))?.length ?? 0).toBe(0)
    expect(tryFire(g, base({ tick: 188 }))).toHaveLength(9)
  })
  it('xm1014: 6 pellets x 20 damage, cone 0.0725, 0.25 s cycle', () => {
    const w = weapon('xm1014')
    expect(w.pellets).toBe(6)
    expect(w.damage).toBe(20)
    expect(w.spreadStand).toBe(0.0725)
    const g = newGun('xm1014')
    tryFire(g, base({ tick: 100 }))
    expect(tryFire(g, base({ tick: 124 }))?.length ?? 0).toBe(0)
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

// DefaultShotgunReload + WeaponIdle (weapons.cpp:1576, wpn_m3.cpp:195): start delay 0.55 (also the
// next-attack lock), then per shell: a begin step (idle timer strictly past), the insert delay,
// an add step, and the next begin step on the following tick. The pump delay follows the last shell.
const runReload = (id: string, from: number, ammo: number, until = 2000) => {
  const g = newGun(id)
  g.ammo = ammo
  expect(startReload(g, from)).toBe(true)
  const adds: number[] = []
  let last = g.ammo
  let pumpTick = -1
  for (let t = from + 1; t < until; t++) {
    shotgunIdle(g, t)
    if (g.ammo !== last) {
      adds.push(t)
      last = g.ammo
    }
    if (g.shellState === 0 && pumpTick < 0) pumpTick = t
  }
  return { g, adds, pumpTick }
}

describe('shotgun shell-by-shell reload (1.158)', () => {
  it('m3: shells land at 0.55 + 0.45 + 1 tick, then every 0.45 + 2 ticks; pump follows the last', () => {
    const { g, adds, pumpTick } = runReload('m3', 100, 0)
    expect(adds).toHaveLength(8)
    expect(adds[0]).toBe(100 + 55 + 1 + 45 + 1)
    for (let k = 1; k < 8; k++) expect(adds[k] - adds[k - 1]).toBe(47)
    expect(g.ammo).toBe(8)
    expect(g.reserve).toBe(32 - 8)
    expect(pumpTick).toBe(adds[7] + 1)
    expect(g.shellIdleTick).toBe(pumpTick + 150)
  })
  it('xm1014: per-shell insert delay is 0.3 s', () => {
    const { adds } = runReload('xm1014', 100, 0)
    expect(adds).toHaveLength(7)
    expect(adds[0]).toBe(100 + 55 + 1 + 30 + 1)
    expect(adds[1] - adds[0]).toBe(32)
  })
  it('a partial magazine adds only the missing shells; reserve runs out cleanly', () => {
    expect(runReload('m3', 100, 6).adds).toHaveLength(2)
    const g = newGun('m3')
    g.ammo = 0
    g.reserve = 2
    startReload(g, 100)
    for (let t = 101; t < 600; t++) shotgunIdle(g, t)
    expect([g.ammo, g.reserve, g.shellState]).toEqual([2, 0, 0])
  })
  it('the start delay locks firing; after it, a shot cancels the reload and keeps loaded shells', () => {
    const g = newGun('m3')
    g.ammo = 3
    startReload(g, 100)
    expect(isReloading(g)).toBe(true)
    expect(tryFire(g, base({ tick: 154 }))).toBeNull()
    for (let t = 101; t < 260; t++) shotgunIdle(g, t)
    expect(g.ammo).toBe(5) // shells landed at ticks 202 and 249
    expect(tryFire(g, base({ tick: 260 }))).toHaveLength(9)
    expect(g.ammo).toBe(4)
    expect(g.shellState).toBe(0)
    expect(isReloading(g)).toBe(false)
    expect(g.shellIdleTick).toBe(260 + 250) // idleAfterFire with rounds left
    for (let t = 261; t < 600; t++) shotgunIdle(g, t)
    expect(g.ammo).toBe(4) // idle does not reload by itself while the magazine is not empty
  })
  it('a reload press mid-start waits for the idle timer, then begins the insert (state 1 -> 2)', () => {
    const g = newGun('m3')
    g.ammo = 0
    startReload(g, 100) // idle timer at 155
    expect(startReload(g, 150)).toBe(false) // next-attack lock still on
    expect(startReload(g, 155)).toBe(true) // lock over; idle timer not strictly past is still allowed here
    expect(g.shellState).toBe(2)
    expect(g.shellIdleTick).toBe(155 + 45)
  })
  it('a full magazine or empty reserve refuses to start', () => {
    expect(startReload(newGun('xm1014'), 100)).toBe(false)
    const g = newGun('xm1014')
    g.ammo = 0
    g.reserve = 0
    expect(startReload(g, 100)).toBe(false)
  })
})
