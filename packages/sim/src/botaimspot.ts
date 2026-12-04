/**
 * Where in the enemy hull the aim spot sits (cs_bot_update.cpp:47-105). [R] source-read.
 * STUB for the red tests: the real rules land in the next commit.
 */

/** Which parts of the current enemy the bot can see (cs_bot_vision.cpp:254-300 IsVisible). */
export interface AimParts {
  head: boolean
  chest: boolean
  left: boolean
  right: boolean
}

/**
 * The aim spot offset from the enemy origin. `to` is the normalized 2D direction from the bot to the enemy,
 * `feetOffset` is origin.z - feetZ (36 standing, 18 crouched).
 */
export function aimSpotOffset(
  _w: { pistol: boolean; sniper: boolean; lmg: boolean },
  _skill: number,
  _recoilHigh: boolean,
  _parts: AimParts,
  _feetOffset: number,
  _to: [number, number],
): { dx: number; dy: number; dz: number } {
  return { dx: 0, dy: 0, dz: 0 }
}
