import type { Clue } from './botsense'
import { TICK_RATE } from './constants'

/**
 * Noise awareness of a bot. [R] source-read.
 * IsNoiseHeard (cs_bot.h:1136-1146): "primitive reaction time simulation": a noise is only heard once the profile's
 * reaction time has elapsed since it was made (>=).
 * HeardInterestingNoise (cs_bot_listen.cpp:73): a bot at its hiding spot only reacts to noise within 100 + 400 x
 * aggression units.
 */
export const noiseReacted = (clueTick: number, tick: number, reactionTime: number): boolean =>
  tick - clueTick >= Math.round(reactionTime * TICK_RATE)

export const hidingHearsNoise = (dist: number, aggression: number): boolean =>
  !(dist > 100 + 400 * aggression)

/** The clue, once the bot has had time to react to it. */
export const reactedClue = (clue: Clue | null, tick: number, reactionTime: number): Clue | null =>
  clue && noiseReacted(clue.tick, tick, reactionTime) ? clue : null
