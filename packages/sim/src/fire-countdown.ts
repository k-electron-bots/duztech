/**
 * The engine's weapon timers are float32 COUNTDOWNS, not deadlines [R, pinned ReGameDLL
 * 1f16a7f25c14225931f8df1abc51f68d18ded839]:
 * - GetNextAttackDelay(delay) returns UTIL_WeaponTimeBase() + delay, and UTIL_WeaponTimeBase()
 *   is 0.0 under CLIENT_WEAPONS (weapons.cpp:1754-1790, util.cpp:29-34): the set stores the
 *   cycle itself (GLOCK18Fire stores 0.5).
 * - The active weapon's timers lose gpGlobals->frametime at the END of PostThink, after the
 *   weapon's ItemPostFrame ran (player.cpp:5496-5497, clamped at -1.0 / -0.001): the set frame
 *   already prints one decrement down (0.5 -> 0.49 on the set row).
 * - The fire gate reads m_flNextPrimaryAttack <= UTIL_WeaponTimeBase(), i.e. <= 0
 *   (weapons.cpp:887, via :1073). In float32, 0.5f - 50 x 0.01f is still +1.1e-8, so the crossing takes
 *   51 decrements: a press N frames after the set fires at set+51, not set+50.
 * The 12-04 tap-pair pin is a bracket (0.43, 0.52] s (docs/fidelity/glock-burst.md); the
 * set+51 edge (0.51 s) sits inside it, so the countdown reproduces both the bracket and the
 * duel cells' +51 (no tension; judge 12-09 track A condition 2).
 * All arithmetic here is float32 via Math.fround, like the source's float fields.
 */

/** gpGlobals->frametime at the sim's 100 Hz (msec 10), as the float32 the engine stores. */
export const FRAMETIME_F = Math.fround(0.01)

/** The stored cycle (m_flNextPrimaryAttack = GetNextAttackDelay(cycle)), float32. */
export const setCountdown = (cycleSeconds: number): number => Math.fround(cycleSeconds)

/** One PostThink-end decrement (player.cpp:5496-5497), float32, floored at -1.0 (primary). */
export const decPrimary = (v: number): number => Math.max(Math.fround(v - FRAMETIME_F), -1.0)

/** One PostThink-end decrement for the secondary timer, floored at -0.001 (player.cpp:5497).
 * Not consumed yet: staged for the m_flNextAttack / m_flNextSecondaryAttack clamp follow-up
 * (the OPEN not-ported-gates row, PR #980); exported so the follow-up ports the same primitive. */
export const decSecondary = (v: number): number => Math.max(Math.fround(v - FRAMETIME_F), -0.001)

/** m_flNextAttack's decrement floor (player.cpp:5510-5513). Not consumed yet; same follow-up as decSecondary. */
export const NEXT_ATTACK_FLOOR = -0.001

/** The fire gate (weapons.cpp:887, via :1073): the countdown reads <= 0. */
export const countdownOpen = (v: number): boolean => v <= 0
