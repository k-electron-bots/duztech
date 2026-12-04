import type { Clue } from './botsense'
import { TICK_RATE } from './constants'

/**
 * Noise awareness of a bot. [R] source-read.
 * IsNoiseHeard (cs_bot.h:1136-1146): "primitive reaction time simulation": a noise is only heard once the profile's
 * reaction time has elapsed since it was made (>=).
 * HeardInterestingNoise (cs_bot_listen.cpp:73): a bot at its hiding spot only reacts to noise within 100 + 400 x
 * aggression units.
 * The source compares continuous seconds, so ticks are converted to seconds and compared with the reaction time as is
 * (0.29 s is reached at tick 29), not rounded. The tick rate itself is the replica's step [U].
 */
export const noiseReacted = (clueTick: number, tick: number, reactionTime: number): boolean =>
  (tick - clueTick) / TICK_RATE >= reactionTime

export const hidingHearsNoise = (dist: number, aggression: number): boolean =>
  !(dist > 100 + 400 * aggression)

/** The clue, once the bot has had time to react to it. */
export const reactedClue = (clue: Clue | null, tick: number, reactionTime: number): Clue | null =>
  clue && noiseReacted(clue.tick, tick, reactionTime) ? clue : null

/**
 * IsAwareOfEnemyDeath (cs_bot.h:1460-1471): once the enemy it was fighting is dead, a bot keeps attacking his body (the
 * line of sight check still passes) until he has been dead for more than 1 - skill seconds, strictly (cs_bot_update.cpp:
 * 428-465, cs_bot_attack.cpp:353). A death tick below 0 means no death was noted.
 */
export const enemyDeathAware = (deathTick: number, tick: number, skill: number): boolean =>
  deathTick >= 0 && (tick - deathTick) / TICK_RATE > 1 - skill
