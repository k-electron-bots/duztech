import { describe, expect, it } from 'vitest'
import { CONTENTS_EMPTY, CONTENTS_WATER, type Hull } from '../src/bsp'
import { loadArena } from '../src/maps/arena'
import { newPlayerMove, stepPlayer, type PlayerMove } from '../src/movement'

// Issue #43 PR 2 (row 1.11 bank exit / water-jump-out). Rig comment 7387921806: origin z = feet + 36.
// Setup: start (-1760, -988, -100 origin), pitch -20 (looking up), forward 250 held after tick 3, yaw 0 (+x
// toward the east trench wall, face x = -1664). Acceptance trace at 0.05; waterlevel exact.
const TOL = 0.05
// [tick, x, origin z, vx, vz, waterlevel]
const RIG: [number, number, number, number, number, number][] = [
  [48, -1700.1, -79.74, 188.27, 67.46, 2],
  [55, -1686.92, -75.01, 188.19, 67.7, 2],
  [56, -1685.12, -72.85, 180.66, 215.99, 2],
  [57, -1684.62, -70.69, 50.0, 215.99, 2],
  [60, -1683.12, -64.21, 50.0, 215.99, 2],
  [61, -1682.62, -62.05, 50.0, 215.99, 1],
  [67, -1680.03, -49.09, 0.0, 215.99, 1],
  [77, -1680.03, -27.49, 0.0, 215.99, 0],
  [78, -1679.53, -25.33, 50.0, 215.99, 0],
  [79, -1679.03, -23.21, 50.0, 207.99, 0],
  [84, -1676.53, -13.81, 50.0, 167.99, 0],
  [102, -1667.53, 3.46, 50.0, 23.99, 0],
  [108, -1664.53, 3.46, 50.0, -23.99, 0],
  [138, -1648.11, -27.96, 96.84, 0.0, 0],
]

function runBankExit() {
  const map = loadArena()
  const m = newPlayerMove([-1760, -988, -100 - 36], 0)
  // The rig log's tick 1 follows one spawn tick: one no-input sink tick already ran (fits x, z and vz at 0.05).
  stepPlayer(
    map.bsp,
    m,
    { forward: 0, side: 0, jump: false, duck: false, walk: false, yaw: 0, pitch: -20 },
    250,
  )
  const out = new Map<number, number[]>()
  for (let t = 1; t <= 140; t++) {
    const fwd = t >= 3 ? 0.625 : 0
    stepPlayer(
      map.bsp,
      m,
      { forward: fwd, side: 0, jump: false, duck: false, walk: false, yaw: 0, pitch: -20 },
      250,
    )
    out.set(t, [m.pos[0], m.pos[2] + 36, m.vel[0], m.vel[2], m.waterLevel])
  }
  return out
}

describe('bank exit: swim up the east trench wall and climb out (acceptance trace)', () => {
  const out = runBankExit()
  for (const [f, x, z, vx, vz, wl] of RIG) {
    it(`tick ${f}`, () => {
      const o = out.get(f) as number[]
      expect(Math.abs((o[0] as number) - x)).toBeLessThanOrEqual(TOL)
      expect(Math.abs((o[1] as number) - z)).toBeLessThanOrEqual(TOL)
      expect(Math.abs((o[2] as number) - vx)).toBeLessThanOrEqual(TOL)
      expect(Math.abs((o[3] as number) - vz)).toBeLessThanOrEqual(TOL)
      expect(o[4]).toBe(wl)
    })
  }
})

// Trigger conditions (source pm_shared.cpp:2832-2895, rig comment 7387921806). The east wall face is
// x = -1664; feet z -110 puts the player at waterlevel 2 (waist wet, eyes dry).
const CMD = { forward: 0.625, side: 0, jump: false, duck: false, walk: false, yaw: 0, pitch: -20 }
function atWall(zFeet: number, vel: [number, number, number]) {
  const map = loadArena()
  const m = newPlayerMove([-1685, -988, zFeet], 0)
  m.vel = vel
  return { map, m }
}
describe('bank exit: waterjump trigger conditions', () => {
  it('triggers at waterlevel 2 facing a near-vertical wall: vz kicks and xy pins into the wall', () => {
    const { map, m } = atWall(-110, [180, 0, 60])
    stepPlayer(map.bsp, m, CMD, 250)
    expect(m.waterJump).toBe(2000) // the full 2000 ms run starts on the trigger tick
    expect(m.vel[2]).toBeGreaterThan(200) // 225 less one friction tick
    stepPlayer(map.bsp, m, CMD, 250)
    expect(m.vel[0]).toBeCloseTo(50, 5) // -50 x wall normal, into the wall
  })
  it('does not trigger at waterlevel 1 (wading)', () => {
    const { map, m } = atWall(-80, [180, 0, 60])
    stepPlayer(map.bsp, m, CMD, 250)
    expect(m.waterJump).toBe(0)
  })
  it('does not trigger while moving backwards away from the wall', () => {
    const { map, m } = atWall(-110, [-100, 0, 60])
    stepPlayer(map.bsp, m, CMD, 250)
    expect(m.waterJump).toBe(0)
  })
  it('does not trigger while sinking fast (vz < -180), but -150 is inside the window', () => {
    const slow = atWall(-110, [180, 0, -200])
    stepPlayer(slow.map.bsp, slow.m, CMD, 250)
    expect(slow.m.waterJump).toBe(0)
    const ok = atWall(-110, [180, 0, -150])
    stepPlayer(ok.map.bsp, ok.m, CMD, 250)
    expect(ok.m.waterJump).toBeGreaterThan(0)
  })
  it('a fresh jump press on the trigger tick does not clobber the 225 kick with the 100 swim-up', () => {
    // The rig never measured this combination (reference order unmeasured, recorded in row 1.11): the
    // waterjump trigger must win, else the climb runs at ~96 and never makes the bank.
    const { map, m } = atWall(-110, [180, 0, 60])
    stepPlayer(map.bsp, m, { ...CMD, jump: true }, 250)
    expect(m.waterJump).toBe(2000) // triggered
    expect(m.vel[2]).toBeGreaterThan(200) // 225 less one friction tick, not the 100 swim-up impulse
  })
  it('does not trigger at waterlevel 3 (eyes wet)', () => {
    const { map, m } = atWall(-130, [180, 0, 60])
    stepPlayer(map.bsp, m, CMD, 250)
    expect(m.waterLevel).toBe(3) // precondition: eyes are under
    expect(m.waterJump).toBe(0)
  })
  it('a running waterjump holds vz constant (no gravity, no friction) and ends on a timer too', () => {
    const { map, m } = atWall(-110, [180, 0, 60])
    stepPlayer(map.bsp, m, CMD, 250)
    expect(m.waterJump).toBeGreaterThan(0)
    m.waterJump = 15 // simulate the 2000 ms cap nearly spent
    stepPlayer(map.bsp, m, CMD, 250)
    stepPlayer(map.bsp, m, CMD, 250)
    expect(m.waterJump).toBe(0)
  })
})

// A fake bsp pins what the arena geometry cannot: the probe start (origin z + 8, origin = feet + 36), the
// head-height clearance probe (origin + 36), the near-vertical normal bound (|z| < 0.1), and the movedir.
describe('bank exit: trigger probe geometry (fake bsp)', () => {
  interface TraceCall {
    start: number[]
    end: number[]
  }
  function fakeBsp(normal: [number, number, number], calls: TraceCall[]) {
    const hull = { offsetZ: 0, head: 0, nodes: [] } as unknown as Hull
    const stand = { offsetZ: 36, maxs: [16, 16, 36], head: 0, nodes: [] } as unknown as Hull
    const duck = { offsetZ: 18, maxs: [16, 16, 18], head: 0, nodes: [] } as unknown as Hull
    return {
      hulls: [hull, stand, hull, duck],
      pointContents: (_h: Hull, p: number[]) => (p[2] < -64 ? CONTENTS_WATER : CONTENTS_EMPTY),
      trace: (_h: Hull, start: number[], end: number[]) => {
        calls.push({ start: [...start], end: [...end] })
        const probe = end[0] - start[0] === 24 && end[1] === start[1] && end[2] === start[2]
        // the wall is there at the waist probe (z -66) and gone at head height (z -38): a bank
        if (probe && start[2] < -50)
          return { fraction: 0.5, normal, endPos: end, startSolid: false, inOpen: false }
        return { fraction: 1, normal: [0, 0, 1], endPos: end, startSolid: false, inOpen: true }
      },
    } as never
  }
  const feet: [number, number, number] = [-1685, -988, -110] // waist wet, eyes dry: waterlevel 2
  it('the probes run 24u along flat forward from origin z + 8 and origin + 36, and vz 225 / movedir -50 x normal', () => {
    const calls: TraceCall[] = []
    const m: PlayerMove = newPlayerMove(feet, 0)
    m.vel = [180, 0, 60]
    stepPlayer(fakeBsp([-1, 0, 0], calls), m, CMD, 250)
    const probes = calls.filter((c) => c.end[0] - c.start[0] === 24)
    expect(probes).toHaveLength(2)
    expect(probes[0]?.start[2]).toBeCloseTo(-110 + 36 + 8, 9) // origin + 8
    expect(probes[1]?.start[2]).toBeCloseTo(-110 + 36 + 36, 9) // origin + hull maxs z
    expect(m.waterJump).toBe(2000)
    expect(m.waterJumpDir[0]).toBe(50) // -50 x normal [-1,0,0]
    expect(m.waterJumpDir[1]).toBeCloseTo(0, 9)
  })
  it('a ducked swimmer probes from origin = feet + 18: waist at origin + 8, head at origin + hull maxs z (18)', () => {
    const calls: TraceCall[] = []
    const m: PlayerMove = newPlayerMove([-1685, -988, -86], 0)
    m.ducked = true
    m.ducking = true
    m.vel = [180, 0, 60]
    stepPlayer(fakeBsp([-1, 0, 0], calls), m, { ...CMD, duck: true }, 250)
    const probes = calls.filter((c) => c.end[0] - c.start[0] === 24)
    expect(probes).toHaveLength(2)
    expect(probes[0]?.start[2]).toBeCloseTo(-86 + 18 + 8, 9)
    expect(probes[1]?.start[2]).toBeCloseTo(-86 + 18 + 18, 9) // a standing 36 would give -46
  })
  it('no trigger when the head-height probe hits (a wall above the bank)', () => {
    const wall = {
      hulls: [
        { offsetZ: 0 },
        { offsetZ: 36, maxs: [16, 16, 36] },
        {},
        { offsetZ: 18, maxs: [16, 16, 18] },
      ],
      pointContents: (_h: Hull, p: number[]) => (p[2] < -64 ? CONTENTS_WATER : CONTENTS_EMPTY),
      trace: (_h: Hull, start: number[], end: number[]) =>
        end[0] - start[0] === 24
          ? { fraction: 0.5, normal: [-1, 0, 0], endPos: end, startSolid: false, inOpen: false }
          : { fraction: 1, normal: [0, 0, 1], endPos: end, startSolid: false, inOpen: true },
    } as never
    const m: PlayerMove = newPlayerMove(feet, 0)
    m.vel = [180, 0, 60]
    stepPlayer(wall, m, CMD, 250)
    expect(m.waterJump).toBe(0)
  })
  it('no trigger on a sloped plane (|normal z| >= 0.1)', () => {
    const m: PlayerMove = newPlayerMove(feet, 0)
    m.vel = [180, 0, 60]
    stepPlayer(fakeBsp([-0.97, 0, 0.24], []), m, CMD, 250) // 76 deg from vertical: above the bound
    expect(m.waterJump).toBe(0)
    const steep: PlayerMove = newPlayerMove(feet, 0)
    steep.vel = [180, 0, 60]
    stepPlayer(fakeBsp([-0.999, 0, 0.05], []), steep, CMD, 250) // near-vertical: triggers
    expect(steep.waterJump).toBe(2000)
  })
})
