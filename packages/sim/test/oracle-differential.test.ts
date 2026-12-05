import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { loadArena } from '../src/maps/arena'
import { type UserCmd, newPlayerMove, stepPlayer } from '../src/movement'

// Differential test against a source-built ReGameDLL (REGAMEDLL_FIXES + REGAMEDLL_ADD, 5.30.0.1-dev)
// running on the retail HLDS engine, driven by scripted usercmds. See fixtures/oracle/README.md for how
// the traces were produced. <name>.in.csv rows are `forward,side,up,buttons,pitch,yaw,msec` (one usercmd
// per server frame, msec 10); <name>.out.csv rows are the oracle's per-frame state after the move:
// row,time,ox,oy,oz,vx,vy,vz,pitch,yaw,health,armor,flags,msec. The oracle ran on a stock map (only
// geometry-independent stretches are compared); the sim runs on a flat spot of the arena.
// The oracle origin is the hull centre (36 above the feet standing, 18 ducked). x/y are compared as
// displacement from the first row. Float32 versus JS doubles leaves tiny differences, hence the tolerances.
const IN_JUMP = 2
const IN_DUCK = 4
const FL_DUCKING = 16384
// Both engines rest the hull 0.0312 above the floor (arena floor -28). Start the sim at that rest height.
const START = -27.9688 - 36
const X0 = -2499.99
const Y0 = -987.99

function load(name: string) {
  const dir = new URL('./fixtures/oracle/', import.meta.url)
  const rd = (f: string) =>
    readFileSync(new URL(f, dir), 'utf8')
      .trim()
      .split('\n')
      .map((l) => l.split(',').map(Number))
  return { inp: rd(`${name}.in.csv`), out: rd(`${name}.out.csv`).slice(1) }
}

function run(name: string, frames: number) {
  const bsp = loadArena().bsp
  const { inp, out } = load(name)
  const m = newPlayerMove([X0, Y0, START], 0)
  const o0 = out[0]
  let maxV = 0
  let maxXY = 0
  let maxZ = 0
  let duckMismatch = 0
  const n = Math.min(inp.length, out.length, frames)
  for (let i = 0; i < n; i++) {
    const b = inp[i][3]
    const cmd: UserCmd = {
      forward: Math.max(-1, Math.min(1, inp[i][0] / 400)),
      side: Math.max(-1, Math.min(1, inp[i][1] / 400)),
      jump: (b & IN_JUMP) !== 0,
      duck: (b & IN_DUCK) !== 0,
      walk: false,
      yaw: inp[i][5],
      pitch: 0,
    }
    stepPlayer(bsp, m, cmd, 250)
    const o = out[i]
    const refDuck = (o[12] & FL_DUCKING) !== 0
    maxV = Math.max(
      maxV,
      Math.abs(m.vel[0] - o[5]),
      Math.abs(m.vel[1] - o[6]),
      Math.abs(m.vel[2] - o[7]),
    )
    maxXY = Math.max(
      maxXY,
      Math.abs(m.pos[0] - X0 - (o[2] - o0[2])),
      Math.abs(m.pos[1] - Y0 - (o[3] - o0[3])),
    )
    maxZ = Math.max(maxZ, Math.abs(m.pos[2] - START - (o[4] - (refDuck ? 18 : 36) - (o0[4] - 36))))
    if (refDuck !== m.ducked) duckMismatch++
  }
  return { n, maxV, maxXY, maxZ, duckMismatch }
}

describe('sim vs ReGameDLL oracle (recorded traces)', () => {
  // Frame limits stop each comparison before the oracle meets map geometry the arena does not have.
  it('accel from rest, forward held (first 299 frames, then a wall)', () => {
    const r = run('accel', 299)
    expect(r.maxV).toBeLessThan(1e-3)
    expect(r.maxXY).toBeLessThan(1e-2)
  })

  it('jump, land, duck 80 frames, unduck, jump+duck: velocity, height, duck flag', () => {
    const r = run('jumpduck', 9999)
    expect(r.n).toBeGreaterThan(400)
    expect(r.maxV).toBeLessThan(1e-3)
    expect(r.maxZ).toBeLessThan(5e-3)
    expect(r.duckMismatch).toBe(0)
  })

  it('duck-walk (DUCK_MULT): crouched forward 100 frames, then unduck while walking', () => {
    const r = run('duckwalk', 9999)
    expect(r.n).toBe(200)
    expect(r.maxV).toBeLessThan(1e-3)
    expect(r.maxXY).toBeLessThan(5e-3)
    expect(r.duckMismatch).toBe(0)
  })

  it('friction decel from full speed to rest, then accelerate again', () => {
    const r = run('decel', 9999)
    expect(r.n).toBe(290)
    expect(r.maxV).toBeLessThan(1e-3)
    expect(r.maxXY).toBeLessThan(5e-3)
  })

  it('air strafe (AIR_ACCELERATE): jump with strafe and yaw turning, 99 frames', () => {
    // The oracle lands on a 32-unit ledge at frame 100; the arena has none. Frames 0-99 cover the
    // run-up, the jump and 48 airborne frames of strafing.
    const r = run('airstrafe', 100)
    expect(r.maxV).toBeLessThan(1e-3)
    expect(r.maxXY).toBeLessThan(5e-3)
    expect(r.maxZ).toBeLessThan(5e-3)
  })
})
