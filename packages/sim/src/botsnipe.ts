import { TICK_RATE } from './constants'
import type { Vec3 } from './vec'

/**
 * Sniper rifle and aim-lead rules of the reference bot. [R] source-read:
 *  - AdjustZoom (cs_bot_weapon.cpp:238-285): a sniper wants no zoom at 300u or less, low zoom below 1500u, high zoom from
 *    there; any other weapon wants none. Each SecondaryAttack cycles none, low, high, none.
 *  - Attack state (states/cs_bot_attack.cpp:309-350): too close (under 310u) it swaps to the pistol; it scopes before
 *    firing and waits 0.2 s plus its reaction time after the scope action (or while the AWP rezoom is pending).
 *  - Fire gate (cs_bot_weapon.cpp:42-48): a sniper rifle fires only when standing still (speed under 10).
 *  - Pre-zoom (cs_bot_vision.cpp:446-468): at a hiding spot, standing still, a bot above skill 0.4 zooms for the sight
 *    range along its view when the view is still, and zooms out while it is turning.
 *  - cs_bot_update.cpp:590: no longer attacking and not at a hiding spot, a scoped sniper unscopes.
 *  - Aim lead (cs_bot_update.cpp:50-56): above skill 0.5 the aim spot leads by (enemy vel - own vel) x (1/30) x 3 s.
 */
export const SNIPER_ZOOM_RANGE = 300
export const SNIPER_FAR_ZOOM_RANGE = 1500
export const SNIPER_MIN_RANGE = 310
export const STILL_SPEED = 10
export const VIEW_STILL_DEG_S = 1
export const PREZOOM_SKILL = 0.4
export const LEAD_SKILL = 0.5
export const BOT_COMMAND_INTERVAL = 1 / 30
export const LEAD_K = 3

/** AdjustZoom: does the bot need to press attack2 to move toward the zoom level wanted at `range`? */
export function needsZoomToggle(sniper: boolean, range: number, level: number): boolean {
  if (!sniper) return level !== 0
  if (range <= SNIPER_ZOOM_RANGE) return level !== 0
  if (range < SNIPER_FAR_ZOOM_RANGE) return level !== 1
  return level !== 2
}
export const sniperTooClose = (range: number): boolean => range < SNIPER_MIN_RANGE
/** Ticks to wait after the scope action before firing: 0.2 s + reaction time. */
export const scopeWaitTicks = (reactionTime: number): number =>
  Math.round((0.2 + reactionTime) * TICK_RATE)
export const notMoving = (v: Vec3): boolean => Math.hypot(v[0], v[1], v[2]) < STILL_SPEED
/** IsViewMoving: either view angle velocity (deg/s) at or beyond 1. */
export const viewMoving = (yawVel: number, pitchVel: number): boolean =>
  !(Math.abs(yawVel) < VIEW_STILL_DEG_S && Math.abs(pitchVel) < VIEW_STILL_DEG_S)

/** The lead added to the enemy origin for the aim spot. */
export function leadVector(skill: number, enemyVel: Vec3, ownVel: Vec3): Vec3 {
  if (!(skill > LEAD_SKILL)) return [0, 0, 0]
  const t = BOT_COMMAND_INTERVAL * LEAD_K
  return [
    (enemyVel[0] - ownVel[0]) * t,
    (enemyVel[1] - ownVel[1]) * t,
    (enemyVel[2] - ownVel[2]) * t,
  ]
}

/**
 * Pre-zoom at a hiding spot (cs_bot_vision.cpp:446-468): above skill 0.4 and standing still, zoom for the sight range
 * while the view is still, zoom out while it is turning. True when attack2 should be pressed.
 */
export function preZoomToggle(
  skill: number,
  still: boolean,
  viewIsMoving: boolean,
  sightRange: number,
  level: number,
): boolean {
  if (!still || !(skill > PREZOOM_SKILL)) return false
  if (viewIsMoving) return level !== 0
  return needsZoomToggle(true, sightRange, level)
}
