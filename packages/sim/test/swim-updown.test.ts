import { describe, expect, it } from 'vitest'
import { loadArena } from '../src/maps/arena'
import { type UserCmd, newPlayerMove, stepPlayer } from '../src/movement'

// Judge ruling 12-05 (b): swim up/down (+moveup / +movedown, stock binds ' and /), pm_shared.cpp PM_WaterMove 1376-1410,
// PM_CheckParameters 3025-3047. cmd.upmove = +-320 (cl_upspeed default); wishvel z += upmove; the -60 sink only when
// forward, side AND upmove are all zero; the three-axis clamp to maxspeed happens in CheckParameters, the 0.8 scale after.
// Oracle: an independent transcription of the source formulas (first tick from rest, so water friction is 0 and the
// velocity is accelspeed * wishdir with accelspeed = min(accelerate * dt * wishspeed, wishspeed)).
const CL = 400
const UP = 320
const ACCEL = 5
const DT = 0.01
const MAXSPEED = 250
const oracle = (
  fwd: number,
  side: number,
  up: number,
  pitchDeg: number,
): [number, number, number] => {
  let fm = fwd * CL
  let sm = side * CL
  let um = up * UP
  const spd = Math.sqrt(sm * sm + fm * fm + um * um)
  if (spd !== 0 && spd > MAXSPEED) {
    const r = MAXSPEED / spd
    fm *= r
    sm *= r
    um *= r
  }
  const pr = (pitchDeg * Math.PI) / 180
  // yaw 0: forward = (cos p, 0, -sin p) (down positive pitch), right = (0, -1, 0)
  const f = [Math.cos(pr), 0, -Math.sin(pr)]
  const rt = [0, -1, 0]
  const w = [f[0] * fm + rt[0] * sm, f[1] * fm + rt[1] * sm, f[2] * fm + rt[2] * sm]
  if (!fm && !sm && !um) w[2] -= 60
  else w[2] += um
  let ws = Math.hypot(w[0], w[1], w[2])
  if (ws > MAXSPEED) {
    const k = MAXSPEED / ws
    w[0] *= k
    w[1] *= k
    w[2] *= k
    ws = MAXSPEED
  }
  ws *= 0.8
  if (ws < 0.1) return [0, 0, 0]
  const acc = Math.min(ACCEL * DT * ws, ws)
  const n = Math.hypot(w[0], w[1], w[2])
  return [(acc * w[0]) / n, (acc * w[1]) / n, (acc * w[2]) / n]
}
const cmd = (o: Partial<UserCmd> & { up?: number }): UserCmd =>
  ({
    forward: 0,
    side: 0,
    jump: false,
    duck: false,
    walk: false,
    yaw: 0,
    pitch: 0,
    ...o,
  }) as UserCmd

describe('swim up/down (source-formula differential, first tick from rest)', () => {
  const map = loadArena()
  const cases: [number, number, number, number][] = []
  for (const f of [0, 0.625, 1, -1])
    for (const s of [0, 1, -0.5])
      for (const u of [0, 1, -1]) for (const p of [0, 45, -30]) cases.push([f, s, u, p])
  for (const [f, s, u, p] of cases) {
    it(`forward ${f} side ${s} up ${u} pitch ${p}`, () => {
      const m = newPlayerMove([-1800, -988, -150 - 36], 0)
      stepPlayer(map.bsp, m, cmd({ forward: f, side: s, up: u, pitch: p }), MAXSPEED)
      const o = oracle(f, s, u, p)
      for (let i = 0; i < 3; i++)
        expect(Math.abs((m.vel[i] as number) - (o[i] as number))).toBeLessThan(0.02)
    })
  }
  it('up alone rises: vz = 0.8 x 250 x 0.05 = 10 on the first tick, no sink (upmove makes the cmd non-zero)', () => {
    const m = newPlayerMove([-1800, -988, -150 - 36], 0)
    stepPlayer(map.bsp, m, cmd({ up: 1 }), MAXSPEED)
    expect(m.vel[2]).toBeCloseTo(10, 1)
  })
  it('down alone sinks faster than the idle drift', () => {
    const m = newPlayerMove([-1800, -988, -100 - 36], 0)
    for (let t = 0; t < 60; t++) stepPlayer(map.bsp, m, cmd({ up: -1 }), MAXSPEED)
    expect(m.vel[2]).toBeCloseTo(-200, 0)
  })
  it('frozen (maxspeed 0): the clamp zeroes upmove like forward/side, no rise from up', () => {
    const m = newPlayerMove([-1800, -988, -150 - 36], 0)
    stepPlayer(map.bsp, m, cmd({ up: 1, forward: 1 }), 0)
    expect(Math.abs(m.vel[2] as number)).toBeLessThan(0.001)
    expect(Math.abs(m.vel[0] as number)).toBeLessThan(0.001)
  })
})
