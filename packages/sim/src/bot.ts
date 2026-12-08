import type { Game, Player } from './game'
import type { UserCmd } from './movement'
import type { Rng } from './rng'
import { type AimMem, aimAcquire, aimUpdate, newAim } from './botaim'
import { aimSpotOffset, enemyParts } from './botaimspot'
import { type BotProfile, legacyProfile } from './botprofile'
import { DT, TICK_RATE } from './constants'
import { type RoamMem, newRoam, roamStep } from './botroam'
import {
  KNIFE_FORCE_RUN_SECONDS,
  KNIFE_RANGE,
  fireDelayTicks,
  knifeAttack,
  onTargetGate,
  preyFacingBot,
  knifeOutInSafeTime,
} from './botfire'
import { ATTENTION_TICKS, type VisibleParts, isNoticable, noticeConfig } from './botnoticable'
import { keepCurrentThreat, lookingAtMe, pickSniperThreat } from './botthreat'
import { enemyDeathAware, hidingHearsNoise, reactedClue } from './botnotice'
import { clearClue, freshHeard, senseOf } from './botsense'
import {
  type AttackMem,
  FIGHT_GAP,
  REACQUIRE_HIDDEN_TICKS,
  ambushing,
  attackStep,
  combatRangeFor,
  lingering,
  loseEnemy,
  newAttack,
} from './botattack'
import {
  type Watch,
  isOutnumbered,
  newWatch,
  noteSeen,
  outnumberedCount,
  watchCounts,
} from './botwatch'
import { dangerCost, dangerFor } from './botdanger'
import { CAMP_CHANCE, campHoldTicks, campSpot, safeTimeTicks } from './botcamp'
import { floorRingClear } from './botnav'
import { navFor } from './nav'
import { roamPlan } from './botroam'
import { weapon } from './weapons'
import {
  leadVector,
  needsZoomToggle,
  notMoving,
  preZoomToggle,
  scopeWaitTicks,
  sniperTooClose,
  viewMoving,
} from './botsnipe'
import {
  equipAllowed,
  equipBestDecision,
  findNearbyRetreatSpot,
  RETREAT_RANGE,
  spotsInReach,
  spotClosestToEnemy,
  hideToReloadWantsSpot,
  spotOccupied,
  reloadDecision,
  shouldRearm,
} from './botreload'
import { silencerDecision } from './botsilencer'
import {
  clearSurprise,
  isSurprised,
  newPanic,
  panicSpot,
  shouldPanic,
  surpriseDelayTicks,
  type PanicMem,
} from './botpanic'
import { JAM_RANGE, type JamMem, hullOverlap, jamStep, newJam } from './botjam'
import { type StuckMem, newStuck, resetStuck, stuckStep } from './botstuck'
import { clearedFor, noteEntered } from './botcleared'
import {
  type Cadence,
  COMMAND_INTERVAL,
  commandDt,
  edgeBrakeOn,
  frameTime,
  spawnCadence,
  stepCadence,
} from './botcadence'
import { lookSpringStep, newLookSpring, type LookSpring } from './botspring'
import {
  acquireUpdate,
  acquiredFor,
  attackDelayElapsed,
  newAcquire,
  type AcquireMem,
} from './botacquire'
import { chaseGoal, chaseRound, newChase, seeEnemy, type ChaseMem } from './botchase'
import { type AroundMem, lookAround, newAround } from './botaround'
import { type LookMem, inViewCone, keepWalk, lookYaw, newLook, setLook } from './botlook'
import { fireSite } from './botfireprobe'
import type { Vec3 } from './vec'

interface BotMem {
  strafeDir: number
  strafeUntil: number
  stuckTicks: number
  stuckSampleAt: number
  stuckLastAt: number
  attnAt: number
  lastPos: Vec3
  unstickUntil: number
  /** Tick of the last unstick hop: the hop repeats every 20 ticks of elapsed time, however often the bot thinks. [U] */
  unstickHopAt: number
  /** Tick the next shot is allowed (the source's m_fireWeaponTimestamp). */
  fireAt: number
  yawErrNoise: number
  noiseUntil: number
  /** Aim error of a profile bot (botaim.ts). */
  aim: AimMem
  /** UpdateLookAngles spring velocities (botspring.ts). */
  spring: LookSpring
  /** CBot::BotThink stamps (botcadence.ts); null until the bot's first alive tick (spawn stamps, bot.cpp:42-43). */
  cad: Cadence | null
  /** m_flPreviousCommandTime (bot.cpp:44, :295): server time of the last ExecuteCommand, float32. */
  prevCmd: number
  /** The Upkeep products held between Upkeep frames: aim spot, lead, aim yaw/pitch (cs_bot_update.cpp:41-120). */
  held: { aimYaw: number; aimPitch: number; spot: Vec3 | null; lead: Vec3 } | null
  /** The enemy Upkeep aims at between Updates (m_enemy while IsAimingAtEnemy, cs_bot_update.cpp:41). */
  aimTarget: Player | null
  /** m_isRapidFiring (StartRapidFire, cs_bot_weapon.cpp:134; StopRapidFire each attack Update, cs_bot_attack.cpp:160). */
  rapid: boolean
  /** The IN_ATTACK flag as ExecuteCommand sends it: set by an Update, XORed by Upkeep when rapid firing (bot.cpp:194). */
  attackBtn: boolean
  /** The look-at yaw of the last Upkeep frame (null: no look-at turn) and the tick of that frame. */
  lookHeld: number | null
  lastUpkeep: number
  /** A new sight is waiting for its first Upkeep aim roll (botaim.ts aimAcquire). */
  aimPending: boolean
  seenSince: number // tick the current target came into view, -1 when none
  /** Tick the reaction wait of the current engagement started: reset only by a sight loss over REACQUIRE_HIDDEN_TICKS, not by a target switch; -1 when none. */
  recogSince: number
  /** The current enemy and when it was acquired (SetEnemy semantics, botacquire.ts). */
  acquire: AcquireMem
  /** Tick of the last equip (DoEquip's timer); -1e9 when none. */
  equipAt: number
  /** Round (freeze end tick) the equip timer belongs to: ResetValues invalidates it each round. */
  equipRound: number
  /** Tick of the last scope action (m_scopeTimestamp, botsnipe.ts) and whether attack2 was sent last tick. */
  scopeAt: number
  scopeSent: boolean
  /** ForceRun: tick until which the bot may not walk (row 1.198, a knife attack in range). */
  mustRunUntil: number
  roam: RoamMem
  attack: AttackMem
  wasEngaging: boolean
  /** Tick the current fight began (sight gaps up to FIGHT_GAP ticks do not end it), -1 when none, and its last engaged tick. */
  fightSince: number
  /** Players seen in the last 3 s (CSBot m_watchInfo) and the round it belongs to: feeds IsOutnumbered. */
  watch: Watch
  watchRound: number
  lastEngaged: number
  /** m_lastSawEnemyTimestamp (cs_bot.h:897): stamped while the current enemy passes a no-FOV visibility check (cs_bot_update.cpp:436-446) and at attack entry (cs_bot_statemachine.cpp:338). -1000 at spawn. */
  lastSaw: number
  /** The enemy last fought: a kill ends the fight without an ambush. */
  lastFoe: Player | null
  /** IsNoticable results held between attention updates (botnoticable.ts), by enemy id. */
  noticed: Map<number, boolean>
  /** Tick the enemy it was fighting was first noticed dead, or -1. */
  foeDiedAt: number
  /** A spot the view is turning toward while the walk goes on (botlook.ts). */
  look: LookMem
  /** Where this bot last saw an enemy, for the chase. */
  chase: ChaseMem
  around: AroundMem
  stuck: StuckMem
  jam: JamMem
  /** The node this bot last stamped as cleared for its team. */
  lastClear: { node: number }
  /** Health last tick and the tick it last dropped: a hit holds jump edge launches for HIT_HOLD ticks. [U] */
  hp: number
  hurtAt: number
  camp: { round: number; state: 'none' | 'go' | 'hold'; node: number; until: number }
  /** Swapped to the pistol on an empty clip in a fight (botreload.ts): stays until the rearm rule fires. */
  pistolHold: boolean
  /** EquipBestWeapon found no weapon with ammo and put the knife out (row 1.221). */
  knifeHold: boolean
  panic: PanicMem
}
/**
 * Ticks after a hit during which a bot does not start a jump edge run. A hit in flight pushes the bot about 50 to 120 u/s
 * and the air brake cannot undo it (in-world seed 24 of the 40-seed test: three hits on a plateau-lip jump, then a fall).
 * Any health loss counts, a fall or drowning too: telling them apart needs the damage events, and a 1 s wait after a
 * landing costs nothing. The reference bot has no jump edges (it walks areas and hops over small steps), so this is our own rule. [U]
 */
export const HIT_HOLD = 60
/** Unstick hop on a stamp: true on the first think at least 20 ticks after the last hop (was tick % 20, which aliases with the 12-frame Update). [U] */
function unstickJump(m: BotMem, tick: number): boolean {
  if (tick - m.unstickHopAt < 20) return false
  m.unstickHopAt = tick
  return true
}

const mem = new WeakMap<Player, BotMem>()
/** Test hook: the bot's private memory. */
export const botMemOf = (p: Player): BotMem | undefined => mem.get(p)

/** The enemy a bot may aim at or walk to: only one it can see right now. A hidden enemy gives null (no tracking through walls). */
export function visibleEnemy(best: Player | null, seen: boolean): Player | null {
  return best && seen ? best : null
}

/**
 * A hop is only safe with floor in all 8 directions out to JUMP_FLOOR_RING (a bot hopping near a lip drifts off it, the void
 * falls on the z=224 plateau). Water is not checked: the reference bot has no water avoidance (row 1.223, cs_bot_*.cpp has no
 * water or swim test).
 */
export function jumpRingClear(
  floor: (x: number, y: number, z: number) => boolean,
  pos: Vec3,
): boolean {
  return floorRingClear(floor, pos)
}
/** Camp state of a bot, for tests: none, going to its hide spot, or holding there. */
export const campStateOf = (p: Player): 'none' | 'go' | 'hold' => mem.get(p)?.camp.state ?? 'none'

const wrap = (a: number) => ((((a + 180) % 360) + 360) % 360) - 180

/**
 * CCSBot::IsVisible(player, CHECK_FOV) (cs_bot_vision.cpp:256-310): any of five spots on the target, each in the view
 * cone with a clear line from the eye. Origin is the body centre, head +25, feet -34 standing or -14 ducked, sides +-13
 * across the line to the bot. [R] No smoke or blindness test [U].
 */
export function attackerSeen(game: Game, eye: Vec3, yaw: number, t: Player): boolean {
  const v = visibleParts(game, eye, yaw, t)
  return v.chest || v.head || v.feet || v.left || v.right
}

/** The five IsVisible probes (cs_bot_vision.cpp:256-300), each tested for view cone and a clear line. [R] */
export function visibleParts(game: Game, eye: Vec3, yaw: number, t: Player): VisibleParts {
  const o = t.move.pos
  const fz = o[2] - (t.move.ducked ? 14 : 34)
  const l = Math.hypot(o[0] - eye[0], o[1] - eye[1])
  const px = l > 0 ? -(o[1] - eye[1]) / l : 0
  const py = l > 0 ? (o[0] - eye[0]) / l : 0
  const see = (s: Vec3): boolean => {
    if (!inViewCone(yaw, eye, s)) return false
    const d = Math.hypot(s[0] - eye[0], s[1] - eye[1], s[2] - eye[2])
    if (d < 1e-6) return true
    return (
      game.map.world.raycast(
        eye,
        [(s[0] - eye[0]) / d, (s[1] - eye[1]) / d, (s[2] - eye[2]) / d],
        d,
      ) >=
      d - 1
    )
  }
  return {
    chest: see([o[0], o[1], o[2]]),
    head: see([o[0], o[1], o[2] + 25]),
    feet: see([o[0], o[1], fz]),
    left: see([o[0] + px * 13, o[1] + py * 13, o[2]]),
    right: see([o[0] - px * 13, o[1] - py * 13, o[2]]),
  }
}

/**
 * Simple deterministic bot brain: sets p.input each tick. Skill 0..1 scales aim error and turn speed. A BotProfile
 * (botprofile.ts) adds reaction time, attack delay, aggression and the source aim-error model; a plain number keeps the
 * old behavior.
 */
/** Counters for tests: how often the sniper preference picked a threat, and how often that differed from the closest-threat choice. No effect on behavior. */
export const sniperStats = { picks: 0, changed: 0 }

/**
 * The aim gate as botThink applies it (row 1.213): the sniper flag selects the 16u half width (a sniper rifle) over the 32u one.
 * `weaponCls` is the active weapon's class, the same value botThink reads for its sniper checks.
 */
export function aimGateForClass(
  yawErrDeg: number,
  range2d: number,
  weaponCls: string | undefined,
): boolean {
  return onTargetGate(yawErrDeg, range2d, weaponCls === 'sniper')
}
/** The aim block of Upkeep (cs_bot_update.cpp:41-120): lead, aim spot by visible part, aim error. Rolls the aim offset only when `upkeep`. */
function aimProducts(
  game: Game,
  p: Player,
  m: BotMem,
  rng: Rng,
  prof: BotProfile,
  skill: number,
  eye: Vec3,
  target: Player | null,
  goalYaw: number,
  upkeep: boolean,
): { aimYaw: number; aimPitch: number; spot: Vec3 | null; lead: Vec3 } {
  let aimYaw = goalYaw
  let aimPitch = 0
  // Above skill 0.5 the aim leads a moving target (cs_bot_update.cpp:50-56, botsnipe.ts).
  const lead = target ? leadVector(skill, target.move.vel, p.move.vel) : ([0, 0, 0] as Vec3)
  // The aim spot (cs_bot_update.cpp:47-105, botaimspot.ts): the enemy's origin, GetFeetZ + HalfHumanHeight
  // standing and + StepHeight crouched (cs_bot.h:1438-1451), plus the skill/weapon/visibility drop. The lead
  // is added to this spot (:50-56) and the aim error on top of that (:114-117).
  let spot: Vec3 | null = null
  if (target) {
    // The feet offset is the AIMING bot's own posture (cs_bot_update.cpp:47: pev->origin.z - GetFeetZ()); the
    // origin is the enemy's, from its posture.
    const feetOffset = p.move.ducked ? 18 : 36
    const originZ = target.move.pos[2] + (target.move.ducked ? 18 : 36)
    const gun = p.guns[p.slot]
    const cls = weapon(gun?.weaponId ?? 'knife').cls
    const parts = enemyParts(game.map.world, eye, target, originZ)
    const tx = target.move.pos[0] - p.move.pos[0]
    const ty = target.move.pos[1] - p.move.pos[1]
    const tl = Math.hypot(tx, ty) || 1
    const off = aimSpotOffset(
      {
        pistol: cls === 'pistol',
        awp: gun?.weaponId === 'awp',
        shotgun: cls === 'shotgun',
        lmg: cls === 'lmg',
        sniper: cls === 'sniper',
      },
      skill,
      // IsActiveWeaponRecoilHigh: the active weapon's stored m_flAccuracy > 0.4 (game_shared/bot/bot.h:352).
      // SMGs cross it after the first shot, the rifles after sustained fire.
      !!gun && gun.acc > 0.4,
      parts,
      feetOffset,
      [tx / tl, ty / tl],
    )
    spot = [target.move.pos[0] + off.dx, target.move.pos[1] + off.dy, originZ + off.dz]
  }
  if (spot) {
    const dx = spot[0] + lead[0] - eye[0]
    const dy = spot[1] + lead[1] - eye[1]
    const dz = spot[2] + lead[2] - eye[2]
    aimYaw = (Math.atan2(dy, dx) * 180) / Math.PI
    aimPitch = (-Math.atan2(dz, Math.hypot(dx, dy)) * 180) / Math.PI
  }
  if (prof.legacy) {
    if (game.tick >= m.noiseUntil) {
      m.yawErrNoise = rng.range(-1, 1) * (1.4 - skill) * 5
      m.noiseUntil = game.tick + Math.round(0.25 * TICK_RATE)
    }
  } else if (target && spot) {
    // Source aim error (botaim.ts): acquire on a new sight, then ease toward re-rolled goals; the error is in
    // world units around the aim spot.
    const range = Math.hypot(
      target.move.pos[0] - eye[0],
      target.move.pos[1] - eye[1],
      target.move.pos[2] - eye[2],
    )
    if (upkeep) {
      if (m.aimPending) {
        m.aimPending = false
        aimAcquire(m.aim, rng, game.tick, skill, wrap(aimYaw - p.input.cmd.yaw), range)
      }
      aimUpdate(m.aim, rng, game.tick, skill, range, p.input.cmd.yaw)
    }
    const ox = spot[0] + lead[0] + m.aim.off[0] - eye[0]
    const oy = spot[1] + lead[1] + m.aim.off[1] - eye[1]
    const oz = spot[2] + lead[2] + m.aim.off[2] - eye[2]
    aimYaw = (Math.atan2(oy, ox) * 180) / Math.PI
    aimPitch = (-Math.atan2(oz, Math.hypot(ox, oy)) * 180) / Math.PI
  }
  return { aimYaw, aimPitch, spot, lead }
}

/**
 * A server frame that is not a full think (bot.cpp:65-80): only Upkeep runs, if it is due. ExecuteCommand re-sends the last Update's speeds
 * and buttons (ResetCommand runs only on the full think, :77), so p.input persists; Upkeep moves the view (aim block, look-at machine,
 * spring) and, while rapid firing, XORs IN_ATTACK (:194, cs_bot_update.cpp:37-38).
 */
function upkeepFrame(
  game: Game,
  p: Player,
  m: BotMem,
  rng: Rng,
  prof: BotProfile,
  upkeep: boolean,
): void {
  p.input = { ...p.input, viewTick: game.tick }
  if (!upkeep) return
  const skill = prof.skill
  const eye = game.eyePos(p)
  const cur = p.input.cmd
  const target = m.aimTarget?.alive ? m.aimTarget : null
  let aimYaw = m.held?.aimYaw ?? cur.yaw
  let aimPitch = m.held?.aimPitch ?? cur.pitch
  if (target) {
    const ap = aimProducts(game, p, m, rng, prof, skill, eye, target, cur.yaw, true)
    m.held = { aimYaw: ap.aimYaw, aimPitch: ap.aimPitch, spot: ap.spot, lead: ap.lead }
    aimYaw = ap.aimYaw
    aimPitch = ap.aimPitch
  }
  const fighting = m.fightSince >= 0 && game.tick - m.lastEngaged <= FIGHT_GAP
  const frozen = game.tick < game.freezeUntilTick
  const sp = frozen
    ? { yaw: cur.yaw, pitch: cur.pitch }
    : lookSpringStep(
        m.spring,
        cur.yaw,
        cur.pitch,
        aimYaw + (prof.legacy ? m.yawErrNoise : 0),
        aimPitch,
        fighting,
        COMMAND_INTERVAL,
      )
  let yaw = sp.yaw
  if (!target && m.look.spot !== null) {
    const span = Math.max(1, game.tick - m.lastUpkeep)
    const turn = (50 + skill * 140) * DT
    m.lookHeld = lookYaw(m.look, eye, cur.yaw, turn * span, game.tick, sp.yaw)
    if (m.lookHeld !== null && m.look.spot !== null) yaw = m.lookHeld
  }
  m.lastUpkeep = game.tick
  let fire = p.input.fire
  if (m.rapid) {
    m.attackBtn = !m.attackBtn
    fire = m.attackBtn
  }
  p.input = { ...p.input, cmd: { ...cur, yaw, pitch: sp.pitch }, fire }
}

export function botThink(game: Game, p: Player, rng: Rng, who: number | BotProfile = 0.5): void {
  const prof = typeof who === 'number' ? legacyProfile(who) : who
  const skill = prof.skill
  if (!p.alive) {
    // (fightSince and lastFoe need no reset: a respawn is longer than FIGHT_GAP and lastFoe is overwritten before it is read.)
    // Nothing about a fight or a route survives death: a bot that dies engaged must not roll an ambush on its first
    // respawn tick, or keep a retreat, an ambush or a half-run jump edge into the next life.
    const dead = mem.get(p)
    if (dead) {
      dead.wasEngaging = false
      dead.seenSince = -1
      dead.cad = null // a respawn gets the spawn stamps again (bot.cpp:42-43)
      dead.held = null
      dead.aimTarget = null
      dead.rapid = false
      dead.attackBtn = false
      dead.lookHeld = null
      dead.recogSince = -1
      dead.lastSaw = -1000
      dead.acquire = newAcquire()
      dead.equipAt = -1e9
      dead.scopeAt = -1e9
      dead.scopeSent = false
      dead.attack = newAttack(dead.attack.combatRange)
      dead.roam.agent = null
      dead.roam.target = -1
      resetStuck(dead.stuck, p.move.pos)
      dead.jam = newJam()
      dead.lastClear.node = -1
      dead.look = newLook()
      dead.chase = newChase()
      dead.around = newAround(game.tick)
      dead.hurtAt = -1000
      dead.pistolHold = false
      dead.knifeHold = false
      dead.panic = newPanic()
    }
    return
  }
  let m = mem.get(p)
  if (!m) {
    m = {
      strafeDir: 1,
      strafeUntil: 0,
      stuckTicks: 0,
      stuckSampleAt: 0,
      stuckLastAt: game.tick,
      attnAt: 0,
      lastPos: [...p.move.pos] as Vec3,
      unstickUntil: 0,
      unstickHopAt: -1000,
      fireAt: 0,
      yawErrNoise: 0,
      aim: newAim(),
      noiseUntil: 0,
      spring: newLookSpring(),
      cad: null,
      prevCmd: 0,
      held: null,
      aimTarget: null,
      rapid: false,
      attackBtn: false,
      lookHeld: null,
      lastUpkeep: game.tick,
      seenSince: -1,
      aimPending: false,
      recogSince: -1,
      acquire: newAcquire(),
      equipAt: -1e9,
      equipRound: -1,
      scopeAt: -1e9,
      scopeSent: false,
      mustRunUntil: 0,
      roam: newRoam(game.map),
      attack: newAttack(combatRangeFor(game.seed, p.id)),
      wasEngaging: false,
      fightSince: -1,
      watch: newWatch(),
      watchRound: -1,
      lastEngaged: -1000,
      lastSaw: -1000,
      lastFoe: null,
      noticed: new Map(),
      foeDiedAt: -1,
      look: newLook(),
      chase: newChase(),
      around: newAround(game.tick),
      stuck: newStuck(),
      jam: newJam(),
      lastClear: { node: -1 },
      hp: p.health,
      hurtAt: -1000,
      camp: { round: -1, state: 'none', node: -1, until: 0 },
      pistolHold: false,
      knifeHold: false,
      panic: newPanic(),
    }
    mem.set(p, m)
  }
  // Bot think cadence (game_shared/bot/bot.cpp:65-80) [R]: Upkeep (aim, look, view spring, rapid-fire toggle) only on its frame. The full
  // Update cadence (1/10 s) is PR B; the decision pass below still runs every tick. A bot first seen alive gets the spawn stamps.
  const now = frameTime(game.tick)
  if (!m.cad) {
    m.cad = spawnCadence(now)
    m.prevCmd = now
  }
  const step = stepCadence(m.cad, now)
  const upkeep = step.upkeep
  // ExecuteCommand runs inside the Upkeep branch (bot.cpp:65-80), once, with msec = ThrottledMsec (:257-287, :351-363): the bot moves one
  // chunk per Upkeep, as long as the time since the previous command, and not at all on the frames between. [R]
  // The test seam's every-frame mode keeps the sim tick as the command length (the old per-tick stepping its pins were measured with).
  if (upkeep) {
    const dt = commandDt(now, m.prevCmd)
    p.input = { ...p.input, hold: false, dt }
    m.prevCmd = now
  } else p.input = { ...p.input, hold: true, dt: 0 }
  if (p.health < m.hp) m.hurtAt = game.tick
  m.hp = p.health
  // Only the full think runs the decision pass (ResetCommand + Update, bot.cpp:77-79); other frames hold the command and run Upkeep.
  if (!step.full) {
    upkeepFrame(game, p, m, rng, prof, upkeep)
    return
  }
  // StopRapidFire: top of the attack OnUpdate (cs_bot_attack.cpp:160), OnExit (:582) and no enemy (cs_bot_weapon.cpp:38) all run inside a full
  // Update; this Update re-arms it below only through the on-target pistol branch (cs_bot_weapon.cpp:134).
  m.rapid = false
  // Team map sense [R]: entering a node clears it for the team (botcleared.ts). The source does this once per Update call, right after StuckCheck
  // (cs_bot_update.cpp:288-298: current area, m_lastKnownArea, SetClearedTimestamp), a count of Update calls, so no tick modulo.
  noteEntered(navFor(game.map), clearedFor(game, p.team), m.lastClear, p.move.pos, game.tick)
  chaseRound(m.chase, game.freezeUntilTick)
  if (m.watchRound !== game.freezeUntilTick) {
    m.watchRound = game.freezeUntilTick
    m.watch = newWatch()
    m.lastSaw = -1000 // CCSBot::Reset (cs_bot_init.cpp:229), run at every spawn
  }
  if (m.equipRound !== game.freezeUntilTick) {
    m.equipRound = game.freezeUntilTick
    m.equipAt = -1e9
  }
  const eye = game.eyePos(p)
  const eyeSelf = eye
  // Teammates in line of sight are stamped too (cs_bot_vision.cpp:735-745: a trace to their origin, no view cone; the trace aims at our feet-origin with 1u slack, the engine traces to the hull-centre origin [U]).
  for (const o of game.players.values()) {
    if (!o.alive || o === p || o.team !== p.team) continue
    const fx = o.move.pos[0] - eye[0]
    const fy = o.move.pos[1] - eye[1]
    const fz = o.move.pos[2] - eye[2]
    const fd = Math.hypot(fx, fy, fz)
    if (fd > 0 && game.map.world.raycast(eye, [fx / fd, fy / fd, fz / fd], fd) >= fd - 1)
      noteSeen(m.watch, o.id, false, game.tick)
  }
  let best: Player | null = null
  let bestD = Number.POSITIVE_INFINITY
  let bestSeen = false
  // m_enemy persists through a sight loss; the source stamps m_lastSawEnemyTimestamp each Update it is line-of-sight visible, no FOV check
  // (cs_bot_update.cpp:436-446). [U] one chest-height ray stands in for IsVisible's body-part checks; a dead enemy is not stamped.
  let enemyInLos = false
  const seenThreats: { o: Player; range: number; d: number }[] = []
  let stuck = false
  // UpdateReactionQueue runs once per Update call (cs_bot_vision.cpp:1054, from CCSBot::Update): a stamp compare at Update frames (no tick modulo).
  const attentionTick = game.tick >= m.attnAt
  if (attentionTick) m.attnAt = game.tick + ATTENTION_TICKS
  const noticedNow = new Map<number, boolean>()
  for (const o of game.players.values()) {
    if (!o.alive || o.team === p.team) continue
    const dx = o.move.pos[0] - eye[0]
    const dy = o.move.pos[1] - eye[1]
    const dz = o.move.pos[2] + 48 - eye[2]
    const d = Math.hypot(dx, dy, dz)
    // Sight is a view cone [R]; the enemy it is already fighting stays seen while the line is clear (cs_bot_update.cpp
    // checks only line of sight for the current enemy).
    const current = m.wasEngaging && m.lastFoe === o
    const isAcq = o.id === m.acquire.foe
    const inCone = current || inViewCone(p.move.yaw, eye, o.move.pos)
    const losClear =
      (isAcq || inCone) && game.map.world.raycast(eye, [dx / d, dy / d, dz / d], d) >= d - 1
    if (isAcq && losClear) enemyInLos = true
    let seen = inCone && losClear
    // IsNoticable (cs_bot_vision.cpp:773-782, REGAMEDLL_ADD [R]): every visible enemy except the current threat must also be
    // noticed. The roll is made once per attention interval (ATTENTION_TICKS, the 10 Hz full think, deltaT 0.1 s) and held
    // in between; an enemy that first shows up between rolls is not noticed until the next one [U].
    if (seen && !current && !noticeConfig.always) {
      if (attentionTick) {
        const parts = visibleParts(game, eye, p.move.yaw, o)
        noticedNow.set(
          o.id,
          isNoticable(
            {
              parts,
              range: Math.hypot(
                o.move.pos[0] - p.move.pos[0],
                o.move.pos[1] - p.move.pos[1],
                o.move.pos[2] - p.move.pos[2],
              ),
              speed: Math.hypot(o.move.vel[0], o.move.vel[1], o.move.vel[2]),
              crouching: o.move.ducked,
              skill,
              deltaT: ATTENTION_TICKS / TICK_RATE,
            },
            rng,
          ),
        )
      }
      seen = (attentionTick ? noticedNow : m.noticed).get(o.id) === true
    }
    if (seen) {
      noteSeen(m.watch, o.id, true, game.tick)
      // Origin-to-origin range, the metric IsSignificantlyCloser uses (cs_bot.h:1376).
      seenThreats.push({
        o,
        range: Math.hypot(
          o.move.pos[0] - p.move.pos[0],
          o.move.pos[1] - p.move.pos[1],
          o.move.pos[2] - p.move.pos[2],
        ),
        d,
      })
    }
    if ((seen && !bestSeen) || (seen === bestSeen && d < bestD)) {
      best = o
      bestD = d
      bestSeen = seen
    }
  }
  if (attentionTick) m.noticed = noticedNow
  // Threat stickiness (cs_bot_vision.cpp:988-1006, REGAMEDLL_ADD [R]): the enemy it was fighting stays the target while still
  // visible and no other visible enemy is under 0.7 of its range. [U] the current threat is taken as the last engaged enemy.
  if (m.wasEngaging && m.lastFoe?.alive) {
    const cur = seenThreats.find((t) => t.o === m.lastFoe)
    if (
      cur &&
      keepCurrentThreat(
        cur.range,
        seenThreats.filter((t) => t !== cur).map((t) => t.range),
      )
    ) {
      best = cur.o
      bestD = cur.d
      bestSeen = true
      stuck = true
    }
  }
  // Sniper preference (cs_bot_vision.cpp:787-844, :1008-1024, REGAMEDLL_ADD [R]): after stickiness, a bot carrying a sniper rifle
  // goes for the sniper threat unless a close-combat threat looks at it. The source's close range is on SQUARED distance.
  if (!stuck && seenThreats.length > 0) {
    const botSniper = Object.values(p.guns).some(
      (g) => !!g?.weaponId && weapon(g.weaponId).cls === 'sniper',
    )
    const infos = seenThreats.map((t) => {
      const gun = t.o.guns[t.o.slot]
      const eye = game.eyePos(t.o)
      const ed = Math.hypot(eye[0] - eyeSelf[0], eye[1] - eyeSelf[1], eye[2] - eyeSelf[2])
      const eyeVisible =
        ed > 0 &&
        game.map.world.raycast(
          eyeSelf,
          [(eye[0] - eyeSelf[0]) / ed, (eye[1] - eyeSelf[1]) / ed, (eye[2] - eyeSelf[2]) / ed],
          ed,
        ) >=
          ed - 1
      return {
        id: t.o.id,
        distSq: t.range * t.range,
        sniper: !!gun?.weaponId && weapon(gun.weaponId).cls === 'sniper',
        lookingAtMe: lookingAtMe(
          t.o.move.yaw + (gun?.punchYaw ?? 0),
          t.o.move.pos[0] - p.move.pos[0],
          t.o.move.pos[1] - p.move.pos[1],
          t.o.move.pos[2] - p.move.pos[2],
          eyeVisible,
          t.o.move.pitch + (gun?.punchPitch ?? 0),
        ),
      }
    })
    const pick = pickSniperThreat(botSniper, infos)
    const chosen = pick === null ? undefined : seenThreats.find((t) => t.o.id === pick)
    if (chosen) {
      sniperStats.picks++
      if (chosen.o !== best) sniperStats.changed++
      best = chosen.o
      bestD = chosen.d
      bestSeen = true
    }
  }

  // The enemy it was fighting died: it keeps shooting his body until it notices (more than 1 - skill s), unless a live enemy
  // is in view (cs_bot_update.cpp:428-465, cs_bot_attack.cpp:353). This runs before the aim target is picked below, so the
  // aim (and the fire gate) tracks the body. The corpse stays the enemy through the whole window, as m_enemy does: a
  // blocked line drops only the shots, not the target, and a line that returns inside the window re-acquires it. The
  // death stamp only lands while the fight is on (engaged, or chasing within FIGHT_GAP), as m_enemy is only valid then.
  const lf = m.lastFoe
  const fightOn = m.wasEngaging || game.tick - m.lastEngaged <= FIGHT_GAP
  if (lf && !lf.alive) {
    if (m.foeDiedAt < 0 && fightOn) m.foeDiedAt = game.tick
  } else m.foeDiedAt = -1
  if (
    !(best && bestSeen) &&
    lf &&
    !lf.alive &&
    m.foeDiedAt >= 0 &&
    !enemyDeathAware(m.foeDiedAt, game.tick, skill)
  ) {
    const bx = lf.move.pos[0] - eye[0]
    const by = lf.move.pos[1] - eye[1]
    const bz = lf.move.pos[2] + 48 - eye[2]
    const bd = Math.hypot(bx, by, bz)
    if (bd > 0 && game.map.world.raycast(eye, [bx / bd, by / bd, bz / bd], bd) >= bd - 1) {
      best = lf
      bestD = bd
      bestSeen = true
    }
  }
  // Hold jump edge launches after a hit, and while an enemy is in view (it is shooting, or about to). [U]
  m.roam.hold = game.tick - m.hurtAt < HIT_HOLD || bestSeen
  // Goal: a free primary pickup if unarmed and one is near, else the enemy.
  // A bot only knows about an enemy it can see: no tracking through walls.
  const target = visibleEnemy(best, bestSeen)
  m.aimTarget = target // IsAimingAtEnemy: Upkeep keeps aiming at it until the next Update
  let goal: Vec3 | null = target ? target.move.pos : null
  let pickupGoal: Vec3 | null = null
  if (!p.guns[1]) {
    let pd = 1400
    game.map.pickups.forEach((pk, i) => {
      if (!game.pickupAvailable(i)) return
      const d = Math.hypot(pk.pos[0] - p.move.pos[0], pk.pos[1] - p.move.pos[1])
      if (d < pd) {
        pd = d
        goal = pk.pos
        pickupGoal = pk.pos
      }
    })
  }

  const gx = goal ? goal[0] - p.move.pos[0] : 0
  const gy = goal ? goal[1] - p.move.pos[1] : 0
  // No goal: the held yaw is the heading in force when the Update ran. Source: m_lookAheadAngle (cs_bot.h:826) is written only in UpdatePathMovement
  // (cs_bot_pathfind.cpp:1458) from state OnUpdate (move_to :263, hunt :171, hide :413, investigate_noise :129, follow :214, attack :268), i.e. at
  // the full think; each Upkeep runs SetLookAngles(m_lookAheadAngle, 0) (cs_bot_update.cpp:138) with that same angle, so it is held, not recomputed. [R]
  const goalYaw = goal ? (Math.atan2(gy, gx) * 180) / Math.PI : p.input.cmd.yaw
  let { aimYaw, aimPitch, spot, lead } = aimProducts(
    game,
    p,
    m,
    rng,
    prof,
    skill,
    eye,
    target,
    goalYaw,
    upkeep,
  )
  // Upkeep products (UpdateAimOffset, lead, aim spot, aim error, SetLookAngles: cs_bot_update.cpp:41-120) are computed on the Upkeep
  // frame and held until the next; FireWeaponAtEnemy reads the held aim spot against the current view.
  if (upkeep) m.held = { aimYaw, aimPitch, spot, lead }
  else if (m.held) {
    aimYaw = m.held.aimYaw
    aimPitch = m.held.aimPitch
    spot = m.held.spot
    lead = m.held.lead
  }
  const turn = (50 + skill * 140) * DT // degrees per tick, still used by the look layer below
  const cur = p.input.cmd
  // View motion: the source's angular spring (botspring.ts, cs_bot_vision.cpp:57-218) [R]. Attacking = the fight is on (stand-in for IsAttacking) [U].
  const fighting = m.fightSince >= 0 && game.tick - m.lastEngaged <= FIGHT_GAP
  // UpdateLookAngles runs last in Upkeep with deltaT = g_flBotCommandInterval (cs_bot_vision.cpp:59) and, with REGAMEDLL_FIXES, not at
  // FL_FROZEN (cs_bot_update.cpp:177-184: frozen = freeze time here).
  const frozen = game.tick < game.freezeUntilTick
  const sp =
    upkeep && !frozen
      ? lookSpringStep(
          m.spring,
          cur.yaw,
          cur.pitch,
          aimYaw + (prof.legacy ? m.yawErrNoise : 0),
          aimPitch,
          fighting,
          COMMAND_INTERVAL,
        )
      : { yaw: cur.yaw, pitch: cur.pitch }
  const yaw = sp.yaw
  const pitch = sp.pitch

  // Stuck detection.
  const moved = Math.hypot(p.move.pos[0] - m.lastPos[0], p.move.pos[1] - m.lastPos[1])
  // [U] sim-only monitor (the source has StuckCheck, botstuck.ts). Stamp compare at Update frames; it counts the elapsed ticks since its last sample.
  if (game.tick >= m.stuckSampleAt) {
    m.stuckTicks = moved < 20 ? m.stuckTicks + (game.tick - m.stuckLastAt) : 0
    m.stuckLastAt = game.tick
    m.stuckSampleAt = game.tick + 15
    m.lastPos = [...p.move.pos] as Vec3
  }
  if (m.stuckTicks >= 45) {
    m.unstickUntil = game.tick + 40
    m.strafeDir = rng.next() < 0.5 ? -1 : 1
    m.stuckTicks = 0
  }
  if (game.tick >= m.strafeUntil) {
    m.strafeDir = rng.next() < 0.5 ? -1 : 1
    m.strafeUntil = game.tick + 20 + Math.floor(rng.next() * 40)
  }

  const engaging = best !== null && bestSeen
  if (engaging || enemyInLos) m.lastSaw = game.tick // attack entry stamps it too (cs_bot_statemachine.cpp:338)
  acquireUpdate(
    m.acquire,
    game.tick,
    engaging && best ? best.id : null,
    m.lastFoe?.alive !== false,
    m.chase.pos !== null,
  )
  // The reaction wait restarts only when the enemy was lost for more than REACQUIRE_HIDDEN_TICKS (the source's m_isEnemyHidden,
  // states/cs_bot_attack.cpp:381-385, then m_reacquireTimestamp = now + ReactionTime on its return, :430-435, gating the fire call at
  // :484). A shorter loss costs nothing [R]. The attack delay is a separate clock: time since SetEnemy (cs_bot_weapon.cpp:51),
  // which a sight loss does not reset [R]. Sim-side choices [U]: the wait also applies at a first sighting and after any loss over
  // the threshold, where the source resets it to 0 on attack-state re-entry (cs_bot_attack.cpp:53-54).
  // Enable conditions for dropping these [U] choices: (1) the reaction queue port (cs_bot_vision.cpp:1041-1092), which also moves the
  // SetEnemy stamp; (2) the first-sight and attack-state re-entry reset (cs_bot_attack.cpp:53-54); (3) StopAttacking at 0.1 s unseen for
  // dispositions other than ENGAGE_AND_INVESTIGATE (states/cs_bot_attack.cpp ~:403-410), so hidden never reaches 0.25 s there.
  if (!engaging && game.tick - m.lastEngaged > REACQUIRE_HIDDEN_TICKS) m.recogSince = -1
  else if (engaging && m.recogSince < 0) m.recogSince = game.tick
  if (!engaging) m.seenSince = -1
  else if (m.seenSince < 0) {
    m.seenSince = game.tick
    m.aimPending = true // the first-sight aim roll waits for the next Upkeep frame
  }
  // reaction time before the first shot, then a delay after each shot by weapon, skill and range (botfire.ts)
  const reacted =
    m.recogSince >= 0 &&
    game.tick - m.recogSince > Math.round(prof.reactionTime * TICK_RATE) &&
    // The attack delay runs from the SetEnemy stamp, taken when the reaction queue yields the target (botacquire.ts attackDelayElapsed):
    // first sight + reaction on a first sighting, the switch tick on a target change, the old stamp on a same-enemy reacquire.
    attackDelayElapsed(
      m.acquire,
      game.tick,
      Math.round(prof.attackDelay * TICK_RATE),
      m.recogSince,
      Math.round(prof.reactionTime * TICK_RATE),
    )
  let forward = 1
  let atk: ReturnType<typeof attackStep> | null = null
  // A kill ends the fight (the reference stops attacking once it is aware of the death, before its ambush branch).
  if (m.wasEngaging && !engaging && m.lastFoe?.alive !== false) loseEnemy(m.attack, rng, game.tick)
  const engagedBefore = m.wasEngaging
  m.wasEngaging = engaging
  senseOf(p).enemyId = engaging && best ? best.id : -1
  if (engaging) {
    if (m.fightSince < 0 || game.tick - m.lastEngaged > FIGHT_GAP) m.fightSince = game.tick
    m.lastEngaged = game.tick
    m.lastFoe = best
    if (best) seeEnemy(m.chase, best.move.pos, game.tick)
  }
  let retreating = false
  const knifeOut = p.guns[p.slot]?.weaponId === 'knife'
  if (engaging && best) {
    const foe: Player = best
    // IsOutnumbered: friends seen in the last 3 s < enemies seen - 1 (cs_bot.cpp:659-673).
    const counts = watchCounts(m.watch, game.tick)
    const toMe =
      (Math.atan2(p.move.pos[1] - foe.move.pos[1], p.move.pos[0] - foe.move.pos[0]) * 180) / Math.PI
    const facing = Math.abs(wrap(foe.move.yaw - toMe)) < 90
    const moving = Math.hypot(p.move.vel[0], p.move.vel[1]) > 40
    atk = attackStep(
      m.attack,
      rng,
      game.tick,
      bestD,
      skill,
      p.guns[p.slot]?.weaponId === 'knife',
      facing,
      moving,
      {
        outnumbered: isOutnumbered(counts),
        outnumberedCount: outnumberedCount(counts),
        aggression: prof.aggression,
        sniper: weapon(p.guns[p.slot]?.weaponId ?? 'knife').cls === 'sniper',
        flatRange: Math.hypot(foe.move.pos[0] - p.move.pos[0], foe.move.pos[1] - p.move.pos[1]),
      },
    )
    retreating = game.tick < m.attack.retreatUntil
    if (retreating) forward = -1
    // The attack state decides at any range (cs_bot_attack.cpp:489-534): a bot that is not dodging stands and shoots, a
    // dodging one under skill 0.66 holds the range band. A knife bot runs at its victim (:225-262).
    if (!knifeOut || retreating) forward = atk.forward
    if (retreating) forward = -1
  }
  // Round-start safe time: nothing in sight, so the bot runs with the knife out. Seeing an enemy ends it.
  const safe = !engaging && game.tick < game.freezeUntilTick + safeTimeTicks(prof.aggression)
  // Camping: once per round, when safe time is over, a sniper carrier camps 10% of the time.
  if (
    game.tick >= game.freezeUntilTick + safeTimeTicks(prof.aggression) &&
    m.camp.round !== game.freezeUntilTick
  ) {
    m.camp = { round: game.freezeUntilTick, state: 'none', node: -1, until: 0 }
    const prim = p.guns[1]
    // Source: GetFriendsRemaining() && IsSniper() && roll < 10 (cs_bot_idle.cpp deathmatch branch); friends are
    // living teammates other than the bot (bot.cpp:429-454). [R]
    let friends = 0
    for (const o of game.players.values()) if (o.alive && o !== p && o.team === p.team) friends++
    if (friends > 0 && prim && weapon(prim.weaponId).cls === 'sniper' && rng.next() < CAMP_CHANCE) {
      const nav = navFor(game.map)
      const from = nav.nearest(p.move.pos, 96)
      const spot = from >= 0 ? campSpot(game.map, nav, roamPlan(nav), from, rng) : -1
      if (spot >= 0) m.camp = { ...m.camp, state: 'go', node: spot }
    }
  }
  if (engaging && m.camp.state !== 'none') m.camp.state = 'none'
  if (m.camp.state === 'go') {
    const np = navFor(game.map).nodes[m.camp.node]?.pos
    if (np && Math.hypot(np[0] - p.move.pos[0], np[1] - p.move.pos[1]) < 96) {
      m.camp.state = 'hold'
      m.camp.until = game.tick + campHoldTicks(rng)
    }
  }
  if (m.camp.state === 'hold' && game.tick >= m.camp.until) m.camp.state = 'none'
  // A hiding bot only reacts to a noise within 100 + 400 x aggression (cs_bot_listen.cpp:73); one it does react to ends the hold.
  if (m.camp.state === 'hold') {
    const n = reactedClue(freshHeard(p, game.tick), game.tick, prof.reactionTime)
    if (
      n &&
      hidingHearsNoise(
        Math.hypot(n.pos[0] - p.move.pos[0], n.pos[1] - p.move.pos[1], n.pos[2] - p.move.pos[2]),
        prof.aggression,
      )
    )
      m.camp.state = 'none'
  }
  const ambushHold = !engaging && (ambushing(m.attack, game.tick) || m.camp.state === 'hold')
  // A crouch-and-hold fight outlasts a lost sighting by the chase delay (cs_bot_attack.cpp:431-445): crouched and still.
  const linger =
    !engaging &&
    m.lastEngaged >= game.freezeUntilTick &&
    // The attack ends when the bot becomes aware of its enemy's death (cs_bot_attack.cpp:172-184), the same skill-based
    // window as the corpse engagement above; a death that was never stamped (no fight on) ends it at once.
    (m.lastFoe?.alive !== false ||
      (m.foeDiedAt >= 0 && !enemyDeathAware(m.foeDiedAt, game.tick, skill))) &&
    lingering(
      m.attack,
      game.tick,
      m.lastEngaged,
      prof.aggression,
      weapon(p.guns[p.slot]?.weaponId ?? 'knife').cls === 'sniper',
    )
  // A stationary hold is not stuck: the stuck-hop would send a bot at a bank into the pool.
  const unstick = game.tick < m.unstickUntil && !ambushHold && !linger
  // No enemy in sight: an unarmed bot with a free pickup in reach routes to it over the nav graph, otherwise it roams.
  let roamCmd: UserCmd | null = null
  // A jump edge in flight is finished by the follower even when an enemy shows up: combat movement in the air
  // zeroes steering, and the run-up falls short of the far side (void falls, seeds 3 and 9 of the in-world test).
  const midJump = m.roam.agent !== null && m.roam.agent.f.jt >= 0
  if (midJump || (!ambushHold && !linger && !retreating && (!engaging || knifeOut))) {
    let node = -1
    const nav = navFor(game.map)
    if (pickupGoal) node = nav.nearest(pickupGoal, 96)
    if (node < 0 && m.camp.state === 'go') node = m.camp.node
    // Hunt: go to where an enemy was last heard, then forget it. (Seen enemies are chased above.)
    const clue =
      node < 0 ? reactedClue(freshHeard(p, game.tick), game.tick, prof.reactionTime) : null
    if (clue) {
      if (
        Math.hypot(clue.pos[0] - p.move.pos[0], clue.pos[1] - p.move.pos[1]) < 96 &&
        Math.abs(clue.pos[2] - p.move.pos[2]) < 48
      )
        clearClue(p, clue)
      else node = nav.nearest(clue.pos, 160)
    }
    // Lost sight of an enemy for a few seconds: go to where he was last seen (cs_bot_attack.cpp:439-461) [R].
    if (node < 0) {
      const spot = chaseGoal(
        m.chase,
        p.move.pos,
        game.tick,
        p.move.ducked,
        m.lastFoe?.alive !== false,
        prof.aggression,
        weapon(p.guns[p.slot]?.weaponId ?? 'knife').cls === 'sniper',
      )
      if (spot) node = nav.nearest(spot, 160)
    }
    // Seen but no route to them: fight straight (the plain movement below), do not wander off.
    if (midJump || !engaging || node >= 0)
      roamCmd = roamStep(
        game.map,
        p.move,
        m.roam,
        game.tick,
        rng,
        node,
        dangerCost(dangerFor(game, p.team), nav, prof.aggression, game.tick),
        clearedFor(game, p.team),
      )
    // Fighting is its own state: the hunt give-up timer (cs_bot_hunt.cpp:49-58) only runs while roaming.
    else m.roam.huntSince = -1
  } else {
    // Camping, retreating and fighting are their own states in the source: not hunting.
    m.roam.huntSince = -1
  }
  const slot = p.slot
  let cmd: UserCmd = roamCmd ?? {
    forward: unstick ? 1 : ambushHold || linger ? 0 : forward,
    side: unstick ? m.strafeDir : ambushHold ? 0 : (atk?.side ?? 0),
    jump: unstick ? unstickJump(m, game.tick) : (atk?.jump ?? false),
    duck: !unstick && !ambushHold && (linger || (atk?.duck ?? false)),
    walk:
      engaging &&
      bestD > 700 &&
      skill > 0.4 &&
      game.tick >= m.mustRunUntil &&
      game.tick >= senseOf(p).forceRunUntil,
    yaw,
    pitch,
  }
  // The path step just ran: m_lookAheadAngle is written by UpdatePathMovement during THIS Update (cs_bot_pathfind.cpp:1458) and the Upkeeps
  // after it use that value, so the held yaw is this Update's route heading, not the previous Update's. [R]
  if (upkeep && !target && roamCmd && m.held) m.held = { ...m.held, aimYaw: roamCmd.yaw }
  // Body-block unstick: a bot on a route that keeps pushing into another player steps right, then backs off and replans.
  {
    let near = false
    // The nearest teammate in reach is who the pile tiebreak is against: the lower id yields (see below).
    let mateBlocker: Player | null = null
    for (const o of game.players.values()) {
      if (o === p || !o.alive) continue
      if (
        Math.hypot(o.move.pos[0] - p.move.pos[0], o.move.pos[1] - p.move.pos[1]) < JAM_RANGE &&
        Math.abs(o.move.pos[2] - p.move.pos[2]) < 72
      ) {
        near = true
        if (o.team === p.team && !mateBlocker) mateBlocker = o
      }
    }
    // An engaged bot pushing along the attack state's range band jams against a teammate the same way a routed one does.
    // An overlapped player's ground state is frozen (rig 12-04), so a grounded test alone leaves a frozen overlapped pair
    // with no jam and no tiebreak: a hull-overlapped mate in reach (the first in map order, not the nearest) counts as
    // routed whatever the ground state. [U]
    const overlapped = mateBlocker !== null && hullOverlap(mateBlocker.move.pos, p.move.pos)
    const routed = (roamCmd !== null || engaging) && !midJump && (p.move.onGround || overlapped)
    const speed = Math.hypot(p.move.vel[0], p.move.vel[1])
    const j = jamStep(m.jam, game.tick, routed && cmd.forward > 0, speed, near)
    if (routed && (j.side !== 0 || j.forward !== null)) {
      const f = j.forward ?? cmd.forward
      const sd = j.side !== 0 ? j.side : cmd.side
      // A sidestep or back-off must not walk the bot off a lip: floor 30u and 60u along the step. [U]
      const yr = (cmd.yaw * Math.PI) / 180
      const safe = (ff: number, ss: number) => {
        const wx = Math.cos(yr) * ff + Math.sin(yr) * ss
        const wy = Math.sin(yr) * ff - Math.cos(yr) * ss
        const wl = Math.hypot(wx, wy)
        const floor = (d: number) =>
          wl < 0.01 ||
          m.roam.probe(p.move.pos[0] + (wx / wl) * d, p.move.pos[1] + (wy / wl) * d, p.move.pos[2])
        return floor(30) && floor(60)
      }
      if (safe(f, sd)) cmd = { ...cmd, side: sd, forward: f }
    }
    // Pile tiebreak [U]: two teammates that end up overlapped (a slope or lane squeeze can leave their boxes 1u
    // inside each other) cannot move at all, and with a wall beside them the usual wiggle never jumps, so both sat
    // pushing for the rest of the round (seed 12). The lower id presses jump: the overlap escape (row 1.133) frees
    // it and the other keeps its own commands. No random choice, so the pile breaks the same way every time.
    if (routed && mateBlocker && p.id < mateBlocker.id && (j.side !== 0 || j.forward !== null)) {
      if (hullOverlap(mateBlocker.move.pos, p.move.pos)) cmd = { ...cmd, jump: true }
    }
    if (j.replan) {
      m.roam.agent = null
      m.roam.target = -1
    }
    // Anti-pile [U]: an engaged bot pushing the attack range band holds when a teammate at its shoulder is
    // nearer the enemy. Without it every teammate that sees the same distant enemy pushes into one pile, and
    // the sidestep spends the whole fight dissolving it.
    if (engaging && cmd.forward > 0 && best) {
      // bestD is 3D from the eye to the +48 sight point; the hold compares like with like: 2D feet distances.
      const myD = Math.hypot(best.move.pos[0] - p.move.pos[0], best.move.pos[1] - p.move.pos[1])
      for (const o of game.players.values()) {
        if (o === p || !o.alive || o.team !== p.team) continue
        const d = Math.hypot(o.move.pos[0] - p.move.pos[0], o.move.pos[1] - p.move.pos[1])
        if (d >= JAM_RANGE || Math.abs(o.move.pos[2] - p.move.pos[2]) >= 72) continue
        const oD = Math.hypot(best.move.pos[0] - o.move.pos[0], best.move.pos[1] - o.move.pos[1])
        if (oD < myD) {
          cmd = { ...cmd, forward: 0 }
          break
        }
      }
    }
  }
  // Movement outside the nav follower (combat strafing, off-graph fallback) has no edge context:
  // brake before momentum carries the bot off a floor, the same guard the follower uses.
  // Airborne outside the nav follower (after a dodge jump, or the hop when a crouch is released, issue 110): no
  // steering. The jump or hop already carries the bot, and air steering is what walks it off a bank.
  if (!roamCmd && !p.move.onGround && p.move.waterLevel === 0) cmd = { ...cmd, forward: 0, side: 0 }
  if (!roamCmd && p.move.onGround) {
    // A dodge jump carries its run speed through the air (about 0.8 s): do not jump unless the floor
    // is dry and solid along that whole flight.
    if (cmd.jump) {
      const jy = (cmd.yaw * Math.PI) / 180
      const jvx =
        Math.hypot(p.move.vel[0], p.move.vel[1]) > 40
          ? p.move.vel[0]
          : Math.cos(jy) * cmd.forward + Math.sin(jy) * cmd.side
      const jvy =
        Math.hypot(p.move.vel[0], p.move.vel[1]) > 40
          ? p.move.vel[1]
          : Math.sin(jy) * cmd.forward - Math.cos(jy) * cmd.side
      const jl = Math.hypot(jvx, jvy)
      if (jl > 0.01) {
        for (let d = 40; d <= 240; d += 40) {
          const jx = p.move.pos[0] + (jvx / jl) * d
          const jyy = p.move.pos[1] + (jvy / jl) * d
          if (!m.roam.probe(jx, jyy, p.move.pos[2])) {
            cmd = { ...cmd, jump: false }
            break
          }
        }
      }
    }
    // In the air the bot cannot steer, so it drifts the way it took off: a jump also needs floor all around.
    if (cmd.jump && !jumpRingClear(m.roam.probe, p.move.pos)) cmd = { ...cmd, jump: false }
    const sp = Math.hypot(p.move.vel[0], p.move.vel[1])
    if (edgeBrakeOn() && sp > 40) {
      const L = Math.min(34, Math.max(10, sp * 0.16))
      const px = p.move.pos[0] + (p.move.vel[0] / sp) * L
      const py = p.move.pos[1] + (p.move.vel[1] / sp) * L
      if (!m.roam.probe(px, py, p.move.pos[2]))
        cmd = {
          ...cmd,
          yaw: (Math.atan2(p.move.vel[1], p.move.vel[0]) * 180) / Math.PI,
          forward: -1,
          side: 0,
          jump: false,
        }
    }
    // A slow or standing bot has no momentum to brake, but its command still walks it off: probe the way
    // it is about to move and hold still when there is no floor there.
    const yr = (cmd.yaw * Math.PI) / 180
    const wx = Math.cos(yr) * cmd.forward + Math.sin(yr) * cmd.side
    const wy = Math.sin(yr) * cmd.forward - Math.cos(yr) * cmd.side
    const wl = Math.hypot(wx, wy)
    const ahead = (d: number): [number, number] => [
      p.move.pos[0] + (wx / wl) * d,
      p.move.pos[1] + (wy / wl) * d,
    ]
    // Hold still rather than step off a floor. [U] (the lip guard, row 1.223 decision pending)
    if (wl > 0.01 && !m.roam.probe(ahead(30)[0], ahead(30)[1], p.move.pos[2]))
      cmd = { ...cmd, forward: 0, side: 0, jump: false }
  }
  // Stuck monitor and wiggle [R] (botstuck.ts). Done last so it overrides the route command, as the reference does, but
  // not mid-jump, not in the air, and only with floor all round (a wiggle step or jump must not carry a bot off a lip).
  // A bot that is not trying to move (a camper holding its spot) cannot be stuck: it would only wiggle off its post. [U]
  // Attacking resets the monitor every tick: OnEnter, OnUpdate and OnExit of the attack state call ResetStuckMonitor
  // (cs_bot_attack.cpp:47, :158-159 "can't be stuck while attacking", :573). The exit tick is the first tick after the fight.
  const attackTick = engaging || engagedBefore
  const tryingToMove = !attackTick && (cmd.forward !== 0 || cmd.side !== 0 || m.stuck.stuck)
  if (!tryingToMove) resetStuck(m.stuck, p.move.pos)
  const wg = tryingToMove
    ? stuckStep(m.stuck, game.tick, p.move.pos, p.move.ducked, !p.move.onGround, rng)
    : null
  const wiggling = wg && m.jam.phase === 'none' && !midJump && p.move.onGround
  if (wg && wiggling && floorRingClear(m.roam.probe, p.move.pos))
    cmd = { ...cmd, forward: wg.forward, side: wg.side, jump: wg.jump }
  // A look-at (botlook.ts) turns the view toward a spot while the walk keeps its world direction. Enemies in view win.
  if (!engaging) {
    // Looking around (botaround.ts): noises, where an enemy just was, glances along the route.
    lookAround(
      m.around,
      m.look,
      {
        tick: game.tick,
        eye,
        pos: p.move.pos,
        skill,
        heard: reactedClue(senseOf(p).heard, game.tick, prof.reactionTime),
        attacking: m.fightSince >= 0 && game.tick - m.lastEngaged <= FIGHT_GAP,
        enemy: m.lastFoe && m.lastFoe.alive !== false ? m.lastFoe.move.pos : null,
        chase: m.chase,
        graph: navFor(game.map),
        clear: (to) => {
          const d = Math.hypot(to[0] - eye[0], to[1] - eye[1], to[2] - eye[2])
          return (
            game.map.world.raycast(
              eye,
              [(to[0] - eye[0]) / d, (to[1] - eye[1]) / d, (to[2] - eye[2]) / d],
              d,
            ) >=
            d - 1
          )
        },
      },
      rng,
    )
    // The look-at machine is Upkeep content (cs_bot_update.cpp:122-175): it advances on the Upkeep frame by the ticks since the last one
    // and its yaw is held until the next. The walk keeps its world direction every tick.
    if (upkeep) {
      const span = Math.max(1, game.tick - m.lastUpkeep)
      m.lookHeld = lookYaw(m.look, eye, p.input.cmd.yaw, turn * span, game.tick, cmd.yaw)
    }
    if (m.lookHeld !== null && m.look.spot !== null) cmd = { ...cmd, ...keepWalk(cmd, m.lookHeld) }
  } else {
    m.look.spot = null
    m.look.ret = false
    m.lookHeld = null
  }
  if (upkeep) m.lastUpkeep = game.tick
  // Panic [R] (CCSBot::TakeDamage cs_bot.cpp:100-165, Panic :443-500, botpanic.ts): hurt by an enemy it cannot see.
  // The hit is consumed whether or not it causes a panic. While attacking in view, the look below is dropped at once [U].
  if (p.lastAttackedTick > m.panic.seenHit) {
    m.panic.seenHit = p.lastAttackedTick
    const att = game.players.get(p.lastAttackerId)
    if (att?.alive && att.team !== p.team) {
      const visible = attackerSeen(game, eye, p.move.yaw, att)
      const fighting = engaging || (m.fightSince >= 0 && game.tick - m.lastEngaged <= FIGHT_GAP)
      if (
        shouldPanic(
          {
            surprised: isSurprised(m.panic, game.tick),
            isNewHit: true,
            attackerVisible: visible,
            attacking: fighting,
            enemyVisible: engaging,
            skill,
          },
          rng,
        )
      ) {
        const spot = panicSpot(p.move.pos, p.move.yaw, att.move.pos, skill, rng)
        m.panic.delay = Math.round(rng.range(0.1, 0.2) * TICK_RATE)
        m.panic.surprisedAt = game.tick
        setLook(m.look, spot, game.tick + 2 * TICK_RATE) // duration 0: ends on arrival; the 2 s cap is ours [U]
      }
    }
  }
  // The stun: no first shot until rand(0.1, 0.2) s after the enemy was acquired (cs_bot_weapon.cpp:51).
  const acquired = acquiredFor(m.acquire, game.tick)
  const stunOk = acquired >= 0 && acquired >= surpriseDelayTicks(m.panic, game.tick)
  if (engaging && reacted && stunOk) clearSurprise(m.panic)
  // Reload and rearm [R] (CCSBot::ReloadCheck, cs_bot_update.cpp:545-552): botreload.ts.
  const cur0 = p.guns[p.slot]
  const sinceSaw = game.tick - m.lastSaw
  // [U] IsAttacking (m_isAttacking: set at Attack() entry, cleared when the attack state exits) has no counterpart here: the sim calls a bot
  // attacking while it engages or within FIGHT_GAP ticks of the last engagement.
  const attacking = engaging || (m.fightSince >= 0 && game.tick - m.lastEngaged <= FIGHT_GAP)
  let enemiesRemaining = 0
  for (const o of game.players.values()) if (o.alive && o.team !== p.team) enemiesRemaining++
  const side0 = p.guns[2]
  const reloading0 = !!cur0 && (cur0.reloadDoneTick > 0 || cur0.shellState !== 0)
  const act = cur0
    ? reloadDecision({
        enemiesRemaining,
        reloading: reloading0,
        clip: cur0.ammo,
        clipMax: weapon(cur0.weaponId).mag,
        isPistol: p.slot === 2,
        isAwp: cur0.weaponId === 'awp',
        pistolHasAmmo: !!side0 && (side0.ammo > 0 || side0.reserve > 0),
        skill,
        attacking,
        sinceSawEnemy: sinceSaw,
        equipOk: equipAllowed(game.tick - m.equipAt),
      })
    : 'none'
  if (act === 'pistol') {
    m.pistolHold = true
    m.equipAt = game.tick // DoEquip restarts the equip timer
  }
  // Hide-to-reload retreat (ReloadCheck tail, cs_bot_weapon.cpp:738-757): after a reload starts, a bot
  // with recently-seen nearby enemies rolls hideChance and, within 5 s of the last sighting, searches
  // the nav hiding spots (the arena's list is loaded from the rig export, scripts/gen-hiding-spots.mjs). The
  // search runs and draws its random pick like the source, but the IgnoreEnemies(10 s) + Run + Hide tail is
  // not ported on this path (the replica has no Hide state here, row 1.192): the result is not used.
  if (act === 'reload') {
    const nearby = Math.min(enemiesRemaining, watchCounts(m.watch, game.tick).enemies)
    if (hideToReloadWantsSpot(nearby, skill, sinceSaw, () => rng.next())) {
      findNearbyRetreatSpot(
        spotsInReach(
          game.map.navAreas,
          game.map.hidingSpots,
          game.map.hidingSpotAreas,
          p.move.pos,
          null,
          RETREAT_RANGE,
        ),
        p.move.pos,
        (pos) => {
          const candidates: { pos: Vec3; isSelf: boolean }[] = []
          for (const o of game.players.values()) {
            if (!o.alive) continue
            candidates.push({ pos: o.move.pos, isSelf: o === p })
          }
          return spotOccupied(candidates, pos)
        },
        (pos) => {
          for (const o of game.players.values()) {
            if (!o.alive || o.team === p.team) continue
            const eye = game.eyePos(o)
            const d = Math.hypot(pos[0] - eye[0], pos[1] - eye[1], pos[2] - eye[2])
            if (d <= 0) return true
            const dir: Vec3 = [(pos[0] - eye[0]) / d, (pos[1] - eye[1]) / d, (pos[2] - eye[2]) / d]
            if (game.map.world.raycast(eye, dir, d) >= d) return true
          }
          return false
        },
        (pos) => {
          const living: { pos: Vec3; isEnemy: boolean }[] = []
          for (const o of game.players.values()) {
            if (o.alive) living.push({ pos: o.move.pos, isEnemy: o.team !== p.team })
          }
          return spotClosestToEnemy(living, pos)
        },
        (n) => Math.floor(rng.next() * n),
      )
    }
  }
  const prim0 = p.guns[1]
  if (m.pistolHold && (!prim0 || !side0)) m.pistolHold = false
  else if (
    m.pistolHold &&
    prim0 &&
    shouldRearm(
      p.slot === 2,
      reloading0,
      prim0.ammo > 0 || prim0.reserve > 0,
      sinceSaw,
      equipAllowed(game.tick - m.equipAt),
    )
  ) {
    m.pistolHold = false
    m.equipAt = game.tick // EquipBestWeapon equips the primary (DoEquip)
  }
  // Out of ammo, or on the knife when not safe: EquipBestWeapon (cs_bot_update.cpp:536-544), row 1.221.
  const equipChoice = equipBestDecision({
    safe,
    activeOutOfAmmo: !!cur0 && cur0.ammo === 0 && cur0.reserve <= 0,
    usingKnife: p.slot === 3,
    primaryAny: !!prim0 && (prim0.ammo !== 0 || prim0.reserve > 0),
    pistolAny: !!side0 && (side0.ammo !== 0 || side0.reserve > 0),
    equipOk: equipAllowed(game.tick - m.equipAt),
  })
  if (equipChoice === 'primary') {
    m.pistolHold = false
    m.knifeHold = false
    m.equipAt = game.tick
  } else if (equipChoice === 'pistol') {
    m.pistolHold = true
    m.knifeHold = false
    m.equipAt = game.tick
  } else if (equipChoice === 'knife') m.knifeHold = true
  // Sniper rifle [R] (botsnipe.ts): scope before firing, wait for the zoom, fire only when still, pistol when too close,
  // pre-zoom while holding a camp spot, unscope when the fight is over.
  const gun0 = p.guns[p.slot]
  const sniper = !!gun0 && weapon(gun0.weaponId).cls === 'sniper'
  let wantScope = false
  let scopeWait = false
  let holdStill = false
  if (sniper && gun0) {
    const level = gun0.scoped
    if (engaging && best) {
      const range = Math.hypot(
        best.move.pos[0] - p.move.pos[0],
        best.move.pos[1] - p.move.pos[1],
        best.move.pos[2] - p.move.pos[2],
      )
      if (sniperTooClose(range)) {
        if (side0 && (side0.ammo > 0 || side0.reserve > 0) && equipAllowed(game.tick - m.equipAt)) {
          m.pistolHold = true
          m.equipAt = game.tick
        }
      } else {
        // No dodging with a sniper rifle (cs_bot_attack.cpp:489) and it does not close in: it stands and shoots.
        holdStill = true
        if (gun0.resumeScope !== 0) {
          m.scopeAt = game.tick
        } else if (level === 0 && needsZoomToggle(true, range, level)) {
          wantScope = true
          m.scopeAt = game.tick
        }
      }
      if (game.tick - m.scopeAt < scopeWaitTicks(prof.reactionTime)) scopeWait = true
    } else if (!attacking && m.camp.state !== 'hold') {
      if (level !== 0) wantScope = true
    } else if (!attacking) {
      // IsViewMoving reads the look spring's velocities (m_lookYawVel / m_lookPitchVel, deg/s), which only Upkeep changes [R].
      const moving = viewMoving(m.spring.yawVel, m.spring.pitchVel)
      const rad = (pitch * Math.PI) / 180
      const yr = (yaw * Math.PI) / 180
      const dir: Vec3 = [Math.cos(rad) * Math.cos(yr), Math.cos(rad) * Math.sin(yr), -Math.sin(rad)]
      const range = Math.min(10000, game.map.world.raycast(eye, dir, 10000))
      wantScope = preZoomToggle(skill, notMoving(p.move.vel), moving, range, level)
    }
  }
  if (holdStill) cmd = { ...cmd, forward: 0, side: 0, jump: false }
  // The aim gate (cs_bot_weapon.cpp:61-79): yaw error against cos(atan(halfSize / 2D range to the aim spot)), row 1.213 [R].
  const aimRange2d = spot
    ? Math.hypot(spot[0] + lead[0] - p.move.pos[0], spot[1] + lead[1] - p.move.pos[1])
    : best
      ? Math.hypot(best.move.pos[0] - p.move.pos[0], best.move.pos[1] - p.move.pos[1])
      : 0
  const onAim = aimGateForClass(
    Math.abs(wrap(aimYaw - cmd.yaw)),
    aimRange2d,
    gun0 ? weapon(gun0.weaponId).cls : undefined,
  )
  // Knife branch of FireWeaponAtEnemy (row 1.198 [R]): inside 75 (2D to the aim spot) the bot forces running, then backstabs a
  // prey facing away or rolls 33.3 percent secondary, else primary. `facing` is IsPlayerFacingMe (bot.h:400) on the origin
  // vectors with the prey's view yaw plus its active gun's punch yaw.
  let knifeAct: 'primary' | 'secondary' | null = null
  if (
    best &&
    spot &&
    engaging &&
    reacted &&
    stunOk &&
    p.guns[slot]?.weaponId === 'knife' &&
    game.tick > m.fireAt &&
    onAim
  ) {
    const r2 = Math.hypot(spot[0] - p.move.pos[0], spot[1] - p.move.pos[1])
    const facingMe = preyFacingBot(
      best.move.yaw,
      best.guns[best.slot]?.punchYaw ?? 0,
      best.move.pos[0] - p.move.pos[0],
      best.move.pos[1] - p.move.pos[1],
    )
    knifeAct = knifeAttack(r2, facingMe, rng)
    if (r2 < KNIFE_RANGE) m.mustRunUntil = game.tick + KNIFE_FORCE_RUN_SECONDS * TICK_RATE
  }
  if (knifeAct === 'secondary') wantScope = true
  // Silencer check [R] (cs_bot_weapon.cpp:760-800, botsilencer.ts): attack2 on the m4a1 or usp toggles it. The secondary timer is
  // the gun's nextSecondaryTick and the deploy gate [U]; the replica has no shield and no bomb defusing, so those gates are off.
  const sgun = p.guns[p.slot]
  if (
    sgun?.weaponId &&
    weapon(sgun.weaponId).silencer &&
    silencerDecision({
      defusing: false,
      reloading: reloading0,
      attacking,
      hasSilencerWeapon: true,
      sinceSawEnemy: sinceSaw,
      nearbyEnemies: Math.min(enemiesRemaining, watchCounts(m.watch, game.tick).enemies),
      secondaryReady: game.tick >= sgun.nextSecondaryTick && game.tick >= sgun.deployUntilTick,
      silencerOn: sgun.silenced,
      prefersSilencer: prof.prefersSilencer === true,
      skill,
      hasShield: false,
    }) === 'toggle'
  )
    wantScope = true
  const scopeNow = wantScope && !m.scopeSent // attack2 acts on the press edge
  m.scopeSent = scopeNow
  // Do not move while reloading unless an enemy is in view (cs_bot_update.cpp:789). A jump edge in flight is exempt: the edges
  // are our own layer [U] (the reference bot has none, so this exemption has no oracle counterpart), and zeroing the run eats the
  // press at jumpAt while the follower's tick counter keeps running, so the bot runs off the lip without jumping.
  if (reloading0 && !engaging && !midJump) {
    resetStuck(m.stuck, p.move.pos)
    cmd = { ...cmd, forward: 0, side: 0, jump: false }
  }
  p.input = {
    hold: p.input.hold,
    dt: p.input.dt,
    cmd,
    fire:
      p.guns[slot]?.weaponId === 'knife'
        ? knifeAct === 'primary'
        : engaging &&
          reacted &&
          stunOk &&
          // FireWeaponAtEnemy (cs_bot_weapon.cpp:56-61): no trigger while reloading or with an empty clip, so the
          // room's dry-fire lock never blocks the reload start (row 1.233).
          !reloading0 &&
          (cur0?.ammo ?? 0) !== 0 &&
          !scopeWait &&
          (!sniper || notMoving(p.move.vel)) &&
          game.tick > m.fireAt && // strict, as the source (gpGlobals->time > m_fireWeaponTimestamp)
          onAim,
    // [U] Source: IN_RELOAD is held level-triggered and ReloadCheck re-calls it each update (game_shared/bot/bot.cpp:204),
    // so a refused try is retried one frame later. The room starts a reload on the rising edge only (game.ts:917), so the
    // sim alternates press and release: the retry costs 2 ticks, not 1 frame. A refused first try (mid attack cycle,
    // deploy gate) is retried on the next edge instead of never (row 1.233, hunt seed 105).
    reload: act === 'reload' && !p.prevReload,
    scope: scopeNow,
    slot:
      (safe && knifeOutInSafeTime(skill)) || m.knifeHold
        ? 3
        : m.pistolHold
          ? p.slot === 2
            ? 0
            : 2
          : p.slot === 3
            ? p.guns[1]
              ? 1
              : 2
            : p.guns[1] && p.slot !== 1
              ? 1
              : 0,
    viewTick: game.tick,
  }
  // IN_ATTACK is set by this Update (PrimaryAttack) and held; StartRapidFire only for a pistol at skill > 0.75 through the on-target branch
  // (cs_bot_weapon.cpp:124-134), cleared by the attack state's next Update (cs_bot_attack.cpp:160) [R].
  m.attackBtn = p.input.fire
  m.rapid =
    p.input.fire &&
    p.guns[slot]?.weaponId !== 'knife' &&
    weapon(p.guns[slot]?.weaponId ?? 'knife').cls === 'pistol' &&
    skill > 0.75
  if (fireSite)
    fireSite({
      tick: game.tick,
      bot: p.id,
      engaging,
      recogOk:
        m.recogSince >= 0 && game.tick - m.recogSince > Math.round(prof.reactionTime * TICK_RATE),
      attackDelayOk: attackDelayElapsed(
        m.acquire,
        game.tick,
        Math.round(prof.attackDelay * TICK_RATE),
        m.recogSince,
        Math.round(prof.reactionTime * TICK_RATE),
      ),
      foe: m.acquire.foe,
      acquireAt: m.acquire.at,
      surpriseOk: stunOk,
      fireTimeOk: game.tick > m.fireAt,
      reloading: reloading0,
      clipEmpty: (cur0?.ammo ?? 0) === 0,
      scopeWait,
      sniper,
      sniperMoving: sniper && !notMoving(p.move.vel),
      knife: p.guns[slot]?.weaponId === 'knife',
      knifeAct,
      aimYawErr: Math.abs(wrap(aimYaw - cmd.yaw)),
      aimRange2d,
      onAim,
      viewYaw: cmd.yaw,
      aimYaw,
      // copies: the listener gets no live reference into m.held
      spot: spot ? [spot[0], spot[1], spot[2]] : null,
      lead: [lead[0], lead[1], lead[2]],
      aiming: m.aimTarget !== null,
      fired: p.input.fire,
    })
  // The shot just allowed sets the wait before the next (cs_bot_weapon.cpp:119-171).
  const firing = p.guns[slot]
  if ((p.input.fire || knifeAct === 'secondary') && best && firing) {
    const cls = weapon(firing.weaponId).cls
    m.fireAt =
      game.tick +
      fireDelayTicks(
        { pistol: cls === 'pistol', sniper: cls === 'sniper', lmg: cls === 'lmg' },
        skill,
        Math.hypot(best.move.pos[0] - p.move.pos[0], best.move.pos[1] - p.move.pos[1]),
        rng,
      )
  }
}

/** Turn a bot's view toward `spot` (for `ticks` ticks at most) while it keeps walking where it was going. */
export function lookAtSpot(p: Player, spot: Vec3, tick: number, ticks: number): void {
  const m = mem.get(p)
  if (m) setLook(m.look, spot, tick + ticks)
}
