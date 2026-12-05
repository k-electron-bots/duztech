import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { loadArena, newPlayerMove, stepPlayer } from '@duztech/sim'
import { InputSampler } from '../src/input'
import { TickAccumulator, sampleTickCmd } from '../src/sim-loop'

// Row E2, production-shaped measurement (judge conditional ruling 2026-12-04). The default replay
// below applies each command's state to the ticks of ITS OWN window (candidate B: sample at the
// frame boundary, apply forward) - MERGED as the production loop 2026-12-04 (judge final call).
// The pre-fix loop (candidate A: sample at the frame callback, apply backward over the elapsed
// window, one frame early) is measured in the 'candidate A' block at the end of this file and is
// WORSE at every cadence. The cadence fixtures (packages/sim/test/fixtures/oracle/cadence, rig traces at command msec
// 10/33/16/11/7/4) are replayed through the REAL client path: key/mouse state is set the way the
// browser event handlers do (InputSampler.keyDown/keyUp, yaw state), then one rAF-style frame
// per reference command window calls the real TickAccumulator.advance(), whose tick callback
// runs the real sampleTickCmd(InputSampler) and stepPlayer. At msec M the frame time is M ms
// (30.3/62.5/90.9/142.9/250 fps for 33/16/11/7/4), so several ticks of a frame share that
// frame's input state, exactly as in main.ts. Nothing here carries a coverage interval.
// Compared against the reference rows time-aligned by cumulative msec on the same windows as
// packages/sim/test/cadence-oracle.test.ts (replica pos/vel interpolated between ticks).
// Pass bar (judge, dual closure rule 2026-12-04): a cell closes only when BOTH the position
// residual and the end-speed residual sit inside their authentic reference-vs-reference(10 ms
// control) envelopes for that cadence and window; apex and end height stay asserted as today.
const FL_DUCKING = 16384
const START = -27.9688 - 36
const X0 = -2499.99
const Y0 = -987.99
const IN_JUMP = 2
const IN_DUCK = 4
const DIR = '../../../packages/sim/test/fixtures/oracle/cadence/'

function rd(f: string): number[][] {
  return readFileSync(new URL(DIR + f, import.meta.url), 'utf8')
    .trim()
    .split('\n')
    .map((l) => l.split(',').map(Number))
}
function header(f: string): string[] {
  return (readFileSync(new URL(DIR + f, import.meta.url), 'utf8').split('\n')[0] as string).split(
    ',',
  )
}

interface Ref {
  T: number[]
  ox: number[]
  oy: number[]
  oz: number[]
  vx: number[]
  vy: number[]
  vz: number[]
  duck: boolean[]
}
function loadRef(script: string, msec: number): { inp: number[][]; ref: Ref; cum: number[] } {
  const inp = rd(`${script}-${msec}.in.csv`)
  const h = header(`${script}-${msec}.out.csv`)
  const out = rd(`${script}-${msec}.out.csv`).slice(1)
  const c = (n: string) => h.indexOf(n)
  const cum: number[] = []
  let t = 0
  for (const r of inp) {
    t += r[6] as number
    cum.push(t)
  }
  const n = Math.min(inp.length, out.length)
  const g = (name: string) => out.slice(0, n).map((r) => r[c(name)] as number)
  return {
    inp,
    cum,
    ref: {
      T: cum.slice(0, n),
      ox: g('ox'),
      oy: g('oy'),
      oz: g('oz'),
      vx: g('vx'),
      vy: g('vy'),
      vz: g('vz'),
      duck: g('flags').map((f) => (f & FL_DUCKING) !== 0),
    },
  }
}

interface Metrics {
  rows: number
  maxXY: number
  endXY: number
  endEuclid: number
  maxEuclid: number
  endV: number
  endZ: number
  apexDelta: number
}

// Replica through the real client path at frame time = msec of each command window.
// Phase C (sub-tick-on-B, judge ruling 2026-12-04): B sampling (one state latched at the frame
// boundary, applied forward), but each command's state applied for its EXACT duration on the 10 ms
// grid - a 33 ms window steps 3 full ticks plus one 3 ms partial tick with the same state, matching
// the reference's frametime = cmd.msec application [judge R].
function replicaStates(
  script: string,
  msec: number,
  untilMs: number,
  phase: 'A' | 'B' | 'C' = 'B',
) {
  const { inp, cum } = loadRef(script, msec)
  const bsp = loadArena().bsp
  const sampler = new InputSampler()
  const m = newPlayerMove([X0, Y0, START], 0)
  const acc = new TickAccumulator()
  const st: { t: number; p: number[]; v: number[] }[] = [{ t: 0, p: [...m.pos], v: [...m.vel] }]
  let tNow = 0
  let yaw = 0
  let tick = 0
  const down = new Set<string>()
  const want = (code: string, on: boolean) => {
    if (on && !down.has(code)) {
      down.add(code)
      sampler.keyDown(code)
    } else if (!on && down.has(code)) {
      down.delete(code)
      sampler.keyUp(code)
    }
  }
  for (let i = 0; i < inp.length && (cum[i] as number) <= untilMs + msec; i++) {
    // Physical state timeline S(t): cmd j for t in [T(j-1), T(j)), the state the reference sampled at
    // the START of window j. Candidate B (sample at the frame boundary, apply forward over the
    // upcoming window): window i's ticks use the state latched at T(i-1) = cmd i. Candidate A (the
    // current loop: sample at the frame callback at T(i), apply backward over the elapsed window):
    // window i's ticks use S(T(i)) = cmd i+1.
    const c = inp[phase === 'A' ? Math.min(i + 1, inp.length - 1) : i] as number[]
    const b = c[3] as number
    // Event handlers run between frames: set the key and mouse state for this window.
    want('KeyW', (c[0] as number) > 0)
    want('KeyS', (c[0] as number) < 0)
    want('KeyD', (c[1] as number) > 0)
    want('KeyA', (c[1] as number) < 0)
    want('Space', (b & IN_JUMP) !== 0)
    want('ControlLeft', (b & IN_DUCK) !== 0)
    yaw = c[5] as number
    if (phase === 'C') {
      // Exact-duration application: whole 10 ms ticks plus one partial tick for the remainder,
      // all carrying this window's latched state.
      let rem = msec
      while (rem > 1e-9) {
        const dt = Math.min(10, rem)
        tick++
        const { user } = sampleTickCmd(sampler, { seq: tick, yaw, pitch: 0, seed: 0, viewTick: 0 })
        stepPlayer(bsp, m, user, 250, dt / 1000)
        tNow += dt
        st.push({ t: tNow, p: [...m.pos], v: [...m.vel] })
        rem -= dt
      }
      continue
    }
    // One rAF frame of msec ms: the real accumulator, the real sampler, the real wiring.
    acc.advance(msec / 1000, () => {
      tick++
      const { user } = sampleTickCmd(sampler, { seq: tick, yaw, pitch: 0, seed: 0, viewTick: 0 })
      stepPlayer(bsp, m, user, 250)
      tNow += 10
      st.push({ t: tNow, p: [...m.pos], v: [...m.vel] })
    })
  }
  return st
}

function measure(
  script: string,
  msec: number,
  untilMs: number,
  phase: 'A' | 'B' | 'C' = 'B',
): Metrics & { refVsRef: Metrics } {
  const { ref, cum } = loadRef(script, msec)
  const ctl = loadRef(script, 10)
  const st = replicaStates(script, msec, untilMs, phase)
  const lerpSt = (T: number) => {
    let k0 = 0
    while (k0 < st.length - 2 && (st[k0 + 1] as (typeof st)[number]).t <= T) k0++
    const a = st[k0] as (typeof st)[number]
    const b = (st[Math.min(k0 + 1, st.length - 1)] ?? a) as (typeof st)[number]
    const span = b.t - a.t
    const f = span > 1e-9 ? Math.min(1, Math.max(0, (T - a.t) / span)) : 0
    const l = (x: number, y: number) => x + (y - x) * f
    return {
      p: [0, 1, 2].map((q) => l(a.p[q] as number, b.p[q] as number)),
      v: [0, 1, 2].map((q) => l(a.v[q] as number, b.v[q] as number)),
    }
  }
  // Control (10 ms) reference at arbitrary T by linear interpolation of its 10 ms rows.
  const ctlAt = (T: number) => {
    const k0 = Math.max(0, Math.min(ctl.ref.T.length - 2, Math.floor(T / 10) - 1))
    const f = (T - (ctl.ref.T[k0] as number)) / 10
    const l = (a: number[]) => (a[k0] as number) + ((a[k0 + 1] as number) - (a[k0] as number)) * f
    return {
      ox: l(ctl.ref.ox),
      oy: l(ctl.ref.oy),
      oz: l(ctl.ref.oz),
      vx: l(ctl.ref.vx),
      vy: l(ctl.ref.vy),
      vz: l(ctl.ref.vz),
    }
  }
  const o0x = ref.ox[0] as number
  const o0y = ref.oy[0] as number
  const mk = (): Metrics => ({
    rows: 0,
    maxXY: 0,
    endXY: 0,
    endEuclid: 0,
    maxEuclid: 0,
    endV: 0,
    endZ: 0,
    apexDelta: 0,
  })
  const mine = mk()
  const authentic = mk()
  let apexRef = 0
  let apexSim = 0
  const c0x = ctl.ref.ox[0] as number
  const c0y = ctl.ref.oy[0] as number
  for (let i = 0; i < ref.T.length; i++) {
    const T = ref.T[i] as number
    if (T > untilMs) break
    const s = lerpSt(T)
    const dx = Math.abs((s.p[0] as number) - X0 - ((ref.ox[i] as number) - o0x))
    const dy = Math.abs((s.p[1] as number) - Y0 - ((ref.oy[i] as number) - o0y))
    const refDuck = ref.duck[i] as boolean
    const refZ = (ref.oz[i] as number) - (refDuck ? 18 : 36) - ((ref.oz[0] as number) - 36)
    mine.rows++
    mine.maxXY = Math.max(mine.maxXY, dx, dy)
    mine.maxEuclid = Math.max(mine.maxEuclid, Math.hypot(dx, dy))
    mine.endXY = Math.max(dx, dy)
    mine.endEuclid = Math.hypot(dx, dy)
    mine.endV = Math.max(
      Math.abs((s.v[0] as number) - (ref.vx[i] as number)),
      Math.abs((s.v[1] as number) - (ref.vy[i] as number)),
      Math.abs((s.v[2] as number) - (ref.vz[i] as number)),
    )
    mine.endZ = Math.abs((s.p[2] as number) - START - refZ)
    apexRef = Math.max(apexRef, refZ)
    apexSim = Math.max(apexSim, (s.p[2] as number) - START)
    // Authentic drift: reference(M) vs reference(10) at the same time.
    const cc = ctlAt(T)
    const ax = Math.abs((ref.ox[i] as number) - o0x - (cc.ox - c0x))
    const ay = Math.abs((ref.oy[i] as number) - o0y - (cc.oy - c0y))
    authentic.rows++
    authentic.maxXY = Math.max(authentic.maxXY, ax, ay)
    authentic.maxEuclid = Math.max(authentic.maxEuclid, Math.hypot(ax, ay))
    authentic.endXY = Math.max(ax, ay)
    authentic.endEuclid = Math.hypot(ax, ay)
    // Authentic speed envelope (judge ruling): reference(M) vs reference(10) end-of-run
    // velocity, same time-aligned window and same L-inf-over-components metric as mine.endV.
    authentic.endV = Math.max(
      Math.abs((ref.vx[i] as number) - cc.vx),
      Math.abs((ref.vy[i] as number) - cc.vy),
      Math.abs((ref.vz[i] as number) - cc.vz),
    )
  }
  void cum
  mine.apexDelta = Math.abs(apexRef - apexSim)
  return { ...mine, refVsRef: authentic }
}

const SCRIPTS: [string, number][] = [
  ['accel', 2990],
  ['decel', 2900],
  ['duckwalk', 2000],
  ['airstrafe', 990],
  ['jumpduck', 5020],
]
const CADENCES = [10, 33, 16, 11, 7, 4]
// FINAL CLASSIFICATION (judge, 2026-12-04), closing E2's cadence work with the apply-forward (B)
// loop merged: 10 ms control VERIFIED (exact); 16/11/7/4 position and jumpduck closed inside the
// authentic envelopes; airstrafe end speed at 16/11 ACCEPTED DIVERGENCE, measured (closing it via
// sub-tick costs a position regression at the same cadences); the four 33 ms position cells and
// airstrafe-33 speed ACCEPTED DIVERGENCE, measured (30 fps is the tail of desktop play; closing
// requires variable-dt-per-frame, ruled out). Pinned cells assert their measured residual so a
// further regression goes red; every other cell must sit inside BOTH envelopes.
const ACCEPTED_DIVERGENCE_POS: Record<string, number> = {
  'accel-33': 3.47,
  'decel-33': 4.5,
  'duckwalk-33': 4.14,
  'airstrafe-33': 8.58,
}
const ACCEPTED_DIVERGENCE_VEL: Record<string, number> = {
  'airstrafe-33': 14.99,
  'airstrafe-16': 4.8,
  'airstrafe-11': 5.6,
}

describe('E2 production-shaped cadence replay (real TickAccumulator + InputSampler + sampleTickCmd)', () => {
  for (const [script, until] of SCRIPTS) {
    for (const msec of CADENCES) {
      it(`${script} @ msec ${msec}`, () => {
        const r = measure(script, msec, until)
        const a = r.refVsRef
        console.log(
          `E2prod ${script} msec=${msec} replica: endXY=${r.endXY.toFixed(2)} maxXY=${r.maxXY.toFixed(2)} endEuc=${r.endEuclid.toFixed(2)} maxEuc=${r.maxEuclid.toFixed(2)} endV=${r.endV.toFixed(2)} endZ=${r.endZ.toFixed(2)} apexD=${r.apexDelta.toFixed(2)} | authentic ref-vs-ref10: endXY=${a.endXY.toFixed(2)} maxXY=${a.maxXY.toFixed(2)} endEuc=${a.endEuclid.toFixed(2)} maxEuc=${a.maxEuclid.toFixed(2)} endV=${a.endV.toFixed(2)}`,
        )
        expect(r.rows).toBeGreaterThan(20)
        if (msec === 10) {
          expect(r.maxXY).toBeLessThan(1e-2)
          expect(r.endZ).toBeLessThan(5e-3)
        }
        expect(r.apexDelta, 'apex within 1 unit').toBeLessThanOrEqual(1)
        expect(r.endZ, 'end height within 1 unit').toBeLessThanOrEqual(1)
        const key = `${script}-${msec}`
        const known = ACCEPTED_DIVERGENCE_POS[key]
        if (known === undefined) {
          // Pass bar: within the authentic reference-vs-reference(10 ms) drift for the cell.
          expect(r.maxXY, 'within authentic drift').toBeLessThanOrEqual(a.maxXY + 0.05)
          expect(r.endXY, 'within authentic end drift').toBeLessThanOrEqual(a.endXY + 0.05)
        } else {
          // ACCEPTED DIVERGENCE, measured (judge final classification). Pinned so a further
          // regression goes red.
          expect(r.endXY).toBeCloseTo(known, 1)
          expect(r.endXY, 'really above the envelope').toBeGreaterThan(a.endXY + 0.05)
        }
        const knownV = ACCEPTED_DIVERGENCE_VEL[key]
        if (knownV === undefined) {
          expect(r.endV, 'within authentic speed envelope').toBeLessThanOrEqual(a.endV + 0.05)
        } else {
          expect(r.endV).toBeCloseTo(knownV, 1)
          expect(r.endV, 'really above the speed envelope').toBeGreaterThan(a.endV + 0.05)
        }
      })
    }
  }
})

describe('E2 candidate C (sub-tick-on-B: exact-duration application) experiment', () => {
  // Judge's decision rule: adopt C if it brings all four 33 ms cells inside BOTH authentic
  // envelopes, regresses no other cell (every cell inside both bars under B stays inside under C),
  // and keeps prediction consistent (identical consumption in predictStep - assessed at merge).
  // RESULT 2026-12-04: FAILED the rule (33 ms cells stay out on position, four 16 ms cells
  // regress) and the judge's final call rejected C in favor of B; kept as the record.
  it('measures all cells under C against both envelopes', () => {
    let all33Inside = true
    let regressions = 0
    for (const [script, until] of SCRIPTS) {
      for (const msec of CADENCES) {
        const c = measure(script, msec, until, 'C')
        const b = measure(script, msec, until, 'B')
        const a = c.refVsRef
        const cPos = c.endXY <= a.endXY + 0.05 && c.maxXY <= a.maxXY + 0.05
        const cVel = c.endV <= a.endV + 0.05
        const bPos = b.endXY <= a.endXY + 0.05 && b.maxXY <= a.maxXY + 0.05
        const bVel = b.endV <= a.endV + 0.05
        if (msec === 33 && script !== 'jumpduck' && !(cPos && cVel)) all33Inside = false
        if ((bPos && !cPos) || (bVel && !cVel)) regressions++
        console.log(
          `E2candC ${script} msec=${msec} endXY=${c.endXY.toFixed(2)} maxXY=${c.maxXY.toFixed(2)} endV=${c.endV.toFixed(2)} endZ=${c.endZ.toFixed(2)} apexD=${c.apexDelta.toFixed(2)} | env pos=${a.endXY.toFixed(2)}/${a.maxXY.toFixed(2)} vel=${a.endV.toFixed(2)} | pos ${cPos ? 'IN' : 'OUT'} vel ${cVel ? 'IN' : 'OUT'} (B: pos ${bPos ? 'IN' : 'OUT'} vel ${bVel ? 'IN' : 'OUT'})`,
        )
      }
    }
    console.log(`E2candC VERDICT all33Inside=${all33Inside} regressions=${regressions}`)
  })
})

describe('E2 candidate A (current backward apply) for comparison', () => {
  it('is worse than B at 16/11/7/4 ms and the 33 ms accel/decel/duckwalk cells', () => {
    for (const [script, until] of SCRIPTS)
      for (const msec of [33, 16, 11, 7, 4]) {
        const r = measure(script, msec, until, 'A')
        const b = measure(script, msec, until, 'B')
        if (script !== 'jumpduck' && !(script === 'airstrafe' && msec === 33))
          expect(r.endXY, `A not better than B at ${script}-${msec}`).toBeGreaterThan(b.endXY)
        console.log(
          `E2candA ${script} msec=${msec} endXY=${r.endXY.toFixed(2)} maxXY=${r.maxXY.toFixed(2)} endEuc=${r.endEuclid.toFixed(2)} endV=${r.endV.toFixed(2)} authEnd=${r.refVsRef.endXY.toFixed(2)} authEuc=${r.refVsRef.endEuclid.toFixed(2)} authEndV=${r.refVsRef.endV.toFixed(2)}`,
        )
      }
  })
})
