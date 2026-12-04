import { describe, expect, it } from 'vitest'
import { deployGun, newGun, startReload, tickGun, tryFire } from '../src/gun'
import { Rng } from '../src/rng'
import { weapon } from '../src/weapons'

/**
 * SMG accuracy ladders (rows 1.115, 1.150-1.153). Same stored-value model as the rifle
 * family: Deploy writes the deploy acc and zeroes the counter, reload START re-arms and
 * zeroes, each shot replaces acc AFTER firing with min(cap, ladder(n) + base).
 *   MP5:   RIG-VERIFIED (row 1.115): n^2/220.1 + 0.45 UNFLOORED (4-decimal rig match),
 *          cap 0.75 (stored from shot 9), deploy/reload 0.0. Power 2, unlike the rifles.
 *   MAC10: [R] (row 1.150): floor(n^3/200) + 0.6, cap 1.65, deploy/reload 0.15.
 *   TMP:   [R] (row 1.151): floor(n^3/200) + 0.55, cap 1.4, deploy 0.2.
 *   UMP45: [R] (row 1.152): floor(n^2/210) + 0.5, cap 1.0, deploy 0.0 (QUADRATIC).
 *   P90:   [R] (row 1.153): floor(n^2/175) + 0.45, cap 1.0, deploy 0.2 (QUADRATIC).
 * Cones remain the legacy placeholders (rig-verify queued per the rows); source cone values
 * are noted in weapons.ts comments, not ported.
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
  it('deploy/reload 0.15; floor(n^3/200)+0.6; cap 1.65 stored from shot 8', () => {
    const g = mk('mac10')
    expect(g.acc).toBe(0.15)
    sprayN(g, 1, 5)
    expect(g.acc).toBe(0.6) // floor(n^3/200)=0 for n<=5
    sprayN(g, g.lastShotTick + 1, 2)
    expect(g.acc).toBeCloseTo(1.6, 6) // n=7: floor(343/200)=1
    sprayN(g, g.lastShotTick + 1, 1)
    expect(g.acc).toBe(1.65) // n=8: floor(512/200)=2 -> capped
    expect(startReload(g, g.lastShotTick + 20)).toBe(true)
    expect(g.acc).toBe(0.15)
  })
})

describe('TMP accuracy ladder (row 1.151, [R])', () => {
  it('deploy 0.2; floor(n^3/200)+0.55; cap 1.4 stored from shot 6', () => {
    const g = mk('tmp')
    expect(g.acc).toBe(0.2)
    sprayN(g, 1, 5)
    expect(g.acc).toBe(0.55)
    sprayN(g, g.lastShotTick + 1, 1)
    expect(g.acc).toBe(1.4) // n=6: floor(216/200)=1 -> 1.55 capped
  })
})

describe('UMP45 accuracy ladder (row 1.152, [R], quadratic)', () => {
  it('deploy 0.0; floor(n^2/210)+0.5; cap 1.0 stored from shot 15', () => {
    const g = mk('ump45')
    expect(g.acc).toBe(0)
    sprayN(g, 1, 14)
    expect(g.acc).toBe(0.5) // floor(196/210)=0
    sprayN(g, g.lastShotTick + 1, 1)
    expect(g.acc).toBe(1.0) // n=15: floor(225/210)=1 -> 1.5 capped
  })
})

describe('P90 accuracy ladder (row 1.153, [R], quadratic)', () => {
  it('deploy 0.2; floor(n^2/175)+0.45; cap 1.0 stored from shot 14', () => {
    const g = mk('p90')
    expect(g.acc).toBe(0.2)
    sprayN(g, 1, 13)
    expect(g.acc).toBe(0.45) // floor(169/175)=0
    sprayN(g, g.lastShotTick + 1, 1)
    expect(g.acc).toBe(1.0) // n=14: floor(196/175)=1 -> 1.45 capped
  })
})

describe('shared cubic-family behavior still holds for SMGs', () => {
  it('trigger release clamps the counter to 15 (source release clamp)', () => {
    const g = mk('p90')
    sprayN(g, 1, 20)
    // release the trigger: next tick with trigger false clamps shots to 15
    tickGun(g, g.lastShotTick + 1)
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
    expect(g.shots).toBeLessThanOrEqual(15)
  })
})
