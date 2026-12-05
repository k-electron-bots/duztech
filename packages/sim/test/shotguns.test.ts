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

// Oracle 1.201 (fixtures weapons-deagle-m3shells / weapons-xm1014shells, PR #253; the binary beats
// the source-gate reading): the reload starts the tick the fire-cycle gate opens (m3 last shot +
// 88, xm1014 + 25). The FIRST shell lands at start + countdownFrames(0.55) + 1 = +57 (oracle m3
// reload start ~1508 -> shell in 1565; xm1014 345 -> 402): the start-delay countdown expires and
// the insert lands on the next WeaponIdle tick, with NO extra per-shell wait. Shell 2 takes a
// doubled insert, +2*countdownFrames(perShell) - 1 (m3 +91 -> 1656, xm1014 +61 -> 463; the capture
// reads it as insert+pump stacked). Later shells land every countdownFrames(perShell) + 1 (m3 +47
// -> 1703+47k, xm1014 +32 -> 495+32k; the full 8-shell tube 1565->1938 spans 373 ticks). The pump
// follows the last shell after one more per-shell wait. [R binary: weapons.cpp:1576-1635 cannot
// put shell 1 at the insert-anim start; the ladder is ported empirically.]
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

describe('shotgun shell-by-shell reload (1.158, cadence oracle 1.201)', () => {
  it('m3: shells at +57, +91, then every +47; the pump follows one per-shell wait after the last', () => {
    const { g, adds, pumpTick } = runReload('m3', 100, 0)
    expect(adds).toEqual([157, 248, 295, 342, 389, 436, 483, 530]) // oracle 1565/1656/1703+47k, span 373
    expect(g.ammo).toBe(8)
    expect(g.reserve).toBe(32 - 8)
    expect(pumpTick).toBe(530 + 47)
    expect(g.shellIdleTick).toBe(pumpTick + 150)
  })
  it('xm1014: shells at +57, +61, then every +32', () => {
    const { adds } = runReload('xm1014', 100, 0)
    expect(adds).toEqual([157, 218, 250, 282, 314, 346, 378]) // oracle 402/463/495+32k off start 345
  })
  it('a partial magazine adds only the missing shells; reserve runs out cleanly', () => {
    expect(runReload('m3', 100, 6).adds).toEqual([157, 248])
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
    expect(g.ammo).toBe(5) // shells landed at ticks 157 and 248
    expect(tryFire(g, base({ tick: 260 }))).toHaveLength(9)
    expect(g.ammo).toBe(4)
    expect(g.shellState).toBe(0)
    expect(isReloading(g)).toBe(false)
    expect(g.shellIdleTick).toBe(260 + 250) // idleAfterFire with rounds left
    for (let t = 261; t < 600; t++) shotgunIdle(g, t)
    expect(g.ammo).toBe(4) // idle does not reload by itself while the magazine is not empty
  })
  it('a reload press during the start delay waits for the idle timer, then inserts at once', () => {
    const g = newGun('m3')
    g.ammo = 0
    startReload(g, 100) // idle timer at 156 (countdownFrames(0.55)); the idle path inserts at 157
    expect(startReload(g, 155)).toBe(false) // next-attack lock still on
    expect(startReload(g, 156)).toBe(true) // Reload() reads the timer at equality, one tick ahead of WeaponIdle
    expect([g.ammo, g.shellState, g.shellIdleTick]).toEqual([1, 1, 156 + 2 * 46 - 2]) // doubled wait for shell 2
  })
  it('a full magazine or empty reserve refuses to start', () => {
    expect(startReload(newGun('xm1014'), 100)).toBe(false)
    const g = newGun('xm1014')
    g.ammo = 0
    g.reserve = 0
    expect(startReload(g, 100)).toBe(false)
  })
})
