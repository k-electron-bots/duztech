import { describe, expect, it } from 'vitest'
import { Game, loadArena, newGun, type PlayerInput } from '@duztech/sim'
import { InputSampler } from '../src/input'
import { TickAccumulator, sampleTickCmd } from '../src/sim-loop'
import { newXhairState, xhairStep, type XhairState } from '../src/crosshair'
import { FireFeedback } from '../src/fire-feedback'

// Row E6 (docs/fidelity-coverage.md List 4), replica side: the dynamic crosshair AS RENDERED,
// measured on the real per-frame path. crosshair.test.ts pins the ported legacy model as a
// pure function; this file drives it the way main.ts does: the real FireFeedback/FirePredictor
// on the tick path counts PLAYED own shots (the source's g_iShotsFired increments in the
// weapon fire-event handler under EV_IsLocal, played by the client's own prediction -
// event_usp.cpp:59, cs_weapons.cpp pfnPlaybackEvent; server fire events are FEV_NOTHOST), so
// the kick lands at the PREDICTED fire, never at the snapshot echo. Stance fields come from
// the latest 20 Hz snapshot (speed from the predicted velocity; the sim velocity here is the
// value the prediction converges to), and xhairStep runs once per rendered frame, all exactly
// as main.ts wires them.
//
// What this pins (snaps emulated at the production 20 Hz, SNAP_EVERY=5 ticks on the 100 Hz
// tick):
//  1. kick timing: the alpha/gap kick lands on the frame of the predicted fire, BEFORE any
//     snapshot could confirm the shot; when the echo arrives the predictor dedupes it, so the
//     counter does not move and the frame recovers instead of kicking again.
//  2. cap and floor: dist never exceeds 15 and never drops below the stance-adjusted base.
//  3. recovery exactness: once fire stops, dist follows the legacy per-redraw curve
//     d -= d*0.013 + 0.1 (frame-rate dependent in the source, ported faithfully).
//  4. stance from the real snap path: the USP duck halves the gap; a running M4A1 widens it;
//     a ducked M4A1 does NOT shrink (no ACCURACY_DUCK flag in the source).
//  5. the unscoped AWP renders nothing.
// Classification: replica-side measured (not reference-verified). The retail client.dll's
// crosshair is closed-client [U]; the ported curve is [R cs16-client]. E6 stays UNCHECKED.
//
// Mutations this file is known to go red under (demonstrated locally, not committed):
//  - recovery constant 0.013 -> 0.02: test 4 (recovery exactness) dies frame-by-frame.
//  - ACCURACY_DUCK added to the M4A1 flags: test 5 (stance) dies via the ducked-M4A1 floor.
// The kick-at-predicted-fire property (tests 1-2) is pinned by harness construction - the
// counter is the FireFeedback viewFire count - and the main.ts half of that wiring is pinned
// by the source-text pins in crosshair.test.ts. The per-redraw-vs-per-shot increment mutation
// stays pinned by crosshair.test.ts (unit): on this path the counter moves one shot per
// played event.

const SNAP_EVERY = 5 // production SNAP_EVERY: 20 Hz snaps on the 100 Hz tick

interface Frame {
  tick: number
  dist: number
  gapPx: number
  alpha: number
  base: number
  /** Own shots played locally (the g_iShotsFired analog) as of this frame. */
  played: number
  /** Own shot events delivered by snapshots (the server echoes) as of this frame. */
  echoes: number
  /** Tick of the latest snap (the data the stance fields render). */
  snapTick: number
  arrived: boolean
}

interface Opts {
  weapon: string
  duck?: boolean
  move?: boolean
  noFire?: boolean
}

function must<T>(v: T | null | undefined, what: string): T {
  if (v === null || v === undefined) throw new Error(`missing: ${what}`)
  return v
}

// One rAF-style frame loop over the real input + sim-loop + fire-feedback modules, with the
// crosshair step main.ts runs each frame (main.ts hud(): stance from the latest snap, shots
// from the FireFeedback viewFire sink, xhairStep once per frame at the view width).
function runRendered(
  fps: number,
  seconds: number,
  opts: Opts,
): { frames: Frame[]; firstShotTick: number } {
  const g = new Game(loadArena(), 5)
  g.awaitingStart = false
  const a = must(g.addPlayer(1, 'a', 'T'), 'player a')
  g.addPlayer(2, 'b', 'CT')
  for (let i = 0; i < 20; i++) g.step()
  a.guns[1] = newGun(opts.weapon)
  a.slot = 1

  let played = 0 // main.ts xhairShots: incremented by the viewFire sink, wrapped below
  const feedback = new FireFeedback({
    viewFire: () => {
      played++
    },
    eject: () => {},
    play: () => {},
    swing: () => {},
  })

  const meOf = () => {
    const gun = a.guns[a.slot]
    return {
      alive: a.alive,
      weapon: opts.weapon,
      ammo: gun ? gun.ammo : -1,
      reloading: gun ? gun.reloadDoneTick !== 0 : false,
      silenced: gun?.silenced,
      burst: gun?.burstMode,
      pos: a.move.pos,
    }
  }
  // Warm the predictor past the deploy gate (its clock is the client's, not the sim's).
  for (let i = 0; i < 100; i++) {
    g.step()
    feedback.onTick(i * 10, false, false, meOf(), false)
  }

  const sampler = new InputSampler()
  if (opts.duck) sampler.keyDown('ControlLeft')
  if (opts.move) sampler.keyDown('KeyW')
  const fire = !opts.noFire && opts.weapon !== 'awp' // the AWP case only checks visibility
  if (fire) sampler.setFire(true)
  const acc = new TickAccumulator()
  const frames: Frame[] = []
  const st: XhairState = newXhairState()
  let snapTick = -1
  let echoes = 0 // own shot events delivered by snaps (server echoes of predicted shots)
  const pendingEchoTicks: number[] = [] // in-sim shot ticks not yet delivered by a snap
  let stance = { ducked: false, onGround: true, speed: 0, silenced: false, burst: false }
  let prevT = 0
  let seq = 0
  let firstShotTick = -1
  const total = Math.round(seconds * fps)
  for (let f = 1; f <= total; f++) {
    const now = f / fps
    const nowMs = 1000 + now * 1000 // past the warmup clock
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
      // Own-shot kick starts on the local click, as main.ts: fireFeedback BEFORE the sim step.
      feedback.onTick(nowMs, cmd.fire, (cmd.firePresses ?? 0) > 0, meOf(), false)
      for (const e of g.step())
        if (e.t === 'shot' && e.id === a.id) {
          pendingEchoTicks.push(g.tick)
          if (firstShotTick < 0) firstShotTick = g.tick
        }
    })
    // Snap arrival: generated at ticks k*SNAP_EVERY, visible on this frame. Stance and the
    // server echoes update here and hold until the next snap, as in main.ts. A snapshot
    // generated at tick T carries only events through T.
    const lastSnapTick = g.tick - (g.tick % SNAP_EVERY)
    let arrived = false
    if (lastSnapTick > snapTick) {
      snapTick = lastSnapTick
      arrived = true
      const due = pendingEchoTicks.filter((t) => t <= lastSnapTick).length
      for (let i = 0; i < due; i++) feedback.onShotEvent(meOf(), nowMs)
      echoes += due
      pendingEchoTicks.splice(
        0,
        pendingEchoTicks.length,
        ...pendingEchoTicks.filter((t) => t > lastSnapTick),
      )
      const gun = a.guns[a.slot]
      stance = {
        ducked: a.move.ducked,
        onGround: a.move.onGround,
        speed: Math.hypot(a.move.vel[0], a.move.vel[1], a.move.vel[2]),
        silenced: gun?.silenced ?? false,
        burst: gun?.burstMode ?? false,
      }
    }
    if (snapTick < 0) continue // no snap yet: hud() has no `me`, nothing rendered
    const xh = xhairStep(st, opts.weapon, { ...stance, shots: played }, 640)
    if (played > 600) played = 1 // the source wraps the counter at the redraw (ammo.cpp:1685)
    frames.push({
      tick: g.tick,
      dist: xh ? st.dist : Number.NaN,
      gapPx: xh ? xh.gapPx : Number.NaN,
      alpha: xh ? xh.alpha : Number.NaN,
      base: xh ? xh.base : Number.NaN,
      played,
      echoes,
      snapTick,
      arrived,
    })
  }
  return { frames, firstShotTick }
}

describe('E6 dynamic crosshair as rendered', () => {
  it('kicks at the PREDICTED fire, before any snapshot confirms the shot', () => {
    const { frames, firstShotTick } = runRendered(60, 2, { weapon: 'm4a1' })
    const firstPlayed = must(
      frames.find((f) => f.played > 0),
      'a frame with a played shot',
    )
    // The alpha drop IS the first kick's visible signal (the gap floor hides the first +3):
    // it lands on the predicted-fire frame, while no snapshot has confirmed anything yet.
    expect(firstPlayed.echoes).toBe(0)
    expect(firstPlayed.alpha).toBeLessThanOrEqual(165 / 255 + 1e-9) // 200 - 40 + recovery
    // The kick lands the same tick the click produces: the predictor and the sim gate on the
    // same input, so the played count moves on the in-sim shot's own tick.
    expect(firstPlayed.tick).toBeLessThanOrEqual(firstShotTick)
    // (The gap floor hides the first +3 px kick and the 50 ms snap cadence confirms the first
    // shot before the second fires, so the GAP never opens pre-echo; the alpha drop above is
    // the first kick's visible signal. The gap does open over the spray, after echoes.)
    expect(Math.max(...frames.map((f) => f.dist))).toBeGreaterThan(4 + 1)
    expect(Math.max(...frames.map((f) => f.echoes))).toBeGreaterThan(0) // echoes do arrive later
  })

  it('the server echo never double-counts: the confirming snap recovers instead of kicking', () => {
    const { frames } = runRendered(60, 2, { weapon: 'm4a1' })
    const firstEcho = must(
      frames.find((f) => f.echoes > 0),
      'a frame with a delivered echo',
    )
    const idx = frames.indexOf(firstEcho)
    const prev = must(frames[idx - 1], 'the frame before the first echo')
    expect(firstEcho.played).toBe(prev.played) // dedupe: the echo played nothing new
    expect(firstEcho.dist).toBeLessThanOrEqual(prev.dist + 1e-9) // recovery, not a re-kick
    expect(firstEcho.alpha).toBeGreaterThan(prev.alpha) // alpha recovers +2 on that frame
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
    // played count reaches its final value (every later frame recovers, no re-kick).
    const maxPlayed = Math.max(...frames.map((f) => f.played))
    const lastKick = frames.findIndex((f) => f.played === maxPlayed)
    const kickFrame = must(frames[lastKick], 'the final kick frame')
    let d = kickFrame.dist
    const base = kickFrame.base
    for (const f of frames.slice(lastKick + 1)) {
      if (f.played !== maxPlayed) continue // no re-kicks after the final one; defensive
      d = Math.max(d - (d * 0.013 + 0.1), base)
      expect(f.dist).toBeCloseTo(d, 10)
      expect(f.base).toBeCloseTo(base, 10)
    }
    // Fully recovered to the base by the end of the run.
    expect(must(frames[frames.length - 1], 'the last frame').dist).toBeCloseTo(base, 10)
  })

  it('reads stance from the real snap path: USP duck halves the gap, running M4A1 widens it', () => {
    // USP standing carries the source's speed-threshold-0 quirk (always 1.5x); ducking halves it.
    const { frames: duck } = runRendered(60, 1.5, { weapon: 'usp', duck: true, noFire: true })
    const duckIdle = must(duck[duck.length - 1], 'the last ducked frame')
    expect(duckIdle.base).toBeCloseTo(4, 10) // 8 * 0.5
    expect(duckIdle.dist).toBeCloseTo(4, 10) // recovered down to the ducked floor
    const { frames: stand } = runRendered(60, 1, { weapon: 'usp', noFire: true })
    expect(must(stand[stand.length - 1], 'the last standing frame').base).toBeCloseTo(12, 10)
    // M4A1 at speed >= 140 u/s widens the base 1.5x (4 -> 6).
    const { frames: run } = runRendered(60, 1, { weapon: 'm4a1', move: true, noFire: true })
    const moving = run.filter((f) => f.base > 4)
    expect(moving.length).toBeGreaterThan(0)
    for (const f of moving) expect(f.base).toBeCloseTo(6, 10)
    // The M4A1 has NO duck flag in the source (ammo.cpp:1243): ducked, it keeps the base 4.
    const { frames: m4duck } = runRendered(60, 1.5, { weapon: 'm4a1', duck: true, noFire: true })
    expect(must(m4duck[m4duck.length - 1], 'the last ducked M4A1 frame').base).toBeCloseTo(4, 10)
  })

  it('renders nothing for the unscoped AWP', () => {
    for (const f of runRendered(60, 1, { weapon: 'awp', noFire: true }).frames) {
      expect(f.gapPx).toBeNaN() // xhairStep returned null: no crosshair drawn
    }
  })

  it('the spray is actually exercised: shots play locally, echo later, and alpha bottoms out', () => {
    const { frames } = runRendered(60, 2, { weapon: 'm4a1' })
    expect(Math.max(...frames.map((f) => f.played))).toBeGreaterThan(5) // a real spray played
    expect(Math.min(...frames.map((f) => f.alpha))).toBeLessThanOrEqual(120 / 255 + 1e-9)
  })
})
