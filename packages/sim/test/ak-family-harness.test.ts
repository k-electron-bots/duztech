import { describe, expect, it } from 'vitest'
import {
  currentSpread,
  deployGun,
  newGun,
  startReload,
  tickGun,
  tryFire,
  type FireInput,
} from '../src/gun'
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
 *     Cones unmeasured: legacy fallback, ASSUMED.
 *
 * The per-stance spread CONES remain the legacy placeholders (UNVERIFIED); this slice wires
 * the stored acc into them (spread = cone * acc/0.35), it does not re-measure cones.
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

describe('AK-47 accuracy curve (source-quoted n^3/200 + 0.35, cap 1.25)', () => {
  it('shot 1 fires at the 0.2 deploy accuracy; the update lands after it', () => {
    const g = newGun('ak47')
    const w = weapon('ak47')
    expect(currentSpread(w, g, stand)).toBeCloseTo((w.spreadStand * 0.2) / 0.35, 9)
    expect(fire(g, 1000)).not.toBeNull()
    expect(g.acc).toBe(0.35) // floor(1/200) = 0 -> base
  })

  it('integer division: the stored acc holds 0.35 through shot 5 and caps after shot 6 (rig-confirmed)', () => {
    // Rig 2026-12-03: post-shot acc 0.35 for n=1..5, 1.25 stored after shot 6 - so shot 6
    // FIRES at 0.35 and shot 7+ fires at the cap. This pins the stored value, not a fired cone.
    const g = newGun('ak47')
    sprayN(g, 1000, 5)
    expect(g.acc).toBe(0.35) // floor(125/200) = 0
    sprayN(g, 3000, 1)
    expect(g.acc).toBe(1.25) // floor(216/200) = 1 -> 1.35, capped
  })

  it('idle keeps a stale accuracy: after a spray to the cap and 1.5 s idle the next shot fires at 1.25, the one after at 0.35', () => {
    // Rig-confirmed for the AK too (builder, 2026-12-03: stale 1.25, then 0.35).
    const g = newGun('ak47')
    const last = sprayN(g, 1000, 6) // capped at 1.25
    for (let t = last + 1; t <= last + 150; t++) tickGun(g, t)
    expect(g.shots).toBeLessThan(1e-6)
    const w = weapon('ak47')
    expect(currentSpread(w, g, stand)).toBeCloseTo((w.spreadStand * 1.25) / 0.35, 9)
    expect(fire(g, last + 151)).not.toBeNull()
    expect(g.acc).toBe(0.35) // recomputed from the decayed counter (n = 1)
  })
})

describe('AUG accuracy curve (rig-VERIFIED 2026-12-03: base 0.3, cap 1.0, floor(n^3/215)+0.3)', () => {
  // The rig corrected the source-led ASSUMED base 0.35 / cap 1.25: measured base 0.3, cap 1.0,
  // cap flips at post-shot 6; deploy 0.2; reload resets to 0.0; stand cone 0.02*acc like the M4.
  it('deploy: the first shot fires at acc 0.2 with stand cone 0.02*acc', () => {
    const g = newGun('aug')
    deployGun(g, 1000)
    expect(g.acc).toBe(0.2)
    const w = weapon('aug')
    expect(currentSpread(w, g, stand)).toBeCloseTo(0.02 * 0.2, 9)
  })

  it('ladder: acc holds 0.3 through shot 5, 1.0 stored after shot 6 (shot 6 FIRES at 0.3)', () => {
    const g = newGun('aug')
    sprayN(g, 1000, 5)
    expect(g.acc).toBe(0.3) // floor(125/215) = 0 -> 0.3
    const w = weapon('aug')
    expect(currentSpread(w, g, stand)).toBeCloseTo(0.02 * 0.3, 9)
    sprayN(g, 3000, 1)
    expect(g.acc).toBe(1.0) // floor(216/215) = 1 -> 1.3, capped at 1.0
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
    sprayN(g, 1000, 5) // acc 0.3
    const w = weapon('aug')
    const move = { speed2d: 200, onGround: true, ducked: false }
    expect(currentSpread(w, g, move)).toBeCloseTo((w.spreadMove * 0.3) / 0.35, 9)
  })
})

describe('Galil (rig-VERIFIED 2026-12-03: identical to the AK model, divisor 200 confirmed)', () => {
  it('galil: 0.35 through shot 5, cap 1.25 stored after shot 6', () => {
    const g = newGun('galil')
    sprayN(g, 1000, 5)
    expect(g.acc).toBe(0.35)
    sprayN(g, 3000, 1)
    expect(g.acc).toBe(1.25)
  })
})

describe('SG552 (rig-VERIFIED 2026-12-03: identical to the M4 model)', () => {
  // Rig: deploy 0.2; post-shot acc = 0.3 + floor(n^3/220), cap 1.0 - plateau 0.30 shots 1-6,
  // cap stored from shot 7 (floor(343/220) = 1). Cones unmeasured: legacy fallback, ASSUMED.
  it('sg552: plateau 0.3 through shot 6, cap 1.0 stored after shot 7', () => {
    const g = newGun('sg552')
    sprayN(g, 1000, 6)
    expect(g.acc).toBe(0.3)
    sprayN(g, 3000, 1)
    expect(g.acc).toBe(1.0)
  })
  it('sg552: deploy writes 0.2 and the stand cone stays on the legacy normalization', () => {
    const g = newGun('sg552')
    deployGun(g, 1000)
    expect(g.acc).toBe(0.2)
    const w = weapon('sg552')
    expect(currentSpread(w, g, stand)).toBeCloseTo((w.spreadStand * 0.2) / 0.35, 9)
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
    // one tick with the trigger up: the release edge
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
