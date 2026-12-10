import type { Player } from '../../src/game'
import type { GunState } from '../../src/gun'
import { FRAMETIME_F, setCountdown } from '../../src/fire-countdown'
import { BARS, FLAGS_MASK } from './divergence'
import type { PoseResync } from './resync-pose'

/**
 * Resync tool (docs/temperature-streams-spec.md section 4): during a replay against a reference capture, at
 * the first row where an injectable quantity leaves its bar, inject the reference row's state into the sim
 * player and continue. A bad match (N = 5 resyncs) is quarantined with its first-divergence list; every
 * resync is a ledger line (tick, quantity, value pair) for parity.
 *
 * Test tool only: the seam lives on DuelSpec and is OFF unless the caller passes `resync`; runDuel without
 * it is byte-identical to before this tool existed, and nothing in src/ reads it. The reference side is
 * never re-pinned: injected values come from the committed rig capture rows.
 *
 * v1 scope [D, disclosed]: the injected list is the out.csv state the spec names (position, velocity,
 * flags, health, armor, weapon timers, ammo, punch). Pose state (gait yaw, aim blends, aim frame, flinch
 * sequence + command index) is NOT in out.csv - it needs per-row DUZPOSE fixture data and lands when the
 * fixtures carry it. acc/shots/wid are not injected (not in the spec's v1 list); a first divergence on a
 * non-injectable column does not resync (the compare tool reports it as before).
 *
 * Judge 12-08 (resync sequencing, v1 ships out.csv-only, pose fixtures do not block):
 *  1. Every resync ledger line carries the constant field injection=out.csv-only pose=not-injected; a match
 *     that resyncs is reported with that tag (RESYNC_MATCH_TAG).
 *  2. A resync-continued match is NEVER counted as a pass, in v1 or after: per spec section 4/6 it is a
 *     diagnostic to find the next independent divergence. A post-resync divergence in a pose-dependent
 *     quantity (hit group, flinch, aim-frame-derived hit position, gait-dependent box position) is reported
 *     POSE_UNINJECTED_TAG and goes to the ledger OPEN with that tag, not as a finding about the sim.
 *  3. The pose-state injection gap is its own OPEN ledger row (owner: sims lane with path 2 for DUZPOSE
 *     per-row data); parity files it.
 */

/** Spec section 4 bad bar: more than 5 resyncs in a match quarantines it. */
export const RESYNC_MAX = 5

/** Quantities the tool detects on and injects, in out.csv column order. */
export const INJECTABLE = [
  'ox',
  'oy',
  'oz',
  'vx',
  'vy',
  'vz',
  'flags',
  'health',
  'armor',
  'dead',
  'clip',
  'ammo',
  'punchx',
  'punchy',
  'nextprimary',
  'nextsecondary',
  'nextattack',
] as const

export interface ResyncEvent {
  ent: number
  /** Row index of the divergence (the sampled row that left its bar). */
  row: number
  /** Sample clock at the row's window end (g.tick + 1), matching the printed next* countdowns. */
  tick: number
  /** First injectable quantity out of bar. */
  col: string
  /** The value pair: what the sim printed, what the reference printed. */
  sim: number
  rig: number
  /** Present only when the opt-in pose adapter ran for this injection. */
  poseInjected?: true
}

/** Seam carried on DuelSpec: the committed rig capture per client and the event sink the caller owns. */
export interface ResyncSpec {
  rig: [{ header: string[]; rows: number[][] }, { header: string[]; rows: number[][] }]
  events: ResyncEvent[]
  pose?: PoseResync
  /** Set by the seam when a first-out-of-bar is found AFTER the events hit RESYNC_MAX: the match needed a
   * 6th resync (spec section 4: MORE than 5 is quarantined). No injection happens for it; the
   * first-divergence list (the 5 events) is preserved. */
  overflow?: boolean
}

/** Spec section 4 quarantine (judge 12-08): a match that needed MORE than 5 resyncs. Exactly 5 with no
 * further divergence is NOT quarantined - without the overflow flag the two are indistinguishable. */
export const isQuarantined = (events: ResyncEvent[], overflow: boolean | undefined): boolean =>
  overflow === true || events.length > RESYNC_MAX

const FL_ONGROUND = 512
const FL_DUCKING = 16384

/** Bar test for one column, with the compare tool's transforms (flags masked, next* clamped at 0). */
const outOfBar = (col: string, simV: number, rigV: number): boolean => {
  const bar = BARS[col]
  if (!bar) return false
  let a = simV
  let b = rigV
  if (bar.xf === 'flagsMask') {
    a &= FLAGS_MASK
    b &= FLAGS_MASK
  }
  if (bar.xf === 'clampPos') {
    a = Math.max(0, a)
    b = Math.max(0, b)
  }
  return Math.abs(a - b) > bar.tol
}

/** First injectable column whose sim value leaves its bar on this row (column order = INJECTABLE order).
 * Columns are aligned BY NAME: the rig csv carries extra interleaved columns the sim out does not (canshoot,
 * wstate), the same reason compare() indexes per side. */
export function firstOutOfBar(
  rigHeader: string[],
  simHeader: string[],
  rigRow: number[],
  simRow: number[],
): { col: string; sim: number; rig: number } | null {
  for (const col of INJECTABLE) {
    const rj = rigHeader.indexOf(col)
    const sj = simHeader.indexOf(col)
    if (rj < 0 || sj < 0) continue
    const simV = simRow[sj] as number
    const rigV = rigRow[rj] as number
    if (outOfBar(col, simV, rigV)) return { col, sim: simV, rig: rigV }
  }
  return null
}

/**
 * Inject one reference row's state into the sim player. Inverse of duel.ts sample():
 *   oz = pos.z + (ducked ? 18 : 36)   ->   pos.z = oz - (ducked ? 18 : 36), duck taken from the rig flags
 *   nextprimary = (nextFireTick - tick) / 100   ->   nextFireTick = tick + round(v * 100), clamped at 0
 *   punchx = -punchPitch, punchy = punchYaw; clip = gun.ammo; ammo = gun.reserve; dead = alive ? 0 : 2.
 * One column, two countdowns: nextattack prints max(deployUntilTick, reloadDoneTick), which cannot be
 * separated from the print - both are set to the injected deadline [D, disclosed]. A finished countdown
 * (nextattack <= 0) injects 0; anything else would trip tickGun's nonzero-guard reload completion. Flags inject reads the
 * masked motion bits (FL_ONGROUND, FL_DUCKING); FL_INWATER is not injected (no water on this map).
 * View angles are NOT injected: they are command echoes, not sim state.
 */
export function inject(p: Player, header: string[], rigRow: number[], tick: number): void {
  const at = (col: string): number => rigRow[header.indexOf(col)] as number
  const m = p.move
  const flags = at('flags')
  m.onGround = (flags & FL_ONGROUND) !== 0
  m.ducked = (flags & FL_DUCKING) !== 0
  m.pos = [at('ox'), at('oy'), at('oz') - (m.ducked ? 18 : 36)]
  m.vel = [at('vx'), at('vy'), at('vz')]
  p.health = at('health')
  p.armor = at('armor')
  p.alive = at('dead') === 0
  const gun = (p.guns[p.slot] ?? p.guns[2] ?? p.guns[1]) as GunState
  gun.ammo = at('clip')
  gun.reserve = at('ammo')
  gun.punchPitch = -at('punchx')
  gun.punchYaw = at('punchy')
  gun.nextFireTick = tick + Math.round(Math.max(0, at('nextprimary')) * 100)
  gun.nextSecondaryTick = tick + Math.round(Math.max(0, at('nextsecondary')) * 100)
  // Capture rows print after this frame's decrement; tickGun has yet to apply that
  // decrement to state, so restore the pre-decrement phase too, not just the deadlines.
  gun.primaryCd = setCountdown(at('nextprimary') + FRAMETIME_F)
  gun.secondaryCd = setCountdown(at('nextsecondary') + FRAMETIME_F)
  // A finished nextattack countdown (<= 0) injects 0, not "now": writing reloadDoneTick = tick made
  // tickGun complete a phantom reload on the next tick (clip refilled to mag; s0-l1 rows 685-687 chased
  // the artifact, judge 12-08). Same for the deploy gate.
  const nextAttack = at('nextattack')
  const nextAttackTick = nextAttack > 0 ? tick + Math.round(nextAttack * 100) : 0
  gun.deployUntilTick = nextAttackTick
  gun.reloadDoneTick = nextAttackTick
}

/** Ledger line includes the per-event injection mode. The v1 tag is unchanged when the caller
 * has not supplied path-2 pose rows and an adapter. */
export const ledgerLine = (scenario: string, e: ResyncEvent): string =>
  `RESYNC ${scenario} ent=${e.ent} row=${e.row} tick=${e.tick} col=${e.col} sim=${e.sim} rig=${e.rig} ${e.poseInjected ? 'injection=out.csv+pose pose=injected' : 'injection=out.csv-only pose=not-injected'}`

/** Tag on any match that resynced (judge 12-08 condition 2): never counted as a pass. */
export const RESYNC_MATCH_TAG = 'resync-continued (never a pass, diagnostic only; spec section 4/6)'

/** Tag on a post-resync divergence in a pose-dependent quantity (judge 12-08 condition 2): ledger OPEN,
 * not a finding about the sim. */
export const POSE_UNINJECTED_TAG = 'pose-uninjected, cause unknown'

/** Quantities a resync-continued match cannot clear, because their cause may live in the uninjected pose
 * state (judge 12-08 condition 2): the hit group on a damage event, the flinch sequence, hit positions
 * derived from the aim frame, and box positions that follow the gait. */
export const POSE_DEPENDENT = ['hitgroup', 'flinch', 'aimframe', 'gaitbox'] as const

export const isPoseDependent = (quantity: string): boolean =>
  (POSE_DEPENDENT as readonly string[]).includes(quantity)
