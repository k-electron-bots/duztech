/**
 * Where in the enemy hull the aim spot sits (cs_bot_update.cpp:47-105). [R] source-read.
 * The base spot is the enemy origin (plus the skill lead, botsnipe.ts). A sharpshooter (skill 0.8 and up) keeps it
 * there when the head is visible. Anyone else with the chest in view, an AWP (only the AWP; the scout, g3sg1 and
 * sg550 are sniper rifles but keep the origin), a shotgun (m3, xm1014), the machine gun (m249), or a non-pistol
 * non-sniper-rifle with high recoil drops it a quarter of the feet offset (the chest). Head hidden: chest half
 * the feet offset down, a side 16u toward that side and half down, only the feet twice the feet offset down.
 * The feet offset is the AIMING bot's own origin height above its feet (cs_bot_update.cpp:47:
 * pev->origin.z - GetFeetZ(), cs_bot.h:1438-1451): 36 standing, 18 crouched, from the bot's posture, not the
 * target's.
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
 * `feetOffset` is the AIMING bot's own origin.z - GetFeetZ (36 standing, 18 crouched, cs_bot_update.cpp:47).
 */
export function aimSpotOffset(
  w: { pistol: boolean; awp: boolean; shotgun: boolean; lmg: boolean; sniper: boolean },
  skill: number,
  recoilHigh: boolean,
  parts: AimParts,
  feetOffset: number,
  to: [number, number],
): { dx: number; dy: number; dz: number } {
  let aimBlocked = false
  if (
    (w.awp || w.shotgun || w.lmg || skill < 0.8 || (recoilHigh && !w.pistol && !w.sniper)) &&
    parts.chest
  )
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

import type { Vec3 } from './vec'
import type { RayWorld } from './world'

/**
 * The visible parts of the current enemy (cs_bot_vision.cpp:254-300 IsVisible): chest at the origin, head 25 above
 * it, feet 34 (standing) or 14 (crouched) below it, the sides 13u out perpendicular. Each part is a ray from the
 * eye with the sight line's 1u slack.
 */
export function enemyParts(
  world: RayWorld,
  eye: Vec3,
  foe: { move: { pos: Vec3; ducked: boolean } },
  originZ: number,
): AimParts {
  const see = (x: number, y: number, z: number): boolean => {
    const dx = x - eye[0]
    const dy = y - eye[1]
    const dz = z - eye[2]
    const d = Math.hypot(dx, dy, dz)
    return d > 0 && world.raycast(eye, [dx / d, dy / d, dz / d], d) >= d - 1
  }
  const fx = foe.move.pos[0]
  const fy = foe.move.pos[1]
  const dx = fx - eye[0]
  const dy = fy - eye[1]
  const l = Math.hypot(dx, dy) || 1
  const px = (-dy / l) * 13
  const py = (dx / l) * 13
  return {
    head: see(fx, fy, originZ + 25),
    chest: see(fx, fy, originZ),
    left: see(fx + px, fy + py, originZ),
    right: see(fx - px, fy - py, originZ),
  }
}
