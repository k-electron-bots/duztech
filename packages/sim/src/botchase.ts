/**
 * Chase the last known enemy position, ported from the reference bot [R] (states/cs_bot_attack.cpp): a bot that cannot
 * see its enemy and has not seen him for chaseTime = 2 + 2 x (1 - aggression) s (cs_bot_attack.cpp:439-461),
 * +3 s with a sniper rifle, else +1 s while crouching, moves to where it last saw him. The position is where the
 * bot itself saw the enemy, never a live read of where he is now.
 * Ours [U]: the chase ends on arrival (within 96u, 48u of height), when the foe dies, and after CHASE_GIVE_UP
 * ticks. The source ends the chase at the end of the path to the last known position (cs_bot_move_to.cpp ~:263,
 * Idle ~:320) or on the victim death, not by distance to the last-seen spot - ledger row 1.244. The source's
 * death clear has two sites: AttackState StopAttacking on IsAwareOfEnemyDeath (cs_bot_attack.cpp:352-362,
 * awareness-gated, not instant) and MoveToState - the chase state itself - going Idle the tick the victim is not
 * alive (cs_bot_move_to.cpp:69-75, immediate, with a TODO about reaction time). The foeAlive clear below
 * replicates the MoveToState site: during the chase that is the one in force.
 */
import { AGGRESSION } from './botcamp'
import { TICK_RATE } from './constants'
import type { Vec3 } from './vec'

export interface ChaseMem {
  pos: Vec3 | null
  seenAt: number
  /** Round the spot was seen in (the freeze end tick): a spot never carries over a round change. */
  round: number
}
export const newChase = (): ChaseMem => ({ pos: null, seenAt: -1, round: -1 })

/** Forget the spot when a new round has begun (survivors keep their memory otherwise). */
export function chaseRound(c: ChaseMem, round: number): void {
  if (c.round === round) return
  c.round = round
  c.pos = null
}

/** Longest a chase lasts from the last sighting, in ticks (20 s). [U] */
export const CHASE_GIVE_UP = 20 * TICK_RATE
export const CHASE_ARRIVE = 96
export const CHASE_ARRIVE_Z = 48

export const chaseTicks = (crouching: boolean, aggression = AGGRESSION, sniper = false): number =>
  Math.round((2 + 2 * (1 - aggression) + (sniper ? 3 : crouching ? 1 : 0)) * TICK_RATE)

export function seeEnemy(c: ChaseMem, pos: Vec3, tick: number): void {
  c.pos = [pos[0], pos[1], pos[2]]
  c.seenAt = tick
}

/** The spot to chase now, or null (also forgets the spot once the chase is over). */
export function chaseGoal(
  c: ChaseMem,
  me: Vec3,
  tick: number,
  crouching: boolean,
  foeAlive: boolean,
  aggression = AGGRESSION,
  sniper = false,
): Vec3 | null {
  if (!c.pos) return null
  if (
    !foeAlive ||
    tick - c.seenAt > CHASE_GIVE_UP ||
    (Math.hypot(c.pos[0] - me[0], c.pos[1] - me[1]) < CHASE_ARRIVE &&
      Math.abs(c.pos[2] - me[2]) < CHASE_ARRIVE_Z)
  ) {
    c.pos = null
    return null
  }
  return tick - c.seenAt > chaseTicks(crouching, aggression, sniper) ? c.pos : null
}
