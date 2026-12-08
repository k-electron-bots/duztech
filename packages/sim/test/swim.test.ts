import { readFileSync } from 'node:fs'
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
  // Held jump in water (row 1.293, rig #704 fixtures water-jump-rest / water-jump-fwd, docs/oracle-water-jump-held.md): PM_Jump at waterlevel >= 2 sets
  // vz = 100 every frame the key is down with no oldbuttons latch (pm_shared.cpp:2659-2675), PM_WaterMove friction leaves 96.00. This replaces the old
  // pin of a decaying vz (96.0, 92.16, 88.47, ...), SUPERSEDED: it came from an unrecorded capture that did not reproduce on the rig.
  const replay = (name: string, rows: number, fwd: number) => {
    const raw = readFileSync(
      new URL(`./fixtures/oracle/water-jump-held/${name}.out.csv`, import.meta.url),
      'utf8',
    )
      .trim()
      .split('\n')
    const h = (raw[0] as string).split(',')
    const out = raw.slice(1).map((l) => l.split(',').map(Number))
    const c = (n: string) => h.indexOf(n)
    const m = newPlayerMove([-1792, -700, FEET(-150)], 0)
    let maxV = 0
    let maxZ = 0
    let maxXY = 0
    const x0 = m.pos[0]
    for (let i = 0; i < rows; i++) {
      stepPlayer(map.bsp, m, cmd({ jump: true, forward: fwd }), 250)
      const o = out[i] as number[]
      maxV = Math.max(
        maxV,
        Math.abs(m.vel[2] - (o[c('vz')] as number)),
        Math.abs(m.vel[0] - (o[c('vx')] as number)),
      )
      maxZ = Math.max(maxZ, Math.abs(m.pos[2] + 36 - (o[c('oz')] as number)))
      maxXY = Math.max(maxXY, Math.abs(m.pos[0] - x0 - ((o[c('ox')] as number) + 1792)))
    }
    return { maxV, maxZ, maxXY }
  }
  it('rest, jump held from row 0: vz 96.00 on every row 0-89, no decay (rig water-jump-rest), 0.5 u/s and 0.5 u', () => {
    const r = replay('water-jump-rest', 90, 0)
    expect(r.maxV).toBeLessThan(0.5)
    expect(r.maxZ).toBeLessThan(0.5)
  })
  it('forward 250, jump held: vz 96.00 on every row until the wall (rig water-jump-fwd rows 0-70), 0.5 u/s and 0.5 u', () => {
    const r = replay('water-jump-fwd', 71, 1)
    expect(r.maxV).toBeLessThan(0.5)
    expect(r.maxZ).toBeLessThan(0.5)
    expect(r.maxXY).toBeLessThan(0.5)
  })
  it('a held jump re-fires every frame: vz 96.0 on all 20 held ticks; after a release vz decays and the next press restores 96.0 (the re-press leg passed before the fix too, only the held leg discriminates)', () => {
    const m = newPlayerMove([-1800, -988, FEET(-150)], 0)
    for (let t = 1; t <= 3; t++) stepPlayer(map.bsp, m, cmd(), 250)
    m.vel = [0, 0, 0]
    const held: number[] = []
    for (let t = 0; t < 20; t++) {
      stepPlayer(map.bsp, m, cmd({ jump: true }), 250)
      held.push(m.vel[2])
    }
    for (const v of held) expect(v).toBeCloseTo(96.0, 1)
    for (let t = 0; t < 2; t++) stepPlayer(map.bsp, m, cmd(), 250)
    expect(m.vel[2]).toBeLessThan(95)
    stepPlayer(map.bsp, m, cmd({ jump: true }), 250)
    expect(m.vel[2]).toBeCloseTo(96.0, 1)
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
