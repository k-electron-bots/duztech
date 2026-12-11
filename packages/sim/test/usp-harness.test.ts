import { describe, expect, it } from 'vitest'
import { computeDamage } from '../src/damage'
import {
  type FireInput,
  currentDamage,
  currentSpread,
  newGun,
  secondaryAttack,
  deployGun,
  startReload,
  tickGun,
  toggleSilencer,
  tryFire,
} from '../src/gun'
import { Rng } from '../src/rng'
import { weapon } from '../src/weapons'

/**
 * USP expected values are quoted from the stock-reference harness record posted on
 * issue #4 and docs/specs/003 slice 2c (runs of Dec 3 2026, m_flAccuracy read at the
 * weapon pdata). They are never recomputed from the sim's own formulas.
 */
const MEASURED_ACC = [0.92, 0.884, 0.848, 0.813, 0.777, 0.741] // shots 1-6, ~16-17 frame cadence
// The harness clock ran slightly slow versus 10 ms sim ticks (glock tests handle it the same
// way): 17-tick spacing reproduces the recorded ~0.036/shot decay, so cadence is 17 ticks.
const CADENCE = 17
const STAND = { speed2d: 0, onGround: true, ducked: false }

// Drain the cycle countdown the way the game loop would (tickGun per frame, 1.357): the usp's
// paired write fround(0.225)-fround(0.075) = 0.14999999105930328 crosses <= 0 at exactly 15
// frames (one ulp under the glock's 0.15000000596f, which needs 16), so the pinned 15-tick
// semi cycle is unchanged under the countdown gate.
const drain = (g: ReturnType<typeof newGun>, from: number, to: number) => {
  for (let t = from; t <= to; t++) tickGun(g, t)
}

const fire = (g: ReturnType<typeof newGun>, tick: number, o: Partial<FireInput> = {}) =>
  tryFire(g, {
    tick,
    seed: 0,
    ...STAND,
    yaw: 0,
    pitch: 0,
    trigger: true,
    triggerEdge: true,
    rng: new Rng(1),
    ...o,
  })

describe('USP accuracy (m_flAccuracy readout)', () => {
  it('starts at 0.92, shot 1 leaves it at 0.92 (first-shot skip), then decays ~0.036 per shot', () => {
    const w = weapon('usp')
    const g = newGun('usp')
    expect(g.acc).toBe(0.92)
    const seen: number[] = []
    for (let n = 0; n < 6; n++) {
      if (n) drain(g, 300 + (n - 1) * CADENCE + 1, 300 + n * CADENCE)
      expect(fire(g, 300 + n * CADENCE)).not.toBeNull()
      seen.push(g.acc) // the readout is the post-shot state: fire with current acc, then update
    }
    for (const [n, a] of seen.entries()) expect(a).toBeCloseTo(MEASURED_ACC[n] as number, 2)
    expect(w.accModel?.init).toBe(0.92)
  })

  it('deploy resets a decayed accuracy to the 0.92 init (source Deploy, all pistols)', () => {
    const g = newGun('usp')
    for (let n = 0; n < 4; n++) {
      if (n) drain(g, 300 + (n - 1) * CADENCE + 1, 300 + n * CADENCE)
      fire(g, 300 + n * CADENCE)
    }
    expect(g.acc).toBeLessThan(0.92)
    deployGun(g, 500)
    expect(g.acc).toBeCloseTo(0.92, 6)
  })

  it('a successful reload resets a decayed accuracy to the 0.92 init (source Reload)', () => {
    const g = newGun('usp')
    for (let n = 0; n < 4; n++) {
      if (n) drain(g, 300 + (n - 1) * CADENCE + 1, 300 + n * CADENCE)
      fire(g, 300 + n * CADENCE)
    }
    expect(g.acc).toBeLessThan(0.92)
    drain(g, 300 + 3 * CADENCE + 1, 500) // frames the game loop would run before the reload press
    expect(startReload(g, 500)).toBe(true)
    expect(g.acc).toBeCloseTo(0.92, 6)
  })

  it('floors at 0.60 under sustained fire and recovers toward the 0.92 cap on a pause', () => {
    const g = newGun('usp')
    for (let n = 0; n < 11; n++) {
      if (n) drain(g, 300 + (n - 1) * CADENCE + 1, 300 + n * CADENCE)
      fire(g, 300 + n * CADENCE)
    }
    expect(g.acc).toBeCloseTo(0.6, 4)
    drain(g, 300 + 10 * CADENCE + 1, 300 + 11 * CADENCE + 400) // the 4 s pause's frames
    fire(g, 300 + 11 * CADENCE + 400) // 4 s pause: clamps at the 0.92 cap on the next update
    expect(g.acc).toBeCloseTo(0.92, 4)
  })
})

describe('USP spread cones (measured envelopes: factor x (1 - acc), draws inside)', () => {
  const w = weapon('usp')
  const at = (silenced: boolean, i: Pick<FireInput, 'speed2d' | 'onGround' | 'ducked'>) => {
    const g = newGun('usp')
    g.silenced = silenced
    return currentSpread(w, g, i) // acc 0.92 -> (1 - acc) = 0.08
  }
  it('unsilenced: stand 0.10, duck 0.08, move 0.225, air 1.2', () => {
    expect(at(false, STAND)).toBeCloseTo(0.1 * 0.08, 5)
    expect(at(false, { ...STAND, ducked: true })).toBeCloseTo(0.08 * 0.08, 5)
    expect(at(false, { ...STAND, speed2d: 1 })).toBeCloseTo(0.225 * 0.08, 5)
    expect(at(false, { ...STAND, onGround: false })).toBeCloseTo(1.2 * 0.08, 5)
  })
  it('silenced: stand 0.15 (less accurate), duck 0.125, move 0.25, air 1.3', () => {
    expect(at(true, STAND)).toBeCloseTo(0.15 * 0.08, 5)
    expect(at(true, { ...STAND, ducked: true })).toBeCloseTo(0.125 * 0.08, 5)
    expect(at(true, { ...STAND, speed2d: 1 })).toBeCloseTo(0.25 * 0.08, 5)
    expect(at(true, { ...STAND, onGround: false })).toBeCloseTo(1.3 * 0.08, 5)
  })
  it('walking at any velocity above 0 counts as moving (cone widens)', () => {
    expect(at(false, { ...STAND, speed2d: 60 })).toBeGreaterThan(at(false, STAND))
  })
})

describe('USP gun core', () => {
  const none = { armor: 0, helmet: false }
  it('damage 34 unsilenced / 30 silenced, rangeMod 0.79 both modes with the floor step', () => {
    const w = weapon('usp')
    const g = newGun('usp')
    expect(currentDamage(w, g)).toBe(34)
    expect(computeDamage(w, 'chest', 0, none, currentDamage(w, g)).health).toBe(34)
    // 34 * 0.79 = 26.86 -> floor 26; 30 * 0.79 = 23.7 -> floor 23 at 500u
    expect(computeDamage(w, 'chest', 500, none, 34).health).toBe(26)
    g.silenced = true
    expect(currentDamage(w, g)).toBe(30)
    expect(computeDamage(w, 'chest', 500, none, currentDamage(w, g)).health).toBe(23)
    expect(w.rangeMod).toBe(0.79)
  })

  it('clip 12, reserve 100, 15-tick semi cycle; a refused press leaves the counter at 0, so the hold fires at the gate (ruling 1)', () => {
    const w = weapon('usp')
    const g = newGun('usp')
    expect([g.ammo, g.reserve, w.mag, w.reserve]).toEqual([12, 100, 12, 100])
    expect(fire(g, 300)).not.toBeNull()
    drain(g, 301, 314)
    expect(fire(g, 314)).toBeNull() // press inside the 15-frame cycle: calls nothing (its implied inter-tick release zeroed the counter; chain(14) is still > 0)
    // held through the gate: the first open frame fires with no new edge (counter 0 -> 1, the
    // s0-l1 rule, judge 12-08 ruling 1; MEASURED there for the glock, same source shape here)
    drain(g, 315, 315) // chain(15) reads exactly 0 <= 0
    expect(fire(g, 315, { triggerEdge: false })).not.toBeNull()
    expect(fire(g, 315)).toBeNull() // a re-press on the same tick: the implied release zeroes but the new gate (330) refuses
    expect(g.ammo).toBe(10)
  })

  it.each([false, true])(
    'USP toggle starts primary countdown on attach/detach (initial silenced=%s)',
    (initial) => {
      const g = newGun('usp')
      g.silenced = initial
      expect(toggleSilencer(g, 1000)).toBe(true)
      expect(g.silenced).toBe(!initial)
      expect(g.primaryCd).toBe(Math.fround(3.13))
      expect(g.nextFireTick).toBe(1313)
      // Source-based held-primary control, not claimed by the alternating #514 fixture.
      for (let tick = 1001; tick <= 1314; tick++) {
        tickGun(g, tick, tick / 100, true)
        const shot = fire(g, tick, { triggerEdge: tick === 1001 })
        expect(shot !== null, `held fire at tick ${tick}`).toBe(tick === 1314)
      }
      expect(g.ammo).toBe(11)
    },
  )

  it('does not arm a new countdown on refused deploy or reload input, or on M4A1/Glock', () => {
    const deploying = newGun('usp')
    deployGun(deploying, 1000)
    const untouched = deploying.primaryCd
    secondaryAttack(deploying, 1001)
    expect([deploying.silenced, deploying.primaryCd]).toEqual([false, untouched])
    const reloading = newGun('usp')
    reloading.ammo--
    expect(startReload(reloading, 1000)).toBe(true)
    const prior = reloading.primaryCd
    secondaryAttack(reloading, 1001)
    expect([reloading.silenced, reloading.primaryCd]).toEqual([false, prior])
    const m4 = newGun('m4a1')
    const m4Primary = m4.primaryCd
    expect(toggleSilencer(m4, 1000)).toBe(true)
    expect([m4.nextFireTick, m4.primaryCd]).toEqual([1200, m4Primary])
    const glock = newGun('glock18')
    expect(toggleSilencer(glock, 1000)).toBe(false)
    expect(glock.silenced).toBe(false)
  })

  it('view punch: flat -2.00 on shot 1, growing to ~-4.32 by shot 12 at 16-frame cadence', () => {
    const g = newGun('usp')
    const punch: number[] = []
    let tick = 300
    for (let n = 0; n < 12; n++) {
      expect(fire(g, tick)).not.toBeNull()
      punch.push(g.punchPitch)
      for (let t = 0; t < 16; t++) tickGun(g, ++tick)
    }
    expect(punch[0]).toBeCloseTo(2.0, 2)
    expect(punch[11]).toBeCloseTo(4.32, 1)
    expect(g.punchYaw).toBe(0)
  })

  it('reload takes 2.7 s (VERIFIED: 270 frames between press and refill, Dec 3 2026; 271 inclusive under the float32 countdown)', () => {
    expect(weapon('usp').reload).toBe(2.7)
  })
})

describe('USP fire ordering', () => {
  it('shot 1 and shot 2 fire at 0.92 (fire with current acc, then update), shot 3 at ~0.884', () => {
    const w = weapon('usp')
    const g = newGun('usp')
    const used: number[] = []
    for (let n = 0; n < 3; n++) {
      if (n) drain(g, 300 + (n - 1) * CADENCE + 1, 300 + n * CADENCE)
      used.push(currentSpread(w, g, STAND))
      fire(g, 300 + n * CADENCE)
    }
    expect(used[0]).toBeCloseTo(0.1 * 0.08, 4)
    expect(used[1]).toBeCloseTo(0.1 * 0.08, 4)
    expect(used[2]).toBeCloseTo(0.1 * (1 - 0.884), 3)
  })
})
