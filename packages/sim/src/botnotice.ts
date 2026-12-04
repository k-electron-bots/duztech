import { TICK_RATE } from './constants'
import type { Clue } from './botsense'

/** STUB (red): returns wrong values. */
export const noiseReacted = (_clueTick: number, _tick: number, _reactionTime: number): boolean =>
  true
export const hidingHearsNoise = (_dist: number, _aggression: number): boolean => true
export const reactedClue = (clue: Clue | null, _tick: number, _reactionTime: number): Clue | null =>
  clue
export const reactionTicks = (reactionTime: number): number =>
  Math.round(reactionTime * TICK_RATE) + 99
