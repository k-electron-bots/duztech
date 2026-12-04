import { TICK_RATE } from './constants'

/**
 * Bot reload and rearm rules, from CCSBot::ReloadCheck (cs_bot_weapon.cpp:688-760) and the equip checks in
 * CCSBot::Update (cs_bot_update.cpp:540-552). [R] source-read.
 */
/** Reload the (non-empty) weapon only after this long without seeing an enemy. */
export const SAFE_RELOAD_WAIT_TICKS = 3 * TICK_RATE
/** ... and only at or below this clip fraction. */
export const RELOAD_AMMO_RATIO = 0.6
/** A bot on its pistol goes back to its primary after this long without seeing an enemy. */
export const SAFE_REARM_TICKS = 5 * TICK_RATE

/** minEquipInterval: DoEquip restarts a 5 s timer, and EquipPistol / EquipBestWeapon refuse while it runs. [R] */
export const MIN_EQUIP_TICKS = 5 * TICK_RATE
export const equipAllowed = (sinceEquip: number): boolean => sinceEquip >= MIN_EQUIP_TICKS

export interface ReloadView {
  /** Enemies still alive (GetEnemiesRemaining). 0 = no reload at all. */
  enemiesRemaining: number
  reloading: boolean
  clip: number
  clipMax: number
  isPistol: boolean
  isAwp: boolean
  /** The pistol slot holds a gun with any ammo (clip or reserve): IsPistolEmpty is false. */
  pistolHasAmmo: boolean
  skill: number
  /** In the attack state. */
  attacking: boolean
  /** Ticks since an enemy was last seen. */
  sinceSawEnemy: number
  /** equipAllowed(): the pistol swap is refused while the equip timer runs. Default true. */
  equipOk?: boolean
}

export type ReloadAction = 'none' | 'reload' | 'pistol'

export function reloadDecision(v: ReloadView): ReloadAction {
  if (v.enemiesRemaining === 0 || v.reloading || v.clipMax <= 0) return 'none'
  if (v.clip === 0) {
    // High-skill bots swap to the pistol instead of reloading in a fight.
    if (v.skill > 0.5 && v.attacking && !v.isPistol && v.pistolHasAmmo) {
      // EquipPistol is throttled, and ReloadCheck returns right after it either way: no reload this tick.
      return v.equipOk === false ? 'none' : 'pistol'
    }
  } else if (v.sinceSawEnemy > SAFE_RELOAD_WAIT_TICKS && v.clip / v.clipMax <= RELOAD_AMMO_RATIO) {
    // ... and use up the clip in a fight rather than top it up.
    if (v.skill > 0.5 && v.attacking) return 'none'
  } else {
    return 'none'
  }
  // The AWP is only reloaded when completely empty.
  if (v.isAwp && v.clip !== 0) return 'none'
  return 'reload'
}

/** Back to the primary weapon: on the pistol, not reloading, primary has ammo, and no enemy seen for 5 s. */
export function shouldRearm(
  onPistol: boolean,
  reloading: boolean,
  primaryHasAmmo: boolean,
  sinceSawEnemy: number,
  equipOk = true,
): boolean {
  return equipOk && !reloading && onPistol && primaryHasAmmo && sinceSawEnemy > SAFE_REARM_TICKS
}
