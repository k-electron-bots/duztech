import { describe, expect, it } from 'vitest'
import { type GunState, currentSpread, newGun, tickGun, tryFire } from '../src/gun'
import { Rng } from '../src/rng'
import { weapon } from '../src/weapons'

/**
 * Group A independent replay (rows 1.108 / 1.109 / 1.111 / 1.112 / 1.115). Label: reviewed
 * (source-derived) pending. The expected numbers below are the rig MEASUREMENTS recorded in
 * docs/fidelity-coverage.md (builder rig, 2026-12-03), NOT the replica's own constants, so a drifted
 * constant fails here. Rig cones include a constant +0.14u trace-start offset (~+0.0003 cone at
 * 590u), hence the replica must lie within [0, 0.0007) under the rig value; accuracy ladders are exact (4 decimals).
 */
const stand = { speed2d: 0, onGround: true, ducked: false }
const move = { speed2d: 250, onGround: true, ducked: false }

const fire = (g: GunState, tick: number) =>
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

/** Stored accuracy after each of the first n shots, through the real fire gate. */
function ladder(id: string, n: number): number[] {
  const g = newGun(id)
  const out: number[] = []
  for (let t = 1000; out.length < n; t++) {
    tickGun(g, t)
    if (fire(g, t)) out.push(g.acc)
  }
  return out
}

/** Gun with the stored accuracy forced, to read the cone the rig measured at that accuracy. */
const coneAt = (id: string, acc: number, i: typeof stand) => {
  const g = newGun(id)
  g.acc = acc
  return currentSpread(weapon(id), g, i)
}
// The rig cone is the source cone plus the rig's constant trace-start offset (recorded in the rows,
// up to ~0.0006 on move cones): the replica must sit at or just under the rig value.
const rigCone = (replica: number, rig: number) => {
  expect(rig - replica).toBeGreaterThan(-0.00006)
  expect(rig - replica).toBeLessThan(0.0007)
}

describe('1.108 AK-47 vs rig', () => {
  it('deploy 0.2; FIXES float ladder 0.355/0.39/0.485/0.67/0.975, 1.25 stored after shot 6', () => {
    // The rig's flat 0.35 for n=1..5 was the retail INTEGER ladder (weapons.h AK47 int divisor).
    // The FIXES build compiles the float divisor (weapons.h:706), so accuracy grows every shot:
    // 0.355 / 0.39 / 0.485 / 0.67 / 0.975, capping at 1.25 after shot 6. The oracle-differential
    // fixture (test/oracle-weapons) records the same float values; the cone rows below remain
    // rig comparisons at a forced accuracy point.
    expect(newGun('ak47').acc).toBe(0.2)
    const l = ladder('ak47', 8)
    const expected = [0.355, 0.39, 0.485, 0.67, 0.975]
    l.slice(0, 5).forEach((v, i) => {
      expect(v).toBeCloseTo(expected[i], 4)
    })
    expect(l[5]).toBeCloseTo(1.25, 4)
    expect(l[7]).toBeCloseTo(1.25, 4)
  })
  it('stand cone 0.0058 @0.2, 0.00996 @0.35; move cone 0.0546 @0.2, 0.0650 @0.35', () => {
    rigCone(coneAt('ak47', 0.2, stand), 0.0058)
    rigCone(coneAt('ak47', 0.35, stand), 0.00996)
    rigCone(coneAt('ak47', 0.2, move), 0.0546)
    rigCone(coneAt('ak47', 0.35, move), 0.065)
  })
})

describe('1.109 Galil vs rig', () => {
  it('deploy 0.2; FIXES float ladder, AK-identical (weapons.h:2033 float divisor)', () => {
    expect(newGun('galil').acc).toBe(0.2)
    const l = ladder('galil', 7)
    const expected = [0.355, 0.39, 0.485, 0.67, 0.975]
    l.slice(0, 5).forEach((v, i) => {
      expect(v).toBeCloseTo(expected[i], 4)
    })
    expect(l[5]).toBeCloseTo(1.25, 4)
  })
  it('stand 0.0078 @0.2, 0.0134 @0.35; move 0.0545 @0.2, 0.0650 @0.35', () => {
    rigCone(coneAt('galil', 0.2, stand), 0.0078)
    rigCone(coneAt('galil', 0.35, stand), 0.0134)
    rigCone(coneAt('galil', 0.2, move), 0.0545)
    rigCone(coneAt('galil', 0.35, move), 0.065)
  })
})

describe('1.111 SG552 vs rig', () => {
  it('deploy 0.2; FIXES float ladder (weapons.h:653), cap 1.0 stored from shot 6', () => {
    // The rig's flat 0.3 for n=1..6 was the retail INTEGER ladder; the FIXES divisor is float,
    // unfloored: 0.3045 / 0.3364 / 0.4227 / 0.5909 / 0.8682, 1.0 capped after shot 6.
    expect(newGun('sg552').acc).toBe(0.2)
    const l = ladder('sg552', 9)
    const expected = [0.304545, 0.336364, 0.422727, 0.590909, 0.868182]
    l.slice(0, 5).forEach((v, i) => {
      expect(v).toBeCloseTo(expected[i], 4)
    })
    expect(l[5]).toBeCloseTo(1.0, 4)
    expect(l[8]).toBeCloseTo(1.0, 4)
  })
  it('stand 0.0043 @0.2, 0.0063 @0.3; move 0.0505 @0.2, 0.0580 @0.3', () => {
    rigCone(coneAt('sg552', 0.2, stand), 0.0043)
    rigCone(coneAt('sg552', 0.3, stand), 0.0063)
    rigCone(coneAt('sg552', 0.2, move), 0.0505)
    rigCone(coneAt('sg552', 0.3, move), 0.058)
  })
})

describe('1.112 M249 vs rig', () => {
  it('deploy 0.2; FIXES float ladder (weapons.h:1287), cap 0.9 stored from shot 5', () => {
    // Retail flat 0.4 for n=1..5 was integer division; FIXES is unfloored:
    // 0.4057 / 0.4457 / 0.5543 / 0.7657, 0.9 capped after shot 5.
    expect(newGun('m249').acc).toBe(0.2)
    const l = ladder('m249', 8)
    const expected = [0.405714, 0.445714, 0.554286, 0.765714]
    l.slice(0, 4).forEach((v, i) => {
      expect(v).toBeCloseTo(expected[i], 4)
    })
    expect(l[4]).toBeCloseTo(0.9, 4)
    expect(l[7]).toBeCloseTo(0.9, 4)
  })
  it('stand 0.0063 @0.2, 0.0123 @0.4, 0.0274 @0.9; move 0.0646 @0.2, 0.0835 @0.4', () => {
    rigCone(coneAt('m249', 0.2, stand), 0.0063)
    rigCone(coneAt('m249', 0.4, stand), 0.0123)
    rigCone(coneAt('m249', 0.9, stand), 0.0274)
    rigCone(coneAt('m249', 0.2, move), 0.0646)
    rigCone(coneAt('m249', 0.4, move), 0.0835)
  })
})

describe('1.115 MP5 vs rig', () => {
  it('deploy 0.0; post-shot ladder n^2/220.1 + 0.45 for n=1..10 (4 decimals), cap 0.75', () => {
    expect(newGun('mp5').acc).toBe(0)
    const l = ladder('mp5', 14)
    for (let n = 1; n <= 10; n++)
      expect(l[n - 1]).toBeCloseTo(Math.min(0.75, n ** 2 / 220.1 + 0.45), 4)
    expect(l[13]).toBeCloseTo(0.75, 4)
  })
})
