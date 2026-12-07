import { describe, expect, it } from 'vitest'
import { ACCELERATE, FRICTION, GRAVITY, JUMP_SPEED, STOP_SPEED } from '../src/constants'
import { loadArena } from '../src/maps/arena'
import { newPlayerMove, stepPlayer } from '../src/movement'

// Harness check for PR C: a bot command is run once per Upkeep with msec = time since the previous command, about 40 ms, and 50 ms in the
// stock tail (bot.cpp ExecuteCommand:257-287, ThrottledMsec:351-363). The replica was validated per 10 ms tick, so this pins one stepPlayer call at
// dt 0.04 and 0.05 against the source formulas written out here (pm_shared.cpp: PM_Friction, PM_Accelerate, PM_AirAccelerate, PM_WalkMove,
// PM_Jump and the FixupGravity half steps), by hand. A priori bar: 0.5 u and 0.5 u/s per case. [R] formulas, MEASURED sim.
const bsp = loadArena().bsp
const FLOOR = -64
const X0 = -2300
const Y0 = -416
const fwd = { forward: 1, side: 0, jump: false, duck: false, walk: false, yaw: 0, pitch: 0 }
const idle = { ...fwd, forward: 0 }
const POS_TOL = 0.5
const VEL_TOL = 0.5
const MAXSPEED = 250

/** PM_Friction on flat ground (no edge friction), then PM_Accelerate along the wish direction, then the walk move (pos += vel * dt). */
function groundStep(speed: number, wish: number, dt: number): { speed: number; dx: number } {
  let v = speed
  if (v >= 0.1) {
    const control = Math.max(v, STOP_SPEED)
    v = Math.max(0, v - control * FRICTION * dt)
  }
  if (wish > 0) {
    const add = wish - v
    if (add > 0) v += Math.min(ACCELERATE * dt * wish, add)
  }
  if (v < 1) return { speed: 0, dx: 0 }
  return { speed: v, dx: v * dt }
}

for (const dt of [0.04, 0.05]) {
  describe(`one stepPlayer call at dt ${dt}`, () => {
    it('ground acceleration from rest then two more calls matches PM_Friction + PM_Accelerate + PM_WalkMove', () => {
      const m = newPlayerMove([X0, Y0, FLOOR], 0)
      m.onGround = true
      let speed = 0
      let x = X0
      for (let i = 0; i < 3; i++) {
        const r = groundStep(speed, MAXSPEED, dt)
        speed = r.speed
        x += r.dx
        stepPlayer(bsp, m, fwd, MAXSPEED, dt)
        expect(Math.abs(Math.hypot(m.vel[0], m.vel[1]) - speed)).toBeLessThan(VEL_TOL)
        expect(Math.abs(m.pos[0] - x)).toBeLessThan(POS_TOL)
        expect(Math.abs(m.pos[1] - Y0)).toBeLessThan(POS_TOL)
      }
    })
    it('friction decay with no command: 250 u/s loses control * 4 * dt per call (stop speed 75 below it)', () => {
      const m = newPlayerMove([X0, Y0, FLOOR], 0)
      m.onGround = true
      m.vel = [250, 0, 0]
      let speed = 250
      let x = X0
      for (let i = 0; i < 4; i++) {
        const r = groundStep(speed, 0, dt)
        speed = r.speed
        x += r.dx
        stepPlayer(bsp, m, idle, MAXSPEED, dt)
        expect(Math.abs(Math.hypot(m.vel[0], m.vel[1]) - speed)).toBeLessThan(VEL_TOL)
        expect(Math.abs(m.pos[0] - x)).toBeLessThan(POS_TOL)
      }
    })
    it('jump arc: take-off and the rising calls match the discrete half-gravity recurrence', () => {
      const m = newPlayerMove([X0, Y0, FLOOR], 0)
      m.onGround = true
      // PM_Jump sets vz = JUMP_SPEED, FixupGravity takes half a step, the move uses it, the end of frame takes the other half.
      let vz = JUMP_SPEED
      let z = FLOOR
      for (let i = 0; i < 4; i++) {
        const jump = i === 0
        if (!jump) vz -= GRAVITY * 0.5 * dt
        else vz -= GRAVITY * 0.5 * dt
        z += vz * dt
        vz -= GRAVITY * 0.5 * dt
        stepPlayer(bsp, m, { ...idle, jump }, MAXSPEED, dt)
        expect(Math.abs(m.vel[2] - vz)).toBeLessThan(VEL_TOL)
        expect(Math.abs(m.pos[2] - z)).toBeLessThan(POS_TOL)
      }
    })
    it('air strafe: wish speed is capped at 30 for the add, the accel term uses the full wish speed', () => {
      const m = newPlayerMove([X0, Y0, FLOOR + 400], 0)
      m.onGround = false
      // forward is +x at yaw 0: from rest the add is capped at 30, then 30 along wish is already reached.
      stepPlayer(bsp, m, fwd, MAXSPEED, dt)
      expect(Math.abs(m.vel[0] - Math.min(10 * MAXSPEED * dt, 30))).toBeLessThan(VEL_TOL)
      stepPlayer(bsp, m, fwd, MAXSPEED, dt)
      expect(Math.abs(m.vel[0] - 30)).toBeLessThan(VEL_TOL)
    })
  })
}
