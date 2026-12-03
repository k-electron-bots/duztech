import { describe, expect, it } from 'vitest'
import { computeDamage } from '../src/damage'
import {
  type FireInput,
  currentSpread,
  newGun,
  secondaryAttack,
  tickGun,
  tryFire,
} from '../src/gun'
import { Rng } from '../src/rng'
import { weapon } from '../src/weapons'

/**
 * M4A1 parity with the stock reference server (harness runs, 2026-12-03). Expected values are
 * quoted from the recordings as the spec and issue #3 carry them, never recomputed from the sim.
 *
 * MEASURED m4scatter2 (30 shots, standing, fake client, constant bullet draw):
 *   impact deviation 0.00442 (const) for shots 2-7, 0.01476 (const) for shots 8-30; ratio 1.0/0.3.
 *   m_flAccuracy dump: 0.3000 flat through shot 6, 1.0000 from shot 7's post-shot read.
 *   The draw is constant per run, so the tests assert the cone (spread) and that the measured
 *   deviation sits inside it, never draw variety.
 * MEASURED cycle: 9 frames. Silencer: toggle blocks fire 2.0 s, silenced 33 dmg / rangeMod 0.95.
 * MEASURED damage: 31 at 512u (D-row 30.99), stomach 38.74, legs 23.24 (the -0.01 is the hook artifact).
 */
const M4 = weapon('m4a1')
const none = { armor: 0, helmet: false }
const stand = { speed2d: 0, onGround: true, ducked: false }

const fire = (g: ReturnType<typeof newGun>, tick: number, o: Partial<FireInput> = {}) =>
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
    ...o,
  })

/** Hold the trigger from tick 1000, 1 tick at a time like the game loop, for n shots. Returns per-shot spread and post-shot punch. */
function spray(n: number, o: Partial<FireInput> = {}, silenced = false) {
  const g = newGun('m4a1')
  g.silenced = silenced
  const spreads: number[] = []
  const punch: number[] = []
  const yaw: number[] = []
  let shots = 0
  for (let t = 1000; shots < n; t++) {
    tickGun(g, t)
    const s = currentSpread(M4, g, { ...stand, ...o })
    if (
      fire(g, t, {
        speed2d: o.speed2d ?? 0,
        onGround: o.onGround ?? true,
        ducked: o.ducked ?? false,
      })
    ) {
      spreads.push(s)
      punch.push(g.punchPitch)
      yaw.push(g.punchYaw)
      shots++
    }
  }
  return { g, spreads, punch, yaw }
}

describe('M4A1 table', () => {
  it('carries the verified numbers', () => {
    expect([M4.damage, M4.rangeMod, M4.silencer?.damage, M4.silencer?.rangeMod]).toEqual([
      32, 0.97, 33, 0.95,
    ])
    expect([M4.cycleTicks, M4.mag, M4.fire?.range, M4.fire?.penetration]).toEqual([9, 30, 8192, 2])
    expect(M4.silencer?.toggleSeconds).toBe(2.0)
  })
})

describe('M4A1 damage (floor after range scaling, before hit group)', () => {
  it('31 at 512u chest (floor(32*0.97^1.024))', () => {
    expect(computeDamage(M4, 'chest', 512, none).health).toBe(31)
  })
  it('stomach 38.75 and legs 23.25 at 512u (measured 38.74 / 23.24 incl. the hook artifact)', () => {
    expect(computeDamage(M4, 'stomach', 512, none).health).toBeCloseTo(38.75, 5)
    expect(computeDamage(M4, 'legs', 512, none).health).toBeCloseTo(23.25, 5)
  })
  it('silenced does MORE damage: 33 at point blank vs 32', () => {
    expect(computeDamage(M4, 'chest', 0, none, false).health).toBe(32)
    expect(computeDamage(M4, 'chest', 0, none, true).health).toBe(33)
  })
})

describe('M4A1 cycle', () => {
  it('fires every 9 frames, not 8', () => {
    const g = newGun('m4a1')
    expect(fire(g, 1000)).not.toBeNull()
    expect(fire(g, 1008)).toBeNull()
    expect(fire(g, 1009)).not.toBeNull()
  })
})

describe('M4A1 fire-then-update ordering (spread the shot actually used)', () => {
  it('emitted rays: shots 1-7 share one deviation, shot 8 jumps by exactly 1/0.3', () => {
    const g = newGun('m4a1')
    const dev: number[] = []
    for (let n = 0; n < 9; n++) {
      g.punchPitch = 0 // isolate the spread cone from view punch
      g.punchYaw = 0
      const rays = fire(g, 1000 + n * 9)
      const r = (rays as number[][])[0] as number[]
      dev.push(Math.hypot(r[1] as number, r[2] as number)) // forward = +x, so y/z are the deviation
    }
    for (let n = 1; n < 7; n++) expect(dev[n]).toBeCloseTo(dev[0] as number, 9)
    expect((dev[7] as number) / (dev[6] as number)).toBeCloseTo(1 / 0.3, 3)
    expect(dev[8]).toBeCloseTo(dev[7] as number, 9)
  })
})

describe('M4A1 accuracy (pre-increment counter, integer division)', () => {
  it('standing cone is 0.006 flat for shots 1-7 and jumps to 0.02 at shot 8', () => {
    const { spreads } = spray(12)
    for (let n = 0; n < 7; n++) expect(spreads[n]).toBeCloseTo(0.006, 6)
    for (let n = 7; n < 12; n++) expect(spreads[n]).toBeCloseTo(0.02, 6)
  })
  it('measured deviations sit inside the cones and keep the 1.0/0.3 ratio', () => {
    const { spreads } = spray(10)
    expect(0.00442).toBeLessThanOrEqual(spreads[1] as number)
    expect(0.01476).toBeLessThanOrEqual(spreads[7] as number)
    expect(0.01476 / 0.00442).toBeCloseTo(1 / 0.3, 1)
    expect((spreads[7] as number) / (spreads[1] as number)).toBeCloseTo(1 / 0.3, 6)
  })
  it('silenced standing is LESS accurate: 0.025*acc', () => {
    const { spreads } = spray(9, {}, true)
    expect(spreads[0]).toBeCloseTo(0.0075, 6)
    expect(spreads[8]).toBeCloseTo(0.025, 6)
  })
  it('move (>140 u/s) and air use base + slope*acc; 140 u/s or less counts as standing', () => {
    const g = newGun('m4a1')
    expect(currentSpread(M4, g, { speed2d: 140, onGround: true, ducked: false })).toBeCloseTo(
      0.006,
      6,
    )
    expect(currentSpread(M4, g, { speed2d: 141, onGround: true, ducked: false })).toBeCloseTo(
      0.035 + 0.07 * 0.3,
      6,
    )
    expect(currentSpread(M4, g, { speed2d: 0, onGround: false, ducked: false })).toBeCloseTo(
      0.035 + 0.4 * 0.3,
      6,
    )
    g.shots = 7 // acc reaches the 1.0 cap
    expect(currentSpread(M4, g, { speed2d: 200, onGround: true, ducked: false })).toBeCloseTo(
      0.105,
      6,
    )
    expect(currentSpread(M4, g, { speed2d: 200, onGround: false, ducked: false })).toBeCloseTo(
      0.435,
      6,
    )
  })
  it('the >140 threshold applies to the spread branch only: air beats move for spread', () => {
    const g = newGun('m4a1')
    expect(currentSpread(M4, g, { speed2d: 250, onGround: false, ducked: false })).toBeGreaterThan(
      currentSpread(M4, g, { speed2d: 250, onGround: true, ducked: false }),
    )
  })
})

describe('M4A1 punch (KickBack, standing set VERIFIED shots 1-6)', () => {
  it('stand set climbs and reaches the 3.5 cap exactly at shot 6', () => {
    const { punch } = spray(8)
    for (let n = 0; n < 5; n++) expect(punch[n]).toBeLessThan(3.5)
    expect(punch[5]).toBeCloseTo(3.5, 6)
    expect(punch[6]).toBeCloseTo(3.5, 6)
    // first shot adds exactly upBase 0.65 (no decay yet)
    expect(punch[0]).toBeCloseTo(0.65, 6)
  })
  it('lateral stays inside the 2.25 cap', () => {
    const { yaw } = spray(20)
    for (const y of yaw) expect(Math.abs(y)).toBeLessThanOrEqual(2.25 + 1e-9)
  })
  // The duck / move / air sets are [R] (source only): fake clients cannot duck on the reference rig.
  it('first-shot kick follows the branch order move(velocity>0) -> air -> duck -> stand [R sets]', () => {
    const first = (o: Partial<FireInput>) => {
      const g = newGun('m4a1')
      fire(g, 1000, o)
      return g.punchPitch
    }
    expect(first({})).toBeCloseTo(0.65, 6)
    expect(first({ ducked: true })).toBeCloseTo(0.6, 6)
    expect(first({ onGround: false })).toBeCloseTo(1.2, 6)
    expect(first({ speed2d: 1 })).toBeCloseTo(1.0, 6) // any velocity counts as moving here
    expect(first({ speed2d: 1, onGround: false })).toBeCloseTo(1.0, 6) // move wins over air
    expect(first({ speed2d: 1, ducked: true })).toBeCloseTo(1.0, 6)
  })
})

describe('M4A1 silencer toggle (SecondaryAttack, 2.0 s)', () => {
  it('toggles on, blocks fire for 200 ticks, then fires; toggling again is blocked until then', () => {
    const g = newGun('m4a1')
    secondaryAttack(g, 1000)
    expect(g.silenced).toBe(true)
    expect(fire(g, 1199)).toBeNull()
    secondaryAttack(g, 1100) // still inside the toggle
    expect(g.silenced).toBe(true)
    expect(fire(g, 1200)).not.toBeNull()
    secondaryAttack(g, 1300)
    expect(g.silenced).toBe(false)
  })
  it('cannot toggle while reloading', () => {
    const g = newGun('m4a1')
    g.reloadDoneTick = 5000
    secondaryAttack(g, 1000)
    expect(g.silenced).toBe(false)
  })
})
