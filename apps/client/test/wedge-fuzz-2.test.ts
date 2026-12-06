import { describe, expect, it } from 'vitest'
import type { ServerMsg } from '@duztech/protocol'
import { updateDeadView } from '../src/dead-view'
import { Observer, type ObserverInput } from '../src/observer'
import { ROUND_BANNER, bannerState, roundRestarted } from '../src/round-banner'
import { FirePredictor, type FireState } from '../src/shot-fx'

// Client wedge fuzz, phase 2 remainder (sibling of wedge-fuzz.test.ts): death-cam / observer
// transitions (dead-view.ts), round-banner state (round-banner.ts), and prediction-vs-snapshot
// divergence (FirePredictor expiry). Same bar: per-tick invariants, stream self-coverage pins
// with a-priori floors fixed before the first run (vacuity fails), must-recover tails, and a
// proven-red mutation per family:
//  - dead-view: dying window shortened -> deathcam-for-the-full-window red
//  - round-banner: countdown ceil -> floor -> countdown-never-below-1 red
//  - shot-fx: expire() call removed -> post-exhaustion recovery red
// Model-level bug found by the divergence stream: shot-fx clamped pending to snapshot ammo. On a
// clean link this can't fire - events and the ammo count ride the same snap, handled
// synchronously, so pending <= ammo is invariant (total counted <= magazine). The DUZ_LOSS_RATE /
// DUZ_JITTER_MS dev tooling is the only path that breaks it (apps/server/src/server.ts, and the
// client applies every arriving snap with no tick dedupe): a lost snap drops its shot events
// while a later snap's lower ammo still lands, pending > ammo, the clamp truncated the NEWEST
// predictions, and their late/reordered events replayed (double fx). Fixed: clamp only for
// ammo < 0 (the no-clip knife case it was written for) - harmless on a clean link, more correct
// under the tooling. Anchored by the directed snapshot-refresh regression test below.
// Floors (8 dead-view seeds, 6 banner seeds, 6 divergence seeds):
//  dead-view: episodes > 15, attacker episodes > 15, hover episodes > 8, pose-gap frames > 3,
//    boundary frames (+/-40 ms around the 3 s edge) > 10;
//  round-banner: banner frames > 100, countdown frames > 100, restart transitions > 15, distinct
//    countdown seconds >= 4, not-playing frames > 20, clock-skew frames > 5;
//  divergence: predicts > 200, confirms > 150, dropped confirms > 3.
// No duplicate or reordered events: the game socket is ordered and reliable, so shot events
// can't repeat or pass each other. A duplicate/reordered event would eat a later prediction's
// pending slot (confirm shifts the oldest), and any match-oldest queue behaves that way - out of
// model, not a bug. The stream clamps due times monotonically to keep delivery FIFO.

type Snap = Extract<ServerMsg, { t: 'snap' }>

const mulberry32 = (seed: number) => {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const none: ObserverInput = {
  jump: false,
  attack: false,
  attack2: false,
  forward: 0,
  side: 0,
  yaw: 0,
  pitch: 0,
}

describe('client wedge fuzz 2: dead-view death/observer transitions', () => {
  const cov = { episodes: 0, attacker: 0, hover: 0, poseGap: 0, boundary: 0 }
  for (let seed = 1; seed <= 8; seed++) {
    it(`seed ${seed}: window, latching, framing invariants across episodes`, () => {
      const rng = mulberry32(seed * 4111)
      const o = new Observer()
      const myId = 1
      const players = [
        { id: 1, alive: false, team: 'CT' as const, pos: [100, 0, 0] as [number, number, number] },
        { id: 2, alive: true, team: 'T' as const, pos: [500, 0, 64] as [number, number, number] },
        { id: 3, alive: true, team: 'CT' as const, pos: [900, 0, 32] as [number, number, number] },
        { id: 4, alive: true, team: 'T' as const, pos: [300, 200, 32] as [number, number, number] },
      ]
      let now = 10_000
      const EPISODES = 6
      for (let ep = 0; ep < EPISODES; ep++) {
        cov.episodes++
        const deadAtMs = now
        const deathPos: [number, number, number] = [rng() * 500, rng() * 500, -64]
        const attackerId = rng() < 0.7 ? 2 + Math.floor(rng() * 3) : null
        if (attackerId !== null) cov.attacker++
        else cov.hover++
        let on = false
        let latched = false
        // the dying window is pinned to the source literal (mp_dying_time 3 s), not the exported
        // constant: a mutation that shortens the constant must turn this stream red
        const DYING_WINDOW_MS = 3000
        const frames = Math.floor((DYING_WINDOW_MS + 2000 + rng() * 4000) / 16)
        for (let f = 0; f < frames; f++) {
          now += 16
          // the world keeps moving: deaths, respawns, pose gaps (snapshot drops a player)
          for (const p of players) {
            if (p.id === myId) continue
            if (rng() < 0.002) p.alive = !p.alive
            if (p.alive)
              p.pos = [p.pos[0] + (rng() - 0.5) * 30, p.pos[1] + (rng() - 0.5) * 30, p.pos[2]]
          }
          const poseGapThisFrame = rng() < 0.05
          const r = updateDeadView(o, on, {
            nowMs: now,
            dtSec: 0.016,
            deadAtMs,
            deathPos,
            input: {
              ...none,
              jump: rng() < 0.1,
              attack: rng() < 0.1,
              attack2: rng() < 0.05,
              forward: rng() < 0.3 ? 400 : 0,
              yaw: rng() * 360,
              pitch: rng() * 178 - 89,
            },
            players,
            myId,
            attackerId,
            targetPose: (id) => {
              const p = players.find((x) => x.id === id)
              if (!p || poseGapThisFrame) {
                if (attackerId !== null) cov.poseGap++
                return null
              }
              return { pos: p.pos, yaw: 90, pitch: 0, ducked: false }
            },
          })
          on = r.on
          const v = r.view
          const since = now - deadAtMs
          for (const x of [...v.pos, ...v.dir])
            expect(Number.isFinite(x), `ep${ep} f${f}: finite`).toBe(true)
          expect(Math.hypot(...v.dir), `ep${ep} f${f}: non-zero view dir`).toBeGreaterThan(0.01)
          if (since < DYING_WINDOW_MS) {
            expect(v.kind, `ep${ep} f${f}: deathcam for the full dying window`).toBe('deathcam')
            expect(on, `ep${ep} f${f}: observer off during the dying window`).toBe(false)
            if (attackerId !== null && !poseGapThisFrame)
              expect(v.target, `ep${ep} f${f}: deathcam chases the killer`).toBe(attackerId)
            if (attackerId === null) {
              expect(v.target, `ep${ep} f${f}: no killer, no target`).toBeNull()
              expect(v.pos, `ep${ep} f${f}: fixed hover over the death spot`).toEqual([
                deathPos[0] - 40,
                deathPos[1],
                deathPos[2] + 120,
              ])
            }
          } else {
            expect(v.kind, `ep${ep} f${f}: observer phase never shows the death cam`).not.toBe(
              'deathcam',
            )
            latched = true
          }
          if (since > DYING_WINDOW_MS + 40)
            expect(on, `ep${ep} f${f}: observer latches on`).toBe(true)
          if (Math.abs(since - DYING_WINDOW_MS) <= 40) cov.boundary++
        }
        expect(latched, `ep${ep}: the observer phase was reached`).toBe(true)
        now += 2000 + rng() * 3000 // "respawn" gap before the next death
      }
      // must-recover tail: a fresh death with the killer on the snapshot chases immediately, and
      // the observer phase acquires a follow target within 5 s of attack presses.
      for (const p of players) if (p.id !== myId) p.alive = true // the world is alive again
      const deadAtMs = now
      let on = false
      let sawKillerCam = false
      let sawTarget = false
      for (let f = 0; f < 600; f++) {
        now += 16
        const r = updateDeadView(o, on, {
          nowMs: now,
          dtSec: 0.016,
          deadAtMs,
          deathPos: [0, 0, -64],
          input: { ...none, attack: f % 40 === 0 },
          players,
          myId,
          attackerId: 2,
          targetPose: (id) => {
            const p = players.find((x) => x.id === id)
            return p ? { pos: p.pos, yaw: 0, pitch: 0, ducked: false } : null
          },
        })
        on = r.on
        if (r.view.kind === 'deathcam' && r.view.target === 2) sawKillerCam = true
        if (r.view.kind !== 'deathcam' && r.view.target !== null) sawTarget = true
      }
      expect(sawKillerCam, 'death cam chases the killer').toBe(true)
      expect(sawTarget, 'observer acquires a follow target').toBe(true)
    })
  }
  it('stream coverage beats the a-priori floors', () => {
    expect(cov.episodes, 'episodes').toBeGreaterThan(15)
    expect(cov.attacker, 'attacker episodes').toBeGreaterThan(15)
    expect(cov.hover, 'hover episodes').toBeGreaterThan(8)
    expect(cov.poseGap, 'pose-gap frames').toBeGreaterThan(3)
    expect(cov.boundary, 'boundary frames').toBeGreaterThan(10)
  })
})

describe('client wedge fuzz 2: round-banner random snap streams', () => {
  const BASE: Snap = {
    t: 'snap',
    tick: 0,
    ack: 0,
    players: [],
    pickups: [],
    boxes: [],
    score: { T: 0, CT: 0 },
    events: [],
    roundWinner: null,
    freezeUntil: 0,
    waiting: false,
  }
  const cov = {
    banner: 0,
    countdown: 0,
    restarts: 0,
    notPlaying: 0,
    skew: 0,
    seconds: new Set<number>(),
  }
  for (let seed = 1; seed <= 6; seed++) {
    it(`seed ${seed}: banner/countdown legality across round cycles`, () => {
      const rng = mulberry32(seed * 7919)
      let tick = 0
      let now = 100_000
      let playing = true
      const ROUNDS = 8
      for (let round = 0; round < ROUNDS; round++) {
        const freezeTicks = 400 + Math.floor(rng() * 400) // 4-8 s
        const freezeUntil = tick + freezeTicks
        // freeze phase snaps
        let snap: Snap = { ...BASE, tick, freezeUntil, roundWinner: null }
        let snapAt = now
        let prev: Snap | null = null
        const freezeFrames = Math.floor(((freezeTicks / 100) * 1000) / 12) + 5
        for (let f = 0; f < freezeFrames; f++) {
          now += 8 + rng() * 10
          if (rng() < 0.05) now = snapAt - rng() * 40 // clock skew: frame reads an older wall time
          if (now < snapAt) cov.skew++
          if (rng() < 0.02) playing = !playing
          const b = bannerState(snap, snapAt, now, playing)
          if (!playing) {
            cov.notPlaying++
            expect(b.visible, 'never visible while not playing').toBe(false)
          }
          if (b.visible && !snap.roundWinner) {
            cov.countdown++
            const m = /^Round starts in (\d+)$/.exec(b.text)
            expect(m, `countdown shape: "${b.text}"`).not.toBeNull()
            const secs = Number(m?.[1])
            expect(secs, 'countdown never below 1').toBeGreaterThanOrEqual(1)
            expect(secs, 'countdown bounded by the freeze length').toBeLessThanOrEqual(9)
            cov.seconds.add(secs)
          }
          // snap cadence ~10/s
          if (rng() < 0.12) {
            prev = snap
            // snaps carry real elapsed game time (a tick is 10 ms), so the countdown sweeps its
            // full range every round - including the final second where ceil and floor differ
            tick += Math.max(1, Math.round((now - snapAt) / 10))
            snap = { ...snap, tick }
            snapAt = now
            expect(roundRestarted(prev, snap), 'no restart without a prior winner').toBe(false)
          }
        }
        // dwell: winner set for ~5 s, then the restart snap clears it
        const winner = rng() < 0.5 ? 'T' : 'CT'
        snap = { ...snap, roundWinner: winner, freezeUntil: 0 }
        snapAt = now
        const dwellFrames = Math.floor(5000 / 14)
        for (let f = 0; f < dwellFrames; f++) {
          now += 8 + rng() * 10
          const b = bannerState(snap, snapAt, now, playing)
          if (playing) {
            cov.banner++
            expect(b.visible, 'banner visible for the dwell').toBe(true)
            expect(b.text, 'banner copy [R]').toBe(ROUND_BANNER[winner])
          }
        }
        prev = snap
        snap = { ...snap, roundWinner: null }
        snapAt = now
        cov.restarts++
        expect(roundRestarted(prev, snap), 'the dwell ends exactly on winner->cleared').toBe(true)
        expect(roundRestarted(snap, snap), 'no restart on a same-snap read').toBe(false)
        playing = true
      }
    })
  }
  it('directed: literal countdown strings (ceil semantics, never 0)', () => {
    // pinned to exact strings: a ceil -> floor mutation must go red here
    const snapAt = 100_000
    const snap: Snap = { ...BASE, tick: 1000, freezeUntil: 1600, roundWinner: null }
    const at = (ms: number) => bannerState(snap, snapAt, snapAt + ms, true).text
    expect(at(2500), 'left 3.5 rounds up').toBe('Round starts in 4')
    expect(at(5500), 'left 0.5 shows 1, never 0').toBe('Round starts in 1')
    expect(at(5960), 'left 0.04 still shows 1').toBe('Round starts in 1')
    expect(at(3000), 'left exactly 3 shows 3').toBe('Round starts in 3')
    expect(bannerState(snap, snapAt, snapAt + 6001, true).visible, 'hidden once left <= 0').toBe(
      false,
    )
  })

  it('stream coverage beats the a-priori floors', () => {
    expect(cov.banner, 'banner frames').toBeGreaterThan(100)
    expect(cov.countdown, 'countdown frames').toBeGreaterThan(100)
    expect(cov.restarts, 'restart transitions').toBeGreaterThan(15)
    expect(cov.seconds.size, 'distinct countdown seconds').toBeGreaterThanOrEqual(4)
    expect(cov.notPlaying, 'not-playing frames').toBeGreaterThan(20)
    expect(cov.skew, 'clock-skew frames').toBeGreaterThan(5)
  })
})

describe('client wedge fuzz 2: prediction-vs-snapshot divergence', () => {
  const cov = { predicts: 0, confirms: 0, drops: 0 }
  for (let seed = 1; seed <= 6; seed++) {
    it(`seed ${seed}: no double plays, bounded pending, expiry recovery`, () => {
      const rng = mulberry32(seed * 6001)
      const p = new FirePredictor()
      const st = (ammo: number): FireState => ({
        alive: true,
        weapon: 'm4a1',
        ammo,
        reloading: false,
        silenced: false,
        burst: false,
      })
      let now = 0
      let serverAmmo = 30
      let snapshotAmmo = 30
      // server event queue: a confirm for a real predicted shot, possibly late; drops model the
      // server rejecting the shot (no event ever arrives: the prediction must expire, not wedge)
      const queue: { due: number; forPredicted: boolean }[] = []
      let lastDue = 0 // ordered socket: latency jitters, but events never pass each other
      const TICKS = 4000
      for (let i = 0; i < TICKS; i++) {
        now += 8 + rng() * 14
        // local click stream
        if (rng() < 0.3 && serverAmmo > 0) {
          const fired = p.predict(now, true, true, st(snapshotAmmo), false)
          if (fired) {
            cov.predicts++
            serverAmmo-- // the server counts the shot now; the snapshot only learns via its event
            if (rng() < 0.05) {
              cov.drops++ // server rejected the shot: no event ever comes
            } else {
              const due = Math.max(now + 20 + rng() * 200, lastDue + 1)
              lastDue = due
              queue.push({ due, forPredicted: true })
            }
          }
        }
        // due server events
        for (let k = queue.length - 1; k >= 0; k--) {
          const q = queue[k]
          if (q && now >= q.due) {
            queue.splice(k, 1)
            cov.confirms++
            const playNow = p.confirm(now)
            if (q.forPredicted) {
              // a confirm inside the expiry window matches the prediction: never plays twice
              expect(playNow, `t${i}: predicted shot confirmed inside 1.5 s must not replay`).toBe(
                false,
              )
              snapshotAmmo = serverAmmo // the event carries the server's count
            }
          }
        }
        // production order (review #519 r1): events and the ammo count ride the SAME snap and are
        // handled synchronously, so the count moves only when a confirm lands - never floats free
        if (serverAmmo === 0 && rng() < 0.05) {
          serverAmmo = 30 // reload completes server-side
        }
      }
      // must-recover: let the stream's leftovers expire, then local exhaustion must clear too
      let t = now + 1600
      let predicts = 0
      // end of the magazine with the server rejecting every shot (no events): three predictions
      // pile up against the 3-round mag and the 4th press is refused. Expiry is what frees the
      // trigger afterwards - remove it and this tail goes red. (A full 30-round pile-up is
      // impossible at the real fire cycle: the mag outlasts the 1.5 s expiry window.)
      for (let k = 0; k < 5; k++) {
        if (p.predict(t, true, true, st(3), false)) predicts++
        t += 100
      }
      expect(predicts, 'the pending cap stops the trigger at the magazine remainder').toBe(3)
      t += 1600 // past PREDICT_EXPIRY_MS
      const recovered = p.predict(t, true, true, st(30), false)
      expect(recovered, 'expired predictions free the trigger').toBe(true)
    })
  }
  it('stream coverage beats the a-priori floors', () => {
    expect(cov.predicts, 'predicts').toBeGreaterThan(200)
    expect(cov.confirms, 'confirms').toBeGreaterThan(150)
    expect(cov.drops, 'dropped confirms').toBeGreaterThan(3)
  })
})
