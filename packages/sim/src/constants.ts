/** Source units. Z is up (reference engine convention). [R] = recalled, tune by feel. */
export const TICK_RATE = 100
/** Freeze period at every round start (mp_freezetime default). [R] published server sources; the movement/fire block itself could not be exercised on the rig (docs/fidelity/round-flow.md). */
export const FREEZE_SECONDS = 6
/** Round-end dwell after an elimination or draw: 5.0 s (row 1.102, judge ruling 12-05). reference dll source (ROUND_BEGIN_DELAY 5.0, mp_round_restart_delay 5) and the natural-elimination rig capture (5.0167 s, roundflow-natural fixture) agree. The older 3.0 s captures were restart-flavored (the game-commencing restart path measures 3.0166 s); that different transition is NOT modeled by this constant. */
export const ROUND_END_DWELL_SECONDS = 5
/** mp_roundtime default. [R]. HUD display only: expiry ends nothing on this map (VERIFIED, no bomb/hostage/VIP/escape entities). */
export const ROUND_TIME_SECONDS = 300
/** Default-loadout reserve, in spare magazines. [R] source-derived (rig could not confirm: its bots spawned outside the round flow). */
export const DEFAULT_SPARE_MAGS = 2
export const DT = 1 / TICK_RATE
export const GRAVITY = 800
export const FRICTION = 4
/** sv_edgefriction multiplier and the floor probe depth below the feet (reference PM_Friction). The multiplier is VERIFIED for a standing 250 u/s run straight at a lip; the 34 probe depth is [R] (source reading, unconstrained by any recording). ADR 0004. */
export const EDGE_FRICTION = 2
export const EDGE_FRICTION_DROP = 34
export const STOP_SPEED = 75
export const ACCELERATE = 5
export const AIR_ACCELERATE = 10
export const AIR_WISH_CAP = 30
export const JUMP_SPEED = Math.sqrt(2 * GRAVITY * 45) // ~268.3, apex 45 units
export const STEP_HEIGHT = 18
export const HULL_HALF = 16
export const HULL_STAND = 72
// Judge-ruled domain split (2026-12-08, ledger 1.325/1.326): the ducked player has TWO boxes. The WORLD
// hull (bsp hull 3) is 36 tall (-18/+18 around the origin) and governs movement vs world geometry only.
// The ENTITY duck box is 50 tall (-18/+32 around the origin stepped +18, VEC_DUCK_HULL util.h:86-87,
// origin step pm_shared.cpp:2175-2183) and governs entity-facing hit tests: the knife hull fallback
// (spawn overlap keeps its own SPAWN_DUCK_TOP, untouched).
export const HULL_DUCK_WORLD = 36
export const HULL_DUCK_ENTITY = 50
// Legacy ducked-hitbox z-stretch ratio (36/72), NOT a hull: judge 12-08 confirms replacement by CROUCH_*
// pose tables; the dumped tables exist for onehanded only (#871), so the non-onehanded classes keep this
// approximation until path 2 dumps their crouch sequences. Kept at the pre-split value: no unruled change.
export const DUCK_Z_STRETCH = 36 / 72
export const EYE_STAND = 53
export const EYE_DUCK = 30
export const WALK_MULT = 0.52
export const DUCK_MULT = 0.333
export const MOVING_THRESHOLD = 140
/** Reference jump-speed clamp (PM_PreventMegaBunnyJumping): above 1.2 x weapon maxspeed, a jump rescales horizontal speed to 0.8 x that cap. VERIFIED by the 2g bhop sweep (ADR 0004). */
export const MEGA_BUNNY_CAP_MULT = 1.2
export const MEGA_BUNNY_SCALE = 0.8
export const MAX_HEALTH = 100
/** Fall damage (issue #21). VERIFIED on the reference server: dmg = (fallVelocity - 500) x (100/600) x 1.25, 5-point profile (docs/fidelity/fall-damage.md). */
export const FALL_SAFE_VELOCITY = 500
export const FALL_DAMAGE_SCALE = (100 / 600) * 1.25
/** Fatal speed from the issue (u/s). Damage already exceeds 100 hp before it: the formula caps nothing. */
export const FALL_FATAL_VELOCITY = 1100
/** Landing view punch (issue #23). VERIFIED on the reference server (rig fall464: punch = impact velocity x 0.013 at 824 u/s). The gate is rig-bracketed to (288, 296] (issue #33; fall velocity quantizes to 8 u/s steps), so the punch fires when fv >= 296; the published-source 250 does NOT reproduce on the binary. */
export const LANDING_PUNCH_MIN_VELOCITY = 296
export const LANDING_PUNCH_SCALE = 0.013

// Row 1.166 [R] (wpn_knife.cpp, w.h:1178-1185): melee model.
export const KNIFE_SWING_DAMAGE = 15 // [R]; the 20 "fast swing" branch is dead code in the stock build
export const KNIFE_STAB_DAMAGE = 65 // [R]
export const KNIFE_BACKSTAB_MULT = 3 // [R]
export const KNIFE_BACKSTAB_DOT = 0.8 // [R]: dot2D(attacker aim, victim body forward) strictly greater
export const KNIFE_SWING_RANGE = 48 // [R]
export const KNIFE_STAB_RANGE = 32 // [R]
export const KNIFE_HULL_XY = 16 // knife fallback sweep-hull expansion in xy (rig-verified, row 1.166)
export const KNIFE_HULL_Z = 18 // sweep-hull expansion in z (see KNIFE_HULL_XY); the ENTITY duck box it sweeps against is 50 tall (-18/+32), see HULL_DUCK_ENTITY
// VERIFIED-by-fit (judge 2026-12-06): the binary's DUZKNIFE FINAL frac is (d-32)/32 - 0.001, fitting
// all 7 reach cells exactly - .124/.249/.374/.499/.749/.874/.999 at d36/40/44/48/56/60/64
// (stab-reach-frontstab.md) - the engine's hull-trace backoff (DIST_EPSILON = 1/32). Ported so the
// "damage iff FINAL frac < 1.0" gate keeps the 64u cell a hit (binary frac 0.999) while 68u
// (frac 1.0, ent -1) stays a miss.
export const KNIFE_HULL_TRACE_EPS = 0.03125
