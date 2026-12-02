import { describe, expect, it } from 'vitest'
import { ACCELERATE, DT, JUMP_SPEED } from '../src/constants'
import { type UserCmd, newPlayerMove, stepPlayer } from '../src/movement'
import { World } from '../src/world'

// Floor slab z in [-10,0], plus a 10-high step at x>=500 and a 30-high wall at x>=1000.
const world = () =>
  new World([
    [-5000, -5000, -10, 5000, 5000, 0],
    [500, -5000, 0, 1000, 5000, 10],
    [1000, -5000, 0, 1100, 5000, 30],
  ])
const run: UserCmd = {
  forward: 1,
  side: 0,
  jump: false,
  duck: false,
  walk: false,
  yaw: 0,
  pitch: 0,
}
const idle: UserCmd = { ...run, forward: 0 }

describe('movement seam', () => {
  it('lands on the floor from a drop and stays grounded', () => {
    const w = world()
    const m = newPlayerMove([0, 0, 40])
    for (let i = 0; i < 120; i++) stepPlayer(w, m, idle, 250)
    expect(m.pos[2]).toBeCloseTo(0, 2)
    expect(m.onGround).toBe(true)
  })

  it('accelerates toward max speed with a knife and never exceeds it on the ground', () => {
    const w = world()
    const m = newPlayerMove([-4000, 0, 0])
    stepPlayer(w, m, idle, 250)
    let prev = 0
    for (let i = 0; i < 90; i++) {
      stepPlayer(w, m, run, 250)
      const s = Math.hypot(m.vel[0], m.vel[1])
      expect(s).toBeLessThanOrEqual(250.0001)
      expect(s).toBeGreaterThanOrEqual(prev - 1e-6)
      prev = s
    }
    expect(prev).toBeCloseTo(250, 3)
  })

  it('first tick of acceleration matches accel*dt*wishspeed from rest (independent worked example)', () => {
    const w = world()
    const m = newPlayerMove([-4000, 0, 0])
    stepPlayer(w, m, idle, 250)
    stepPlayer(w, m, run, 250)
    // 5 * (1/60) * 250 = 20.8333
    expect(ACCELERATE * DT * 250).toBeCloseTo(20.8333, 3)
    expect(m.vel[0]).toBeCloseTo(20.8333, 2)
  })

  it('walk (shift) caps speed at 0.52 of max', () => {
    const w = world()
    const m = newPlayerMove([-4000, 0, 0])
    for (let i = 0; i < 120; i++) stepPlayer(w, m, { ...run, walk: true }, 250)
    expect(Math.hypot(m.vel[0], m.vel[1])).toBeCloseTo(130, 1)
  })

  it('friction brings a runner to a stop', () => {
    const w = world()
    const m = newPlayerMove([-4000, 0, 0])
    for (let i = 0; i < 60; i++) stepPlayer(w, m, run, 250)
    for (let i = 0; i < 120; i++) stepPlayer(w, m, idle, 250)
    expect(Math.hypot(m.vel[0], m.vel[1])).toBeLessThan(1)
  })

  it('jump launches at ~268 u/s and peaks near 45 units', () => {
    const w = world()
    const m = newPlayerMove([-4000, 0, 0])
    stepPlayer(w, m, idle, 250)
    stepPlayer(w, m, { ...idle, jump: true }, 250)
    expect(JUMP_SPEED).toBeCloseTo(268.33, 1)
    let peak = 0
    for (let i = 0; i < 80; i++) {
      stepPlayer(w, m, idle, 250)
      peak = Math.max(peak, m.pos[2])
    }
    expect(peak).toBeGreaterThan(42)
    expect(peak).toBeLessThan(47)
  })

  it('steps up an 10-unit ledge but is stopped by a 30-unit wall', () => {
    const w = world()
    const m = newPlayerMove([300, 0, 0])
    for (let i = 0; i < 90; i++) stepPlayer(w, m, run, 250)
    expect(m.pos[0]).toBeGreaterThan(520)
    expect(m.pos[2]).toBeCloseTo(10, 1)
    for (let i = 0; i < 240; i++) stepPlayer(w, m, run, 250)
    expect(m.pos[0]).toBeLessThanOrEqual(1000 - 16 + 0.01)
  })

  it('air strafing gains speed beyond the ground cap', () => {
    const w = world()
    const m = newPlayerMove([-4000, 0, 0])
    for (let i = 0; i < 60; i++) stepPlayer(w, m, run, 250)
    stepPlayer(w, m, { ...run, jump: true }, 250)
    const start = Math.hypot(m.vel[0], m.vel[1])
    // Optimal-ish strafe: keep the wish direction 85 degrees off the velocity direction.
    for (let i = 0; i < 40 && !m.onGround; i++) {
      const velAngle = (Math.atan2(m.vel[1], m.vel[0]) * 180) / Math.PI
      stepPlayer(w, m, { ...idle, side: -1, forward: 0, yaw: velAngle - 5 }, 250)
    }
    expect(Math.hypot(m.vel[0], m.vel[1])).toBeGreaterThan(start)
  })

  it('crouching cuts speed to 0.333 and shrinks the hull', () => {
    const w = world()
    const m = newPlayerMove([-4000, 0, 0])
    stepPlayer(w, m, idle, 250)
    for (let i = 0; i < 120; i++) stepPlayer(w, m, { ...run, duck: true }, 250)
    expect(m.ducked).toBe(true)
    expect(Math.hypot(m.vel[0], m.vel[1])).toBeCloseTo(83.25, 1)
  })
})
