// Weapon switching rules, ported from the reference source tree. [R] source-read, not rig-verified.
//  - weights: dlls/weapontype.h enum WeightWeapon
//  - CHalfLifeMultiplay::FShouldSwitchWeapon / GetNextBestWeapon (multiplay_gamerules.cpp:3270-3376)
import type { GunState } from './gun'

/** iWeight per weapon (weapontype.h WeightWeapon). Used for autoswitch and next-best. */
export const WEAPON_WEIGHT: Readonly<Record<string, number>> = {
  knife: 0,
  glock18: 5,
  usp: 5,
  p228: 5,
  elites: 5,
  fiveseven: 5,
  deagle: 7,
  m3: 20,
  xm1014: 20,
  g3sg1: 20,
  sg550: 20,
  mac10: 25,
  tmp: 25,
  mp5: 25,
  ump45: 25,
  galil: 25,
  ak47: 25,
  m4a1: 25,
  sg552: 25,
  aug: 25,
  m249: 25,
  p90: 26,
  scout: 30,
  awp: 30,
  famas: 75,
}

const weightOf = (id: string): number => WEAPON_WEIGHT[id] ?? 0

/**
 * FShouldSwitchWeapon after a pickup. `autoSwitch` is the player's _cl_autowepswitch (0 off, 1 on; the
 * reference-dll-only value 2 is not ported). No active weapon always switches; otherwise only to a strictly
 * heavier weapon. CanDeploy and CanHolster are always true for the in-game weapons.
 */
export function shouldAutoSwitch(
  autoSwitch: number,
  newWeaponId: string,
  activeWeaponId: string | null,
): boolean {
  if (activeWeaponId === null) return true
  if (autoSwitch === 0) return false
  return weightOf(newWeaponId) > weightOf(activeWeaponId)
}

/** GetNextBestWeapon: the heaviest held weapon other than `exclude` (first in slot order wins ties), or null. */
export function nextBestSlot(
  guns: Partial<Record<1 | 2 | 3, GunState>>,
  exclude: 1 | 2 | 3,
): 1 | 2 | 3 | null {
  let best: 1 | 2 | 3 | null = null
  let bestWeight = -1
  for (const slot of [1, 2, 3] as const) {
    const g = guns[slot]
    if (!g || slot === exclude) continue
    const w = weightOf(g.weaponId)
    if (w > bestWeight) {
      bestWeight = w
      best = slot
    }
  }
  return best
}
