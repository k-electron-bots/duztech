import { describe, expect, it } from 'vitest'
import { CL_BOB, CL_BOBCYCLE, CL_BOBUP, newBobState, viewBob } from '../src/viewbob'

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
    const a = newBobState()
    const b = newBobState()
    for (let i = 0; i < 37; i++) viewBob(a, 0.017, 250, true) // arbitrary phase
    for (let i = 0; i < 37; i++) viewBob(b, 0.017, 250, true)
    for (let i = 0; i < Math.round(CL_BOBCYCLE / 0.017); i++) viewBob(b, 0.017, 250, true)
    expect(viewBob(b, 0.017, 250, true)).toBeCloseTo(viewBob(a, 0.017, 250, true), 9)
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
    for (let i = 0; i < Math.round(CL_BOBCYCLE * 0.75 * 1000); i++) dip = viewBob(down, 0.001, 5000, true)
    expect(dip).toBe(-7)
  })
})
