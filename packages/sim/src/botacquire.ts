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
