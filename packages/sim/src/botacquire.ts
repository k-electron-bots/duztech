/**
 * The current enemy's acquire stamp, from CCSBot::SetEnemy (cs_bot.cpp:370-377): the stamp moves only when the enemy
 * pointer changes, and m_enemy persists through a sight loss (the attack state chases the last known position) until the
 * idle state clears it (cs_bot_idle.cpp:40) or the bot becomes aware the enemy died (cs_bot_update.cpp:430-436).
 * [R] source-read. GetTimeSinceAcquiredCurrentEnemy (cs_bot.h:1251) reads it for the fire gate (cs_bot_weapon.cpp:51).
 * [U] Our idle is the end of the chase (botchase.ts): arrival, give-up, a new round, or the foe dying.
 */
export interface AcquireMem {
  /** Player id of the current enemy, -1 when none. */
  foe: number
  at: number
}
export const newAcquire = (): AcquireMem => ({ foe: -1, at: 0 })

/**
 * One tick. `seenFoe` is the enemy the bot is engaging now (null when it sees none); `foeAlive` and `chasing` describe
 * the current enemy while it is out of sight.
 */
export function acquireUpdate(
  a: AcquireMem,
  tick: number,
  seenFoe: number | null,
  foeAlive: boolean,
  chasing: boolean,
): void {
  if (seenFoe !== null) {
    if (a.foe !== seenFoe) {
      a.foe = seenFoe
      a.at = tick
    }
    return
  }
  if (a.foe >= 0 && (!foeAlive || !chasing)) a.foe = -1
}

/** GetTimeSinceAcquiredCurrentEnemy in ticks, or -1 with no enemy. */
export const acquiredFor = (a: AcquireMem, tick: number): number => (a.foe < 0 ? -1 : tick - a.at)

/**
 * The attack-delay term of FireWeaponAtEnemy (cs_bot_weapon.cpp:51): GetTimeSinceAcquiredCurrentEnemy() >= AttackDelay. In the source the
 * SetEnemy stamp is taken when GetRecognizedEnemy() yields the target (cs_bot_update.cpp:342, :408; cs_bot.cpp:375), i.e. after the reaction
 * queue delay, so first sight waits reaction + delay. The sim has no queue: when the acquire was set inside the current recognition window
 * (a.at >= recogSince) the stamp is the later of a.at and recogSince + reactionTicks (the tick that window's reaction wait completes).
 * Otherwise the same enemy persisted through a long sight loss (m_enemy survives it; recogSince was reset by the loss), and the stamp stays a.at:
 * the delay was served long ago and only the reaction wait is paid again, as in the source.
 * On a switch the new target is taken as already recognized (stock DUZE code 4 is 0 of 271,436 frames), so only the switch restarts the
 * delay clock. [U] approximation. Source reading: a target that has been in view for at least the reaction window already has a queue entry
 * (cs_bot_vision.cpp:1079-1100), so a switch to it restarts only the delay; a target that just came into view is charged the reaction first.
 * The sim keeps no per-target first-visible tick, so a switch to a newly visible target skips the reaction (bias: faster after such a switch).
 * False when there is no current enemy or no recognition window is open (recogSince < 0).
 */
export const attackDelayElapsed = (
  a: AcquireMem,
  tick: number,
  delayTicks: number,
  recogSince: number,
  reactionTicks: number,
): boolean =>
  a.foe >= 0 &&
  recogSince >= 0 &&
  tick - (a.at >= recogSince ? Math.max(a.at, recogSince + reactionTicks) : a.at) >= delayTicks
