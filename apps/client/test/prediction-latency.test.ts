import { describe, expect, it } from 'vitest'
import { loadArena, newPlayerMove, stepPlayer, weapon, type PlayerMove } from '@duztech/sim'
import type { Cmd } from '@duztech/protocol'
import { InputSampler } from '../src/input'
import { sampleTickCmd, toUser } from '../src/sim-loop'
import { type PredState, type SnapMsg, reconcileSnap } from '../src/reconcile'
import { predictStep } from '../src/solid-others'

// Rows E21/E22 (docs/fidelity-coverage.md), judge pass bars set A PRIORI 2026-12-04:
// - Snap corrections (err > 64 u): ZERO at every latency; one snap fails the run.
// - Smooth correction magnitude: max <= 4 u at 0/50 ms, <= 6 u at 100 ms; p95 <= 1 u everywhere.
// - Placement: corrections only within +/-2 ticks of a scripted input-transition event (duck
//   press/release, jump landing, weapon switch); ZERO corrections in steady-state movement.
// - Frequency: <= 1 smooth correction per transition event on average.
// - E21 trajectory: post-reconcile predicted path converges with the confirmed path; end-of-run
//   final position within 1 u; per-tick divergence shares the correction bounds.
// Latency labels are one-way added delay per stream, symmetric on cmd and snap:
// 0/50/100 ms one-way = 0/100/200 ms RTT (LAN, typical, bad-connection).
//
// The harness drives the REAL client path: InputSampler -> captureFrame (apply-forward, B) ->
// sampleTickCmd -> predictStep, outbox batching like main.ts (flush at >= 3 cmds, up to 10), the
// real reconcileSnap on every snapshot. The "server" is the real stepPlayer consuming ONE cmd per
// 10 ms tick from its queue (repeating the last cmd on starvation, like room.ts), broadcasting a
// snapshot every tick with ack = last consumed seq, exactly like packages/room. Delay queues are
// the E26 test-side latency injector (deterministic added delay; judge: sufficient for these
// rows). Weapon switch is modeled as instant on the cmd (no deploy time) - the prediction-error
// window it opens is the point; documented simplification.

const DEBUG = !!process.env.PRED_LATENCY_DEBUG
const predHist = new Map<number, number[]>()
const X0 = -2499.99
const Y0 = -987.99
const START = -27.9688 - 36

/** Deterministic added-delay line (E26 test-side injector). */
class DelayQueue<T> {
  private q: { at: number; item: T }[] = []
  constructor(private delayMs: number) {}
  push(nowMs: number, item: T): void {
    this.q.push({ at: nowMs + this.delayMs, item })
  }
  drain(nowMs: number): T[] {
    const out: T[] = []
    while (this.q.length && (this.q[0] as { at: number }).at <= nowMs)
      out.push((this.q.shift() as { item: T }).item)
    return out
  }
  get empty(): boolean {
    return this.q.length === 0
  }
}

interface Seg {
  ticks: number
  forward?: number
  side?: number
  jump?: boolean
  duck?: boolean
  yawRate?: number // deg per tick (airstrafe)
  slot?: number
}

/** The judge-mandated script: E2 coverage + gap exercisers + steady-state controls. */
function script(): Seg[] {
  const hold = (ticks: number, s: Partial<Seg>): Seg => ({ ticks, ...s })
  if (process.env.PRED_LATENCY_STEADY) return [hold(700, { forward: 1 })]
  return [
    hold(100, { forward: 1 }), // accel to full speed (steady-state control)
    hold(20, { side: -1 }), // A/D reversal control: steady-state, zero corrections expected
    hold(20, { side: 1 }),
    hold(20, { side: -1 }),
    hold(20, { side: 1 }),
    hold(50, { forward: 1 }),
    hold(5, { forward: 1, jump: true }), // jump tap at speed
    hold(45, { forward: 1 }),
    hold(30, { forward: 1, jump: true }), // jump hold
    hold(30, { forward: 1 }),
    hold(4, { forward: 1, jump: true }), // bhop-style chain
    hold(26, { forward: 1 }),
    hold(4, { forward: 1, jump: true }),
    hold(26, { forward: 1 }),
    hold(4, { forward: 1, jump: true }),
    hold(30, { forward: 1 }),
    hold(60, { forward: 1, duck: true }), // duck transition mid-run at full speed + duckwalk
    hold(60, { forward: 1 }), // release at speed
    hold(4, { forward: 1, jump: true }), // landing directly into a duck press (worst case)
    hold(30, { forward: 1, duck: true }),
    hold(30, { forward: 1 }),
    hold(10, { forward: 1, slot: 1 }), // weapon switch knife -> m4a1 mid-run (velMod/maxSpeed gap)
    hold(60, { forward: 1 }),
    hold(10, { forward: 1, slot: 3 }), // and back to knife
    hold(60, { forward: 1 }),
    hold(10, { forward: 1, jump: true, side: 1, yawRate: 2 }), // airstrafe segment
    hold(30, { forward: 1, side: 1, yawRate: 2 }),
    hold(40, {}), // decel to stop
  ]
}

interface Correction {
  tick: number
  err: number
  kind: 'snap' | 'smooth' | 'ok'
  pending: number
}

interface RunResult {
  corrections: Correction[]
  endDivergence: number
  events: number[]
  maxPending: number
}

function run(latencyMs: number): RunResult {
  const bsp = loadArena().bsp
  const toServer = new DelayQueue<Cmd[]>(latencyMs)
  const toClient = new DelayQueue<SnapMsg>(latencyMs)
  // Client state
  const live = new InputSampler()
  const frame = new InputSampler()
  const predSt: PredState = {
    pred: newPlayerMove([X0, Y0, START], 0),
    predInit: false,
    pending: [],
  }
  const outbox: Cmd[] = []
  let clientWeapon = 'knife'
  let yaw = 0
  let seq = 0
  const corrections: Correction[] = []
  let maxPending = 0
  // Server state (authoritative)
  const server: PlayerMove = newPlayerMove([X0, Y0, START], 0)
  const serverQueue: Cmd[] = []
  let serverLast: Cmd | undefined
  let serverWeapon = 'knife'
  let serverTick = 0
  let lastSeq = 0
  let serverDucked = false
  let serverOnGround = true
  const events = new Set<number>()
  const segs = script()
  const totalTicks = segs.reduce((n, s) => n + s.ticks, 0)
  // Client-side key state from the script (events land on frame boundaries, like production).
  const want = (code: string, on: boolean) => {
    const held = live.held.has(code)
    if (on && !held) live.keyDown(code)
    else if (!on && held) live.keyUp(code)
  }
  let segIdx = 0
  let segLeft = segs[0]?.ticks ?? 0
  let snapLog: SnapMsg | undefined
  let snapTickCtx = 0
  const ctx = {
    bsp,
    myId: 1,
    players: undefined as SnapMsg['players'] | undefined,
    maxSpeedFor: (id: string) => weapon(id).speed,
    onCorrection: (
      err: number,
      kind: 'snap' | 'smooth' | 'ok',
      pending: number,
      dxyz?: [number, number, number],
    ) => {
      corrections.push({ tick: snapTickCtx, err, kind, pending })
      const hist = predHist.get((snapLog as { ack?: number })?.ack ?? -1)
      const meP = (snapLog as { players?: { pos: number[] }[] })?.players?.[0]?.pos
      if (DEBUG && hist && meP) {
        const hd = Math.hypot(hist[0] - meP[0], hist[1] - meP[1], hist[2] - meP[2])
        if (hd > 0.5)
          console.log(
            `DBG2 snapTick=${snapTickCtx} ackDiv=${hd.toFixed(2)} hdx=${(hist[0] - meP[0]).toFixed(2)} hdy=${(hist[1] - meP[1]).toFixed(2)} hdz=${(hist[2] - meP[2]).toFixed(2)}`,
          )
      }
      if (DEBUG && err > 3)
        console.log(
          `DBG snapTick=${snapTickCtx} pend=${pending} p0seq=${(predSt.pending[0] as { seq?: number })?.seq} p0jump=${(predSt.pending[0] as { jump?: boolean })?.jump} dx=${dxyz?.[0].toFixed(2)} dy=${dxyz?.[1].toFixed(2)} dz=${dxyz?.[2].toFixed(2)}`,
        )
    },
  }
  const totalIters = totalTicks + Math.ceil(latencyMs / 10) + 20 // drain tail
  for (let i = 0; i <= totalIters; i++) {
    const t = i * 10
    // ---- client frame (100 fps: one frame per tick) ----
    // Production gates cmd production on predInit (simTicks returns before the first snapshot);
    // the sampler and the frame-boundary capture run regardless, so held keys are current when
    // the first snapshot arrives - exactly like a player holding W through spawn.
    const seg: Seg = i < totalTicks ? (segs[segIdx] as Seg) : ({} as Seg)
    want('KeyW', (seg.forward ?? 0) > 0)
    want('KeyS', (seg.forward ?? 0) < 0)
    want('KeyD', (seg.side ?? 0) > 0)
    want('KeyA', (seg.side ?? 0) < 0)
    want('Space', seg.jump ?? false)
    want('ControlLeft', seg.duck ?? false)
    if (seg.slot !== undefined) live.setSlot(seg.slot)
    yaw += seg.yawRate ?? 0
    if (i < totalTicks && --segLeft <= 0 && segIdx < segs.length - 1) {
      segIdx++
      segLeft = (segs[segIdx] as Seg).ticks
    }
    live.captureFrame(frame)
    if (predSt.predInit) {
      const { cmd, user } = sampleTickCmd(frame, {
        seq: ++seq,
        yaw,
        pitch: 0,
        seed: 0,
        viewTick: 0,
      })
      // main.ts simTicks: predict with the latest confirmed weapon, queue for replay, batch-send.
      predictStep(bsp, predSt.pred, user, weapon(clientWeapon).speed, snapLog?.players, 1)
      predSt.pred.yaw = cmd.yaw
      predHist.set(cmd.seq, [predSt.pred.pos[0], predSt.pred.pos[1], predSt.pred.pos[2]])
      if (predHist.size > 400) predHist.delete([...predHist.keys()][0] as number)
      predSt.pending.push(cmd)
      if (predSt.pending.length > 120) predSt.pending.shift()
      outbox.push(cmd)
      if (outbox.length >= 3) toServer.push(t, outbox.splice(0, 10))
    }
    // ---- server tick ----
    for (const batch of toServer.drain(t)) for (const c of batch) serverQueue.push(c)
    const fresh = serverQueue.shift()
    const c = fresh ?? serverLast
    // The server broadcasts a snapshot every tick from spawn (room.ts broadcast), even before the
    // first input arrives; the player is only STEPPED once a cmd exists (fresh ?? last repeat).
    if (c) {
      serverLast = c
      if (fresh) lastSeq = Math.max(lastSeq, c.seq)
      if (c.slot === 1) serverWeapon = 'm4a1'
      else if (c.slot === 3) serverWeapon = 'knife'
      stepPlayer(bsp, server, toUser(c), weapon(serverWeapon).speed)
      serverTick++
      if (server.ducked !== serverDucked) {
        serverDucked = server.ducked
        events.add(serverTick) // duck press/release lands server-side
      }
      if (!serverOnGround && server.onGround) events.add(serverTick) // jump landing
      serverOnGround = server.onGround
      if (c.slot === 1 || c.slot === 3) events.add(serverTick) // weapon switch
    }
    const me = {
      id: 1,
      alive: true,
      pos: [...server.pos],
      vel: [...server.vel],
      yaw: server.yaw,
      pitch: server.pitch,
      ducked: server.ducked,
      weapon: serverWeapon,
    }
    const snap = {
      t: 'snap',
      tick: serverTick,
      ack: lastSeq,
      players: [me],
      pickups: [],
      boxes: [],
      score: { T: 0, CT: 0 },
      events: [],
      roundWinner: null,
      freezeUntil: 0,
      waiting: false,
    } as unknown as SnapMsg
    toClient.push(t, snap)
    // ---- client reconciles arrived snaps ----
    for (const snapMsg of toClient.drain(t)) {
      snapTickCtx = snapMsg.tick
      snapLog = snapMsg
      const me = snapMsg.players[0] as { weapon: string }
      clientWeapon = me.weapon
      ctx.players = snapMsg.players
      reconcileSnap(predSt, snapMsg, ctx)
      maxPending = Math.max(maxPending, predSt.pending.length)
    }
  }
  const endDivergence = Math.hypot(
    predSt.pred.pos[0] - server.pos[0],
    predSt.pred.pos[1] - server.pos[1],
    predSt.pred.pos[2] - server.pos[2],
  )
  return { corrections, endDivergence, events: [...events].sort((a, b) => a - b), maxPending }
}

function p95(xs: number[]): number {
  if (xs.length === 0) return 0
  const s = [...xs].sort((a, b) => a - b)
  return s[Math.min(s.length - 1, Math.floor(0.95 * s.length))] as number
}

describe('E21/E22 client prediction vs server under injected latency', () => {
  for (const [label, latency, smoothMax] of [
    ['0 ms (LAN, RTT 0)', 0, 4],
    ['50 ms (typical, RTT 100)', 50, 4],
    ['100 ms (bad connection, RTT 200)', 100, 6],
  ] as const) {
    it(label, () => {
      const r = run(latency)
      const snaps = r.corrections.filter((c) => c.kind === 'snap')
      const smooths = r.corrections.filter((c) => c.kind === 'smooth')
      const offEvent = smooths.filter((c) => !r.events.some((e) => Math.abs(c.tick - e) <= 2))
      console.log(
        `E21/E22 @${latency}ms top corrections: ` +
          JSON.stringify(
            r.corrections
              .filter((c) => c.kind === 'smooth')
              .sort((a, b) => b.err - a.err)
              .slice(0, 10)
              .map((c) => [c.tick, Math.round(c.err * 100) / 100]),
          ) +
          ` events: ${JSON.stringify(r.events)}`,
      )
      console.log(
        `E21/E22 @${latency}ms: snaps=${snaps.length} smooth=${smooths.length} maxSmooth=${Math.max(0, ...smooths.map((c) => c.err)).toFixed(2)} p95=${p95(smooths.map((c) => c.err)).toFixed(2)} offEvent=${offEvent.length} events=${r.events.length} endDiv=${r.endDivergence.toFixed(3)} maxPending=${r.maxPending}`,
      )
      // Judge bars:
      expect(snaps.length, 'zero snap corrections').toBe(0)
      expect(
        Math.max(0, ...smooths.map((c) => c.err)),
        `smooth max <= ${smoothMax}`,
      ).toBeLessThanOrEqual(smoothMax)
      expect(p95(smooths.map((c) => c.err)), 'smooth p95 <= 1 u').toBeLessThanOrEqual(1)
      expect(offEvent.length, 'zero corrections in steady state').toBe(0)
      expect(
        smooths.length / Math.max(1, r.events.length),
        '<= 1 smooth correction per transition event',
      ).toBeLessThanOrEqual(1)
      expect(r.endDivergence, 'end-of-run within 1 u').toBeLessThanOrEqual(1)
    })
  }
})
