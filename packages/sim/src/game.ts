import { type AimFrameState, newAimFrame, stepAimFrame } from './aimframe'
import { CONTENTS_WATER, type Hull } from './bsp'
import {
  DEFAULT_SPARE_MAGS,
  DT,
  FREEZE_SECONDS,
  GRAVITY,
  HULL_DUCK_ENTITY,
  HULL_STAND,
  KNIFE_BACKSTAB_DOT,
  KNIFE_BACKSTAB_MULT,
  KNIFE_HULL_TRACE_EPS,
  KNIFE_HULL_XY,
  KNIFE_HULL_Z,
  KNIFE_STAB_DAMAGE,
  KNIFE_STAB_RANGE,
  KNIFE_SWING_DAMAGE,
  KNIFE_SWING_RANGE,
  MAX_HEALTH,
  ROUND_END_DWELL_SECONDS,
  TICK_RATE,
} from './constants'
import {
  type Body,
  chainBaseDamages,
  computeDamage,
  fallDamage,
  type HitGroup,
  bodyContains,
  LARGE_FLINCH_KNOCKBACK,
  LARGE_FLINCH_SPEED_GATE,
  LARGE_FLINCH_VEL_MOD,
  type ShotHit,
  SMALL_HIT_VEL_MOD,
  shouldDoLargeFlinch,
  takeDamageImpulse,
  toBodyFrame,
  traceShot,
  traceShotMulti,
  victimFlinch,
} from './damage'
import {
  type FlashlightState,
  newFlashlight,
  turnOffFlashlight,
  turnOnFlashlight,
  updateFlashlight,
} from './flashlight'
import {
  landingVolume,
  newStepState,
  type StepState,
  type StepSurface,
  stepCountdown,
  stepTick,
  unduckDrain,
  wadeAudible,
} from './footsteps'
import { type GaitState, dispatchGaitSeq, newGaitState, stepGait } from './gait'
import {
  autoReload,
  BURST_FOLLOWUP_DAMAGE,
  BURST_FOLLOWUP_RANGEMOD,
  currentDamage,
  currentRangeMod,
  deployGun,
  type GunState,
  landingPunch,
  newGun,
  secondaryAttack,
  shotgunIdle,
  startReload,
  tickGun,
  tryBurstFollowUp,
  tryFire,
} from './gun'
import { AIM_POSE_BY_WEAPON, DEFAULT_POSE } from './hitbox-bones'
import type { GameMap } from './maps/arena'
import {
  eyeHeight,
  newPlayerMove,
  type PlayerBox,
  type PlayerMove,
  stepPlayer,
  type UserCmd,
} from './movement'
import { AMMO, type PenSpec } from './penetration'
import { newRadarState, type RadarState, radarStep } from './radar'
import { Rng } from './rng'
import type { Vec3 } from './vec'
import { forwardOf } from './vec'
import { armouryReserve, DEFAULT_ZOOM_SPEED, weapon } from './weapons'
import { nextBestSlot, shouldAutoSwitch } from './weaponswitch'
import { type Box, rayBox } from './world'

/** A dropped weapon on the ground (issue #44, row 1.84). [R] source-read. */
export interface WeaponBox {
  id: number
  weapon: string
  ammo: number
  reserve: number
  silenced: boolean
  pos: Vec3 // feet-level origin, like a player's pos
  vel: Vec3
  resting: boolean
  bornTick: number
}

/** [U] Armor given with every default loadout (no buy phase). */
export const SPAWN_ARMOR = 100

/**
 * Drowning timing (row 1.223, oracle game-time t, fixtures/oracle/round-length/run-1..3.txt).
 * Source (player.cpp:3207-3260, player.h:84): air_finished = time + AIRTIME (12 s) on every tick that is not
 * waterlevel 3; at waterlevel 3 a hit needs time > air_finished (strict, :3239) and time > pain_finished (:3241),
 * then pain_finished = time + 1 (:3260). At exact 10 ms ticks a strict compare against t0 + 12 s needs one more
 * tick than the span, so the first hit is the 1201st wet tick (DROWN_FIRST_TICK = 1200 ticks after the first wet
 * tick) and the next hit is 101 ticks later (float32 time, 28k phases: 101 in 99.95%). The oracle gaps are
 * continuous 1.0000-1.0105 s, mean 1.0049 s, because its real-time server has jittered frame lengths: the sim's
 * 1.010 s is 0.5% above that mean, a [U] residual of frame jitter and not tuned.
 * SUPERSEDED: the earlier 1168 frames / 97-98 frame gaps (row 1.12) read the rig frame as 10 ms; 1168 / 12 s is
 * 97.3 frames per game second, so that frame was about 10.28 ms.
 */
export const DROWN_AIR_TICKS = 12 * TICK_RATE
export const DROWN_FIRST_TICK = DROWN_AIR_TICKS
export const DROWN_PAIN_TICKS = 1 * TICK_RATE + 1
/** The k-th (0-based) drown hit lands this many ticks after the first wet tick. */
export const drownTickAt = (k: number): number => DROWN_FIRST_TICK + DROWN_PAIN_TICKS * k

/**
 * Drowning health give-back on surfacing (row 1.227, DMG_DROWNRECOVER; [R] source-read, not measured).
 * CheckTimeBasedDamage pulses only when Q_abs(time - m_tbdPrev) >= 2.0f (player.cpp:5049-5056, FIXES float
 * compare): at exact 10 ms ticks every 200 ticks. m_tbdPrev is stale on the first arming (0, or the last
 * pulse), so the first pulse lands on the surfacing tick itself. Each pulse restores
 * Q_min(m_idrowndmg - m_idrownrestored, 10) (player.cpp:5082-5087) through TakeHealth, which caps at
 * max_health (cbase.cpp, CBaseEntity::TakeHealth) while the restored credit is consumed regardless.
 * bDuration 4 (player.cpp:5090) is a pulse COUNT, not wall time: the bit survives 4 pulses after re-arming
 * stops (player.cpp:5110-5134); that tail is health-invisible here because a fresh 12 s air window always
 * outlasts the 2 s pulse period. Oracle float32 frame jitter can stretch a 2.0 s gate to 201 ticks, the
 * same [U] jitter class as row 1.223's 1.010 s vs 1.0049 s gap; not tuned.
 */
export const DROWN_RECOVER_PERIOD_TICKS = 2 * TICK_RATE
/** Give-back per pulse: Q_min(m_idrowndmg - m_idrownrestored, 10) (player.cpp:5084). */
export const DROWN_RECOVER_MAX_PULSE = 10
/** bDuration = 4 (player.cpp:5090): pulses the recover bit survives without re-arming. */
export const DROWN_RECOVER_DURATION_PULSES = 4

/** Dropped weapon boxes expire 300 s after spawn (nextthink = spawn + mp_item_staytime; 300 = stock mp_item_staytime default, game.cpp:133; the dw cell ran mp_item_staytime 8 and measured 8.00 s; oracle #591 pins 300). */
export const WEAPON_BOX_LIFETIME_TICKS = 300 * TICK_RATE
/** ENTITY domain: height of the player origin above the feet, 36 standing / 18 ducked (box -36/+36 and -18/+32, util.h:86-87), keyed on the settled flag. No BSP hull is consulted. */
const originHeight = (ducked: boolean): number => (ducked ? 18 : 36)
/** The box inherits this fraction of the victim's velocity. */
export const WEAPON_BOX_VELOCITY_SCALE = 0.75
const BOX_WEIGHT: Record<string, number> = { awp: 3, m4a1: 2 }

export type TeamId = 'T' | 'CT'

export interface PlayerInput {
  cmd: UserCmd
  fire: boolean
  firePresses?: number // press edges since the previous cmd; any > 0 is a fresh trigger edge even if fire was already true
  reload: boolean
  scope: boolean // toggled on edge
  drop?: boolean // drop the active weapon (edge-tracked)
  suicide?: boolean // console `kill` (row 1.163, edge-tracked)
  flashlight?: boolean // impulse 100 toggle (edge-tracked; a no-op while mp_flashlight is 0)
  slot: number // 0 = no change, 1 primary, 2 pistol, 3 knife
  lastinv?: boolean // `lastinv` command (SelectLastItem): swap to the previous weapon (edge, one-shot)
  autoSwitch?: number // _cl_autowepswitch userinfo: 0 off, 1 on (default 1)
  viewTick: number // tick the shooter was seeing (lag compensation)
  /** Room client commands refer to post-step snapshot ticks. Internal callers use start-of-step ticks. */
  viewTickFromSnapshot?: boolean
  dt?: number // seconds of the command (a bot's cmd.msec / 1000, bot.cpp ThrottledMsec); unset = one sim tick
  hold?: boolean // no fresh command this tick: the player does not move (keeps server and prediction in step)
}

export const emptyInput = (): PlayerInput => ({
  cmd: { forward: 0, side: 0, jump: false, duck: false, walk: false, yaw: 0, pitch: 0 },
  fire: false,
  reload: false,
  scope: false,
  slot: 0,
  viewTick: 0,
})

/** mp_roundrespawn_time = 20 s (game.cpp:116; ROUND_RESPAWN_TIME gamerules.h:45), in ticks. */
const ROUND_RESPAWN_TICKS = 20 * TICK_RATE

export interface Player {
  id: number
  /** Furthest the shooter's claimed viewTick may be rewound, from the room's measured RTT. Unset = the full window. */
  maxRewindTicks?: number
  name: string
  team: TeamId
  bot: boolean
  move: PlayerMove
  /** Gait state (StudioProcessGait port, gait.ts): gaitYaw and the aim blends. Not yet read by damage.ts. */
  gait: GaitState
  /** Flinch sequence in progress (99 gut_flinch, 100 head_flinch; player.cpp:2937-2975) while tick < painUntilTick. A hit with the same sequence running does not restart it (SetAnimation only resets on a different sequence, player.cpp:3170); a different one restarts. */
  painSeq: 0 | 99 | 100
  painUntilTick: number
  /** Msec of the player's latest command (flinch frame step dt); 10 until one runs. */
  cmdMs: number
  /** pev->frame of the animated knife/elite aim sequence (aimframe.ts), advanced in PostThink next to the gait. */
  aimFrame: AimFrameState
  step: StepState
  /** Footstep timer (row 1.51). */
  guns: Partial<Record<1 | 2 | 3, GunState>>
  slot: 1 | 2 | 3
  /** m_pLastItem: the weapon held before the current one (0 = none). Cleared on spawn and when that weapon is removed. */
  lastSlot: 0 | 1 | 2 | 3
  /** Reserve ammo the player carries per ammo type, by weapon bullet (the reference's m_rgAmmo).
   * Held guns mirror their own type in GunState.reserve; the pool only ever holds ammo for a type
   * whose gun the player does NOT hold (a G-dropped gun keeps its reserve here). */
  ammoPool: Partial<Record<string, number>>
  health: number
  armor: number
  helmet: boolean
  alive: boolean
  /** Drowning (rows 1.12, 1.223): the tick the eyes went under (waterlevel 3), null when surfaced. */
  drownSince: number | null
  /** Drowning damage ticks taken this submersion (ramp 3, 4, then 5 steady). */
  drownTicks: number
  /** Row 1.227 [R]: drowning damage taken and applied (m_idrowndmg, player.cpp:3263); persists across surfacing, reset at spawn. */
  drownDmg: number
  /** Row 1.227 [R]: drowning damage already given back (m_idrownrestored, player.cpp:5084-5087). */
  drownRestored: number
  /** Row 1.227 [R]: DMG_DROWNRECOVER bit - armed at the surface while damage is unrecovered (player.cpp:3216-3228),
   *  cleared under water (:3234-3237) and 4 pulses after re-arming stops (:5090, :5110-5134). */
  drownRecover: boolean
  /** Row 1.227 [R]: m_rgbTimeBasedDamage[ITBD_DROWN_RECOVER], the bDuration pulse counter. */
  drownRecoverLeft: number
  /** Row 1.227 [R]: m_tbdPrev, the last time-based pulse tick (player.cpp:5049-5056); NOT reset at spawn. */
  tbdPrev: number
  /** Frags [R]: +1 enemy kill, -1 team kill or console kill. A world, fall or drown death leaves the victim frags unchanged (the world entity takes the frag, multiplay_gamerules.cpp:3939-4057). Can be negative. */
  kills: number
  deaths: number
  /** Team kills committed [R] (multiplay_gamerules.cpp:3928-4036). */
  teamKills: number
  input: PlayerInput
  prevFire: boolean
  prevScope: boolean
  prevReload: boolean
  prevDrop: boolean
  prevSuicide: boolean
  /** Died by the console `kill` this round: sits out the freeze like any other dead player until the restart (row 1.163). */
  suicided: boolean
  /** m_bTeamChanged (client.cpp:1982/2174): set by every team switch, cleared at round restart; a DEAD player with it set is denied another change. */
  teamChanged: boolean
  /**
   * Appearance slot 1..4 per team (m_iModelName, client.cpp:1656-1790). With the Choose Appearance menu
   * retired (Karim deviation) it is always set at creation - the random variant assignment, never 0.
   * Cosmetic: no sim rule reads it.
   */
  appearance: number
  /** m_iNumSpawns: spawns this round (reset at the round restart). Above 0, FPlayerCanRespawn refuses (row 1.187). */
  numSpawns: number
  /** GetIntoGame asks FPlayerCanRespawn once, at entry; a refused joiner is not retried until the next round. */
  joinTried: boolean
  /** Tick before which a suicide command is ignored (ClientKill m_fNextSuicideTime, row 1.163). */
  nextSuicideTick: number
  prevFlashlight: boolean
  flashlight: FlashlightState
  /** Last enemy that damaged this player and when (m_attacker / m_attackedTimestamp, read by bot panic, botpanic.ts). */
  lastAttackerId: number
  lastAttackedTick: number
  /** Teammate radar broadcast state (row 1.92). */
  radar: RadarState
}

export type GameEvent =
  | {
      t: 'shot'
      id: number
      from: Vec3
      dirs: Vec3[]
      ends: Vec3[]
      /** Points where a ray STOPPED in the world (kind 'world'), with its direction (#53 slice 6: impact decals). Penetrated walls along the way are not reported. */
      worldHits: { at: Vec3; dir: Vec3 }[]
      silenced: boolean
    }
  | {
      t: 'hit'
      id: number
      target: number
      group: string
      dmg: number
      killed: boolean
      /** Attacker Center() (hull center: feet+36 standing, feet+25 ducked), the direction origin for the victim's pain compass (row 1.41). */
      from: [number, number, number]
    }
  | { t: 'kill'; killer: number; victim: number; weapon: string; headshot: boolean }
  /**
   * A knife attack, hit or miss (row 1.166): the replica of the reference's per-swing weapon
   * event (PLAYBACK_EVENT_FULL, wpn_knife.cpp:113) - every swing/stab broadcasts one, so clients
   * present the swing (whoosh + viewmodel motion) and bots/evals can observe it. `hit` is what
   * the trace stopped on: 'player' (line or hull), 'world', or 'none' (clean miss).
   */
  | { t: 'melee'; id: number; stab: boolean; hit: 'none' | 'world' | 'player'; from: Vec3 }
  | { t: 'fall'; id: number; dmg: number; velocity: number; killed: boolean }
  | { t: 'drown'; id: number; dmg: number; killed: boolean }
  | { t: 'step'; id: number; volume: number; surface: StepSurface }
  | { t: 'spawn'; id: number }
  /** Teammate radar update (row 1.92); the room delivers it only to living seats on `team`. */
  | { t: 'radar'; id: number; team: TeamId; pos: Vec3 }
  | { t: 'pickup'; id: number; weapon: string }
  | { t: 'drop'; id: number; weapon: string }
  | { t: 'dry'; id: number }
  /** A reload began (row 1.193: bots hear it). */
  | { t: 'reload'; id: number }
  /** A scope toggled (row 1.193: bots hear it). */
  | { t: 'zoom'; id: number }
  | { t: 'roundEnd'; winner: RoundWinner }

export type RoundWinner = TeamId | 'draw'
/** freeze (movement and fire blocked) -> live -> dwell (round decided, play continues) -> freeze. */
export type RoundPhase = 'freeze' | 'live' | 'dwell'

/**
 * Reserve ammo a survivor brings into the next round. UNVERIFIED: the rig measured 250 -> 0 but its
 * setup is suspect (artificial reserve, bots outside the round flow); the source path (survivors skip
 * the default-items reset) says it carries. Least surprising: keep it. This is the single place to change.
 */
export const carriedReserve = (kept: GunState): number => kept.reserve

/** Reference sv_maxunlag 0.5 s at 100 Hz. [R], row 1.73 (reference server command list). */
export const MAX_UNLAG_TICKS = 50
/** Client interpolation (100 ms) that the shooter's viewTick already reflects. */
export const INTERP_TICKS = 10
/**
 * Ticks of hitbox history kept and the furthest a shooter's viewTick may be rewound: 0.5 s + interp.
 * How the reference orders the interp add and the 0.5 s cap is engine code, not in the published
 * sources, so the sum is [R] (row 1.73).
 */
export const LAG_COMP_WINDOW_TICKS = MAX_UNLAG_TICKS + INTERP_TICKS
/**
 * Ticks (10 ms) the flinch sequence shows after the hit tick, as hold = (frames - 1) * commandTicks + 1, frames = 2 + ceil(1 / (30 * dt)):
 * frame 0 at the hit tick and the next, then +min(255, 255 * 30 * dt) per command, back to the idle sequence the tick after 255. INFERRED from
 * the rig cells at 10 ms (6 ticks), 40 ms and 50 ms (3 commands each; PR #827 README time law), not from the source. dt = the victim's command msec.
 */
export function flinchHoldTicks(cmdMs: number): number {
  const frames = 2 + Math.ceil(1 / (30 * (cmdMs / 1000)) - 1e-9)
  return (frames - 1) * Math.max(1, Math.round(cmdMs / (1000 / TICK_RATE))) + 1
}

/**
 * The flinch sequence a hit on this group starts (0 = none): head and chest head_flinch (seq 100, measured pose, PR #827), shield 0, every other
 * group gut_flinch (seq 99). The trigger conditions are [R] source read only, no rig row for the trigger conditions
 * (player.cpp 1232-1257). Rig-measured only for the glock (small flinch) on arms; the large flinch (ShouldDoLargeFlinch, 9372: standing victim,
 * rifle/scout/awp/deagle, not legs) is a [U] approximation here: same sequence by group in the source, plus knockback the sim does not tie to the pose.
 * Source (player.cpp): the flinch call at TakeDamage 1232-1257
 * runs BEFORE the armor split (1262-1290) and the health subtraction, so it does not depend on armor absorption or on the health damage
 * (a fully absorbed or zero-health hit still flinches); only the early returns above it skip it (dead, shield hit, friendly fire off,
 * protection). SetAnimation then picks by group (2937-2975). GENERIC (random) never occurs on a bullet hit.
 */
/** Frame of the flinch sequence at command i after the hit command (i = 0): 0 at the hit and the next, then +min(255, 255 * 30 * dt) per command (INFERRED, PR #827 README; nominal step, the rig's is real-time driven). */
export function flinchFrame(i: number, cmdMs: number): number {
  return i <= 1 ? 0 : Math.min(255, (i - 1) * 255 * 30 * (cmdMs / 1000))
}

/** SetAnimation(flinch) on a hit: a different sequence starts (frame 0, hold from now); the same one already running is not restarted (player.cpp:3170). */
/** TEST SEAM [U]: restart rule override for mutant proofs. Default 'sequence' (as shipped); only test files set it, and they reset it. */
export const flinchSwitches: {
  restart: 'sequence' | 'never' | 'always'
  knockback: number
  velMod: number
  /** Mutant: use the feet as the origin for the impulse direction (the pre-fix behaviour). */
  feetOrigin: boolean
} = {
  restart: 'sequence',
  knockback: LARGE_FLINCH_KNOCKBACK,
  velMod: LARGE_FLINCH_VEL_MOD,
  feetOrigin: false,
}
export function startFlinch(
  v: { painSeq: 0 | 99 | 100; painUntilTick: number; cmdMs: number },
  tick: number,
  want: 0 | 99 | 100,
): void {
  if (!want) return
  const running = tick < v.painUntilTick
  const restart =
    flinchSwitches.restart === 'always'
      ? true
      : flinchSwitches.restart === 'never'
        ? !running
        : !(running && v.painSeq === want)
  if (!restart) return
  v.painSeq = want
  v.painUntilTick = tick + flinchHoldTicks(v.cmdMs)
}

/** The reference pev->origin is the hull center: feet + 36 standing, feet + 18 in the duck hull. The impulse direction is victim minus attacker ORIGIN (player.cpp TakeDamageImpulse), so a crouched attacker adds a z term. */
function originOf(feet: Vec3, ducking: boolean): Vec3 {
  if (flinchSwitches.feetOrigin) return feet
  return [feet[0], feet[1], (feet[2] as number) + (ducking ? 18 : 36)]
}

export function painSeqFor(group: string): 0 | 99 | 100 {
  if (group === 'shield') return 0
  return group === 'head' || group === 'chest' ? 100 : 99
}
const HISTORY = LAG_COMP_WINDOW_TICKS // 600 ms at 100 Hz

export class Game {
  tick = 0
  /** Absolute seconds at tick 0 (the rig's timebase for duel replays; 0 elsewhere). Only the float32
   * idle-decay deadline/comparisons read absolute time (judge ruling 2026-12-07). */
  time0 = 0
  readonly players = new Map<number, Player>()
  readonly score: Record<TeamId, number> = { T: 0, CT: 0 }
  phase: RoundPhase = 'freeze'
  /** Set while phase is 'dwell'; null otherwise. */
  roundWinner: RoundWinner | null = null
  dwellUntilTick = 0
  /** Tick until which alive players are frozen (round start). Look and weapon switching still work. */
  freezeUntilTick = 0
  /** Waiting for both teams to have at least one player before the match starts. */
  awaitingStart = true
  /**
   * Test hook (melee-stab-linepath.test.ts): the last melee trace in the source's terms -
   * the LINE and FINAL (post-fallback) fractions over the knife range, the hitgroup, whether the
   * duck-hull fallback produced the hit, and the stab's startsolid case. frac 1.0 = whiff.
   */
  lastMeleeTrace: {
    stab: boolean
    startSolid: boolean
    lineFrac: number
    lineGroup: HitGroup | null
    finalFrac: number
    finalGroup: HitGroup | null
    viaHull: boolean
  } | null = null
  private pickupTaken: boolean[]
  /** Shared PM_PlayStepSound iSkipStep (a function-static in the reference: one counter for the whole server). */
  private wadeSkip = { n: 0 }
  /** mp_flashlight (game.cpp default 0): gates turning the flashlight on. */
  mpFlashlight = false
  /** Dropped weapons on the ground; cleared at every round restart. */
  boxes: WeaponBox[] = []
  private nextBoxId = 1
  private history: Map<number, Vec3>[] = []
  private rng: Rng
  /** Separate stream for the head-flinch roll so victim flinch never shifts the spread draws. */
  private flinchRng: Rng
  /** Separate stream for random appearance slots, so skin draws never shift the combat RNG. */
  private appearanceRng: Rng
  /** Index of each team's last used spawn spot; -1 = none yet (source g_pLastCTSpawn/g_pLastTerroristSpawn). */
  private lastSpawn: Record<TeamId, number> = { T: -1, CT: -1 }

  constructor(
    readonly map: GameMap,
    readonly seed = 1,
  ) {
    this.rng = new Rng(seed)
    this.flinchRng = new Rng(seed ^ 0x5f3759df)
    this.appearanceRng = new Rng(seed ^ 0x0a99ea2e)
    this.pickupTaken = map.pickups.map(() => false)
  }

  addPlayer(id: number, name: string, team: TeamId, bot = false): Player {
    const p: Player = {
      id,
      name,
      team,
      bot,
      move: newPlayerMove([0, 0, 0]),
      gait: newGaitState(),
      painSeq: 0,
      painUntilTick: 0,
      cmdMs: 10,
      aimFrame: newAimFrame(),
      step: newStepState(),
      guns: {},
      slot: 2,
      lastSlot: 0,
      ammoPool: {},
      health: 0,
      armor: 0,
      helmet: false,
      alive: false,
      drownSince: null,
      drownTicks: 0,
      drownDmg: 0,
      drownRestored: 0,
      drownRecover: false,
      drownRecoverLeft: 0,
      tbdPrev: 0,
      kills: 0,
      deaths: 0,
      teamKills: 0,
      input: emptyInput(),
      prevFire: false,
      prevScope: false,
      prevReload: false,
      prevDrop: false,
      prevSuicide: false,
      suicided: false,
      teamChanged: !bot, // every human pick sets m_bTeamChanged (client.cpp:1982); a round restart clears it
      numSpawns: 0,
      joinTried: false,
      // Karim deviation (ledger 1.205): no Choose Appearance menu; every player gets a random slot.
      appearance: 1 + Math.floor(this.appearanceRng.next() * Game.NUM_SKINS),
      nextSuicideTick: 0,
      prevFlashlight: false,
      flashlight: newFlashlight(),
      lastAttackerId: -1,
      lastAttackedTick: -1,
      radar: newRadarState(0),
    }
    this.players.set(id, p)
    return p
  }

  removePlayer(id: number): void {
    this.players.delete(id)
    // Only while a round is undecided: with winstatus set the check returns early and nothing re-runs it later.
    if (this.phase === 'live' || this.phase === 'freeze') this.winCheckEvent = true
    // ClientDisconnected runs CheckWinConditions (multiplay_gamerules.cpp:3686)
  }

  teamCounts(): Record<TeamId, number> {
    const c = { T: 0, CT: 0 }
    for (const p of this.players.values()) c[p.team]++
    return c
  }

  eyePos(p: Player): Vec3 {
    return [p.move.pos[0], p.move.pos[1], p.move.pos[2] + eyeHeight(p.move)]
  }

  /** Is the point dz above the player's feet in water? Same contents probe as checkWater. */
  private wetAt(p: Player, dz: number): boolean {
    const bsp = this.map.bsp
    return (
      bsp.pointContents(bsp.hulls[0] as (typeof bsp.hulls)[number], [
        p.move.pos[0],
        p.move.pos[1],
        p.move.pos[2] + dz,
      ]) === CONTENTS_WATER
    )
  }

  /** Step surface under the player: the world material when the map exposes one, else concrete.
   * dirt passes through for the sandbag emplacements (out_snbag2, rig dirt class #68); wood and
   * computer have no step sound class and read as concrete, matching the reference's default for
   * textures its closed texture-type table does not list. */
  private surfaceUnder(p: Player): StepSurface {
    const hit = this.map.world.surface?.(
      [p.move.pos[0], p.move.pos[1], p.move.pos[2] + 1],
      [0, 0, -1],
      8,
    )
    const m = hit?.material
    return m === 'metal' || m === 'grate' || m === 'tile' || m === 'vent' || m === 'dirt'
      ? m
      : 'concrete'
  }

  gun(p: Player): GunState | undefined {
    return p.guns[p.slot]
  }

  /** Source spawn occupancy radius (MAX_PLAYER_USE_RADIUS, player.h:63). */
  private static SPAWN_BLOCK_RADIUS = 64

  /** Player box half width for the spawn sphere test (movement hull, PLAYER_HALF_XY). */
  private static SPAWN_HALF_XY = 16

  /** Ducked entity box height for the spawn sphere test: the engine's ducked box is
   * mins (-16,-16,-18) / maxs (16,16,32) (client.cpp:5177-5181, util.h:86-87) with the origin
   * dropped 18u by PM_Duck (pm_shared.cpp:2176), so a ducked player on the floor spans floor to
   * floor+50 - NOT the 36 movement hull height. */
  private static SPAWN_DUCK_TOP = 50

  /** Engine FIND_ENTITY_IN_SPHERE semantics (Xash3D sv_game.c pfnFindEntityInSphere, the open
   * reimplementation of the closed engine): distance from the point to the entity's BOX
   * (absmin/absmax, 0 inside), matched strictly below the radius. A standing player is +-16 x/y
   * and 72 tall (50 ducked, SPAWN_DUCK_TOP), so on flat ground a player blocks spots up to
   * 79.99u origin to origin; the arena's 64.0u-adjacent spots are always blocked while occupied
   * (round-1 wedge, live spectate pass 12-04). */
  private static spawnBoxDist(o: Player, s: Vec3): number {
    const dx = Math.max(Math.abs(s[0] - o.move.pos[0]) - Game.SPAWN_HALF_XY, 0)
    const dy = Math.max(Math.abs(s[1] - o.move.pos[1]) - Game.SPAWN_HALF_XY, 0)
    const top = o.move.pos[2] + (o.move.ducked ? Game.SPAWN_DUCK_TOP : HULL_STAND)
    const dz = s[2] < o.move.pos[2] ? o.move.pos[2] - s[2] : Math.max(0, s[2] - top)
    return Math.hypot(dx, dy, dz)
  }

  /**
   * `keepKit`: a round-start survivor keeps the armor and helmet it carries
   * (CBasePlayer::Spawn resets armor only when !m_bNotKilled, player.cpp:5806). Everyone else gets the spawn kevlar.
   */
  spawn(p: Player, ev: GameEvent[] = [], keepKit = false): void {
    p.flashlight = newFlashlight() // CBasePlayer::Spawn: battery 99, light off
    p.suicided = false
    p.numSpawns++
    p.joinTried = true
    p.radar = newRadarState(this.tick) // row 1.92: next = time, lastOrigin = 0
    // Row 1.218 (judge 1.207/#556 ruling): the validity and telefrag checks read the same
    // airborne spawn point the player is placed at (entity origin + 1, spawnAir), NOT the
    // floor-dropped point; the dropped list only feeds nav seeds.
    const list = this.map.spawnAir[p.team]
    const n = list.length
    // Source SelectSpawnSpot (player.cpp): cycle FORWARD in entity order from the team's last
    // spot, skipping any spot with a living player within 64u (IsSpawnPointValid, living-only).
    // "Within 64u" is the engine sphere test: spot-to-player-BOX distance, strictly < 64.
    // A full circle TELEFRAGS (stock default: game.cpp:138 mp_kill_filled_spawn = "1",
    // the add-on flag compiled in; player.cpp:5602-5622): every living player within 64u of the
    // first candidate takes world damage (200 DMG_GENERIC, no attacker) and the spawner takes
    // the spot.
    const start = (this.lastSpawn[p.team] + 1) % n
    let ix = start
    let free = false
    for (let k = 0; k < n; k++) {
      const cand = (start + k) % n
      const s = list[cand] as Vec3
      let blocked = false
      for (const o of this.players.values()) {
        if (!o.alive || o.id === p.id) continue
        if (Game.spawnBoxDist(o, s) < Game.SPAWN_BLOCK_RADIUS) {
          blocked = true
          break
        }
      }
      if (!blocked) {
        ix = cand
        free = true
        break
      }
    }
    if (!free) {
      const s = list[start] as Vec3
      for (const o of this.players.values()) {
        if (!o.alive || o.id === p.id) continue
        if (Game.spawnBoxDist(o, s) < Game.SPAWN_BLOCK_RADIUS) {
          o.health = 0
          o.alive = false
          o.deaths++
          // world kill, no attacker: victim frags unchanged (PlayerKilled world branch) [R]
          this.dropWeapon(o)
          ev.push({ t: 'kill', killer: o.id, victim: o.id, weapon: 'telefrag', headshot: false })
        }
      }
    }
    this.lastSpawn[p.team] = ix
    // The player is placed at the spawn entity origin + 1 (hull centre) and FALLS to the floor, not on it (player.cpp:6231).
    const best = this.map.spawnAir[p.team][ix] as Vec3
    const yaw = this.map.spawnYaw[p.team][ix] as number // the spawn entity's angles (row 1.123)
    p.move = newPlayerMove(best, yaw)
    p.move.yaw = yaw
    p.aimFrame = newAimFrame()
    p.gait = newGaitState() // Spawn resets gaitYaw 0, prev origin (0,0,0) (player.cpp:5795-5798)
    p.step = newStepState() // a fresh pmove: the step timer does not carry across spawns/rounds
    p.drownSince = null
    p.drownTicks = 0
    // player.cpp:5903-5906: spawn clears both drown counters, the recover bit and its counter (m_tbdPrev survives).
    p.drownDmg = 0
    p.drownRestored = 0
    p.drownRecover = false
    p.drownRecoverLeft = 0
    p.health = MAX_HEALTH
    if (!keepKit) {
      // [U] No buy phase here, so every default loadout carries Kevlar (armor 100) and no helmet. The reference
      // gives no armor at spawn (row 1.36 note); this is a deliberate deviation (docs/fidelity/round-flow.md).
      p.armor = SPAWN_ARMOR
      p.helmet = false
      // A fresh spawn starts with only the default loadout ammo; survivors keep their pool (m_rgAmmo persists).
      p.ammoPool = {}
    }
    p.alive = true
    // Default loadout (melee + team sidearm, spare mags per DEFAULT_SPARE_MAGS). [R] source-derived.
    const side = newGun(p.team === 'T' ? 'glock18' : 'usp')
    side.reserve = DEFAULT_SPARE_MAGS * side.ammo
    p.guns = { 3: newGun('knife'), 2: side }
    p.slot = 2
    p.lastSlot = 0 // Spawn clears m_pLastItem (player.cpp:6026), survivors included
    deployGun(side, this.tick)
    p.input = { ...emptyInput(), cmd: { ...emptyInput().cmd, yaw } }
  }

  /**
   * New round: every player teleports to a team spawn (VERIFIED, survivors too) and goes into freeze.
   * Survivors keep their weapons with the current clip (VERIFIED for the held M4A1 clip); the rest of
   * their inventory is INTERPRETATION (source: CBasePlayer::Spawn keeps armor when m_bNotKilled, player.cpp:5806). Dead players
   * and new joiners get the default loadout. Reserve carry-over: see carriedReserve (UNVERIFIED).
   */
  /** Called at the top of every round start, before players spawn (the room hangs autobalance here). */
  beforeRound?: () => void

  startRound(): GameEvent[] {
    this.beforeRound?.()
    const kept = new Map<number, Pick<Player, 'guns' | 'slot'>>()
    for (const p of this.players.values())
      if (p.alive) kept.set(p.id, { guns: p.guns, slot: p.slot })
    for (const p of this.players.values()) {
      p.alive = false
      p.teamChanged = false // RestartRound: m_bTeamChanged = false (multiplay_gamerules.cpp:1998)
      p.numSpawns = 0 // RestartRound: m_iNumSpawns = 0 (multiplay_gamerules.cpp:1997)
    }
    const ev: GameEvent[] = []
    for (const p of this.players.values()) {
      this.spawn(p, ev, kept.has(p.id))
      const k = kept.get(p.id)
      if (k) {
        p.guns = {}
        for (const slot of [1, 2, 3] as const) {
          const old = k.guns[slot]
          if (!old) continue
          const g = newGun(old.weaponId) // fresh timers: reload, scope and recoil do not carry
          g.ammo = old.ammo
          g.reserve = carriedReserve(old)
          g.silenced = old.silenced
          g.kickDir = old.kickDir // m_iDirection lives on the weapon entity, which survives the round restart
          g.burstMode = old.burstMode // an HOLSTERED Glock keeps its mode until its next deploy clears it; a pending burst never carries
          p.guns[slot] = g
        }
        p.slot = k.slot
        const held = p.guns[p.slot]
        if (held) deployGun(held, this.tick) // the round restart redeploys the held weapon (clears a Glock's burst mode)
      }
      ev.push({ t: 'spawn', id: p.id })
    }
    this.phase = 'freeze'
    this.roundWinner = null
    this.freezeUntilTick = this.tick + Math.round(FREEZE_SECONDS * TICK_RATE)
    this.pickupTaken.fill(false) // [R] ground pickups return each round
    this.boxes = [] // every weapon box is removed at every round restart
    this.history = []
    return ev
  }

  /**
   * Every death runs the win check at once, in processing order (row 1.167 [R]: CBasePlayer::Killed
   * player.cpp:2237 calls CheckWinConditions at :2571, after deadflag = DEAD_DYING :2414; the PlayerKilled call at
   * multiplay_gamerules.cpp:4185 runs before deadflag is set and is a no-op for that death).
   * The first team emptied loses; once decided the phase leaves 'live', so the round is decided once
   * (the :897 / :888 guard). Same-tick order across players is the sim's player step order (join order, ascending id).
   */
  private onDeath(ev: GameEvent[]): void {
    // No freeze gate: Killed runs CheckWinConditions in any phase (a freeze-time suicide can decide the round).
    if (this.phase === 'live' || this.phase === 'freeze') this.checkElimination(ev, true)
  }

  /** A CheckWinConditions-triggering event (a disconnect) happened since the last tick-end check. */
  private winCheckEvent = false

  /** Elimination is the only win path (VERIFIED: time expiry is inert on this map). Row 1.167 [R]
   * (multiplay_gamerules.cpp:1396-1440 TeamExterminationCheck, evaluated per death by onDeath): T
   * emptied with a CT alive -> CT wins; CT emptied -> T wins. Because each death is checked as it
   * happens, the FIRST team emptied loses; a mutual wipe is not a T win by rule. The source's draw
   * branch fires only when a team has NO members (inert: the early return covers exactly that). The
   * tick-end call in step() only resolves out-of-band changes (a player leaving), as the source's
   * CheckWinConditions does on disconnect; on final counts the CT-wiped branch needs no living T.
   */
  private checkElimination(ev: GameEvent[], event = false): void {
    const total = this.teamCounts()
    const alive = { T: 0, CT: 0 }
    for (const p of this.players.values()) if (p.alive) alive[p.team]++
    // TeamExterminationCheck gate (multiplay_gamerules.cpp:1398): both teams need a member. The source also
    // required a spawnable (non-menu) member; with the menu retired every member is spawnable.
    if (!total.T || !total.CT) {
      // TeamExterminationCheck else branch (multiplay_gamerules.cpp:1431-1434): a team has no members and
      // nobody is alive -> ROUND_END_DRAW, no score (Round_Draw :1388). Only on a CheckWinConditions
      // event (a death or a disconnect), so an empty room does not draw every tick.
      if (!event || alive.T || alive.CT) return
      this.phase = 'dwell'
      this.roundWinner = 'draw'
      this.dwellUntilTick = this.tick + Math.round(ROUND_END_DWELL_SECONDS * TICK_RATE)
      ev.push({ t: 'roundEnd', winner: 'draw' })
      return
    }
    if (alive.T && alive.CT) return
    const winner: RoundWinner = !alive.T && alive.CT ? 'CT' : 'T'
    this.score[winner]++
    this.phase = 'dwell'
    this.roundWinner = winner
    this.dwellUntilTick = this.tick + Math.round(ROUND_END_DWELL_SECONDS * TICK_RATE)
    ev.push({ t: 'roundEnd', winner })
  }

  private weaponSpeed(p: Player): number {
    const g = this.gun(p)
    return g ? weapon(g.weaponId).speed : 250
  }

  private zoomSpeed(p: Player): number {
    const g = this.gun(p)
    return (g && weapon(g.weaponId).zoomSpeed) || DEFAULT_ZOOM_SPEED
  }

  private bodies(atTick: number, fromSnapshot = false): Body[] {
    // Room snapshots label each position with the tick that just finished. History is
    // recorded before a step, so the start of N+1 is the position sent as N.
    // An unrewound shot still uses this step's starting position.
    const age = this.tick - atTick
    const snap = this.history[Math.max(0, age - (fromSnapshot ? 1 : 0))]
    const out: Body[] = []
    for (const p of this.players.values()) {
      const rewound = snap?.get(p.id)
      out.push({
        id: p.id,
        pos: rewound ?? p.move.pos,
        ducked: p.move.ducked,
        yaw: p.move.yaw, // [U] current facing, not rewound with the position history
        // Victim hitbox pose = the wielded weapon's ref_aim class (m_szAnimExtention, #437 doc).
        pose: AIM_POSE_BY_WEAPON[p.guns[p.slot]?.weaponId ?? ''] ?? DEFAULT_POSE,
        // Live pose inputs (gaitYaw state, aim blends). gaitsequence per SetAnimation's tail (gait.ts gaitSequence).
        gait: {
          b0: p.gait.yawBlendF, // m_flYaw, untruncated (the studio blend reads it, not the pev byte)
          b1: p.gait.blend1,
          yaw: p.gait.yaw,
          anglesX: -p.move.pitch / 3,
          seq: p.gait.gaitseq, // the held pev->gaitsequence (dispatchGaitSeq); not a live recompute
        },
        aimFrame: p.aimFrame.frame,
        painSeq: this.tick < p.painUntilTick && p.painSeq ? p.painSeq : undefined,
        health: p.health,
        armor: p.armor,
        helmet: p.helmet,
        alive: p.alive,
      })
    }
    return out
  }

  /**
   * Row 1.133/1.134: every OTHER living player is a solid box in this player's movement traces, at
   * the position they hold now (players step in map order, so later players see earlier ones moved).
   * Teammates and enemies alike; dead players and spectators are not solid ([R] corpse unmeasured).
   */
  private bodiesFor(p: Player): PlayerBox[] {
    const out: PlayerBox[] = []
    for (const o of this.players.values())
      if (o.alive && o.id !== p.id) out.push({ id: o.id, pos: o.move.pos, ducked: o.move.ducked })
    return out
  }

  /**
   * CHalfLifeMultiplay::FPlayerCanRespawn for a player entering the game (multiplay_gamerules.cpp:3862-3915, [R]).
   * Asked once per entry (joinTried). Refused after a spawn this round, or past mp_roundrespawn_time (20 s from
   * the END OF FREEZE, strict >: OnRoundFreezeEnd re-stamps m_fRoundStartTime, multiplay_gamerules.cpp:2820) while both teams have players. The Choose-Appearance menu clause does not apply.
   */
  private canJoinSpawn(p: Player): boolean {
    if (p.joinTried || p.numSpawns > 0) return false
    const c = this.teamCounts()
    if (c.T > 0 && c.CT > 0 && this.tick - this.freezeUntilTick > ROUND_RESPAWN_TICKS) return false
    return true
  }

  /** Events raised between ticks (a team switch death); flushed into the next step's events. */
  private pendingEv: GameEvent[] = []

  /**
   * chooseteam for a seated player (HandleMenu_ChooseTeam, client.cpp:2084-2174; judge ruling 12-05, source-verified):
   * a player who never spawned just moves. A DEAD player who already changed this round is denied (m_bTeamChanged).
   * A LIVING player is Kill()ed first (deaths +1, frags -1, no refund, the gun drops, the win check runs with the
   * OLD team), then the team moves at once. A switcher sits out the round (suicided gates the freeze respawn).
   * Returns false when denied.
   */
  /** m_bTeamChanged denial (client.cpp:2084-2090, prints #Only_1_Team_Change): only a DEAD player who already changed. */
  teamChangeDenied(p: Player): boolean {
    return !p.alive && p.teamChanged && (p.numSpawns > 0 || p.joinTried)
  }

  /** CS_NUM_SKIN (client.cpp:1658): four appearances per team in 1.6. */
  static readonly NUM_SKINS = 4

  switchTeam(id: number, team: TeamId): boolean {
    const p = this.players.get(id)
    if (!p) return false
    // Karim deviation (judge addendum): the stock own-team pick ran the whole path, including the Kill() of a
    // living player, "so they can just change their model" (client.cpp:2063, issue #338). With the appearance
    // menu retired there is no model to change, so an own-team pick is a harmless no-op - no kill, no denial,
    // no flags. Cross-team picks keep the ruled path below.
    if (p.team === team) return true
    if (this.teamChangeDenied(p)) return false
    if (!p.alive && p.numSpawns === 0 && !p.joinTried) {
      p.team = team // still waiting for the first step: nothing has been refused yet
      return true
    }
    if (p.alive) {
      p.health = 0
      p.alive = false
      p.deaths++
      p.kills--
      this.dropWeapon(p)
      this.pendingEv.push({
        t: 'kill',
        killer: p.id,
        victim: p.id,
        weapon: 'suicide',
        headshot: false,
      })
      this.onDeath(this.pendingEv)
    }
    p.suicided = true
    p.teamChanged = true
    p.team = team
    return true
  }

  /** Advance one tick. Returns events produced. */
  step(): GameEvent[] {
    const ev: GameEvent[] = this.pendingEv.splice(0)
    if (this.awaitingStart) return ev
    this.tick++

    // Record history first so rewinds see the start-of-tick state.
    const snap = new Map<number, Vec3>()
    for (const p of this.players.values()) if (p.alive) snap.set(p.id, [...p.move.pos] as Vec3)
    this.history.unshift(snap)
    if (this.history.length > HISTORY + 1) this.history.pop()

    for (const p of this.players.values()) {
      this.suicideCommand(p, ev)
      if (!p.alive) {
        // No mid-round respawn. Only a player who joins or switches team during freeze enters now;
        // everyone else waits for the next round (spectating on the client).
        if (this.phase === 'freeze' && !p.suicided) {
          this.spawn(p, ev)
          ev.push({ t: 'spawn', id: p.id })
        } else if (this.canJoinSpawn(p)) {
          // GetIntoGame -> FPlayerCanRespawn (row 1.187): a joiner inside the 20 s window spawns at once.
          this.spawn(p, ev)
          ev.push({ t: 'spawn', id: p.id })
        }
        p.joinTried = true
        continue
      }
      const inp = p.input
      const frozen = this.tick < this.freezeUntilTick
      if (inp.slot >= 1 && inp.slot <= 3 && p.guns[inp.slot as 1 | 2 | 3] && p.slot !== inp.slot) {
        this.switchSlot(p, inp.slot as 1 | 2 | 3)
      }
      if (inp.lastinv) this.selectLast(p)
      // Drop (row 1.120): like weapon switching it works during freeze - the reference's
      // DropPlayerItem has no freeze gate. Edge-tracked here (not at the bottom of the loop) so a
      // held key during freeze cannot re-fire every tick.
      if (inp.drop && !p.prevDrop) this.dropActive(p, ev)
      p.prevDrop = !!inp.drop
      // Flashlight (row 1.129): impulse 100 toggles; the battery update (UpdateClientData in the reference) runs every frame for living players, frozen or not; dead players are skipped.
      if (inp.flashlight && !p.prevFlashlight) {
        if (p.flashlight.on) turnOffFlashlight(p.flashlight, this.tick)
        else turnOnFlashlight(p.flashlight, this.tick, this.mpFlashlight)
      }
      p.prevFlashlight = !!inp.flashlight
      updateFlashlight(p.flashlight, this.tick)
      if (frozen) {
        // Freeze: aim and weapon switching work; firing, reloading and zoom do not. Duck and
        // jump DO work at the stock cvar defaults (mp_freezetime_duck/jump = 1; pm_shared.cpp
        // :2124/:2695 gate on IsFreezePeriod + the cvar, not FL_FROZEN) while walking is
        // blocked. Source sets maxspeed 1 during freeze (ResetMaxSpeed, player.cpp:8116-8118)
        // and m_bCanShoot=false (multiplay_gamerules.cpp:3752), no FL_FROZEN; the replica pins
        // maxspeed 0 (rig measured 0.0 on fake clients) - divergence flagged for the harness
        // (ledger 1.45). The step timer still counts down (PM_ReduceTimers runs frozen or not).
        if (!inp.hold) {
          stepPlayer(
            this.map.bsp,
            p.move,
            { ...inp.cmd, attack: inp.fire },
            0,
            inp.dt,
            this.bodiesFor(p),
          )
          this.applyJumpGait(p)
        }
        stepCountdown(p.step, inp.dt === undefined ? 1000 / TICK_RATE : inp.dt * 1000)
        // CWeaponBox::Touch has no freeze gate (weapons.cpp:2012-2036): a frozen player standing on a resting box takes it.
        this.touchBoxes(p, ev)
        continue
      }
      const g = this.gun(p)
      const wasDucking = p.move.ducking
      if (!inp.hold) {
        stepPlayer(
          this.map.bsp,
          p.move,
          { ...inp.cmd, attack: inp.fire },
          g?.scoped ? Math.min(this.weaponSpeed(p), this.zoomSpeed(p)) : this.weaponSpeed(p),
          inp.dt,
          this.bodiesFor(p),
        )
        this.applyJumpGait(p)
      }
      // A hold tick runs no movement step: a landing flagged by the previous step must not apply twice.
      // The hit-slowdown modifier also skips its PreThink recovery on a hold tick (it lives in
      // stepPlayer); whether the reference recovers on held ticks is unverified.
      if (!inp.hold && wasDucking && !p.move.ducking) unduckDrain(p.step)
      if (!inp.hold && p.move.landed > 0) {
        // PM_CheckFalling: the landing scrape plays during the move, even on a fatal landing (the
        // damage that kills lands after) and even with a live walk-step timer; it resets the walk
        // timer to 300, so the walk-step block below stays quiet this tick.
        const scrape = landingVolume(p.move.landed, p.move.waterLevel >= 1)
        if (p.alive && scrape !== null) {
          ev.push({
            t: 'step',
            id: p.id,
            volume: scrape,
            surface: p.move.waterLevel >= 1 ? 'slosh' : this.surfaceUnder(p),
          })
          p.step.timer = 300
        }
        this.land(p, p.move.landed, ev)
      }
      // PM_Jump (pm_shared.cpp:2747-2751): a ground jump at |velocity| >= 150 plays a step at volume 1.0 for the
      // ground texture. It calls PM_PlayStepSound directly, so the walk timer is neither gated nor reset.
      if (!inp.hold && p.alive && (p.move.jumpSpeed ?? 0) >= 150)
        ev.push({ t: 'step', id: p.id, volume: 1.0, surface: this.surfaceUnder(p) })
      // A landing death still fires this tick: the source runs ItemPostFrame (fire) BEFORE the fall damage in
      // PostThink (player.cpp:5387 then :5394+); the replica applies landing damage earlier in the step.
      const diedByLanding = !p.alive
      // Hold ticks run no movement step, so the water level is the previous tick's: do not let
      // the drown timer act on that stale reading (frozen round starts are dry, but a held tick
      // mid-swim must not start or advance the window early).
      if (!inp.hold && p.alive) this.drown(p, ev)
      // CheckTimeBasedDamage follows WaterMove in PreThink (player.cpp:4772, :4833): the give-back pulse
      // runs on the same tick, so the first pulse lands on the surfacing tick itself.
      if (!inp.hold && p.alive) this.drownRecover(p)
      // A player killed by this tick's landing plays no step.
      if (!inp.hold && p.alive) {
        p.cmdMs = inp.dt === undefined ? 1000 / TICK_RATE : inp.dt * 1000
        // Footsteps (row 1.51): knee point at 0.2 x the active hull's height above the feet,
        // matching the reference's origin-centre - 0.3 x hull (the active hull is usehull, which follows the settled FL_DUCKING flag `ducked`,
        // not the key-press transition `ducking`; row 1.325, pm_shared.cpp:480-491, :1563-1583 [R]); feet wet reads from the swim water level. The knee and
        // surface probes run only when a step can play.
        const hull = this.map.bsp.hulls[p.move.ducked ? 3 : 1] as Hull
        const kneeDz = 0.2 * (hull.maxs[2] - hull.mins[2])
        const st = stepTick(p.step, {
          // PM_ReduceTimers drains by the command's msec: a bot's 40 ms command drains 40 ms, a hold frame none (bot.ts sets dt 0 there).
          dtMs: inp.dt === undefined ? 1000 / TICK_RATE : inp.dt * 1000,
          speed: Math.hypot(p.move.vel[0], p.move.vel[1], p.move.vel[2]),
          onGround: p.move.onGround,
          onLadder: false, // no ladder volumes on arena; the ladder rule is unit-tested only
          ducked: p.move.ducked,
          duckTime: p.move.duckTime,
          kneeWater: () => this.wetAt(p, kneeDz),
          feetWater: p.move.waterLevel >= 1,
          frozen: false, // frozen players never reach here (the freeze branch continues)
          surface: () => this.surfaceUnder(p),
        })
        if (st && (!st.wade || wadeAudible(this.wadeSkip)))
          ev.push({
            t: 'step',
            id: p.id,
            volume: Math.round(st.volume * 1000) / 1000,
            surface: st.surface,
          })
      }
      // PostThink is skipped for a player dead BEFORE it runs (player.cpp:5366 `if (!IsAlive()) goto pt_end`):
      // a drown death (PreThink, :4772) or an earlier-tick death. A landing death still fires (see above).
      if (g && (p.alive || diedByLanding)) {
        tickGun(g, this.tick, this.time0 + this.tick * DT, inp.fire || inp.scope)
        // After the decay step, so the landing tick reads the full punch (rig: exactly fv x 0.013).
        if (!inp.hold && p.move.landed > 0) landingPunch(g, p.move.landed)
        if (inp.reload && !p.prevReload) startReload(g, this.tick)
        // Level-triggered (judge 12-10 re-scope): the engine's secondary branch re-checks the HELD
        // pev->button every frame; the internal nextSecondaryTick gate provides cadence. Engine-true
        // consequence, pinned in glock-burst.test.ts: a held IN_ATTACK2 fires the toggle at the
        // reload-completion frame (the caller gate opens) and re-toggles at the 0.3 s cooldown. The
        // knife path below keeps its press impulse (row 1.166, untouched).
        if (inp.scope) secondaryAttack(g, this.tick)
        const speed2d = Math.hypot(p.move.vel[0], p.move.vel[1])
        const w = weapon(g.weaponId)
        if (w.cls === 'knife') {
          // Row 1.166 [R] (wpn_knife.cpp): the secondary branch comes first, as in ItemPostFrame; attack2 is a
          // press impulse here (the reference auto-re-stabs on hold), a swing auto-re-fires while held.
          if (inp.scope && !p.prevScope && this.tick >= g.nextSecondaryTick) this.melee(p, ev, true)
          else if (inp.fire && this.tick >= g.nextFireTick) this.melee(p, ev, false)
        } else {
          const fireIn = {
            tick: this.tick,
            time: this.time0 + this.tick * DT,
            speed2d,
            onGround: p.move.onGround,
            ducked: p.move.ducked,
            yaw: inp.cmd.yaw,
            pitch: inp.cmd.pitch,
            trigger: inp.fire,
            triggerEdge: inp.fire && (!p.prevFire || (inp.firePresses ?? 0) > 0),
            seed: inp.cmd.seed ?? 0,
            rng: this.rng,
          }
          const follow = tryBurstFollowUp(g, fireIn)
          if (follow) this.resolveShot(p, follow, ev, true)
          const rays = follow ? null : tryFire(g, fireIn)
          if (rays) this.resolveShot(p, rays, ev)
          if (g.dryClickTick === this.tick) ev.push({ t: 'dry', id: p.id })
          autoReload(g, this.tick, inp.fire)
          if (!inp.fire) shotgunIdle(g, this.tick)
        }
        // Row 1.193 [R]: the quiet events bots hear (reload start, zoom toggle).
        if (g.reloadStartTick === this.tick) ev.push({ t: 'reload', id: p.id })
        if (g.zoomEventTick === this.tick) ev.push({ t: 'zoom', id: p.id })
      }
      // Not updated while frozen (the freeze branch `continue`s above): a button held through the
      // freeze reads as a fresh press on the first live tick. Matches a held key at unfreeze. INTERPRETATION.
      p.prevFire = inp.fire
      p.prevScope = inp.scope
      p.prevReload = inp.reload
      this.touchPickups(p, ev)
      this.touchBoxes(p, ev)
    }

    // Row 1.92: the radar block runs for every living player, frozen or not.
    for (const p of this.players.values()) {
      if (!p.alive) continue
      const pos = radarStep(p.radar, this.tick, p.move.pos)
      if (pos) ev.push({ t: 'radar', id: p.id, team: p.team, pos })
    }

    // StudioProcessGait runs at the end of PostThink for every living player (player.cpp:5520).
    for (const p of this.players.values())
      if (p.alive) {
        stepGait(p.gait, p.move.pos, p.move.yaw, p.move.pitch, DT, p.move.onGround)
        // The SetAnimation dispatch gate (player.cpp:5457-5464): pev->gaitsequence changes only here.
        dispatchGaitSeq(p.gait, p.move.vel, p.move.onGround, p.move.ducked)
        // The xy-zero PLAYER_IDLE dispatch (player.cpp:5463-5465): with the flinch having dropped the
        // HOP/LEAP guard, the ACT_WALK tail rewrites the gait. An UNFLINCHED airborne victim keeps
        // the latch (the guard holds), so only the flinch-exposed latch clears here [R].
        if (!p.move.onGround && p.gait.airFlinch && p.move.vel[0] === 0 && p.move.vel[1] === 0) {
          p.gait.airLatch = false
          p.gait.airFlinch = false
        }
        // StudioFrameAdvance: the animated knife/elite aim frame (pev->frame), reset when the aim class changes.
        stepAimFrame(
          p.aimFrame,
          AIM_POSE_BY_WEAPON[p.guns[p.slot]?.weaponId ?? ''] ?? DEFAULT_POSE,
          this.tick * DT,
        )
      }

    this.stepBoxes()
    if (this.phase === 'live' || this.phase === 'freeze') {
      this.checkElimination(ev, this.winCheckEvent)
      this.winCheckEvent = false
      if (this.phase === 'freeze' && this.tick >= this.freezeUntilTick) this.phase = 'live'
    } else if (this.phase === 'dwell' && this.tick >= this.dwellUntilTick)
      ev.push(...this.startRound())
    return ev
  }

  /**
   * SetAnimation(PLAYER_JUMP) runs in the victim's own frame (player.cpp:4527 area). The reference
   * processes each entity's whole frame in entity order, the shooter before the victim (measured:
   * the at-fire print reads the victim's end-of-previous-frame state, and the s1-l3 clip/pose
   * sequence only fits ent1 firing before ent2 moves within the frame). A flinch the shooter's hit
   * started earlier in the SAME frame is therefore wiped by the victim's jump later in that frame:
   * the jump case sets m_Activity = ACT_HOP over any activity, a running flinch included
   * (player.cpp:2691-2695), and the SetAnimation tail resets the sequence (player.cpp:3171-3177).
   * A hit on a LATER frame starts its flinch after the latch exists and kills it (the flinch case
   * overwrites m_Activity, player.cpp:1232-1241/1256, dropping the HOP/LEAP guard at :2764-2776).
   * The sim's fused per-player loop shares this order, so no guard is needed here.
   */
  private applyJumpGait(p: Player): void {
    if (!p.move.jumpedThisStep) return
    p.painSeq = 0
    p.painUntilTick = 0
    p.gait.airLatch = true
    p.gait.airFlinch = false
    p.gait.gaitseq = 6 // GAITSEQ.jump: the PLAYER_JUMP dispatch writes HOP (player.cpp:2820-2822)
  }

  private resolveShot(p: Player, rays: Vec3[], ev: GameEvent[], burstFollowUp = false): void {
    const g = this.gun(p) as GunState
    const w = weapon(g.weaponId)
    const from = this.eyePos(p)
    // The claimed viewTick is client-supplied: the room caps it from a server-measured RTT (maxRewindTicks).
    const cap = Math.min(HISTORY, p.maxRewindTicks ?? HISTORY)
    const viewTick = Math.max(this.tick - cap, Math.min(this.tick, p.input.viewTick || this.tick))
    const bodies = this.bodies(viewTick, p.input.viewTickFromSnapshot)
    const ends: Vec3[] = []
    const ammo = w.fire ? AMMO[w.fire.bullet] : undefined
    const pen: PenSpec | undefined =
      w.fire && ammo ? { count: w.fire.penetration, ...ammo } : undefined
    const worldHits: { at: Vec3; dir: Vec3 }[] = []
    // Row 1.88, rig-VERIFIED (builder FF-off two-target ladder 12-03, binary wins over the source
    // read): an FF-off teammate BLOCKS the bullet harmlessly - the trace stops at him (no damage,
    // no pass count, no post-teammate segments). Enemy bodies still pass with count left (1.119).
    const blockIds = new Set<number>()
    for (const o of this.players.values()) {
      if (o.alive && o.id !== p.id && o.team === p.team) blockIds.add(o.id)
    }
    for (let ri = 0; ri < rays.length; ri++) {
      const d = rays[ri] as Vec3
      const { hits, terminal } = traceShotMulti(
        this.map.world,
        from,
        d,
        bodies,
        p.id,
        w.fire?.range,
        pen,
        blockIds,
      )
      const end: Vec3 = [
        from[0] + d[0] * terminal.dist,
        from[1] + d[1] * terminal.dist,
        from[2] + d[2] * terminal.dist,
      ]
      ends.push(end)
      if (terminal.kind === 'world') worldHits.push({ at: end, dir: d })
      if (!hits.length) continue
      // Range falloff uses the distance to the hit point: FireBullets3 `flCurrentDistance = tr.flFraction * flDistance` (cbase.cpp:1431-1432),
      // measured from the gun position along the ray, not origin to origin. The old origin-to-origin basis sat exactly on a floor edge at the
      // 570 u duel range (25 * 0.75^(d/500) crosses 18 at 570.95) and read 18 where the rig reads 17 on some hits (10 ms glock fixture).
      // The trace runs along the UNnormalized shot vector, so the distance is the traveled length over that vector's length (rig DUZHITF:
      // hypot(end - src) / dist = 1.000162 / 1.00045 / 1.000316 on the three logged hits, = |forward + spread terms|). Burst follow-ups: base 25,
      // range mod 0.9 (FireRemaining). The chain applies the falloff per hit from each hit's own segment (row 1.119 chain rule).
      const rawLen = g.rayRawLen[ri] ?? 1
      const base =
        burstFollowUp && w.burst
          ? (w.burst.followUpDamage ?? BURST_FOLLOWUP_DAMAGE) // famas: 30 (FireRemaining)
          : w.burst && g.burstMode && w.burst.round1Damage !== undefined
            ? w.burst.round1Damage // famas burst round 1: FAMAS_DAMAGE_BURST 34 (weapons.h)
            : currentDamage(w, g)
      const mod =
        burstFollowUp && w.burst
          ? (w.burst.followUpRangeMod ?? BURST_FOLLOWUP_RANGEMOD) // famas: 0.96
          : currentRangeMod(w, g)
      const dmgs = chainBaseDamages(
        base,
        mod,
        // Buckshot measures the eye-to-hit distance (source: tr.flFraction x range), not origin-to-origin.
        hits.map((h) => ({ ...h, od: h.dist / rawLen })),
        w.fire?.bullet === 'buckshot' ? w.fire.range : undefined,
      )
      for (let k = 0; k < hits.length; k++) {
        const hit = hits[k] as (typeof hits)[number]
        const victim = this.players.get(hit.target as number)
        if (!victim?.alive || victim.team === p.team || !hit.group) continue
        // The chain base is pre-computed per hit (walls + player passes + falloff); rangeMod 1
        // here means computeDamage applies only the hit-group multiplier and armor.
        const r = computeDamage(w, hit.group, 0, victim, dmgs[k] as number, 1)
        // The knockback reads the victim where the hit was resolved (the rewound body).
        const vp = bodies.find((b) => b.id === victim.id)?.pos ?? victim.move.pos
        // Kevlar and helmet state is read BEFORE this shot's armor loss (the pool-zeroing shot does not flinch).
        const flinch = victimFlinch(hit.group, r.flinchDamage, victim, () =>
          this.flinchRng.range(-1, 1),
        )
        this.damage(p, victim, r.health, r.armorLoss, hit.group, w.id, ev)
        // gut_flinch (seq 99) for every group but head and chest (those play head_flinch, seq not in the data yet); the sequence the trace sees from the next tick.
        if (victim.alive) {
          const want = painSeqFor(hit.group)
          startFlinch(victim, this.tick, want)
          // TakeDamage calls SetAnimation(PLAYER_FLINCH/LARGE_FLINCH) on every player-attacker hit
          // (player.cpp:1232-1241, 1256): the flinch case overwrites m_Activity with ACT_FLINCH, so the
          // HOP/LEAP guard (player.cpp:2721-2729) no longer protects the jump gait and the ACT_WALK
          // tail (player.cpp:2929-2934) rewrites gaitsequence by speed at the victim's next PostThink
          // dispatch. PostThink dispatches SetAnimation only at xy zero (PLAYER_IDLE) or grounded+xy
          // (PLAYER_WALK) (player.cpp:5455-5466), so the latch clears at the flinch only when xy speed
          // is 0 or the victim is grounded; an AIRBORNE victim with xy velocity gets no dispatch and
          // the hop gait survives the flinch [R] (judge 12-09 lane order, item 2).
          if (want) {
            const xyMoving = victim.move.vel[0] !== 0 || victim.move.vel[1] !== 0
            if (!xyMoving || victim.move.onGround) victim.gait.airLatch = false
            else victim.gait.airFlinch = true
          }
        }
        // Hit slowdown (row 1.130): the small branch starts ground-velocity recovery from 0.5
        // with no knockback; the large branch (shouldDoLargeFlinch, no roll) knocks the victim
        // 170 u/s away from the attacker and starts recovery at 0.65, but only under 300 u/s
        // full-velocity length. The large-flinch animation plays regardless of the speed gate;
        // the impulse does not. The knockback reads the victim where the hit was resolved (the
        // rewound body), like the range falloff above.
        if (shouldDoLargeFlinch(victim.move.ducked, hit.group, w.id)) {
          const spd = Math.hypot(victim.move.vel[0], victim.move.vel[1], victim.move.vel[2])
          if (spd < LARGE_FLINCH_SPEED_GATE)
            takeDamageImpulse(
              originOf(p.move.pos, p.move.ducking),
              originOf(vp, victim.move.ducking),
              victim.move,
              flinchSwitches.knockback,
              flinchSwitches.velMod,
            )
        } else {
          takeDamageImpulse(p.move.pos, vp, victim.move, 0, SMALL_HIT_VEL_MOD)
        }
        const vg = this.gun(victim)
        if (flinch && victim.alive && vg) {
          // Assigned, not added (reference: punchangle.x, and .z for the head). Reference punch.x < 0 is up; sim punchPitch > 0 is up.
          vg.punchPitch = -flinch.x
          if (flinch.z !== undefined) vg.punchRoll = flinch.z
        }
      }
    }
    ev.push({ t: 'shot', id: p.id, from, dirs: rays, ends, worldHits, silenced: g.silenced })
  }

  /**
   * Landing at p.move.landed u/s: fall damage (issue #21, VERIFIED). Self-inflicted: no attacker, no kill credit,
   * and armor does not absorb it (DMG_FALL bypasses armor, [R] source). Landing only counts for a living player.
   */
  private land(p: Player, velocity: number, ev: GameEvent[]): void {
    const dmg = fallDamage(velocity)
    if (dmg <= 0 || !p.alive) return
    // Row 1.160 (binary rig): the damage value stays float (the event carries it, like the hook's
    // pre-truncation read), but HEALTH takes trunc(dmg): fv 504/640/856/1168 -> 0/29/74/139 hp.
    // A sub-1hp fall still fires the fall event at 0 health delta. No cap, armor bypassed, and
    // always applied (stock has no mp_falldamage).
    p.health -= Math.trunc(dmg)
    const killed = p.health <= 0
    ev.push({ t: 'fall', id: p.id, dmg, velocity, killed })
    if (killed) {
      p.health = 0
      p.alive = false
      p.deaths++
      // fall death: world damage, victim frags unchanged (stock: PlayerKilled world branch penalizes the world entity) [R]
      this.dropWeapon(p)
      ev.push({ t: 'kill', killer: p.id, victim: p.id, weapon: 'fall', headshot: false })
      this.onDeath(ev)
    }
  }

  /**
   * Console `kill` (row 1.163 [R], client.cpp:374-385 + player.cpp:10960). The command is an edge. An attempt inside the
   * 1 s window is ignored; one past it arms the next window even when Kill then refuses (dead players are observers).
   * No freeze gate. The death takes the normal path: health 0, frags -1, deaths +1, the gun drops.
   */
  private suicideCommand(p: Player, ev: GameEvent[]): void {
    const edge = !!p.input.suicide && !p.prevSuicide
    p.prevSuicide = !!p.input.suicide
    if (!edge || this.tick < p.nextSuicideTick) return
    p.nextSuicideTick = this.tick + TICK_RATE
    if (!p.alive) return
    p.health = 0
    p.alive = false
    p.suicided = true
    p.deaths++
    p.kills--
    this.dropWeapon(p)
    ev.push({ t: 'kill', killer: p.id, victim: p.id, weapon: 'suicide', headshot: false })
    this.onDeath(ev)
  }

  /**
   * Drowning (issue #77, row 1.12; timing corrected in row 1.223, see DROWN_FIRST_TICK): the first
   * damage tick is the 1201st wet tick (12 s air window, strict >, waterlevel 3 = eyes under), then one
   * tick every 101 ticks (drownTickAt), ramp 3/4/5 steady. Dead health clamps at 0 like
   * fall and bullet deaths (the rig's last-tick -2 is a reference-side, HUD-hidden reading). No
   * flinch/punch. Armor is bypassed (DMG_DROWN skips the kevlar branch, [R] source), so this never
   * goes through damage(). Surfacing stops the ticks instantly and, source-consistently, refills
   * the whole window and resets the ramp at once (rig measured a full fresh window after 18 s
   * out; the refill rate between instant and 18 s is unmeasured - noted in row 1.12).
   */
  private drown(p: Player, ev: GameEvent[]): void {
    if (p.move.waterLevel < 3) {
      p.drownSince = null
      p.drownTicks = 0
      // Surfacing with unrecovered drowning damage arms the give-back, re-armed every surface frame
      // (player.cpp:3216-3228: counter zeroed, DMG_DROWNRECOVER set, DMG_DROWN cleared).
      if (p.drownDmg > p.drownRestored) {
        p.drownRecoverLeft = 0
        p.drownRecover = true
      }
      return
    }
    // Fully under water the give-back pauses (player.cpp:3234-3237: counter zeroed, bit cleared);
    // m_idrownrestored persists, so a later surfacing resumes where it left off.
    p.drownRecoverLeft = 0
    p.drownRecover = false
    p.drownSince ??= this.tick
    const under = this.tick - p.drownSince
    if (under < drownTickAt(p.drownTicks)) return
    const dmg = Math.min(3 + p.drownTicks, 5)
    p.drownTicks++
    p.health -= dmg
    const killed = p.health <= 0
    if (killed) p.health = 0 // dead health clamps at 0, like fall and bullet deaths
    // REGAMEDLL_FIXES (player.cpp:3253-3254): m_idrowndmg accumulates only when TakeDamage applied the hit;
    // a killing hit returns FALSE from CBaseMonster::TakeDamage (basemonster.cpp:451-461) and is skipped.
    if (!killed) p.drownDmg += dmg
    ev.push({ t: 'drown', id: p.id, dmg, killed })
    if (killed) {
      p.alive = false
      p.deaths++
      // drown death: world damage, victim frags unchanged [R]
      this.dropWeapon(p)
      ev.push({ t: 'kill', killer: p.id, victim: p.id, weapon: 'drown', headshot: false })
      this.onDeath(ev)
    }
  }

  /**
   * Drowning give-back pulse (row 1.227; CheckTimeBasedDamage, player.cpp:5040-5137). Runs right after
   * drown() in the same step, as WaterMove precedes CheckTimeBasedDamage in PreThink (:4772, :4833).
   */
  private drownRecover(p: Player): void {
    if (!p.drownRecover) return // the DMG_TIMEBASED guard (player.cpp:5046)
    if (Math.abs(this.tick - p.tbdPrev) < DROWN_RECOVER_PERIOD_TICKS) return // Q_abs(time - m_tbdPrev) < 2.0f (:5049-5056)
    p.tbdPrev = this.tick
    if (p.drownDmg > p.drownRestored) {
      const idif = Math.min(p.drownDmg - p.drownRestored, DROWN_RECOVER_MAX_PULSE)
      // TakeHealth caps at max_health (cbase.cpp); the restored credit is consumed regardless (:5084-5087).
      p.health = Math.min(p.health + idif, MAX_HEALTH)
      p.drownRestored += idif
    }
    if (p.drownRecoverLeft > 0) {
      if (--p.drownRecoverLeft === 0) p.drownRecover = false // the last of bDuration pulses clears the bit (:5110-5131)
    } else {
      p.drownRecoverLeft = DROWN_RECOVER_DURATION_PULSES // first pulse after arming: init to bDuration 4 (:5133-5134)
    }
  }

  /** 2D normalized projection of a vector, or null when it has no horizontal length. */
  private static norm2(v: Vec3): [number, number] | null {
    const l = Math.hypot(v[0], v[1])
    return l < 1e-9 ? null : [v[0] / l, v[1] / l]
  }

  /** Knife (row 1.166 [R], wpn_knife.cpp). Swing (attack1): 48u, 15 dmg - the 20 "fast swing" branch is
   * dead code in the stock build (checked after nextPrimary was advanced, wpn_knife.cpp:369-394). Stab
   * (attack2): 32u, 65 dmg, backstab x3 when dot2D(attacker aim, victim body forward) > 0.80. The trace
   * follows the full aim vector (pitch included); a line trace that hits nothing falls back to a duck-hull trace,
   * approximated (not the real hull-vs-hitbox sweep) by hitboxes inflated 16 xy / 18 z. Damage takes the normal hitgroup+armor pipeline.
   *
   * Stab port 2026-12-06 (wpn_knife.cpp Stab :471-586, rig-verified via the melee-stab-linepath
   * captures, judge-released): damage lands iff the FINAL trace frac < 1.0. A LINE trace that starts
   * inside a victim hitbox (startsolid) is a frac-1.0 whiff - the point-blank front-stab whiff
   * (stab-y180-contact.md d24) - and still runs the hull fallback, whose own startsolid is also a
   * miss. The fallback's frac is (d-32)/32 minus the engine's hull-trace backoff (KNIFE_HULL_TRACE_EPS),
   * reaching the victim out to 64u, missing at 68u. The startsolid rule is ported for the stab only:
   * the swing's identical engine call is unmeasured (no swing startsolid capture).
   */
  private melee(p: Player, ev: GameEvent[], stab: boolean): void {
    const g = this.gun(p)
    if (!g) return
    const from = this.eyePos(p)
    const dir = forwardOf(p.input.cmd.yaw, p.input.cmd.pitch)
    const range = stab ? KNIFE_STAB_RANGE : KNIFE_SWING_RANGE
    const bodies = this.bodies(this.tick)
    let hit = traceShot(this.map.world, from, dir, bodies, p.id, range)
    // Startsolid: the eye inside any player's hitbox makes the LINE trace a frac-1.0 whiff (stab only).
    const startSolid =
      stab && bodies.some((b) => b.id !== p.id && b.alive && bodyContains(b, from, dir))
    if (startSolid) hit = { kind: 'none', dist: range }
    const lineFrac = hit.kind === 'none' ? 1 : Math.min(1, hit.dist / range)
    const lineGroup = hit.kind === 'player' ? (hit.group ?? null) : null
    // Hull fallback only when the line trace hit nothing at all (world or player hits skip it).
    let viaHull = false
    if (hit.kind === 'none') {
      const hullHit = this.meleeHullTrace(p.id, from, dir, range)
      if (hullHit) {
        hit = hullHit
        viaHull = true
      }
    }
    // FINAL frac: the hull fallback's contact reads KNIFE_HULL_TRACE_EPS early (the binary's -0.001 frac).
    const finalFrac =
      hit.kind === 'none'
        ? 1
        : Math.min(1, Math.max(0, (hit.dist - (viaHull ? KNIFE_HULL_TRACE_EPS : 0)) / range))
    this.lastMeleeTrace = {
      stab,
      startSolid,
      lineFrac,
      lineGroup,
      finalFrac,
      finalGroup: hit.kind === 'player' ? (hit.group ?? null) : null,
      viaHull,
    }
    // Hit timings key on ANY trace hit (world or player); damage needs a player below.
    const traceHit = hit.kind !== 'none'
    // Damage lands iff the FINAL frac < 1.0 (rig-verified: frac-1.0 trace "hits" deal nothing).
    const landed = hit.kind === 'player' && hit.target !== undefined && finalFrac < 1
    if (landed) {
      const victim = this.players.get(hit.target as number)
      if (victim?.alive && victim.team !== p.team) {
        let base = stab ? KNIFE_STAB_DAMAGE : KNIFE_SWING_DAMAGE
        if (stab) {
          // Backstab (wpn_knife.cpp:566-577): attacker aim forward 2D, normalized, against the victim's
          // pev->angles forward 2D, which is NOT renormalized. pev->angles pitch is the view pitch / 3
          // (rig-verified on the reference engine, row 1.166), so the victim side shrinks by cos(pitch / 3):
          // the gate is cos(pitch/3) * cos(yawDiff) > 0.80, strictly greater (the >= mutant is
          // boundary-only and no real angle pair gives an exactly-0.80 float dot).
          const af = Game.norm2(dir)
          const vp = Math.cos(((victim.move.pitch / 3) * Math.PI) / 180)
          const vy = (victim.move.yaw * Math.PI) / 180
          if (af && af[0] * vp * Math.cos(vy) + af[1] * vp * Math.sin(vy) > KNIFE_BACKSTAB_DOT)
            base *= KNIFE_BACKSTAB_MULT
        }
        const r = computeDamage(weapon('knife'), hit.group ?? 'chest', 0, victim, base, 1)
        this.damage(p, victim, r.health, r.armorLoss, hit.group ?? 'chest', 'knife', ev)
        // Row 1.130: the knife is not a large-flinch weapon, so melee hits take the small
        // branch: velocity modifier 0.5, no knockback.
        if (victim.alive)
          takeDamageImpulse(p.move.pos, victim.move.pos, victim.move, 0, SMALL_HIT_VEL_MOD)
      }
    }
    // Timings (GetNextAttackDelay seconds at the 100-tick rate): any trace hit (world or player) takes the hit timings; swing hit 0.4 / miss 0.35, secondary +0.5;
    // stab hit 1.1 both, miss 1.0 both (wpn_knife.cpp:328-329, 369-370, 523-524, 550-551).
    const pri = stab ? (traceHit ? 110 : 100) : traceHit ? 40 : 35
    const sec = stab ? (traceHit ? 110 : 100) : 50
    g.nextFireTick = Math.max(g.nextFireTick, this.tick + pri)
    g.nextSecondaryTick = Math.max(g.nextSecondaryTick, this.tick + sec)
    // One sim event per swing, hit or miss. The reference broadcasts no per-swing event:
    // CKnife::WeaponAnimation (NOXREF, wpn_knife.cpp:103; the PLAYBACK_EVENT_FULL at :113) is
    // uncalled, so cs16-client EV_Knife never fires in the real game. The reference presents a
    // swing through SendWeaponAnim plus server EMIT_SOUND: knife_slash1/2 only on a miss (:342
    // swing, :527 stab), knife_hit1-4 on a player-hit swing (:414-417), knife_stab.wav on a
    // player-hit stab (:601), knife_hitwall1 on a world hit (:458, :641). This event replicates
    // those sound/anim outcomes for clients and evals; it is not a replica of an event at :113.
    ev.push({
      t: 'melee',
      id: p.id,
      stab,
      hit: hit.kind === 'none' ? 'none' : hit.kind,
      from: [...from],
    })
  }

  /**
   * The source's hull-trace fallback: the engine's UTIL_TraceHull runs the move hull against the
   * victim's axis-aligned ENTITY collision box (pev->mins/maxs, x/y +/-16, z 0..72 standing, 0..50 ducked - the
   * ENTITY duck box, HULL_DUCK_ENTITY; the WORLD hull 3 stays 36), NOT against hitboxes -
   * expanded by the duck-hull half extents (16 xy / 18 z). Two rig-verified rules (the reference engine hull
   * probe, judge-ruled 12-05, row 1.166):
   * - A hull-path hit pays the generic x1 multiplier (swing 15, stab 65), never a hitgroup (60/18/11): the
   *   hit is reported as 'chest' (x1).
   * - PORTED ORIGINAL-ENGINE QUIRK, do not "repair": a hull trace that STARTS overlapping the victim
   *   (startsolid) is a MISS. Close-range up-aimed stabs whiff entirely.
   */
  private meleeHullTrace(selfId: number, from: Vec3, dir: Vec3, range: number): ShotHit | null {
    let best: ShotHit | null = null
    for (const b of this.bodies(this.tick)) {
      if (b.id === selfId || !b.alive) continue
      const h = b.ducked ? HULL_DUCK_ENTITY : HULL_STAND
      const box: Box = [
        b.pos[0] - 16 - KNIFE_HULL_XY,
        b.pos[1] - 16 - KNIFE_HULL_XY,
        b.pos[2] - KNIFE_HULL_Z,
        b.pos[0] + 16 + KNIFE_HULL_XY,
        b.pos[1] + 16 + KNIFE_HULL_XY,
        b.pos[2] + h + KNIFE_HULL_Z,
      ]
      const o = from
      if (
        o[0] > box[0] &&
        o[0] < box[3] &&
        o[1] > box[1] &&
        o[1] < box[4] &&
        o[2] > box[2] &&
        o[2] < box[5]
      )
        continue // startsolid quirk
      const t = rayBox(from, dir, box)
      if (t !== null && t <= range && (best === null || t < best.dist))
        best = { kind: 'player', target: b.id, group: 'chest', dist: t }
    }
    return best
  }

  private damage(
    att: Player,
    victim: Player,
    health: number,
    armorLoss: number,
    group: string,
    weaponId: string,
    ev: GameEvent[],
  ): void {
    victim.armor = Math.max(0, victim.armor - armorLoss)
    victim.health -= health
    if (att.team !== victim.team) {
      victim.lastAttackerId = att.id
      victim.lastAttackedTick = this.tick
    }
    const killed = victim.health <= 0
    // Row 1.41: the victim's pain compass points from the inflictor's Center() (player.cpp:7803-7806):
    // (absmin+absmax)/2 of the entity box = feet+36 standing, feet+25 ducked (box -18..+32 on origin feet+18).
    ev.push({
      t: 'hit',
      id: att.id,
      target: victim.id,
      group,
      dmg: Math.round(health),
      killed,
      from: [att.move.pos[0], att.move.pos[1], att.move.pos[2] + (att.move.ducked ? 25 : 36)],
    })
    if (killed) {
      victim.health = 0
      victim.alive = false
      victim.deaths++
      if (att.id === victim.id) att.kills--
      else if (att.team === victim.team) {
        att.kills-- // team kill: frags -1 [R]
        att.teamKills++
      } else att.kills++
      this.dropWeapon(victim)
      ev.push({
        t: 'kill',
        killer: att.id,
        victim: victim.id,
        weapon: weaponId,
        headshot: group === 'head',
      })
      this.onDeath(ev)
    }
  }

  private touchPickups(p: Player, ev: GameEvent[]): void {
    this.map.pickups.forEach((pk, i) => {
      if (this.pickupTaken[i]) return
      // Under the fixes flag CArmoury has its own SetObjectCollisionBox (weapons.cpp:2847):
      // absmin = origin + (-16,-16,0), absmax = origin + (16,16,16) - the model bounds are never
      // used (CWeaponBox the same at :2471). Touch is the engine abs-box overlap; the player abs
      // box is the hull (+-16 x/y, 72 standing / 36 ducked) plus the 1u touch epsilon, so the
      // reach is 16+1+16 = 33 on BOTH axes and the z span is origin 0..16 against
      // [feet-1, feet+73] standing. x is oracle-measured both ways (wallslide/stepup fixtures:
      // first overlap 32.78, prior frame 34.76 clear; both bracket [32.78, 33.70)); y and z are
      // source-only (row 1.121). [R source, x binary]
      if (Math.abs(p.move.pos[0] - pk.pos[0]) > 33 || Math.abs(p.move.pos[1] - pk.pos[1]) > 33)
        return
      // ENTITY absbox touch: 72 standing, 50 ducked (util.h:86-87 [R]), keyed to the settled FL_DUCKING flag; the old 36 was wrong in both domains (row 1.325).
      const height = p.move.ducked ? 50 : 72
      if (p.move.pos[2] - 1 > pk.pos[2] + 16 || p.move.pos[2] + height + 1 < pk.pos[2]) return
      const w = weapon(pk.weapon)
      // CArmoury::ArmouryTouch, primary branch: the first check is `if (pToucher->m_bHasPrimary) return;` - a held primary (any
      // weapon) ignores the item, which is not used up and does not switch the player. [R] source-read
      if (p.guns[1]) return
      const picked = newGun(w.id)
      // GiveNamedItem fills the clip only; the armoury then GiveAmmo(give, max) per item (row 1.121) -
      // the give adds to any pooled ammo of the type, capped at max carry.
      const bullet = w.fire?.bullet
      picked.reserve = Math.min(
        w.reserve,
        (bullet ? (p.ammoPool[bullet] ?? 0) : 0) + armouryReserve(w.id),
      )
      if (bullet) p.ammoPool[bullet] = 0
      deployGun(picked, this.tick)
      p.guns[1] = picked
      this.autoSwitchTo(p, 1) // AddPlayerItem -> FShouldSwitchWeapon
      this.pickupTaken[i] = true // back at the next round start, not before [R]
      ev.push({ t: 'pickup', id: p.id, weapon: w.id })
    })
  }

  /**
   * Death drop (row 1.84 [R], player.cpp PackDeadPlayerItems): the best weapon among primary and
   * secondary (AWP, then M4A1, then pistols; the knife never drops) becomes a box at the victim
   * origin (hull centre) with 0.75 x the victim's velocity. It carries the clip and, with
   * DeadPlayerAmmo GR_PLR_DROP_AMMO_ACTIVE, the player's reserve of that ammo type (m_rgAmmo),
   * capped at max carry. [R] source-read.
   */
  private dropWeapon(v: Player): void {
    let best: GunState | null = null
    let bestW = -1
    for (const slot of [1, 2] as const) {
      const gun = v.guns[slot]
      if (!gun) continue
      const wt = BOX_WEIGHT[gun.weaponId] ?? (slot === 1 ? 1.5 : 1)
      if (wt > bestW) {
        best = gun
        bestW = wt
      }
    }
    if (!best) return
    const bw = weapon(best.weaponId)
    const bullet = bw.fire?.bullet
    const pooled = bullet ? (v.ammoPool[bullet] ?? 0) : 0
    if (bullet) v.ammoPool[bullet] = 0 // the box packs the whole pool of the dropped type
    this.boxes.push({
      id: this.nextBoxId++,
      weapon: best.weaponId,
      ammo: best.ammo,
      reserve: Math.min(bw.reserve, best.reserve + pooled),
      silenced: best.silenced,
      pos: [v.move.pos[0], v.move.pos[1], v.move.pos[2] + originHeight(v.move.ducked)],
      vel: v.move.vel.map((c) => c * WEAPON_BOX_VELOCITY_SCALE) as Vec3,
      resting: false,
      bornTick: this.tick,
    })
  }

  /** Boxes are point entities for the toss (UTIL_SetSize zero): they fall under normal gravity on
   * the exact point hull until they rest on a walkable floor; expire 300 s after spawn (mp_item_staytime).
   * Touch uses the 32x32x16 absbox instead (SetObjectCollisionBox, weapons.cpp:2471). */
  private stepBoxes(): void {
    const hull = this.map.bsp.hulls[0] as Hull
    this.boxes = this.boxes.filter((b) => this.tick - b.bornTick < WEAPON_BOX_LIFETIME_TICKS)
    for (const b of this.boxes) {
      if (b.resting) continue
      b.vel[2] -= GRAVITY * DT
      const o = hull.offsetZ
      const from: Vec3 = [b.pos[0], b.pos[1], b.pos[2] + o]
      const to: Vec3 = [from[0] + b.vel[0] * DT, from[1] + b.vel[1] * DT, from[2] + b.vel[2] * DT]
      const tr = this.map.bsp.trace(hull, from, to)
      b.pos = [tr.endPos[0], tr.endPos[1], tr.endPos[2] - o]
      if (tr.fraction >= 1) continue
      if (tr.normal[2] > 0.7) {
        b.resting = true
        b.vel = [0, 0, 0]
      } else {
        const back = b.vel[0] * tr.normal[0] + b.vel[1] * tr.normal[1] + b.vel[2] * tr.normal[2]
        b.vel = [
          b.vel[0] - tr.normal[0] * back,
          b.vel[1] - tr.normal[1] * back,
          b.vel[2] - tr.normal[2] * back,
        ]
      }
    }
  }

  /**
   * A live player touching a RESTING box takes it, unless it already holds a weapon in that slot (then the box is
   * ignored: no swap, the box stays). Everyone spawns with a pistol, so dropped pistols are never pickable.
   * CWeaponBox::Touch [R]: the gate is FL_ONGROUND (the replica's `resting`); there is no pickup delay in the
   * source. The box is a point entity, so the touch bounds are the player hull: 16 xy, z from the feet to the
   * hull top (72 standing, 50 ducked, m.ducked). The taken gun merges the box ammo and the player's pool of that ammo
   * type into its reserve, capped at max carry (GiveAmmo); the pool entry is spent.
   */
  /**
   * Player-initiated drop (row 1.120, [R] source-read, reference DropPlayerItem): the ACTIVE
   * weapon becomes a box 10u ahead along the view at the player origin (hull centre) with a
   * 400 u/s throw. The knife (and grenades, absent from the arena) cannot be dropped (CanDrop
   * false: knife, flashbang, HE, smoke). At the mp_ammodrop 1 default the box packs the clip
   * only: the reference keeps the reserve in the player's ammo pool, ported here as
   * Player.ammoPool - a G-dropped gun's reserve stays with the player and merges back on the
   * next pickup of that ammo type. The next best weapon deploys (primary, then pistol, then
   * knife) via the normal switch path. No reload or cycle gate: dropping mid-reload cancels the
   * reload with the gun. Boxes expire 300 s after spawn (mp_item_staytime).
   */
  private dropActive(p: Player, ev: GameEvent[]): void {
    if (p.slot === 3) return // the knife cannot be dropped (CanDrop false)
    const g = this.gun(p)
    if (!g) return
    const weaponId = g.weaponId
    const bw = weapon(weaponId)
    const bullet = bw.fire?.bullet
    if (bullet && g.reserve > 0) {
      // CreateWeaponBox packAmmo=false at mp_ammodrop 1: the player keeps the reserve (m_rgAmmo).
      p.ammoPool[bullet] = Math.min(bw.reserve, (p.ammoPool[bullet] ?? 0) + g.reserve)
    }
    const f = forwardOf(p.input.cmd.yaw, p.input.cmd.pitch)
    this.boxes.push({
      id: this.nextBoxId++,
      weapon: weaponId,
      ammo: g.ammo,
      reserve: 0, // mp_ammodrop 1 default: clip only; the reserve is not packed
      silenced: g.silenced,
      pos: [
        p.move.pos[0] + f[0] * 10,
        p.move.pos[1] + f[1] * 10,
        p.move.pos[2] + originHeight(p.move.ducked) + f[2] * 10,
      ],
      vel: [f[0] * 400, f[1] * 400, f[2] * 400],
      resting: false,
      bornTick: this.tick,
    })
    // GetNextBestWeapon, then remove the dropped gun (the switch carries the view punch across).
    const from = p.slot
    const next = nextBestSlot(p.guns, from) ?? 3
    this.switchSlot(p, next)
    delete p.guns[from]
    if (p.lastSlot === from) p.lastSlot = 0 // RemovePlayerItem forgets a removed last weapon
    ev.push({ t: 'drop', id: p.id, weapon: weaponId })
  }

  /** Weapon switch: punch is the player's, a burst or scope in progress ends, the new gun deploys. Also used by pickups. */
  private switchSlot(p: Player, slot: 1 | 2 | 3): void {
    // punchangle is the player's view, not the gun's (1.6): it survives a weapon switch and keeps decaying.
    const leaving = this.gun(p)
    const carried = {
      pitch: leaving?.punchPitch ?? 0,
      yaw: leaving?.punchYaw ?? 0,
      roll: leaving?.punchRoll ?? 0,
    }
    if (leaving) {
      leaving.punchPitch = 0
      leaving.punchYaw = 0
      leaving.punchRoll = 0
      leaving.burstLeft = 0 // a burst in progress is dropped with the weapon
    }
    if (p.slot !== slot) p.lastSlot = p.slot // SwitchWeapon: m_pLastItem = the weapon being left
    p.slot = slot
    const g = this.gun(p)
    if (g) {
      g.scoped = 0
      g.resumeScope = 0
      g.reloadDoneTick = 0
      // Shotgun shell state is NOT reset here: Holster clears it only under the fixes flag (stock
      // keeps it), and DefaultDeploy writes an already-past idle time, so a reload resumes after the
      // redeploy (weapons.cpp:1510, 1680-1688).
      g.punchPitch = carried.pitch
      g.punchYaw = carried.yaw
      g.punchRoll = carried.roll
      g.burstLeft = 0
      deployGun(g, this.tick)
    }
  }

  /** AddPlayerItem tail: switch to the new weapon when FShouldSwitchWeapon says so. */
  private autoSwitchTo(p: Player, slot: 1 | 2 | 3): void {
    const picked = p.guns[slot]
    if (!picked) return
    if (shouldAutoSwitch(p.input.autoSwitch ?? 1, picked.weaponId, this.gun(p)?.weaponId ?? null))
      this.switchSlot(p, slot)
  }

  /** `lastinv` (CBasePlayer::SelectLastItem, player.cpp:6408-6453). */
  private selectLast(p: Player): void {
    let last = p.lastSlot
    if (last === 0 || last === p.slot || !p.guns[last]) {
      // no usable last weapon: the first other held weapon in slot order becomes it
      last = 0
      for (const s of [1, 2, 3] as const) {
        if (s !== p.slot && p.guns[s]) {
          last = s
          break
        }
      }
    }
    if (last === 0) return
    this.switchSlot(p, last)
  }

  private touchBoxes(p: Player, ev: GameEvent[]): void {
    if (!p.alive) return
    for (const b of this.boxes) {
      if (!b.resting) continue
      // CWeaponBox::SetObjectCollisionBox (weapons.cpp:2471): absbox = origin + (-16,-16,0)..
      // (16,16,16); SV_TouchLinks BoundsIntersects it against the player absbox fattened by 1:
      // |dx|,|dy| <= 33 and the box z span [bz, bz+16] overlapping the player hull [centre-37,
      // centre+37]. Gate: the box is resting (FL_ONGROUND); there is no pickup delay in stock.
      if (Math.abs(p.move.pos[0] - b.pos[0]) > 33 || Math.abs(p.move.pos[1] - b.pos[1]) > 33)
        continue
      // ENTITY domain: player absbox z from the feet is 72 standing / 50 ducked (m.ducked, util.h:86-87), fattened by 1.
      const top = p.move.ducked ? 50 : 72
      if (b.pos[2] > p.move.pos[2] + top + 1 || b.pos[2] + 16 < p.move.pos[2] - 1) continue
      const w = weapon(b.weapon)
      if (p.guns[w.slot]) continue
      const bullet = w.fire?.bullet
      const gun = newGun(w.id)
      gun.ammo = b.ammo
      gun.reserve = Math.min(w.reserve, (bullet ? (p.ammoPool[bullet] ?? 0) : 0) + b.reserve)
      if (bullet) p.ammoPool[bullet] = 0
      gun.silenced = b.silenced
      deployGun(gun, this.tick) // a picked-up weapon is deployed like any other
      p.guns[w.slot] = gun
      this.autoSwitchTo(p, w.slot) // AddPlayerItem -> FShouldSwitchWeapon (weight rule, _cl_autowepswitch)
      this.boxes = this.boxes.filter((x) => x !== b)
      ev.push({ t: 'pickup', id: p.id, weapon: w.id })
      return
    }
  }

  pickupAvailable(i: number): boolean {
    return !this.pickupTaken[i]
  }
  get dt(): number {
    return DT
  }
}
