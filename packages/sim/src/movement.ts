import { type Bsp, CONTENTS_SOLID, CONTENTS_WATER, type Hull } from './bsp'
import {
  ACCELERATE,
  AIR_ACCELERATE,
  DT,
  DUCK_MULT,
  EDGE_FRICTION,
  EDGE_FRICTION_DROP,
  EYE_DUCK,
  EYE_STAND,
  FRICTION,
  GRAVITY,
  JUMP_SPEED,
  MEGA_BUNNY_CAP_MULT,
  MEGA_BUNNY_SCALE,
  STEP_HEIGHT,
  STOP_SPEED,
  WALK_MULT,
} from './constants'
import { forwardOf, rightOf, type Vec3 } from './vec'

/**
 * Player movement ported from the original engine's pmove (PM_PlayerMove): categorize, duck, jump,
 * friction, walk/air move, fly-move with plane clipping, step-up. Traces use the map's exact clip hulls.
 * pos is the feet center. Unverified details are listed in ADR 0004 and checked by the reference harness.
 */
export interface PlayerMove {
  pos: Vec3 // feet center
  vel: Vec3
  yaw: number
  pitch: number
  onGround: boolean
  ducked: boolean // FL_DUCKING: eye height and hitbox state; lags the duck key by ~0.4 s on the ground
  ducking: boolean // bInDuck: duck collision hull and duck speed scaling, from key press to unduck
  duckTime: number // ms left in the ground duck transition (engine flDuckTime)
  duckRise: boolean // jumping mid ground-duck: the +18 hull shrink lands on the next frame (PM_Duck runs before PM_Jump)
  jumpHeld: boolean // jump button state of the previous frame (oldbuttons & IN_JUMP)
  // Post-jump slowdown timer in ms (the reference fuser2): set on every jump, decays by the frame
  // msec clamped at 0, scales ground speed while it runs. [R] pm_shared.cpp:2812-2820, :3121-3128.
  jumpSlow: number
  /** Downward speed (u/s, positive) tracked while airborne: the reference flFallVelocity. */
  fallVelocity: number
  /** Fall velocity of the landing that happened in the last step, 0 when the last step was not a landing. */
  landed: number
  /** 3D speed at a ground jump taken in the last step (PM_Jump's fvel, after the mega-bunny scale), 0 when none: drives the jump step sound. */
  jumpSpeed?: number
  /** Set on the tick a ground jump's impulse applies (the reference keys the air gait latch off
   * exactly this event, player.cpp:4513-4527); read and cleared per step by the game loop. */
  jumpedThisStep?: boolean
  /** 0 dry, 1 feet, 2 waist, 3 eyes in water (PM_CheckWater). Water movement runs at 2 and above. */
  waterLevel: number
  /** Water-jump-out at a bank: ms left while it runs (0 = not running). [R] pm_shared.cpp:2832-2895. */
  waterJump: number
  /** Forced horizontal velocity while the water jump runs: -50 x the wall normal. */
  waterJumpDir: Vec3
  /** Id of the player this one stands on (ground = that player's box top), else absent or null. */
  groundEntity?: number | null
  /** Hit-slowdown modifier (row 1.130, the reference m_flVelocityModifier): 1 normally, set by
   *  TakeDamageImpulse, recovers +0.01 per frame on the ground in PreThink. */
  velMod: number
}

export interface UserCmd {
  forward: number // -1..1
  side: number // -1..1 (+1 = right)
  up?: number // -1..1 swim up/down (+moveup / +movedown, x cl_upspeed); only read while swimming
  jump: boolean
  duck: boolean
  walk: boolean
  /** +attack button state; the movement layer reads it only for the stuck flail gate (pm_shared.cpp:1796). */
  attack?: boolean
  yaw: number
  pitch: number
  seed?: number // 0-255 bullet-spread seed, as the reference takes from each client command
}

export const newPlayerMove = (pos: Vec3, yaw = 0): PlayerMove => ({
  pos: [...pos],
  vel: [0, 0, 0],
  yaw,
  pitch: 0,
  onGround: false,
  ducked: false,
  ducking: false,
  duckTime: 0,
  duckRise: false,
  jumpHeld: false,
  jumpSlow: 0,
  fallVelocity: 0,
  landed: 0,
  jumpSpeed: 0,
  waterLevel: 0,
  waterJump: 0,
  waterJumpDir: [0, 0, 0],
  velMod: 1, // spawn/round restart resets the modifier (reference player.cpp:5853)
})

const MAX_VELOCITY = 2000
/** Water physics [R] pm_shared.cpp PM_WaterMove, fitted to rig traces (issue #43). */
const WATER_SINK = 60 // wish z when no input; x0.8 wishspeed scale gives the measured -47.99 rest sink
const WATER_WISH_SCALE = 0.8
const WATER_FRICTION = 4 // sv_friction x entity friction, whole 3D speed
const WATER_JUMP_VZ = 100 // swim up impulse on a jump press
const WATER_POINT_FEET = 1
const WATER_POINT_WAIST = 36 // standing origin

// Water-jump-out at a bank [R] pm_shared.cpp:2832-2895, rig comment on #43 (row 1.11): trigger needs
// waterlevel 2, a point-hull trace 24u ahead at origin z + 8 along flat forward hitting a near-vertical
// plane (|normal z| < 0.1) at ORIGIN + 8 (hull centre), a second clear trace from origin + hull maxs z, vz >= -180, and no backward motion. On trigger vz = 225 and xy is forced to
// -50 x the wall normal every tick; no gravity or friction while it runs; it ends when the waterlevel
// reaches 0 (one-tick lag) or after 2000 ms.
const WATERJUMP_TRACE_DIST = 24
const WATERJUMP_TRACE_Z = 8
const WATERJUMP_VZ = 225
const WATERJUMP_SPEED = 50
const WATERJUMP_MAX_MS = 2000
const WATERJUMP_MIN_VZ = -180
const WATERJUMP_MAX_NORMAL_Z = 0.1
const UP_SPEED = 320 // cl_upspeed stock default (the client binds +moveup / +movedown to ' and /)
const CL_SPEED = 400 // client forward/side speed (cl_forwardspeed / cl_sidespeed)
const WALK_THRESHOLD_NORMAL_Z = 0.7

/**
 * Another player as a solid box (rows 1.133/1.134, spec 006 slice 1). pos is its feet centre. The
 * reference treats players as solid hulls that hard-clip movement (rig 12-04: stop at a centre gap
 * of 32.04 = 2 x 16 + the 0.03125 trace epsilon, no push, teammates and enemies alike) and as
 * ground (rest at pos z + 72.02 standing). Dead players are not boxes (caller filters).
 */
export interface PlayerBox {
  id: number
  pos: Vec3
  ducked: boolean
}

interface Ctx {
  bsp: Bsp
  others: readonly PlayerBox[]
  m: PlayerMove
  dt: number
  hull: Hull
}

const hullFor = (bsp: Bsp, ducked: boolean): Hull => bsp.hulls[ducked ? 3 : 1] as Hull

/**
 * ENTITY domain (rows 1.325, player boxes): a player's collision box against another player is 72 tall standing and 50 tall ducked (mins -18, maxs +32,
 * util.h:86-87), feet-relative top 72 or 50. MEASURED with a runtime brush (rig duel/duck-hull: ducked passes a 52 ceiling, blocks 48 and 50). The world
 * collision of a ducked mover is the map's hull 3 (36 tall, bsp.ts), a separate domain; do not mix the two.
 */
const ENTITY_STAND_TOP = 72
const ENTITY_DUCK_TOP = 50
const entityTop = (ducked: boolean): number => (ducked ? ENTITY_DUCK_TOP : ENTITY_STAND_TOP)

const BOX_EPSILON = 0.03125 // the world trace's DIST_EPSILON: the hull stops this far off a face
const PLAYER_HALF_XY = 16
const INSIDE_TOL = 1e-4 // float slack: resting exactly at the epsilon face must not read as inside

/**
 * Trace the mover's hull (feet-origin segment) against one player box: the Minkowski sum of the two
 * hulls, so a point ray against x,y +-32 and z from (other feet - mover height) to (other feet +
 * other height). Returns the world-trace shape (fraction, normal) or null on a miss.
 */
function pointInBox(lo: Vec3, hi: Vec3, p: Vec3): boolean {
  for (let i = 0; i < 3; i++)
    if (
      !(
        (p[i] as number) > (lo[i] as number) + INSIDE_TOL &&
        (p[i] as number) < (hi[i] as number) - INSIDE_TOL
      )
    )
      return false
  return true
}

/** The mover's hull at `pos` overlaps player box b (the Minkowski inside test of boxTrace). */
function insidePlayerBox(c: Ctx, b: PlayerBox, pos: Vec3): boolean {
  const moverH = entityTop(c.hull === c.bsp.hulls[3])
  const otherH = entityTop(b.ducked)
  const lo: Vec3 = [b.pos[0] - 2 * PLAYER_HALF_XY, b.pos[1] - 2 * PLAYER_HALF_XY, b.pos[2] - moverH]
  const hi: Vec3 = [b.pos[0] + 2 * PLAYER_HALF_XY, b.pos[1] + 2 * PLAYER_HALF_XY, b.pos[2] + otherH]
  return pointInBox(lo, hi, pos)
}

/**
 * PM_CheckStuck's player-overlap escape (pm_shared.cpp:1794-1824): stuck inside another player and
 * pressing jump, duck or attack (cmd.buttons & (IN_JUMP|IN_DUCK|IN_ATTACK), blocking physent a
 * player), the engine grid-searches z = 0..72 step 18 (outer loop), then x then y in {-8,0,+8},
 * and teleports the origin to the first spot where PM_TestPlayerPosition reports free. Runs once
 * per move frame before categorizing, as the reference runs PM_CheckStuck at the top of
 * PM_PlayerMove (:3185-3193). NOT PORTED: the 54-entry stuck table (:1693-1791) is +-0.125
 * network-precision nudges, dead code for the sim's exact origins; the client-only precision loop
 * (:1731-1760); the 0.05 s PM_CHECKSTUCK_MINTIME retry throttle (a successful teleport needs no
 * throttle). Approximation: the reference gates the flail on the FIRST stuck entity being a
 * player; the sim flails whenever any player box overlaps (world-plus-player double overlap is
 * unreachable at arena spawns).
 */
function flailUnstick(c: Ctx, cmd: UserCmd): void {
  if (!(cmd.jump || cmd.duck || cmd.attack)) return
  const m = c.m
  if (!c.others.some((b) => insidePlayerBox(c, b, m.pos))) return
  const o = c.hull.offsetZ
  for (let z = 0; z <= 72; z += 18)
    for (let x = -8; x <= 8; x += 8)
      for (let y = -8; y <= 8; y += 8) {
        const test: Vec3 = [m.pos[0] + x, m.pos[1] + y, m.pos[2] + z]
        if (c.others.some((b) => insidePlayerBox(c, b, test))) continue
        const tr = c.bsp.trace(
          c.hull,
          [test[0], test[1], test[2] + o],
          [test[0], test[1], test[2] + o],
        )
        if (tr.startSolid || tr.allSolid) continue
        m.pos = test
        return
      }
}

function boxTrace(c: Ctx, b: PlayerBox, from: Vec3, to: Vec3) {
  const moverH = entityTop(c.hull === c.bsp.hulls[3])
  const otherH = entityTop(b.ducked)
  const lo: Vec3 = [b.pos[0] - 2 * PLAYER_HALF_XY, b.pos[1] - 2 * PLAYER_HALF_XY, b.pos[2] - moverH]
  const hi: Vec3 = [b.pos[0] + 2 * PLAYER_HALF_XY, b.pos[1] + 2 * PLAYER_HALF_XY, b.pos[2] + otherH]
  if (pointInBox(lo, hi, from)) return { inside: true as const }
  let tmin = Number.NEGATIVE_INFINITY
  let tmax = Number.POSITIVE_INFINITY
  let axis = -1
  let sign = 0
  for (let i = 0; i < 3; i++) {
    const o = from[i] as number
    const d = (to[i] as number) - o
    const l = lo[i] as number
    const h = hi[i] as number
    if (d === 0) {
      if (o < l || o > h) return null
      continue
    }
    const t1 = (l - o) / d
    const t2 = (h - o) / d
    const tn = Math.min(t1, t2)
    if (tn > tmin) {
      tmin = tn
      axis = i
      sign = d > 0 ? -1 : 1
    }
    tmax = Math.min(tmax, Math.max(t1, t2))
  }
  if (axis < 0 || tmin > tmax || tmin < 0 || tmin > 1) return null
  // Back off BOX_EPSILON along the face normal (like the world trace), not along the ray: at a
  // shallow angle a ray-length epsilon leaves a gap short of the plane and sticks.
  const dAxis = Math.abs((to[axis] as number) - (from[axis] as number))
  const normal: Vec3 = [0, 0, 0]
  normal[axis] = sign
  return { inside: false as const, fraction: Math.max(0, tmin - BOX_EPSILON / dAxis), normal }
}

function ptrace(c: Ctx, from: Vec3, to: Vec3) {
  const o = c.hull.offsetZ
  const tr = c.bsp.trace(c.hull, [from[0], from[1], from[2] + o], [to[0], to[1], to[2] + o])
  tr.endPos = [tr.endPos[0], tr.endPos[1], tr.endPos[2] - o]
  let ent: number | undefined
  for (const b of c.others) {
    const h = boxTrace(c, b, from, to)
    if (!h) continue
    if (h.inside) {
      // Started inside a player: stuck. Only the flail grid resolves it (flailUnstick, ported
      // from PM_CheckStuck); without jump/duck/attack nothing moves the mover (rig: no push-out).
      return Object.assign(tr, {
        allSolid: true,
        startSolid: true,
        fraction: 0,
        endPos: [from[0], from[1], from[2]] as Vec3,
        normal: [0, 0, 0] as Vec3,
        ent: b.id,
        inBox: true,
      })
    }
    if (h.fraction < tr.fraction) {
      tr.fraction = h.fraction
      tr.normal = h.normal
      tr.allSolid = false
      tr.startSolid = false
      tr.endPos = [
        from[0] + (to[0] - from[0]) * h.fraction,
        from[1] + (to[1] - from[1]) * h.fraction,
        from[2] + (to[2] - from[2]) * h.fraction,
      ]
      ent = b.id
    }
  }
  return Object.assign(tr, { ent, inBox: false })
}

export function clipVelocity(inV: Vec3, n: Vec3, out: Vec3, overbounce: number): void {
  const backoff = (inV[0] * n[0] + inV[1] * n[1] + inV[2] * n[2]) * overbounce
  for (let i = 0; i < 3; i++) {
    const v = (inV[i] as number) - (n[i] as number) * backoff
    out[i] = Math.abs(v) < 0.1 ? 0 : v
  }
}

function checkVelocity(m: PlayerMove): void {
  for (let i = 0; i < 3; i++) {
    const v = m.vel[i] as number
    m.vel[i] = Math.max(-MAX_VELOCITY, Math.min(MAX_VELOCITY, v))
  }
}

/**
 * Water level (0 dry, 1 feet, 2 waist, 3 eyes) for a player with feet at `pos`: PM_CheckWater. Contents at feet+1,
 * the hull centre and the eyes decide the level (hull 0 point contents). Water contents only: the arena map has no
 * slime or lava volumes, so a water-only check is sufficient here.
 */
export function waterLevelAt(bsp: Ctx['bsp'], pos: Vec3, ducked: boolean, eye: number): number {
  // Keyed on the settled duck flag (usehull 3 = FL_DUCKING), not the transition: PM_CheckWater indexes player_mins/maxs[usehull] (pm_shared.cpp:1563-1583) [R].
  const centre = ducked ? 18 : WATER_POINT_WAIST
  // The waterlevel-3 sample is origin + view_ofs[2], the RAMPING view offset (pm_shared.cpp:1592-1593 [R]), passed in as the feet-relative eye height.
  const eyes = eye
  const h0 = bsp.hulls[0] as Hull
  const wet = (dz: number) =>
    bsp.pointContents(h0, [pos[0], pos[1], pos[2] + dz]) === CONTENTS_WATER
  if (!wet(WATER_POINT_FEET)) return 0
  if (!wet(centre)) return 1
  return wet(eyes) ? 3 : 2
}

export function checkWater(c: Ctx): void {
  const m = c.m
  m.waterLevel = waterLevelAt(c.bsp, m.pos, m.ducked, eyeHeight(m))
}

export function categorize(c: Ctx): void {
  const m = c.m
  if (m.vel[2] > 180) {
    m.onGround = false
    return
  }
  const tr = ptrace(c, m.pos, [m.pos[0], m.pos[1], m.pos[2] - 2])
  // Overlapping a player: nothing resolves (rig 12-04), so the ground state is left as it was.
  if (tr.inBox) return
  if (tr.normal[2] < WALK_THRESHOLD_NORMAL_Z || tr.fraction >= 1) {
    m.onGround = false
    m.groundEntity = null
  } else {
    m.onGround = true
    m.groundEntity = tr.ent ?? null
    if (!tr.startSolid && !tr.allSolid) m.pos = tr.endPos
  }
}

/** The reference fuser2 jump timer: PM_Jump sets fuser2 = 1315.789429f (pm_shared.cpp:2820); that float32 is
 * 1315.7894287109375, and the rig measured 1315.789428 ms. The row 1.304 timer-boundary audit records no
 * reachable boundary hazard from the sub-microsecond literal difference at 10 ms msec. [R] */
const JUMP_SLOW_MS = 1315.789428
/** PM_Duck press: flDuckTime = 1000 (pm_shared.cpp:2157). PM_ReduceTimers (:3101) takes cmd.msec off at the top of every frame, before PM_Duck. */
export const DUCK_TIME_MS = 1000
/** The ground duck finishes once flDuckTime is below 600. MEASURED strict at 600 on the rig (msec 10: press+41, 33: +13, 40: +11, 50: +9); the source writes <= at pm_shared.cpp:2164 (flDuckTime / 1000.0 <= 1.0 - TIME_TO_DUCK), boundary difference attributed to x87 extended precision in the -m32 oracle build [INFERRED]. */
const DUCK_FINISH_MS = 600

/**
 * View-height transition on the ground: 40 frames at 10 ms, smoothstep (3x^2 - 2x^3), from the press
 * frame. Harness-recorded (2g-duckview, 2026-12-03). The timer sits at 410 ms after the press frame.
 */
const DUCK_VIEW_START_MS = 1000
const DUCK_VIEW_MS = 400

/**
 * Feet-relative eye height. Standing 53 (view offset 17 above the hull centre 36) and ducked 30
 * (offset 12 above centre 18), both recorded. On the ground the view sinks along a smoothstep over
 * the duck transition; in the air the ducked flag is immediate. Unduck restores instantly.
 */
export function eyeHeight(m: Pick<PlayerMove, 'ducked' | 'ducking' | 'duckTime'>): number {
  if (m.ducked) return EYE_DUCK
  if (m.ducking && m.duckTime > 0) {
    const x = Math.max(0, Math.min(1, (DUCK_VIEW_START_MS - m.duckTime) / DUCK_VIEW_MS))
    const s = x * x * (3 - 2 * x)
    return EYE_STAND - (EYE_STAND - EYE_DUCK) * s
  }
  return EYE_STAND
}

/** TEST SEAM [U]: mutant switches for the hit-slowdown proof. Default off; only test files set them and reset them. */
export const moveSwitches = { noVelMod: false, noFrictionDrop: false }

function friction(c: Ctx): void {
  const m = c.m
  const speed = Math.hypot(m.vel[0], m.vel[1], m.vel[2])
  if (speed < 0.1) return
  let fr = FRICTION
  if (m.onGround) {
    // Edge friction (reference PM_Friction): when the hull probe 16u ahead along the velocity finds
    // no floor below the feet, friction is multiplied by sv_edgefriction. The multiplier is VERIFIED
    // for a standing 250 u/s run straight at a lip (2g edge recording); the probe semantics are
    // oracle-pinned (session f1547, below).
    const s2 = Math.hypot(m.vel[0], m.vel[1])
    if (s2 > 0) {
      const sx = m.pos[0] + (m.vel[0] / s2) * 16
      const sy = m.pos[1] + (m.vel[1] / s2) * 16
      // Engine PM_Friction (pm_shared.cpp:1280-1288): the probe START is the feet point (origin +
      // player_mins[usehull].z), 16u ahead and 34 down, swept with the FULL hull box - so the box
      // bottom reaches feet-70 standing (feet-52 ducked), and edge friction fires only when the
      // sweep finds nothing (fraction 1). Anchoring the box top at the feet reaches only feet-34:
      // over a floor 34 to 70 down it fires edge friction forever (oracle session f1547: floor 64
      // below the probe, engine fraction 0.8235, speed holds 221.0; the sim decayed x0.972/frame).
      const o = c.hull.offsetZ
      const tr = ptrace(c, [sx, sy, m.pos[2] - o], [sx, sy, m.pos[2] - o - EDGE_FRICTION_DROP])
      if (tr.fraction === 1) fr *= EDGE_FRICTION
    }
    const control = Math.max(speed, STOP_SPEED)
    const drop = moveSwitches.noFrictionDrop ? 0 : control * fr * c.dt
    const ns = Math.max(speed - drop, 0) / speed
    m.vel[0] *= ns
    m.vel[1] *= ns
    m.vel[2] *= ns
  }
}

function accelerate(m: PlayerMove, wd: Vec3, wishspeed: number, accel: number, dt: number): void {
  const cur = m.vel[0] * wd[0] + m.vel[1] * wd[1] + m.vel[2] * wd[2]
  const add = wishspeed - cur
  if (add <= 0) return
  const a = Math.min(accel * dt * wishspeed, add)
  for (let i = 0; i < 3; i++) m.vel[i] += a * (wd[i] as number)
}

function airAccelerate(
  m: PlayerMove,
  wd: Vec3,
  wishspeed: number,
  accel: number,
  dt: number,
): void {
  const wishspd = Math.min(wishspeed, 30)
  const cur = m.vel[0] * wd[0] + m.vel[1] * wd[1] + m.vel[2] * wd[2]
  const add = wishspd - cur
  if (add <= 0) return
  const a = Math.min(accel * wishspeed * dt, add)
  for (let i = 0; i < 3; i++) m.vel[i] += a * (wd[i] as number)
}

/** Slide move with up to 4 bumps; returns blocked flags (1 floor, 2 wall/step). */
function flyMove(c: Ctx): number {
  const m = c.m
  const primal: Vec3 = [...m.vel]
  let original: Vec3 = [...m.vel]
  const planes: Vec3[] = []
  let blocked = 0
  let timeLeft = c.dt
  let allFraction = 0
  for (let bump = 0; bump < 4; bump++) {
    if (m.vel[0] === 0 && m.vel[1] === 0 && m.vel[2] === 0) break
    const end: Vec3 = [
      m.pos[0] + timeLeft * m.vel[0],
      m.pos[1] + timeLeft * m.vel[1],
      m.pos[2] + timeLeft * m.vel[2],
    ]
    const tr = ptrace(c, m.pos, end)
    allFraction += tr.fraction
    if (tr.allSolid) {
      m.vel = [0, 0, 0]
      return 4
    }
    if (tr.fraction > 0) {
      m.pos = tr.endPos
      original = [...m.vel]
      planes.length = 0
    }
    if (tr.fraction === 1) break
    if (tr.normal[2] > WALK_THRESHOLD_NORMAL_Z) blocked |= 1
    if (tr.normal[2] === 0) blocked |= 2
    timeLeft -= timeLeft * tr.fraction
    if (planes.length >= 5) {
      m.vel = [0, 0, 0]
      break
    }
    planes.push(tr.normal)
    const nv: Vec3 = [0, 0, 0]
    let i = 0
    for (; i < planes.length; i++) {
      clipVelocity(original, planes[i] as Vec3, nv, 1)
      let j = 0
      for (; j < planes.length; j++) {
        if (j !== i) {
          const p = planes[j] as Vec3
          if (nv[0] * p[0] + nv[1] * p[1] + nv[2] * p[2] < 0) break
        }
      }
      if (j === planes.length) break
    }
    if (i !== planes.length) m.vel = [...nv]
    else {
      if (planes.length !== 2) {
        m.vel = [0, 0, 0]
        break
      }
      const a = planes[0] as Vec3
      const b = planes[1] as Vec3
      const cross: Vec3 = [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
      ]
      const d = cross[0] * m.vel[0] + cross[1] * m.vel[1] + cross[2] * m.vel[2]
      m.vel = [cross[0] * d, cross[1] * d, cross[2] * d]
    }
    if (m.vel[0] * primal[0] + m.vel[1] * primal[1] + m.vel[2] * primal[2] <= 0) {
      m.vel = [0, 0, 0]
      break
    }
  }
  if (allFraction === 0) m.vel = [0, 0, 0]
  return blocked
}

function walkMove(c: Ctx, wd: Vec3, wishspeed: number): void {
  const m = c.m
  m.vel[2] = 0
  accelerate(m, wd, wishspeed, ACCELERATE, c.dt)
  m.vel[2] = 0
  const spd = Math.hypot(m.vel[0], m.vel[1], m.vel[2])
  if (spd < 1) {
    m.vel = [0, 0, 0]
    return
  }
  const dest: Vec3 = [m.pos[0] + m.vel[0] * c.dt, m.pos[1] + m.vel[1] * c.dt, m.pos[2]]
  let tr = ptrace(c, m.pos, dest)
  if (tr.fraction === 1) {
    m.pos = tr.endPos
    return
  }
  const original: Vec3 = [...m.pos]
  const originalVel: Vec3 = [...m.vel]
  flyMove(c)
  const down: Vec3 = [...m.pos]
  const downVel: Vec3 = [...m.vel]
  m.pos = [...original]
  m.vel = [...originalVel]
  const upDest: Vec3 = [m.pos[0], m.pos[1], m.pos[2] + STEP_HEIGHT]
  tr = ptrace(c, m.pos, upDest)
  if (!tr.startSolid && !tr.allSolid) m.pos = tr.endPos
  flyMove(c)
  const downDest: Vec3 = [m.pos[0], m.pos[1], m.pos[2] - STEP_HEIGHT]
  tr = ptrace(c, m.pos, downDest)
  let useDown = false
  if (tr.normal[2] < WALK_THRESHOLD_NORMAL_Z) useDown = true
  else if (!tr.startSolid && !tr.allSolid) m.pos = tr.endPos
  if (!useDown) {
    const downDist = (down[0] - original[0]) ** 2 + (down[1] - original[1]) ** 2
    const upDist = (m.pos[0] - original[0]) ** 2 + (m.pos[1] - original[1]) ** 2
    useDown = downDist > upDist
  }
  if (useDown) {
    m.pos = down
    m.vel = downVel
  } else m.vel[2] = downVel[2] as number
}

/** 4%/tick water friction over the whole 3D speed. */
function waterFriction(c: Ctx): void {
  const m = c.m
  const speed = Math.hypot(m.vel[0], m.vel[1], m.vel[2])
  if (speed >= 0.1) {
    const ns = Math.max(0, speed - c.dt * speed * WATER_FRICTION)
    const k = ns / speed
    m.vel[0] *= k
    m.vel[1] *= k
    m.vel[2] *= k
  }
}

/**
 * PM_CheckWaterJump: automatic climb-out at a bank while swimming at waterlevel 2 into a near-vertical
 * wall. Returns true on the trigger tick (vz freshly set to 225; that tick still runs water friction and
 * no accel, which is why the rig reads 215.99 on the trigger tick and the carried xy is frictioned, not
 * yet forced).
 */
function tryWaterJump(c: Ctx, cmd: UserCmd): boolean {
  const m = c.m
  if (m.waterJump > 0 || m.waterLevel !== 2 || (m.vel[2] as number) < WATERJUMP_MIN_VZ) return false
  const fwd = forwardOf(cmd.yaw, 0) // flat forward: the trace runs at origin z + 8, level with the water
  if ((m.vel[0] as number) * fwd[0] + (m.vel[1] as number) * fwd[1] < 0) return false // moving backwards
  const h0 = c.bsp.hulls[0] as Hull
  const o = h0.offsetZ
  const sx = m.pos[0] as number
  const sy = m.pos[1] as number
  // The source origin is the hull centre: feet + hull offset (36 standing, 18 ducked).
  const originZ = (m.pos[2] as number) + c.hull.offsetZ
  const tr = c.bsp.trace(
    h0,
    [sx, sy, originZ + WATERJUMP_TRACE_Z + o],
    [
      sx + fwd[0] * WATERJUMP_TRACE_DIST,
      sy + fwd[1] * WATERJUMP_TRACE_DIST,
      originZ + WATERJUMP_TRACE_Z + o,
    ],
  )
  if (tr.fraction >= 1 || Math.abs(tr.normal[2]) >= WATERJUMP_MAX_NORMAL_Z) return false
  // Second trace (pm_shared.cpp:2886-2895): from origin + hull maxs z, the bank must be clear at head height.
  const headZ = originZ + (c.hull.maxs[2] as number)
  const up = c.bsp.trace(
    h0,
    [sx, sy, headZ + o],
    [sx + fwd[0] * WATERJUMP_TRACE_DIST, sy + fwd[1] * WATERJUMP_TRACE_DIST, headZ + o],
  )
  if (up.fraction < 1) return false
  m.waterJump = WATERJUMP_MAX_MS
  m.waterJumpDir = [tr.normal[0] * -WATERJUMP_SPEED, tr.normal[1] * -WATERJUMP_SPEED, 0]
  m.vel[2] = WATERJUMP_VZ
  return true
}

/** PM_WaterMove: 3D wish along the view (pitch matters), sink 60 with no input, x0.8 speed, 4% friction, accelerate. */
function waterMove(
  c: Ctx,
  cmd: UserCmd,
  fmove: number,
  smove: number,
  umove: number,
  maxSpeed: number,
): void {
  const m = c.m
  const f = forwardOf(cmd.yaw, cmd.pitch)
  const r = rightOf(cmd.yaw)
  const w: Vec3 = [
    f[0] * fmove + r[0] * smove,
    f[1] * fmove + r[1] * smove,
    f[2] * fmove + r[2] * smove,
  ]
  // Sink only when forward, side AND upmove are all zero; otherwise wishvel z += upmove (pm_shared.cpp:1395-1403).
  if (fmove === 0 && smove === 0 && umove === 0) w[2] -= WATER_SINK
  else w[2] += umove
  let wishspeed = Math.hypot(w[0], w[1], w[2])
  if (wishspeed > maxSpeed) {
    const k = maxSpeed / wishspeed
    w[0] *= k
    w[1] *= k
    w[2] *= k
    wishspeed = maxSpeed
  }
  wishspeed *= WATER_WISH_SCALE
  waterFriction(c)
  const add = wishspeed - Math.hypot(m.vel[0], m.vel[1], m.vel[2])
  if (add > 0) {
    const len = Math.hypot(w[0], w[1], w[2]) || 1
    const a = Math.min(ACCELERATE * c.dt * wishspeed, add)
    for (let i = 0; i < 3; i++) m.vel[i] += (a * (w[i] as number)) / len
  }
  flyMove(c)
}

function airMove(c: Ctx, wd: Vec3, wishspeed: number): void {
  airAccelerate(c.m, wd, wishspeed, AIR_ACCELERATE, c.dt)
  flyMove(c)
}

/** One movement frame. maxSpeed comes from the held weapon. */
export function stepPlayer(
  bsp: Bsp,
  m: PlayerMove,
  cmd: UserCmd,
  maxSpeed: number,
  dt = DT,
  others: readonly PlayerBox[] = [],
): void {
  m.yaw = cmd.yaw
  m.pitch = cmd.pitch
  m.jumpSlow = Math.max(0, m.jumpSlow - dt * 1000)
  m.jumpSpeed = 0
  m.jumpedThisStep = false
  // Hit-slowdown recovery (row 1.130, reference PreThink player.cpp:4777-4786): on the ground,
  // while the modifier is below 1 the frame increments it FIRST and then scales the whole
  // velocity by the already-incremented value; it is clamped at 1 once it crosses. Runs before
  // the movement step, reads the previous frame's on-ground flag, one step per sim tick
  // (TICK_RATE 100 matches the reference's 100 fps frame semantic).
  if (m.onGround) {
    if (m.velMod < 1 && !moveSwitches.noVelMod) {
      m.velMod += 0.01
      m.vel = [m.vel[0] * m.velMod, m.vel[1] * m.velMod, m.vel[2] * m.velMod]
    }
    if (m.velMod > 1) m.velMod = 1
  }
  // The world hull follows usehull (pm_shared.cpp:2152-2210): the STANDING hull through the whole ground transition (bInDuck, 400 ms), the duck hull from the
  // completion edge (FL_DUCKING), at once when airborne. Rig duck-hull cells measured with an ENTITY probe (row 1.325).
  const c: Ctx = { bsp, others, m, dt, hull: hullFor(bsp, m.ducked) }
  // PM_CheckStuck runs at the top of PM_PlayerMove, before PM_CategorizePosition and PM_Duck.
  flailUnstick(c, cmd)
  // The command scaling reads the duck state from before this frame's duck update (the reference
  // clamps the command in CheckParameters, before PM_Duck): the release frame is still scaled 0.333.
  const duckScaled = cmd.duck || m.ducking || m.ducked
  const wasAirborne = !m.onGround
  categorize(c)

  // Duck state machine, from the reference PM_Duck/PM_UnDuck (harness-verified, ADR 0004):
  // press starts a 400 ms timer and switches to the duck hull at once; in the air the feet also
  // rise 18 and the ducked flag sets immediately. On the ground the ducked flag sets only when
  // the timer expires; the feet stay put throughout. Release unducks with headroom: on the
  // ground the origin lifts 18, which pops the player 18 into the air if the timer had not yet
  // expired (the matching -18 snap never happened); in the air the feet drop 18.
  if (m.duckRise) {
    m.pos[2] += 18
    m.ducked = true
    m.duckRise = false
  }
  // PM_ReduceTimers runs before PM_Duck: the press frame itself takes nothing off the fresh 1000.
  if (m.duckTime > 0) m.duckTime = Math.max(0, m.duckTime - Math.round(dt * 1000))
  if (cmd.duck && !m.ducking && m.duckTime <= 0) {
    m.ducking = true
    m.duckTime = DUCK_TIME_MS
    if (!m.onGround) {
      m.pos[2] += 18
      m.ducked = true
    }
  }
  if (!cmd.duck && m.ducking) {
    const stand = hullFor(bsp, false)
    const lift = m.onGround ? (m.ducked ? 0 : 18) : -18
    const o = stand.offsetZ
    const tr = bsp.trace(
      stand,
      [m.pos[0], m.pos[1], m.pos[2] + lift + o],
      [m.pos[0], m.pos[1], m.pos[2] + lift + o],
    )
    if (!tr.startSolid) {
      m.ducking = false
      m.ducked = false
      m.duckTime = 0
      m.pos[2] += lift
      c.hull = stand
      // The reference re-categorizes after unduck: a pop off the floor gets air physics
      // in the same frame (no ground friction/acceleration on the way up).
      if (lift !== 0) categorize(c)
    }
  }

  // PM_Duck's finish check (pm_shared.cpp:2164) sits inside the IN_DUCK-held branch; a release tick takes
  // the else branch (PM_UnDuck, :2212) and never finishes, so a release at the timer boundary is always an
  // unfinished undock (+18 pop, oracle s3-l3 951 / s3-l4 1813 / s7-l3 1361 / s5-l3 672). Finish therefore
  // runs after the release handling, not before it.
  // Row 1.363: the finish checks are also gated on the HELD button. When a release is blocked (PM_UnDuck's
  // trace starts solid, e.g. the 80u ceiling box), the transition stays unfinished for as long as the button
  // is released - the reference never finishes it from the else branch, even after the timer crosses the
  // threshold on a released row (rig duck-release-blocked: H80-40 timer 600 -> 110 over 50 released rows,
  // H80-41 crossing ON the release row; both stay bInDuck=1, FL_DUCKING clear, origin pinned, n=2
  // byte-identical). A later re-press finishes at once, since the timer has already crossed.
  if (cmd.duck && m.ducking && !m.ducked && m.duckTime < DUCK_FINISH_MS && m.onGround)
    m.ducked = true
  // PM_Duck finishes at once when not on the ground (pm_shared.cpp:2164 `|| onground == -1`). PM_CategorizePosition runs before PM_Duck in the same
  // frame (:3196, :3224), so a walk off a ledge mid-transition finishes on the frame AFTER the first airborne row (rig duck-ledge, 5 cells, one row).
  // In the air the feet rise 18 with the hull shrink, as in the air press above (no origin change, :2166-2178 only adjusts on the ground).
  if (cmd.duck && m.ducking && !m.ducked && !m.onGround) {
    m.ducked = true
    m.pos[2] += 18
  }
  c.hull = hullFor(bsp, m.ducked)

  // Wish speed is capped at the weapon speed first, then walk (x0.52) and duck (x0.333) scale it.
  // Order and constants VERIFIED for a forward walk command and a diagonal run command (ADR 0004, 2g).
  let fmove = cmd.forward * CL_SPEED
  let smove = cmd.side * CL_SPEED
  let umove = (cmd.up ?? 0) * UP_SPEED
  // PM_CheckParameters (pm_shared.cpp:3025-3047): the clamp is over all three axes.
  const spd = Math.hypot(fmove, smove, umove)
  if (spd > maxSpeed && spd !== 0) {
    const r0 = maxSpeed / spd
    fmove *= r0
    smove *= r0
    umove *= r0
  }
  // Duck scales the command from key press (buttons & IN_DUCK || bInDuck || FL_DUCKING) of the prior state.
  const mult = (cmd.walk ? WALK_MULT : 1) * (duckScaled ? DUCK_MULT : 1)
  fmove *= mult
  smove *= mult
  umove *= mult
  const f = forwardOf(cmd.yaw, 0)
  const r = rightOf(cmd.yaw)
  let wx = f[0] * fmove + r[0] * smove
  let wy = f[1] * fmove + r[1] * smove
  let wishspeed = Math.hypot(wx, wy)
  if (wishspeed > 0) {
    wx /= wishspeed
    wy /= wishspeed
  }
  if (wishspeed > maxSpeed) wishspeed = maxSpeed
  const wd: Vec3 = [wx, wy, 0]

  checkWater(c)
  if (m.waterLevel >= 2 || m.waterJump > 0) {
    const triggered = tryWaterJump(c, cmd)
    if (m.waterJump > 0 && !triggered) {
      // Water-jump-out in progress: no gravity, no friction, xy forced to the stored movedir. It ends the
      // tick AFTER the waterlevel first reads 0 (one-tick lag, rig ticks 77-79), or when the 2000 ms run out.
      const stale = m.waterLevel
      m.vel[0] = m.waterJumpDir[0] as number
      m.vel[1] = m.waterJumpDir[1] as number
      flyMove(c)
      m.onGround = false
      checkVelocity(m)
      categorize(c)
      checkWater(c)
      m.waterJump -= dt * 1000
      if (stale === 0 || m.waterJump <= 0) m.waterJump = 0
      m.jumpHeld = cmd.jump
      m.landed = 0
      m.fallVelocity = 0
      return
    }
    // Swimming: no gravity. PM_Jump at waterlevel >= 2 sets the swim-up vz every frame the key is down, with no oldbuttons latch (pm_shared.cpp:2659-2675; rig #704 water-jump-rest and water-jump-fwd: 96.00 on every row after friction).
    // Not on the trigger tick: the waterjump already set vz 225 this tick and the impulse would clobber it to 100.
    if (!triggered && cmd.jump) {
      m.onGround = false
      m.vel[2] = WATER_JUMP_VZ
    }
    if (triggered) {
      // Trigger tick: friction over the fresh 225 and the carried xy, no accel, then move (rig tick 56).
      waterFriction(c)
      flyMove(c)
    } else {
      waterMove(c, cmd, fmove, smove, umove, maxSpeed)
    }
    m.onGround = false
    checkVelocity(m)
    categorize(c)
    checkWater(c)
    m.jumpHeld = cmd.jump
    m.landed = 0
    m.fallVelocity = 0
    return
  }
  // start-of-frame half gravity
  m.vel[2] -= GRAVITY * 0.5 * dt
  if (cmd.jump) {
    if (m.onGround && !m.jumpHeld) {
      // Jumping out of an unfinished ground duck: the hull shrink and ducked flag land on the
      // NEXT frame (the reference runs its duck update before the jump within a frame; trace6).
      if (m.ducking && !m.ducked) {
        m.duckRise = true
        m.duckTime = 0
      }
      const speed = Math.hypot(m.vel[0], m.vel[1])
      const cap = MEGA_BUNNY_CAP_MULT * maxSpeed
      if (speed > cap) {
        const k = (cap / speed) * MEGA_BUNNY_SCALE
        m.vel[0] *= k
        m.vel[1] *= k
      }
      m.jumpSpeed = Math.hypot(m.vel[0], m.vel[1], m.vel[2]) // PM_Jump fvel (pm_shared.cpp:2744)
      // A jump made while the timer still runs is lower by the same ratio, then the timer resets:
      // PM_Jump scales vz by (100 - fuser2*0.001*19)*0.01 and sets fuser2 (pm_shared.cpp:2812-2820). [R]
      m.vel[2] = JUMP_SPEED * (m.jumpSlow > 0 ? 1 - m.jumpSlow * 0.00019 : 1)
      m.jumpSlow = JUMP_SLOW_MS
      m.onGround = false
      m.jumpedThisStep = true
      m.vel[2] -= GRAVITY * 0.5 * dt // FixupGravity applies after jump in the same frame
    }
  }
  if (m.onGround) {
    m.vel[2] = 0
    friction(c)
    // PM_WalkMove:1059-1077 [R]: horizontal velocity scaled by (100 - fuser2*0.001*19)*0.01 before the
    // accelerate; the frame-level friction runs first. Air frames are unpenalized (no fuser2 block in
    // PM_AirMove). The REGAMEDLL_ADD stamina_restore_rate pow branch (:1065-1072) is inert at the stock
    // cvar default 0 (row 1.71) and is not ported.
    if (m.jumpSlow > 0) {
      const ratio = 1 - m.jumpSlow * 0.00019
      m.vel[0] *= ratio
      m.vel[1] *= ratio
    }
  }
  checkVelocity(m)
  if (m.onGround) walkMove(c, wd, wishspeed)
  else airMove(c, wd, wishspeed)
  categorize(c)
  checkWater(c)
  checkVelocity(m)
  // Entering water mid-frame (level 2+ after the move): the end-of-frame half gravity is not applied (rig frame 286).
  if (m.waterLevel < 2) m.vel[2] -= GRAVITY * 0.5 * dt
  if (m.onGround) m.vel[2] = 0
  m.jumpHeld = cmd.jump
  // Landing: the step that turns an airborne player grounded. The fall velocity is the downward
  // speed tracked at the end of the previous airborne step (before the floor clip zeroes vel[2]).
  // VERIFIED against the reference fall profile at 6 drop heights (docs/fidelity/fall-damage.md).
  m.landed = wasAirborne && m.onGround ? m.fallVelocity : 0
  if (!m.onGround) m.fallVelocity = Math.max(0, -m.vel[2])
}

export const SOLID = CONTENTS_SOLID
