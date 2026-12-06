import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { newXhairState, xhairStep, type XhairFrame } from '../src/crosshair'

// Row E6 (docs/fidelity-coverage.md List 4): the crosshair gap curve, ported from the legacy
// reference path [R cs16-client, cl_dll/ammo.cpp DrawCrosshair (legacy FillRGBA path),
// GetWeaponAccuracyFlags, Distances table, iWeaponSpeed switch; retail client.dll may
// differ, retail match [U]]. Every expected value below is recomputed from that source, not
// fitted to the implementation. The curve does NOT track the sim's true cone: it is the
// reference's independent HUD approximation (base + per-shot increments, stance multipliers,
// per-redraw recovery), driven by the CONFIRMED shot count, so the kick lands at snapshot
// arrival as in the reference (g_iShotsFired rides the server weapon message).
//
// Mutations this file is known to go red under (demonstrated locally, not committed):
//  - M4A1 spec duck: true: 'M4A1 ducking does NOT shrink' dies (4 -> 2).
//  - recovery constant 0.013 -> 0.02: 'recovery runs per redraw' dies on the frame-2 value.
//  - shot increment applied per shot instead of per redraw: 'one increment per redraw' dies.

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

function gapAfter(weapon: string, f: Partial<XhairFrame>, frames = 1): number {
  const st = newXhairState()
  let out = 0
  for (let i = 0; i < frames; i++) {
    const o = xhairStep(st, weapon, stance(f), W)
    if (!o) throw new Error(`no crosshair for ${weapon}`)
    out = o.gapPx
  }
  return out
}

describe('legacy stance bases (Distances + GetWeaponAccuracyFlags + speed switch)', () => {
  it('M4A1: base 4 standing; ducking does NOT shrink (no ACCURACY_DUCK); 140+ u/s runs 1.5x; air 2x; silenced 1.4x', () => {
    expect(gapAfter('m4a1', {})).toBeCloseTo(4, 8)
    expect(gapAfter('m4a1', { ducked: true })).toBeCloseTo(4, 8)
    expect(gapAfter('m4a1', { speed: 139 })).toBeCloseTo(4, 8)
    expect(gapAfter('m4a1', { speed: 140 })).toBeCloseTo(6, 8)
    expect(gapAfter('m4a1', { onGround: false })).toBeCloseTo(8, 8)
    expect(gapAfter('m4a1', { silenced: true })).toBeCloseTo(5.6, 8)
  })
  it('USP: base 8; standing already 1.5x (source iWeaponSpeed 0 for pistols); duck 0.5x; air 2x; silenced 1.4x', () => {
    expect(gapAfter('usp', {})).toBeCloseTo(12, 8) // 8 * 1.5, the standing-pistol quirk
    expect(gapAfter('usp', { ducked: true })).toBeCloseTo(4, 8)
    expect(gapAfter('usp', { onGround: false })).toBeCloseTo(16, 8)
    expect(gapAfter('usp', { silenced: true })).toBeCloseTo(16.8, 8) // 8 * 1.5 * 1.4
    expect(gapAfter('usp', { ducked: true, silenced: true })).toBeCloseTo(5.6, 8)
  })
  it('glock: base 8, duck 0.5x; burst mode adds 1.4x', () => {
    expect(gapAfter('glock', {})).toBeCloseTo(12, 8)
    expect(gapAfter('glock', { ducked: true })).toBeCloseTo(4, 8)
    expect(gapAfter('glock', { burst: true })).toBeCloseTo(16.8, 8)
  })
  it('knife: base 7, no stance multipliers (ACCURACY_NONE)', () => {
    expect(gapAfter('knife', {})).toBeCloseTo(7, 8)
    expect(gapAfter('knife', { ducked: true, onGround: false, speed: 250 })).toBeCloseTo(7, 8)
  })
})

describe('legacy accumulator (ammo.cpp:1674-1697)', () => {
  it('a confirmed shot adds the delta once per REDRAW, capped at 15; recovery is dist*0.013+0.1 per frame', () => {
    const st = newXhairState()
    // M4A1 standing: base 4. Three shots on three consecutive redraws.
    expect(xhairStep(st, 'm4a1', stance({ shots: 1 }), W)!.gapPx).toBeCloseTo(4, 8) // 0+3 -> floor 4
    expect(xhairStep(st, 'm4a1', stance({ shots: 2 }), W)!.gapPx).toBeCloseTo(7, 8) // 4+3
    expect(xhairStep(st, 'm4a1', stance({ shots: 3 }), W)!.gapPx).toBeCloseTo(10, 8)
    // Recovery: 10 - (10*0.013 + 0.1) = 9.77
    expect(xhairStep(st, 'm4a1', stance({ shots: 3 }), W)!.gapPx).toBeCloseTo(9.77, 6)
    // then 9.77 - (9.77*0.013 + 0.1) = 9.54299
    expect(xhairStep(st, 'm4a1', stance({ shots: 3 }), W)!.gapPx).toBeCloseTo(9.54299, 6)
    // recovery never goes below the stance base
    for (let i = 0; i < 60; i++) xhairStep(st, 'm4a1', stance({ shots: 3 }), W)
    expect(xhairStep(st, 'm4a1', stance({ shots: 3 }), W)!.gapPx).toBeCloseTo(4, 8)
  })
  it('one increment per redraw even when several shots landed between redraws', () => {
    const st = newXhairState()
    xhairStep(st, 'm4a1', stance({ shots: 0 }), W)
    expect(xhairStep(st, 'm4a1', stance({ shots: 5 }), W)!.gapPx).toBeCloseTo(7, 8) // 4+3, once
    expect(st.lastShots).toBe(5)
  })
  it('the accumulator caps at 15 while the airborne base (16 for USP) can sit above it', () => {
    const st = newXhairState()
    for (let s = 1; s <= 10; s++) xhairStep(st, 'm4a1', stance({ shots: s }), W)
    expect(xhairStep(st, 'm4a1', stance({ shots: 11 }), W)!.gapPx).toBeCloseTo(15, 8)
    const air = newXhairState()
    expect(xhairStep(air, 'usp', stance({ onGround: false, shots: 0 }), W)!.gapPx).toBeCloseTo(
      16,
      8,
    )
  })
  it('alpha: 255, -40 per shot (min 120), +2 per recovery frame', () => {
    const st = newXhairState()
    expect(xhairStep(st, 'm4a1', stance({ shots: 0 }), W)!.alpha).toBe(1)
    expect(xhairStep(st, 'm4a1', stance({ shots: 1 }), W)!.alpha).toBeCloseTo(215 / 255, 8)
    xhairStep(st, 'm4a1', stance({ shots: 2 }), W) // 175
    xhairStep(st, 'm4a1', stance({ shots: 3 }), W) // 135
    expect(xhairStep(st, 'm4a1', stance({ shots: 4 }), W)!.alpha).toBeCloseTo(120 / 255, 8)
    expect(xhairStep(st, 'm4a1', stance({ shots: 5 }), W)!.alpha).toBeCloseTo(120 / 255, 8)
    expect(xhairStep(st, 'm4a1', stance({ shots: 5 }), W)!.alpha).toBeCloseTo(122 / 255, 8)
  })
  it('arm length: (dist - stance base) * 0.5 + 5, both scaled by width/640', () => {
    const st = newXhairState()
    xhairStep(st, 'm4a1', stance({ shots: 1 }), W)
    const o = xhairStep(st, 'm4a1', stance({ shots: 2 }), 1280)!
    expect(o.gapPx).toBeCloseTo(14, 8) // 7 * 2
    expect(o.lenPx).toBeCloseTo(13, 8) // ((7-4)*0.5 + 5) * 2
  })
})

describe('main.ts wiring (source-text pins)', () => {
  const src = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8')
  it('counts own confirmed shots in the event handler and resets on weapon switch', () => {
    expect(src).toMatch(/xhairShots\+\+/)
    expect(src).toMatch(/me\.weapon !== xhairWeapon[\s\S]{0,120}?xhairShots = 0/)
  })
  it('steps the accumulator once per rendered frame from the snapshot stance', () => {
    expect(src).toMatch(/xhairStep\(\s*xhair,/)
    expect(src).toMatch(/silenced: me\.silenced,[\s\S]{0,80}?burst: me\.burst,/)
  })
})
