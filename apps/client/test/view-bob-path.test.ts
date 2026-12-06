import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { EYE_STAND, eyeHeight, weapon } from '@duztech/sim'
import { CL_BOB, CL_BOBCYCLE, newBobState, viewBob, type BobState } from '../src/viewbob'

// Row E8 (docs/fidelity-coverage.md List 4), replica side: view bob AS RENDERED. The bob math
// is unit-pinned (viewbob.test.ts: formula, constants, airborne hold, clamps, viewmodel
// mapping) against the SDK port (viewbob.ts <- public cs16-client cl_dll/view.cpp V_CalcBob,
// row 1.59; cl_bobcycle 0.8 / cl_bobup 0.5 SDK defaults [R], cl_bob 0.01 interim [U] ruled by
// the judge 12-05, issue #62). This file pins the PER-FRAME WIRING on the real render path
// (main.ts:302-303, 1130-1137, 1199): the camera height is predicted pos + eye + bob every
// rendered frame, bob comes from the predicted player's 2D speed and onGround with the frame
// dt (capped at MAX_FRAME_DT), the SAME bob feeds the viewmodel, and the bob is render-only -
// the aim/server ray origin never sees it. Airborne frames freeze the bob at the last ground
// value; death drops it.
//
// The engine's static-time freeze (view.cpp: pparams->time == lasttime, a multiplayer clock
// jitter fix) has no replica analog: the replica advances bobtime by the rendered frame dt,
// which always advances. Retail client.dll bob is closed [U]; the SDK source is the oracle.
// Classification: replica-side wiring pins + real-path measurement; E8 stays UNCHECKED.
//
// Expected values are recomputed by hand from the formula bob = speed*0.01*(0.3 + 0.7*sin)
// with cycle 0.8 s and the piecewise cl_bobup 0.5 phase, not echoed from the implementation:
//   knife/USP run 250 u/s -> base 2.5: peak +2.5 at bobtime 0.2 s (cycle pi/2), dip -1.0 at 0.6 s
//   M4A1 run 230 u/s -> base 2.3: peak +2.3, dip -0.92; one full cycle = 48 frames at 60 fps.
//
// Mutations this file is known to go red under (demonstrated locally, not committed):
//  - CL_BOB 0.01 -> 0.02: the amplitude pins die.
//  - sin blend 0.7 -> 0.9 in the formula: the cycle value pins die.
//  - airborne frames advancing bobtime: the freeze pin dies.
//  - main.ts hypot including vel[2] (3D speed): the wiring source pin dies.

interface Frame {
  pos: [number, number, number]
  vel: [number, number, number]
  onGround: boolean
}

// One rendered frame of the main.ts bob wiring (main.ts:1130-1137): bob from the predicted
// player's 2D speed and ground flag with the frame dt; camera height = pos + eye + bob.
function applyFrameBob(cam: THREE.PerspectiveCamera, s: BobState, f: Frame, dt: number): number {
  const bob = viewBob(s, dt, Math.hypot(f.vel[0], f.vel[1]), f.onGround)
  const eye = eyeHeight({ ducked: false, ducking: false, duckTime: 0 })
  cam.position.set(f.pos[0], f.pos[1], f.pos[2] + eye + bob)
  return bob
}

const run = (speed: number): Frame => ({ pos: [0, 0, 0], vel: [speed, 0, 0], onGround: true })

describe('E8 view bob wiring (source-text pins)', () => {
  const src = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8')
  it('computes bob per rendered frame from the predicted 2D speed, onGround and frame dt', () => {
    expect(src).toMatch(/bob = viewBob\(\s*bobState,\s*dt,/)
    expect(src).toMatch(/Math\.hypot\(predSt\.pred\.vel\[0\], predSt\.pred\.vel\[1\]\)/)
    expect(src).toMatch(/predSt\.pred\.onGround,/)
  })
  it('adds the bob to the camera height: pos + eye + bob, render-only', () => {
    expect(src).toMatch(
      /camera\.position\.set\(predSt\.pred\.pos\[0\], predSt\.pred\.pos\[1\], predSt\.pred\.pos\[2\] \+ eye \+ bob\)/,
    )
  })
  it('feeds the same bob to the viewmodel, gated on alive', () => {
    expect(src).toMatch(/me\?\.alive && predSt\.predInit \? bob : 0/)
  })
  it('the aim/server ray origin uses eye height only, no view bob', () => {
    expect(src).toMatch(/Server ray origin: predicted position \+ eye height, no view bob\./)
    expect(src).toMatch(/\(predSt\.pred\.pos\[2\] as number\) \+ eyeHeight\(predSt\.pred\)/)
  })
  it('bob state persists across frames at module scope; dt is capped at MAX_FRAME_DT', () => {
    expect(src).toMatch(/const bobState = newBobState\(\)/)
    expect(src).toMatch(/Math\.min\(\(now - prevT\) \/ 1000, MAX_FRAME_DT\)/)
  })
})

describe('E8 view bob as rendered', () => {
  it('camera height oscillates with the run cycle at the knife run speed (def 250)', () => {
    expect(weapon('knife').speed).toBe(250) // [R] source weapons.h; the pin tracks the def
    const cam = new THREE.PerspectiveCamera()
    const s = newBobState()
    const dt = 1 / 60
    let z = 0
    for (let i = 1; i <= 48; i++) {
      z = cam.position.z
      applyFrameBob(cam, s, run(weapon('knife').speed), dt)
      if (i === 12) expect(cam.position.z).toBeCloseTo(EYE_STAND + 2.5, 3) // bobtime 0.2 s: peak
      if (i === 36) expect(cam.position.z).toBeCloseTo(EYE_STAND - 1.0, 3) // bobtime 0.6 s: dip
    }
    void z
  })

  it('one full bob cycle spans exactly CL_BOBCYCLE seconds of rendered frames', () => {
    expect(CL_BOBCYCLE).toBe(0.8)
    const cam = new THREE.PerspectiveCamera()
    const s = newBobState()
    const dt = 1 / 60
    let peakFrame = -1
    let peak = -Infinity
    for (let i = 1; i <= 24; i++) {
      const bob = applyFrameBob(cam, s, run(250), dt)
      if (bob > peak) {
        peak = bob
        peakFrame = i
      }
    }
    let peak2Frame = -1
    let peak2 = -Infinity
    for (let i = 25; i <= 72; i++) {
      const bob = applyFrameBob(cam, s, run(250), dt)
      if (bob > peak2) {
        peak2 = bob
        peak2Frame = i
      }
    }
    expect(peak2Frame - peakFrame).toBe(48) // 0.8 s at 60 fps
  })

  it('amplitude scales with the held weapon run speed: M4A1 (def 230) peaks at 2.3', () => {
    expect(weapon('m4a1').speed).toBe(230) // [R] source weapons.h
    expect(CL_BOB).toBe(0.01)
    const cam = new THREE.PerspectiveCamera()
    const s = newBobState()
    const dt = 1 / 1000
    let peak = -Infinity
    let dip = Infinity
    for (let i = 0; i < 800; i++) {
      const bob = applyFrameBob(cam, s, run(weapon('m4a1').speed), dt)
      peak = Math.max(peak, bob)
      dip = Math.min(dip, bob)
    }
    expect(peak).toBeCloseTo(2.3, 2) // 230 x 0.01 x (0.3 + 0.7)
    expect(dip).toBeCloseTo(-0.92, 2) // 230 x 0.01 x (0.3 - 0.7)
  })

  it('vertical motion alone does not bob: speed is the xy length', () => {
    const cam = new THREE.PerspectiveCamera()
    const s = newBobState()
    const falling: Frame = { pos: [0, 0, 100], vel: [0, 0, -300], onGround: false }
    for (let i = 0; i < 20; i++) applyFrameBob(cam, s, falling, 1 / 60)
    expect(cam.position.z).toBeCloseTo(100 + EYE_STAND, 9) // bob stayed 0
    const rising: Frame = { pos: [0, 0, 0], vel: [0, 0, 300], onGround: true }
    for (let i = 0; i < 20; i++) applyFrameBob(cam, s, rising, 1 / 60)
    expect(cam.position.z).toBeCloseTo(EYE_STAND, 9) // jump velocity contributes nothing
  })

  it('airborne frames freeze the camera bob at the last ground value; landing resumes the phase', () => {
    const cam = new THREE.PerspectiveCamera()
    const s = newBobState()
    const dt = 1 / 60
    let lastGround = 0
    for (let i = 0; i < 30; i++) lastGround = applyFrameBob(cam, s, run(250), dt)
    expect(lastGround).not.toBe(0)
    // 20 airborne frames on a jump arc: the camera follows pos + eye + the FROZEN bob.
    for (let i = 0; i < 20; i++) {
      const f: Frame = { pos: [0, 0, 5 + i], vel: [250, 0, 120], onGround: false }
      applyFrameBob(cam, s, f, dt)
      expect(cam.position.z).toBeCloseTo(5 + i + EYE_STAND + lastGround, 9)
    }
    // Landing resumes the phase from where it froze (a grounded twin that never jumped).
    const cam2 = new THREE.PerspectiveCamera()
    const twin = newBobState()
    for (let i = 0; i < 30; i++) applyFrameBob(cam2, twin, run(250), dt)
    expect(applyFrameBob(cam, s, run(250), dt)).toBeCloseTo(
      applyFrameBob(cam2, twin, run(250), dt),
      9,
    )
  })
})
