import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { loadArena } from '../src/maps/arena'
import { newPlayerMove, stepPlayer, type UserCmd } from '../src/movement'

// Row E2, reference side: the replica (fixed 10 ms ticks) against the reference rig at several
// per-command msec cadences (fixtures/oracle/cadence, rig traces of the same base scenario
// resampled to msec 10 (control), 33, 16, 11, 7, 4 over the same simulated time). The reference
// steps physics by each command's msec, so its trajectory depends on cadence; the replica never
// steps anything but 10 ms, whatever the client frame rate. This test measures the gap.
//
// Alignment (time-aligned by cumulative msec, per the fixture README): reference row i is the
// state after command i, at T_i = sum of msec[0..i]. The replica tick k is the state at 10*k ms,
// and tick k takes the command in force at t = 10*(k-1) ms (the tick-start sampling the client
// does; buttons are the OR over the tick window, the client's press latch). Every reference row is compared; replica pos/vel are linearly interpolated between the
// two bracketing ticks (error far below the bounds).
//
// A priori bounds (judge's pass-bar rules, docs/fidelity-coverage.md): movement within 1 unit at
// the end of the scripted run, jump apex within 1 unit, speed within ~1% (of 250 u/s = 2.5 u/s).
// Not fitted to data. The duck flag has no numeric rule; its timing offset is reported in ms.
const IN_JUMP = 2
const IN_DUCK = 4
const FL_DUCKING = 16384
const START = -27.9688 - 36
const X0 = -2499.99
const Y0 = -987.99
const CADENCES = [10, 33, 16, 11, 7, 4]
const SPEED_TOL = 2.5
const POS_TOL = 1
const APEX_TOL = 1

function rd(f: string): number[][] {
  return readFileSync(new URL(`./fixtures/oracle/cadence/${f}`, import.meta.url), 'utf8')
    .trim()
    .split('\n')
    .map((l) => l.split(',').map(Number))
}

interface CadenceResult {
  rows: number
  maxV: number
  endV: number
  maxXY: number
  endXY: number
  maxZ: number
  endZ: number
  duckMismatchMs: number
  firstDuckMismatchMs: number
  apexRef: number
  apexSim: number
  maxZAtMs: number
  maxVAtMs: number
  maxXYAtMs: number
}

// untilMs: stop comparing past this simulated time (rig stretches that meet map geometry the
// arena lacks, as in oracle-differential.test.ts).
function runCadence(script: string, msec: number, untilMs: number): CadenceResult {
  const bsp = loadArena().bsp
  const inp = rd(`${script}-${msec}.in.csv`)
  const outAll = rd(`${script}-${msec}.out.csv`)
  const header = readFileSync(
    new URL(`./fixtures/oracle/cadence/${script}-${msec}.out.csv`, import.meta.url),
    'utf8',
  )
    .split('\n')[0]
    .split(',')
  const out = outAll.slice(1)
  const col = (n: string) => header.indexOf(n)
  const [OX, OY, OZ, VX, VY, VZ, FL] = ['ox', 'oy', 'oz', 'vx', 'vy', 'vz', 'flags'].map(col) as [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ]
  // Cumulative command end times.
  const cum: number[] = []
  let t = 0
  for (const r of inp) {
    t += r[6] as number
    cum.push(t)
  }
  const o0 = out[0] as number[]
  // Pass 1: the replica at fixed 10 ms ticks. States[k] = after k ticks (time 10*k ms).
  // Tick k takes the command in force at t = 10*(k-1) ms (tick-start sampling).
  const lastT = Math.min(untilMs, cum[Math.min(out.length, inp.length) - 1] as number)
  const m = newPlayerMove([X0, Y0, START], 0)
  interface St {
    p: number[]
    v: number[]
    d: boolean
  }
  const st: St[] = [{ p: [...m.pos], v: [...m.vel], d: m.ducked }]
  let cur = 0
  for (let tick = 1; tick * 10 <= lastT + 10; tick++) {
    const tStart = (tick - 1) * 10
    while (cur < inp.length - 1 && (cum[cur] as number) <= tStart) cur++
    const c = inp[cur] as number[]
    // Buttons: OR over every command overlapping this tick's window, the effect of the real
    // client's press latch (InputSampler, #257): a press shorter than a tick still counts.
    let b = 0
    for (let j = cur; j < inp.length; j++) {
      const startJ = (cum[j] as number) - ((inp[j] as number[])[6] as number)
      if (startJ >= tStart + 10) break
      b |= (inp[j] as number[])[3] as number
    }
    const cmd: UserCmd = {
      forward: Math.max(-1, Math.min(1, (c[0] as number) / 400)),
      side: Math.max(-1, Math.min(1, (c[1] as number) / 400)),
      jump: (b & IN_JUMP) !== 0,
      duck: (b & IN_DUCK) !== 0,
      walk: false,
      yaw: c[5] as number,
      pitch: 0,
    }
    stepPlayer(bsp, m, cmd, 250)
    st.push({ p: [...m.pos], v: [...m.vel], d: m.ducked })
  }
  // Pass 2: every reference row up to lastT; replica pos/vel linearly interpolated between the
  // two bracketing ticks (error is far below the bounds: per-tick velocity change is tens of
  // u/s over 10 ms), the duck flag taken from the tick at or before the row.
  const res: CadenceResult = {
    rows: 0,
    maxV: 0,
    endV: 0,
    maxXY: 0,
    endXY: 0,
    maxZ: 0,
    endZ: 0,
    duckMismatchMs: 0,
    firstDuckMismatchMs: -1,
    apexRef: 0,
    apexSim: 0,
    maxZAtMs: 0,
    maxVAtMs: 0,
    maxXYAtMs: 0,
  }
  let prevT = 0
  for (let i = 0; i < Math.min(out.length, inp.length); i++) {
    const T = cum[i] as number
    if (T > lastT) break
    const dtRow = T - prevT
    prevT = T
    const o = out[i] as number[]
    const k0 = Math.floor(T / 10)
    const f = (T - k0 * 10) / 10
    const a0 = st[k0] as St
    const a1 = (st[k0 + 1] ?? a0) as St
    const lerp = (x: number, y: number) => x + (y - x) * f
    const px = lerp(a0.p[0] as number, a1.p[0] as number)
    const py = lerp(a0.p[1] as number, a1.p[1] as number)
    const pz = lerp(a0.p[2] as number, a1.p[2] as number)
    const vx = lerp(a0.v[0] as number, a1.v[0] as number)
    const vy = lerp(a0.v[1] as number, a1.v[1] as number)
    const vz = lerp(a0.v[2] as number, a1.v[2] as number)
    const refDuck = ((o[FL] as number) & FL_DUCKING) !== 0
    const dv = Math.max(
      Math.abs(vx - (o[VX] as number)),
      Math.abs(vy - (o[VY] as number)),
      Math.abs(vz - (o[VZ] as number)),
    )
    const dxy = Math.max(
      Math.abs(px - X0 - ((o[OX] as number) - (o0[OX] as number))),
      Math.abs(py - Y0 - ((o[OY] as number) - (o0[OY] as number))),
    )
    const refZ = (o[OZ] as number) - (refDuck ? 18 : 36) - ((o0[OZ] as number) - 36)
    const dz = Math.abs(pz - START - refZ)
    res.rows++
    if (dv > res.maxV) res.maxVAtMs = T
    if (dxy > res.maxXY) res.maxXYAtMs = T
    if (dz > res.maxZ) res.maxZAtMs = T
    res.maxV = Math.max(res.maxV, dv)
    res.maxXY = Math.max(res.maxXY, dxy)
    res.maxZ = Math.max(res.maxZ, dz)
    res.endV = dv
    res.endXY = dxy
    res.endZ = dz
    res.apexRef = Math.max(res.apexRef, refZ)
    res.apexSim = Math.max(res.apexSim, pz - START)
    if (refDuck !== a0.d) {
      res.duckMismatchMs += dtRow
      if (res.firstDuckMismatchMs < 0) res.firstDuckMismatchMs = T
    }
  }
  return res
}

const SCRIPTS: [string, number][] = [
  ['accel', 2990],
  ['decel', 2900],
  ['duckwalk', 2000],
  ['airstrafe', 990],
  ['jumpduck', 5020],
]

// ACCEPTED DIVERGENCE (judge ruling 2026-12-04): measured end-of-run exceedances of the a priori
// bounds, pinned so a change is noticed. The reference's trajectory depends on command cadence
// (pm_shared.cpp:3168 frametime = cmd.msec * 0.001; duck timers decrement by cmd.msec); the
// replica adopts 10 ms (the 100 fps reference condition) as its single reference condition and
// has no variable-dt stepping. The control msec=10 matches exactly. Values in units (xy) and
// u/s (v). Not tolerances.
const PINNED_EXCEEDANCES: Record<string, { xy?: number; v?: number }> = {
  'accel-33': { xy: 5.97 },
  'accel-16': { xy: 2.95 },
  'accel-4': { xy: 1.47 },
  'decel-33': { xy: 7 },
  'decel-16': { xy: 3.62 },
  'decel-11': { xy: 1.22 },
  'decel-7': { xy: 1.43 },
  'decel-4': { xy: 1.67 },
  'duckwalk-33': { xy: 6.64 },
  'duckwalk-16': { xy: 1.37 },
  'duckwalk-4': { xy: 1.25 },
  'airstrafe-33': { xy: 12.24, v: 11.08 },
  'airstrafe-16': { xy: 3.77, v: 4.8 },
  'airstrafe-11': { xy: 1.65, v: 4.8 },
  'airstrafe-7': { xy: 2.32, v: 3.92 },
  'airstrafe-4': { xy: 1.89 },
}

describe('E2 reference cadence sweep: replica fixed 10 ms vs rig per-command msec', () => {
  for (const [script, until] of SCRIPTS) {
    for (const msec of CADENCES) {
      it(`${script} @ msec ${msec}`, () => {
        const r = runCadence(script, msec, until)
        console.log(
          `E2cad ${script} msec=${msec} rows=${r.rows} endXY=${r.endXY.toFixed(2)} endV=${r.endV.toFixed(2)} endZ=${r.endZ.toFixed(2)} apexRef=${r.apexRef.toFixed(2)} apexSim=${r.apexSim.toFixed(2)} maxXY=${r.maxXY.toFixed(2)} maxV=${r.maxV.toFixed(2)} duckMismatch=${r.duckMismatchMs}ms@${r.firstDuckMismatchMs}`,
        )
        expect(r.rows).toBeGreaterThan(20)
        if (msec === 10) {
          // Control: the replica reproduces the reference exactly at the 10 ms cadence.
          expect(r.maxV).toBeLessThan(1e-3)
          expect(r.maxXY).toBeLessThan(1e-2)
          expect(r.maxZ).toBeLessThan(5e-3)
          expect(r.duckMismatchMs).toBe(0)
        }
        // A priori bounds that hold at every cadence: jump apex, end height.
        expect(Math.abs(r.apexRef - r.apexSim), 'apex within 1 unit').toBeLessThanOrEqual(APEX_TOL)
        expect(r.endZ, 'end height within 1 unit').toBeLessThanOrEqual(POS_TOL)
        // End position and end speed: within the a priori bound, or a pinned divergence.
        const pin = PINNED_EXCEEDANCES[`${script}-${msec}`]
        if (r.endXY <= POS_TOL) expect(pin?.xy, 'no stale pin').toBeUndefined()
        else expect(r.endXY, 'pinned end-position divergence').toBeCloseTo(pin?.xy ?? -1, 1)
        if (r.endV <= SPEED_TOL) expect(pin?.v, 'no stale pin').toBeUndefined()
        else expect(r.endV, 'pinned end-speed divergence').toBeCloseTo(pin?.v ?? -1, 1)
      })
    }
  }
})
