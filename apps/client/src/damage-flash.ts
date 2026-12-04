/**
 * Row 1.90: damage screen flash. TRIGGER [R] (player.cpp:7785-7815): the reference's Damage
 * message covers every damage source (bullets, falls, drowning) and its payload carries the
 * damage taken. The flash SCALING and the color/fade curve are closed-client [U]; this curve
 * is a recorded interpretation (chosen 12-04): linear from FLASH_MIN at 0 damage to FLASH_MAX
 * at FLASH_FULL_DMG, clamped past it, fade over FLASH_MS (the pre-existing 120 ms
 * interpretation).
 */
export const FLASH_MIN = 0.15
export const FLASH_MAX = 0.55
export const FLASH_FULL_DMG = 100
export const FLASH_MS = 120

/** Flash overlay opacity for a hit of `dmg` applied health damage. */
export function flashOpacity(dmg: number): number {
  const t = Math.min(Math.max(dmg, 0), FLASH_FULL_DMG) / FLASH_FULL_DMG
  return FLASH_MIN + (FLASH_MAX - FLASH_MIN) * t
}

/** The minimal event shape the flash wiring reads. */
export type DamageEventLike = { t: string; id: number; target?: number; dmg?: number }

/**
 * Event-to-flash wiring (row 1.90): a bullet hitting ME flashes, and my own falls and drowning
 * flash. Fall/drown damage flashed at its truncated integer value (the reference's Damage
 * message payload is integer). No flash during spawn protection: the source sends no Damage
 * message then (player.cpp:931), and the replica deals no damage either (spawn-protection rows).
 */
export function flashDmgFor(e: DamageEventLike, myId: number): number | null {
  if (e.t === 'hit' && e.target === myId) return e.dmg ?? 0
  if ((e.t === 'fall' || e.t === 'drown') && e.id === myId) return Math.trunc(e.dmg ?? 0)
  return null
}
