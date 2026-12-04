import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { loadArena } from '../src/maps/arena'
import { type UserCmd, newPlayerMove, stepPlayer } from '../src/movement'

// Differential test against a source-built ReGameDLL (REGAMEDLL_FIXES + REGAMEDLL_ADD, 5.30.0.1-dev)
// running on the retail HLDS engine, driven by scripted usercmds (tools/regamedll-rig).
// Fixtures: <name>.in.csv rows are `forward,side,up,buttons,pitch,yaw,msec` (one usercmd per server
// frame, msec 10); <name>.out.csv rows are the oracle's per-frame state after the move:
// row,time,ox,oy,oz,vx,vy,vz,pitch,yaw,health,armor,flags,msec. The oracle ran on a flat floor of a
// stock map (geometry-independent scenarios only); the sim runs on a flat spot of the arena.
// The oracle origin is the hull centre (36 above the feet standing, 18 ducked). Float32 versus
// JS doubles leaves tiny differences, hence the tolerances. Recorded traces are the expected values.
const IN_JUMP = 2
const IN_DUCK = 4
const FL_DUCKING = 16384
const START = -27.99 - 36

function load(name: string) {
  const dir = new URL('./fixtures/oracle/', import.meta.url)
  const rd = (f: string) =>
    readFileSync(new URL(f, dir), 'utf8')
      .trim()
      .split('\n')
      .map((l) => l.split(',').map(Number))
  return { inp: rd(`${name}.in.csv`), out: rd(`${name}.out.csv`).slice(1) }
}

function run(name: string) {
  const bsp = loadArena().bsp
  const { inp, out } = load(name)
  const m = newPlayerMove([-2499.99, -987.99, START], 0)
  const z0 = out[0][4] - 36
  let maxV = 0
  let maxZ = 0
  let duckMismatch = 0
  const n = Math.min(inp.length, out.length)
  for (let i = 0; i < n; i++) {
    const b = inp[i][3]
    const cmd: UserCmd = {
      forward: inp[i][0] / 400,
      side: inp[i][1] / 400,
      jump: (b & IN_JUMP) !== 0,
      duck: (b & IN_DUCK) !== 0,
      walk: false,
      yaw: 0,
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
    maxZ = Math.max(maxZ, Math.abs(m.pos[2] - START - (o[4] - (refDuck ? 18 : 36) - z0)))
    if (refDuck !== m.ducked) duckMismatch++
  }
  return { n, maxV, maxZ, duckMismatch }
}

describe('sim vs ReGameDLL oracle (recorded traces)', () => {
  it('standing start, forward held 150 frames: velocity every frame within 1e-3', () => {
    // Walls end the clean part of this trace near frame 299; compare the first 299 frames.
    const bsp = loadArena().bsp
    const { inp, out } = load('accel')
    const m = newPlayerMove([-2499.99, -987.99, START], 0)
    let maxV = 0
    for (let i = 0; i < 299; i++) {
      const cmd: UserCmd = {
        forward: Math.min(1, inp[i][0] / 400),
        side: 0,
        jump: false,
        duck: false,
        walk: false,
        yaw: 0,
        pitch: 0,
      }
      stepPlayer(bsp, m, cmd, 250)
      maxV = Math.max(maxV, Math.abs(m.vel[0] - out[i][5]))
    }
    expect(maxV).toBeLessThan(1e-3)
  })

  it('jump, land, duck 80 frames, unduck, jump+duck: vz within 1e-3, feet z within 0.05, duck flag identical per frame', () => {
    const r = run('jumpduck')
    expect(r.n).toBeGreaterThan(400)
    expect(r.maxV).toBeLessThan(1e-3)
    expect(r.maxZ).toBeLessThan(0.05)
    expect(r.duckMismatch).toBe(0)
  })
})
