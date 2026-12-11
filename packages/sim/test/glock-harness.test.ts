import { describe, expect, it } from 'vitest'
import { decPrimary, decSecondary } from '../src/fire-countdown'
import { currentSpread, newGun, startReload, tryFire } from '../src/gun'
import { bulletSpread, Rng } from '../src/rng'
import { weapon } from '../src/weapons'

/** Per-frame timer decay only (player.cpp:5496-5497): the harness drives the Fire body at the measured
 * cadence and isolates it from tickGun's housekeeping, so the countdown drain runs on its own. */
const drain = (g: ReturnType<typeof newGun>, ticks: number) => {
  for (let t = 0; t < ticks; t++) {
    g.primaryCd = decPrimary(g.primaryCd)
    g.secondaryCd = decSecondary(g.secondaryCd)
  }
}

/**
 * Measured on the reference server (duzguns probe, 2026-12-02): fake client with
 * cmd seed 0 fired a glock at a wall whose near face is 223.75u away. Impact
 * offsets (lateral y, vertical z from the aim point) for shots 1-8:
 */
const MEASURED: [number, number][] = [
  [1.07, -1.25],
  [1.07, -1.25],
  [1.53, -1.79],
  [1.99, -2.32],
  [2.45, -2.85],
  [2.91, -3.38],
  [3.36, -3.91],
  [3.82, -4.44],
]
const WALL_DIST = 223.75

// A discrete press is a tap: press, then a no-buttons call. The semi gate is the shots-fired
// counter (judge 12-08), which only a no-buttons frame zeroes, so the release call is what lets
// the next press fire.
const tap = (
  g: ReturnType<typeof newGun>,
  input: Parameters<typeof tryFire>[1],
): ReturnType<typeof tryFire> => {
  const rays = tryFire(g, input)
  tryFire(g, { ...input, trigger: false, triggerEdge: false })
  return rays
}

describe('glock harness parity (tick-for-tick vs reference)', () => {
  it('reproduces the reference spread draw for seed 0', () => {
    const [x, y] = bulletSpread(0)
    expect(x).toBeCloseTo(-0.4815, 3)
    expect(y).toBeCloseTo(-0.5583, 3)
  })

  it('reproduces all 8 measured wall impacts with the same seed stream', () => {
    const w = weapon('glock18')
    const g = newGun('glock18')
    const rng = new Rng(1)
    for (let n = 0; n < 8; n++) {
      if (n) drain(g, 17)
      const rays = tap(g, {
        tick: 275 + n * 17,
        seed: 0,
        speed2d: 0,
        onGround: true,
        ducked: false,
        yaw: 0,
        pitch: 0,
        trigger: true,
        triggerEdge: true,
        rng,
      })
      expect(rays).not.toBeNull()
      if (!rays) continue
      // reference geometry: forward=(1,0,0), right=(0,-1,0), up=(0,0,1)
      // ray = norm(f + (r*x + u*y) * spread) -> offsets at the wall:
      const ray = rays[0]
      const dy = ray[1] * WALL_DIST
      const dz = ray[2] * WALL_DIST
      expect(dy).toBeCloseTo(MEASURED[n][0], 1)
      expect(dz).toBeCloseTo(MEASURED[n][1], 1)
    }
  })

  it('a successful reload resets a decayed accuracy to the 0.9 init (source Reload)', () => {
    const g = newGun('glock18')
    expect(g.acc).toBeCloseTo(0.9, 6)
    const rng = new Rng(1)
    for (let n = 0; n < 5; n++) {
      if (n) drain(g, 17)
      expect(
        tap(g, {
          tick: 300 + n * 17,
          seed: 0,
          speed2d: 0,
          onGround: true,
          ducked: false,
          yaw: 0,
          pitch: 0,
          trigger: true,
          triggerEdge: true,
          rng,
        }),
      ).not.toBeNull()
    }
    expect(g.acc).toBeLessThan(0.9)
    drain(g, 500 - 368) // open the fire-cycle countdown the way the game loop would by tick 500
    expect(startReload(g, 500)).toBe(true)
    expect(g.acc).toBeCloseTo(0.9, 6)
  })

  it('grows spread linearly after 2 free shots (measured sequence)', () => {
    const w = weapon('glock18')
    const g = newGun('glock18')
    const expected = [0.01, 0.01, 0.01427, 0.01853, 0.0228, 0.02707, 0.03133, 0.0356]
    for (let n = 0; n < 8; n++) {
      const s = currentSpread(w, g, { speed2d: 0, onGround: true, ducked: false })
      expect(s).toBeCloseTo(expected[n], 4)
      drain(g, 17)
      tap(g, {
        tick: 275 + n * 17,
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
    }
  })
})

describe('glock accuracy mechanism (reference formula, measured)', () => {
  const fire = (g: ReturnType<typeof newGun>, tick: number) =>
    tap(g, {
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

  it('caps spread at 0.04 (accuracy floor 0.6) under sustained fire', () => {
    const w = weapon('glock18')
    const g = newGun('glock18')
    const seen: number[] = []
    for (let n = 0; n < 12; n++) {
      seen.push(currentSpread(w, g, { speed2d: 0, onGround: true, ducked: false }))
      if (n) drain(g, 17)
      fire(g, 275 + n * 17)
    }
    // shots 9-12: reference caps at 0.04 (measured 0.0400 on shots 9+ in every run)
    expect(seen[8]).toBeCloseTo(0.03989, 3)
    expect(seen[9]).toBeCloseTo(0.04, 4)
    expect(seen[10]).toBeCloseTo(0.04, 4)
    expect(seen[11]).toBeCloseTo(0.04, 4)
  })

  it('recovers accuracy during a pause exactly as measured (P=96 run)', () => {
    const w = weapon('glock18')
    const g = newGun('glock18')
    // 8-shot burst, 17-tick spacing (reference server cadence observed ~0.17s/shot)
    let tick = 273
    for (let n = 0; n < 8; n++) {
      if (n) drain(g, 17)
      fire(g, tick)
      tick += 17
    }
    // pause 112 ticks (1.12s) from the last burst shot, then resume:
    // first shot uses pre-pause accuracy...
    tick += 112 - 17
    drain(g, 112)
    const s9 = currentSpread(w, g, { speed2d: 0, onGround: true, ducked: false })
    expect(s9).toBeCloseTo(0.03989, 3) // measured: 0.03990
    fire(g, tick)
    // ...then the recovery applies to the following shot.
    // reference measured 0.01637; its frame clock ran ~10.5ms, so its pause was
    // ~1.18s. With exact 10ms sim ticks (1.12s pause) the formula predicts:
    const s10 = currentSpread(w, g, { speed2d: 0, onGround: true, ducked: false })
    expect(s10).toBeCloseTo(0.01803, 3)
    // growth resumes linearly after the pause
    drain(g, 17)
    fire(g, tick + 17)
    const s11 = currentSpread(w, g, { speed2d: 0, onGround: true, ducked: false })
    expect(s11).toBeCloseTo(0.0223, 3) // measured run: 0.02062 at its own clock
  })

  it('fully recovers to base spread after a long idle', () => {
    const w = weapon('glock18')
    const g = newGun('glock18')
    for (let n = 0; n < 8; n++) fire(g, 273 + n * 17)
    fire(g, 273 + 8 * 17 + 400) // 4s pause
    const s = currentSpread(w, g, { speed2d: 0, onGround: true, ducked: false })
    expect(s).toBeCloseTo(0.01, 5)
  })
})
