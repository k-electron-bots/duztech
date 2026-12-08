import { describe, expect, it } from 'vitest'
import { currentSpread, deployGun, newGun, startReload, tickGun, tryFire } from '../src/gun'
import { Rng } from '../src/rng'
import { weapon } from '../src/weapons'

/**
 * AK-47 / Galil / AUG / SG552 accuracy models (issue #91), source-led on the stored-value
 * model from #90: Deploy writes the deploy acc, a successful reload START re-arms the reload
 * acc and zeroes the counter, each shot replaces the stored acc AFTER firing with
 * min(cap, floor(n^3/divisor) + base), n = post-increment integer counter, and idle decays
 * only the counter.
 *
 * SOURCE-QUOTED (reference source, relayed 2026-12-03) and RIG-CONFIRMED for the AK-47
 * (builder, 2026-12-03: deploy 0.2; post-shot acc 0.35 for n=1..5, 1.25 stored after shot 6 -
 * so shot 6 FIRES at 0.35 and shot 7+ fires at the cap; idle-stale confirmed):
 *   AK-47: n^3/200 + 0.35, cap 1.25; deploy/reload acc 0.2.
 *   Galil: +0.35, cap 1.25; deploy/reload acc 0.2. RIG-VERIFIED 2026-12-03 (= AK model,
 *     divisor 200 confirmed, idle-stale confirmed).
 *   AUG: RIG-VERIFIED 2026-12-03: floor(n^3/215) + 0.3, cap 1.0 (flips at post-shot 6);
 *     deploy 0.2; reload resets to 0.0; stand cone 0.02*acc like the M4.
 *   SG552: RIG-VERIFIED 2026-12-03: identical to the M4 model - deploy 0.2,
 *     floor(n^3/220) + 0.3, cap 1.0 (plateau shots 1-6, cap stored from shot 7).
 *
 * The per-stance spread CONES for AK47/Galil/SG552 (plus famas/m249) were rig-verified
 * 2026-12-03 PM and ported in the AK-family cone PR - see ak-family-cones.test.ts.
 */
const stand = { speed2d: 0, onGround: true, ducked: false }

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

for (const id of ['ak47', 'galil', 'aug', 'sg552'] as const) {
  describe(`${id} stored accuracy (issue #91)`, () => {
    it('deploy arms the 0.2 deploy accuracy (source Deploy)', () => {
      const g = newGun(id)
      expect(g.acc).toBe(0.2)
    })

    it('re-deploying after use re-arms 0.2', () => {
      const g = newGun(id)
      sprayN(g, 1000, 6)
      deployGun(g, 5000)
      expect(g.acc).toBe(0.2)
    })

    it(`a successful reload re-arms the reload acc (${id === 'aug' ? '0' : '0.2'}) and zeroes the counter (source Reload)`, () => {
      const g = newGun(id)
      g.reserve = 90
      sprayN(g, 1000, 6)
      expect(startReload(g, 3000)).toBe(true)
      expect(g.shots).toBe(0)
      expect(g.acc).toBe(id === 'aug' ? 0 : 0.2)
    })
  })
}

describe('AK-47 accuracy curve (FIXES float n^3/200 + 0.35, cap 1.25)', () => {
  it('shot 1 fires at the 0.2 deploy accuracy; the update lands after it', () => {
    const g = newGun('ak47')
    const w = weapon('ak47')
    expect(currentSpread(w, g, stand)).toBeCloseTo(0.0275 * 0.2, 9) // rig-verified cone k (1.108)
    expect(fire(g, 1000)).not.toBeNull()
    expect(g.acc).toBeCloseTo(0.355, 9) // FIXES float: 1^3/200 + 0.35
  })

  it('float division (the fixes flag, weapons.h:706): the stored acc climbs n^3/200 per shot and caps after shot 6', () => {
    // The 12-03 (retail-build) rig read integer division (flat 0.35 through shot 5); the 12-04
    // differential rig on the FIXES+ADD build reads float: 0.355/0.39/0.485/0.67/0.975, cap 1.25
    // (akfire fixture). The FIXES build is the oracle (1.108).
    // Rig 2026-12-03: post-shot acc 0.35 for n=1..5, 1.25 stored after shot 6 - so shot 6
    // FIRES at 0.35 and shot 7+ fires at the cap. This pins the stored value, not a fired cone.
    const g = newGun('ak47')
    sprayN(g, 1000, 5)
    expect(g.acc).toBeCloseTo(0.975, 9) // float: 125/200 + 0.35
    sprayN(g, 3000, 1)
    expect(g.acc).toBe(1.25) // float: 216/200 + 0.35 = 1.43, capped
  })

  it('idle fully decays the counter and resets to base 0.2 (FIXES); the next shot fires 0.2, then 0.355', () => {
    // Retail kept the stale capped accuracy (12-03 rig); the FIXES branch resets m_flAccuracy to
    // GetBaseAccuracy when the decayed counter hits 0 (weapons.cpp:1145-1156). 0.4 s hold + 6
    // steps x 0.0225 s = 0.535 s, fully decayed well inside 1.5 s (akfire fixture rows 140-197).
    const g = newGun('ak47')
    const last = sprayN(g, 1000, 6) // capped at 1.25
    tryFire(g, {
      tick: last + 1,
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
    for (let t = last + 1; t <= last + 150; t++) tickGun(g, t)
    expect(g.shots).toBe(0)
    const w = weapon('ak47')
    expect(currentSpread(w, g, stand)).toBeCloseTo(0.0275 * 0.2, 9) // rig-verified cone k (1.108)
    expect(fire(g, last + 151)).not.toBeNull()
    expect(g.acc).toBeCloseTo(0.355, 9) // fresh ladder from the decayed counter (n = 1)
  })
})

describe('AUG accuracy curve (FIXES float ladder n^3/215+0.3, weapons.h:759; rig-VERIFIED base 0.3, cap 1.0)', () => {
  // The rig corrected the source-led ASSUMED base 0.35 / cap 1.25: measured base 0.3, cap 1.0,
  // deploy 0.2; reload resets to 0.0; stand cone 0.02*acc like the M4. Under FIXES the divisor is
  // float (weapons.h:759), so the ladder is unfloored - the rig's flat-0.3 plateau was retail
  // integer division.
  it('deploy: the first shot fires at acc 0.2 with stand cone 0.02*acc', () => {
    const g = newGun('aug')
    deployGun(g, 1000)
    expect(g.acc).toBe(0.2)
    const w = weapon('aug')
    expect(currentSpread(w, g, stand)).toBeCloseTo(0.02 * 0.2, 9)
  })

  it('ladder: float 0.3+125/215 stored after shot 5, 1.0 capped after shot 6', () => {
    const g = newGun('aug')
    sprayN(g, 1000, 5)
    expect(g.acc).toBeCloseTo(0.3 + 125 / 215, 9) // unfloored: 0.8814, not retail 0.3
    const w = weapon('aug')
    expect(currentSpread(w, g, stand)).toBeCloseTo(0.02 * (0.3 + 125 / 215), 9)
    sprayN(g, 3000, 1)
    expect(g.acc).toBe(1.0) // 0.3 + 216/215 = 1.3047, capped at 1.0
    expect(currentSpread(w, g, stand)).toBeCloseTo(0.02 * 1.0, 9)
  })

  it('the first shot after a reload fires at acc 0 (a perfect cone, rig-confirmed)', () => {
    const g = newGun('aug')
    g.reserve = 90
    sprayN(g, 1000, 6)
    expect(startReload(g, 3000)).toBe(true)
    expect(g.acc).toBe(0)
    const w = weapon('aug')
    expect(currentSpread(w, g, stand)).toBe(0)
  })

  it('move/air cones stay on the legacy placeholder normalization (unmeasured states)', () => {
    const g = newGun('aug')
    sprayN(g, 1000, 5) // float ladder acc 0.3 + 125/215
    const w = weapon('aug')
    const move = { speed2d: 200, onGround: true, ducked: false }
    expect(currentSpread(w, g, move)).toBeCloseTo((w.spreadMove * (0.3 + 125 / 215)) / 0.35, 9)
  })
})

describe('Galil (12-03 retail rig: identical to the AK model, divisor 200; FIXES divisor is float, weapons.h:2033)', () => {
  it('galil: float ladder 0.975 stored after shot 5, cap 1.25 stored after shot 6', () => {
    // Same FIXES float divisor as the AK (weapons.h:2033); no galil oracle fixture yet - the AK
    // akfire ladder (0.355..0.975, cap 1.25) stands in for the family model.
    const g = newGun('galil')
    sprayN(g, 1000, 5)
    expect(g.acc).toBeCloseTo(0.975, 9)
    sprayN(g, 3000, 1)
    expect(g.acc).toBe(1.25)
  })
})

describe('SG552 (rig-VERIFIED 2026-12-03: identical to the M4 model; FIXES float divisor weapons.h:653)', () => {
  // Rig: deploy 0.2; retail post-shot acc = 0.3 + floor(n^3/220), cap 1.0. FIXES: the divisor is
  // float (weapons.h:653), unfloored ladder - the plateau was retail integer division. Cones
  // rig-verified 2026-12-03 PM (1.111).
  it('sg552: float 0.3+125/220 stored after shot 5, cap 1.0 stored after shot 6', () => {
    const g = newGun('sg552')
    sprayN(g, 1000, 5)
    expect(g.acc).toBeCloseTo(0.3 + 125 / 220, 9) // 0.8682, not retail 0.3
    sprayN(g, 3000, 1)
    expect(g.acc).toBe(1.0) // 0.3 + 216/220 = 1.2818, capped
  })
  it('sg552: deploy writes 0.2 and the stand cone is the rig-verified 0.02 x acc', () => {
    const g = newGun('sg552')
    deployGun(g, 1000)
    expect(g.acc).toBe(0.2)
    const w = weapon('sg552')
    expect(currentSpread(w, g, stand)).toBeCloseTo(0.02 * 0.2, 9) // rig-verified cone k (1.111)
  })
})

describe('AK-47: the #90 r3 mechanics carry over (shared cubic code)', () => {
  it('a manual reload is refused inside the fire cycle', () => {
    const g = newGun('ak47')
    expect(fire(g, 1000)).not.toBeNull()
    const refusedAt = g.nextFireTick - 1
    expect(startReload(g, refusedAt)).toBe(false)
    expect(startReload(g, g.nextFireTick)).toBe(true)
  })

  it('trigger release clamps the shots counter to 15', () => {
    const g = newGun('ak47')
    sprayN(g, 1000, 30)
    // one tick with the trigger up: the release edge, in ItemPostFrame order (judge-confirmed
    // 2026-12-08): tickGun runs first and consumes m_bDelayFire (clamp 15 + stamp, no step),
    // then tryFire records the button state.
    tickGun(g, g.lastShotTick + 1, undefined, false)
    tryFire(g, {
      tick: g.lastShotTick + 1,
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
