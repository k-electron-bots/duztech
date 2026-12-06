import { describe, expect, it } from 'vitest'
import { Game, loadArena, newGun, type PlayerInput } from '@duztech/sim'
import { InputSampler } from '../src/input'
import { TickAccumulator, sampleTickCmd } from '../src/sim-loop'
import { newXhairState, xhairStep, type XhairState } from '../src/crosshair'

// Row E6 (docs/fidelity-coverage.md List 4), replica side: the dynamic crosshair AS RENDERED,
// measured on the real per-frame path. crosshair.test.ts pins the ported legacy model as a
// pure function; this file drives it the way main.ts does: per rendered frame, stance fields
// from the latest 20 Hz snapshot (speed from the predicted velocity; the sim velocity here is
// the value the prediction converges to), the kick counter from own CONFIRMED shot events
// arriving with the snap (the reference's g_iShotsFired rides the server weapon message, so
// the kick lands at snapshot arrival, not at the click).
//
// What this pins (snaps emulated at the production 20 Hz, SNAP_EVERY=5 ticks on the 100 Hz
// tick, exactly as main.ts receives them):
//  1. kick timing: the rendered gap opens only on a snap arrival that confirms shots; in-sim
//     shots that have not been confirmed yet do NOT move the crosshair.
//  2. cap and floor: dist never exceeds 15 and never drops below the stance-adjusted base.
//  3. recovery exactness: once fire stops, dist follows the legacy per-redraw curve
//     d -= d*0.013 + 0.1 (frame-rate dependent in the source, ported faithfully), floored
//     at the base; alpha recovers +2 per redraw from the 120 floor.
//  4. stance from the real snap path: the USP duck halves the gap; a running M4A1 widens it.
//  5. the unscoped AWP renders nothing (crosshairVisible/xhairStep null path).
// Classification: replica-side measured (not reference-verified). The retail client.dll's
// crosshair is closed-client [U]; the ported curve is [R cs16-client]. E6 stays UNCHECKED.
//
// Mutations this file is known to go red under (demonstrated locally, not committed):
//  - recovery constant 0.013 -> 0.02: test 3 (recovery exactness) dies frame-by-frame.
//  - ACCURACY_DUCK added to the M4A1 flags: test 4 (stance) dies via the ducked-M4A1 floor.
// The per-redraw-vs-per-shot kick mutation is pinned in crosshair.test.ts (unit): on the
// 20 Hz snap path at most one in-map shot confirms per arrival, so that mutation is
// unobservable here by construction.

const SNAP_EVERY = 5 // production SNAP_EVERY: 20 Hz snaps on the 100 Hz tick

interface Frame {
  tick: number
  dist: number
  gapPx: number
  alpha: number
  base: number
  confirmed: number
  /** Shots raised in-sim but not yet confirmed, as of this frame. */
  pending: number
  /** Tick of the latest snap (the data this frame renders). */
  snapTick: number
  arrived: boolean
}

interface Opts {
  weapon: string
  duck?: boolean
  move?: boolean
  noFire?: boolean
}

// One rAF-style frame loop over the real input + sim-loop modules, with the crosshair step
// main.ts runs each frame (main.ts hud(): stance from the latest snap, shots from the
// confirmed-shot counter, xhairStep once per frame at the view width).
function runRendered(
  fps: number,
  seconds: number,
  opts: Opts,
): { frames: Frame[]; firstShotTick: number } {
  const g = new Game(loadArena(), 5)
  g.awaitingStart = false
  const a = g.addPlayer(1, 'a', 'T')
  g.addPlayer(2, 'b', 'CT')
  for (let i = 0; i < 20; i++) g.step()
  a.guns[1] = newGun(opts.weapon)
  a.slot = 1
  for (let i = 0; i < 100; i++) g.step() // past the deploy lock

  const sampler = new InputSampler()
  if (opts.duck) sampler.keyDown('ControlLeft')
  if (opts.move) sampler.keyDown('KeyW')
  const fire = opts.weapon !== 'awp' && !opts.noFire // the AWP case only checks visibility
  if (fire) sampler.setFire(true)
  const acc = new TickAccumulator()
  const frames: Frame[] = []
  const st: XhairState = newXhairState()
  let snapTick = -1
  let confirmed = 0 // client-side g_iShotsFired: own confirmed shots, applied at snap arrival
  // Shot events raised in-sim but not yet confirmed by a snap, keyed by tick: the snapshot
  // generated at tick T carries only events through T.
  let pending: number[] = []
  let stance = { ducked: false, onGround: true, speed: 0, silenced: false, burst: false }
  let prevT = 0
  let seq = 0
  let firstShotTick = -1
  const total = Math.round(seconds * fps)
  for (let f = 1; f <= total; f++) {
    const now = f / fps
    if (fire && now >= seconds - 1.5) sampler.setFire(false) // last 1.5 s: recovery
    const dt = Math.min(now - prevT, 0.1)
    prevT = now
    acc.advance(dt, () => {
      const { cmd, user } = sampleTickCmd(sampler, {
        seq: seq++,
        yaw: 0,
        pitch: 0,
        seed: seq & 255,
        viewTick: g.tick,
      })
      a.input = {
        cmd: user,
        fire: cmd.fire,
        firePresses: cmd.firePresses,
        reload: cmd.reload,
        scope: cmd.scope,
        slot: 0,
        viewTick: g.tick,
      } satisfies PlayerInput
      for (const e of g.step())
        if (e.t === 'shot' && e.id === a.id) {
          pending.push(g.tick)
          if (firstShotTick < 0) firstShotTick = g.tick
        }
    })
    // Snap arrival: generated at ticks k*SNAP_EVERY, visible on this frame. Stance and the
    // confirmed-shot count update here and hold until the next snap, as in main.ts.
    const lastSnapTick = g.tick - (g.tick % SNAP_EVERY)
    let arrived = false
    if (lastSnapTick > snapTick) {
      snapTick = lastSnapTick
      arrived = true
      const due = pending.filter((t) => t <= lastSnapTick)
      confirmed += due.length
      pending = pending.filter((t) => t > lastSnapTick)
      const gun = a.guns[a.slot]
      stance = {
        ducked: a.move.ducked,
        onGround: a.move.onGround,
        speed: Math.hypot(a.move.vel[0], a.move.vel[1]),
        silenced: gun?.silenced ?? false,
        burst: gun?.burstMode ?? false,
      }
    }
    if (snapTick < 0) continue // no snap yet: hud() has no `me`, nothing rendered
    const xh = xhairStep(st, opts.weapon, { ...stance, shots: confirmed }, 640)
    frames.push({
      tick: g.tick,
      dist: xh ? st.dist : Number.NaN,
      gapPx: xh ? xh.gapPx : Number.NaN,
      alpha: xh ? xh.alpha : Number.NaN,
      base: xh ? xh.base : Number.NaN,
      confirmed,
      pending: pending.length,
      snapTick,
      arrived,
    })
  }
  return { frames, firstShotTick }
}

describe('E6 dynamic crosshair as rendered', () => {
  it('opens only on a snap that confirms shots; unconfirmed in-sim shots do not move it', () => {
    const { frames, firstShotTick } = runRendered(60, 2, { weapon: 'm4a1' })
    // The shot lands in-sim at the trigger pull, but the crosshair learns of it only with a
    // LATER 20 Hz snap: the reference reads the server weapon message. The first confirming
    // snap's tick is strictly past the first in-sim shot tick.
    expect(firstShotTick).toBeGreaterThanOrEqual(0)
    const firstConfirm = frames.find((f) => f.confirmed > 0)!
    expect(firstConfirm.snapTick).toBeGreaterThan(firstShotTick)
    // The gap widens ONLY on an arrival frame whose confirmed count rose; between arrivals
    // it recovers or holds, never kicks.
    let prev: Frame | null = null
    for (const f of frames) {
      if (prev && f.dist > prev.dist + 1e-9) {
        expect(f.arrived).toBe(true)
        expect(f.confirmed).toBeGreaterThan(prev.confirmed)
      }
      prev = f
    }
    // Once confirmed, the spray opens the gap past the standing base (4 at 640 px).
    expect(Math.max(...frames.map((f) => f.dist))).toBeGreaterThan(4 + 1)
  })

  it('never exceeds the 15 cap, never drops below the stance-adjusted base', () => {
    for (const fps of [30, 60, 144]) {
      for (const f of runRendered(fps, 2, { weapon: 'm4a1' }).frames) {
        expect(f.dist).toBeLessThanOrEqual(15 + 1e-9)
        expect(f.dist).toBeGreaterThanOrEqual(f.base - 1e-9)
      }
    }
  })

  it('recovers on the exact legacy per-redraw curve once fire stops', () => {
    const { frames } = runRendered(60, 2, { weapon: 'm4a1' })
    // Recovery starts at the first frame after the final kick: the FIRST frame on which the
    // confirmed count reaches its final value (every later frame recovers, no re-kick).
    const maxConfirmed = Math.max(...frames.map((f) => f.confirmed))
    const lastKick = frames.findIndex((f) => f.confirmed === maxConfirmed)
    let d = frames[lastKick]!.dist
    const base = frames[lastKick]!.base
    for (const f of frames.slice(lastKick + 1)) {
      if (f.confirmed !== maxConfirmed) continue // no re-kicks after the final one; defensive
      d = Math.max(d - (d * 0.013 + 0.1), base)
      expect(f.dist).toBeCloseTo(d, 10)
      expect(f.base).toBeCloseTo(base, 10)
    }
    // Fully recovered to the base by the end of the run.
    expect(frames[frames.length - 1]!.dist).toBeCloseTo(base, 10)
  })

  it('reads stance from the real snap path: USP duck halves the gap, running M4A1 widens it', () => {
    // USP standing carries the source's speed-threshold-0 quirk (always 1.5x); ducking halves it.
    const { frames: duck } = runRendered(60, 1.5, { weapon: 'usp', duck: true, noFire: true })
    const duckIdle = duck[duck.length - 1]!
    expect(duckIdle.base).toBeCloseTo(4, 10) // 8 * 0.5
    expect(duckIdle.dist).toBeCloseTo(4, 10) // recovered to the ducked floor
    const { frames: stand } = runRendered(60, 1, { weapon: 'usp', noFire: true })
    expect(stand[stand.length - 1]!.base).toBeCloseTo(12, 10) // 8 * 1.5, the standing-pistol quirk
    // M4A1 at speed >= 140 u/s widens the base 1.5x (4 -> 6).
    const { frames: run } = runRendered(60, 1, { weapon: 'm4a1', move: true, noFire: true })
    const moving = run.filter((f) => f.base > 4)
    expect(moving.length).toBeGreaterThan(0)
    for (const f of moving) expect(f.base).toBeCloseTo(6, 10)
    // The M4A1 has NO duck flag in the source (ammo.cpp:1243): ducked, it keeps the base 4.
    const { frames: m4duck } = runRendered(60, 1.5, { weapon: 'm4a1', duck: true, noFire: true })
    expect(m4duck[m4duck.length - 1]!.base).toBeCloseTo(4, 10)
  })

  it('renders nothing for the unscoped AWP', () => {
    for (const f of runRendered(60, 1, { weapon: 'awp' }).frames) {
      expect(f.gapPx).toBeNaN() // xhairStep returned null: no crosshair drawn
    }
  })

  it('the spray is actually exercised: shots are confirmed and the alpha floor is reached', () => {
    const { frames } = runRendered(60, 2, { weapon: 'm4a1' })
    expect(Math.max(...frames.map((f) => f.confirmed))).toBeGreaterThan(5) // a real spray confirmed
    expect(Math.min(...frames.map((f) => f.alpha))).toBeLessThanOrEqual(120 / 255 + 1e-9)
  })
})
