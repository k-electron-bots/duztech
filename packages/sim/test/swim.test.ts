import { describe, expect, it } from 'vitest'
import { loadArena } from '../src/maps/arena'
import { newPlayerMove, stepPlayer } from '../src/movement'

// Issue #43 (row 1.11 swim): water physics fitted to the reference rig. Rig values are origin z (feet + 36).
// Acceptance trace: spawn (-2500, -988, -28 origin) facing +x, forward 250 held from tick 3 for 330 ticks, nothing else.
const TOL = 0.05
// [frame, x, origin z, vx, vz, waterlevel]
const RIG: [number, number, number, number, number, number][] = [
  [262, -1891.48, -29.67, 208.54, -51.99, 1],
  [270, -1874.8, -36.39, 208.54, -115.99, 1],
  [282, -1849.77, -56.07, 208.54, -211.99, 1],
  [286, -1841.43, -65.19, 208.54, -239.99, 2],
  [290, -1833.89, -73.87, 177.12, -203.84, 2],
  [294, -1827.49, -81.24, 150.44, -173.13, 3],
  [298, -1821.99, -87.5, 132.96, -147.05, 3],
  [302, -1816.24, -92.82, 150.31, -124.89, 3],
  [310, -1802.91, -101.17, 177.37, -90.09, 3],
  [318, -1788.16, -107.2, 188.63, -64.99, 3],
  [330, -1764.99, -113.24, 195.82, -39.82, 3],
  [338, -1750.82, -115.9, 153.77, -28.72, 3],
]

function runTrench(release: number) {
  const map = loadArena()
  const m = newPlayerMove([-2500, -988, -64], 0)
  const out = new Map<number, number[]>()
  for (let t = 1; t <= 340; t++) {
    const fwd = t >= 3 && t <= release ? 0.625 : 0
    stepPlayer(
      map.bsp,
      m,
      { forward: fwd, side: 0, jump: false, duck: false, walk: false, yaw: 0, pitch: 0 },
      250,
    )
    out.set(t, [m.pos[0], m.pos[2] + 36, m.vel[0], m.vel[2], m.waterLevel])
  }
  return out
}

describe('swim: walk off the ledge into the trench (acceptance trace)', () => {
  const out = runTrench(332)
  for (const [f, x, z, vx, vz, wl] of RIG) {
    it(`frame ${f}`, () => {
      const o = out.get(f) as number[]
      expect(Math.abs((o[0] as number) - x)).toBeLessThanOrEqual(TOL)
      expect(Math.abs((o[1] as number) - z)).toBeLessThanOrEqual(TOL)
      expect(Math.abs((o[2] as number) - vx)).toBeLessThanOrEqual(TOL)
      expect(Math.abs((o[3] as number) - vz)).toBeLessThanOrEqual(TOL)
      expect(o[4]).toBe(wl)
    })
  }
})

const FEET = (originZ: number) => originZ - 36
const cmd = (o: Partial<{ forward: number; jump: boolean; pitch: number }> = {}) => ({
  forward: 0,
  side: 0,
  jump: false,
  duck: false,
  walk: false,
  yaw: 0,
  pitch: 0,
  ...o,
})

describe('swim constants (rig)', () => {
  const map = loadArena()
  it('forward 250 at pitch 0 from rest underwater: 10.00, 19.59, 28.81 ... plateau 199.99 (= 0.8 x 250)', () => {
    const m = newPlayerMove([-1800, -988, FEET(-150)], 0)
    const vx: number[] = []
    for (let t = 1; t <= 70; t++) {
      stepPlayer(map.bsp, m, cmd({ forward: 0.625 }), 250)
      vx.push(m.vel[0])
    }
    expect(vx[0]).toBeCloseTo(10.0, 1)
    expect(vx[1]).toBeCloseTo(19.59, 1)
    expect(vx[2]).toBeCloseTo(28.81, 1)
    expect(vx[3]).toBeCloseTo(37.66, 1)
    // the rig counts ticks from spawn; forward is held from tick 3, so rig tick T is press tick T - 2
    expect(vx[7]).toBeCloseTo(69.65, 1)
    expect(vx[17]).toBeCloseTo(130.09, 1)
    expect(vx[27]).toBeCloseTo(170.28, 1)
    expect(vx[37]).toBeCloseTo(197.0, 1)
    expect(vx[67]).toBeCloseTo(199.99, 1)
  })
  it('looking down 45 degrees while swimming forward: vx +141.4, vz -141.4, speed 200', () => {
    const m = newPlayerMove([-1800, -988, FEET(-100)], 0)
    for (let t = 1; t <= 80; t++) stepPlayer(map.bsp, m, cmd({ forward: 0.625, pitch: 45 }), 250)
    expect(m.vel[0]).toBeCloseTo(141.4, 0)
    expect(m.vel[2]).toBeCloseTo(-141.4, 0)
  })
  it('no input: sinks to a steady -47.99 (0.8 x 60) and rests on the trench floor at origin z -219.96', () => {
    const m = newPlayerMove([-1800, -988, FEET(-100)], 0)
    for (let t = 1; t <= 60; t++) stepPlayer(map.bsp, m, cmd(), 250)
    expect(m.vel[2]).toBeCloseTo(-47.99, 1)
    for (let t = 1; t <= 400; t++) stepPlayer(map.bsp, m, cmd(), 250)
    expect(m.pos[2] + 36).toBeCloseTo(-219.96, 1)
  })
  it('jump in water from rest at z -150: 95.99 on the press tick, 92.15, 88.47, then a decaying rise', () => {
    const m = newPlayerMove([-1800, -988, FEET(-150)], 0)
    for (let t = 1; t <= 3; t++) stepPlayer(map.bsp, m, cmd(), 250)
    m.vel = [0, 0, 0]
    const startZ = m.pos[2] + 36
    const vz: number[] = []
    let peak = -1e9
    for (let t = 0; t < 120; t++) {
      stepPlayer(map.bsp, m, cmd({ jump: true }), 250)
      vz.push(m.vel[2])
      peak = Math.max(peak, m.pos[2] + 36)
    }
    expect(vz[0]).toBeCloseTo(95.99, 1)
    expect(vz[1]).toBeCloseTo(92.15, 1)
    expect(vz[2]).toBeCloseTo(88.47, 1)
    expect(vz[3]).toBeCloseTo(84.93, 1)
    expect(vz[10]).toBeCloseTo(63.82, 0)
    expect(vz[20]).toBeCloseTo(35.85, 0)
    expect(vz[30]).toBeCloseTo(3.72, 0)
    // The absolute peak depends on how far the rig body had already sunk before the press (not recorded), so only the rise is pinned.
    expect(peak - startZ).toBeCloseTo(15.3, 0)
    expect(vz[70]).toBeCloseTo(-47.55, 0)
  })
  it('tap-jump held: one impulse only, decaying vz pinned for 20 ticks; a released re-press fires again', () => {
    const m = newPlayerMove([-1800, -988, FEET(-150)], 0)
    for (let t = 1; t <= 3; t++) stepPlayer(map.bsp, m, cmd(), 250)
    m.vel = [0, 0, 0]
    const held: number[] = []
    for (let t = 0; t < 20; t++) {
      stepPlayer(map.bsp, m, cmd({ jump: true }), 250)
      held.push(m.vel[2])
    }
    const PIN = [
      96.0, 92.16, 88.47, 84.93, 81.54, 78.28, 75.14, 72.14, 69.25, 66.48, 63.82, 61.27, 58.82,
      56.47, 54.21, 52.04, 49.96, 47.92, 44.01, 39.85,
    ]
    for (let t = 0; t < 20; t++) expect(held[t]).toBeCloseTo(PIN[t] as number, 1)
    // hold-off: still held at +17/+18, and the vz keeps decaying (no re-boost while the key is down)
    expect(held[17] as number).toBeLessThan(held[16] as number)
    expect(held[18] as number).toBeLessThan(held[17] as number)
    // release, then press again: a fresh impulse
    const m2 = newPlayerMove([-1800, -988, FEET(-150)], 0)
    for (let t = 1; t <= 3; t++) stepPlayer(map.bsp, m2, cmd(), 250)
    m2.vel = [0, 0, 0]
    for (let t = 0; t < 10; t++) stepPlayer(map.bsp, m2, cmd({ jump: true }), 250)
    for (let t = 0; t < 2; t++) stepPlayer(map.bsp, m2, cmd(), 250)
    stepPlayer(map.bsp, m2, cmd({ jump: true }), 250)
    expect(m2.vel[2]).toBeCloseTo(96.0, 1)
  })
})

describe('water level thresholds at rest (rig: trench surface z -64, origin = feet + 36, view +17)', () => {
  const map = loadArena()
  const levelAt = (originZ: number) => {
    const m = newPlayerMove([-1800, -988, FEET(originZ)], 0)
    stepPlayer(map.bsp, m, cmd(), 250)
    return m.waterLevel
  }
  it('feet in water (level 1) once the feet point is below the surface: origin -28.5 dry, -29.5 wet', () => {
    expect(levelAt(-28.5)).toBe(0)
    expect(levelAt(-29.5)).toBe(1)
  })
  it('waist (level 2) at origin <= -64: -63.5 is still 1, -64.5 is 2', () => {
    expect(levelAt(-63.5)).toBe(1)
    expect(levelAt(-64.5)).toBe(2)
  })
  it('eyes (level 3) when origin + 17 is below the surface: -80.5 is 2, -81.5 is 3', () => {
    expect(levelAt(-80.5)).toBe(2)
    expect(levelAt(-81.5)).toBe(3)
  })
})
