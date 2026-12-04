import { TICK_RATE } from './constants'
import type { Rng } from './rng'

/**
 * Combat movement for a bot that sees its enemy. Numbers are our own tuning [U] shaped by the relayed
 * reference rows in docs/specs/004-bot-navigation.md: dodge chance scales with skill (doubled for knife users),
 * a move state lasts 0.3 to 1 s, no dodging beyond 2000u, crouch-holds only while standing still.
 */
export const DODGE_MAX_RANGE = 2000
export const CROUCH_FAR = 750
export const WANT_RANGE = 400
export const RANGE_BAND = 125
const AGGRESSION = 0.5

export interface AttackMem {
  until: number
  start: number
  side: number
  jump: boolean
  duck: boolean
}
export const newAttack = (): AttackMem => ({
  until: 0,
  start: 0,
  side: 0,
  jump: false,
  duck: false,
})

export interface AttackMove {
  forward: number
  side: number
  jump: boolean
  duck: boolean
}

export function attackStep(
  a: AttackMem,
  rng: Rng,
  tick: number,
  dist: number,
  skill: number,
  knife: boolean,
): AttackMove {
  if (tick >= a.until) {
    a.start = tick
    a.until = tick + Math.round(rng.range(0.3, 1) * TICK_RATE)
    const chance = Math.min(1, 0.8 * skill * (knife ? 2 : 1))
    a.side = 0
    a.jump = false
    a.duck = false
    if (dist <= DODGE_MAX_RANGE && rng.next() < chance) {
      const r = rng.next()
      if (r < 0.4) a.side = -1
      else if (r < 0.8) a.side = 1
      else a.jump = true
    }
    if (a.side === 0 && !a.jump)
      a.duck = rng.next() < (dist > CROUCH_FAR ? 0.5 : 0.2 * (1 - AGGRESSION))
  }
  let forward = 0
  if (dist > WANT_RANGE + RANGE_BAND) forward = 1
  else if (dist < WANT_RANGE - RANGE_BAND) forward = -1
  // A jump is one press at the start of its state, not held.
  return { forward, side: a.side, jump: a.jump && tick === a.start, duck: a.duck }
}
