import { describe, expect, it } from 'vitest'
import { ACCELERATE, DT, JUMP_SPEED } from '../src/constants'
import { type UserCmd, newPlayerMove, stepPlayer } from '../src/movement'
import { loadArena } from '../src/maps/arena'
import { type Bsp, CONTENTS_EMPTY, type Hull, type Trace } from '../src/bsp'
import type { Vec3 } from '../src/vec'

// Real map collision: flat pit floor at z=-64 around the west spawns; stairs rise at x -2150..-2000.
const bsp = loadArena().bsp
const FLOOR = -64
const START: [number, number, number] = [-2300, -416, FLOOR]
const world = () => bsp
const run: UserCmd = {
  forward: 1,
  side: 0,
  jump: false,
  duck: false,
  walk: false,
  yaw: 180,
  pitch: 0,
}
const idle: UserCmd = { ...run, forward: 0 }

describe('movement seam', () => {
  it('edge friction sweeps the full hull box from the feet: a 64u lip holds speed standing, fires ducked', () => {
    // Engine PM_Friction (pm_shared.cpp:1280-1288): probe start = the feet point (origin +
    // player_mins[usehull].z) 16u ahead along the velocity, 34 down, swept with the FULL hull box -
    // the box bottom reaches feet-70 standing, feet-52 ducked, and edge friction fires only when the
    // sweep finds nothing (fraction 1.0). The session-oracle lip near (-2063,-931) drops 64u to the
    // pit floor: standing the sweep hits (engine fraction 0.8235) and a 221 u/s run holds speed
    // (oracle holds 221.0 across it, session fixture f1547); ducked the 52u sweep misses and edge
    // friction x2 fires. A top-anchored probe (reach feet-34) fires in both cases.
    const lip: [number, number, number] = [-2062.94, -930.52, 0.03]
    const vel: [number, number, number] = [-75.5852, -207.6725, 0] // 221 u/s toward the pit
    const yaw = (Math.atan2(vel[1], vel[0]) * 180) / Math.PI
    const w = world()
    const m = newPlayerMove([...lip])
    for (let i = 0; i < 2; i++) stepPlayer(w, m, idle, 221) // settle on the floor
    m.vel = [...vel]
    for (let i = 0; i < 8; i++) {
      stepPlayer(w, m, { ...run, yaw }, 221)
      expect(Math.hypot(m.vel[0], m.vel[1])).toBeGreaterThan(219.5)
    }
    // Ducked the 52u sweep misses the 64u floor (fraction > 1, capped): edge friction x2 fires and
    // the run decays x0.92 per frame (203.3, 187.1, 172.1). Ordinary friction alone would give
    // x0.96 (212.2, 203.7, 195.8), so the per-frame pins die if edge friction stops firing. Ducked
    // sweep semantics are source-derived [R]: the oracle lip run is standing only.
    const d = newPlayerMove([...lip])
    for (let i = 0; i < 2; i++) stepPlayer(w, d, idle, 221)
    d.ducked = true
    d.vel = [...vel]
    const duckedSpeeds: number[] = []
    for (let i = 0; i < 3; i++) {
      stepPlayer(w, d, { ...run, yaw, duck: true }, 221)
      duckedSpeeds.push(Math.hypot(d.vel[0], d.vel[1]))
    }
    expect(duckedSpeeds[0]).toBeCloseTo(203.3, 1)
    expect(duckedSpeeds[1]).toBeCloseTo(187.1, 1)
    expect(duckedSpeeds[2]).toBeCloseTo(172.1, 1)
  })

  it('edge friction fires only on fraction 1: a lip just inside the box reach decays ordinarily', () => {
    // The sweep must find NOTHING (tr.fraction === 1). Ducked the box bottom starts 18u below the
    // feet and travels 34u, so over a floor 50u down the probe stops at fraction (50-18)/34 = 0.941
    // and ordinary friction applies (x0.96/frame); a >= 0.9 mutant fires edge friction (x0.92).
    const lipX = 0
    const DROP = 50
    const hulls = [
      { head: 0, nodes: new Int32Array(0), offsetZ: 0, mins: [0, 0, 0], maxs: [0, 0, 0] },
      { head: 0, nodes: new Int32Array(0), offsetZ: 36, mins: [-16, -16, -36], maxs: [16, 16, 36] },
      { head: 0, nodes: new Int32Array(0), offsetZ: 32, mins: [-32, -32, -32], maxs: [32, 32, 32] },
      { head: 0, nodes: new Int32Array(0), offsetZ: 18, mins: [-16, -16, -18], maxs: [16, 16, 18] },
    ] as Hull[]
    // Two flat floors meeting at a vertical lip: z = 0 before lipX, z = -DROP at and past it. In
    // clip space the floor plane for a hull sits at floor - hull.mins[2] (center coordinates).
    const fw = {
      hulls,
      pointContents: () => CONTENTS_EMPTY,
      trace: (hull: Hull, start: Vec3, end: Vec3): Trace => {
        const plane = (x: number) => (x < lipX ? 0 : -DROP) - (hull.mins[2] as number)
        const z0 = (start[2] as number) - plane(start[0] as number)
        const z1 = (end[2] as number) - plane(end[0] as number)
        const tr: Trace = {
          allSolid: false,
          startSolid: false,
          inOpen: true,
          inWater: false,
          fraction: 1,
          endPos: [...end],
          normal: [0, 0, 0],
          planeDist: 0,
        }
        if (z0 < 0) {
          tr.allSolid = true
          tr.startSolid = true
          tr.fraction = 0
          tr.endPos = [...start]
        } else if (z1 < 0) {
          const f = z0 / (z0 - z1)
          tr.fraction = f
          tr.endPos = [
            start[0] + f * (end[0] - start[0]),
            start[1] + f * (end[1] - start[1]),
            start[2] + f * (end[2] - start[2]),
          ]
          tr.normal = [0, 0, 1]
          tr.planeDist = tr.endPos[0] < lipX ? 0 : -DROP
        }
        return tr
      },
    } as unknown as Bsp
    const m = newPlayerMove([-15, 0, 0]) // the probe lands 16u ahead, past the lip at x 0
    for (let i = 0; i < 2; i++) stepPlayer(fw, m, idle, 221) // settle on the floor
    m.ducked = true
    m.vel = [221, 0, 0]
    stepPlayer(fw, m, { ...run, yaw: 0, duck: true }, 221)
    expect(Math.hypot(m.vel[0], m.vel[1])).toBeCloseTo(212.2, 1) // x0.96: ordinary friction only
  })

  it('lands on the floor from a drop and stays grounded', () => {
    const w = world()
    const m = newPlayerMove([...START.slice(0, 2), FLOOR + 40] as [number, number, number])
    for (let i = 0; i < 120; i++) stepPlayer(w, m, idle, 250)
    expect(m.pos[2]).toBeCloseTo(FLOOR, 1)
    expect(m.onGround).toBe(true)
  })

  it('accelerates toward max speed with a knife and never exceeds it on the ground', () => {
    const w = world()
    const m = newPlayerMove([...START])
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
    const m = newPlayerMove([...START])
    stepPlayer(w, m, idle, 250)
    stepPlayer(w, m, run, 250)
    // 5 * (1/100) * 250 = 12.5
    expect(ACCELERATE * DT * 250).toBeCloseTo(12.5, 3)
    expect(Math.abs(m.vel[0])).toBeCloseTo(12.5, 2)
  })

  it('walk (shift) caps speed at 0.52 of max', () => {
    const w = world()
    const m = newPlayerMove([...START])
    for (let i = 0; i < 120; i++) stepPlayer(w, m, { ...run, walk: true }, 250)
    expect(Math.hypot(m.vel[0], m.vel[1])).toBeCloseTo(130, 1)
  })

  it('friction brings a runner to a stop', () => {
    const w = world()
    const m = newPlayerMove([...START])
    for (let i = 0; i < 60; i++) stepPlayer(w, m, run, 250)
    for (let i = 0; i < 120; i++) stepPlayer(w, m, idle, 250)
    expect(Math.hypot(m.vel[0], m.vel[1])).toBeLessThan(1)
  })

  it('jump launches at ~268 u/s and peaks near 45 units', () => {
    const w = world()
    const m = newPlayerMove([...START])
    stepPlayer(w, m, idle, 250)
    stepPlayer(w, m, { ...idle, jump: true }, 250)
    expect(JUMP_SPEED).toBeCloseTo(268.33, 1)
    let peak = 0
    for (let i = 0; i < 80; i++) {
      stepPlayer(w, m, idle, 250)
      peak = Math.max(peak, m.pos[2] - FLOOR)
    }
    expect(peak).toBeGreaterThan(42)
    expect(peak).toBeLessThan(47)
  })

  it('climbs the real stair treads and is stopped by the boundary wall', () => {
    const w = world()
    const m = newPlayerMove([-2300, -416, FLOOR])
    for (let i = 0; i < 200; i++) stepPlayer(w, m, { ...run, yaw: 0 }, 250)
    expect(m.pos[2]).toBeGreaterThan(FLOOR + 20)
    expect(m.onGround).toBe(true)
    const m2 = newPlayerMove([...START])
    for (let i = 0; i < 400; i++) stepPlayer(w, m2, run, 250)
    expect(m2.pos[0]).toBeGreaterThanOrEqual(-3088 + 16 - 0.1)
  })

  it('air strafing gains speed beyond the ground cap', () => {
    const w = world()
    const m = newPlayerMove([...START])
    for (let i = 0; i < 60; i++) stepPlayer(w, m, run, 250)
    stepPlayer(w, m, { ...run, jump: true }, 250)
    const start = Math.hypot(m.vel[0], m.vel[1])
    // Optimal-ish strafe: keep the wish direction 85 degrees off the velocity direction.
    let best = start
    for (let i = 0; i < 40 && !m.onGround; i++) {
      const velAngle = (Math.atan2(m.vel[1], m.vel[0]) * 180) / Math.PI
      stepPlayer(w, m, { ...idle, side: -1, forward: 0, yaw: velAngle - 5 }, 250)
      best = Math.max(best, Math.hypot(m.vel[0], m.vel[1]))
    }
    expect(best).toBeGreaterThan(start + 10)
  })

  it('crouching cuts speed to 0.333 and shrinks the hull', () => {
    const w = world()
    const m = newPlayerMove([...START])
    stepPlayer(w, m, idle, 250)
    for (let i = 0; i < 120; i++) stepPlayer(w, m, { ...run, duck: true }, 250)
    expect(m.ducked).toBe(true)
    expect(Math.hypot(m.vel[0], m.vel[1])).toBeCloseTo(83.25, 1)
  })
})

describe('ground duck state machine (reference harness traces 6 and 7, ADR 0004)', () => {
  const duckCmd: UserCmd = { ...idle, duck: true }

  it('standing duck: ducked flag lands 0.42 s after the press, feet never move', () => {
    const w = world()
    const m = newPlayerMove([...START])
    for (let i = 0; i < 10; i++) stepPlayer(w, m, idle, 250)
    stepPlayer(w, m, duckCmd, 250)
    expect(m.ducking).toBe(true)
    expect(m.ducked).toBe(false)
    for (let i = 0; i < 40; i++) stepPlayer(w, m, duckCmd, 250)
    expect(m.ducked).toBe(false) // 0.41 s in: still not flagged
    stepPlayer(w, m, duckCmd, 250)
    expect(m.ducked).toBe(true) // snap at 0.42 s
    expect(m.pos[2]).toBeCloseTo(FLOOR, 3)
    // release after the snap: no pop, stays on the floor
    for (let i = 0; i < 5; i++) stepPlayer(w, m, idle, 250)
    expect(m.ducked).toBe(false)
    expect(m.ducking).toBe(false)
    expect(m.pos[2]).toBeCloseTo(FLOOR, 3)
    expect(m.onGround).toBe(true)
  })

  it('releasing duck before the snap pops the player 18 into the air', () => {
    const w = world()
    const m = newPlayerMove([...START])
    for (let i = 0; i < 10; i++) stepPlayer(w, m, idle, 250)
    for (let i = 0; i < 30; i++) stepPlayer(w, m, duckCmd, 250) // 0.3 s < 0.42 s
    expect(m.ducked).toBe(false)
    stepPlayer(w, m, idle, 250)
    expect(m.ducking).toBe(false)
    expect(m.pos[2]).toBeCloseTo(FLOOR + 18, 1)
    expect(m.onGround).toBe(false)
    for (let i = 0; i < 30; i++) stepPlayer(w, m, idle, 250)
    expect(m.pos[2]).toBeCloseTo(FLOOR, 1) // falls back
    expect(m.onGround).toBe(true)
  })

  it('duck while running decays speed toward maxSpeed x 0.333', () => {
    const w = world()
    const m = newPlayerMove([...START])
    for (let i = 0; i < 90; i++) stepPlayer(w, m, run, 250)
    expect(Math.hypot(m.vel[0], m.vel[1])).toBeCloseTo(250, 1)
    const duckRun: UserCmd = { ...run, duck: true }
    for (let i = 0; i < 40; i++) stepPlayer(w, m, duckRun, 250)
    expect(Math.hypot(m.vel[0], m.vel[1])).toBeCloseTo(250 * 0.333, 1)
  })

  it('jumping mid ground-duck applies the 18 rise on the next frame', () => {
    const w = world()
    const m = newPlayerMove([...START])
    for (let i = 0; i < 10; i++) stepPlayer(w, m, idle, 250)
    for (let i = 0; i < 5; i++) stepPlayer(w, m, duckCmd, 250)
    const jumpDuck: UserCmd = { ...duckCmd, jump: true }
    stepPlayer(w, m, jumpDuck, 250)
    expect(m.onGround).toBe(false)
    expect(m.ducked).toBe(false) // flag and rise land next frame
    expect(m.pos[2]).toBeLessThan(FLOOR + 18)
    stepPlayer(w, m, jumpDuck, 250)
    expect(m.ducked).toBe(true)
    expect(m.pos[2]).toBeGreaterThan(FLOOR + 18)
  })
})
