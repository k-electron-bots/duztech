import { describe, expect, it } from 'vitest'
import { Game, loadArena, newGun, type PlayerInput } from '@duztech/sim'
import { InputSampler } from '../src/input'
import { applyViewPunch, decayViewPunch, type ViewPunch } from '../src/punch'
import { TickAccumulator, sampleTickCmd } from '../src/sim-loop'

// Row E4 (docs/fidelity-coverage.md List 4), replica side: view punch AS RENDERED over an
// M4A1 spray at several display rates. spray-frame-rate.test.ts covers the sim punch and the
// shot directions; this file exercises the punch.ts view layer on the real per-frame path.
//
// The rendered mechanism (main.ts:1140): the camera's punch is ALWAYS the last snapshot's
// punch state (punchFromSnap), decayed by the wall time since that snap arrived
// (decayViewPunch, the PM_DropPunchAngle curve stepped at the sim tick); input yaw/pitch are
// untouched. There is no predicted punch between the 20 Hz snaps, so the rendered view
// presents exactly the server-confirmed punch, re-seeded at every snap arrival.
//
// What this pins, over a 2 s spray at 30/60/90/144/240 fps with snaps emulated at the
// production 20 Hz (SNAP_EVERY=5 ticks), arrival detected on the first frame past the snap
// tick (transport latency shifts every rate equally, E19 mechanism):
//  1. re-seed exactness: on an arrival frame the rendered punch IS the snap's punch.
//  2. between arrivals the rendered punch magnitude only decays (no runaway, no drift).
//  3. rate independence: at matched sim ticks the rendered view agrees across rates within
//     one frame of decay at the slower rate - bound computed from the mechanism,
//     (10 + L*0.5)/rate with L the observed max snap magnitude; committed after the data,
//     mechanism argument independent of it (E19 precedent).
// Classification: replica-side measured (not reference-verified). The reference client's
// rendered punch is C-capture, derived reference; row E4 stays UNCHECKED.
//
// Mutations this file is known to go red under (demonstrated locally, not committed):
//  - decayViewPunch growth instead of shrink (len + ...): tests 2 (decay-only) and 3
//    (rate agreement) die.
//  - applyViewPunch pitch-sign flip (pitch + p.pitch): test 1 (re-seed exactness) dies -
//    the camera would kick DOWN into a spray while shots go up.

const RATES = [30, 60, 90, 144, 240]
const SNAP_EVERY = 5 // production SNAP_EVERY: 20 Hz snaps on the 100 Hz tick
const AIM_TOL_DEG = 0.05 // judge starting guide for aim-affecting values

interface Frame {
  tick: number
  viewPitch: number
  viewYaw: number
  punchLen: number
  snapTick: number
  snapPitch: number
  snapYaw: number
  snapAgeSec: number
  arrived: boolean
}

// One rAF-style frame loop over the real input + sim-loop modules, with the punch.ts view
// step main.ts runs each frame: rendered = applyViewPunch(aim, decayViewPunch(snap, age)).
// Aim held at 0/0 (no mouse) so every rendered degree is punch.
function runRenderedSpray(fps: number, seconds: number): Frame[] {
  const g = new Game(loadArena(), 5)
  g.awaitingStart = false
  const a = g.addPlayer(1, 'a', 'T')
  g.addPlayer(2, 'b', 'CT')
  for (let i = 0; i < 20; i++) g.step()
  a.guns[1] = newGun('m4a1')
  a.slot = 1
  for (let i = 0; i < 100; i++) g.step() // past the deploy lock

  const sampler = new InputSampler()
  sampler.setFire(true)
  const acc = new TickAccumulator()
  const frames: Frame[] = []
  let snap: ViewPunch = { pitch: 0, yaw: 0 }
  let snapTick = -1
  let snapAt = 0 // wall time of the arrival frame (main.ts renders age = now - lastSnapAt)
  let prevT = 0
  let seq = 0
  const total = Math.round(seconds * fps)
  for (let f = 1; f <= total; f++) {
    const now = f / fps
    if (now >= seconds - 0.5) sampler.setFire(false) // last 0.5 s: recovery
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
      g.step()
    })
    // Snap emission and arrival: generated at ticks k*SNAP_EVERY, visible on this frame.
    const gun = a.guns[a.slot]
    const lastSnapTick = g.tick - (g.tick % SNAP_EVERY)
    let arrived = false
    if (lastSnapTick > snapTick && gun) {
      snap = { pitch: gun.punchPitch, yaw: gun.punchYaw }
      snapTick = lastSnapTick
      snapAt = now
      arrived = true
    }
    const ageSec = now - snapAt
    const vp = decayViewPunch(snap, ageSec)
    const view = applyViewPunch(0, 0, vp)
    frames.push({
      tick: g.tick,
      snapTick,
      viewPitch: view.pitch,
      viewYaw: view.yaw,
      punchLen: Math.hypot(vp.pitch, vp.yaw),
      snapPitch: snap.pitch,
      snapYaw: snap.yaw,
      snapAgeSec: ageSec,
      arrived,
    })
  }
  return frames
}

describe('E4 view punch as rendered', () => {
  it('re-seeds exactly from the snapshot on every arrival frame', () => {
    for (const fps of RATES) {
      for (const f of runRenderedSpray(fps, 2)) {
        if (!f.arrived) continue
        // age 0 at the arrival frame: the rendered view IS the snap's punch, aim untouched.
        expect(f.viewPitch).toBeCloseTo(-f.snapPitch, 10)
        expect(f.viewYaw).toBeCloseTo(f.snapYaw, 10)
      }
    }
  })

  it('only decays between arrivals: rendered magnitude never exceeds the latest snap', () => {
    for (const fps of RATES) {
      for (const f of runRenderedSpray(fps, 2)) {
        expect(f.punchLen).toBeLessThanOrEqual(Math.hypot(f.snapPitch, f.snapYaw) + 1e-9)
      }
    }
  })

  it('rendered view agrees across display rates at matched sim ticks', () => {
    const runs = RATES.map((fps) => ({ fps, frames: runRenderedSpray(fps, 2) }))
    const baseRun = runs[RATES.length - 1] // 240 fps
    if (!baseRun) throw new Error('Missing 240 fps reference run')
    const base = baseRun.frames
    const byTick = new Map<number, Frame>()
    for (const f of base) if (!byTick.has(f.tick)) byTick.set(f.tick, f)
    // Two mechanism terms (E19 precedent: constants observed, the bound argument
    // independent of the data):
    //  - one-tick shot-timing shift between rates (E2/E5: shot ticks within 1 at 30/60
    //    fps): at a matched tick the two runs' snaps can differ by one shot's punch, K,
    //    taken as the observed max snap-to-snap vector delta (a snap window is 5 ticks <
    //    the ~9 tick M4A1 cycle, so it holds at most one shot).
    //  - arrival-frame quantization: up to one frame of extra decay at the slower rate,
    //    (10 + L*0.5)/fps with L the observed max snap magnitude.
    // In the recovery phase (fire stopped) no shots remain, so only the decay terms
    // apply, plus one tick of decay for the same one-tick shift.
    let L = 0
    let K = 0
    for (const { frames } of runs) {
      let prev: Frame | null = null
      for (const f of frames) {
        L = Math.max(L, Math.hypot(f.snapPitch, f.snapYaw))
        if (prev && f.snapTick !== prev.snapTick)
          K = Math.max(K, Math.hypot(f.snapPitch - prev.snapPitch, f.snapYaw - prev.snapYaw))
        prev = f
      }
    }
    const firstRun = runs[0]
    if (!firstRun) throw new Error('Missing first display-rate run')
    const recoverTick = Math.max(...firstRun.frames.map((f) => f.tick)) - 50
    for (const { fps, frames } of runs) {
      const decayFrame = (10 + L * 0.5) / fps
      let worstSpray = 0
      let worstRecover = 0
      for (const f of frames) {
        const b = byTick.get(f.tick)
        if (!b) continue
        const d = Math.max(Math.abs(f.viewPitch - b.viewPitch), Math.abs(f.viewYaw - b.viewYaw))
        if (f.tick >= recoverTick) worstRecover = Math.max(worstRecover, d)
        else worstSpray = Math.max(worstSpray, d)
      }
      expect(worstSpray).toBeLessThanOrEqual(K + decayFrame + AIM_TOL_DEG)
      expect(worstRecover).toBeLessThanOrEqual(decayFrame + (10 + L * 0.5) * 0.01 + AIM_TOL_DEG)
    }
  })

  it('the spray is actually exercised: snaps carry a growing, then recovering punch', () => {
    const frames = runRenderedSpray(60, 2)
    const maxSnap = Math.max(...frames.map((f) => Math.hypot(f.snapPitch, f.snapYaw)))
    expect(maxSnap).toBeGreaterThan(0.6) // at least one M4A1 kick confirmed
    const last = frames[frames.length - 1]
    if (!last) throw new Error('Missing final rendered frame')
    expect(Math.hypot(last.snapPitch, last.snapYaw)).toBeLessThan(maxSnap) // decayed post-spray
  })
})
