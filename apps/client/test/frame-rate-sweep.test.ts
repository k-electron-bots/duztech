import { describe, expect, it } from 'vitest'
import { loadArena, newPlayerMove, stepPlayer, type UserCmd } from '@duztech/sim'
import { InputSampler } from '../src/input'
import { TickAccumulator, sampleTickCmd, TICK } from '../src/sim-loop'

// Row E2 (docs/fidelity-coverage.md List 4): frame-rate independence of the movement sim.
// A game-time-timestamped input script is replayed through the real client input path
// (InputSampler latch + the rAF accumulator loop from main.ts) at several display rates.
// Judge starting tolerances (INFERRED, ledger-justified when measured): end of scripted run
// within 1 unit, speed within 1%, jump apex within 1 unit of the tick-exact baseline.
//
// Baseline: events quantized directly onto 10 ms sim ticks (no rAF emulation). The reference
// side of this comparison (rig traces at several cmd msec cadences) is pending with the
// harness agent; this test measures the replica's own coupling first.

const MAXSPEED = 250
// Flat arena spot used by the oracle differential (packages/sim/test/oracle-differential.test.ts).
const START: [number, number, number] = [-2499.99, -987.99, -27.9688 - 36]

type Ev = { t: number; code?: string; down?: boolean; yaw?: number }

interface Run {
  end: [number, number, number]
  endSpeed: number
  apex: number
  stopTick: number | null // first tick after key release with 2D speed < 1
  jumpTicks: number // ticks sampled with jump held (sub-frame tap case)
}

function runTickExact(events: Ev[], seconds: number): Run {
  const bsp = loadArena().bsp
  const m = newPlayerMove([...START], 0)
  let yaw = 0
  let apex = -Infinity
  let stopTick: number | null = null
  let released = false
  let jumpTicks = 0
  const keys = new Set<string>()
  const ticks = Math.round(seconds / TICK)
  let evIdx = 0
  for (let i = 0; i < ticks; i++) {
    const t = i * TICK
    while (evIdx < events.length && (events[evIdx] as Ev).t <= t + 1e-9) {
      const e = events[evIdx++] as Ev
      if (e.yaw !== undefined) yaw = e.yaw
      if (e.code) {
        if (e.down) keys.add(e.code)
        else {
          keys.delete(e.code)
          released = true
        }
      }
    }
    const cmd: UserCmd = {
      forward: (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0),
      side: (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0),
      jump: keys.has('Space'),
      duck: keys.has('ControlLeft'),
      walk: false,
      yaw,
      pitch: 0,
    }
    stepPlayer(bsp, m, cmd, MAXSPEED)
    if (cmd.jump) jumpTicks++
    apex = Math.max(apex, m.pos[2] as number)
    if (released && stopTick === null && Math.hypot(m.vel[0] as number, m.vel[1] as number) < 1)
      stopTick = i
  }
  return {
    end: [m.pos[0], m.pos[1], m.pos[2]],
    endSpeed: Math.hypot(m.vel[0] as number, m.vel[1] as number),
    apex,
    stopTick,
    jumpTicks,
  }
}

// Drives the real TickAccumulator (src/tick-acc.ts, the main.ts simTicks loop) the way frame()
// does: dt = min(frame time, 0.1), events latched into the real InputSampler before each frame.
function runAtFps(events: Ev[], seconds: number, fps: number): Run {
  const bsp = loadArena().bsp
  const sampler = new InputSampler()
  const m = newPlayerMove([...START], 0)
  let yaw = 0
  let apex = -Infinity
  let stopTick: number | null = null
  let released = false
  let jumpTicks = 0
  const tickAcc = new TickAccumulator()
  let prevT = 0
  let tick = 0
  let evIdx = 0
  const frames = Math.round(seconds * fps)
  for (let f = 1; f <= frames; f++) {
    const now = f / fps
    while (evIdx < events.length && (events[evIdx] as Ev).t <= now + 1e-9) {
      const e = events[evIdx++] as Ev
      if (e.yaw !== undefined) yaw = e.yaw
      if (e.code) {
        if (e.down) sampler.keyDown(e.code)
        else {
          sampler.keyUp(e.code)
          released = true
        }
      }
    }
    const dt = Math.min(now - prevT, 0.1)
    prevT = now
    tickAcc.advance(dt, () => {
      tick++
      const { user } = sampleTickCmd(sampler, { seq: tick, yaw, pitch: 0, seed: 0, viewTick: 0 })
      stepPlayer(bsp, m, user, MAXSPEED)
      if (user.jump) jumpTicks++
      apex = Math.max(apex, m.pos[2] as number)
      if (released && stopTick === null && Math.hypot(m.vel[0] as number, m.vel[1] as number) < 1)
        stopTick = tick
    })
  }
  return {
    end: [m.pos[0], m.pos[1], m.pos[2]],
    endSpeed: Math.hypot(m.vel[0] as number, m.vel[1] as number),
    apex,
    stopTick,
    jumpTicks,
  }
}

const SCRIPTS: Record<string, { events: Ev[]; seconds: number }> = {
  jump: {
    events: [
      { t: 0.1, code: 'KeyW', down: true },
      { t: 1.0, code: 'Space', down: true },
      { t: 1.1, code: 'Space', down: false },
      { t: 2.5, code: 'KeyW', down: false },
    ],
    seconds: 4,
  },
  duckJump: {
    events: [
      { t: 0.1, code: 'KeyW', down: true },
      { t: 0.9, code: 'ControlLeft', down: true },
      { t: 1.0, code: 'Space', down: true },
      { t: 1.1, code: 'Space', down: false },
      { t: 1.4, code: 'ControlLeft', down: false },
      { t: 2.5, code: 'KeyW', down: false },
    ],
    seconds: 4,
  },
  airStrafe: {
    events: [
      { t: 0.1, code: 'KeyW', down: true },
      { t: 1.0, code: 'Space', down: true },
      { t: 1.05, code: 'KeyW', down: false },
      { t: 1.05, code: 'KeyA', down: true },
      { t: 1.1, code: 'Space', down: false },
      { t: 1.05, yaw: 0 },
      { t: 1.3, yaw: 15 },
      { t: 1.6, yaw: 30 },
      { t: 1.9, yaw: 45 },
      { t: 2.3, code: 'KeyA', down: false },
    ],
    seconds: 4,
  },
  stop: {
    events: [
      { t: 0.1, code: 'KeyW', down: true },
      { t: 1.1, code: 'KeyW', down: false },
    ],
    seconds: 3,
  },
}

// Adversarial timing: event timestamps NOT aligned to 30 fps frame boundaries, so the
// frame-quantized input delivery shifts event duration by up to one display frame. The justified
// end-position bound for that shift is one frame of movement at maxspeed (250 u/s x 1/fps); any
// larger delta is a sim divergence, not input quantization. Reference side has the same
// quantization (one usercmd per client frame, msec-quantized); rig traces at several cadences
// (pending, harness agent) will compare the coupling itself.
const ADVERSARIAL: { events: Ev[]; seconds: number } = {
  events: [
    { t: 0.107, code: 'KeyW', down: true },
    { t: 1.113, code: 'KeyW', down: false },
  ],
  seconds: 3,
}
const RATES = [30, 60, 90, 144, 240]
const POS_TOL = 1 // units, judge starting guide
const APEX_TOL = 1 // units
const SPEED_TOL = 0.01 // 1%
// Stop-timing tolerance, justified a priori (not from data): the judge's action-timing guide is
// one display frame at the tested rate (100/fps ticks); sub-tick alignment is unobservable because
// all state changes land on 10 ms tick boundaries, so the floor is 1 tick. The reference client has
// the same frame quantization (one usercmd per rendered frame; INFERRED pending the cl_dll read, row E1).
const stopTolTicks = (fps: number) => Math.max(1, 100 / fps)

describe('E2 frame-rate independence of the movement sim', () => {
  for (const [name, script] of Object.entries(SCRIPTS)) {
    it(`${name}: trajectory at 30/60/90/144/240 fps matches the tick-exact baseline`, () => {
      const base = runTickExact(script.events, script.seconds)
      for (const fps of RATES) {
        const r = runAtFps(script.events, script.seconds, fps)
        const dPos = Math.hypot(
          r.end[0] - base.end[0],
          r.end[1] - base.end[1],
          r.end[2] - base.end[2],
        )
        const dSpeed =
          base.endSpeed === 0 ? r.endSpeed : Math.abs(r.endSpeed - base.endSpeed) / base.endSpeed
        const dApex = Math.abs(r.apex - base.apex)
        expect
          .soft(dPos, `${name} @${fps}fps end-pos delta ${dPos.toFixed(3)}u`)
          .toBeLessThanOrEqual(POS_TOL)
        expect
          .soft(dApex, `${name} @${fps}fps apex delta ${dApex.toFixed(3)}u`)
          .toBeLessThanOrEqual(APEX_TOL)
        expect
          .soft(dSpeed, `${name} @${fps}fps end-speed delta ${(dSpeed * 100).toFixed(2)}%`)
          .toBeLessThanOrEqual(SPEED_TOL)
        const dStop =
          base.stopTick !== null && r.stopTick !== null
            ? Math.abs(r.stopTick - base.stopTick)
            : Number.NaN
        console.log(
          `E2 ${name} @${fps}fps: dPos=${dPos.toFixed(3)}u dApex=${dApex.toFixed(3)}u dSpeed=${(dSpeed * 100).toFixed(2)}% dStopTicks=${dStop}`,
        )
        if (!Number.isNaN(dStop))
          expect
            .soft(dStop, `${name} @${fps}fps stop-tick delta`)
            .toBeLessThanOrEqual(stopTolTicks(fps))
      }
    })
  }

  it('adversarial (non-frame-aligned) timing: end-state shift stays within one frame of movement', () => {
    const base = runTickExact(ADVERSARIAL.events, ADVERSARIAL.seconds)
    for (const fps of RATES) {
      const r = runAtFps(ADVERSARIAL.events, ADVERSARIAL.seconds, fps)
      const dPos = Math.hypot(
        r.end[0] - base.end[0],
        r.end[1] - base.end[1],
        r.end[2] - base.end[2],
      )
      const bound = MAXSPEED / fps
      console.log(`E2 adversarial @${fps}fps: dPos=${dPos.toFixed(3)}u bound=${bound.toFixed(2)}u`)
      expect
        .soft(dPos, `adversarial @${fps}fps end-pos delta ${dPos.toFixed(3)}u`)
        .toBeLessThanOrEqual(bound)
    }
  })

  it('sub-frame jump tap: exactly one held tick at every rate', () => {
    // A 5 ms Space tap (shorter than a 30 fps frame) must yield exactly one jump-held tick
    // (the InputSampler latch), so the player jumps exactly once.
    const tap: Ev[] = [
      { t: 1.003, code: 'Space', down: true },
      { t: 1.008, code: 'Space', down: false },
    ]
    for (const fps of RATES) {
      const r = runAtFps(tap, 2, fps)
      console.log(`E1 sub-frame tap @${fps}fps: jumpTicks=${r.jumpTicks}`)
      expect(r.jumpTicks, `@${fps}fps jump-held ticks`).toBe(1)
      expect(r.apex - START[2], `@${fps}fps jump apex`).toBeGreaterThan(1)
    }
  })
})
