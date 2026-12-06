import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { weapon } from '@duztech/sim'
import {
  applyMouseLook,
  scopedFov,
  zoomSensitivityMultiplier,
  M_YAW,
  M_PITCH,
  PITCH_CLAMP,
  DEFAULT_FOV,
} from '../src/look'
import { InputSampler } from '../src/input'
import { sampleTickCmd } from '../src/sim-loop'

// Row E3 (docs/fidelity-coverage.md List 4), replica side: mouse feel on the real input path.
// The module math is unit-pinned in look.test.ts / zoom-sens.test.ts / sensitivity.test.ts
// (constants [R]: m_yaw/m_pitch 0.022 cs16-client cl_dll/input.cpp:984-985, sensitivity 3,
// zoom_sensitivity_ratio 1.2 SDK hud.cpp, row 1.176/1.63). This file pins the WIRING and the
// end-to-end delivery, the same shape as E4/E6/E11:
//
//  1. The mousemove handler (main.ts:734) applies each event immediately - no frame batching,
//     no smoothing - gated on pointer lock and `playing`, with the zoom multiplier computed
//     from the LATEST snapshot's scoped level and the live sensitivity.
//  2. Degrees per mouse count = 0.022 x sensitivity x zoomMultiplier, on both axes, through
//     the same composed expression the handler runs (applyMouseLook with
//     zoomSensitivityMultiplier(scopedFov(weapon.scope, scoped))).
//  3. The multiplier follows the latest SNAPSHOT, not the click: a scope change in a new snap
//     re-scales the next event; events before the snap keep the old scale.
//  4. The accumulated yaw/pitch land VERBATIM in the next tick's cmd (buildCmd pass-through);
//     pitch is clamped to +/-89 in the view layer and the wire schema enforces the same bound
//     (packages/protocol num.min(-89).max(89)).
// Classification: replica-side wiring pins + real-path measurement. Browser Pointer Lock
// movementX quantization and OS-level acceleration have no reference oracle (derived
// reference); E3 stays UNCHECKED.
//
// Mutations this file is known to go red under (demonstrated locally, not committed):
//  - M_YAW 0.022 -> 0.033: the per-count pins die.
//  - zoom multiplier dropped (zoom always 1): the scoped pins die.
//  - pitch clamp removed: the clamp pin dies.
//  - multiplier from the click-time scope instead of the latest snap: test 3 dies by harness
//    construction; the main.ts half of that wiring is source-pinned below.

const SRC = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8')

/** The handler's exact zoom expression (main.ts:736-739), driven by an emulated snap. */
function handlerZoom(snap: { weapon: string; scoped: number } | undefined): number {
  return snap ? zoomSensitivityMultiplier(scopedFov(weapon(snap.weapon).scope, snap.scoped)) : 1
}

describe('E3 mousemove wiring (source-text pins)', () => {
  const handler = SRC.slice(SRC.indexOf("addEventListener('mousemove'"))
  it('applies each event immediately, gated on pointer lock and playing', () => {
    expect(handler).toMatch(/document\.pointerLockElement/)
    expect(handler).toMatch(/!playing \|\|/)
    // Per-event application: yaw/pitch are reassigned inside the handler, not batched.
    expect(handler).toMatch(
      /const next = applyMouseLook\(yaw, pitch, e\.movementX, e\.movementY, zoom, sensitivity\)/,
    )
    expect(handler).toMatch(/yaw = next\.yaw/)
  })
  it('computes the zoom multiplier from the latest snapshot scoped level and weapon def', () => {
    expect(handler).toMatch(/lastSnap\?\.players\.find/)
    expect(handler).toMatch(
      /zoomSensitivityMultiplier\(scopedFov\(weapon\(mine\.weapon\)\.scope, mine\.scoped\)\)/,
    )
  })
  it('yaw/pitch flow into every tick cmd through sampleTickCmd', () => {
    expect(SRC).toMatch(/sampleTickCmd\(frameInput, \{\s*seq: \+\+seq,\s*yaw,\s*pitch,/)
  })
})

describe('E3 mouse look on the real input path', () => {
  it('degrees per count: 0.022 x sensitivity on both axes, exact at the stock default 3', () => {
    let yaw = 0
    let pitch = 0
    // 100 counts right, 50 down, one event at a time (as Pointer Lock delivers them).
    for (const [dx, dy] of [
      [40, 0],
      [60, 0],
      [0, 50],
    ]) {
      const next = applyMouseLook(yaw, pitch, dx, dy, 1, 3)
      yaw = next.yaw
      pitch = next.pitch
    }
    expect(yaw).toBeCloseTo(-100 * 0.022 * 3, 10) // -6.6 deg, sign: mouse right = look right
    expect(pitch).toBeCloseTo(50 * 0.022 * 3, 10) // +3.3 deg, mouse down = pitch down
  })

  it('zoom scales by the snapshot scope FOV: AWP zoom 1 = 0.5333x, zoom 2 = 0.1333x', () => {
    const awp1 = handlerZoom({ weapon: 'awp', scoped: 1 })
    const awp2 = handlerZoom({ weapon: 'awp', scoped: 2 })
    expect(awp1).toBeCloseTo((40 / 90) * 1.2, 10)
    expect(awp2).toBeCloseTo((10 / 90) * 1.2, 10)
    // 100 counts scoped: -3.52 deg at zoom 1, -0.88 deg at zoom 2, -6.6 unscoped.
    expect(applyMouseLook(0, 0, 100, 0, awp1, 3).yaw).toBeCloseTo(-3.52, 10)
    expect(applyMouseLook(0, 0, 100, 0, awp2, 3).yaw).toBeCloseTo(-0.88, 10)
    expect(
      applyMouseLook(0, 0, 100, 0, handlerZoom({ weapon: 'awp', scoped: 0 }), 3).yaw,
    ).toBeCloseTo(-6.6, 10)
  })

  it('the multiplier follows the latest snapshot, not the click', () => {
    // Snap sequence as main.ts receives it: unscoped -> zoom 1 -> zoom 2 -> unscoped, one
    // mouse event of 100 counts between snaps.
    let yaw = 0
    const snaps = [
      { weapon: 'awp', scoped: 0 },
      { weapon: 'awp', scoped: 1 },
      { weapon: 'awp', scoped: 2 },
      { weapon: 'awp', scoped: 0 },
    ]
    for (const snap of snaps) {
      const next = applyMouseLook(yaw, 0, 100, 0, handlerZoom(snap), 3)
      yaw = next.yaw
    }
    // Sum of per-event deltas with each event at its CURRENT snap's scale.
    expect(yaw).toBeCloseTo(-(6.6 + 3.52 + 0.88 + 6.6), 10)
  })

  it('the accumulated yaw/pitch land verbatim in the next tick cmd (same-tick delivery)', () => {
    const sampler = new InputSampler()
    let yaw = 0
    let pitch = 0
    const next = applyMouseLook(yaw, pitch, 37, -12, handlerZoom(undefined), 3)
    yaw = next.yaw
    pitch = next.pitch
    const { cmd } = sampleTickCmd(sampler, {
      seq: 1,
      yaw,
      pitch,
      seed: 7,
      viewTick: 42,
    })
    expect(cmd.yaw).toBe(yaw) // no quantization, no smoothing between the handler and the wire
    expect(cmd.pitch).toBe(pitch)
  })

  it('pitch clamps at +/-89 in the view layer and the wire schema enforces the same bound', () => {
    expect(PITCH_CLAMP).toBe(89)
    expect(applyMouseLook(0, 88, 0, 10_000, 1, 3).pitch).toBe(89)
    expect(applyMouseLook(0, -88, 0, -10_000, 1, 3).pitch).toBe(-89)
    // The protocol schema carries the identical bound (packages/protocol/src/index.ts).
    const proto = readFileSync(
      new URL('../../../packages/protocol/src/index.ts', import.meta.url),
      'utf8',
    )
    expect(proto).toMatch(/pitch: num\.min\(-89\)\.max\(89\)/)
  })

  it('a sensitivity change takes effect on the next event, and application is linear (no per-event rounding)', () => {
    let yaw = 0
    for (const [dx, sens] of [
      [100, 3],
      [100, 5], // the player raises sensitivity mid-stream: next event uses it
    ] as const) {
      yaw = applyMouseLook(yaw, 0, dx, 0, 1, sens).yaw
    }
    expect(yaw).toBeCloseTo(-(100 * 0.022 * 3 + 100 * 0.022 * 5), 10)
    // 1000 one-count events accumulate exactly like one 1000-count event: no per-event rounding.
    let acc = 0
    for (let i = 0; i < 1000; i++) acc = applyMouseLook(acc, 0, 1, 0, 1, 3).yaw
    expect(acc).toBeCloseTo(-1000 * 0.022 * 3, 10)
  })

  it('constants on the path are the [R] values (and the FOV base is 90)', () => {
    expect(M_YAW).toBe(0.022)
    expect(M_PITCH).toBe(0.022)
    expect(DEFAULT_FOV).toBe(90)
    // The AWP scope list these pins rely on is the VERIFIED sim def (weapons.ts: [40, 10]).
    expect(weapon('awp').scope).toEqual([40, 10])
  })
})
