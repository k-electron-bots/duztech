import { describe, expect, it } from 'vitest'
import { CL_BOB, CL_BOBCYCLE, CL_BOBUP, newBobState, viewBob, viewmodelBob } from '../src/viewbob'

// Row 1.59 (SDK view.cpp V_CalcBob): client-side view bob. bobtime advances on the ground only;
// cycle is piecewise over cl_bobup; bob = speed2d x cl_bob x (0.3 + 0.7 sin(cycle)), clamped [-7, 4].
// Airborne frames return the last ground value. cl_bob 0.01 is the recorded interim [U].
describe('view bob (row 1.59)', () => {
  it('zero speed gives 0', () => {
    const s = newBobState()
    for (let i = 0; i < 100; i++) expect(viewBob(s, 1 / 60, 0, true)).toBe(0)
  })
  it('running at 250 u/s stays within [-7, 4] across a whole cycle', () => {
    const s = newBobState()
    for (let i = 0; i < 200; i++) {
      const b = viewBob(s, 1 / 240, 250, true)
      expect(b).toBeGreaterThanOrEqual(-7)
      expect(b).toBeLessThanOrEqual(4)
    }
  })
  it('pins the formula: 250 u/s peaks at 2.5 a quarter cycle in and dips to -1.0 three quarters in', () => {
    const s = newBobState()
    const at = (t: number) => {
      // advance to exactly t seconds in 1 ms steps
      const s2 = newBobState()
      let b = 0
      for (let i = 0; i < Math.round(t * 1000); i++) b = viewBob(s2, 0.001, 250, true)
      return b
    }
    expect(CL_BOBCYCLE).toBe(0.8)
    expect(CL_BOBUP).toBe(0.5)
    expect(CL_BOB).toBe(0.01)
    expect(at(CL_BOBCYCLE * CL_BOBUP * 0.5)).toBeCloseTo(250 * CL_BOB * (0.3 + 0.7), 2) // sin = 1
    expect(at(CL_BOBCYCLE * 0.75)).toBeCloseTo(250 * CL_BOB * (0.3 - 0.7), 2) // sin = -1
    void s
  })
  it('one full cycle lasts exactly cl_bobcycle seconds', () => {
    const dt = 0.016 // 50 steps = one 0.8 s cycle exactly
    const a = newBobState()
    const b = newBobState()
    for (let i = 0; i < 37; i++) viewBob(a, dt, 250, true) // arbitrary phase
    for (let i = 0; i < 37 + 50; i++) viewBob(b, dt, 250, true) // same phase one cycle later
    expect(viewBob(b, dt, 250, true)).toBeCloseTo(viewBob(a, dt, 250, true), 9)
  })
  it('airborne holds the last ground value and resumes the phase on landing', () => {
    const s = newBobState()
    let last = 0
    for (let i = 0; i < 30; i++) last = viewBob(s, 0.017, 250, true)
    for (let i = 0; i < 20; i++) expect(viewBob(s, 0.017, 250, false)).toBe(last)
  })
  it('clamps extreme speed to [-7, 4]', () => {
    const up = newBobState()
    let peak = 0
    for (let i = 0; i < Math.round(CL_BOBCYCLE * CL_BOBUP * 0.5 * 1000); i++)
      peak = viewBob(up, 0.001, 5000, true)
    expect(peak).toBe(4)
    const down = newBobState()
    let dip = 0
    for (let i = 0; i < Math.round(CL_BOBCYCLE * 0.75 * 1000); i++)
      dip = viewBob(down, 0.001, 5000, true)
    expect(dip).toBe(-7)
  })
})

describe('view bob review pins', () => {
  it('airborne frames do not advance bobtime (grounded twin comparison)', () => {
    const a = newBobState()
    const b = newBobState()
    let lastA = 0
    let lastB = 0
    for (let i = 0; i < 30; i++) lastA = viewBob(a, 0.016, 250, true)
    for (let i = 0; i < 30; i++) lastB = viewBob(b, 0.016, 250, true)
    for (let i = 0; i < 20; i++) lastA = viewBob(a, 0.016, 250, false) // a spends 20 frames airborne
    expect(lastA).toBe(lastB) // the airborne frames return the last ground value
    expect(viewBob(a, 0.016, 250, true)).toBe(viewBob(b, 0.016, 250, true)) // phase resumes in step
  })
  it('pins the second branch mid-way: at t=0.5 s, cycle = pi x 1.25, bob = 2.5 x (0.3 - 0.7 x sin(45deg))', () => {
    const s = newBobState()
    let bob = 0
    for (let i = 0; i < 500; i++) bob = viewBob(s, 0.001, 250, true)
    expect(bob).toBeCloseTo(2.5 * (0.3 + 0.7 * Math.sin(Math.PI * 1.25)), 2)
    expect(bob).toBeCloseTo(-0.4874, 3)
  })
})

// SDK view.cpp V_CalcRefdef viewmodel block (lines 651-660): origin += bob x 0.4 x forward on all
// three axes, origin.z += bob, then YAW -= bob x 0.5, ROLL -= bob x 1, PITCH -= bob x 0.3 (degrees).
// Camera-space mapping (interpretation): forward is the view camera's -z, up is +y; angles map to
// rotation x=pitch, y=yaw, z=roll in radians.
describe('viewmodel bob (SDK V_CalcRefdef viewmodel block)', () => {
  it('maps bob to origin offset and angle deltas', () => {
    const vb = viewmodelBob(2.5)
    expect(vb.offset).toEqual([0, 2.5, -1.0]) // up by bob, forward by bob x 0.4
    const deg = (r: number) => (r * 180) / Math.PI
    expect(deg(vb.angles[0])).toBeCloseTo(-0.75, 9) // pitch -= bob x 0.3
    expect(deg(vb.angles[1])).toBeCloseTo(-1.25, 9) // yaw -= bob x 0.5
    expect(deg(vb.angles[2])).toBeCloseTo(-2.5, 9) // roll -= bob x 1
  })
  it('scales linearly with a negative bob', () => {
    const vb = viewmodelBob(-7)
    expect(vb.offset[0]).toBe(0)
    expect(vb.offset[1]).toBe(-7)
    expect(vb.offset[2]).toBeCloseTo(2.8, 12)
    expect(vb.angles[2]).toBeCloseTo((7 * Math.PI) / 180, 9)
  })
  it('zero bob is the identity', () => {
    const vb = viewmodelBob(0)
    for (const v of [...vb.offset, ...vb.angles]) expect(Math.abs(v)).toBe(0)
  })
})
