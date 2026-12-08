import { describe, expect, it } from 'vitest'
import {
  currentSpread,
  deployGun,
  type FireInput,
  newGun,
  startReload,
  tickGun,
  tryFire,
} from '../src/gun'
import { Rng } from '../src/rng'
import { weapon } from '../src/weapons'

/**
 * SMG accuracy ladders (rows 1.115, 1.150-1.153). Same stored-value model as the rifle
 * family: Deploy writes the deploy acc and zeroes the counter, reload START re-arms and
 * zeroes, each shot replaces acc AFTER firing with min(cap, ladder(n) + base).
 *   MP5:   RIG-VERIFIED (row 1.115): n^2/220.1 + 0.45 UNFLOORED (4-decimal rig match),
 *          cap 0.75 (stored from shot 9), deploy/reload 0.0. Power 2, unlike the rifles.
 *   MAC10: [R] (row 1.150): floor(n^3/200) + 0.6, cap 1.65, deploy 0.15, reload 0.0
 *          (CMAC10::Reload sets m_flAccuracy = 0, wpn_mac10.cpp ~175).
 *   TMP:   [R] (row 1.151): floor(n^3/200) + 0.55, cap 1.4, deploy 0.2.
 *   UMP45: [R] (row 1.152): floor(n^2/210) + 0.5, cap 1.0, deploy 0.0 (QUADRATIC).
 *   P90:   [R] (row 1.153): floor(n^2/175) + 0.45, cap 1.0, deploy 0.2 (QUADRATIC).
 * Floor flags: the MAC10/TMP/UMP45/P90 ladders floor because the source divisor is a const int
 * in the stock branch (integer division); MP5's divisor is the double 220.1, so
 * its ladder stays unfloored. Cones are NOT ported (legacy placeholders stay; rig-verify queued
 * per the rows) and only MP5 is rig-verified.
 */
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

function sprayN(g: ReturnType<typeof newGun>, start: number, n: number) {
  let shots = 0
  for (let t = start; shots < n; t++) {
    tickGun(g, t)
    if (fire(g, t)) shots++
  }
  return g.lastShotTick
}

const mk = (id: string) => {
  const g = newGun(id)
  deployGun(g, 0)
  return g
}

describe('MP5 accuracy ladder (row 1.115, RIG-VERIFIED constants)', () => {
  it('deploy writes 0.0', () => {
    expect(mk('mp5').acc).toBe(0)
  })
  it('post-shot acc is n^2/220.1 + 0.45 UNFLOORED for n=1..8 (4-decimal rig match)', () => {
    const g = mk('mp5')
    for (let n = 1; n <= 8; n++) {
      sprayN(g, n === 1 ? 1 : g.lastShotTick + 1, 1)
      expect(g.acc).toBeCloseTo((n * n) / 220.1 + 0.45, 4)
    }
  })
  it('cap 0.75 stored from shot 9', () => {
    const g = mk('mp5')
    sprayN(g, 1, 9)
    expect(g.acc).toBe(0.75)
    sprayN(g, g.lastShotTick + 1, 3)
    expect(g.acc).toBe(0.75)
  })
  it('reload start re-arms 0.0 and zeroes the counter', () => {
    const g = mk('mp5')
    sprayN(g, 1, 9)
    expect(startReload(g, g.lastShotTick + 20)).toBe(true)
    expect(g.acc).toBe(0)
    expect(g.shots).toBe(0)
  })
})

describe('MAC10 accuracy ladder (row 1.150, [R])', () => {
  it('deploy 0.15, reload 0.0; FIXES float n^3/200+0.6 (weapons.h:1451); cap 1.65 stored from shot 6', () => {
    const g = mk('mac10')
    expect(g.acc).toBe(0.15)
    sprayN(g, 1, 5)
    expect(g.acc).toBeCloseTo(0.6 + 125 / 200, 9) // unfloored: 1.225, not retail 0.6
    sprayN(g, g.lastShotTick + 1, 1)
    expect(g.acc).toBe(1.65) // n=6: 0.6 + 216/200 = 1.68 -> capped
    expect(startReload(g, g.lastShotTick + 20)).toBe(true)
    expect(g.acc).toBe(0) // source: CMAC10::Reload sets m_flAccuracy = 0 (wpn_mac10.cpp ~175)
  })
})

describe('TMP accuracy ladder (row 1.151, [R])', () => {
  it('deploy 0.2; FIXES float n^3/200+0.55 (weapons.h:1715); cap 1.4 stored from shot 6', () => {
    const g = mk('tmp')
    expect(g.acc).toBe(0.2)
    sprayN(g, 1, 5)
    expect(g.acc).toBeCloseTo(0.55 + 125 / 200, 9) // unfloored: 1.175, not retail 0.55
    sprayN(g, g.lastShotTick + 1, 1)
    expect(g.acc).toBe(1.4) // n=6: 0.55 + 216/200 = 1.63 -> capped
  })
})

describe('UMP45 accuracy ladder (row 1.152, [R], quadratic)', () => {
  it('deploy 0.0; FIXES float n^2/210+0.5 (weapons.h:1935); cap 1.0 stored from shot 11', () => {
    const g = mk('ump45')
    expect(g.acc).toBe(0)
    sprayN(g, 1, 10)
    expect(g.acc).toBeCloseTo(0.5 + 100 / 210, 9) // unfloored: 0.976, not retail 0.5
    sprayN(g, g.lastShotTick + 1, 1)
    expect(g.acc).toBe(1.0) // n=11: 0.5 + 121/210 = 1.076 -> capped
    expect(startReload(g, g.lastShotTick + 20)).toBe(true)
    expect(g.acc).toBe(0) // reload start re-arms 0.0 and zeroes the counter
  })
})

describe('P90 accuracy ladder (row 1.153, [R], quadratic)', () => {
  it('deploy 0.2; FIXES float n^2/175+0.45 (weapons.h:1568); cap 1.0 stored from shot 10', () => {
    const g = mk('p90')
    expect(g.acc).toBe(0.2)
    sprayN(g, 1, 9)
    expect(g.acc).toBeCloseTo(0.45 + 81 / 175, 9) // unfloored: 0.9129, not retail 0.45
    sprayN(g, g.lastShotTick + 1, 1)
    expect(g.acc).toBe(1.0) // n=10: 0.45 + 100/175 = 1.021 -> capped
  })
})

describe('shared cubic-family behavior still holds for SMGs', () => {
  it('trigger release clamps the counter to 15 (source release clamp)', () => {
    const g = mk('p90')
    sprayN(g, 1, 20)
    // release the trigger: tickGun consumes m_bDelayFire on this first no-buttons frame (clamp 15 +
    // stamp, no step; judge-confirmed 2026-12-08) - the buttonsDown arg names this tick's state.
    tickGun(g, g.lastShotTick + 1, undefined, false)
    tryFire(g, {
      tick: g.lastShotTick + 2,
      seed: 0,
      speed2d: 0,
      onGround: true,
      ducked: false,
      yaw: 0,
      pitch: 0,
      trigger: false,
      triggerEdge: false,
      rng: new Rng(1),
    })
    expect(g.shots).toBe(15)
  })
})

describe('cubicAcc constants pinned via exports', () => {
  // The listed divisor mutants (MAC10 200->210, TMP 200->190, UMP45 210->200, P90 175->180) are
  // behaviorally equivalent through the cap: the first ladder step where true and mutated floors
  // diverge (n=10, 11, 20, 23) sits past the shot where each weapon reaches its cap, so no acc
  // value can distinguish them. Pin the exported constants instead.
  it('pins every SMG cubicAcc object', () => {
    // resetAcc = GetBaseAccuracy (weapons.cpp:53-75): the FIXES reset value when the decayed
    // counter hits 0.
    expect(weapon('mp5').cubicAcc).toEqual({
      base: 0.45,
      divisor: 220.1,
      cap: 0.75,
      deploy: 0.0,
      reloadAcc: 0.0,
      power: 2,
      floor: false,
      resetAcc: 0.0,
    })
    expect(weapon('mac10').cubicAcc).toEqual({
      base: 0.6,
      divisor: 200,
      cap: 1.65,
      deploy: 0.15,
      reloadAcc: 0.0,
      resetAcc: 0.15,
      floor: false,
    })
    expect(weapon('tmp').cubicAcc).toEqual({
      base: 0.55,
      divisor: 200,
      cap: 1.4,
      deploy: 0.2,
      resetAcc: 0.2,
      floor: false,
    })
    expect(weapon('ump45').cubicAcc).toEqual({
      base: 0.5,
      divisor: 210,
      cap: 1.0,
      deploy: 0.0,
      reloadAcc: 0.0,
      power: 2,
      resetAcc: 0.0,
      floor: false,
    })
    expect(weapon('p90').cubicAcc).toEqual({
      base: 0.45,
      divisor: 175,
      cap: 1.0,
      deploy: 0.2,
      power: 2,
      resetAcc: 0.2,
      floor: false,
    })
  })
})

const spread = (id: string, acc: number, o: Partial<FireInput> = {}): number => {
  const g = newGun(id)
  g.acc = acc
  return currentSpread(weapon(id), g, {
    tick: 0,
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
}

describe('MAC10 cone model (row 1.150, wpn_mac10.cpp:67-77)', () => {
  // TWO branches only: !FL_ONGROUND -> 0.375 x acc, else 0.03 x acc. No velocity or duck
  // branch: on the ground every stance and speed reads the same cone.
  it('ground cone is 0.03 x acc in every stance and at any speed', () => {
    expect(spread('mac10', 0.5)).toBeCloseTo(0.03 * 0.5, 10)
    expect(spread('mac10', 0.5, { speed2d: 250 })).toBeCloseTo(0.03 * 0.5, 10)
    expect(spread('mac10', 0.5, { ducked: true })).toBeCloseTo(0.03 * 0.5, 10)
  })
  it('air cone is 0.375 x acc', () => {
    expect(spread('mac10', 0.5, { onGround: false })).toBeCloseTo(0.375 * 0.5, 10)
  })
})

describe('UMP45 cone model (row 1.152, wpn_ump45.cpp:71-81)', () => {
  // TWO branches only: !FL_ONGROUND -> 0.24 x acc, else 0.04 x acc (same 2-branch shape).
  it('ground cone is 0.04 x acc in every stance and at any speed', () => {
    expect(spread('ump45', 0.5)).toBeCloseTo(0.04 * 0.5, 10)
    expect(spread('ump45', 0.5, { speed2d: 250 })).toBeCloseTo(0.04 * 0.5, 10)
    expect(spread('ump45', 0.5, { ducked: true })).toBeCloseTo(0.04 * 0.5, 10)
  })
  it('air cone is 0.24 x acc', () => {
    expect(spread('ump45', 0.5, { onGround: false })).toBeCloseTo(0.24 * 0.5, 10)
  })
})

describe('MP5 cone model (row 1.115, wpn_mp5navy.cpp:68-78)', () => {
  // TWO branches only: !FL_ONGROUND -> 0.2 x acc, else 0.04 x acc (same 2-branch shape).
  it('ground cone is 0.04 x acc in every stance and at any speed', () => {
    expect(spread('mp5', 0.45)).toBeCloseTo(0.04 * 0.45, 10)
    expect(spread('mp5', 0.45, { speed2d: 250 })).toBeCloseTo(0.04 * 0.45, 10)
    expect(spread('mp5', 0.45, { ducked: true })).toBeCloseTo(0.04 * 0.45, 10)
  })
  it('air cone is 0.2 x acc', () => {
    expect(spread('mp5', 0.45, { onGround: false })).toBeCloseTo(0.2 * 0.45, 10)
  })
})

describe('TMP cone model (row 1.151, wpn_tmp.cpp PrimaryAttack)', () => {
  // TWO branches only: !FL_ONGROUND -> 0.25 x acc, else 0.03 x acc (same 2-branch shape).
  it('ground cone is 0.03 x acc in every stance and at any speed', () => {
    expect(spread('tmp', 0.55)).toBeCloseTo(0.03 * 0.55, 10)
    expect(spread('tmp', 0.55, { speed2d: 250 })).toBeCloseTo(0.03 * 0.55, 10)
    expect(spread('tmp', 0.55, { ducked: true })).toBeCloseTo(0.03 * 0.55, 10)
  })
  it('air cone is 0.25 x acc', () => {
    expect(spread('tmp', 0.55, { onGround: false })).toBeCloseTo(0.25 * 0.55, 10)
  })
})

describe('P90 cone model (row 1.153, wpn_p90.cpp PrimaryAttack)', () => {
  // THREE branches: !FL_ONGROUND -> 0.3 x acc; else velocity.Length2D() > 170 -> 0.115 x acc;
  // else 0.045 x acc. The move gate is the P90-specific 170, not the generic 140.
  it('stand cone is 0.045 x acc, duck reads the same else branch', () => {
    expect(spread('p90', 0.5)).toBeCloseTo(0.045 * 0.5, 10)
    expect(spread('p90', 0.5, { ducked: true })).toBeCloseTo(0.045 * 0.5, 10)
  })
  it('move cone 0.115 x acc only above 170 u/s: 150 and 170 read stand, 170.01 reads move', () => {
    expect(spread('p90', 0.5, { speed2d: 150 })).toBeCloseTo(0.045 * 0.5, 10)
    expect(spread('p90', 0.5, { speed2d: 170 })).toBeCloseTo(0.045 * 0.5, 10)
    expect(spread('p90', 0.5, { speed2d: 170.01 })).toBeCloseTo(0.115 * 0.5, 10)
  })
  it('air cone is 0.3 x acc', () => {
    expect(spread('p90', 0.5, { onGround: false })).toBeCloseTo(0.3 * 0.5, 10)
  })
})
