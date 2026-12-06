import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  crosshairScaleBase,
  newXhairState,
  xhairStep,
  type XhairFrame,
  type XhairOut,
} from '../src/crosshair'

// Row E6 (docs/fidelity-coverage.md List 4): the crosshair gap curve, ported from the legacy
// reference path [R cs16-client, cl_dll/ammo.cpp DrawCrosshair (legacy FillRGBA path),
// GetWeaponAccuracyFlags, Distances table, iWeaponSpeed switch; retail client.dll may
// differ, retail match [U]]. Every expected value below is recomputed from that source, not
// fitted to the implementation. The curve does NOT track the sim's true cone: it is the
// reference's independent HUD approximation (base + per-shot increments, stance multipliers,
// per-redraw recovery), driven by g_iShotsFired, which the source increments in each weapon's
// fire-event handler under EV_IsLocal (event_usp.cpp:59, event_m4a1.cpp:59...): the kick lands
// at the PREDICTED fire, and the server echo (FEV_NOTHOST) never counts again.
//
// Integer semantics are load-bearing (review #491): iDistance is an int and every stance step
// is a compound assign, truncating after EACH step (silenced USP standing: 8 -> 12 -> 16, not
// 16.8); iLength is an int at the 640 base, truncating before width scaling; the on-screen
// coordinates truncate at the FillRGBA call. m_flCrosshairDistance itself is a float (the
// 0.013 recovery needs it), pinned here via the state, not the truncated gap.
//
// Mutations this file is known to go red under (demonstrated locally, not committed):
//  - M4A1 spec duck: true: 'M4A1 ducking does NOT shrink' dies (4 -> 2).
//  - recovery constant 0.013 -> 0.02: 'recovery runs per redraw' dies on the frame-2 value.
//  - shot increment applied per shot instead of per redraw: 'one increment per redraw' dies.
//  - Math.trunc dropped from the stance steps: the silenced/burst int pins die (16.8 vs 16).

const W = 640 // reference resolution width: px values are unscaled at 640

const stance = (over: Partial<XhairFrame> = {}): XhairFrame => ({
  ducked: false,
  onGround: true,
  speed: 0,
  silenced: false,
  burst: false,
  shots: 0,
  ...over,
})

function must<T>(v: T | null): T {
  if (v === null) throw new Error('no crosshair output')
  return v
}

function gapAfter(weapon: string, f: Partial<XhairFrame>, frames = 1): number {
  const st = newXhairState()
  let out = 0
  for (let i = 0; i < frames; i++) {
    out = must(xhairStep(st, weapon, stance(f), W)).gapPx
  }
  return out
}

/** The float state floor: pins the int-per-step semantics that the truncated gapPx hides
 *  (a dropped Math.trunc leaves the floor at 16.8/5.6/8.4/22.4 - visible only here). */
function distAfter(weapon: string, f: Partial<XhairFrame>): number {
  const st = newXhairState()
  must(xhairStep(st, weapon, stance(f), W))
  return st.dist
}

describe('legacy stance bases (Distances + GetWeaponAccuracyFlags + speed switch)', () => {
  it('M4A1: base 4 standing; ducking does NOT shrink (no ACCURACY_DUCK); 140+ u/s runs 1.5x; air 2x; silenced 1.4x', () => {
    expect(gapAfter('m4a1', {})).toBe(4)
    expect(gapAfter('m4a1', { ducked: true })).toBe(4)
    expect(gapAfter('m4a1', { speed: 139 })).toBe(4)
    expect(gapAfter('m4a1', { speed: 140 })).toBe(6)
    expect(gapAfter('m4a1', { onGround: false })).toBe(8)
    expect(gapAfter('m4a1', { silenced: true })).toBe(5) // int: trunc(4 * 1.4), not 5.6
    expect(gapAfter('m4a1', { speed: 140, silenced: true })).toBe(8) // trunc(6 * 1.4) = 8, not 8.4
    expect(distAfter('m4a1', { silenced: true })).toBe(5)
    expect(distAfter('m4a1', { speed: 140, silenced: true })).toBe(8)
  })
  it('USP: base 8; standing already 1.5x (source iWeaponSpeed 0 for pistols); duck 0.5x; air 2x; silenced 1.4x, int per step', () => {
    expect(gapAfter('usp', {})).toBe(12) // 8 * 1.5, the standing-pistol quirk
    expect(gapAfter('usp', { ducked: true })).toBe(4)
    expect(gapAfter('usp', { onGround: false })).toBe(16)
    expect(gapAfter('usp', { silenced: true })).toBe(16) // 8 -> 12 -> trunc(16.8) = 16
    expect(gapAfter('usp', { ducked: true, silenced: true })).toBe(5) // 4 -> trunc(5.6) = 5
    expect(gapAfter('usp', { onGround: false, silenced: true })).toBe(22) // 16 -> trunc(22.4)
    expect(distAfter('usp', { silenced: true })).toBe(16)
    expect(distAfter('usp', { ducked: true, silenced: true })).toBe(5)
    expect(distAfter('usp', { onGround: false, silenced: true })).toBe(22)
  })
  it('glock: base 8, duck 0.5x; burst mode adds 1.4x (int: 12 -> 16, not 16.8)', () => {
    expect(gapAfter('glock', {})).toBe(12)
    expect(gapAfter('glock', { ducked: true })).toBe(4)
    expect(gapAfter('glock', { burst: true })).toBe(16)
    expect(distAfter('glock', { burst: true })).toBe(16)
  })
  it('knife: base 7, no stance multipliers (ACCURACY_NONE)', () => {
    expect(gapAfter('knife', {})).toBe(7)
    expect(gapAfter('knife', { ducked: true, onGround: false, speed: 250 })).toBe(7)
  })
})

describe('legacy accumulator (ammo.cpp:1674-1703)', () => {
  it('a played shot adds the delta once per REDRAW, capped at 15; recovery is dist*0.013+0.1 per frame', () => {
    const st = newXhairState()
    // M4A1 standing: base 4. Three shots on three consecutive redraws. st.dist is the float;
    // gapPx truncates at the draw, so the exact curve is pinned on the state.
    expect(must(xhairStep(st, 'm4a1', stance({ shots: 1 }), W)).gapPx).toBe(4) // 0+3 -> floor 4
    expect(must(xhairStep(st, 'm4a1', stance({ shots: 2 }), W)).gapPx).toBe(7) // 4+3
    expect(must(xhairStep(st, 'm4a1', stance({ shots: 3 }), W)).gapPx).toBe(10)
    // Recovery: 10 - (10*0.013 + 0.1) = 9.77
    xhairStep(st, 'm4a1', stance({ shots: 3 }), W)
    expect(st.dist).toBeCloseTo(9.77, 10)
    // then 9.77 - (9.77*0.013 + 0.1) = 9.54299
    xhairStep(st, 'm4a1', stance({ shots: 3 }), W)
    expect(st.dist).toBeCloseTo(9.54299, 8)
    // recovery never goes below the stance base
    for (let i = 0; i < 60; i++) xhairStep(st, 'm4a1', stance({ shots: 3 }), W)
    expect(st.dist).toBeCloseTo(4, 10)
  })
  it('one increment per redraw even when several shots landed between redraws', () => {
    const st = newXhairState()
    xhairStep(st, 'm4a1', stance({ shots: 0 }), W)
    expect(must(xhairStep(st, 'm4a1', stance({ shots: 5 }), W)).gapPx).toBe(7) // 4+3, once
    expect(st.lastShots).toBe(5)
  })
  it('the g_iShotsFired counter wraps > 600 to 1 at the redraw (ammo.cpp:1685)', () => {
    const st = newXhairState()
    xhairStep(st, 'm4a1', stance({ shots: 0 }), W)
    xhairStep(st, 'm4a1', stance({ shots: 601 }), W)
    expect(st.lastShots).toBe(1)
  })
  it('the accumulator caps at 15 while the airborne base (16 for USP) can sit above it', () => {
    const st = newXhairState()
    for (let s = 1; s <= 10; s++) xhairStep(st, 'm4a1', stance({ shots: s }), W)
    expect(must(xhairStep(st, 'm4a1', stance({ shots: 11 }), W)).gapPx).toBe(15)
    const air = newXhairState()
    expect(must(xhairStep(air, 'usp', stance({ onGround: false, shots: 0 }), W)).gapPx).toBe(16)
  })
  it('alpha: starts at 200 (ammo.cpp:294), -40 per shot (min 120), +2 per recovery frame, cap 255', () => {
    const st = newXhairState()
    expect(must(xhairStep(st, 'm4a1', stance({ shots: 0 }), W)).alpha).toBeCloseTo(202 / 255, 10)
    expect(must(xhairStep(st, 'm4a1', stance({ shots: 1 }), W)).alpha).toBeCloseTo(162 / 255, 10)
    xhairStep(st, 'm4a1', stance({ shots: 2 }), W) // 122
    expect(must(xhairStep(st, 'm4a1', stance({ shots: 3 }), W)).alpha).toBeCloseTo(120 / 255, 10)
    expect(must(xhairStep(st, 'm4a1', stance({ shots: 4 }), W)).alpha).toBeCloseTo(120 / 255, 10)
    expect(must(xhairStep(st, 'm4a1', stance({ shots: 4 }), W)).alpha).toBeCloseTo(122 / 255, 10)
  })
  it('arm length: iLength is int trunc((dist - base) * 0.5 + 5), then truncating width scaling', () => {
    const st = newXhairState()
    xhairStep(st, 'm4a1', stance({ shots: 1 }), W)
    const o: XhairOut = must(xhairStep(st, 'm4a1', stance({ shots: 2 }), 1280))
    expect(o.gapPx).toBe(14) // trunc(1280 * 7 / 640)
    expect(o.lenPx).toBe(12) // trunc(1280 * trunc(6.5) / 640) = trunc(1280 * 6 / 640)
  })
  it('scale base (cl_crosshair_size auto, ammo.cpp:1768-1776): 640 at >= 1024, 800 at 641-1023, unscaled at <= 640', () => {
    expect(crosshairScaleBase(1920)).toBe(640)
    expect(crosshairScaleBase(1024)).toBe(640)
    expect(crosshairScaleBase(1023)).toBe(800)
    expect(crosshairScaleBase(641)).toBe(800)
    expect(crosshairScaleBase(640)).toBe(640) // replica choice: the source's -1 init is unexercised
    // At width 800 the base is 800: a standing USP gap stays 12 (unscaled), not 15.
    const st = newXhairState()
    expect(must(xhairStep(st, 'usp', stance({}), 800)).gapPx).toBe(12)
    // At 1024 the base is 640: trunc(1024 * 12 / 640) = 19.
    const st2 = newXhairState()
    expect(must(xhairStep(st2, 'usp', stance({}), 1024)).gapPx).toBe(19)
  })
})

describe('main.ts wiring (source-text pins)', () => {
  const src = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8')
  it('counts PLAYED own shots in the FireFeedback viewFire sink (predicted fire, never the echo)', () => {
    expect(src).toMatch(/viewFire:[\s\S]{0,400}?xhairShots\+\+/)
    // No increment in the server-event handler's own-shot branch (the echo is FEV_NOTHOST).
    const ownShot = src.slice(
      src.indexOf('if (e.id === myId)'),
      src.indexOf('function handleEvent') + 4000,
    )
    expect(ownShot.slice(0, 400)).not.toMatch(/xhairShots\+\+/)
  })
  it('never resets the counter on weapon switch (the source resets nothing)', () => {
    // The only zero assignment is the declaration; nothing resets it on a weapon switch.
    expect(src.match(/xhairShots = 0/g)).toHaveLength(1)
    expect(src).not.toMatch(/xhairWeapon/)
  })
  it('steps the accumulator once per rendered frame from the snapshot stance, 3D speed', () => {
    expect(src).toMatch(/xhairStep\(\s*xhair,/)
    expect(src).toMatch(/silenced: me\.silenced,[\s\S]{0,80}?burst: me\.burst,/)
    expect(src).toMatch(
      /Math\.hypot\(predSt\.pred\.vel\[0\], predSt\.pred\.vel\[1\], predSt\.pred\.vel\[2\]\)/,
    )
    expect(src).toMatch(/xhairShots > 600/)
  })
  it('draws 1 px arms (FillRGBA width 1, ammo.cpp:1716-1729)', () => {
    expect(src).toMatch(/const ARM_W = 1\b/)
  })
})
