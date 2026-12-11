import { describe, expect, it } from 'vitest'
import { DT, GRAVITY, JUMP_SPEED } from '../src/constants'
import { type PlayerMove, type UserCmd, newPlayerMove, stepPlayer } from '../src/movement'
import { loadArena } from '../src/maps/arena'
import type { Vec3 } from '../src/vec'

// Jump penalty (stamina slowdown), source-read [R] from rehlds/ReGameDLL_CS pm_shared.cpp:
//  - PM_ReduceTimers (:3121-3128) decays fuser2 by cmd.msec, clamped at 0, FIRST in PM_PlayerMove (:3170).
//  - PM_Jump (:2812-2820) scales the jump's vertical velocity by (100 - fuser2*0.001*19)*0.01 when fuser2 > 0,
//    then sets fuser2 = 1315.789429 (:2820).
//  - PM_WalkMove (:1059-1077) scales horizontal velocity by the same ratio when fuser2 > 0, before the
//    accelerate; the frame-level PM_Friction (:3361) runs before PM_WalkMove (:3365). PM_AirMove has no
//    such block: air control is unpenalized.
//  - The REGAMEDLL_ADD stamina_restore_rate branch (:1065-1072, pow by frametime ratio) is inert at the
//    stock cvar default 0 (row 1.71) and is not ported.
// The constant: the source literal 1315.789429f is float32 1315.7894287109375; the sim keeps the
// rig-measured 1315.789428 (row 1.304 timer-boundary audit: no reachable boundary hazard at 10 ms msec).
const TIMER = 1315.789428
const RATIO = (t: number) => 1 - t * 0.00019 // (100 - t*0.001*19)*0.01, the source formula
// Per-frame gravity: half applied inside PM_Jump's fixup, half at the frame end.
const HALF_G = GRAVITY * 0.5 * DT // 4

const bsp = loadArena().bsp
const FLOOR = -64
const START: Vec3 = [-2300, -416, FLOOR]
const idle: UserCmd = {
  forward: 0,
  side: 0,
  jump: false,
  duck: false,
  walk: false,
  yaw: 180,
  pitch: 0,
}
const run: UserCmd = { ...idle, forward: 1 }

const settled = (): PlayerMove => {
  const m = newPlayerMove([...START])
  for (let i = 0; i < 3; i++) stepPlayer(bsp, m, idle, 250)
  if (!m.onGround) throw new Error('setup did not settle on the floor')
  return m
}
const hSpeed = (m: PlayerMove) => Math.hypot(m.vel[0], m.vel[1])

describe('jump penalty (stamina slowdown) [R pm_shared.cpp]', () => {
  it('a jump from an idle timer is unpenalized and sets the timer to the full 1315.789428 ms', () => {
    // PM_Jump: fuser2 is 0 after the frame's decay, so no vz scale; then fuser2 = TIMER.
    const m = settled()
    stepPlayer(bsp, m, { ...idle, jump: true }, 250)
    expect(m.jumpSlow).toBe(TIMER)
    expect(m.vel[2]).toBeCloseTo(JUMP_SPEED - 2 * HALF_G, 9) // 260.32815729997475
  })

  it('ground frames while the timer runs scale horizontal velocity by 1 - t*0.00019 after friction', () => {
    // PM_WalkMove:1059-1077, post-decay t = 990. Friction first: 200 -> 192 (control 200, drop 200*4*0.01).
    const penalized = settled()
    penalized.jumpSlow = 1000
    penalized.vel = [200, 0, 0]
    const plain = settled()
    plain.vel = [200, 0, 0]
    stepPlayer(bsp, penalized, idle, 250)
    stepPlayer(bsp, plain, idle, 250)
    expect(hSpeed(plain)).toBeCloseTo(192, 9)
    expect(hSpeed(penalized)).toBeCloseTo(192 * RATIO(990), 9) // 155.8848
  })

  it('air frames are not scaled: PM_AirMove has no fuser2 block', () => {
    const mk = (slow: number) => {
      const m = settled()
      m.jumpSlow = slow
      m.onGround = false
      m.pos = [START[0], START[1], FLOOR + 2]
      m.vel = [200, 0, 0]
      return m
    }
    const penalized = mk(500)
    const plain = mk(0)
    stepPlayer(bsp, penalized, idle, 250)
    stepPlayer(bsp, plain, idle, 250)
    expect(penalized.vel[0]).toBe(plain.vel[0])
    expect(penalized.vel[1]).toBe(plain.vel[1])
    expect(hSpeed(penalized)).toBe(200)
    expect(penalized.jumpSlow).toBe(490) // the timer still decays in the air
  })

  it('the timer decays by the frame msec and clamps at 0 (PM_ReduceTimers:3121-3128)', () => {
    const m = settled()
    m.onGround = false
    m.pos = [START[0], START[1], FLOOR + 2]
    m.jumpSlow = 25
    stepPlayer(bsp, m, idle, 250)
    expect(m.jumpSlow).toBe(15)
    stepPlayer(bsp, m, idle, 250)
    expect(m.jumpSlow).toBe(5)
    stepPlayer(bsp, m, idle, 250)
    expect(m.jumpSlow).toBe(0)
    stepPlayer(bsp, m, idle, 250)
    expect(m.jumpSlow).toBe(0)
  })

  it('a re-jump under a running timer is lower by the same ratio (the anti-bunnyhop, PM_Jump:2812-2820)', () => {
    // Decay first (500 -> 490), then vz = JUMP_SPEED * RATIO(490) and the timer resets to full.
    const m = settled()
    m.jumpSlow = 500
    stepPlayer(bsp, m, { ...idle, jump: true }, 250)
    expect(m.vel[2]).toBeCloseTo(JUMP_SPEED * RATIO(490) - 2 * HALF_G, 9)
    expect(m.jumpSlow).toBe(TIMER)
  })

  it('the decay runs before the jump within the frame: a 10 ms timer does not penalize the jump', () => {
    // PM_ReduceTimers is first in PM_PlayerMove: t = 10 -> 0, so vz is unpenalized; a flipped order
    // would give JUMP_SPEED * RATIO(10) - 8 = 259.81836... (0.51 u/s lower, far above fp noise).
    const m = settled()
    m.jumpSlow = 10
    stepPlayer(bsp, m, { ...idle, jump: true }, 250)
    expect(m.vel[2]).toBeCloseTo(JUMP_SPEED - 2 * HALF_G, 9)
    expect(m.jumpSlow).toBe(TIMER)
  })

  it('the ground scale fires before the accelerate, not after', () => {
    // From standstill the scale multiplies a zero velocity, so the first run frame reaches the bare
    // accelerate gain: ACCELERATE(5) * DT * 250 = 12.5 u/s. A scale-after-accelerate order would give
    // 12.5 * RATIO(990) = 10.14875.
    const m = settled()
    m.jumpSlow = 1000
    stepPlayer(bsp, m, run, 250)
    expect(hSpeed(m)).toBeCloseTo(12.5, 9)
  })

  it('a held landing keeps the penalty for the full timer: grounded speed at t, then recovery to 1', () => {
    // Integration over the real curve: land with 600 ms left, hold still; the per-frame ratio walks
    // 600, 590, ... so after 3 grounded idle frames the speed is 200*0.96^3 friction * prod RATIO.
    const m = settled()
    m.vel = [200, 0, 0]
    m.jumpSlow = 600
    let expected = 200
    const left = [590, 580, 570]
    for (const t of left) {
      stepPlayer(bsp, m, idle, 250)
      expected = expected * 0.96 * RATIO(t) // friction x0.96 at these speeds (control = speed)
      expect(hSpeed(m)).toBeCloseTo(expected, 9)
    }
  })
})
