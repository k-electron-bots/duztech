/** Source units. Z is up (reference engine convention). [R] = recalled, tune by feel. */
export const TICK_RATE = 100
/** Freeze period at every round start (mp_freezetime default). [R] published server sources; the movement/fire block itself could not be exercised on the rig (docs/fidelity/round-flow.md). */
export const FREEZE_SECONDS = 6
/** Round-end dwell: last kill to restart. VERIFIED on the reference binary, 4 reproductions (sources say 5; the binary wins). */
export const ROUND_END_DWELL_SECONDS = 3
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
export const HULL_DUCK = 36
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
