import { describe, expect, it } from 'vitest'
import { loadArena } from '../src/maps/arena'
import { newPlayerMove, stepPlayer } from '../src/movement'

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
  const out = new Map<number, number[]>()
  for (let t = 1; t <= 140; t++) {
    const fwd = t >= 3 ? 0.625 : 0
    stepPlayer(map.bsp, m, { forward: fwd, side: 0, jump: false, duck: false, walk: false, yaw: 0, pitch: -20 }, 250)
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
    expect(m.waterJump).toBeGreaterThan(0)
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
  it('does not trigger while sinking fast (vz < -180)', () => {
    const { map, m } = atWall(-110, [180, 0, -200])
    stepPlayer(map.bsp, m, CMD, 250)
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
