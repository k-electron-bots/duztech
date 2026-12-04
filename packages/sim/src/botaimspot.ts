/**
 * Where in the enemy hull the aim spot sits (cs_bot_update.cpp:47-105). [R] source-read.
 * The base spot is the enemy origin (plus the skill lead, botsnipe.ts). A sharpshooter (skill 0.8 and up) keeps it
 * there when the head is visible. Anyone else with the chest in view, an AWP, a machine gun (the m249), or a
 * non-pistol non-sniper with high recoil drops it a quarter of the feet offset (the chest). Head hidden: chest half
 * the feet offset down, a side 16u toward that side and half down, only the feet twice the feet offset down.
 * Shotguns do not exist in the replica, so the shotgun clause has no weapon here (ledger row for B4c).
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
  w: { pistol: boolean; sniper: boolean; lmg: boolean },
  skill: number,
  recoilHigh: boolean,
  parts: AimParts,
  feetOffset: number,
  to: [number, number],
): { dx: number; dy: number; dz: number } {
  let aimBlocked = false
  if ((w.sniper || w.lmg || skill < 0.8 || (recoilHigh && !w.pistol && !w.sniper)) && parts.chest)
    aimBlocked = true
  if (aimBlocked) return { dx: 0, dy: 0, dz: -feetOffset * 0.25 }
  if (!parts.head) {
    if (parts.chest) return { dx: 0, dy: 0, dz: -feetOffset * 0.5 }
    if (parts.left) return { dx: -to[1] * 16, dy: to[0] * 16, dz: -feetOffset * 0.5 }
    if (parts.right) return { dx: to[1] * 16, dy: -to[0] * 16, dz: -feetOffset * 0.5 }
    return { dx: 0, dy: 0, dz: -feetOffset * 2 }
  }
  return { dx: 0, dy: 0, dz: 0 }
}
