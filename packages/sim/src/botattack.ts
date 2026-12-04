import { TICK_RATE } from './constants'
import type { Rng } from './rng'

/**
 * Combat movement for a bot that sees its enemy. Numbers are our own tuning [U] shaped by the relayed
 * reference rows in docs/specs/004-bot-navigation.md: dodge chance scales with skill (doubled for knife users),
 * a move state lasts 0.3 to 1 s, no dodging beyond 2000u, crouch-holds only while standing still.
 * Parity with the relayed [R] rows: dodge and crouch-hold are rolled once per fight, a state never repeats the one before,
 * a jump is only in the first dodge state, no dodging while the enemy faces away.
 */
export const DODGE_MAX_RANGE = 2000
export const CROUCH_FAR = 750
export const WANT_RANGE = 400
export const RANGE_BAND = 125
const AGGRESSION = 0.5

/** A fight is a run of ticks with the enemy in sight; a gap longer than this starts a new one. */
const FIGHT_GAP = 20
export const JUMP_MIN_SKILL = 0.5
export const JUMP_CHANCE = 1 / 3
export const BAND_SKILL = 0.66

export interface AttackMem {
  until: number
  start: number
  side: number
  jump: boolean
  duck: boolean
  lastTick: number
  dodges: boolean
  crouchHold: boolean
  states: number
}
export const newAttack = (): AttackMem => ({
  until: 0,
  start: 0,
  side: 0,
  jump: false,
  duck: false,
  lastTick: -1000,
  dodges: false,
  crouchHold: false,
  states: 0,
})

export interface AttackMove {
  forward: number
  side: number
  jump: boolean
  duck: boolean
}

/**
 * One tick of combat movement. `facing` is whether the enemy looks toward the bot (no dodging when it does not); `moving` is whether the bot has speed (jumps need it).
 * The enemy is in sight whenever this runs, so the clear-trace condition of a crouch-hold always holds.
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
): AttackMove {
  if (tick - a.lastTick > FIGHT_GAP) {
    // New fight: roll the dodge and the crouch-hold once.
    a.dodges = rng.next() < Math.min(1, 0.8 * skill * (knife ? 2 : 1))
    a.crouchHold = !a.dodges && rng.next() < (dist > CROUCH_FAR ? 0.5 : 0.2 * (1 - AGGRESSION))
    a.states = 0
    a.until = 0
    a.side = 0
    a.jump = false
  }
  a.lastTick = tick
  if (tick >= a.until) {
    a.start = tick
    a.until = tick + Math.round(rng.range(0.3, 1) * TICK_RATE)
    const prevSide = a.side
    a.side = 0
    a.jump = false
    if (a.dodges && dist <= DODGE_MAX_RANGE && facing) {
      if (a.states === 0 && skill > JUMP_MIN_SKILL && moving && rng.next() < JUMP_CHANCE)
        a.jump = true
      else a.side = prevSide === 0 ? (rng.next() < 0.5 ? -1 : 1) : -prevSide
    }
    a.states++
  }
  a.duck = a.crouchHold
  let forward = 0
  if (!a.crouchHold && skill < BAND_SKILL) {
    if (dist > WANT_RANGE + RANGE_BAND) forward = 1
    else if (dist < WANT_RANGE - RANGE_BAND) forward = -1
  }
  // A jump is one press at the start of its state, not held.
  return { forward, side: a.side, jump: a.jump && tick === a.start, duck: a.duck }
}
