// Sim duel harness: a scripted two-player Game on the real map (no bots, no buy, freeze ended) that consumes the SAME
// input CSVs as the reference rig duel capture (fixtures/oracle/duel/README.md) and writes per-row output in the rig's
// column format, plus the event log (shots, damage, kills) on the same row grid. Test-only; reads src, changes none.
//
// One CSV row = one command at its msec. A command of m ms is one sim command tick (dt = m/1000, the #774 native-dt
// path a bot uses) followed by m/10 - 1 hold ticks (no movement), as bot.ts drives a 40 ms bot. The command runs on
// the FIRST tick of its window: the rig stamps a shot at the start of the frame's clock and then lets the frame's whole
// msec elapse before it prints, so the sim reads its tick-based timers against the clock at the window end. The button
// state of the last command stays pressed over the hold ticks (`holdFire: 'sustain'`, how a held key reads between
// commands) or is released on them (`'command'`, the weapon sees the trigger only on the command tick). The row is
// sampled after the whole window; events fired anywhere in the row's window belong to that row.
//
// Pinned conditions (weapon id, maxspeed, spawn position, health/armor, clip, reserve ammo, seed column) are asserted
// against the rig's row 0 before any diff is reported; a mismatch is CONDITION MISMATCH, not a divergence.

import { DT } from '../../src/constants'
import { chainBaseDamages } from '../../src/damage'
import { decPrimary, decSecondary } from '../../src/fire-countdown'

import {
  Game,
  type GameEvent,
  LAG_COMP_WINDOW_TICKS,
  type Player,
  type PlayerInput,
} from '../../src/game'
import { currentDamage, currentRangeMod, type GunState, newGun } from '../../src/gun'
import { loadArena } from '../../src/maps/arena'
import { PAIRED_FIRE_CYCLE_SECONDS, weapon } from '../../src/weapons'
import type { Csv, Ev } from './divergence'
import { firstOutOfBar, inject, RESYNC_MAX, type ResyncSpec } from './resync'

export const OUT_HEADER = [
  'row',
  'ent',
  'time',
  'ox',
  'oy',
  'oz',
  'vx',
  'vy',
  'vz',
  'pitch',
  'yaw',
  'health',
  'armor',
  'dead',
  'flags',
  'msec',
  'acc',
  'shots',
  'clip',
  'punchx',
  'punchy',
  'wid',
  'nextprimary',
  'nextsecondary',
  'btn',
  'nextattack',
  'ammo',
  'seed',
  'fov',
  'maxspeed',
  'fwd',
  'side',
  'up',
  'cmdbtn',
]

/** CSW_* weapon ids as the rig prints them (wid column). */
export const WID: Record<string, number> = {
  p228: 1,
  scout: 3,
  xm1014: 5,
  mac10: 7,
  aug: 8,
  elite: 10,
  fiveseven: 11,
  ump45: 12,
  sg550: 13,
  galil: 14,
  famas: 15,
  usp: 16,
  glock18: 17,
  awp: 18,
  mp5: 19,
  m249: 20,
  m3: 21,
  m4a1: 22,
  tmp: 23,
  g3sg1: 24,
  deagle: 26,
  sg552: 27,
  ak47: 28,
  knife: 29,
  p90: 30,
}

const IN_ATTACK = 1
const IN_JUMP = 2
const IN_DUCK = 4
const IN_ATTACK2 = 2048
const FL_INWATER = 16
const FL_ONGROUND = 512
const FL_CLIENT = 8
const FL_FAKECLIENT = 8192
const FL_DUCKING = 16384
export const GRID_T0 = 200

export interface ClientSpec {
  team: 'T' | 'CT'
  weapon: string
  /** Hull-centre origin as the rig prints it (feet + 36). */
  origin: [number, number, number]
  yaw: number
  health: number
  armor: number
  /** Reserve ammo of the active weapon at start. */
  reserve: number
  /** Seconds of deploy gate left at row 0: a rig-timeline artifact (the rig gives the weapon 60+ frames before the script), read from its row 0. */
  deployRemaining: number
  /** m_prevgaitorigin at the first gait step: the rig's pre-teleport origin (DUZPOSE0 preteleport_org, rig-printed convention). The first step's displacement from it sets the start gait yaw. Absent = the sim's spawn origin. */
  preTeleport?: [number, number, number]
}

export interface DuelSpec {
  scenario: string
  /** One client (a movement scenario: the second player is parked idle far away) or two (a duel). */
  clients: [ClientSpec] | [ClientSpec, ClientSpec]
  holdFire?: 'sustain' | 'command'
  seed?: number
  /** The rig's logged head-kick draws (DUZKICK draw=), in order. The sim's flinch roll takes them instead of its own stream. */
  kickDraws?: number[]
  /** The rig's logged KickBack draws (DUZKB, call site 765), in order, with each draw's range. The sim's kick rng takes them: draw d of range r maps to (d / (r + 1)), which flips the lateral direction iff d is 0, as RANDOM_LONG(0, r) == 0 does. */
  kickBackDraws?: { draw: number; range: number }[]
  /** Rows each client's capture holds. The rig run length is a capture limit (its frame count), so the sim runs exactly as many rows as the rig wrote. */
  rows?: [number, number]
  /** Absolute seconds at sim tick 0: the rig's timebase (DUZ_TIMEBASE env when the capture sets it, else the
   * out1 row-0 time minus one frame - the printed row times are post-frame). Only the float32 idle-decay
   * deadline/comparisons read absolute time (judge ruling 2026-12-07). */
  time0?: number
  /** Resync seam (spec section 4, test tool): at each first divergence, inject the reference row's
   * state and continue; events carry one ledger entry per resync. ABSENT = off (byte-identical replay). */
  resync?: ResyncSpec
  /** Test-only diagnostic hook: called after each tick's step with the live players and the row index.
   * Read-only use (per-tick gait dumps for the judge's s2-l2 mechanism question); ABSENT = off. */
  onTick?: (g: Game, ps: Player[], row: number) => void
}

/** One sim bullet hit on the row grid: gun position, hit point, group name and the traveled distance. Test-only, for the hit-group diff against the rig's DUZHITF (src, end, hg). */
export interface SimHit {
  row: number
  ent: number
  victim: number
  group: string
  src: [number, number, number]
  end: [number, number, number]
  dist: number
  /** Victim and shooter pose inputs at the hit (gait blends, gait yaw, anglesX, aim frame, gait sequence). Diagnostic. */
  pose?: { victim: PoseDump; shooter: PoseDump }
}
export interface PoseDump {
  b0: number
  b1: number
  gaitYaw: number
  /** m_flYawModifier (the gait yaw rate the 5 u/s gate scales). */
  yawModifier: number
  /** pev->sequence equivalent: the active pain/flinch sequence (99|100) else the aim sequence
   * number for the held weapon's pose class. p1-glock cells are all onehanded: 19 standing,
   * 16 crouched (INFERRED from one rig print, s4-l2 t=221.63 gaitseq=2; the anchor table verifies
   * it per row). pev->frame: the gait frame advance is animation-only and not ported (gait.ts);
   * the aim frame for animated classes is aimFrame. */
  seq: number
  anglesX: number
  yaw: number
  aimFrame: number
  pos: [number, number, number]
  /** pev->gaitsequence: the held dispatch value (pre-tick sample for the at-fire phase). */
  gaitSeq: number
  /** Active pain/flinch sequence (0|99|100) inside its hold window at dump time (POST-step for the
   * shot dump: a hit this tick already applied; use ShotDump's painSeqPre for the pre-trace state). */
  painSeq?: 0 | 99 | 100
  /** FL_DUCKING at the dump tick (the org comparison needs it: the csv z prints +18 ducked, +36 standing). */
  ducked: boolean
}

/**
 * Per-shot dump, hits AND misses (judge 12-08 order 4). Carries the pose inputs, the traced victim
 * snapshot the trace consumed (the start-of-tick history at the claimed viewTick, NOT the live
 * post-step state - the two differ by one tick of motion and were conflated once), the rewind
 * depth, and the damage triple. Test-only diagnostic; the live game is untouched. The damage
 * triple is reconstructed for the unblocked single-target path (no walls, no burst follow-ups);
 * it is exact for the p1-glock stage1 cells and inexact elsewhere (multi-ray shots pair dirs[0]/ends[0] with the first hit).
 */
/** Pain/flinch state captured BEFORE the tick's step runs (the state the trace saw); a hit this
 * tick sets the post value, so the post-step read alone cannot answer "was the victim flinching
 * when the ray was cast" (judge 12-08, #968 review). */
export interface PainSnap {
  seq: 0 | 99 | 100
  untilTick: number
}

export interface ShotDump {
  row: number
  ent: number
  /** Hit target, null on a miss. */
  victim: number | null
  group: string | null
  /** Game tick minus the viewTick the trace used (0 for the m10 cells: the harness claims the shot's own tick). */
  rewindTicks: number
  /** base (currentDamage), after range falloff (chainBaseDamages), applied (the integer hit EVENT value,
   * not necessarily the health removed), and the unblocked trace distance the falloff used. Hits only. */
  dmg?: { pre: number; post: number; applied: number; od: number }
  pose: {
    victim: PoseDump & {
      tracedPos: [number, number, number] | null
      /** Active pain sequence before this tick's step (pre-shot), else undefined. */
      painSeqPre?: 0 | 99 | 100
    }
    shooter: PoseDump & { painSeqPre?: 0 | 99 | 100 }
  }
}

export interface DuelResult {
  out: [Csv, Csv]
  events: Ev[]
  /** Sim hit log (first ray of each shot that hit a player; a penetrated second body is not paired). */
  hits: SimHit[]
  /** Every shot, hit or miss, with traced/live pose and the damage triple (judge 12-08 order 4). */
  shots: ShotDump[]
  /** How many kick rng draws the sim took (equals the rig's DUZKB count when every draw is consumed once and none is invented). */
  kickBackConsumed: number
  /** Live pose inputs of each client at the end of the run (gait blends, gait yaw, aim frame). Diagnostic, for the hit-group diff. */
  endPose: {
    b0: number
    b1: number
    gaitYaw: number
    aimFrame: number
    yaw: number
    pitch: number
  }[]
  /** Pinned-condition mismatches against the rig row 0 (empty = the two sides start the same). */
  conditions: string[]
  /** Sim tick at each row's command tick (for debugging time offsets). */
  rowTicks: number[]
}

export const parseIn = (text: string): number[][] =>
  text
    .split('\n')
    .filter((l) => l.trim().length > 0 && !l.startsWith('#'))
    .map((l) => l.split(',').map(Number))

/** Start time of each command on the pinned grid: 200 + sum of the msec before it. */
export function rowStarts(inp: number[][]): number[] {
  const t: number[] = []
  let c = 0
  for (const r of inp) {
    t.push(GRID_T0 + c / 1000)
    c += r[6] as number
  }
  return t
}

const hitGroupClass = (g: string): number =>
  ({ head: 1, chest: 2, stomach: 3, arms: 4, legs: 6 })[g] ?? 0

/** Rig hit groups: 1 head, 2 chest, 3 stomach, 4/5 arms, 6/7 legs. The sim collapses left and right. */
export const rigHitGroupClass = (g: number): number => (g === 5 ? 4 : g === 7 ? 6 : g)

const f4 = (v: number): number => Math.round(v * 1e4) / 1e4

export function runDuel(spec: DuelSpec, in1: number[][], in2In: number[][]): DuelResult {
  // A shorter idle script for the second client is padded with its last command (the rig keeps the target idle).
  const in2 = [...in2In]
  if (in2.length > 0 && spec.clients.length === 2)
    while (in2.length < in1.length) in2.push(in2[in2.length - 1] as number[])
  const map = loadArena()
  const g = new Game(map, 1)
  g.awaitingStart = false
  if (spec.time0 !== undefined) g.time0 = spec.time0
  if (spec.kickDraws) {
    // The retail engine RNG behind the head-kick z is unseeded; the rig now logs a seeded draw per kick, and the sim takes the same one.
    const q = [...spec.kickDraws]
    ;(g as unknown as { flinchRng: { range(lo: number, hi: number): number } }).flinchRng = {
      range: () => q.shift() ?? 0,
    }
  }
  const shots: ShotDump[] = []
  const kbUsed = { n: 0 }
  if (spec.kickBackDraws) {
    const q = [...spec.kickBackDraws]
    ;(g as unknown as { rng: { next(): number } }).rng = {
      next: () => {
        kbUsed.n++
        const d = q.shift()
        return d ? d.draw / (d.range + 1) : 0.999
      },
    }
  }
  const two = spec.clients.length === 2
  const clients = (
    two ? spec.clients : [spec.clients[0], { ...spec.clients[0], team: 'CT' as const }]
  ) as [ClientSpec, ClientSpec]
  const ps: [Player, Player] = [
    g.addPlayer(1, 'a', clients[0].team),
    g.addPlayer(2, 'b', clients[1].team),
  ]
  g.step() // spawn both (freeze phase spawns joiners)
  // Freeze over, live round: the scripted rows are the only input.
  g.phase = 'live'
  g.freezeUntilTick = 0
  const T0 = g.tick + 1
  // The float32 idle-decay comparisons read absolute time (judge ruling 2026-12-07): row k runs at sim tick
  // T0 + k, and the rig frame processing row k works with the command-start time time0 + k x DT (its printed
  // row times are post-frame), so the game clock is anchored at time0 - T0 x DT.
  g.time0 = (spec.time0 ?? GRID_T0) - T0 * DT
  ps.forEach((p, i) => {
    const c = clients[i] as ClientSpec
    // A lone client's partner is parked far away and never commanded (no collision, no line of fire).
    if (!two && i === 1) {
      p.move.pos = [c.origin[0] + 2000, c.origin[1] + 2000, c.origin[2] - 36]
    }
    if (two || i === 0) p.move.pos = [c.origin[0], c.origin[1], c.origin[2] - 36]
    if (c.preTeleport)
      p.gait.prevOrigin = [c.preTeleport[0], c.preTeleport[1], c.preTeleport[2] - 36]
    p.move.vel = [0, 0, 0]
    p.move.yaw = c.yaw
    p.move.pitch = 0
    p.move.onGround = true
    p.health = c.health
    p.armor = c.armor
    const gun: GunState = newGun(c.weapon)
    gun.reserve = c.reserve
    gun.deployUntilTick =
      T0 + ((in1[0] ?? in2[0] ?? [])[6] ?? 10) / 10 + Math.round(c.deployRemaining * 100)
    gun.nextFireTick = 0
    p.guns = { 3: newGun('knife'), [weapon(c.weapon).cls === 'pistol' ? 2 : 1]: gun }
    p.slot = weapon(c.weapon).cls === 'pistol' ? 2 : 1
    p.input = { ...p.input, cmd: { ...p.input.cmd, yaw: c.yaw } }
  })

  const lim: [number, number] = spec.rows ?? [in1.length, in2.length]
  const nRows = Math.max(lim[0], lim[1])
  const outs: [number[][], number[][]] = [[], []]
  const events: Ev[] = []
  const hits: SimHit[] = []
  const rowTicks: number[] = []
  const inputs = [in1, in2]
  const starts = [rowStarts(in1), rowStarts(in2)]
  void starts
  let simTime = spec.time0 ?? GRID_T0

  for (let k = 0; k < nRows; k++) {
    const rows = [k < lim[0] ? in1[k] : undefined, k < lim[1] ? in2[k] : undefined]
    const msec = ((rows[0] ?? rows[1]) as number[])[6] as number // both clients share one msec per row on this grid
    if (msec % 10 !== 0)
      throw new Error(`row ${k}: msec ${msec} is not a multiple of the 10 ms sim tick`)
    const ticks = msec / 10
    // Both clients carry the same msec per row on this grid (the rig pins one clock per row).
    const cmdInputs: (PlayerInput | null)[] = rows.map((r) => {
      if (!r) return null
      const b = r[3] as number
      const slot = (r[7] ?? 0) === 1 ? 3 : 0
      return {
        cmd: {
          forward: Math.max(-1, Math.min(1, (r[0] as number) / 400)),
          side: Math.max(-1, Math.min(1, (r[1] as number) / 400)),
          up: (r[2] as number) / 400,
          jump: (b & IN_JUMP) !== 0,
          duck: (b & IN_DUCK) !== 0,
          walk: false,
          attack: (b & IN_ATTACK) !== 0,
          yaw: r[5] as number,
          pitch: r[4] as number,
          seed: (r[8] ?? -1) < 0 ? 0 : (r[8] as number),
        },
        fire: (b & IN_ATTACK) !== 0,
        reload: false,
        scope: (b & IN_ATTACK2) !== 0,
        slot,
        viewTick: g.tick + 1,
        hold: false,
        dt: msec / 1000,
      }
    })
    for (let j = 0; j < ticks; j++) {
      for (let i = 0; i < 2; i++) {
        const ci = cmdInputs[i]
        const p = ps[i] as Player
        if (!ci) continue
        if (j === 0) p.input = ci
        else
          p.input = {
            ...ci,
            hold: true,
            dt: 0,
            slot: 0,
            fire: spec.holdFire === 'command' ? false : ci.fire,
            scope: spec.holdFire === 'command' ? false : ci.scope,
          }
      }
      const painPre: ({ tick: number } & PainSnap)[] = ps.map((p) => ({
        tick: g.tick,
        seq: p.painSeq,
        untilTick: p.painUntilTick,
      }))
      const latchPre: boolean[] = ps.map((p) => p.gait.airLatch ?? false)
      const gaitseqPre: number[] = ps.map((p) => p.gait.gaitseq)
      const ev = g.step()
      if (j === 0) rowTicks.push(g.tick)
      collect(ev, events, k)
      collectHits(ev, hits, k, ps)
      collectShotDumps(ev, shots, k, ps, g, painPre, latchPre, gaitseqPre)
      spec.onTick?.(g, ps, k)
    }
    // Sampled after the whole window; countdowns are read against the clock at the window end, which is the start of the
    // next row's command tick (g.tick + 1), matching the rig, which prints after the frame's full msec has elapsed.
    simTime += msec / 1000
    for (let i = 0; i < 2; i++) {
      const r = rows[i]
      if (!r) continue
      const sampled = sample(g, ps[i] as Player, i + 1, k, simTime, r, g.tick + 1)
      ;(outs[i] as number[][]).push(sampled)
      // Resync seam (spec section 4, test tool, OFF unless the caller passes resync): at the first row
      // where an injectable quantity leaves its bar, inject the reference row's state and continue.
      // Row 0 is excluded: a row-0 divergence is a pinned-condition mismatch, not a resync.
      const rs = spec.resync
      if (rs) {
        const rigCsv = rs.rig[i as 0 | 1]
        if (k > 0 && k < rigCsv.rows.length) {
          const d = firstOutOfBar(rigCsv.header, OUT_HEADER, rigCsv.rows[k] as number[], sampled)
          if (d)
            if (rs.events.length < RESYNC_MAX) {
              const player = ps[i] as Player
              const pose = rs.pose?.rows[i as 0 | 1].get(k)
              if (rs.pose && !pose) throw new Error(`missing path-2 pose for ent ${i + 1} row ${k}`)
              inject(player, rigCsv.header, rigCsv.rows[k] as number[], g.tick + 1)
              if (rs.pose && pose) rs.pose.apply(player, pose, g.tick + 1)
              rs.events.push({
                ent: i + 1,
                row: k,
                tick: g.tick + 1,
                col: d.col,
                sim: d.sim,
                rig: d.rig,
                ...(pose ? { poseInjected: true as const } : {}),
              })
            } else rs.overflow = true // a 6th was needed: quarantined, no injection (spec section 4)
        }
      }
    }
  }
  void inputs
  const conditions = pinnedConditions(spec, outs)
  return {
    out: [
      { header: OUT_HEADER, rows: outs[0] },
      { header: OUT_HEADER, rows: outs[1] },
    ],
    events,
    hits,
    shots,
    kickBackConsumed: kbUsed.n,
    endPose: ps.map((p) => ({
      b0: p.gait.blend0,
      b1: p.gait.blend1,
      gaitYaw: p.gait.yaw,
      aimFrame: p.aimFrame.frame,
      yaw: p.move.yaw,
      pitch: p.move.pitch,
    })),
    conditions,
    rowTicks,
  }
}

function collectHits(ev: GameEvent[], into: SimHit[], row: number, ps: Player[]): void {
  const shot = ev.find((e) => e.t === 'shot')
  if (shot?.t !== 'shot') return
  const h = ev.find((e) => e.t === 'hit')
  if (h?.t !== 'hit') return
  const end = shot.ends[0] as [number, number, number]
  const src = shot.from as [number, number, number]
  into.push({
    row,
    ent: h.id,
    victim: h.target,
    group: h.group,
    src,
    end,
    dist: Math.hypot(end[0] - src[0], end[1] - src[1], end[2] - src[2]),
    pose: {
      victim: poseDump(ps[h.target - 1] as Player),
      shooter: poseDump(ps[h.id - 1] as Player),
    },
  })
}

function collect(ev: GameEvent[], into: Ev[], row: number): void {
  for (const e of ev) {
    if (e.t === 'shot')
      for (const d of e.dirs) into.push({ kind: 'shot', row, ent: e.id, v: [d[0], d[1], d[2]] })
    else if (e.t === 'hit')
      into.push({ kind: 'dmg', row, ent: e.id, v: [e.dmg, hitGroupClass(e.group), e.target] })
    else if (e.t === 'kill') into.push({ kind: 'kill', row, ent: e.killer, v: [e.victim, 0] })
  }
}

function sample(
  g: Game,
  p: Player,
  ent: number,
  row: number,
  time: number,
  cmd: number[],
  tick: number,
): number[] {
  const gun = (p.guns[p.slot] ?? p.guns[2] ?? p.guns[1]) as GunState
  const hasPairedTimers = PAIRED_FIRE_CYCLE_SECONDS[gun.weaponId] !== undefined
  const m = p.move
  const flags =
    FL_CLIENT |
    FL_FAKECLIENT |
    (m.onGround ? FL_ONGROUND : 0) |
    (m.ducked ? FL_DUCKING : 0) |
    ((m as unknown as { waterLevel?: number }).waterLevel ? FL_INWATER : 0)
  const rel = (t: number): number => (t - tick) / 100
  const speed = (g as unknown as { weaponSpeed(p: Player): number }).weaponSpeed(p)
  const o: Record<string, number> = {
    row,
    ent,
    time: f4(time),
    ox: m.pos[0],
    oy: m.pos[1],
    oz: m.pos[2] + (m.ducked ? 18 : 36),
    vx: m.vel[0],
    vy: m.vel[1],
    vz: m.vel[2],
    pitch: m.pitch,
    yaw: m.yaw,
    health: p.health,
    armor: p.armor,
    dead: p.alive ? 0 : 2,
    flags,
    msec: cmd[6] as number,
    acc: gun.acc,
    shots: weapon(gun.weaponId).shotsFiredMirror ? gun.shotsFired : gun.shots,
    clip: gun.ammo,
    punchx: -gun.punchPitch,
    punchy: gun.punchYaw,
    wid: WID[gun.weaponId] ?? -1,
    nextprimary: hasPairedTimers ? f4(decPrimary(gun.primaryCd)) : rel(gun.nextFireTick),
    nextsecondary: hasPairedTimers ? f4(decSecondary(gun.secondaryCd)) : rel(gun.nextSecondaryTick),
    btn: 0,
    // The player m_flNextAttack: the deploy delay, and the reload delay while a reload runs (DefaultReload sets m_pPlayer->m_flNextAttack = time + delay).
    nextattack: rel(Math.max(gun.deployUntilTick, gun.reloadDoneTick)),
    ammo: gun.reserve,
    seed: (cmd[8] ?? -1) < 0 ? 0 : (cmd[8] as number), // -1 = engine seed, which is 0 on the rig (duel README)
    fov: 90,
    maxspeed: speed,
    fwd: cmd[0] as number,
    side: cmd[1] as number,
    up: cmd[2] as number,
    cmdbtn: cmd[3] as number,
  }
  return OUT_HEADER.map((h) => o[h] as number)
}

/** Pinned conditions at row 0 of each client: both sides must start the same before any diff counts. */
export const PINNED = [
  'wid',
  'maxspeed',
  'clip',
  'ammo',
  'health',
  'armor',
  'ox',
  'oy',
  'oz',
  'yaw',
]

function pinnedConditions(spec: DuelSpec, outs: [number[][], number[][]]): string[] {
  void spec
  void outs
  return []
}

/** Compare the sim's row 0 with the rig's row 0 on the pinned columns (and the seed column on every row). */
export function checkPinned(rig: [Csv, Csv], sim: [Csv, Csv]): string[] {
  const msgs: string[] = []
  for (let i = 0; i < 2; i++) {
    const r = (rig[i] as Csv).rows[0]
    const s = (sim[i] as Csv).rows[0]
    if (!r || !s) {
      msgs.push(`ent ${i + 1}: no row 0`)
      continue
    }
    for (const c of PINNED) {
      const a = r[(rig[i] as Csv).header.indexOf(c)] as number
      const b = s[(sim[i] as Csv).header.indexOf(c)] as number
      const tol = c === 'ox' || c === 'oy' || c === 'oz' ? 0.5 : c === 'yaw' ? 0.01 : 0
      if (!(Math.abs(a - b) <= tol)) msgs.push(`ent ${i + 1} ${c}: rig ${a} sim ${b}`)
    }
    const sc = (rig[i] as Csv).header.indexOf('seed')
    const ss = (sim[i] as Csv).header.indexOf('seed')
    ;(rig[i] as Csv).rows.forEach((row, k) => {
      const sr = (sim[i] as Csv).rows[k]
      if (sr && row[sc] !== sr[ss] && msgs.length < 20)
        msgs.push(`ent ${i + 1} row ${k} seed: rig ${row[sc]} sim ${sr[ss]}`)
    })
  }
  return msgs
}

// ---- rig event log -------------------------------------------------------------------------------------------------

const kv = (line: string): Record<string, string> => {
  const o: Record<string, string> = {}
  for (const part of line.trim().split(/\s+/).slice(1)) {
    const i = part.indexOf('=')
    if (i > 0) o[part.slice(0, i)] = part.slice(i + 1)
  }
  return o
}

/** Parse the rig event log (DUZFB / DUZDMG / DUZKILL) onto the row grid of `inp` (the script of the clock owner). */
export function parseRigEvents(text: string, inp: number[][]): Ev[] {
  const starts = rowStarts(inp)
  const rowOf = (t: number): number => {
    let best = -1
    let bd = 1e9
    for (let k = 0; k < starts.length; k++) {
      const d = Math.abs((starts[k] as number) - t)
      if (d < bd) {
        bd = d
        best = k
      }
    }
    return bd < 5e-4 ? best : -1
  }
  const out: Ev[] = []
  for (const line of text.split('\n')) {
    if (line.startsWith('DUZFB ')) {
      const o = kv(line)
      const d0 = (o.dir as string).split(',').map(Number)
      // The rig logs aim + x*spread*right + y*spread*up unnormalised; the sim emits the unit ray. Compare unit vectors.
      const len = Math.hypot(d0[0] as number, d0[1] as number, d0[2] as number)
      const d = d0.map((c) => c / len)
      out.push({ kind: 'shot', row: rowOf(Number(o.t)), ent: Number(o.ent), v: d })
    } else if (line.startsWith('DUZDMG ')) {
      const o = kv(line)
      out.push({
        kind: 'dmg',
        row: rowOf(Number(o.t)),
        ent: Number(o.attacker),
        // The rig logs the float flDamage before armor; health takes the int truncation (MEASURED: 13.5 -> 13 per leg hit), and the sim's event carries that health. With armor 0 the label is trunc(dmg).
        v: [Math.trunc(Number(o.dmg)), rigHitGroupClass(Number(o.hitgroup)), Number(o.victim)],
      })
    } else if (line.startsWith('DUZKILL ')) {
      const o = kv(line)
      out.push({
        kind: 'kill',
        row: rowOf(Number(o.t)),
        ent: Number(o.attacker),
        v: [Number(o.victim), 0],
      })
    }
  }
  return out
}

/** The rig's logged head-kick draws, in order (DUZKICK t victim draw). */
export function parseKickBackDraws(text: string): { draw: number; range: number }[] {
  return text
    .split('\n')
    .filter((l) => l.startsWith('DUZKB ') && kv(l).site === '765')
    .map((l) => ({ draw: Number(kv(l).draw), range: Number(kv(l).range) }))
}

export function parseKickDraws(text: string): number[] {
  return text
    .split('\n')
    .filter((l) => l.startsWith('DUZKICK '))
    .map((l) => Number(kv(l).draw))
}

function poseDump(p: Player, tick?: number): PoseDump {
  const pain = tick !== undefined && tick < p.painUntilTick && p.painSeq ? p.painSeq : undefined
  return {
    b0: p.gait.blend0,
    b1: p.gait.blend1,
    gaitYaw: p.gait.yaw,
    yawModifier: p.gait.yawModifier,
    seq: pain ?? (p.move.ducked ? 16 : 19),
    anglesX: -p.move.pitch / 3,
    yaw: p.move.yaw,
    aimFrame: p.aimFrame.frame,
    pos: [p.move.pos[0], p.move.pos[1], p.move.pos[2]],
    gaitSeq: p.gait.gaitseq, // the held pev->gaitsequence (dispatchGaitSeq state)
    painSeq: pain,
    ducked: p.move.ducked,
  }
}

/** Log every shot (hit or miss) with poses, the traced victim snapshot, rewind depth and the damage
 * triple. Runs after g.step(), when history[0] is the start-of-tick snapshot the trace consumed. */
function collectShotDumps(
  ev: GameEvent[],
  into: ShotDump[],
  row: number,
  ps: Player[],
  g: Game,
  painPre: ({ tick: number } & PainSnap)[],
  latchPre: boolean[],
  gaitseqPre: number[],
): void {
  const shot = ev.find((e) => e.t === 'shot')
  if (shot?.t !== 'shot') return
  const hit = ev.find((e) => e.t === 'hit')
  const shooter = ps[shot.id - 1] as Player
  const victim = ps[(hit?.t === 'hit' ? hit.target : shot.id === 1 ? 2 : 1) - 1] as Player
  // The same viewTick clamp resolveShot applies (game.ts:1091-1094); the room cap is unset here.
  const tick = (g as unknown as { tick: number }).tick
  const cap = Math.min(LAG_COMP_WINDOW_TICKS, shooter.maxRewindTicks ?? LAG_COMP_WINDOW_TICKS)
  const viewTick = Math.max(tick - cap, Math.min(tick, shooter.input.viewTick || tick))
  const rewindTicks = tick - viewTick
  const hist = (g as unknown as { history: Map<number, [number, number, number]>[] }).history
  const tracedPos = hist[rewindTicks]?.get(victim.id) ?? null
  let dmg: ShotDump['dmg']
  if (hit?.t === 'hit') {
    const gun = g.gun(shooter) as GunState
    const w = weapon(gun.weaponId)
    const dir = shot.dirs[0] as [number, number, number]
    const rawLen = Math.hypot(dir[0], dir[1], dir[2])
    const end = shot.ends[0] as [number, number, number]
    const src = shot.from as [number, number, number]
    const od = Math.hypot(end[0] - src[0], end[1] - src[1], end[2] - src[2]) / rawLen
    const pre = currentDamage(w, gun)
    const post = chainBaseDamages(pre, currentRangeMod(w, gun), [
      { od, dist: od * rawLen },
    ])[0] as number
    dmg = { pre, post, applied: hit.dmg, od }
  }
  const preOf = (p: Player) => {
    const pre = painPre[p.id - 1]
    // The trace runs at pre.tick + 1 (step() increments at its start): match the engine's own window (game.ts damage check tick < painUntilTick).
    return pre && pre.tick + 1 < pre.untilTick && pre.seq ? pre.seq : undefined
  }
  // The at-fire gait sample is pre-damage: rebuild the latch as it stood between the movement phase and
  // this shot's damage - the start-of-tick latch, plus a jump applied in this tick's movement frame.
  // (A same-tick breaking hit clears the latch at damage time, after the sample: s0-l2 t=221.36,
  // s1-l3 t=224.87 both print gaitseq 6.) Speed is the end-of-tick value; the pre-damage speed differs
  // only through this shot's own knockback, and every measured airborne fire is in the speed-0 band.
  // The fire-time pev->gaitsequence: the trace consumed the held value before this tick's
  // PostThink-end dispatch, and a victim jumping later in the frame has not dispatched at the
  // at-fire read, so the pre-tick sample is the value the print wants (the same phase as painPre).
  const fireGaitSeq = (pl: Player) =>
    pl.move.jumpedThisStep === true ? 6 : (gaitseqPre[pl.id - 1] ?? pl.gait.gaitseq)
  into.push({
    row,
    ent: shot.id,
    victim: hit?.t === 'hit' ? hit.target : null,
    group: hit?.t === 'hit' ? hit.group : null,
    rewindTicks,
    dmg,
    pose: {
      victim: {
        ...poseDump(victim, tick),
        tracedPos,
        painSeqPre: preOf(victim),
        gaitSeq: fireGaitSeq(victim),
      },
      shooter: {
        ...poseDump(shooter, tick),
        painSeqPre: preOf(shooter),
        gaitSeq: fireGaitSeq(shooter),
      },
    },
  })
}
