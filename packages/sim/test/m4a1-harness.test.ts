import { describe, expect, it } from 'vitest'
import { computeDamage } from '../src/damage'
import {
  currentSpread,
  deployGun,
  type FireInput,
  newGun,
  secondaryAttack,
  startReload,
  tickGun,
  toggleSilencer,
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
 * MEASURED per-shot series (m4pershot, 2026-12-03, spread read per shot): shot 1 fires at the
 *   deploy accuracy 0.2 exact; spaced shots 2-6 at 0.3 exact (the settle value, not the deploy
 *   value); move shot 1 = 0.035+0.07*0.2, silenced stand = 0.025*0.2, air = 0.035+0.4*0.2, all
 *   source-exact; acc capped 1.0 at shots 7-8.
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

/** One tick with the trigger UP, in the source's ItemPostFrame order (judge-confirmed 2026-12-08):
 * tickGun runs first and consumes the release edge (m_bDelayFire -> clamp 15 + stamp f32(time)+0.4f,
 * no step that frame), then tryFire records the button state. Call order matches game.ts PostThink. */
const release = (g: ReturnType<typeof newGun>, tick: number) => {
  tickGun(g, tick, undefined, false)
  return tryFire(g, {
    tick,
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
}

/** Continue an existing gun: hold the trigger from `start`, 1 tick at a time, for n shots. */
function sprayFrom(
  g: ReturnType<typeof newGun>,
  start: number,
  n: number,
  o: Partial<FireInput> = {},
) {
  const spreads: number[] = []
  const punch: number[] = []
  const yaw: number[] = []
  let shots = 0
  for (let t = start; shots < n; t++) {
    tickGun(g, t, undefined, true) // the trigger is down on these ticks, fired or not: no idle decay step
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
  it('emitted rays: deviation tracks the FIXES float ladder (0.2 deploy, 0.3+n^3/220, cap from shot 7)', () => {
    const g = newGun('m4a1')
    const dev: number[] = []
    for (let n = 0; n < 9; n++) {
      g.punchPitch = 0 // isolate the spread cone from view punch
      g.punchYaw = 0
      const rays = fire(g, 1000 + n * 9)
      const r = (rays as number[][])[0] as number[]
      dev.push(Math.hypot(r[1] as number, r[2] as number)) // forward = +x, so y/z are the deviation
    }
    // FIXES: float divisor 220.0f (weapons.h:1386) - shot n+1 fires at 0.3 + n^3/220 (unfloored),
    // capped at 1.0 from shot 7. Retail pinned 0.3 flat for shots 2-7.
    const ladder = (n: number) => Math.min(1, 0.3 + n ** 3 / 220)
    expect((dev[0] as number) / (dev[1] as number)).toBeCloseTo(0.2 / ladder(1), 3)
    for (let n = 2; n < 7; n++)
      expect((dev[n] as number) / (dev[1] as number)).toBeCloseTo(ladder(n) / ladder(1), 3)
    expect((dev[7] as number) / (dev[6] as number)).toBeCloseTo(1 / ladder(6), 3)
    expect(dev[8]).toBeCloseTo(dev[7] as number, 9)
  })
})

describe('M4A1 accuracy (stored value, post-increment integer counter)', () => {
  it('standing cone is 0.02*0.2 on shot 1 (deploy accuracy), then 0.02 x the float ladder, 0.02 from shot 7', () => {
    const { spreads } = spray(12)
    const ladder = (n: number) => Math.min(1, 0.3 + n ** 3 / 220) // FIXES float, weapons.h:1386
    expect(spreads[0]).toBeCloseTo(0.02 * 0.2, 6)
    for (let n = 1; n < 7; n++) expect(spreads[n]).toBeCloseTo(0.02 * ladder(n), 6)
    for (let n = 7; n < 12; n++) expect(spreads[n]).toBeCloseTo(0.02, 6)
  })
  it('a successful reload re-arms the 0.2 deploy accuracy and restarts the burst counter (source Reload)', () => {
    const g = newGun('m4a1')
    expect(fire(g, 1000)).not.toBeNull()
    expect(fire(g, 1009)).not.toBeNull()
    expect(currentSpread(M4, g, stand)).toBeCloseTo(0.02 * (0.3 + 8 / 220), 6) // 2 shots: 0.3 + 2^3/220
    expect(startReload(g, 1018)).toBe(true)
    // the reset lands at reload START (source Reload(): counter 0, accuracy to the deploy value)
    expect(g.shots).toBe(0)
    expect(currentSpread(M4, g, stand)).toBeCloseTo(0.02 * 0.2, 6)
    for (let t = 1019; t < 1330; t++) tickGun(g, t)
    // the counter restarted: a 7-shot burst after the reload never reaches the 1.0 cap
    const { spreads } = sprayFrom(g, 1330, 7)
    const ladder = (n: number) => Math.min(1, 0.3 + n ** 3 / 220)
    expect(spreads[0]).toBeCloseTo(0.02 * 0.2, 6)
    for (let n = 1; n < 7; n++) expect(spreads[n]).toBeCloseTo(0.02 * ladder(n), 6)
  })

  it('re-deploying (round restart on a settled gun) arms the 0.2 deploy accuracy again', () => {
    const g = newGun('m4a1')
    expect(fire(g, 1000)).not.toBeNull()
    for (let t = 1001; t < 1400; t++) tickGun(g, t) // button still held: no decay (FIXES gate)
    expect(currentSpread(M4, g, stand)).toBeCloseTo(0.02 * (0.3 + 1 / 220), 6)
    deployGun(g, 1400)
    expect(currentSpread(M4, g, stand)).toBeCloseTo(0.02 * 0.2, 6)
  })
  it('after a long spray and 1.5 s idle (with release) the counter decays to 0 and acc resets to base: the next shot fires 0.2, the one after 0.3 (FIXES)', () => {
    // Retail kept the stale 1.0 through the idle (rig 2026-12-03); the FIXES branch steps the
    // clamped-15 counter down one per 0.0225 s after the 0.4 s hold and resets m_flAccuracy to
    // GetBaseAccuracy at 0 (weapons.cpp:1120-1156). The binary is the oracle (1.142).
    const g = newGun('m4a1')
    sprayFrom(g, 1000, 30)
    release(g, g.lastShotTick + 1)
    const idleEnd = g.lastShotTick + 150 // 1.5 s idle
    for (let t = g.lastShotTick + 2; t <= idleEnd; t++) tickGun(g, t)
    expect(g.shots).toBe(0)
    expect(g.acc).toBe(0.2)
    g.ammo = 30
    const after = sprayFrom(g, idleEnd + 1, 2)
    expect(after.spreads[0]).toBeCloseTo(0.004, 6) // 0.2 x 0.02 cone k
    expect(after.spreads[1]).toBeCloseTo(0.02 * (0.3 + 1 / 220), 6) // float ladder n=1
  })

  it('stays at the float ladder value while the button is held (no decay gate, FIXES)', () => {
    const g = newGun('m4a1')
    expect(fire(g, 1000)).not.toBeNull()
    for (let t = 1001; t < 1400; t++) tickGun(g, t) // held: the FIXES gate blocks decay entirely
    expect(currentSpread(M4, g, stand)).toBeCloseTo(0.02 * (0.3 + 1 / 220), 6)
  })
  it('measured deviations sit inside the cones and keep the 1.0/ladder(1) ratio', () => {
    const { spreads } = spray(10)
    expect(0.02 * (0.3 + 1 / 220) * 0.738).toBeLessThanOrEqual(spreads[1] as number)
    expect(0.01476).toBeLessThanOrEqual(spreads[7] as number)
    expect((spreads[7] as number) / (spreads[1] as number)).toBeCloseTo(1 / (0.3 + 1 / 220), 6)
  })
  it('silenced standing is LESS accurate: 0.025*acc', () => {
    const { spreads } = spray(9, {}, true)
    expect(spreads[0]).toBeCloseTo(0.025 * 0.2, 6) // shot 1 fires at the deploy accuracy
    expect(spreads[1]).toBeCloseTo(0.025 * (0.3 + 1 / 220), 6)
    expect(spreads[8]).toBeCloseTo(0.025, 6)
  })
  it('move (>140 u/s) and air use base + slope*acc; 140 u/s or less counts as standing', () => {
    const g = newGun('m4a1')
    expect(currentSpread(M4, g, { speed2d: 140, onGround: true, ducked: false })).toBeCloseTo(
      0.02 * 0.2,
      6,
    )
    expect(currentSpread(M4, g, { speed2d: 141, onGround: true, ducked: false })).toBeCloseTo(
      0.035 + 0.07 * 0.2,
      6,
    )
    expect(currentSpread(M4, g, { speed2d: 0, onGround: false, ducked: false })).toBeCloseTo(
      0.035 + 0.4 * 0.2,
      6,
    )
    g.acc = 1 // the stored accuracy at the cap (the shot counter alone no longer sets it)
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
  it('air clamps: x 5.5 by shot 5, y 3.5 by shot 6; on landing a past-bound punch gets no kick until decay brings it under the stand max', () => {
    const g = newGun('m4a1')
    let t = 1000
    let n = 0
    for (; n < 8; t++) {
      tickGun(g, t)
      if (fire(g, t, { onGround: false, rng: noFlip })) n++
    }
    expect(g.punchPitch).toBeCloseTo(5.5, 6)
    expect(Math.abs(g.punchYaw)).toBeCloseTo(3.5, 6)
    // ADD (weapons.cpp:745-753): already past the stand max -> no kick; the value is left, not clamped back.
    let preFire = 0
    let delta = 0
    for (; ; t++) {
      tickGun(g, t)
      preFire = g.punchPitch
      if (fire(g, t, { rng: noFlip })) {
        delta = g.punchPitch - preFire
        break
      }
    }
    expect(delta).toBeCloseTo(0, 9)
    expect(g.punchPitch).toBeGreaterThan(3.5) // still past the stand max after one tick of decay
    // Once decay brings it under 3.5, kicks resume and clamp at the stand max.
    for (; ; t++) {
      tickGun(g, t)
      preFire = g.punchPitch
      if (fire(g, t, { rng: noFlip }) && preFire < 3.5) break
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

describe('r3 review: reload gating, release clamp, counter rounding (source)', () => {
  it('a manual reload is refused inside the fire cycle (source: the reload branch sits behind the attack cycle)', () => {
    const g = newGun('m4a1')
    expect(fire(g, 1000)).not.toBeNull() // nextFireTick 1009 (9-tick cycle)
    expect(startReload(g, 1005)).toBe(false) // mid-cycle: no free accuracy re-arm
    expect(g.acc).not.toBe(0.2)
    expect(startReload(g, 1009)).toBe(true)
  })

  it('a manual reload is refused during the 2 s silencer toggle lock', () => {
    const g = newGun('m4a1')
    expect(fire(g, 1000)).not.toBeNull()
    expect(toggleSilencer(g, 1009)).toBe(true) // locks firing until 1209
    expect(startReload(g, 1100)).toBe(false)
    expect(startReload(g, 1209)).toBe(true)
  })

  it('trigger release clamps the shots counter to 15 (source): a 30-shot spray and a 0.75 s pause fires 1.0, 0.3, 0.3', () => {
    // The pause is NOT enough to drain the clamped 15: the FIXES deadline is f32(time + 0.4) on the release edge
    // and re-anchors CURRENT time + 0.0225 per step (weapons.cpp:1114-1156), landing every third 0.01 s tick.
    // Expectations are derived from the float32 model (judge ruling 2026-12-07: the earlier 13-steps count was
    // tied to the fitted integer anchor and carries no weight): 12 steps land in the 0.75 s window here, and the
    // stale 1.0 still fires first.
    const g = newGun('m4a1')
    const last = sprayFrom(g, 1000, 30).g.lastShotTick
    release(g, last + 1)
    expect(g.shots).toBeLessThanOrEqual(15)
    for (let t = last + 2; t <= last + 76; t++) tickGun(g, t) // 0.75 s pause
    expect(g.shots).toBe(3) // 12 steps landed
    g.ammo = 30 // test convenience: mag refilled; the pin is the counter/accuracy path
    const after = sprayFrom(g, last + 77, 3)
    expect(after.spreads[0]).toBeCloseTo(0.02, 6) // the stale 1.0 fires first
    // The first shot increments the decayed counter 3 -> 4 and the acc recomputes from the
    // post-increment counter (float ladder, weapons.h:1386).
    expect(after.spreads[1]).toBeCloseTo(0.02 * (0.3 + 64 / 220), 6)
    expect(after.spreads[2]).toBeCloseTo(0.02 * (0.3 + 125 / 220), 6)
  })

  it('kickBack reads the same integer counter as the accuracy update (FIXES integer decay)', () => {
    // The fractional-counter pin (decay into (2, 2.2], ceil vs round) is a retail artifact: the
    // FIXES counter is an integer stepped after release (weapons.cpp:1120-1156). Decay 3 -> 2,
    // then the next shot's post-increment counter 3 drives kick 0.65 + 0.25 x 3.
    const g = newGun('m4a1')
    const last = sprayFrom(g, 1000, 3).g.lastShotTick // shots 3, acc 0.3
    release(g, last + 1)
    let t = last + 2
    while (g.shots > 2) tickGun(g, t++) // integer step 3 -> 2 at the 0.4 s hold boundary
    expect(g.shots).toBe(2)
    g.punchPitch = 0
    g.punchYaw = 0
    expect(fire(g, t + 1)).not.toBeNull()
    expect(g.punchPitch).toBeCloseTo(0.65 + 0.25 * 3, 6)
  })

  it('deploy zeroes the shot counter for the cubic family (source Deploy)', () => {
    const g = newGun('m4a1')
    sprayFrom(g, 1000, 3)
    deployGun(g, 2000)
    expect(g.shots).toBe(0)
    expect(g.acc).toBe(0.2)
  })
})
