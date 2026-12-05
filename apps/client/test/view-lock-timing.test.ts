import { describe, expect, it } from 'vitest'
import {
  DEFAULT_DEPLOY_TICKS,
  Game,
  loadArena,
  newGun,
  weapon,
  type PlayerInput,
} from '@duztech/sim'
import { deployMs } from '../src/shot-fx'
import { ViewMotionTracker } from '../src/viewmotion'

// Rows E10/E19/E20 (docs/fidelity-coverage.md List 4), replica side: does the viewmodel
// animation end when the server lock ends? The motion durations come from the same sim weapon
// def that drives the locks (deployTicks, reload seconds, cycleTicks), so the residual is the
// CLOCK alignment: the motion starts when the snapshot carrying the state change arrives
// (messages are handled on receipt, not at frame boundaries), transport latency shifts both the
// anim and the lock's feedback equally, and the anim end is perceived on the next rendered
// frame.
//
// Bound, justified a priori (judge guide: anim lock end within one display frame at the tested
// rate, lock within one tick): after subtracting the injected transport latency, the perceived
// anim end lands within one display frame (1000/fps ms) of the sim lock end, and the sim lock
// end equals the def duration within one tick. Reference-side lock columns (nextattack family)
// are rig-readable and tracked in the weapon rows; the reference anim frames are closed-client
// [U], so the comparison here is replica-internal alignment.

const TICK_MS = 10

interface InputEv {
  atMs: number
  apply: (input: PlayerInput, g: Game) => void
}

interface Snap {
  wall: number
  me: { weapon: string; reloading: boolean }
}

interface SimOut {
  snaps: Snap[]
  baseTick: number
  reloadStartTick: number
  reloadEndTick: number
  lastDeployUntilTick: number
  lastNextFireTick: number
  shotTick: number
}

// Pass 1: the server, on its own 100 Hz grid (rate-independent). Input events apply to the
// first tick at or after their wall time (server-side input quantization). Snapshots are
// produced one per tick.
function simulate(events: InputEv[], seconds: number, prime: (g: Game) => void): SimOut {
  const g = new Game(loadArena(), 5)
  g.awaitingStart = false
  const a = g.addPlayer(1, 'a', 'T')
  g.addPlayer(2, 'b', 'CT')
  for (let i = 0; i < 20; i++) g.step()
  prime(g)
  for (let i = 0; i < 120; i++) g.step()
  const baseTick = g.tick
  const input: PlayerInput = {
    cmd: { forward: 0, side: 0, jump: false, duck: false, walk: false, yaw: 0, pitch: 0, seed: 0 },
    fire: false,
    firePresses: 0,
    reload: false,
    scope: false,
    slot: 0,
    viewTick: g.tick,
  }
  const snaps: Snap[] = []
  let evIdx = 0
  let reloadStartTick = 0
  let reloadEndTick = 0
  let lastDeployUntilTick = 0
  let lastNextFireTick = 0
  let shotTick = 0
  const ticks = Math.round((seconds * 1000) / TICK_MS)
  for (let k = 0; k < ticks; k++) {
    const wall = k * TICK_MS
    while (evIdx < events.length && (events[evIdx] as InputEv).atMs <= wall + 1e-9) {
      ;(events[evIdx++] as InputEv).apply(input, g)
    }
    a.input = { ...input, viewTick: g.tick }
    const evs = g.step()
    if (shotTick === 0 && evs.some((e) => e.t === 'shot' && e.id === 1)) shotTick = g.tick
    const gs = a.guns[a.slot]
    if (gs) {
      if (gs.reloadDoneTick > 0) {
        if (reloadStartTick === 0) reloadStartTick = g.tick
        reloadEndTick = Math.max(reloadEndTick, gs.reloadDoneTick)
      }
      lastDeployUntilTick = Math.max(lastDeployUntilTick, gs.deployUntilTick)
      lastNextFireTick = Math.max(lastNextFireTick, gs.nextFireTick)
    }
    snaps.push({
      wall: (g.tick - baseTick) * TICK_MS, // post-step state, stamped at the new tick's time
      me: {
        weapon: gs?.weaponId ?? 'knife',
        reloading: !!gs && (gs.reloadDoneTick > 0 || gs.shellState !== 0),
      },
    })
    input.reload = false
    input.fire = false
    input.firePresses = 0
    input.slot = 0
  }
  return {
    snaps,
    baseTick,
    reloadStartTick,
    reloadEndTick,
    lastDeployUntilTick,
    lastNextFireTick,
    shotTick,
  }
}

interface Mark {
  kind: string
  startWall: number
  durationMs: number
  perceivedEndWall: number
}

// Pass 2: the client. Snapshots arrive at producedWall + deliveryMs and are handled on receipt
// (ws onmessage, not at frame boundaries); frames render at fps and perceive the current
// motion. localClicks model predicted presentation (the AWP bolt starts on the click).
function perceive(
  sim: SimOut,
  fps: number,
  deliveryMs: number,
  seconds: number,
  localClicks: { atMs: number; apply: (tracker: ViewMotionTracker, wall: number) => void }[] = [],
): Mark[] {
  const tracker = new ViewMotionTracker()
  const first = sim.snaps[0] as Snap
  tracker.onSnapshot(first.me, 0) // the join/spawn state, pre-timed-phase
  const arrivals = sim.snaps.map((s) => ({ wall: s.wall + deliveryMs, me: s.me }))
  let aIdx = 0
  let cIdx = 0
  const marks: Mark[] = []
  let prevMotion: { kind: string; startMs: number; durationMs: number } | null = null
  const frames = Math.ceil(seconds * fps)
  for (let f = 1; f <= frames; f++) {
    const wall = (f * 1000) / fps
    while (aIdx < arrivals.length && (arrivals[aIdx] as { wall: number }).wall <= wall + 1e-9) {
      const ar = arrivals[aIdx++] as { wall: number; me: Snap['me'] }
      tracker.onSnapshot(ar.me, ar.wall) // handled on receipt, at the arrival wall
    }
    while (
      cIdx < localClicks.length &&
      (localClicks[cIdx] as { atMs: number }).atMs <= wall + 1e-9
    ) {
      ;(
        localClicks[cIdx++] as { apply: (t: ViewMotionTracker, w: number) => void; atMs: number }
      ).apply(tracker, (localClicks[cIdx - 1] as { atMs: number }).atMs)
    }
    const cur = tracker.current(wall)
    if (cur && cur !== prevMotion) {
      marks.push({
        kind: cur.kind,
        startWall: cur.startMs,
        durationMs: cur.durationMs,
        perceivedEndWall: 0,
      })
      prevMotion = cur
    }
    if (prevMotion && !tracker.current(wall)) {
      const m = marks[marks.length - 1]
      if (m && m.perceivedEndWall === 0) m.perceivedEndWall = wall
      prevMotion = null
    }
  }
  return marks
}

const RATES = [30, 60, 144, 240]
const DELIVERIES = [0, 50, 100]
const SECONDS = 5

const primeM4 = (g: Game) => {
  const p = g.players.get(1)
  if (p) {
    p.guns[1] = newGun('m4a1')
    p.slot = 1
  }
}

describe('E10/E19/E20 viewmodel animation end vs server lock end (replica side)', () => {
  it('E19 reload: dip ends within one display frame of the reload lock, latency subtracted', () => {
    const sim = simulate(
      [
        {
          atMs: 100,
          apply: (input, g) => {
            const gs = g.players.get(1)?.guns[1]
            if (gs && gs.ammo > 5) gs.ammo -= 5 // a full mag refuses the reload (source gate)
            input.reload = true
          },
        },
      ],
      SECONDS,
      primeM4,
    )
    const defMs = weapon('m4a1').reload * 1000
    expect(sim.reloadStartTick, 'a reload ran').toBeGreaterThan(0)
    // Lock within one tick of the def (judge guide); it is exact here.
    expect(
      (sim.reloadEndTick - sim.reloadStartTick) * TICK_MS,
      'sim lock = def reload seconds',
    ).toBe(defMs)
    const lockStartWall = (sim.reloadStartTick - sim.baseTick) * TICK_MS
    const lockEndWall = (sim.reloadEndTick - sim.baseTick) * TICK_MS
    for (const d of DELIVERIES) {
      for (const fps of RATES) {
        const marks = perceive(sim, fps, d, SECONDS)
        const reload = marks.find((m) => m.kind === 'reload')
        expect(reload, `@${fps}fps d=${d}: a reload motion ran`).toBeTruthy()
        expect(reload?.durationMs, 'motion duration = def reload seconds').toBe(defMs)
        const startDelta = (reload?.startWall ?? 0) - d - lockStartWall
        const endDelta = (reload?.perceivedEndWall ?? 0) - d - lockEndWall
        console.log(
          `E19 reload @${fps}fps d=${d}: startDelta=${startDelta.toFixed(1)}ms endDelta=${endDelta.toFixed(1)}ms (frame ${(1000 / fps).toFixed(1)}ms)`,
        )
        expect(startDelta, `@${fps}fps d=${d} anim-start vs lock-start`).toBeGreaterThanOrEqual(-1)
        expect(startDelta, `@${fps}fps d=${d} anim-start vs lock-start`).toBeLessThanOrEqual(
          TICK_MS + 1,
        )
        expect(endDelta, `@${fps}fps d=${d} anim-end vs lock-end`).toBeGreaterThanOrEqual(-1)
        expect(endDelta, `@${fps}fps d=${d} anim-end vs lock-end`).toBeLessThanOrEqual(
          1000 / fps + 1,
        )
      }
    }
  })

  it('E20 deploy: draw ends within one display frame of the deploy lock, latency subtracted', () => {
    const sim = simulate(
      [
        {
          atMs: 100,
          apply: (input) => {
            input.slot = 2
          },
        },
        {
          atMs: 900,
          apply: (input) => {
            input.slot = 1
          },
        },
      ],
      4,
      primeM4,
    )
    const lockEndWall = (sim.lastDeployUntilTick - sim.baseTick) * TICK_MS
    for (const d of DELIVERIES) {
      for (const fps of RATES) {
        // Ignore the join-time draw (startWall 0): the two scripted switches each draw once.
        const draws = perceive(sim, fps, d, 4).filter((m) => m.kind === 'draw' && m.startWall > 50)
        expect(draws.length, `@${fps}fps d=${d}: two draws (to glock, back to m4a1)`).toBe(2)
        const back = draws[1] as Mark
        expect(back.durationMs, 'draw duration = deployMs(m4a1)').toBe(deployMs('m4a1'))
        const deployTicks = weapon('m4a1').deployTicks ?? DEFAULT_DEPLOY_TICKS
        expect(deployMs('m4a1'), 'client draw = sim deploy lock, same def').toBe(
          deployTicks * TICK_MS,
        )
        const endDelta = back.perceivedEndWall - d - lockEndWall
        console.log(
          `E20 deploy @${fps}fps d=${d}: endDelta=${endDelta.toFixed(1)}ms (frame ${(1000 / fps).toFixed(1)}ms, lock ${deployTicks} ticks)`,
        )
        expect(endDelta, `@${fps}fps d=${d} anim-end vs lock-end`).toBeGreaterThanOrEqual(-1)
        expect(endDelta, `@${fps}fps d=${d} anim-end vs lock-end`).toBeLessThanOrEqual(
          1000 / fps + 1,
        )
      }
    }
  })

  it('E10 fire: AWP bolt pulse is the 146-tick cycle, starting on the local click', () => {
    const sim = simulate(
      [
        {
          atMs: 100,
          apply: (input) => {
            input.fire = true
            input.firePresses = 1
          },
        },
      ],
      3,
      (g) => {
        const p = g.players.get(1)
        if (p) {
          p.guns[1] = newGun('awp')
          p.slot = 1
        }
      },
    )
    expect(sim.shotTick, 'the shot fired').toBeGreaterThan(0)
    const lockEndWall = (sim.lastNextFireTick - sim.baseTick) * TICK_MS
    expect((sim.lastNextFireTick - sim.shotTick) * TICK_MS, 'sim lock = 146-tick cycle').toBe(1460)
    for (const fps of RATES) {
      const marks = perceive(sim, fps, 0, 3, [
        {
          atMs: 100,
          // The real client bolts on the locally predicted shot (fire-feedback), i.e. on the
          // click, before any snapshot can confirm it.
          apply: (tracker, wall) => tracker.startShot('awp', wall),
        },
      ])
      const bolt = marks.find((m) => m.kind === 'bolt')
      expect(bolt, `@${fps}fps: the shot bolted`).toBeTruthy()
      expect(bolt?.durationMs, 'bolt duration = AWP cycle lock (146 ticks)').toBe(
        (weapon('awp').cycleTicks ?? 0) * TICK_MS,
      )
      const endDelta = (bolt?.perceivedEndWall ?? 0) - lockEndWall
      console.log(
        `E10 bolt @${fps}fps: endDelta=${endDelta.toFixed(1)}ms (frame ${(1000 / fps).toFixed(1)}ms; starts on the local click, ahead of the server tick grid)`,
      )
      // Local prediction starts the bolt at the click, before the server shot tick; the end
      // therefore leads the lock by the click-to-tick gap, bounded by one tick plus one frame.
      expect(endDelta, `@${fps}fps bolt end vs lock end`).toBeGreaterThanOrEqual(
        -TICK_MS - 1000 / fps - 1,
      )
      expect(endDelta, `@${fps}fps bolt end vs lock end`).toBeLessThanOrEqual(1000 / fps + 1)
    }
  })
})
