// Dynamic crosshair, ported from the legacy reference path [R cs16-client]:
// cl_dll/ammo.cpp DrawCrosshair() (the FillRGBA legacy path), GetWeaponAccuracyFlags,
// the Distances table and the iWeaponSpeed switch (ammo.cpp:1199-1289, 1620-1730).
// The retail client.dll may differ, so the retail match stays [U]; this module is the
// cs16-client source recomputed.
//
// The reference crosshair does NOT track the true shot cone. It is an independent HUD
// approximation: a per-weapon base gap and per-shot increment (Distances), stance
// multipliers (duck/run/air/silencer/burst), and a recovery that runs once per REDRAWN
// frame (frame-rate dependent in the source; ported faithfully). The kick counter is
// g_iShotsFired, incremented in each weapon's fire-event handler under EV_IsLocal
// (event_usp.cpp:59, event_m4a1.cpp:59...), which the client's own weapon prediction
// plays (cs_weapons.cpp pfnPlaybackEvent = HUD_PlaybackEvent; server fire events are
// FEV_NOTHOST): the kick lands at the PREDICTED fire, and the server echo never counts
// again. main.ts increments the counter from the FireFeedback viewFire sink (predicted
// shots, burst follow-ups, and the rare unpredicted server event), matching that rule.
// The counter is never reset on weapon switch (the source resets nothing; it only wraps
// g_iShotsFired > 600 back to 1, ammo.cpp:1685).
//
// Integer semantics are load-bearing (review #491): iDistance is an int and every stance
// step is a compound assign (*= 0.5/1.5/2/1.4), truncating after EACH step: silenced USP
// standing is 8 -> 12 -> 16, not 16.8. iLength is an int at the 640 base, truncated
// before width scaling with truncating int division. m_flCrosshairDistance is a float
// (the 0.013 recovery needs it). On-screen coordinates truncate at the FillRGBA call.

/** Distances + accuracy flags per in-map weapon (Distances[weaponid-1], ammo.cpp:1199;
 *  flags per GetWeaponAccuracyFlags, ammo.cpp:1243; speed thresholds ammo.cpp:1643-1658). */
interface XhairSpec {
  base: number
  delta: number
  /** Ducked on ground halves the base (ACCURACY_DUCK). */
  duck: boolean
  /** Speed >= runSpeed grows the base 1.5x (ACCURACY_SPEED). runSpeed 0 = always when not ducked
   *  (the source leaves iWeaponSpeed at 0 for the pistols, so a standing pistol crosshair is
   *  already 1.5x - faithful quirk, not a bug). */
  run: boolean
  runSpeed: number
  /** Airborne doubles the base (ACCURACY_AIR/JUMP). */
  air: boolean
  /** Extra 1.4x when the inaccurate flag is set (silenced USP/M4A1). */
  inaccurate: boolean
  /** Extra 1.4x when the very-inaccurate flag is set (burst Glock). */
  veryInaccurate: boolean
}

const SPECS: Record<string, XhairSpec> = {
  knife: {
    base: 7,
    delta: 3,
    duck: false,
    run: false,
    runSpeed: 0,
    air: false,
    inaccurate: false,
    veryInaccurate: false,
  },
  usp: {
    base: 8,
    delta: 3,
    duck: true,
    run: true,
    runSpeed: 0,
    air: true,
    inaccurate: true,
    veryInaccurate: false,
  },
  glock: {
    base: 8,
    delta: 3,
    duck: true,
    run: true,
    runSpeed: 0,
    air: true,
    inaccurate: false,
    veryInaccurate: true,
  },
  m4a1: {
    base: 4,
    delta: 3,
    duck: false,
    run: true,
    runSpeed: 140,
    air: true,
    inaccurate: true,
    veryInaccurate: false,
  },
}

/** Weapons that draw NO crosshair in the reference (ammo.cpp:1624-1631 early return), scoped or not. */
const NO_CROSSHAIR = new Set(['awp'])

export interface XhairState {
  /** m_flCrosshairDistance: the running gap in 640-width pixels (a float in the source). */
  dist: number
  /** m_iAlpha: starts at 200 (ammo.cpp:294), recovers +2 per redraw, drops 40 per shot (min 120). */
  alpha: number
  /** m_iAmmoLastCheck: shot count at the last redraw. */
  lastShots: number
}

export function newXhairState(): XhairState {
  return { dist: 0, alpha: 200, lastShots: 0 }
}

export interface XhairFrame {
  ducked: boolean
  onGround: boolean
  /** 3D velocity length in u/s (g_flPlayerSpeed = pev->velocity.Length()). */
  speed: number
  silenced: boolean
  burst: boolean
  /** Own shots PLAYED on this client (g_iShotsFired: predicted fire events; wraps > 600 to 1,
   *  never reset on weapon switch - main.ts owns the counter and the wrap). */
  shots: number
}

export interface XhairOut {
  /** Gap from screen center to the near end of each arm, px at this width (int coords,
   *  truncated as the FillRGBA call truncates the float). */
  gapPx: number
  /** Arm length, px at this width: iLength int at the base width, then truncating int scaling. */
  lenPx: number
  /** 0..1 arm opacity (m_iAlpha/255). */
  alpha: number
  /** The stance-adjusted base gap this frame, px at 640 width (iDistance, int; for tests). */
  base: number
}

const MAX_DIST = 15

/** m_iCrosshairScaleBase under cl_crosshair_size auto (CalculateCrosshairSize, ammo.cpp:1768-1776):
 *  640 at width >= 1024, 800 at 641-1023. At width <= 640 the source leaves the base at its -1
 *  init (an unexercised init artifact: the minimum real resolution is 640 wide, where the legacy
 *  path divides by -1); the replica draws unscaled there instead. Labeled replica choice. */
export function crosshairScaleBase(screenW: number): number {
  if (screenW >= 1024) return 640
  if (screenW > 640) return 800
  return screenW
}

/** One redraw of the legacy accumulator (ammo.cpp:1674-1703). Called once per rendered frame. */
export function xhairStep(
  st: XhairState,
  weapon: string,
  f: XhairFrame,
  screenW: number,
): XhairOut | null {
  const spec = SPECS[weapon]
  if (!spec || NO_CROSSHAIR.has(weapon)) return null
  // iDistance is an int in the source: every compound assign truncates after that step.
  let base = spec.base
  if (spec.air || spec.duck || spec.run) {
    if (f.onGround || !spec.air) {
      if (f.ducked && spec.duck) base = Math.trunc(base * 0.5)
      else if (spec.run && f.speed >= spec.runSpeed) base = Math.trunc(base * 1.5)
    } else base = Math.trunc(base * 2)
    if (spec.inaccurate && f.silenced) base = Math.trunc(base * 1.4)
    if (spec.veryInaccurate && f.burst) base = Math.trunc(base * 1.4)
  }
  let shots = f.shots
  if (st.lastShots >= shots) {
    st.dist -= st.dist * 0.013 + 0.1
    st.alpha += 2
  } else {
    st.dist = Math.min(st.dist + spec.delta, MAX_DIST)
    st.alpha = Math.max(st.alpha - 40, 120)
  }
  if (shots > 600) shots = 1 // g_iShotsFired wrap (ammo.cpp:1685), applied at the redraw
  st.lastShots = shots
  st.dist = Math.max(st.dist, base)
  // iLength is an int at the base width, then scaled with truncating int division.
  const lenBase = Math.trunc((st.dist - base) * 0.5 + 5)
  if (st.alpha > 255) st.alpha = 255
  const scaleBase = crosshairScaleBase(screenW)
  return {
    gapPx: Math.trunc((screenW * st.dist) / scaleBase),
    lenPx: Math.trunc((screenW * lenBase) / scaleBase),
    alpha: st.alpha / 255,
    base,
  }
}

/** Drawn for a living, unscoped player whose weapon has a crosshair (the scope overlay replaces it). */
export function crosshairVisible(
  me: { alive: boolean; scoped: number; weapon: string } | undefined,
): boolean {
  return !!me && me.alive && !me.scoped && !NO_CROSSHAIR.has(me.weapon)
}
