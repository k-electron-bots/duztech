import { TICK_RATE } from './constants'
import type { Rng } from './rng'

/**
 * Combat movement for a bot that sees its enemy: CSBot AttackState (states/cs_bot_attack.cpp, read 12-04, spec 010 B1).
 * [R] source-read, replica ported, independent verification pending. Rules per fight (Enter, :40-139): pinned-down time
 * 7 to 10 s; crouch-hold chance 50 (sniper, or beyond 750u) else 20 x (1 - aggression), never with a knife; dodge chance
 * 80 x skill (x2 knife, 100 when skill > 0.5 and outnumbered); coward when a roll beats the aggression. Per tick (:188-199,
 * :489-534): retreat when the retreat timer is out and (pinned, or outnumbered and coward, or outnumbered by 2+ with
 * aggression under 1); the range band and the dodge states run only inside the dodge block (dodging, not a sniper, not
 * crouch-holding); states are steady, left, right (never the current one), jump only first, skill > 0.5, 33.3%, moving;
 * each lasts 0.3 to 1 s; no dodging beyond 2000u or when the enemy faces away.
 * [U] retreat is "back up for the timer" (the source walks to a hiding spot; that walk is not ported on this path, row 1.192); a jump is one press
 * at the start of its state (the source calls Jump every frame); the do-while that picks a state different from the current one
 * is bounded at 16 draws and then steps to the next state (the source loop cannot end with a constant rng; never hit with a real one).
 */
export const DODGE_MAX_RANGE = 2000
export const CROUCH_FAR = 750
export const WANT_RANGE = 400
/**
 * Per-bot desired combat range: CCSBot::Initialize rolls m_combatRange = RANDOM_FLOAT(325, 425) once per bot
 * (cs_bot_init.cpp:161) [R]. Drawn from a stateless hash of the game seed and the player id so it shifts no rng stream;
 * the source uses the engine rng, so only the distribution is matched. [U]
 */
export function combatRangeFor(seed: number, id: number): number {
  let h = (Math.imul(seed | 0, 0x9e3779b1) ^ Math.imul(id | 0, 0x85ebca6b)) >>> 0
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d) >>> 0
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b) >>> 0
  h = (h ^ (h >>> 16)) >>> 0
  return 325 + (h / 4294967296) * 100
}
export const RANGE_BAND = 125
const AGGRESSION = 0.5

/** A fight is a run of ticks with the enemy in sight; a gap longer than this starts a new one. */
export const FIGHT_GAP = 20
export const JUMP_MIN_SKILL = 0.5
/** 33.3 percent (cs_bot_attack.cpp:523). */
export const JUMP_CHANCE = 0.333
export const BAND_SKILL = 0.66

export interface AttackMem {
  /** Desired range between this bot and its enemy during gunplay (m_combatRange); the band is this +/- RANGE_BAND. */
  combatRange: number
  /** Tick the current dodge state began (a jump presses once on this tick). */
  start: number
  /** Tick the next dodge state is chosen (0: now). */
  nextDodgeAt: number
  /** 0 steady, 1 left, 2 right, 3 jump (DodgeStateType). */
  dodgeState: number
  firstDodge: boolean
  side: number
  jump: boolean
  duck: boolean
  lastTick: number
  dodges: boolean
  crouchHold: boolean
  coward: boolean
  /** Tick after which the fight counts as pinned down (m_pinnedDownTimestamp). */
  pinnedAt: number
  /** The retreat timer: retreating while tick is below it (m_retreatTimer). */
  retreatUntil: number
  ambushUntil: number
}
export const newAttack = (combatRange = WANT_RANGE): AttackMem => ({
  combatRange,
  start: 0,
  nextDodgeAt: 0,
  dodgeState: 0,
  firstDodge: true,
  side: 0,
  jump: false,
  duck: false,
  lastTick: -1000,
  dodges: false,
  crouchHold: false,
  coward: false,
  pinnedAt: 0,
  retreatUntil: 0,
  ambushUntil: 0,
})

/** Facts about the fight the caller knows. */
export interface FightCtx {
  /** CCSBot::IsOutnumbered: friends seen in the last 3 s < enemies seen - 1 (botwatch.ts). */
  outnumbered: boolean
  /** CCSBot::OutnumberedCount; 1 when outnumbered and not given. */
  outnumberedCount?: number
  /** The bot's aggression 0..1 (default 0.5). */
  aggression?: number
  /** Holding a sniper rifle: crouches half the time, never dodges. */
  sniper?: boolean
  /** Flat (Length2D) origin distance to the enemy: the dodge block's range (cs_bot_attack.cpp:492). Defaults to dist. */
  flatRange?: number
  /** False while the enemy is out of view: the band then applies at any skill (cs_bot_attack.cpp:501). Default true. */
  visible?: boolean
}

/** The enemy slipped out of sight: about a third of the time hold still and wait for it (3 to 15 s). */
export function loseEnemy(a: AttackMem, rng: Rng, tick: number): void {
  if (rng.next() < 1 / 3) a.ambushUntil = tick + Math.round(rng.range(3, 15) * TICK_RATE)
}
export const ambushing = (a: AttackMem, tick: number): boolean => tick < a.ambushUntil

/**
 * How long a crouch-and-hold fight outlasts the last sighting: the chase delay chaseTime = 2 + 2 x (1 - aggression) s, +3 s
 * with a sniper rifle, else +1 s while crouching (cs_bot_attack.cpp:431-445). Until then the attack state keeps running:
 * the bot stays crouched and still (the posture only changes in OnExit, :565-572, or StandUp, :407).
 */
export const crouchLingerTicks = (aggression = AGGRESSION, sniper = false): number =>
  Math.round((2 + 2 * (1 - aggression) + (sniper ? 3 : 1)) * TICK_RATE)

/**
 * How long the attack state outlasts the last sighting before it switches to the last known position:
 * chaseTime = 2 + 2 x (1 - aggression) s, +3 sniper, else +1 crouching (cs_bot_attack.cpp:439-446).
 */
export const unseenFightTicks = (
  aggression = AGGRESSION,
  sniper = false,
  crouching = false,
): number => Math.round((2 + 2 * (1 - aggression) + (sniper ? 3 : crouching ? 1 : 0)) * TICK_RATE)

/** True while a crouch-hold bot that lost sight of its enemy still holds position crouched (no retreat; an ambush-hide is its own hold, bot.ts ambushHold, and stands). */
export const lingering = (
  a: AttackMem,
  tick: number,
  lastEngaged: number,
  aggression = AGGRESSION,
  sniper = false,
): boolean =>
  a.duck && tick >= a.retreatUntil && tick - lastEngaged <= crouchLingerTicks(aggression, sniper)

export interface AttackMove {
  forward: number
  side: number
  jump: boolean
  duck: boolean
}

/**
 * One tick of combat movement. `facing` is whether the enemy looks toward the bot (no dodging when it does not); `moving` is whether the bot has speed (jumps need it).
 * The enemy is in sight whenever this runs.
 */
export function attackStep(
  a: AttackMem,
  rng: Rng,
  tick: number,
  dist: number,
  skill: number,
  knife: boolean,
  facing = true,
  moving = true,
  ctx?: FightCtx,
): AttackMove {
  const aggression = ctx?.aggression ?? AGGRESSION
  const outnumbered = ctx?.outnumbered ?? false
  const sniper = ctx?.sniper ?? false
  const flat = ctx?.flatRange ?? dist
  if (tick - a.lastTick > FIGHT_GAP) {
    // Enter (cs_bot_attack.cpp:40-139).
    a.pinnedAt = tick + Math.round(rng.range(7, 10) * TICK_RATE)
    const crouchChance = sniper || dist > CROUCH_FAR ? 50 : 20 * (1 - aggression)
    a.crouchHold = !knife && rng.next() * 100 < crouchChance
    let dodgeChance = 80 * skill * (knife ? 2 : 1)
    if (skill > JUMP_MIN_SKILL && outnumbered) dodgeChance = 100
    a.dodges = rng.next() * 100 < dodgeChance
    a.coward = rng.next() * 100 > 100 * aggression
    a.firstDodge = true
    a.nextDodgeAt = 0
    a.dodgeState = 0
    a.side = 0
    a.jump = false
  }
  a.lastTick = tick
  const outCount = ctx?.outnumberedCount ?? (outnumbered ? 1 : 0)
  if (tick >= a.retreatUntil) {
    const pinned = tick > a.pinnedAt
    if (pinned || (outnumbered && a.coward) || (outCount >= 2 && aggression < 1))
      a.retreatUntil = tick + Math.round(rng.range(3, 15) * TICK_RATE)
  }
  const retreating = tick < a.retreatUntil
  a.side = 0
  a.jump = false
  let forward = 0
  if (retreating) {
    a.dodgeState = 0
    forward = -1
  } else if (a.dodges && !sniper && !a.crouchHold) {
    // The dodge block (:489-534): the range band and the dodge states.
    if (skill < BAND_SKILL || ctx?.visible === false) {
      const mid = a.combatRange
      if (flat > mid + RANGE_BAND) forward = 1
      else if (flat < mid - RANGE_BAND) forward = -1
    }
    if (flat > DODGE_MAX_RANGE || !facing) {
      a.dodgeState = 0
      a.nextDodgeAt = 0
    } else if (tick >= a.nextDodgeAt) {
      let next = 0
      for (let tries = 0; tries < 16; tries++) {
        if (a.firstDodge && skill > JUMP_MIN_SKILL && rng.next() < JUMP_CHANCE && moving)
          next = Math.min(3, Math.floor(rng.next() * 4))
        else next = Math.min(2, Math.floor(rng.next() * 3))
        if (a.firstDodge || next !== a.dodgeState) break
        if (tries === 15) next = (a.dodgeState + 1) % 3
      }
      a.dodgeState = next
      a.start = tick
      a.nextDodgeAt = tick + Math.round(rng.range(0.3, 1) * TICK_RATE)
      a.firstDodge = false
    }
    if (a.dodgeState === 1) a.side = -1
    else if (a.dodgeState === 2) a.side = 1
    // A jump is one press at the start of its state, not held.
    else if (a.dodgeState === 3) a.jump = tick === a.start
  }
  a.duck = a.crouchHold && !retreating
  return { forward, side: a.side, jump: a.jump, duck: a.duck }
}
