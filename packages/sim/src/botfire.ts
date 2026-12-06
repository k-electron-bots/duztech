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

/** Swing only inside this 2D distance to the aim spot, strict (cs_bot_weapon.cpp:96-98 knifeRange). [R] */
export const KNIFE_RANGE = 75
/** Percent chance of the secondary attack against a prey that faces the bot (cs_bot_weapon.cpp:114). [R] */
export const KNIFE_STAB_CHANCE = 33.3
/** How long a knife attack forces the bot to run (ForceRun(5.0), cs_bot_weapon.cpp:102). [R] */
export const KNIFE_FORCE_RUN_SECONDS = 5

/**
 * IsPlayerFacingMe (bot.h:400): the victim's forward is built from v_angle + punchangle (yaw degrees plus punch yaw), and the
 * victim faces the bot when its 2D dot with (victim - bot) is negative. `dx`, `dy` are victim minus bot. [R]
 */
export function preyFacingBot(
  preyYaw: number,
  preyPunchYaw: number,
  dx: number,
  dy: number,
): boolean {
  const a = ((preyYaw + preyPunchYaw) * Math.PI) / 180
  return Math.cos(a) * dx + Math.sin(a) * dy < 0
}

/**
 * The knife branch of FireWeaponAtEnemy (cs_bot_weapon.cpp:96-120) once the bot decided to attack: null when the aim spot
 * is out of range (`range2d` is the 2D distance to it), a backstab (secondary) when the prey faces away, else one roll of
 * 0..100: under 33.3 secondary, otherwise primary. A prey facing away costs no roll. [R]
 */
export function knifeAttack(
  range2d: number,
  preyFacingMe: boolean,
  rng: Rng,
): 'primary' | 'secondary' | null {
  if (!(range2d < KNIFE_RANGE)) return null
  if (!preyFacingMe) return 'secondary'
  return rng.range(0, 100) < KNIFE_STAB_CHANCE ? 'secondary' : 'primary'
}

/** HalfHumanWidth (bot.h): half the player hull width, 16 u. */
export const HALF_HUMAN_WIDTH = 16

/**
 * The aim gate of FireWeaponAtEnemy (cs_bot_weapon.cpp:61-79): fire only when the 2D dot of the view yaw direction with the
 * direction to the aim spot exceeds cos(atan(halfSize / range)), halfSize 2 * HalfHumanWidth (32 u), HalfHumanWidth (16 u)
 * for a sniper rifle. Closer targets subtend larger angles: about 4.6 degrees at 400 u, 1.8 at 1000. `yawErrDeg` is the angle
 * between the view yaw and the aim spot, `range2d` the 2D distance to the aim spot. At range 0 the direction vector is zero,
 * the dot is 0 and the gate stays shut (cos(90 degrees) is a hair above 0). [R]
 */
export function onTargetGate(yawErrDeg: number, range2d: number, sniper: boolean): boolean {
  const half = sniper ? HALF_HUMAN_WIDTH : 2 * HALF_HUMAN_WIDTH
  const tol = Math.cos(Math.atan(half / range2d))
  const dot = range2d > 0 ? Math.cos((yawErrDeg * Math.PI) / 180) : 0
  return dot > tol
}
