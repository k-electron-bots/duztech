/**
 * Body-block unstick [U]. Players are solid to each other (rows 1.133 and 1.134), so two bots on one path jam. A bot
 * that keeps pushing forward, barely moves, with a living player within reach, steps to its own right for a moment
 * (two bots head-on pass each other, as with keep-right). Blocked again soon after, it backs off, then asks for a new
 * route. The thresholds are our choices, not measured reference-game numbers.
 */
import { HULL_HALF, HULL_STAND } from './constants'

/** Ticks pushing without moving before the first sidestep (100 Hz): 0.3 s. */
export const JAM_DETECT_TICKS = 30
/** Horizontal speed (u/s) under which a pushing bot counts as not moving. */
export const JAM_SPEED = 30
/** Sidestep length in ticks. */
export const JAM_SIDE_TICKS = 60
/** Back-off length in ticks, after a second block. */
export const JAM_BACK_TICKS = 40
/** A second block inside this many ticks of the last one backs off instead of stepping aside again. */
export const JAM_STRIKE_WINDOW = 400
/** A player this close (u, horizontal) with a floor within 72u of height can be what blocks. Hulls are 32u wide. */
export const JAM_RANGE = 44

/** Hull box width (u), twice the hull half extent: two bodies overlap sideways when both horizontal gaps are under it. [U] derived from the hull */
export const HULL_OVERLAP_W = HULL_HALF * 2
/** Standing hull height (u): the vertical overlap limit. A ducked pair overlaps over less, so this is the loose side. [U] */
export const HULL_OVERLAP_H = HULL_STAND

/** True when two player origins put their hull boxes inside each other. */
export const hullOverlap = (a: readonly number[], b: readonly number[]): boolean =>
  Math.abs((a[0] as number) - (b[0] as number)) < HULL_OVERLAP_W &&
  Math.abs((a[1] as number) - (b[1] as number)) < HULL_OVERLAP_W &&
  Math.abs((a[2] as number) - (b[2] as number)) < HULL_OVERLAP_H

export interface JamMem {
  ticks: number
  phase: 'none' | 'side' | 'back'
  until: number
  strikes: number
  lastStrike: number
  /** Tick of the previous jamStep call (-1 before the first). */
  lastCall: number
}
export const newJam = (): JamMem => ({
  ticks: 0,
  phase: 'none',
  until: 0,
  strikes: 0,
  lastStrike: -100000,
  lastCall: -1,
})

export interface JamOut {
  /** Side command to use (1 is right, 0 leaves the bot's own). */
  side: number
  /** Forward command to use, or null to leave the bot's own. */
  forward: number | null
  /** Drop the current route and plan a new one. */
  replan: boolean
}

export function jamStep(
  j: JamMem,
  tick: number,
  pushing: boolean,
  speed: number,
  blockerNear: boolean,
): JamOut {
  const gap = tick - j.lastCall
  const dt = j.lastCall < 0 || gap > 13 ? 1 : Math.max(1, gap)
  j.lastCall = tick
  if (j.phase !== 'none') {
    if (tick < j.until)
      return j.phase === 'side'
        ? { side: 1, forward: 0, replan: false }
        : { side: 1, forward: -1, replan: false }
    const wasBack = j.phase === 'back'
    j.phase = 'none'
    j.ticks = 0
    if (wasBack) {
      j.strikes = 0
      return { side: 0, forward: null, replan: true }
    }
  }
  // JAM_DETECT_TICKS is a count of ticks, but jamStep runs once per full think (12 ticks apart, bot.cpp:65-80): add the elapsed ticks since
  // the previous call, not 1, so the detector takes the same game time at any call rate. 1 per call when called every tick. [U]
  if (pushing && speed < JAM_SPEED && blockerNear) j.ticks += dt
  else j.ticks = 0
  if (j.ticks >= JAM_DETECT_TICKS) {
    j.ticks = 0
    j.strikes = tick - j.lastStrike < JAM_STRIKE_WINDOW ? j.strikes + 1 : 1
    j.lastStrike = tick
    if (j.strikes >= 2) {
      j.phase = 'back'
      j.until = tick + JAM_BACK_TICKS
      return { side: 1, forward: -1, replan: false }
    }
    j.phase = 'side'
    j.until = tick + JAM_SIDE_TICKS
    return { side: 1, forward: 0, replan: false }
  }
  return { side: 0, forward: null, replan: false }
}
