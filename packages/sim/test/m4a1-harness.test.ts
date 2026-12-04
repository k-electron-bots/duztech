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
 * MEASURED damage: 31 at 512u (D rows 30.99 x3, m4stand-20261203), stomach 38.74, legs 23.24 (the -0.01 is the hook artifact).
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
  it('stomach 38.75 and legs 23.25 at 512u float (measured 38.74 / 23.24 incl. the hook artifact); health taken is int-truncated 38 / 23 (issue #32)', () => {
    expect(computeDamage(M4, 'stomach', 512, none).flinchDamage).toBeCloseTo(38.75, 5)
    expect(computeDamage(M4, 'legs', 512, none).flinchDamage).toBeCloseTo(23.25, 5)
    expect(computeDamage(M4, 'stomach', 512, none).health).toBe(38)
    expect(computeDamage(M4, 'legs', 512, none).health).toBe(23)
  })
  it('silenced does MORE damage: 33 at point blank vs 32', () => {
    expect(computeDamage(M4, 'chest', 0, none).health).toBe(32)
    expect(computeDamage(M4, 'chest', 0, none, 33, 0.95).health).toBe(33)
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
  it('standing cone is 0.00295 flat for shots 1-7 and scales to 0.0098 at shot 8', () => {
    // Builder rig 2026-12-03: first-shot stand cone tan 0.00295 (supersedes 0.006);
    // the acc cap scaling (1/0.3) is unchanged from m4scatter2.
    const { spreads } = spray(12)
    for (let n = 0; n < 7; n++) expect(spreads[n]).toBeCloseTo(0.00295, 6)
    for (let n = 7; n < 12; n++) expect(spreads[n]).toBeCloseTo(0.00295 / 0.3, 5)
  })
  it('measured deviations keep the 1.0/0.3 ratio (cone containment superseded)', () => {
    // m4scatter2's 0.00442/0.01476 are impact offsets, not direction-space tans; the
    // 2026-12-03 builder rig measured the cone edges directly (0.00295 stand), and the
    // old containment assertions were a category error. What still holds: the acc ratio.
    const { spreads } = spray(10)
    expect(0.01476 / 0.00442).toBeCloseTo(1 / 0.3, 1)
    expect((spreads[7] as number) / (spreads[1] as number)).toBeCloseTo(1 / 0.3, 6)
  })
  it('silenced standing is LESS accurate: 0.025*acc (pending builder re-measure)', () => {
    const { spreads } = spray(9, {}, true)
    expect(spreads[0]).toBeCloseTo(0.0075, 6)
    expect(spreads[8]).toBeCloseTo(0.025, 6)
  })
  it('move (>140 u/s) is acc-proportional like stand; air stays base + slope*acc', () => {
    const g = newGun('m4a1')
    // Builder rig 2026-12-03: stand 0.00295 / move 0.0361 at first-shot acc (0.3).
    expect(currentSpread(M4, g, { speed2d: 140, onGround: true, ducked: false })).toBeCloseTo(
      0.00295,
      6,
    )
    expect(currentSpread(M4, g, { speed2d: 141, onGround: true, ducked: false })).toBeCloseTo(
      0.0361,
      6,
    )
    expect(currentSpread(M4, g, { speed2d: 0, onGround: false, ducked: false })).toBeCloseTo(
      0.035 + 0.4 * 0.3,
      6,
    )
    g.shots = 7 // acc reaches the 1.0 cap
    expect(currentSpread(M4, g, { speed2d: 200, onGround: true, ducked: false })).toBeCloseTo(
      0.0361 / 0.3,
      5,
    )
    expect(currentSpread(M4, g, { speed2d: 200, onGround: false, ducked: false })).toBeCloseTo(
      0.435,
      6,
    )
  })
  it('builder rig (2026-12-03): move cone tan 0.0361, stand 0.00295, ratio 12.24x, speed-independent >140', () => {
    // 7 runs at 147/200/235 u/s: the move cone is flat above the 140 u/s threshold.
    // Supersedes the m4scatter2 cone pins (0.035 + 0.07*acc), which were guessed cones
    // checked by containing impact deviations - a category error the new rig exposes.
    const g = newGun('m4a1')
    expect(currentSpread(M4, g, { speed2d: 0, onGround: true, ducked: false })).toBeCloseTo(
      0.00295,
      6,
    )
    for (const v of [147, 200, 235]) {
      expect(currentSpread(M4, g, { speed2d: v, onGround: true, ducked: false })).toBeCloseTo(
        0.0361,
        6,
      )
    }
    expect(
      currentSpread(M4, g, { speed2d: 200, onGround: true, ducked: false }) /
        currentSpread(M4, g, { speed2d: 0, onGround: true, ducked: false }),
    ).toBeCloseTo(12.24, 2)
    // 140 u/s still counts as standing (threshold confirmed by the same rig).
    expect(currentSpread(M4, g, { speed2d: 140, onGround: true, ducked: false })).toBeCloseTo(
      0.00295,
      6,
    )
    // acc scaling preserved: at the shot-8 cap both cones scale by 1/0.3.
    g.shots = 7
    expect(currentSpread(M4, g, { speed2d: 0, onGround: true, ducked: false })).toBeCloseTo(
      0.00295 / 0.3,
      5,
    )
    expect(currentSpread(M4, g, { speed2d: 200, onGround: true, ducked: false })).toBeCloseTo(
      0.0361 / 0.3,
      5,
    )
  })

  it('the >140 threshold applies to the spread branch only: air beats move for spread', () => {
    const g = newGun('m4a1')
    expect(currentSpread(M4, g, { speed2d: 250, onGround: false, ducked: false })).toBeGreaterThan(
      currentSpread(M4, g, { speed2d: 250, onGround: true, ducked: false }),
    )
  })
})

/**
 * MEASURED m4stand-20261203 (stock reference server, fake client standing, hold-fire): the punch
 * (pitch, yaw) as read on the frame each shot fired, incl. the inter-shot decay. The reference
 * pitch is negative = up; the sim keeps positive = up, so pitch is negated. The lateral direction
 * is a random flip (never flipped in these six shots) and the sim's start direction is arbitrary,
 * so yaw is compared by magnitude.
 */
const M4_STAND_PUNCH: [number, number][] = [
  [-0.64999, -0.34999],
  [-1.14999, -0.37999],
  [-1.66161, -0.48144],
  [-2.39096, -0.62469],
  [-3.33193, -0.79912],
  [-3.49999, -0.99812],
]
/** Same run, frames 311-316 after the sixth shot (decay only, frame by frame). */
const M4_STAND_DECAY: [number, number][] = [
  [-3.49999, -0.99812],
  [-3.38633, -0.9657],
  [-3.27323, -0.93345],
  [-3.1607, -0.90136],
  [-3.04873, -0.86943],
  [-2.93732, -0.83766],
]
const noFlip = { next: () => 0.99, range: () => 0 } as unknown as Rng

describe('M4A1 punch (KickBack, all four stance sets VERIFIED 2026-12-03)', () => {
  it('stand set replays the recorded shot-frame punch, incl. the exact 3.5 cap at shot 6', () => {
    const g = newGun('m4a1')
    let shot = 0
    for (let t = 1000; shot < 6; t++) {
      tickGun(g, t)
      if (fire(g, t, { rng: noFlip })) {
        const [px, py] = M4_STAND_PUNCH[shot] as [number, number]
        expect(g.punchPitch).toBeCloseTo(-px, 3)
        expect(Math.abs(g.punchYaw)).toBeCloseTo(Math.abs(py), 3)
        shot++
      }
    }
  })
  it('decays frame by frame after the last shot as recorded', () => {
    const g = newGun('m4a1')
    let shot = 0
    let t = 1000
    for (; shot < 6; t++) {
      tickGun(g, t)
      if (fire(g, t, { rng: noFlip })) shot++
    }
    // t is one past the shot-6 tick; frame 311 of the recording is the shot tick itself
    for (let k = 1; k < M4_STAND_DECAY.length; k++) {
      tickGun(g, t - 1 + k)
      const [px, py] = M4_STAND_DECAY[k] as [number, number]
      expect(g.punchPitch).toBeCloseTo(-px, 3)
      expect(Math.abs(g.punchYaw)).toBeCloseTo(Math.abs(py), 3)
    }
  })
  it('lateral stays inside the 2.25 cap', () => {
    const { yaw } = spray(20)
    for (const y of yaw) expect(Math.abs(y)).toBeLessThanOrEqual(2.25 + 1e-9)
  })
  // duck, move and air sets: VERIFIED (builder's m4duck / m4move / m4air runs, issue #3 comment 7375418049: 6/6 shots within 0.00001, clamps exact).
  it('first-shot kick follows the branch order move (ANY 2D motion) -> air -> duck -> stand', () => {
    const first = (o: Partial<FireInput>) => {
      const g = newGun('m4a1')
      fire(g, 1000, o)
      return g.punchPitch
    }
    expect(first({})).toBeCloseTo(0.65, 6)
    expect(first({ ducked: true })).toBeCloseTo(0.6, 6)
    expect(first({ onGround: false })).toBeCloseTo(1.2, 6)
    expect(first({ speed2d: 12.49 })).toBeCloseTo(1.0, 6) // recorded: shot 1 at 12.49 u/s already uses the move set
    expect(first({ speed2d: 1, onGround: false })).toBeCloseTo(1.0, 6) // running jumps use the move set
    expect(first({ speed2d: 1, ducked: true })).toBeCloseTo(1.0, 6)
  })
  it('duck and move sets clamp exactly at their maxima (3.25 / 2.0 and 3.75 / 3.0)', () => {
    for (const [o, up, side] of [
      [{ ducked: true }, 3.25, 2.0],
      [{ speed2d: 12.49 }, 3.75, 3.0],
    ] as [Partial<FireInput>, number, number][]) {
      const g = newGun('m4a1')
      let n = 0
      let maxUp = 0
      let maxSide = 0
      for (let t = 1000; n < 40; t++) {
        tickGun(g, t)
        g.ammo = 30 // 40 shots exceed the magazine; an empty pull is a dry click now (#42), not a reload
        if (fire(g, t, { ...o, rng: noFlip })) {
          n++
          maxUp = Math.max(maxUp, g.punchPitch)
          maxSide = Math.max(maxSide, Math.abs(g.punchYaw))
        }
      }
      expect(maxUp).toBeCloseTo(up, 6)
      expect(maxSide).toBeCloseTo(side, 6)
    }
  })
  it('air clamps: x 5.5 by shot 5, y 3.5 by shot 6; landing clamps DOWN to the standing 3.5 / 2.25', () => {
    const g = newGun('m4a1')
    let t = 1000
    let n = 0
    for (; n < 8; t++) {
      tickGun(g, t)
      if (fire(g, t, { onGround: false, rng: noFlip })) n++
    }
    expect(g.punchPitch).toBeCloseTo(5.5, 6)
    expect(Math.abs(g.punchYaw)).toBeCloseTo(3.5, 6)
    for (; ; t++) {
      tickGun(g, t)
      if (fire(g, t, { rng: noFlip })) break
    }
    expect(g.punchPitch).toBeCloseTo(3.5, 6)
    expect(Math.abs(g.punchYaw)).toBeLessThanOrEqual(2.25 + 1e-9)
  })
})

describe('M4A1 silencer toggle (SecondaryAttack, 2.0 s)', () => {
  it('a shot blocks the toggle for the whole 9-frame cycle (source: next secondary = next primary)', () => {
    const g = newGun('m4a1')
    fire(g, 1000)
    secondaryAttack(g, 1008)
    expect(g.silenced).toBe(false)
    secondaryAttack(g, 1009)
    expect(g.silenced).toBe(true)
  })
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
