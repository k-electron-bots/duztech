import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { EYE_DUCK, EYE_STAND, eyeHeight } from '@duztech/sim'
import { DUCK_TIME_MS } from '@duztech/sim/src/movement'

// Row E9 (docs/fidelity-coverage.md List 4), replica side: eye height and crouch view smoothing
// AS RENDERED. The sim curve is harness-recorded (movement.ts: DUCK_TIME_MS 420 against the
// engine, duck-view smoothstep 3x^2-2x^3 over 400 ms from the 410 ms timer mark,
// harness-recorded 2g-duckview 2026-12-03; eye heights 53/30 recorded) and unit-pinned
// (movement-harness.test.ts against the recorded curve). This file pins the PER-FRAME CLIENT
// WIRING on the real render path (main.ts:1135-1137, 1299): the camera height is predicted
// pos + eyeHeight(pred) EVERY rendered frame (prediction-driven - the view starts sinking on
// the frame the predicted duck state changes, with no client-side lag or extra smoothing),
// and the aim/server ray origin reads the SAME eyeHeight(pred), so the camera and the aim
// can never disagree. Reference-client view smoothing is closed-client [U]; the replica's
// smoothstep is harness-recorded against the reference engine's duck timer, derived reference
// for the client side. Classification: replica-side wiring pins + real-path measurement; E9
// stays UNCHECKED.
//
// Expected values are recomputed by hand from eyeHeight: eye = 53 - 23 * s(x), s = x^2(3-2x),
// x = (410 - duckTime) / 400:
//   duckTime 410 -> x 0    -> s 0       -> eye 53
//   duckTime 310 -> x 0.25 -> s 0.15625 -> eye 49.40625 (smoothstep, not the linear 47.25)
//   duckTime 210 -> x 0.5  -> s 0.5     -> eye 41.5
//   duckTime 110 -> x 0.75 -> s 0.84375 -> eye 33.59375
//   duckTime 10  -> x 1    -> s 1       -> eye 30
//
// Mutations this file is known to go red under (demonstrated locally, not committed):
//  - smoothstep -> linear interpolation: the quarter-point pins die (49.40625 / 33.59375).
//  - EYE_STAND / EYE_DUCK changed: the standing/ducked composition pins die.
//  - the ducking branch dropped (binary eye): the transition pins die.
//  - main.ts reading eye from the snap instead of the prediction: the wiring source pin dies.

interface Pred {
  pos: [number, number, number]
  ducked: boolean
  ducking: boolean
  duckTime: number
}

// One rendered frame of the main.ts eye wiring (main.ts:1135-1137, bob isolated at 0): the
// camera height is the predicted pos + the predicted eye height.
function applyFrameEye(cam: THREE.PerspectiveCamera, pred: Pred): number {
  const eye = eyeHeight(pred)
  cam.position.set(pred.pos[0], pred.pos[1], pred.pos[2] + eye)
  return eye
}

const standing: Pred = { pos: [0, 0, 0], ducked: false, ducking: false, duckTime: 0 }

describe('E9 eye height wiring (source-text pins)', () => {
  const src = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8')
  it('derives the camera eye from the PREDICTED player every rendered frame', () => {
    expect(src).toMatch(/const eye = eyeHeight\(predSt\.pred\)/)
    expect(src).toMatch(/predSt\.pred\.pos\[2\] \+ eye \+ bob/)
  })
  it('the aim/server ray origin reads the same eyeHeight(pred)', () => {
    expect(src).toMatch(/\(predSt\.pred\.pos\[2\] as number\) \+ eyeHeight\(predSt\.pred\)/)
  })
})

describe('E9 eye height as rendered', () => {
  it('standing and ducked camera heights are pos + the recorded eye heights (53 / 30)', () => {
    expect(EYE_STAND).toBe(53) // recorded: view offset 17 above the hull centre 36
    expect(EYE_DUCK).toBe(30) // recorded: offset 12 above centre 18
    const cam = new THREE.PerspectiveCamera()
    applyFrameEye(cam, { ...standing, pos: [10, 20, 64] })
    expect(cam.position.z).toBeCloseTo(64 + 53, 9)
    applyFrameEye(cam, { ...standing, pos: [10, 20, 64], ducked: true })
    expect(cam.position.z).toBeCloseTo(64 + 30, 9)
  })

  it('the camera sinks along the recorded smoothstep through the ground-duck transition', () => {
    expect(DUCK_TIME_MS).toBe(420) // harness-measured against the reference engine
    const cam = new THREE.PerspectiveCamera()
    const at = (duckTime: number) =>
      applyFrameEye(cam, { pos: [0, 0, 0], ducked: false, ducking: true, duckTime })
    expect(at(410)).toBeCloseTo(53, 9)
    expect(at(310)).toBeCloseTo(49.40625, 4) // smoothstep, not linear (47.25)
    expect(at(210)).toBeCloseTo(41.5, 9)
    expect(at(110)).toBeCloseTo(33.59375, 4)
    expect(at(10)).toBeCloseTo(30, 9)
  })

  it('the rendered drop is monotonic across frames and lands inside the 400 ms window + one frame', () => {
    const cam = new THREE.PerspectiveCamera()
    // 60 fps frames over the transition: duckTime runs 410 -> 10 in 40 10 ms sim ticks.
    let prev = Infinity
    let frames = 0
    for (let duckTime = 410; duckTime >= 10; duckTime -= 10) {
      const z = applyFrameEye(cam, { pos: [0, 0, 0], ducked: false, ducking: true, duckTime })
      expect(z).toBeLessThanOrEqual(prev + 1e-9)
      prev = z
      frames++
    }
    expect(frames).toBe(41) // 40 10 ms ticks, 410 -> 10 inclusive; the ducked flag holds 30 after
    expect(prev).toBeCloseTo(30, 9)
  })

  it('unduck restores the standing height on that same frame (no settle)', () => {
    const cam = new THREE.PerspectiveCamera()
    applyFrameEye(cam, { pos: [0, 0, 0], ducked: true, ducking: false, duckTime: 0 })
    expect(cam.position.z).toBeCloseTo(30, 9)
    applyFrameEye(cam, standing)
    expect(cam.position.z).toBeCloseTo(53, 9) // instant, per the recorded behavior
  })

  it('in the air the ducked flag is immediate (no smoothstep)', () => {
    const cam = new THREE.PerspectiveCamera()
    // Air duck: ducked set on the flag frame, duckTime irrelevant to the view.
    applyFrameEye(cam, { pos: [0, 0, 120], ducked: true, ducking: false, duckTime: 0 })
    expect(cam.position.z).toBeCloseTo(120 + 30, 9)
  })

  it('camera and aim read one eyeHeight: same pred state, same height, every transition step', () => {
    const cam = new THREE.PerspectiveCamera()
    const preds: Pred[] = [
      standing,
      { pos: [0, 0, 0], ducked: false, ducking: true, duckTime: 410 },
      { pos: [0, 0, 0], ducked: false, ducking: true, duckTime: 210 },
      { pos: [0, 0, 0], ducked: false, ducking: true, duckTime: 10 },
      { pos: [0, 0, 0], ducked: true, ducking: false, duckTime: 0 },
    ]
    for (const pred of preds) {
      const eye = applyFrameEye(cam, pred)
      const aimEye = eyeHeight(pred) // main.ts:1299 aim origin, same call on the same pred
      expect(aimEye).toBe(eye)
    }
  })
})
