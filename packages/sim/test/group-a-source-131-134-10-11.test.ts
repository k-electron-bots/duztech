import { describe, expect, it } from 'vitest'
import { loadArena } from '../src/maps/arena'
import { type PlayerBox, type UserCmd, newPlayerMove, stepPlayer } from '../src/movement'

/**
 * Group A verification, batch 2b-3: movement rows 1.131 (duck), 1.132 (PM_ClipVelocity wall slide),
 * 1.133/1.134 (player hulls), 1.10 (swim), 1.11 (water-jump-out). Label: reviewed (source-derived)
 * pending, never VERIFIED. Expected values come from ReGameDLL_CS regamedll/pm_shared/pm_shared.cpp
 * (PM_Duck 2072-2160 and PM_UnDuck 2031-2099, PM_ClipVelocity 562-603, PM_Accelerate 998-1036,
 * PM_Friction 1251, PM_WaterMove 1376-1488, PM_CheckWater 1544-1618, PM_Jump 2633-2740,
 * PM_CheckWaterJump 2832-2905, PM_PlayerMove 3290-3345) and pm_shared.h, or from recorded rig
 * numbers where the ledger names them. Nothing here reads a replica constant: the arithmetic is
 * redone in the test from the source formulas (sv_friction 4, sv_accelerate 5, 100 fps frames).
 */
const bsp = loadArena().bsp
const DT = 0.01
const FRICTION = 4
const ACCEL = 5
const STOPSPEED = 75

const cmd = (o: Partial<UserCmd> = {}): UserCmd => ({
  forward: 0,
  side: 0,
  jump: false,
  duck: false,
  walk: false,
  yaw: 0,
  pitch: 0,
  ...o,
})

/** One flat ground frame along a single axis, as PM_Friction then PM_Accelerate (source formulas). */
function groundSpeed(speed: number, wish: number): number {
  const control = speed < STOPSPEED ? STOPSPEED : speed
  const after = Math.max(0, speed - control * FRICTION * DT)
  const add = wish - after
  if (add <= 0) return after
  return after + Math.min(ACCEL * DT * wish, add)
}

describe('row 1.131 duck (PM_Duck, PM_UnDuck)', () => {
  const PIT: [number, number, number] = [-2300, -416, -64]

  it('PLAYER_DUCKING_MULTIPLIER 0.333 scales the (already maxspeed-clamped) command: ducked run plateau is 250 x 0.333', () => {
    const m = newPlayerMove(PIT)
    for (let i = 0; i < 150; i++) stepPlayer(bsp, m, cmd({ forward: 1, duck: true }), 250)
    expect(Math.hypot(m.vel[0], m.vel[1])).toBeCloseTo(250 * 0.333, 6)
  })

  it('the release frame is still scaled (FL_DUCKING is set when PM_Duck scales the command), the next frame is not', () => {
    const m = newPlayerMove(PIT)
    for (let i = 0; i < 150; i++) stepPlayer(bsp, m, cmd({ forward: 1, duck: true }), 250)
    const w = 250 * 0.333
    stepPlayer(bsp, m, cmd({ forward: 1 }), 250)
    expect(Math.hypot(m.vel[0], m.vel[1])).toBeCloseTo(groundSpeed(w, w), 6)
    const after = groundSpeed(w, w)
    stepPlayer(bsp, m, cmd({ forward: 1 }), 250)
    expect(Math.hypot(m.vel[0], m.vel[1])).toBeCloseTo(groundSpeed(after, 250), 6)
  })

  it('a ducking key press scales the command from the press frame itself (bInDuck path), before the ducked flag sets', () => {
    const m = newPlayerMove(PIT)
    for (let i = 0; i < 60; i++) stepPlayer(bsp, m, cmd({ forward: 1, yaw: 90 }), 250)
    expect(Math.hypot(m.vel[0], m.vel[1])).toBeCloseTo(250, 6)
    stepPlayer(bsp, m, cmd({ forward: 1, yaw: 90, duck: true }), 250)
    expect(m.ducked).toBe(false)
    expect(Math.hypot(m.vel[0], m.vel[1])).toBeCloseTo(groundSpeed(250, 250 * 0.333), 6)
  })

  it('ground duck: the FL_DUCKING flag sets after the press frame plus a fixed run of frames (rig 12-03: 0.42 s)', () => {
    // Source TIME_TO_DUCK 0.4 gives 40 frames after the press frame at 10 ms; the binary rig measured
    // 0.42 s (ADR 0004) and the binary wins. Both are pinned so a change in either direction shows.
    const m = newPlayerMove(PIT)
    for (let i = 0; i < 30; i++) stepPlayer(bsp, m, cmd(), 250)
    let flagAt = -1
    for (let i = 1; i <= 60 && flagAt < 0; i++) {
      stepPlayer(bsp, m, cmd({ duck: true }), 250)
      if (m.ducked) flagAt = i
    }
    expect(flagAt).toBe(42)
  })

  it('duck in the air: FL_DUCKING at once, origin unchanged so the hull bottom (feet) rises by 18', () => {
    const jump = (duckAt: number) => {
      const m = newPlayerMove(PIT)
      for (let i = 0; i < 30; i++) stepPlayer(bsp, m, cmd(), 250)
      const z: number[] = []
      const ducked: boolean[] = []
      for (let i = 0; i < 40; i++) {
        stepPlayer(bsp, m, cmd({ jump: i === 0, duck: i >= duckAt }), 250)
        z.push(m.pos[2])
        ducked.push(m.ducked)
      }
      return { z, ducked }
    }
    const control = jump(1000)
    const ducking = jump(10)
    for (let i = 0; i < 10; i++) expect(ducking.z[i]).toBeCloseTo(control.z[i] as number, 9)
    expect(ducking.ducked[10]).toBe(true)
    expect((ducking.z[10] as number) - (control.z[10] as number)).toBeCloseTo(18, 6)
    expect((ducking.z[20] as number) - (control.z[20] as number)).toBeCloseTo(18, 6)
  })

  it('unduck is refused while the stand hull does not fit (trace at origin + 18 startsolid): stays FL_DUCKING', () => {
    // East-ledge header beam: duck hull 264..300 fits under the 304 roof, the stand hull (72) does not.
    const m = newPlayerMove([-1135, 543, 265])
    m.ducking = true
    m.ducked = true
    for (let i = 0; i < 30; i++) stepPlayer(bsp, m, cmd({ duck: true }), 250)
    for (let i = 0; i < 60; i++) stepPlayer(bsp, m, cmd(), 250)
    expect(m.ducked).toBe(true)
    expect(m.ducking).toBe(true)
  })
})

describe('row 1.132 PM_ClipVelocity wall slide', () => {
  const WALL_X = -2655.97
  // West wall, face normal (+1, 0, 0). Source per frame once pinned at the wall: PM_Friction on the
  // remaining slide speed, PM_Accelerate along the wish direction (cap addspeed), then PM_FlyMove
  // clips the into-wall component away with overbounce 1 (out = in - n x (in . n)), and a
  // component below STOP_EPSILON 0.1 becomes exactly 0.
  for (const deg of [30, 45, 60]) {
    it(`${deg} deg into the wall: tangential speed follows friction + accelerate + clip frame by frame`, () => {
      const yaw = 180 + deg
      const wd = [Math.cos((yaw * Math.PI) / 180), Math.sin((yaw * Math.PI) / 180)] as const
      const m = newPlayerMove([-2600, -416, -64])
      let pinned = -1
      for (let i = 0; i < 600 && pinned < 0; i++) {
        stepPlayer(bsp, m, cmd({ forward: 1, yaw }), 250)
        if (m.pos[0] <= WALL_X + 0.06 && Math.abs(m.vel[0]) < 0.01) pinned = i
      }
      expect(pinned).toBeGreaterThan(0)
      let vy = m.vel[1] as number
      for (let n = 0; n < 60; n++) {
        // oracle frame
        const control = Math.max(Math.abs(vy), STOPSPEED)
        let sy = Math.sign(vy) * Math.max(0, Math.abs(vy) - control * FRICTION * DT)
        const cur = sy * wd[1]
        const add = 250 - cur
        if (add > 0) sy += Math.min(ACCEL * DT * 250, add) * wd[1]
        vy = sy // the x part is clipped to 0 by PM_ClipVelocity against the wall normal
        stepPlayer(bsp, m, cmd({ forward: 1, yaw }), 250)
        expect(m.vel[1]).toBeCloseTo(vy, 6)
        expect(m.vel[0]).toBe(0)
        expect(m.pos[0]).toBeGreaterThanOrEqual(WALL_X - 0.05)
      }
    })
  }
})

describe('rows 1.133/1.134 player hulls (rig 12-04 numbers, geometry from the hull sizes)', () => {
  const FLOOR = -64
  const box = (x: number, y: number, id = 2, ducked = false): PlayerBox => ({
    id,
    pos: [x, y, FLOOR],
    ducked,
  })

  it('players are 32 wide boxes: a walk along +y stops at a 32.03 centre gap in y as well (not a circle)', () => {
    const m = newPlayerMove([-2300, -416, FLOOR])
    const b = box(-2300, -300)
    for (let i = 0; i < 200; i++)
      stepPlayer(bsp, m, cmd({ forward: 1, yaw: 90 }), 250, undefined, [b])
    const gap = b.pos[1] - m.pos[1]
    expect(gap).toBeGreaterThan(32.0)
    expect(gap).toBeLessThan(32.05)
  })

  it('two walkers heading at each other both stop with a 32.03 gap, neither is pushed or carried', () => {
    const a = newPlayerMove([-2400, -416, FLOOR], 0)
    const b = newPlayerMove([-2300, -416, FLOOR], 180)
    for (let i = 0; i < 300; i++) {
      // sequential like the game loop: each mover sees the other's current position
      const boxB: PlayerBox = { id: 2, pos: [...b.pos], ducked: false }
      stepPlayer(bsp, a, cmd({ forward: 1, yaw: 0 }), 250, undefined, [boxB])
      const boxA: PlayerBox = { id: 1, pos: [...a.pos], ducked: false }
      stepPlayer(bsp, b, cmd({ forward: 1, yaw: 180 }), 250, undefined, [boxA])
    }
    const gap = b.pos[0] - a.pos[0]
    expect(gap).toBeGreaterThan(32.0)
    expect(gap).toBeLessThan(32.1)
    expect(Math.hypot(a.vel[0], a.vel[1])).toBeLessThan(0.5)
    expect(Math.hypot(b.vel[0], b.vel[1])).toBeLessThan(0.5)
  })

  it('standing on a head: rests at head z + 72.03, grounded, no horizontal speed gained from the head', () => {
    const m = newPlayerMove([-2300, -416, FLOOR + 88], 0)
    const head = box(-2300, -416)
    for (let i = 0; i < 120; i++) stepPlayer(bsp, m, cmd(), 250, undefined, [head])
    expect(m.pos[2] - head.pos[2]).toBeGreaterThan(72.0)
    expect(m.pos[2] - head.pos[2]).toBeLessThan(72.05)
    expect(m.onGround).toBe(true)
    expect(m.groundEntity).toBe(2)
    expect(Math.hypot(m.vel[0], m.vel[1])).toBe(0)
  })
})

// PM_WaterMove redone from the source (pm_shared.cpp:1376-1488), free swimming, no geometry in reach.
interface Swimmer {
  p: [number, number, number]
  v: [number, number, number]
}
function srcWaterMove(
  s: Swimmer,
  c: { f: number; s: number; yaw: number; pitch: number },
  maxspeed: number,
) {
  const y = (c.yaw * Math.PI) / 180
  const p = (c.pitch * Math.PI) / 180
  // AngleVectors, pitch positive = looking down
  const fwd = [Math.cos(p) * Math.cos(y), Math.cos(p) * Math.sin(y), -Math.sin(p)]
  const right = [Math.sin(y), -Math.cos(y), 0]
  const wishvel = [0, 1, 2].map((i) => (fwd[i] as number) * c.f + c.s * (right[i] as number))
  if (!c.f && !c.s) wishvel[2] = (wishvel[2] as number) - 60
  let wishspeed = Math.hypot(...(wishvel as [number, number, number]))
  if (wishspeed > maxspeed) {
    for (let i = 0; i < 3; i++) wishvel[i] = (wishvel[i] as number) * (maxspeed / wishspeed)
    wishspeed = maxspeed
  }
  wishspeed *= 0.8
  const speed = Math.hypot(...s.v)
  let newspeed = 0
  if (speed) {
    newspeed = Math.max(0, speed - FRICTION * 1 * DT * speed)
    for (let i = 0; i < 3; i++) s.v[i] = (s.v[i] as number) * (newspeed / speed)
  }
  if (wishspeed < 0.1) return
  const addspeed = wishspeed - newspeed
  if (addspeed > 0) {
    const len = Math.hypot(...(wishvel as [number, number, number]))
    let accelspeed = ACCEL * 1 * DT * wishspeed
    if (accelspeed > addspeed) accelspeed = addspeed
    for (let i = 0; i < 3; i++)
      s.v[i] = (s.v[i] as number) + (accelspeed * (wishvel[i] as number)) / len
  }
  for (let i = 0; i < 3; i++) s.p[i] = (s.p[i] as number) + DT * (s.v[i] as number)
}

describe('row 1.10 swim (PM_WaterMove)', () => {
  const START: [number, number, number] = [-1800, -988, -150 - 36] // feet; centre -150, water to -64.5
  const cases: [string, { forward: number; side: number; yaw: number; pitch: number }][] = [
    ['no input: sinks toward 0.8 x 60 = 48', { forward: 0, side: 0, yaw: 0, pitch: 0 }],
    ['forward at pitch 0', { forward: 1, side: 0, yaw: 0, pitch: 0 }],
    ['forward looking 45 up (3D wish along the view)', { forward: 1, side: 0, yaw: 0, pitch: -45 }],
    ['forward looking 30 down', { forward: 1, side: 0, yaw: 90, pitch: 30 }],
    [
      'forward + side, diagonal command is clamped to maxspeed',
      { forward: 1, side: 1, yaw: 45, pitch: -20 },
    ],
    ['side only', { forward: 0, side: 1, yaw: 0, pitch: 0 }],
  ]
  for (const maxspeed of [250, 210]) {
    for (const [name, c] of cases) {
      it(`${name} (maxspeed ${maxspeed}): velocity and position match the source frame by frame`, () => {
        const m = newPlayerMove(START, c.yaw)
        const s: Swimmer = { p: [...START], v: [0, 0, 0] }
        for (let t = 0; t < 22; t++) {
          srcWaterMove(
            s,
            { f: c.forward * 400, s: c.side * 400, yaw: c.yaw, pitch: c.pitch },
            maxspeed,
          )
          stepPlayer(bsp, m, cmd({ ...c }), maxspeed)
          for (let i = 0; i < 3; i++) {
            expect(m.vel[i]).toBeCloseTo(s.v[i] as number, 6)
            expect(m.pos[i]).toBeCloseTo(s.p[i] as number, 6)
          }
          expect(m.waterLevel).toBe(3)
        }
      })
    }
  }

  it('first tick of no input is accelspeed 5 x 0.01 x 48 = 2.4 down; terminal speed is exactly 48 (addspeed binds)', () => {
    const m = newPlayerMove(START)
    stepPlayer(bsp, m, cmd(), 250)
    expect(m.vel[2]).toBeCloseTo(-2.4, 9)
    for (let i = 0; i < 40; i++) stepPlayer(bsp, m, cmd(), 250)
    expect(m.vel[2]).toBeCloseTo(-48, 9)
  })

  it('a jump press in water sets vz 100, then the same frame friction takes 4% (rig: 95.99)', () => {
    const m = newPlayerMove(START)
    stepPlayer(bsp, m, cmd({ jump: true }), 250)
    expect(m.vel[2]).toBeCloseTo(96, 1)
  })
})

describe('row 1.11 water-jump-out (PM_CheckWaterJump)', () => {
  // East trench bank (rig 12-04, 1.11): water surface z -64.5, bank wall face x = -1664, bank top -64.
  // origin = feet + 36 standing. PM_CheckWaterJump runs at waterlevel 2 only; the first trace is the
  // point hull from origin + 8, 24 u along flat forward; a near-vertical hit arms the check; the SECOND
  // trace from origin + hull maxs z (36 standing) must be clear, else no water jump.
  const step = (m: ReturnType<typeof newPlayerMove>, n: number, c: UserCmd) => {
    for (let i = 0; i < n; i++) stepPlayer(bsp, m, c, 250)
  }

  it('control (rig): centre 11 under the surface, 22 u from the bank: the jump arms with vz 225 and xy = -50 x the wall normal (rig vx 50 into the bank)', () => {
    const m = newPlayerMove([-1686, -988, -75.5 - 36], 0)
    m.vel = [188, 0, 67]
    step(m, 1, cmd({ forward: 1, pitch: -20 }))
    expect(m.waterJump).toBeGreaterThan(0)
    expect(m.waterJumpDir[0]).toBeCloseTo(50, 6) // -50 x the bank normal (-x): pushes into the bank (rig vx 50)
    expect(m.waterJumpDir[1]).toBeCloseTo(0, 6)
  })

  it('does not arm at waterlevel 3 (source gates on waterlevel == 2)', () => {
    const m = newPlayerMove([-1686, -988, -110 - 36], 0)
    step(m, 5, cmd({ forward: 1 }))
    expect(m.waterLevel).toBe(3)
    expect(m.waterJump).toBe(0)
  })

  // DIVERGENCE (found by this batch): the replica traces at feet + 8, the source at origin + 8
  // (feet + 44 standing). With the centre just under the surface the source's first trace is above
  // the bank top and misses, so no water jump.
  it.fails('centre 5 under the surface (bank top is below origin + 8): the source first trace misses, no water jump', () => {
    const m = newPlayerMove([-1684, -988, -69.5 - 36], 0)
    step(m, 1, cmd({ forward: 1 }))
    expect(m.waterLevel).toBe(2)
    expect(m.waterJump).toBe(0)
  })

  // DIVERGENCE (found by this batch): the replica never runs the second, head-height trace. Against
  // a wall that continues above the head the source does not arm the jump; the replica launches.
  it.fails('a wall that continues above head height does not arm the jump (second trace hits)', () => {
    const m = newPlayerMove([-1879, -520, -76 - 36], 0)
    m.waterLevel = 2
    let armed = false
    for (let i = 0; i < 30; i++) {
      stepPlayer(bsp, m, cmd({ forward: 1 }), 250)
      if (m.waterJump > 0) armed = true
    }
    expect(armed).toBe(false)
  })
})
