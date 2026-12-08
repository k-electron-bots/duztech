import type { Vec3 } from './vec'

/**
 * TEST SEAM [U], read-only: the exact inputs of one FireWeaponAtEnemy-equivalent evaluation (the full-think fire gate chain and the aim gate in
 * botThink), reported after the decision and before m.fireAt is re-armed. Default OFF (`fireSite` is null): one null check per full think,
 * no allocation, no computation, no write to bot or game state. The listener must not mutate what it receives. Only tests may call
 * setFireProbe (the seam-guard test in test/fire-probe-identity.test.ts fails if another src file references it); bot.ts reads `fireSite` only.
 * Purity of the probe arguments (read in bot.ts and its imports): `acquiredFor` (botacquire.ts) is one subtraction on its arguments; `notMoving` (botsnipe.ts) is Math.hypot against a constant;
 * `wrap` (bot.ts) is arithmetic; `Math.round`, `Math.abs`, `Math.hypot` are pure; `engaging`, `stunOk`, `reloading0`, `scopeWait`, `sniper`, `knifeAct`, `onAim`, `aimYaw` and `aimRange2d` are
 * locals already computed; `spot` and `lead` are handed out as fresh copies. Nothing in the argument list calls rng or writes. All of it sits behind the `if (fireSite)` null check.
 * Used by the sim-side fire-cause scorer (its sim frame builder under the test directory); behavior identity is pinned in test/fire-probe-identity.test.ts.
 */
export interface FireSite {
  tick: number
  bot: number
  /** `engaging` at the call: an enemy is set and seen (bot.ts best !== null && bestSeen). */
  engaging: boolean
  /** The sim's reaction-queue stand-in: m.recogSince elapsed past reactionTime (no counterpart gate in FireWeaponAtEnemy; it models SetEnemy). */
  recogOk: boolean
  /** ticks since the current enemy was set >= attackDelay (source code 4 gate), the second term of `reacted`; no reaction-time subtraction. */
  attackDelayOk: boolean
  /** The current enemy's player id (-1 none) and its acquire stamp tick, copies, so a test can count target switches. */
  foe: number
  acquireAt: number
  /** stunOk: time since acquired >= surprise delay (source code 5 gate). */
  surpriseOk: boolean
  /** game.tick > m.fireAt before this evaluation re-arms it (source code 3 gate: time > m_fireWeaponTimestamp). */
  fireTimeOk: boolean
  reloading: boolean
  clipEmpty: boolean
  scopeWait: boolean
  sniper: boolean
  /** !notMoving for a sniper rifle (source code 2). */
  sniperMoving: boolean
  knife: boolean
  knifeAct: 'primary' | 'secondary' | null
  /** The aim gate exactly as botThink applied it: |wrap(aimYaw - view yaw)|, 2D range to the aim spot plus lead, the result. */
  aimYawErr: number
  aimRange2d: number
  onAim: boolean
  /** View yaw used at the gate (cmd.yaw), the Upkeep desired aim yaw (held), and the held aim spot plus lead (null when no spot). */
  viewYaw: number
  aimYaw: number
  spot: Vec3 | null
  lead: Vec3 // fresh copies, safe to write
  /** m.aimTarget !== null: the bot is IsAimingAtEnemy for Upkeep. */
  aiming: boolean
  /** p.input.fire as decided by this evaluation. */
  fired: boolean
}

export let fireSite: ((s: FireSite) => void) | null = null
/** Test only. Pass null to detach. */
export function setFireProbe(fn: ((s: FireSite) => void) | null): void {
  fireSite = fn
}
