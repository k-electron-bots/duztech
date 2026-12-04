import { TICK_RATE } from './constants'
import type { Rng } from './rng'

/** g_flBotFullThinkInterval = 0.1 s, taken off every fire delay (cs_bot_weapon.cpp:171). [R] */
export const FIRE_THINK = 0.1

/**
 * Ticks to wait after a shot before the next (FireWeaponAtEnemy, cs_bot_weapon.cpp:119-171). [R] source-read.
 * Pistol: skill above 0.75 rapid fires, else 0.15 to 0.4 s. Other weapons: skill under 0.5 or range under 400 sprays,
 * or any machine gun (the m249) sprays, a non-sniper beyond 800 waits 0.3 to 0.7 s, anything else 0.15 to 0.5 s. The think interval comes off, never below 0.
 * The range is the 2D distance to the enemy origin (the source measures to the aim spot) [U].
 */
export function fireDelayTicks(
  w: { pistol: boolean; sniper: boolean; lmg: boolean },
  skill: number,
  range2d: number,
  rng: Rng,
): number {
  let secs: number
  if (w.pistol) secs = skill > 0.75 ? 0 : rng.range(0.15, 0.4)
  else if (skill < 0.5 || range2d < 400 || w.lmg) secs = 0
  else if (!w.sniper && range2d > 800) secs = rng.range(0.3, 0.7)
  else secs = rng.range(0.15, 0.5)
  return Math.max(0, Math.round((secs - FIRE_THINK) * TICK_RATE))
}

/** cs_bot_idle.cpp:72: high-skill bots run with the knife in safe time. */
export const knifeOutInSafeTime = (skill: number): boolean => skill > 0.33
