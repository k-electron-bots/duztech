import {
  DT,
  LANDING_PUNCH_MIN_VELOCITY,
  LANDING_PUNCH_SCALE,
  MOVING_THRESHOLD,
  TICK_RATE,
} from './constants'
import { countdownOpen, decPrimary, decSecondary, setCountdown } from './fire-countdown'
import { buckshotSpread, bulletSpread, type Rng, sharedRandomFloat, sharedRandomLong } from './rng'
import { forwardOf, norm, rightOf, upOf, type Vec3 } from './vec'
import {
  type KickBack,
  type WeaponDef,
  weapon,
  BURST_CYCLE_SECONDS,
  PAIRED_FIRE_CYCLE_SECONDS,
} from './weapons'

export interface GunState {
  weaponId: string
  ammo: number
  reserve: number
  nextFireTick: number
  /** Player-level next-attack gate set by deploy: while tick < this, fire, reload, zoom and burst/silencer toggles are all refused. */
  deployUntilTick: number
  reloadDoneTick: number // 0 = not reloading
  /** Shotgun shell-by-shell reload (m_fInSpecialReload): 0 idle, 1 reloading (shells land on the idle timer). */
  shellState: 0 | 1
  /** m_flTimeWeaponIdle in ticks (shotguns). */
  shellIdleTick: number
  /** Shells inserted since this reload started: the first insert charges a doubled wait (oracle 1.201). */
  shellsLoaded: number
  /** Tick of the last dry-fire click (-1 = never). The game turns a click on the current tick into an event. */
  dryClickTick: number
  /** Tick the last reload began (-1 = never): the source's reload event fires at the start, once (player.cpp:2756). */
  reloadStartTick: number
  /** Tick of the last zoom toggle that raises the bots' zoom event (-1 = never; the weapons' SecondaryAttack). */
  zoomEventTick: number
  shots: number // consecutive-shot counter (integer; steps down one per decay step after the 0.4 s hold)
  /** Idle-decay deadline in absolute sim seconds, float32-quantized (source m_flDecreaseShotsFired). Stamped by
   * tickGun when it consumes delayFire on the first no-buttons frame; -1 = unset, which blocks the decay branch. */
  shotsDecreaseAt: number
  /** Source m_bDelayFire: set by firing, consumed by tickGun on the first no-buttons frame (weapons.cpp:1114-1130). */
  delayFire: boolean
  lastShotTick: number
  /** Trigger state on the previous tryFire tick: the release edge clamps the shot counter (source, #90 r3). */
  triggerHeld: boolean
  /** Secondary-attack button state (IN_ATTACK2): the decay branch requires BOTH buttons up
   * (weapons.cpp:1113 `!(usableButtons & (IN_ATTACK | IN_ATTACK2))`). UNWIRED 12-04: no input path
   * sets FireInput.trigger2 yet, so the gate reduces to !trigger in practice (ledger 1.142 follow-up). */
  secondaryHeld: boolean
  /** Stored reference accuracy (m_flAccuracy). Set by Deploy/Reload to the weapon's base and
   * REPLACED after each shot; never recomputed from the counter, so a stale value survives
   * idle while only the shot counter decays (rig, M4A1, 2026-12-03). 0 when unmodeled. */
  acc: number
  lastFire: number // sim seconds of the previous shot; 0 = never fired (accModel)
  punchPitch: number // degrees, positive = view kicked up
  punchYaw: number
  punchRoll: number // degrees, camera roll (landing punch). Never offsets the fire direction.
  yawDir: 1 | -1
  /** Reference m_iDirection as a sign, see kickBack. */
  kickDir: 1 | -1
  scoped: number // 0 = unscoped, else index+1 into scope list
  silenced: boolean // silencer fitted (weapons with a silencer)
  nextSecondaryTick: number // zoom toggle is blocked until this tick
  /** Mirror of the reference m_iShotsFired for the glock18: `++` on every press frame whose attack gate is open (a held button counts even though no shot leaves), zero when no fire button is down (wpn_glock18.cpp:161-172, weapons.cpp:1130-1141). Kept apart from `shots`, which drives the sim's spread and recoil model. */
  shotsFired: number
  /** Length of each pellet's UNnormalized direction (forward + spread terms) from the last round: FireBullets3 traces to src + vecDir * range with that unnormalized vector, so tr.flFraction * range is the traveled distance divided by this length (cbase.cpp:1431-1432). 1 when unset. */
  rayRawLen: number[]
  burstMode: boolean // burst-fire mode on (weapons with a burst def)
  /** Float32 attack timers for the source-ported fire paths. The existing integer gates still
   * carry deploy/reload/dry restrictions and the gate cadence outside the burst countdown. */
  primaryCd: number
  secondaryCd: number
  burstLeft: number // follow-up rounds still to fire
  burstNextTick: number // tick the next follow-up round fires
  burstSpread: number // round-1 spread, captured at the burst press (famas m_fBurstSpread path)
  resumeScope: number // AWP auto-rezoom: scope index to restore when the primary cooldown expires, 0 = none
}

export function newGun(id: string): GunState {
  const w = weapon(id)
  return {
    weaponId: id,
    // Source: no-clip weapons (WEAPON_NOCLIP: knife, nades) carry m_iClip = -1 and no ammo type,
    // so the oracle's clip/ammo fields read -1 with the knife out (session fixture f1089). [R]
    ammo: w.mag === 0 ? -1 : w.mag,
    reserve: w.mag === 0 ? -1 : w.reserve,
    nextFireTick: 0,
    deployUntilTick: 0,
    reloadDoneTick: 0,
    shellState: 0,
    shellIdleTick: 0,
    shellsLoaded: 0,
    dryClickTick: -1,
    reloadStartTick: -1,
    zoomEventTick: -1,
    shots: 0,
    shotsDecreaseAt: -1,
    delayFire: false,
    lastShotTick: -1000,
    triggerHeld: false,
    secondaryHeld: false,
    acc:
      w.accModel?.init ??
      w.cubicAcc?.deploy ??
      w.cubicAcc?.base ??
      w.autoSniperSpread?.acc?.init ??
      0,
    lastFire: 0,
    punchPitch: 0,
    punchYaw: 0,
    punchRoll: 0,
    yawDir: 1,
    kickDir: id === 'g3sg1' || id === 'sg550' ? 1 : -1,
    scoped: 0,
    silenced: false,
    nextSecondaryTick: 0,
    shotsFired: 0,
    rayRawLen: [],
    burstMode: false,
    primaryCd: 0,
    secondaryCd: 0,
    burstLeft: 0,
    burstNextTick: 0,
    burstSpread: 0,
    resumeScope: 0,
  }
}

export interface FireInput {
  tick: number
  seed: number // 0-255, from the client command; drives the reference spread draws
  speed2d: number
  onGround: boolean
  ducked: boolean
  yaw: number
  pitch: number
  trigger: boolean // held
  triggerEdge: boolean // pressed this tick
  trigger2?: boolean // secondary-attack button held (IN_ATTACK2); gates idle decay with trigger. UNWIRED: game.ts never sets it yet (ledger 1.142 follow-up)
  /** Absolute sim seconds (f64); defaults to tick x DT. The f32 idle-decay deadline and comparisons quantize it
   * (judge ruling 2026-12-07), so duel replays pass the rig's timebase. */
  time?: number
  rng: Rng
}

/** Zoom toggle cooldown, ticks (0.3 s). VERIFIED (AWP harness). */
const ZOOM_COOLDOWN_TICKS = 30
/** Shared deploy delay: the reference deploy routine sets the next-attack countdown to 0.75 s. [R] source-read (issue #39, row 1.25). */
export const DEFAULT_DEPLOY_TICKS = 75
/** Glock deploy resets accuracy to this value. [R] source-read (issue #39). */
export const GLOCK_DEPLOY_ACCURACY = 0.9

/**
 * Deploy the gun (weapon switch, spawn, round restart all take this one path). No fire for the deploy delay (AWP 1.45 s),
 * no zoom for the scope lock (AWP 1.0 s). Glock deploy also clears burst mode, the burst counters and resets accuracy.
 * The player-level gate (deployUntilTick) also refuses reload start, zoom, burst and silencer toggles. For the AWP the
 * 1.45 s player gate outlasts the 1.0 s scope timer, so zoom unlocks at 1.45 s (the scope timer stays as the source value).
 * Uses max() so a longer lock already running (silencer toggle) is never shortened. [R]: source-read, not rig-measurable.
 */
export function deployGun(g: GunState, tick: number): void {
  const w = weapon(g.weaponId)
  const until = tick + (w.deployTicks ?? DEFAULT_DEPLOY_TICKS)
  g.deployUntilTick = Math.max(g.deployUntilTick, until)
  g.nextFireTick = Math.max(g.nextFireTick, until)
  if (w.shell) g.shellIdleTick = 0 // DefaultDeploy: m_flTimeWeaponIdle = 1.5 (absolute, long past)
  g.scoped = 0 // deploy resets FOV/zoom to 90 on every path (switch, spawn, round restart, pickup)
  g.resumeScope = 0
  if (w.scopeLockTicks) g.nextSecondaryTick = Math.max(g.nextSecondaryTick, tick + w.scopeLockTicks)
  if (w.burst) {
    g.burstMode = false
    g.burstLeft = 0
    g.burstNextTick = 0
    g.burstSpread = 0
  }
  // Source Deploy sets m_flAccuracy to the weapon's base: the init value for modeled pistols
  // (glock 0.9, usp 0.92; #90 review), the deploy value for the cubic family (M4A1 0.2,
  // rig-confirmed by the per-shot series 2026-12-03).
  if (w.accModel) g.acc = w.accModel.init
  if (w.autoSniperSpread?.acc) g.acc = w.autoSniperSpread.acc.init
  if (w.cubicAcc) {
    g.acc = w.cubicAcc.deploy ?? w.cubicAcc.base
    g.shots = 0 // source Deploy: counter zeroes with the accuracy write (#90 r3 nit)
  }
}

/** Silencer attach/detach (secondary attack): flips the mode and blocks firing for the toggle time. */
export function toggleSilencer(g: GunState, tick: number): boolean {
  const w = weapon(g.weaponId)
  if (!w.silencer || g.reloadDoneTick || tick < g.nextFireTick) return false
  g.silenced = !g.silenced
  g.nextFireTick = tick + Math.round(w.silencer.toggleSeconds * TICK_RATE)
  // CUSP::SecondaryAttack writes GetNextAttackDelay(USP_ADJUST_SIL_TIME).
  // Keep the deadline and let the existing float32 primary gate decide the exact opening frame.
  if (g.weaponId === 'usp') g.primaryCd = setCountdown(w.silencer.toggleSeconds)
  return true
}

/** Damage in the gun's current mode. */
export function currentDamage(w: WeaponDef, g: Pick<GunState, 'silenced'>): number {
  return g.silenced && w.silencer ? w.silencer.damage : w.damage
}

/** Range modifier in the gun's current mode. */
export function currentRangeMod(w: WeaponDef, g: Pick<GunState, 'silenced'>): number {
  return g.silenced && w.silencer?.rangeMod !== undefined ? w.silencer.rangeMod : w.rangeMod
}

/**
 * Source ItemPostFrame idle decay (weapons.cpp:1105-1156, FIXES): on the FIRST no-buttons frame the deadline is
 * m_flDecreaseShotsFired = gpGlobals->time + 0.4f; each later frame with f32(time) > deadline decrements the integer
 * shots counter at most once and re-anchors deadline = CURRENT time + 0.0225f (not deadline + step, so no drift).
 * The deadline and every comparison are float32 end to end; the sim keeps f64 time and converts at the deadline
 * computation and each comparison (judge ruling 2026-12-07: the earlier integer-tick anchor was a fitted anchor;
 * the boundary frame is absolute-time/float32-sensitive, MEASURED: flinch-large steps at release+40 on a 0.0100 s
 * grid at t=200.96, akfire at +39 on a ~0.0102 s grid at t=20.60).
 */
const SHOTS_DECAY_HOLD = Math.fround(0.4)
const SHOTS_DECAY_STEP = Math.fround(0.0225)

/**
 * Offline form of the decay rule above, for replaying a rig capture's frame times. `times` are the capture's
 * PRINTED row times, which are post-frame: frame k works with the time printed at row k-1 (the convention that
 * reproduces both the flinch-large and akfire placements, judge ruling 2026-12-07). Returns the rows on which
 * the counter steps down, starting from the button-up row `releaseRow`.
 */
export function decayStepRows(
  times: readonly number[],
  releaseRow: number,
  maxSteps: number,
): number[] {
  let deadline = Math.fround(Math.fround(times[releaseRow - 1] as number) + SHOTS_DECAY_HOLD)
  const out: number[] = []
  for (let k = releaseRow + 1; k < times.length && out.length < maxSteps; k++) {
    const t = Math.fround(times[k - 1] as number)
    if (t > deadline) {
      out.push(k)
      deadline = Math.fround(t + SHOTS_DECAY_STEP)
    }
  }
  return out
}

/**
 * Auto-reload on an empty magazine (rig-verified timing: starts after the trigger is released, plus any
 * remaining dry-fire lock). Never starts while the trigger is held. Returns true if a reload began.
 */
export function autoReload(g: GunState, tick: number, triggerHeld: boolean): boolean {
  const w = weapon(g.weaponId)
  if (triggerHeld || w.mag === 0 || g.ammo > 0 || tick < g.nextFireTick) return false
  return startReload(g, tick)
}

const ticksOf = (sec: number) => Math.round(sec * TICK_RATE)

/**
 * Frames for a source countdown timer (m_flNextAttack class): the timer starts at the float32 value
 * and loses gpGlobals->frametime (float32 0.01) each frame, the check fires once it reads <= 0 (player.cpp:5510,
 * UTIL_WeaponTimeBase() = 0 under CLIENT_WEAPONS). Values whose float32 accumulation stays positive
 * at sec x 100 frames need one more frame: 2.45 takes 246, not 245 (oracle: AK reload pressed f828
 * refills f1074, session fixture). [R binary]
 */
export const countdownFrames = (sec: number): number => {
  let rem = Math.fround(sec)
  let n = 0
  while (rem > 0) {
    rem = Math.fround(rem - Math.fround(0.01))
    n++
  }
  return n
}

/** True while any reload is in progress (whole-magazine timer or the shotgun shell cycle). */
export function isReloading(g: GunState): boolean {
  return g.reloadDoneTick !== 0 || g.shellState !== 0
}

/**
 * DefaultShotgunReload (weapons.cpp:1576) as the BINARY plays it (oracle 1.201, fixtures
 * weapons-deagle-m3shells / weapons-xm1014shells): state 0 starts the reload (the start delay is
 * also the next-attack lock); the first shell lands one tick after the start-delay countdown
 * expires, with NO extra per-shell wait (oracle m3 reload start ~1508 -> shell in 1565 = +57,
 * xm1014 345 -> 402); shell 2 lands after a doubled insert, +2*countdownFrames(perShell) - 1
 * (m3 +91 -> 1656, xm1014 +61 -> 463; the capture reads it as insert+pump stacked); later shells
 * land every countdownFrames(perShell) + 1 (m3 +47 -> 1703+47k, xm1014 +32 -> 495+32k; the full
 * 8-shell tube spans 373 ticks). [R binary: the source state machine (state 1->2 anim, insert on
 * the gated state-2 branch) cannot put shell 1 at the insert-anim start; the ladder is ported
 * empirically per the oracle-is-truth ruling.] The caller has already applied the deploy and
 * next-attack gates.
 */
function shotgunReloadStep(g: GunState, w: WeaponDef, tick: number): boolean {
  const sh = w.shell
  if (!sh || g.reserve <= 0 || g.ammo >= w.mag) return false
  if (g.shellState === 0) {
    g.shellState = 1
    g.reloadStartTick = tick // SetAnimation(PLAYER_RELOAD) runs on the first step only (weapons.cpp DefaultShotgunReload)
    g.scoped = 0
    g.resumeScope = 0
    g.shellsLoaded = 0
    g.shellIdleTick = tick + countdownFrames(sh.start)
    g.nextSecondaryTick = g.shellIdleTick
    g.nextFireTick = g.shellIdleTick
  } else {
    // The Reload() call reads the idle timer at equality (WeaponIdle needs it strictly past).
    if (g.shellIdleTick > tick) return false
    g.ammo++
    g.reserve--
    g.shellsLoaded++
    g.shellIdleTick =
      tick +
      (g.shellsLoaded === 1 ? 2 * countdownFrames(sh.perShell) - 2 : countdownFrames(sh.perShell))
  }
  return true
}

/**
 * WeaponIdle for shotguns (wpn_m3.cpp:195). Source runs it only on frames with no fire button
 * down, once the idle timer is strictly in the past: it continues a reload while the magazine
 * has room and reserve remains, else pumps (state 0, pump delay).
 */
export function shotgunIdle(g: GunState, tick: number): void {
  const w = weapon(g.weaponId)
  const sh = w.shell
  if (!sh || g.shellState === 0 || !(g.shellIdleTick < tick)) return
  if (tick < g.deployUntilTick) return // the player-level next-attack gate also holds ItemPostFrame
  if (g.ammo !== w.mag && g.reserve > 0) {
    // DefaultShotgunReload returns while np > timebase (weapons.cpp:1583): the insert waits out
    // the float32 countdown, which is what holds shell 1 to +101 after a dry pull (1.357).
    if (tick >= g.nextFireTick && countdownOpen(g.primaryCd)) shotgunReloadStep(g, w, tick)
  } else {
    g.shellState = 0
    g.shellIdleTick = tick + ticksOf(sh.pump)
  }
}

export function startReload(g: GunState, tick: number): boolean {
  const w = weapon(g.weaponId)
  if (tick < g.deployUntilTick) return false // the deploy gate blocks reload start too
  // Source: the reload branch sits behind the attack cycle - no reload mid-cycle (a mid-spray R
  // would re-arm the base accuracy for free) and none during the silencer toggle lock, which
  // holds nextFireTick for its 2 s (#90 r3 review).
  if (tick < g.nextFireTick) return false
  // weapons.cpp:1103: the reload branch also requires np < timebase, so it waits out the float32
  // next-attack countdown - this is what holds a reload during the dry-fire lock (1.357).
  if (!countdownOpen(g.primaryCd)) return false
  if (w.shell) return shotgunReloadStep(g, w, tick)
  if (g.reloadDoneTick || w.mag === 0 || g.ammo >= w.mag || g.reserve <= 0) return false
  g.reloadDoneTick = tick + countdownFrames(w.reload)
  g.reloadStartTick = tick
  g.scoped = 0 // VERIFIED (AWP): reload while zoomed lands on fov 90
  g.resumeScope = 0
  // Source Reload(): the shot counter zeroes and m_flAccuracy returns to the weapon's base,
  // so the next shot fires like a deploy shot (#90 review; source-read, rig-confirmed for the
  // M4A1 per-shot series). Applies at reload START, not when the clip refills.
  if (w.cubicAcc) {
    g.shots = 0
    // reloadAcc where the source Reload value differs from the Deploy value (AUG: 0, #91).
    g.acc = w.cubicAcc.reloadAcc ?? w.cubicAcc.deploy ?? w.cubicAcc.base
  }
  if (w.accModel) g.acc = w.accModel.init
  if (w.autoSniperSpread?.acc) g.acc = w.autoSniperSpread.acc.init
  return true
}

/**
 * SecondaryAttack. M4A1: toggles the silencer and blocks firing for the toggle time
 * (VERIFIED 2.0 s). Scoped weapons: cycle zoom 90 -> 40 -> 10 -> 90 with a 0.3 s cooldown
 * (VERIFIED, AWP). Gated while a reload countdown is positive (the engine's gate sits one frame
 * up the stack, see below).
 */
export function secondaryAttack(g: GunState, tick: number): void {
  const w = weapon(g.weaponId)
  // Reload gate, engine form (judge 12-10 re-scope, ruling (a) reversed): the weapon-branch
  // condition itself has no reload check (`(usableButtons & IN_ATTACK2) &&
  // CanAttack(m_flNextSecondaryAttack, ...)`, weapons.cpp:1060-1068 [R] @1f16a7f; the reload
  // completes above and falls through, :1040-1058; DefaultReload never touches
  // m_flNextSecondaryAttack, :1552-1571). The gate is the CALLER: CBasePlayer::ItemPostFrame
  // returns early while m_flNextAttack > 0 (player.cpp:7453-7457), so the secondary branch never
  // runs during the reload countdown. tickGun clears reloadDoneTick before the fire logic at the
  // completion tick, so this term blocks until the completion frame, exactly the caller's timing;
  // the branch is level-triggered there (game.ts invokes this while the button is held), so a
  // button held at the completion frame toggles then, and a press released before completion is
  // lost (rig s7-l1 row 1104; the 8 clip-cell class). The shield carve-out (player.cpp:7445-7449
  // runs the secondary branch during reload for shielded weapons) is noted and exempt per Karim's
  // shield exemption.
  if (g.reloadDoneTick || tick < g.nextSecondaryTick || tick < g.deployUntilTick) return
  if (w.silencer) {
    toggleSilencer(g, tick)
  } else if (w.burst) {
    // Glock-18: attack2 toggles burst mode; 0.3 s secondary gate (VERIFIED, issue #22). Not allowed mid-burst.
    if (g.burstLeft > 0) return
    g.burstMode = !g.burstMode
    g.nextSecondaryTick = tick + w.burst.toggleTicks
    // wpn_glock18.cpp:111, wpn_famas.cpp:88 [R @1f16a7f]. A toggle sets only secondary.
    g.secondaryCd = setCountdown(0.3)
  } else if (w.scope) {
    g.scoped = g.scoped >= w.scope.length ? 0 : g.scoped + 1
    g.nextSecondaryTick = tick + ZOOM_COOLDOWN_TICKS
    // Row 1.193 [R]: every scope toggle raises EVENT_WEAPON_ZOOMED (sg552 and aug under the fixes flag, which the oracle builds with).
    g.zoomEventTick = tick
  }
}

/** Per-tick housekeeping: reload completion, accuracy and punch recovery. */
export function tickGun(g: GunState, tick: number, time = tick * DT, buttonsDown?: boolean): void {
  const w = weapon(g.weaponId)
  // Source decrements at PostThink end (player.cpp:5496-5497). Because tickGun runs
  // before the gameplay checks, the value here includes the previous frame's decrement.
  // The duel sampler applies the current frame's decrement to print without mutating the gun.
  g.primaryCd = decPrimary(g.primaryCd)
  g.secondaryCd = decSecondary(g.secondaryCd)
  if (g.reloadDoneTick && tick >= g.reloadDoneTick) {
    const take = Math.min(w.mag - g.ammo, g.reserve)
    g.ammo += take
    g.reserve -= take
    g.reloadDoneTick = 0
  }
  // VERIFIED (AWP): once the bolt cycle ends, the server restores the zoom held when the shot fired.
  if (g.resumeScope && tick >= g.nextFireTick) {
    g.scoped = g.resumeScope
    g.resumeScope = 0
  }
  // Source ItemPostFrame (weapons.cpp:1114-1156, FIXES; judge-confirmed 2026-12-08):
  // - m_bDelayFire (delayFire, set by firing) is CONSUMED on the first no-buttons frame: the counter clamps
  //   to 15 and the deadline stamps f32(time) + 0.4f. That frame does NOT step (the session differential
  //   caught the sim stepping on the consume frame against a deadline 9 s stale: frame 1735, sim 1->0 while
  //   the oracle held 1).
  // - Each LATER no-buttons frame with f32(time) > deadline steps the INTEGER counter down at most once,
  //   re-anchoring from the CURRENT time + 0.0225f, and the step that reaches 0 resets the accuracy to
  //   GetBaseAccuracy (FIXES; the legacy build let it go stale). The source never clears the deadline.
  // - Stamp and step read THIS tick's f32(time) (tickGun's clock; tryFire's tick runs one later in Game.step).
  // buttonsDown is this tick's button state where the caller has it (the game loop and firing harnesses);
  // the held-state fallback serves idle-only callers.
  const buttonsUp = buttonsDown !== undefined ? !buttonsDown : !g.triggerHeld && !g.secondaryHeld
  if (buttonsUp && g.delayFire) {
    g.delayFire = false
    if (g.shots > 15) g.shots = 15
    g.shotsDecreaseAt = Math.fround(Math.fround(time) + SHOTS_DECAY_HOLD)
  } else if (
    buttonsUp &&
    w.cubicAcc &&
    g.shots > 0 &&
    g.shotsDecreaseAt >= 0 &&
    Math.fround(time) > g.shotsDecreaseAt
  ) {
    g.shotsDecreaseAt = Math.fround(Math.fround(time) + SHOTS_DECAY_STEP)
    g.shots = Math.max(0, Math.ceil(g.shots - 1e-9) - 1)
    if (g.shots === 0) g.acc = w.cubicAcc.resetAcc ?? w.cubicAcc.deploy ?? w.cubicAcc.base
  }
  const len = Math.hypot(g.punchPitch, g.punchYaw, g.punchRoll)
  if (len > 0) {
    const dec = (10 + len * 0.5) * DT // reference PM_DropPunchAngle: len -= (10 + len*0.5) * frametime (VERIFIED, USP replay)
    const k = Math.max(0, len - dec) / len
    g.punchPitch *= k
    g.punchYaw *= k
    g.punchRoll *= k
  }
}

/**
 * Landing view punch: a landing at fall velocity >= 296 u/s (rig-bracketed (288, 296], issue #33; not the source's 250) rolls the view by fallVelocity x 0.013 degrees (judge ruling
 * on issue #23: the original game DLL assigns punchangle[2], the roll component, and the rig capture read
 * punch.z; an earlier version of this port wrongly used pitch). Assigned, not added. Pitch and yaw punch (recoil)
 * are untouched and roll never enters the fire direction. It recovers through the shared decay (tickGun), where
 * the reference decays the punch vector's full length. Returns whether it fired. VERIFIED magnitude; the lean
 * direction (sign) is not observable in the rig data: positive roll here, drawn as a lean by the client [R].
 */
export function landingPunch(g: Pick<GunState, 'punchRoll'>, fallVelocity: number): boolean {
  if (fallVelocity < LANDING_PUNCH_MIN_VELOCITY) return false
  g.punchRoll = fallVelocity * LANDING_PUNCH_SCALE
  return true
}

/** Shot-count accuracy factor relative to the first shot (1 = best). */
export function accuracyFactor(w: WeaponDef, shots: number): number {
  if (w.cls === 'shotgun' || w.cls === 'knife') return 1
  if (w.cls === 'sniper' && !w.auto) return 1
  const acc = Math.min(w.accCap, 0.35 + shots ** 3 / 200)
  return acc / 0.35
}

/** Current spread half-width in unit-direction space. Walking (<140 u/s) counts as standing. */
export function currentSpread(
  w: WeaponDef,
  g: GunState,
  i: Pick<FireInput, 'speed2d' | 'onGround' | 'ducked'>,
): number {
  if (w.cubicAcc && w.cubicSpread) {
    // The stored accuracy, exactly as the reference keeps it: Deploy/Reload wrote the base,
    // each shot replaced it post-fire (tryFire), trigger release clamped the counter to 15,
    // and idle left the value untouched while only the counter decayed (rig: a stale 1.0
    // still fires after 1.5 s idle, 2026-12-03).
    const acc = g.acc
    const t = w.cubicSpread
    const moveAbove = t.moveAbove ?? MOVING_THRESHOLD
    if (i.onGround && i.speed2d <= moveAbove)
      // The source else-branch covers BOTH stand and crouch (only air and >140 u/s split off),
      // so the ducked cone is this same value; rig could not reach crouch on fake clients [R].
      return (g.silenced ? (t.silStand ?? t.stand) : t.stand) * acc + (t.standBase ?? 0)
    if (!i.onGround && t.airBase !== undefined && t.airSlope !== undefined)
      return t.airBase + t.airSlope * acc
    if (i.onGround && t.moveBase !== undefined && t.moveSlope !== undefined)
      return t.moveBase + t.moveSlope * acc
    // #91 AUG: states with no rig-measured constants fall through to the legacy placeholder
    // normalization below (cone * acc/0.35).
  }
  if (w.autoSniperSpread) {
    const t = w.autoSniperSpread
    let k: number
    let flat: boolean
    if (!i.onGround) {
      k = t.air
      flat = false
    } else if (i.speed2d > 0) {
      k = t.move
      flat = !!t.flatMove
    } else if (i.ducked) {
      k = t.duck
      flat = false
    } else {
      k = t.stand
      flat = false
    }
    const unscoped = g.scoped === 0
    const k2 = unscoped && t.unscopedInsideAcc ? k + t.unscopedAdd : k
    const s = flat || !t.acc ? k2 : k2 * (1 - g.acc)
    return unscoped && !t.unscopedInsideAcc ? s + t.unscopedAdd : s
  }
  if (w.stateSpread) {
    const t = w.stateSpread
    let s = t.stand
    if (!i.onGround) s = t.air
    else if (i.speed2d > t.fastAbove) s = t.fast
    else if (i.speed2d > t.midAbove) s = t.mid
    else if (i.ducked) s = t.duck
    return s + (g.scoped === 0 ? t.unscopedAdd : 0)
  }
  let base = w.spreadStand
  if (!i.onGround) base = w.spreadAir
  else if (i.speed2d > MOVING_THRESHOLD) base = w.spreadMove
  else if (i.ducked && w.cls === 'sniper') base = 0
  else if (i.ducked && w.id === 'deagle') base *= 0.85
  // VERIFIED for glock (reverse-engineered + harness): spread = k * (1 - acc).
  // The reference treats any velocity > 0 as moving for this weapon class.
  if (w.accModel) {
    const m = w.accModel
    const b = g.burstMode ? w.burstAccModel : undefined
    const s = g.silenced ? w.silencer : undefined
    const k = !i.onGround
      ? (b?.kAir ?? s?.kAir ?? m.kAir)
      : i.speed2d > 0
        ? (b?.kMove ?? s?.kMove ?? m.kMove)
        : i.ducked
          ? (b?.kDuck ?? s?.kDuck ?? m.kDuck)
          : (b?.kStand ?? s?.kStand ?? m.kStand)
    return k * (1 - g.acc)
  }
  // cubicAcc without cubicSpread (AK family, #91): the stored accuracy drives the legacy
  // placeholder cones (UNVERIFIED cones, source-led curve): spread = cone * acc/0.35, matching
  // the legacy accuracyFactor normalization so cone values keep their meaning at acc 0.35.
  let s = base * (w.cubicAcc ? g.acc / 0.35 : accuracyFactor(w, g.shots))
  if (w.cls === 'sniper' && w.scope && g.scoped === 0) s += 0.08
  return s
}

/**
 * Reference KickBack contract (weapons.cpp:733-768, ADD branch = the stock binary; VERIFIED on AK,
 * M4A1 stand set): shot 1 adds (upBase, lateralBase); shot n > 1 adds (upBase + upMod*n, lateralBase
 * + lateralMod*n). A max of 0 makes the axis boundaryless; otherwise a punch already past the bound
 * gets no kick (left, not clamped back) and the kick clamps at the max. The lateral direction flips
 * when RANDOM_LONG(0, directionChange) == 0; direction_change 0 consumes no RNG and never flips.
 * The past-bound state is unreachable through game play in the replica: punch is tracked per gun
 * (clamped at the weapon's own max), while the source's punchangle is player-level, shared across
 * weapons (ledger 1.147).
 */
// kickDir is the reference m_iDirection as a sign (1 = direction 1 = positive kick, -1 = direction 0 = negative kick, weapons.cpp 756-763, 791-804). It is per weapon
// INSTANCE: it starts at 0 (negative) because nothing initializes it except the g3sg1 and sg550 fire functions (=1, wpn_g3sg1.cpp:189, wpn_sg550.cpp:192, as ruled; not read by me), it is changed
// only by the flip draw, and it persists across shots, reloads and rounds (a respawn builds a fresh gun, so it is 0 again). MEASURED: the first m4a1 lateral kick is
// negative in cells lf-m4a1-s1/s0/s12345 (PR #849). The non-KickBack recoil path keeps yawDir.
/** Test seam (default off, measurement only): never flip the lateral kick direction. The draw is still consumed. Mutant for the kb-flip cells. */
export const kickSwitches = { noFlip: false }

export function kickBack(g: GunState, k: KickBack, n: number, rng: Rng): void {
  const up = n <= 1 ? k.upBase : k.upBase + k.upMod * n
  const side = n <= 1 ? k.lateralBase : k.lateralBase + k.lateralMod * n
  if (k.upMax === 0) g.punchPitch += up
  else if (g.punchPitch < k.upMax) g.punchPitch = Math.min(g.punchPitch + up, k.upMax)
  if (k.lateralMax === 0) g.punchYaw += side * g.kickDir
  else if (Math.abs(g.punchYaw) < k.lateralMax)
    g.punchYaw = Math.max(-k.lateralMax, Math.min(k.lateralMax, g.punchYaw + side * g.kickDir))
  if (k.directionChange > 0) {
    const flip = rng.next() < 1 / (k.directionChange + 1)
    if (flip && !kickSwitches.noFlip) g.kickDir = g.kickDir === 1 ? -1 : 1
  }
}

/**
 * Try to fire. Returns the pellet ray directions (unit vectors) if a shot left the
 * barrel this tick, else null.
 */
export function tryFire(g: GunState, i: FireInput): Vec3[] | null {
  const w = weapon(g.weaponId)
  // The release-edge clamp + deadline stamp live in tickGun, which consumes delayFire on the first
  // no-buttons frame (weapons.cpp:1114-1130 m_bDelayFire; judge-confirmed 2026-12-08): stamp and step must
  // read tickGun's clock - tryFire's tick runs one later in Game.step. Modeled for the cubicAcc family
  // only; other families unverified (#91 rows).
  g.triggerHeld = i.trigger
  g.secondaryHeld = i.trigger2 === true
  // Source ItemPostFrame: with no fire button down a pistol's m_iShotsFired returns to 0.
  if (w.shotsFiredMirror && !i.trigger && !i.trigger2) g.shotsFired = 0
  if (g.reloadDoneTick) return null
  if (!i.trigger) return null
  // Semi branch (judge-confirmed 2026-12-08): `++m_iShotsFired > 1` inside GLOCK18Fire (wpn_glock18.cpp)
  // returns before any timer or clip is touched. A press while the refire gate is closed calls nothing
  // (the IN_ATTACK branch in weapons.cpp runs PrimaryAttack only when CanAttack passes), the first HELD
  // frame after the gate opens fires (counter 0->1), later held frames bump and return; a no-buttons
  // frame zeroes the counter above (weapons.cpp, pistols). No fresh press edge is
  // required: the counter, not the edge, is the semi-auto gate. Burst mode takes the other branch (it
  // resets m_iGlock18ShotsFired, not m_iShotsFired) and keeps the press edge.
  if (w.shotsFiredMirror && !(w.burst && g.burstMode)) {
    // A press edge on a stream that reads held implies a release cmd between ticks (issue #37,
    // INFERRED: no rig pin shows an inter-tick release; it reaches the sim only on multi-cmd
    // ticks, firePresses > 0). That release's ItemPostFrame zeroed the counter (weapons.cpp
    // pistols zeroing, per-cmd PostThink [R]). Zero before the gate so the re-press reads
    // counter 0. Inert for bot streams: every bot edge follows a real release frame, which
    // already zeroed above (MEASURED: the #973 kills-band ablations (a)=(b)=(c)=(d) exactly).
    if (i.triggerEdge) g.shotsFired = 0
    // The fire gate reads the float32 next-attack countdown <= 0 (weapons.cpp:887 via :1073); the
    // dry-fire 0.2f write holds a semi re-click to +20 (1.357).
    if (!countdownOpen(g.primaryCd) || i.tick < g.nextFireTick) return null
    g.shotsFired++
    if (g.shotsFired > 1) return null
  } else {
    // Burst mode fires on the HELD attack button once the gate is open [R @1f16a7f]:
    // ItemPostFrame's primary branch reads the held pev->button & IN_ATTACK mask, no edge and no
    // button clear (weapons.cpp:1074-1099), and the glock's burst PrimaryAttack fires
    // unconditionally - the once-per-press counter sits in the SEMI branch only
    // (wpn_glock18.cpp:114-175). The earlier "burst keeps the press edge" claim here was a sim
    // invention with no source behind it (superseded; judge 12-09, ledger row with the PR).
    // Non-burst semi guns keep the press edge.
    if (!w.auto && !(w.burst && g.burstMode) && !i.triggerEdge) return null
    // The burst gate is the float32 countdown (wpn_glock18.cpp:239 sets GetNextAttackDelay(0.5);
    // weapons.cpp:887, via :1073, reads it <= 0). Other weapons keep the integer tick gate.
    // The countdown is an ADDITIONAL gate: every other writer of the integer gate (deploy, reload,
    // dry-fire lock) still blocks, as before the port.
    if (w.burst && g.burstMode && BURST_CYCLE_SECONDS[g.weaponId] !== undefined) {
      if (!countdownOpen(g.primaryCd) || i.tick < g.nextFireTick) return null
    } else if (!countdownOpen(g.primaryCd) || i.tick < g.nextFireTick) return null
  }
  if (w.mag > 0 && g.ammo <= 0) {
    // Dry fire [R] (row 1.27, source-read): click, no shot, no reload, next-attack lock 0.2 s. The reload
    // starts later via autoReload, only on a tick with no trigger pull and the lock expired.
    g.dryClickTick = i.tick
    // GLOCK18Fire updates m_flAccuracy and m_flLastFire BEFORE its empty-clip return (wpn_glock18.cpp:176-189 then 191-205).
    if (w.accModel) stepAccModel(g, w, i.tick)
    if (w.shell) {
      // Stock build (BUILD_LATEST_FIXES off, wpn_m3.cpp:96-104 / wpn_xm1014.cpp:96-102, row 1.27 assumption): an empty
      // pull calls Reload() FIRST (it passes the attack gate here and starts the shell reload), then overwrites the
      // next attack with GetNextAttackDelay(1.0): a 1.0 s lock.
      startReload(g, i.tick)
      g.primaryCd = setCountdown(1.0)
    } else {
      // GLOCK18Fire's empty-clip return stores GetNextAttackDelay(0.2) (wpn_glock18.cpp:197 [R]).
      // GetNextAttackDelay returns the plain delay constant on this build (weapons.cpp:1755-1790:
      // REGAMEDLL_FIXES defined, REGAMEDLL_BUILD_6153 not), so the write is float32 0.2 (1.357).
      // The chain crosses <= 0 at 20 decrements, matching the old integer 20-tick lock exactly;
      // the rig's 21-row held-burst Glock re-click gaps are the 0.5-write chain crossing at 51
      // followed by the dry 0.2 write (fixture s1-l4 4431->4482), not a dry-lock mismatch.
      g.primaryCd = setCountdown(0.2)
    }
    return null
  }
  // m_fBurstSpread: the cone at the press, BEFORE the shot advances the accuracy ladder
  // (wpn_famas.cpp:104-115: the caller computes flSpread from m_flAccuracy, FamasFire then
  // increments m_iShotsFired and updates m_flAccuracy).
  const burstCone =
    w.burst && g.burstMode && w.burst.round1Spread
      ? currentSpread(w, g, i) + (w.burst.spreadAdjust ?? 0)
      : 0
  const rays = fireRound(g, w, i)
  if (w.shell) {
    // PrimaryAttack: a shot cancels any reload in progress (m_fInSpecialReload = 0). With rounds
    // left the idle timer restarts at idleAfterFire; on the last round the source writes an
    // absolute 0.875 / 0.75 (already past), so the idle path runs again at once.
    g.shellState = 0
    g.shellIdleTick = g.ammo > 0 ? i.tick + ticksOf(w.shell.idleAfterFire) : 0
  }
  if (w.burst && g.burstMode) {
    // One press = `rounds` rounds. Follow-ups come from tryBurstFollowUp on later ticks; the primary gate
    // after the burst is gateTicks from this press (rig-bracketed (0.43, 0.52] s, see weapons.ts).
    g.burstLeft = w.burst.rounds - 1
    g.burstNextTick = i.tick + burstSpacing(w.burst, 0)
    g.burstSpread = burstCone // m_fBurstSpread (famas); unused by the glock
    g.nextFireTick = i.tick + w.burst.gateTicks
    // Rig #107: GLOCK18Fire also sets nextSecondaryAttack to the 0.5 s cycle, so a burst
    // toggle within 0.5 s of a burst round is eaten.
    g.nextSecondaryTick = Math.max(g.nextSecondaryTick, i.tick + w.burst.gateTicks)
  }
  return rays
}

/** Gap before the n-th burst follow-up (0-based): a single number for the glock (no time check
 * in FireRemaining), a per-follow-up list for the famas (m_flFamasShoot +0.05, then nexttime 0.1f). */
function burstSpacing(b: NonNullable<WeaponDef['burst']>, n: number): number {
  return typeof b.spacingTicks === 'number'
    ? b.spacingTicks
    : b.spacingTicks[Math.min(n, b.spacingTicks.length - 1)]
}

/**
 * Burst follow-up damage = FireRemaining's FireBullets3 base: GLOCK18_DAMAGE 25 with range modifier 0.9 (weapons.cpp:839-846,
 * SOURCE-READ). MEASURED on the committed fixtures: glock-core ladder-128-burst raw 24 at 119.2 u (25 x 0.9^(119.2/500) = 24.4) and the
 * 10 ms duel cell f10-s12345 rows 1077/1078 (22 at 559.7 u, 25 x 0.9^(559.7/500) = 22.22). The older base-18 fit (builder amendment
 * 12-03, '17.0@145 ... 16.0@392') is STALE: its logged condition is unrecorded and the raw damage contradicts it.
 */
export const BURST_FOLLOWUP_DAMAGE = 25
export const BURST_FOLLOWUP_RANGEMOD = 0.9
/**
 * Test oracle for the row-1.17 follow-up damage model 18 x 0.9^(d/500). Production applies the
 * same constants through the 1.119 chain in game.ts (base BURST_FOLLOWUP_DAMAGE, rangeMod
 * BURST_FOLLOWUP_RANGEMOD); this helper exists so unit pins can check the model arithmetic
 * directly at the rig-measured distances.
 */
export function burstFollowUpDamage(dist: number): number {
  return Math.floor(BURST_FOLLOWUP_DAMAGE * BURST_FOLLOWUP_RANGEMOD ** (dist / 500))
}

/**
 * Next round of a burst in progress, 10 ms after the previous one (VERIFIED on the reference binary;
 * source-correct: the glock's ItemPostFrame, weapons.cpp:990-992, calls FireRemaining with no time
 * comparison - the 0.1 s shootTime is ignored for the glock). Independent of the trigger. Stops when
 * the magazine is empty, a reload starts, or the weapon is no longer in burst mode.
 */
export function tryBurstFollowUp(g: GunState, i: FireInput): Vec3[] | null {
  if (g.burstLeft <= 0 || i.tick < g.burstNextTick) return null
  const w = weapon(g.weaponId)
  if (!w.burst || g.reloadDoneTick || g.ammo <= 0) {
    g.burstLeft = 0
    return null
  }
  g.burstLeft--
  g.burstNextTick = i.tick + burstSpacing(w.burst, w.burst.rounds - 1 - g.burstLeft)
  const keepGate = g.nextFireTick
  // FireRemaining path (rig #107): flat spread 0.05, no m_flAccuracy / m_flLastFire touch.
  const rays = fireRound(g, w, i, true)
  g.nextFireTick = keepGate
  return rays
}

/**
 * The glock accuracy ladder step (GLOCK18Fire top): `m_flAccuracy -= (0.325 - (time - m_flLastFire)) * 0.275`, clamped, then
 * `m_flLastFire = time`. SOURCE-READ: it runs on every GLOCK18Fire call, including the empty-clip click that returns right after
 * (the clip check comes after this block), so a dry fire also lowers accuracy.
 */
function stepAccModel(g: GunState, w: WeaponDef, tick: number): void {
  const m = w.accModel
  if (!m) return
  const t = tick * DT
  if (g.lastFire > 0) {
    g.acc -= (m.decayConst - (t - g.lastFire)) * m.decayRate
    g.acc = Math.min(m.max, Math.max(m.min, g.acc))
  }
  g.lastFire = t
}

/** One round leaving the barrel: spread, ammo, accuracy and recoil updates. Gate checks are the caller's.
 * `followUp` is the burst FireRemaining path (rig #107): flat spread 0.05, accuracy/lastFire untouched. */
function fireRound(g: GunState, w: WeaponDef, i: FireInput, followUp = false): Vec3[] {
  // Auto-snipers (sg550): the source computes m_flAccuracy from the shot spacing AT the top of
  // the Fire call, before the cone is read (g3sg1 computes it too but its cone is flat).
  if (w.autoSniperSpread?.acc && !followUp) {
    const m = w.autoSniperSpread.acc
    const t = i.tick * DT
    g.acc =
      g.lastFire > 0
        ? Math.min(m.cap, (t - g.lastFire) * m.slope + m.base)
        : (m.firstShot ?? m.init)
  }
  const spread = followUp
    ? w.burst?.round1Spread
      ? g.burstSpread // m_fBurstSpread: the spread captured at round 1 (famas)
      : 0.05 // glock FireRemaining: flat 0.05 (rig #107)
    : w.burst?.round1Spread && g.burstMode
      ? currentSpread(w, g, i) + (w.burst.spreadAdjust ?? 0) // burst round 1: the source's burst branch skips the auto +0.01 (wpn_famas.cpp:117-119)
      : currentSpread(w, g, i)
  const pitch = i.pitch - g.punchPitch
  const yaw = i.yaw + g.punchYaw
  const f = forwardOf(yaw, pitch)
  const r = rightOf(yaw)
  const u = upOf(yaw, pitch)
  const rays: Vec3[] = []
  g.rayRawLen = []
  for (let p = 0; p < w.pellets; p++) {
    const [sx, sy] = w.shell ? buckshotSpread(i.rng) : bulletSpread(i.seed + p * 4)
    const raw: Vec3 = [
      f[0] + (r[0] * sx + u[0] * sy) * spread,
      f[1] + (r[1] * sx + u[1] * sy) * spread,
      f[2] + (r[2] * sx + u[2] * sy) * spread,
    ]
    g.rayRawLen.push(Math.hypot(raw[0], raw[1], raw[2]))
    rays.push(norm(raw))
  }
  if (w.mag > 0) g.ammo--
  g.nextFireTick = i.tick + (w.cycleTicks ?? Math.max(1, Math.round((60 / w.rpm) * TICK_RATE)))
  g.lastShotTick = i.tick
  // VERIFIED (source, M4A1/AWP only): a shot blocks zoom/silencer for the whole cycle
  if (w.shotBlocksSecondary) g.nextSecondaryTick = Math.max(g.nextSecondaryTick, g.nextFireTick)
  // SOURCE-READ (wpn_glock18.cpp:239): `m_flNextPrimaryAttack = m_flNextSecondaryAttack = GetNextAttackDelay(cycle)`, an assignment, on every shot.
  if (w.shotSetsSecondary && !followUp) g.nextSecondaryTick = g.nextFireTick
  if (!followUp) {
    const cycle =
      (g.burstMode ? BURST_CYCLE_SECONDS[g.weaponId] : undefined) ??
      PAIRED_FIRE_CYCLE_SECONDS[g.weaponId]
    if (cycle !== undefined) g.primaryCd = g.secondaryCd = setCountdown(cycle)
  }
  // m_iShotsFired in a burst (judge ruling 12-04, source-verified): the glock burst counts ZERO
  // (wpn_glock18.cpp:161-172 increments only in the non-burst branch; FireRemaining bumps the
  // per-burst m_iGlock18ShotsFired, never m_iShotsFired); the famas burst counts exactly ONE, the
  // initiating round (wpn_famas.cpp:125); follow-ups of both leave it alone. The old rig #107 pin
  // (every glock round counts) read the per-burst counter.
  const glockBurst = !!w.burst && g.burstMode && !w.burst.round1Spread
  const countsShot = !followUp && !glockBurst
  if (countsShot) {
    g.shots += 1
    g.delayFire = true // source m_bDelayFire: set by firing (weapons.cpp PrimaryAttack paths)
  }
  // cubic family (M4A1): AFTER the shot, replace the stored accuracy from the integer
  // counter including this shot (source-read formula; rig-confirmed ordering: a stale value
  // fires first, the update lands after it, 2026-12-03).
  if (w.cubicAcc && countsShot) {
    const c = w.cubicAcc
    const n = Math.ceil(g.shots - 1e-9) // counter already includes this shot
    const raw = (c.power ?? 3) === 2 ? (n * n) / c.divisor : n ** 3 / c.divisor
    g.acc = Math.min(c.cap, (c.floor === false ? raw : Math.floor(raw)) + c.base)
  }
  // VERIFIED (reverse-engineered + harness): accuracy update runs AFTER the shot's
  // spread was computed, so the first two shots fire at the initial accuracy.
  // Burst follow-ups skip it (rig #107: FireRemaining never touches m_flAccuracy/m_flLastFire).
  if (w.accModel && !followUp) {
    stepAccModel(g, w, i.tick)
  } else if (w.autoSniperSpread?.acc && !followUp) {
    g.lastFire = i.tick * DT
  }
  if (followUp) {
    // FireRemaining never calls KickBack: no punch on follow-up rounds (famas capture: the
    // round-1 pitch only decays through the burst, 0.625 -> 0.185 at +5 -> 0 at +8).
  } else if (w.flatKick) {
    g.punchPitch += w.recoil // flat KickBack(up,0,0,0,0,0,0): no lateral, no cap
  } else if (w.flatKickRange) {
    // Shotguns (row 1.147, wpn_m3/wpn_xm1014 #else): punch.x -= SharedRandomLong(seed+1, lo, hi)
    // directly - boundaryless, no lateral. Source branches on FL_ONGROUND, not duck.
    const range = i.onGround ? w.flatKickRange.ground : w.flatKickRange.air
    g.punchPitch += sharedRandomLong(i.seed + 1, range[0], range[1])
  } else if (w.autoSniperKick) {
    // Auto-snipers (row 1.147, wpn_sg550/wpn_g3sg1 #else): punch.x -= SharedRandomFloat(seed+4,
    // upMin, upMax) + punch.x x 0.25. In the reference's negative-up coordinates the 0.25 term
    // leaks 25% of the standing punch per shot (punch = punch x 0.75 + draw here); at the 0.25 s
    // fire cycle decay clears the punch first, so the term is dead-but-faithful (rig 12-04).
    // punch.y += SharedRandomFloat(seed+5, -lat, lat): independent sign per shot, no clamps.
    const k = w.autoSniperKick
    g.punchPitch = g.punchPitch * (1 - k.compound) + sharedRandomFloat(i.seed + 4, k.upMin, k.upMax)
    g.punchYaw += sharedRandomFloat(i.seed + 5, -k.lat, k.lat)
  } else {
    // Reference KickBack branch order is per-weapon (row 1.147, the if/else chain in each
    // wpn_*.cpp): most check move (velocity > 0) before air (wpn_ak47.cpp:156-170); M249/UMP45/
    // MAC10 check air before move (wpn_m249.cpp:153-167). First matching branch wins; only
    // rig-verified branches carry a tuple, and an unported branch falls through to the legacy
    // [R] heuristic below.
    const set = w.kick
    const k = set
      ? (() => {
          if (w.kickAirFirst) {
            if (!i.onGround) return set.air
            if (i.speed2d > 0) return set.move
          } else {
            if (i.speed2d > 0) return set.move
            if (!i.onGround) return set.air
          }
          return i.ducked ? set.duck : set.stand
        })()
      : undefined
    if (k) {
      // Same counter read as the accuracy update above: ceil of the post-increment counter
      // (#90 r3 review; Math.round read one lower on a fractionally decayed counter).
      kickBack(g, k, Math.ceil(g.shots - 1e-9), i.rng)
    } else {
      const kick = w.recoil * (i.ducked ? 0.9 : 1) * (1 + Math.min(g.shots, 10) * 0.1)
      g.punchPitch = Math.min(g.punchPitch + kick, w.recoilMax)
      if (i.rng.next() < 1 / 9) g.yawDir = g.yawDir === 1 ? -1 : 1
      g.punchYaw = Math.max(
        -w.recoilMax / 2,
        Math.min(w.recoilMax / 2, g.punchYaw + g.yawDir * w.recoil * 0.3),
      )
    }
  }
  // VERIFIED (AWP): firing zoomed drops to fov 90 for the bolt cycle and arms the auto-rezoom.
  if (w.cls === 'sniper' && !w.auto && g.scoped) {
    g.resumeScope = g.scoped
    g.scoped = 0
  }
  return rays
}
