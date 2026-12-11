import { describe, expect, it } from 'vitest'
import { decPrimary, decSecondary } from '../src/fire-countdown'
import { type FireInput, currentSpread, newGun, tryFire } from '../src/gun'
import { Rng } from '../src/rng'
import { weapon } from '../src/weapons'

/** Drain the fire-cycle countdown between Fire-body drives (player.cpp:5496-5497 per frame): these tests
 * isolate the accuracy model, so the timer decay runs without the rest of tickGun's housekeeping. */
const drain = (g: ReturnType<typeof newGun>, ticks: number) => {
  for (let t = 0; t < ticks; t++) {
    g.primaryCd = decPrimary(g.primaryCd)
    g.secondaryCd = decSecondary(g.secondaryCd)
  }
}

// Rows 1.156/1.157, source: wpn_p228/deagle/fiveseven/elite/g3sg1/sg550.cpp.
// Pistols: spread = k * (1 - acc), branch order air -> moving (>0 u/s) -> ducked -> standing,
// acc decays after each shot by (decayConst - dt) * decayRate, clamped [min, init].
// Auto-snipers: g3sg1 cone is FLAT per stance (accuracy does not touch it); sg550 is
// k * (1 - acc) except moving (flat 0.15); acc = dt * slope + base, capped 0.98, computed
// per shot from the time since the last shot; +0.025 unscoped.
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
const spread = (id: string, o: Parameters<typeof base>[0] = {}, acc?: number) => {
  const g = newGun(id)
  if (acc !== undefined) g.acc = acc
  return currentSpread(weapon(id), g, base(o))
}

describe('pistol accuracy models (1.157)', () => {
  it('p228: standing cone 0.15*(1-0.9) at deploy; decays 0.0375 per 0.2 s shot, floor 0.6', () => {
    expect(spread('p228')).toBeCloseTo(0.15 * 0.1, 10)
    expect(spread('p228', { speed2d: 100 })).toBeCloseTo(0.255 * 0.1, 10)
    expect(spread('p228', { ducked: true })).toBeCloseTo(0.075 * 0.1, 10)
    expect(spread('p228', { onGround: false })).toBeCloseTo(1.5 * 0.1, 10)
    const g = newGun('p228')
    tryFire(g, base({ tick: 100 }))
    drain(g, 20)
    tryFire(g, base({ tick: 120 })) // 0.2 s later: acc 0.9 - (0.325-0.2)*0.3
    expect(g.acc).toBeCloseTo(0.8625, 10)
    expect(currentSpread(weapon('p228'), g, base())).toBeCloseTo(0.15 * (1 - 0.8625), 10)
  })
  it('p228: accuracy floors at 0.6 and recovers above 0.325 s', () => {
    const g = newGun('p228') // mag 13: 10 rapid shots floor the accuracy, then one spaced shot
    for (let s = 0; s < 10; s++) {
      if (s) drain(g, 20)
      tryFire(g, base({ tick: 100 + s * 20 }))
    }
    expect(g.acc).toBeCloseTo(0.6, 10)
    drain(g, 40)
    tryFire(g, base({ tick: 100 + 9 * 20 + 40 })) // 0.4 s pause recovers
    expect(g.acc).toBeCloseTo(0.6 + (0.4 - 0.325) * 0.3, 10)
  })
  it('deagle: k 1.5/0.25/0.115/0.13, init 0.9, decay (0.4 - dt)*0.35, floor 0.55', () => {
    expect(spread('deagle')).toBeCloseTo(0.13 * 0.1, 10)
    expect(spread('deagle', { speed2d: 100 })).toBeCloseTo(0.25 * 0.1, 10)
    expect(spread('deagle', { ducked: true })).toBeCloseTo(0.115 * 0.1, 10)
    const g = newGun('deagle')
    tryFire(g, base({ tick: 100 }))
    drain(g, 30)
    tryFire(g, base({ tick: 130 })) // 0.3 s: acc 0.9 - (0.4-0.3)*0.35 = 0.865
    expect(g.acc).toBeCloseTo(0.865, 10)
  })
  it('fiveseven: init 0.92, decay (0.275 - dt)*0.25, floor 0.725', () => {
    expect(spread('fiveseven')).toBeCloseTo(0.15 * 0.08, 10)
    const g = newGun('fiveseven')
    tryFire(g, base({ tick: 100 }))
    drain(g, 20)
    tryFire(g, base({ tick: 120 }))
    expect(g.acc).toBeCloseTo(0.92 - (0.275 - 0.2) * 0.25, 10)
  })
  it('elite: k 1.3/0.175/0.08/0.1, init 0.88, decay (0.325 - dt)*0.275, floor 0.55', () => {
    expect(spread('elites')).toBeCloseTo(0.1 * 0.12, 10)
    expect(spread('elites', { speed2d: 100 })).toBeCloseTo(0.175 * 0.12, 10)
    expect(spread('elites', { ducked: true })).toBeCloseTo(0.08 * 0.12, 10)
    expect(spread('elites', { onGround: false })).toBeCloseTo(1.3 * 0.12, 10)
    const g = newGun('elites')
    tryFire(g, base({ tick: 100 }))
    drain(g, 8)
    tryFire(g, base({ tick: 108 })) // 0.08 s: acc 0.88 - (0.325-0.08)*0.275
    expect(g.acc).toBeCloseTo(0.88 - 0.245 * 0.275, 10)
  })
  it('pistol cycle gates: p228/fiveseven 16 frames (0.15000000596 crosses at 16), elite 8 ticks (0.075 s rounds to 8), deagle 23 frames (oracle nextattack opens at shot+23)', () => {
    for (const [id, cyc] of [
      ['p228', 16],
      ['fiveseven', 16],
      ['elites', 8],
      ['deagle', 23],
    ] as const) {
      const g = newGun(id)
      expect(tryFire(g, base({ tick: 100 }))).not.toBeNull()
      drain(g, cyc - 1)
      expect(tryFire(g, base({ tick: 100 + cyc - 1 }))).toBeNull()
      drain(g, 1)
      expect(tryFire(g, base({ tick: 100 + cyc }))).not.toBeNull()
    }
  })
})

describe('auto-sniper cones (1.156)', () => {
  it('g3sg1: cone = (1-acc) x k in every stance, acc = dt*0.3+0.55, first shot 0.98, +0.025 unscoped', () => {
    const g = newGun('g3sg1')
    g.scoped = 1
    expect(currentSpread(weapon('g3sg1'), g, base())).toBeCloseTo(0.055 * 0.8, 10) // deploy acc 0.2
    tryFire(g, base({ tick: 100 }))
    expect(g.acc).toBeCloseTo(0.98, 10) // first shot: the else-branch
    tryFire(g, base({ tick: 125 })) // 0.25 s: acc = 0.25*0.3 + 0.55 = 0.625
    expect(g.acc).toBeCloseTo(0.625, 10)
    expect(currentSpread(weapon('g3sg1'), g, base())).toBeCloseTo(0.055 * 0.375, 10)
    expect(currentSpread(weapon('g3sg1'), g, base({ ducked: true }))).toBeCloseTo(0.035 * 0.375, 10)
    expect(currentSpread(weapon('g3sg1'), g, base({ speed2d: 100 }))).toBeCloseTo(0.15 * 0.375, 10)
    expect(currentSpread(weapon('g3sg1'), g, base({ onGround: false }))).toBeCloseTo(
      0.45 * 0.375,
      10,
    )
    g.scoped = 0
    // g3sg1: the 0.025 unscoped add is INSIDE the (1-acc) factor (added before the multiply)
    expect(currentSpread(weapon('g3sg1'), g, base())).toBeCloseTo((0.055 + 0.025) * 0.375, 10)
  })
  it('sg550: stand/duck/air are k*(1-acc), move flat 0.15, acc from shot spacing', () => {
    const g = newGun('sg550')
    g.scoped = 1
    // first shot fires at the deploy accuracy 0.9
    expect(currentSpread(weapon('sg550'), g, base())).toBeCloseTo(0.05 * 0.1, 10)
    tryFire(g, base({ tick: 100 }))
    // 0.25 s later: acc = 0.25*0.35 + 0.65 = 0.7375, computed at the shot
    tryFire(g, base({ tick: 125 }))
    expect(g.acc).toBeCloseTo(0.7375, 10)
    expect(currentSpread(weapon('sg550'), g, base())).toBeCloseTo(0.05 * (1 - 0.7375), 10)
    expect(currentSpread(weapon('sg550'), g, base({ ducked: true }))).toBeCloseTo(
      0.04 * (1 - 0.7375),
      10,
    )
    expect(currentSpread(weapon('sg550'), g, base({ speed2d: 100 }))).toBeCloseTo(0.15, 10)
    // a 1 s pause: acc caps at 0.98
    tryFire(g, base({ tick: 225 }))
    expect(g.acc).toBeCloseTo(0.98, 10)
    g.scoped = 0
    expect(currentSpread(weapon('sg550'), g, base())).toBeCloseTo(0.05 * 0.02 + 0.025, 10)
  })
})

describe('scout cone model (1.155, wpn_scout.cpp)', () => {
  // Branch order: air 0.2 -> moving (>170 u/s) 0.075 -> ducked 0 -> stand 0.007; firing UNSCOPED
  // (fov == DEFAULT_FOV) adds 0.025. The unscoped stand 0.032 is rig-VERIFIED (12-03, 664u west
  // wall); scoped cones are rig-blocked (fake clients never apply the fov change) and stay [R].
  const scopedSpread = (o: Parameters<typeof base>[0] = {}): number => {
    const g = newGun('scout')
    g.scoped = 1
    return currentSpread(weapon('scout'), g, base(o))
  }
  it('stand: scoped 0.007; unscoped 0.007+0.025 = 0.032 (rig-VERIFIED)', () => {
    expect(scopedSpread()).toBeCloseTo(0.007, 10)
    expect(spread('scout')).toBeCloseTo(0.032, 10)
  })
  it('moving: cone 0.075 only above 170 u/s (not the generic 140)', () => {
    expect(scopedSpread({ speed2d: 250 })).toBeCloseTo(0.075, 10)
    expect(spread('scout', { speed2d: 250 })).toBeCloseTo(0.1, 10)
    // 140-170 u/s is the STAND cone in the source: the move branch tests > 170.
    expect(scopedSpread({ speed2d: 150 })).toBeCloseTo(0.007, 10)
    expect(spread('scout', { speed2d: 150 })).toBeCloseTo(0.032, 10)
  })
  it('170 u/s edge: 170 reads the stand cone, 170.01 reads the move cone (strict > 170)', () => {
    expect(scopedSpread({ speed2d: 170 })).toBeCloseTo(0.007, 10)
    expect(scopedSpread({ speed2d: 170.01 })).toBeCloseTo(0.075, 10)
    expect(spread('scout', { speed2d: 170 })).toBeCloseTo(0.032, 10)
    expect(spread('scout', { speed2d: 170.01 })).toBeCloseTo(0.1, 10)
  })
  it('ducked: scoped perfect 0; unscoped still carries the 0.025 penalty', () => {
    expect(scopedSpread({ ducked: true })).toBe(0)
    expect(spread('scout', { ducked: true })).toBeCloseTo(0.025, 10)
  })
  it('air: 0.2, unscoped 0.225', () => {
    expect(scopedSpread({ onGround: false })).toBeCloseTo(0.2, 10)
    expect(spread('scout', { onGround: false })).toBeCloseTo(0.225, 10)
  })
})
