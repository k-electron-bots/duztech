import {
  ACCELERATE,
  AIR_ACCELERATE,
  AIR_WISH_CAP,
  BHOP_CAP_MULT,
  DT,
  DUCK_MULT,
  FRICTION,
  GRAVITY,
  HULL_DUCK,
  HULL_HALF,
  HULL_STAND,
  JUMP_SPEED,
  STEP_HEIGHT,
  STOP_SPEED,
  WALK_MULT,
} from './constants'
import { type Vec3, forwardOf, rightOf } from './vec'
import type { World } from './world'

export interface PlayerMove {
  pos: Vec3 // feet center
  vel: Vec3
  yaw: number
  pitch: number
  onGround: boolean
  ducked: boolean
  jumpHeld: boolean
}

export interface UserCmd {
  forward: number // -1..1
  side: number // -1..1 (+1 = right)
  jump: boolean
  duck: boolean
  walk: boolean
  yaw: number
  pitch: number
}

export const newPlayerMove = (pos: Vec3, yaw = 0): PlayerMove => ({
  pos: [...pos],
  vel: [0, 0, 0],
  yaw,
  pitch: 0,
  onGround: false,
  ducked: false,
  jumpHeld: false,
})

export const hullHeight = (ducked: boolean) => (ducked ? HULL_DUCK : HULL_STAND)

function hull(pos: Vec3, ducked: boolean): [Vec3, Vec3] {
  return [
    [pos[0] - HULL_HALF, pos[1] - HULL_HALF, pos[2]],
    [pos[0] + HULL_HALF, pos[1] + HULL_HALF, pos[2] + hullHeight(ducked)],
  ]
}

function friction(m: PlayerMove, dt: number): void {
  const speed = Math.hypot(m.vel[0], m.vel[1])
  if (speed < 0.1) return
  const control = speed < STOP_SPEED ? STOP_SPEED : speed
  const drop = control * FRICTION * dt
  const ns = Math.max(speed - drop, 0) / speed
  m.vel[0] *= ns
  m.vel[1] *= ns
}

function accelerate(
  m: PlayerMove,
  wishdir: [number, number],
  wishspeed: number,
  accel: number,
  dt: number,
): void {
  const cur = m.vel[0] * wishdir[0] + m.vel[1] * wishdir[1]
  const add = wishspeed - cur
  if (add <= 0) return
  const a = Math.min(accel * dt * wishspeed, add)
  m.vel[0] += a * wishdir[0]
  m.vel[1] += a * wishdir[1]
}

/** Move along one axis with collision; returns true if blocked. */
function moveAxis(w: World, m: PlayerMove, axis: 0 | 1 | 2, delta: number): boolean {
  const [mn, mx] = hull(m.pos, m.ducked)
  const { travel, hit } = w.sweepAxis(mn, mx, axis, delta)
  m.pos[axis] += travel
  return hit
}

function tryStepMove(w: World, m: PlayerMove, axis: 0 | 1, delta: number): void {
  const start: Vec3 = [...m.pos]
  const blocked = moveAxis(w, m, axis, delta)
  if (!blocked) return
  const afterSlide = m.pos[axis]
  if (!m.onGround) {
    m.vel[axis] = 0
    return
  }
  // Step up: raise, retry the remaining travel, drop back down.
  const saved: Vec3 = [...m.pos]
  m.pos[axis] = start[axis]
  const up: Vec3 = [...m.pos]
  moveAxis(w, m, 2, STEP_HEIGHT)
  const raised = m.pos[2] - up[2]
  moveAxis(w, m, axis, delta)
  moveAxis(w, m, 2, -(raised + 0.01))
  const progressed = Math.abs(m.pos[axis] - start[axis]) > Math.abs(afterSlide - start[axis]) + 0.01
  const ended = m.pos[2] >= start[2] - 0.001
  if (progressed && ended) return
  m.pos = saved
  m.vel[axis] = 0
}

export function checkGround(w: World, m: PlayerMove): void {
  if (m.vel[2] > 180) {
    m.onGround = false
    return
  }
  const [mn, mx] = hull(m.pos, m.ducked)
  const { hit } = w.sweepAxis(mn, mx, 2, -2)
  m.onGround = hit
}

/** One fixed tick of reference engine-style movement. maxSpeed comes from the held weapon. */
export function stepPlayer(w: World, m: PlayerMove, cmd: UserCmd, maxSpeed: number, dt = DT): void {
  m.yaw = cmd.yaw
  m.pitch = cmd.pitch
  checkGround(w, m)

  // Duck / unduck (instant; unduck needs headroom).
  if (cmd.duck && !m.ducked && m.onGround) m.ducked = true
  else if (!cmd.duck && m.ducked) {
    const [mn, mx] = hull(m.pos, false)
    if (!w.overlaps([mn[0], mn[1], mn[2] + 0.01], [mx[0], mx[1], mx[2]])) m.ducked = false
  }

  let speedCap = maxSpeed
  if (m.ducked) speedCap *= DUCK_MULT
  else if (cmd.walk) speedCap *= WALK_MULT

  const f = forwardOf(cmd.yaw, 0)
  const r = rightOf(cmd.yaw)
  let wx = f[0] * cmd.forward + r[0] * cmd.side
  let wy = f[1] * cmd.forward + r[1] * cmd.side
  const wl = Math.hypot(wx, wy)
  let wishspeed = Math.min(wl, 1) * speedCap
  if (wl > 0) {
    wx /= wl
    wy /= wl
  }
  const wishdir: [number, number] = [wx, wy]

  if (!cmd.jump) m.jumpHeld = false

  if (m.onGround) {
    if (cmd.jump && !m.jumpHeld) {
      // bhop slowdown (reference implementation PM_PreventMegaBunnyJumping) [R]
      const speed = Math.hypot(m.vel[0], m.vel[1])
      const cap = BHOP_CAP_MULT * maxSpeed
      if (speed > cap) {
        const k = (cap / speed) * 0.8
        m.vel[0] *= k
        m.vel[1] *= k
      }
      m.vel[2] = JUMP_SPEED
      m.onGround = false
      m.jumpHeld = true
    } else {
      friction(m, dt)
      accelerate(m, wishdir, wishspeed, ACCELERATE, dt)
      m.vel[2] = 0
    }
  }
  if (!m.onGround) {
    if (wishspeed > AIR_WISH_CAP) wishspeed = AIR_WISH_CAP
    accelerate(m, wishdir, wishspeed, AIR_ACCELERATE, dt)
    m.vel[2] -= GRAVITY * dt * 0.5
  }

  tryStepMove(w, m, 0, m.vel[0] * dt)
  tryStepMove(w, m, 1, m.vel[1] * dt)
  const hitZ = moveAxis(w, m, 2, m.vel[2] * dt)
  if (hitZ) m.vel[2] = 0
  if (!m.onGround) m.vel[2] -= GRAVITY * dt * 0.5
  checkGround(w, m)
  if (m.onGround && m.vel[2] < 0) m.vel[2] = 0
}
