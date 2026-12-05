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
// rows). Weapon switch is modeled as instant on the cmd (no deploy time) AND predicted locally
// like main.ts (judge 2026-12-05 [R]: the reference's SelectItem applies the new weapon's
// maxspeed the same tick the switch is processed, and the reference client predicts weapon
// switches locally - so a switch to a valid slot produces ZERO onsets at every latency).

const DEBUG = !!process.env.PRED_LATENCY_DEBUG
const predHist = new Map<number, number[]>()
// The run stays on the arena's verified flat rectangle (z=-64, x -2200..-2600, y -300..-900);
// feature segments start from a corridor teleport so nothing leaves the floor (review #279.3).
const X0 = -2400
const Y0 = -350
const START = -27.9688 - 36
const TP_YAW = 270 // yaw 270 runs -Y along the corridor (yaw probe: 0=+X, 90=+Y, 180=-X, 270=-Y)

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
  /** Harness device: teleport BOTH pred and server to the corridor start, preserving horizontal
   * speed (rotated to the corridor direction). Keeps long runs on the verified flat floor; placed
   * only at grounded, steady segment boundaries so no scripted transition straddles one. */
  tp?: boolean
}

/** The judge-mandated script: E2 coverage + gap exercisers + steady-state controls. */
const hold = (ticks: number, s: Partial<Seg>): Seg => ({ ticks, ...s })
const tp = (): Seg => hold(1, { forward: 1, tp: true })
function script(): Seg[] {
  if (process.env.PRED_LATENCY_STEADY) {
    const leg = (): Seg[] => [hold(180, { forward: 1 }), hold(1, { forward: 1, tp: true })]
    return [...leg(), ...leg(), ...leg(), hold(160, { forward: 1 })]
  }
  return [
    hold(100, { forward: 1 }), // accel to full speed (steady-state control)
    hold(20, { side: -1 }), // A/D reversal control: steady-state, zero corrections expected
    hold(20, { side: 1 }),
    hold(20, { side: -1 }),
    hold(20, { side: 1 }),
    hold(30, { forward: 1 }),
    tp(),
    hold(20, { forward: 1 }),
    hold(5, { forward: 1, jump: true }), // jump tap at speed
    hold(45, { forward: 1 }),
    tp(),
    hold(10, { forward: 1 }),
    hold(30, { forward: 1, jump: true }), // jump hold
    hold(30, { forward: 1 }),
    tp(),
    // bhop chain: 3 real takeoffs, 3 landings (#279 review nit - the old 30-tick cycle fired
    // jumps 2 and 3 mid-air; jump airtime is ~67 ticks, so each cycle leaves 70 ticks between
    // presses and the tail lets the last jump land before the teleport).
    hold(4, { forward: 1, jump: true }),
    hold(66, { forward: 1 }),
    hold(4, { forward: 1, jump: true }),
    hold(66, { forward: 1 }),
    hold(4, { forward: 1, jump: true }),
    hold(70, { forward: 1 }),
    tp(),
    hold(60, { forward: 1, duck: true }), // duck transition mid-run at full speed + duckwalk
    hold(60, { forward: 1 }), // release at speed
    tp(),
    hold(4, { forward: 1, jump: true }), // landing directly into a duck press (worst case)
    hold(30, { forward: 1, duck: true }),
    hold(30, { forward: 1 }),
    tp(),
    hold(10, { forward: 1, slot: 1 }), // weapon switch knife -> m4a1 mid-run (judge pin 1: zero onsets)
    hold(60, { forward: 1 }),
    hold(10, { forward: 1, slot: 3 }), // and back to knife (judge pin 1: zero onsets)
    hold(60, { forward: 1 }),
    tp(),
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
  minZ: number
  maxPending: number
}

function run(latencyMs: number, segs = script()): RunResult {
  const bsp = loadArena().bsp
  const toServer = new DelayQueue<Cmd[]>(latencyMs)
  const toClient = new DelayQueue<SnapMsg>(latencyMs)
  // Client state
  const live = new InputSampler()
  const frame = new InputSampler()
  const predSt: PredState = {
    pred: newPlayerMove([X0, Y0, START], TP_YAW),
    predInit: false,
    pending: [],
  }
  const outbox: Cmd[] = []
  let clientWeapon = 'knife'
  let yaw = TP_YAW
  let seq = 0
  const corrections: Correction[] = []
  let maxPending = 0
  // Server state (authoritative)
  const server: PlayerMove = newPlayerMove([X0, Y0, START], TP_YAW)
  const serverQueue: Cmd[] = []
  let serverLast: Cmd | undefined
  let serverWeapon = 'knife'
  let serverTick = 0
  let lastSeq = 0
  let minZ = Infinity
  let lastScriptSlot: number | undefined
  let prevDuck = false
  // The locally predicted weapon switch, mirroring main.ts: predicting with the last confirmed
  // weapon is the deviation (judge 2026-12-05 option (a)). Cleared when the snap acks the cmd.
  let pendingWeapon: { id: string; seq: number } | null = null
  const inv: (string | null)[] = ['m4a1', null, 'knife'] // slot 2 (pistol) empty -> pin-2 fallback
  const tpSeqs = new Set<number>()
  const teleportToCorridor = (m: typeof server) => {
    // Horizontal speed preserved, rotated to the corridor direction (yaw 270 = -Y).
    const speed = Math.hypot(m.vel[0], m.vel[1])
    m.pos[0] = X0
    m.pos[1] = Y0
    m.pos[2] = START
    m.yaw = TP_YAW
    m.vel[0] = 0
    m.vel[1] = -speed
  }
  let serverOnGround = true
  const events = new Set<number>()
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
      if (DEBUG && err > 1)
        console.log(
          `DBG snapTick=${snapTickCtx} pend=${pending} p0seq=${(predSt.pending[0] as { seq?: number })?.seq} p0jump=${(predSt.pending[0] as { jump?: boolean })?.jump} dx=${dxyz?.[0].toFixed(2)} dy=${dxyz?.[1].toFixed(2)} dz=${dxyz?.[2].toFixed(2)}`,
        )
    },
  }
  // Drain tail: cmd production stops at totalTicks; the server must then consume the produced
  // backlog (up to ~maxPending) and the final snaps must make the round trip back, so the
  // end-of-run comparison is at an equal cmd horizon on both sides.
  const totalIters = totalTicks + 2 * Math.ceil(latencyMs / 10) + 40
  for (let i = 0; i <= totalIters; i++) {
    const t = i * 10
    // ---- client frame (100 fps: one frame per tick) ----
    // Production gates cmd production on predInit (simTicks returns before the first snapshot);
    // the sampler and the frame-boundary capture run regardless, so held keys are current when
    // the first snapshot arrives - exactly like a player holding W through spawn.
    const seg: Seg = i < totalTicks ? (segs[segIdx] as Seg) : ({} as Seg)
    // Corridor teleport (harness device, keeps the run on the verified flat floor): pred moves at
    // the tp segment's cmd; the server moves when it CONSUMES that same cmd, so both apply the
    // same cmd stream to the same state. The next snap's replay restarts from the teleported
    // server state against the teleported pred state, so no correction results.
    if (seg.tp && predSt.predInit) {
      teleportToCorridor(predSt.pred)
      yaw = TP_YAW
      if (DEBUG)
        console.log(
          `DBG5 tp at i=${i}: pred -> x=${predSt.pred.pos[0].toFixed(1)} y=${predSt.pred.pos[1].toFixed(1)} z=${predSt.pred.pos[2].toFixed(1)}`,
        )
    }
    want('KeyW', (seg.forward ?? 0) > 0)
    want('KeyS', (seg.forward ?? 0) < 0)
    want('KeyD', (seg.side ?? 0) > 0)
    want('KeyA', (seg.side ?? 0) < 0)
    want('Space', seg.jump ?? false)
    want('ControlLeft', seg.duck ?? false)
    // slotLatch is one-shot in production: press once per scripted change, not per tick (#279.1).
    if (seg.slot !== undefined && seg.slot !== lastScriptSlot) {
      live.setSlot(seg.slot)
      lastScriptSlot = seg.slot
    }
    yaw += seg.yawRate ?? 0
    if (i < totalTicks && --segLeft <= 0 && segIdx < segs.length - 1) {
      segIdx++
      segLeft = (segs[segIdx] as Seg).ticks
    }
    live.captureFrame(frame)
    if (predSt.predInit && i < totalTicks) {
      const { cmd, user } = sampleTickCmd(frame, {
        seq: ++seq,
        yaw,
        pitch: 0,
        seed: 0,
        viewTick: 0,
      })
      // main.ts simTicks: predict with the locally requested weapon (falling back to the last
      // confirmed one), queue for replay, batch-send.
      // Scripted transition events, anchored to the cmd carrying the edge (== the server tick
      // that consumes it): duck press/release and weapon switch (#279.2). Jump LANDINGS are not
      // scripted; they are recorded server-side below.
      if ((cmd.duck ?? false) !== prevDuck) {
        events.add(cmd.seq)
        prevDuck = cmd.duck ?? false
      }
      if (cmd.slot !== 0) events.add(cmd.seq) // slot is one-shot: one event per switch request
      if (seg.tp) tpSeqs.add(cmd.seq)
      if (cmd.slot >= 1 && cmd.slot <= 3) {
        const w = inv[(cmd.slot - 1) as 0 | 1 | 2]
        if (w) pendingWeapon = { id: w, seq: cmd.seq }
      }
      predictStep(
        bsp,
        predSt.pred,
        user,
        weapon(pendingWeapon?.id ?? clientWeapon).speed,
        snapLog?.players,
        1,
      )
      predSt.pred.yaw = cmd.yaw
      predHist.set(cmd.seq, [predSt.pred.pos[0], predSt.pred.pos[1], predSt.pred.pos[2]])
      if (predHist.size > 400) predHist.delete([...predHist.keys()][0] as number)
      predSt.pending.push(cmd)
      if (predSt.pending.length > 120) predSt.pending.shift()
      outbox.push(cmd)
      if (outbox.length >= 3) toServer.push(t, outbox.splice(0, 10))
    } else if (i >= totalTicks && outbox.length > 0) {
      // Production stopped (script done): flush the partial batch so the server reaches the same
      // final cmd (production never stops producing, so main.ts has no such path).
      toServer.push(t, outbox.splice(0, 10))
    }
    // ---- server tick ----
    for (const batch of toServer.drain(t)) for (const c of batch) serverQueue.push(c)
    const fresh = serverQueue.shift()
    // room.ts repeats the last cmd while starved; once the final produced cmd is consumed the
    // run is over, so repeats stop (production never ends in the real room).
    const c = fresh ?? (lastSeq < seq ? serverLast : undefined)
    // The server broadcasts a snapshot every tick from spawn (room.ts broadcast), even before the
    // first input arrives; the player is only STEPPED once a cmd exists (fresh ?? last repeat).
    if (c) {
      serverLast = c
      if (fresh) {
        lastSeq = Math.max(lastSeq, c.seq)
        if (tpSeqs.has(c.seq)) {
          teleportToCorridor(server)
          if (DEBUG)
            console.log(
              `DBG5 server tp consuming seq=${c.seq} at serverTick=${serverTick} -> y=${server.pos[1].toFixed(1)}`,
            )
        }
      }
      if (c.slot === 1) serverWeapon = 'm4a1'
      else if (c.slot === 3) serverWeapon = 'knife'
      stepPlayer(bsp, server, toUser(c), weapon(serverWeapon).speed)
      serverTick++
      if (!serverOnGround && server.onGround) events.add(serverTick) // jump landing
      serverOnGround = server.onGround
      minZ = Math.min(minZ, server.pos[2], predSt.pred.pos[2])
    }
    const me = {
      id: 1,
      alive: true,
      pos: [...server.pos],
      vel: [...server.vel],
      yaw: server.yaw,
      pitch: server.pitch,
      ducked: server.ducked,
      ducking: server.ducking,
      duckTime: server.duckTime,
      duckRise: server.duckRise,
      onGround: server.onGround,
      jumpHeld: server.jumpHeld,
      jumpSlow: server.jumpSlow,
      weapon: serverWeapon,
      inv,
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
      // Corridor teleport (harness device): snaps acked BEFORE a teleport cmd whose tp seq is
      // still inside the pending window are stale across a discontinuity the cmd stream does not
      // carry; replaying them would yank pred back to the pre-teleport path via the >64 u snap
      // branch. Skip them: the first snap acked at or past the tp seq restarts the replay from
      // the teleported state and resyncs exactly.
      const firstPending = (predSt.pending[0] as { seq?: number } | undefined)?.seq
      if (
        firstPending !== undefined &&
        [...tpSeqs].some((ts) => firstPending <= ts && snapMsg.ack < ts)
      )
        continue
      snapTickCtx = snapMsg.tick
      snapLog = snapMsg
      const me = snapMsg.players[0] as { weapon: string }
      clientWeapon = me.weapon
      if (pendingWeapon && snapMsg.ack >= pendingWeapon.seq) pendingWeapon = null
      ctx.players = snapMsg.players
      reconcileSnap(predSt, snapMsg, ctx)
      maxPending = Math.max(maxPending, predSt.pending.length)
    }
    // End-of-run: stop once the server consumed the final produced cmd and the client reconciled
    // its snap (pending empty). Beyond this point the starved server would keep stepping repeats
    // of the last cmd past the measured horizon (faithful to room.ts, but out of scope here).
    if (i >= totalTicks && lastSeq >= seq && predSt.pending.length === 0) break
  }
  const endDivergence = Math.hypot(
    predSt.pred.pos[0] - server.pos[0],
    predSt.pred.pos[1] - server.pos[1],
    predSt.pred.pos[2] - server.pos[2],
  )
  return { corrections, endDivergence, events: [...events].sort((a, b) => a - b), maxPending, minZ }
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
      // Placement bar counts correction ONSETS (upward crossings of 0.5 u): the decaying blend
      // tail of an on-event correction is the same correction, not a new occurrence (judge
      // clarification 2026-12-04).
      const smoothTicks = new Set(smooths.map((c) => c.tick))
      const onsets = smooths.filter((c) => !smoothTicks.has(c.tick - 1))
      const offEvent = onsets.filter((c) => !r.events.some((e) => Math.abs(c.tick - e) <= 2))
      console.log(
        `E21/E22 @${latency}ms onsets: ` +
          JSON.stringify(onsets.map((c) => [c.tick, Math.round(c.err * 100) / 100])),
      )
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
        `E21/E22 @${latency}ms: snaps=${snaps.length} smooth=${smooths.length} maxSmooth=${Math.max(0, ...smooths.map((c) => c.err)).toFixed(2)} p95=${p95(smooths.map((c) => c.err)).toFixed(2)} onsets=${onsets.length} offEvent=${offEvent.length} events=${r.events.length} endDiv=${r.endDivergence.toFixed(3)} maxPending=${r.maxPending}`,
      )
      // Harness invariant (review #279.3): the run never leaves the verified flat floor (z=-64).
      expect(r.minZ, 'player stays on the flat floor').toBeGreaterThan(-66)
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

  it('50 ms: empty-slot switch keeps the confirmed weapon (judge 2026-12-05 pin 2)', () => {
    // Slot 2 (pistol) is empty in the inventory: production's HUD blocks the request already,
    // and the prediction layer falls back to the confirmed weapon (defense in depth) while the
    // server rejects it - so prediction and server agree, with at most one onset inside the
    // existing magnitude caps.
    const r = run(50, [
      tp(),
      hold(45, { forward: 1 }),
      hold(10, { forward: 1, slot: 2 }), // empty slot: rejected on both sides
      hold(60, { forward: 1 }),
    ])
    const snaps = r.corrections.filter((c) => c.kind === 'snap')
    const smooths = r.corrections.filter((c) => c.kind === 'smooth')
    const smoothTicks = new Set(smooths.map((c) => c.tick))
    const onsets = smooths.filter((c) => !smoothTicks.has(c.tick - 1))
    expect(r.minZ, 'player stays on the flat floor').toBeGreaterThan(-66)
    expect(snaps.length, 'zero snap corrections').toBe(0)
    expect(onsets.length, 'at most one onset (judge pin 2)').toBeLessThanOrEqual(1)
    expect(
      Math.max(0, ...smooths.map((c) => c.err)),
      'within the 50 ms magnitude cap',
    ).toBeLessThanOrEqual(4)
    expect(r.endDivergence, 'end-of-run within 1 u').toBeLessThanOrEqual(1)
  })
})
