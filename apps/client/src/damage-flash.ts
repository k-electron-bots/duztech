/**
 * Row 1.90: damage screen flash. TRIGGER [R] (player.cpp:7790): the reference's Damage message
 * covers every damage source (bullets, falls, drowning) and the client flash strength scales
 * with damage taken. The flash color and fade curve are closed-client [U]; this curve is a
 * recorded interpretation (chosen 12-04): linear from FLASH_MIN at 0 damage to FLASH_MAX at
 * FLASH_FULL_DMG, clamped past it, fade over FLASH_MS (the pre-existing 120 ms interpretation).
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
