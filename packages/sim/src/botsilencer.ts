import { TICK_RATE } from './constants'

/**
 * Bot silencer check, CCSBot::SilencerCheck (cs_bot_weapon.cpp:760-800), REGAMEDLL_FIXES branch (the oracle builds with it). [R]
 * The m4a1 and usp are the only weapons with a removable silencer. The bot leaves it alone while defusing, reloading or
 * attacking, within safeSilencerWaitTime = 3.5 s of last seeing an enemy, with enemies nearby, or while the weapon's
 * secondary-attack timer runs, and with a shield. Otherwise it toggles when the silencer state differs from
 * (PrefersSilencer || skill > 0.7).
 */
export const SAFE_SILENCER_TICKS = Math.round(3.5 * TICK_RATE)

export interface SilencerView {
  defusing: boolean
  reloading: boolean
  attacking: boolean
  /** DoesActiveWeaponHaveSilencer: the active weapon is an m4a1 or usp. */
  hasSilencerWeapon: boolean
  /** Ticks since an enemy was last seen. */
  sinceSawEnemy: number
  /** GetNearbyEnemyCount. */
  nearbyEnemies: number
  /** The weapon's secondary-attack timer is clear (m_flNextSecondaryAttack < time). */
  secondaryReady: boolean
  silencerOn: boolean
  prefersSilencer: boolean
  skill: number
  hasShield: boolean
}

export function silencerDecision(v: SilencerView): 'toggle' | 'none' {
  if (v.defusing || v.reloading || v.attacking) return 'none'
  if (!v.hasSilencerWeapon) return 'none'
  if (v.sinceSawEnemy < SAFE_SILENCER_TICKS) return 'none'
  if (v.nearbyEnemies !== 0) return 'none'
  if (!v.secondaryReady) return 'none'
  const want = v.prefersSilencer || v.skill > 0.7
  return v.silencerOn !== want && !v.hasShield ? 'toggle' : 'none'
}
