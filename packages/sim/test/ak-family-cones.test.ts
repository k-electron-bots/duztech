import { describe, expect, it } from 'vitest'
import { currentSpread, newGun, startReload, tickGun, tryFire } from '../src/gun'
import { Rng } from '../src/rng'
import { weapon } from '../src/weapons'

/**
 * AK-family per-stance cone constants (coverage rows 1.108/1.109/1.111/1.112/1.148/1.149,
 * builder rig campaign 2026-12-03 PM; rig values match source + a constant +0.14u trace-start
 * offset, ~+0.0003 cone at 590u, so the SOURCE constants are the port values):
 *   AK47:  stand 0.0275 x acc;        move 0.04 + 0.07 x acc;   air 0.04 + 0.4 x acc [R]
 *   Galil: stand 0.0375 x acc;        move 0.04 + 0.07 x acc;   air 0.04 + 0.3 x acc [R]
 *   Famas: stand 0.02 x acc + 0.01;   move 0.03 + 0.07 x acc + 0.01; air 0.030 + 0.3 x acc + 0.01 [R]
 *          (auto mode adds +0.01 to every cone, wpn_famas.cpp:121; burst spread stays [R])
 *   SG552: stand 0.02 x acc;          move 0.035 + 0.075 x acc; air 0.035 + 0.45 x acc [R]
 *   M249:  stand 0.03 x acc;          move 0.045 + 0.095 x acc; air 0.045 + 0.5 x acc [R]
 * Stand/move are rig-VERIFIED; air slopes are [R] source-reads (same read: only air / move>140 /
 * else branches exist, so the CROUCH cone is the stand else-branch cone - no separate duck k).
 */

const stand = { speed2d: 0, onGround: true, ducked: false }
const duck = { speed2d: 0, onGround: true, ducked: true }
const move = { speed2d: 200, onGround: true, ducked: false }
const air = { speed2d: 0, onGround: false, ducked: false }

const fire = (g: ReturnType<typeof newGun>, tick: number) =>
  tryFire(g, {
    tick,
    seed: 0,
    speed2d: 0,
    onGround: true,
    ducked: false,
    yaw: 0,
    pitch: 0,
    trigger: true,
    triggerEdge: true,
    rng: new Rng(1),
  })

/** Fire n shots through the real gate (cycle spacing respected). */
function sprayN(g: ReturnType<typeof newGun>, start: number, n: number) {
  let shots = 0
  for (let t = start; shots < n; t++) {
    tickGun(g, t)
    if (fire(g, t)) shots++
  }
  return g.lastShotTick
}

// [deploy acc, post-shot-1 acc] per weapon, both reached through the real gate.
const FAMILY = [
  {
    id: 'ak47',
    // FIXES ladder (weapons.h:706 float divisor): post-shot-1 acc is 0.355, not retail 0.35.
    acc: [0.2, 0.355],
    stand_: [0.0275 * 0.2, 0.0275 * 0.355],
    move_: [0.054, 0.06485],
    air_: [0.12, 0.182],
  },
  {
    id: 'galil',
    acc: [0.2, 0.355],
    stand_: [0.0375 * 0.2, 0.0375 * 0.355],
    move_: [0.054, 0.06485],
    air_: [0.1, 0.1465],
  },
  {
    id: 'famas',
    // FIXES float divisor (weapons.h:2088): post-shot-1 acc 0.3 + 1/215, not retail 0.3.
    acc: [0.2, 0.3 + 1 / 215],
    stand_: [0.02 * 0.2 + 0.01, 0.02 * (0.3 + 1 / 215) + 0.01],
    move_: [0.054, 0.054 + 0.07 * (0.3 + 1 / 215 - 0.2)],
    air_: [0.1, 0.1 + 0.3 * (0.3 + 1 / 215 - 0.2)],
  },
  {
    id: 'sg552',
    acc: [0.2, 0.3 + 1 / 220],
    stand_: [0.02 * 0.2, 0.02 * (0.3 + 1 / 220)],
    move_: [0.05, 0.05 + 0.075 * (0.3 + 1 / 220 - 0.2)],
    air_: [0.125, 0.125 + 0.45 * (0.3 + 1 / 220 - 0.2)],
  },
  {
    id: 'm249',
    acc: [0.2, 0.4 + 1 / 175],
    stand_: [0.03 * 0.2, 0.03 * (0.4 + 1 / 175)],
    move_: [0.064, 0.064 + 0.095 * (0.4 + 1 / 175 - 0.2)],
    air_: [0.145, 0.145 + 0.5 * (0.4 + 1 / 175 - 0.2)],
  },
] as const

for (const f of FAMILY) {
  describe(`${f.id} cones (rig-verified stand/move, [R] air)`, () => {
    it(`stand cone at the deploy acc ${f.acc[0]} and the post-shot acc ${f.acc[1]}`, () => {
      const g = newGun(f.id)
      const w = weapon(f.id)
      expect(g.acc).toBe(0.2)
      expect(currentSpread(w, g, stand)).toBeCloseTo(f.stand_[0], 9)
      sprayN(g, 1000, 1)
      expect(g.acc).toBe(f.acc[1])
      expect(currentSpread(w, g, stand)).toBeCloseTo(f.stand_[1], 9)
    })

    it(`move cone (>140 u/s) at both accuracy points`, () => {
      const g = newGun(f.id)
      const w = weapon(f.id)
      expect(currentSpread(w, g, move)).toBeCloseTo(f.move_[0], 9)
      sprayN(g, 1000, 1)
      expect(currentSpread(w, g, move)).toBeCloseTo(f.move_[1], 9)
    })

    it(`air cone [R] at both accuracy points`, () => {
      const g = newGun(f.id)
      const w = weapon(f.id)
      expect(currentSpread(w, g, air)).toBeCloseTo(f.air_[0], 9)
      sprayN(g, 1000, 1)
      expect(currentSpread(w, g, air)).toBeCloseTo(f.air_[1], 9)
    })

    it('crouched cone equals the stand cone (the source else-branch covers duck; rig-blocked, [R])', () => {
      const g = newGun(f.id)
      const w = weapon(f.id)
      expect(currentSpread(w, g, duck)).toBeCloseTo(f.stand_[0], 9)
      sprayN(g, 1000, 1)
      expect(currentSpread(w, g, duck)).toBeCloseTo(f.stand_[1], 9)
    })
  })
}

describe('famas stored accuracy (row 1.149: FIXES float n^3/215 + 0.3, weapons.h:2088, cap 1.0)', () => {
  it('ladder: 0.3+125/215 stored after shot 5, 1.0 capped after shot 6', () => {
    const g = newGun('famas')
    sprayN(g, 1000, 5)
    expect(g.acc).toBeCloseTo(0.3 + 125 / 215, 9) // unfloored: 0.8814, not retail 0.3
    sprayN(g, 3000, 1)
    expect(g.acc).toBe(1.0) // 0.3 + 216/215 = 1.3047, capped
    expect(currentSpread(weapon('famas'), g, stand)).toBeCloseTo(0.02 * 1.0 + 0.01, 9)
  })

  it('reload resets acc to 0 [R] (wpn_famas.cpp Reload: m_flAccuracy = 0; contradicts the older row text)', () => {
    const g = newGun('famas')
    g.reserve = 90
    const lastShot = sprayN(g, 1000, 6)
    // Drain the frames the game loop would run between the spray and the reload press: the paired
    // cycle countdown (famas 0.0825f, 1.357) must cross <= 0 for the reload branch (weapons.cpp:1103
    // np < timebase). The pin itself is unchanged: the same startReload call exercises the same
    // Reload() path, which zeroes m_flAccuracy at reload START (wpn_famas.cpp).
    for (let t = lastShot + 1; t <= 3000; t++) tickGun(g, t)
    expect(startReload(g, 3000)).toBe(true)
    expect(g.acc).toBe(0)
    expect(currentSpread(weapon('famas'), g, stand)).toBeCloseTo(0.01, 9) // 0.02*0 + the auto +0.01
  })
})

describe('m249 stored accuracy (row 1.112: FIXES float n^3/175 + 0.4, weapons.h:1287, cap 0.9)', () => {
  it('ladder: 0.4+64/175 stored after shot 4, 0.9 capped after shot 5', () => {
    const g = newGun('m249')
    sprayN(g, 1000, 4)
    expect(g.acc).toBeCloseTo(0.4 + 64 / 175, 9) // unfloored: 0.7657, not retail 0.4
    sprayN(g, 3000, 1)
    expect(g.acc).toBe(0.9) // 0.4 + 125/175 = 1.1143, capped
    expect(currentSpread(weapon('m249'), g, stand)).toBeCloseTo(0.03 * 0.9, 9)
  })

  it('deploy/reload arm 0.2', () => {
    const g = newGun('m249')
    expect(g.acc).toBe(0.2)
    g.reserve = 200
    sprayN(g, 1000, 6)
    expect(startReload(g, 3000)).toBe(true)
    expect(g.acc).toBe(0.2)
  })
})
