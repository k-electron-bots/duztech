// Timed viewmodel motion (issue #53 slice 5): draw on deploy, reload dip, AWP bolt cycle,
// silencer attach/detach. Presentation only, never feeds the sim.
//
// Durations come from the sim weapon def: deployTicks (0.75 s default VERIFIED/[R] row 1.25, AWP
// 1.45 s), reload seconds (M4A1 3.05 VERIFIED; 2.7 is the USP), cycleTicks (AWP 146 VERIFIED). The motion
// SHAPES are [U]: the reference viewmodel animations live in the closed client, so these are
// recorded procedural interpretations (dip down for a reload, rise-in for a draw, a smaller roll
// pulse for the bolt).

import { weapon } from '@duztech/sim'
import { deployMs } from './shot-fx'

export type MotionKind = 'draw' | 'reload' | 'bolt' | 'swing' | 'stab' | 'attach' | 'detach'

export interface Motion {
  kind: MotionKind
  startMs: number
  durationMs: number
}

export interface MotionOffset {
  /** Downward translation in viewmodel units. */
  dip: number
  /** Roll about the barrel axis in radians. */
  roll: number
}

const smooth = (x: number) => x * x * (3 - 2 * x)

// [U] amplitudes, chosen to read clearly on the blocky viewmodel without leaving the frame.
const DRAW_DIP = -14
const RELOAD_DIP = -9
const RELOAD_ROLL = 0.5
const BOLT_ROLL = 0.3
// [U] knife swing/stab (recorded procedural interpretations of the closed v_knife slash/stab
// animations): the swing is a roll sweep across the body with a small raise-and-dip; the stab is
// a slower forward-down thrust. Durations follow the sim's refire cadence (row 1.166): the swing
// presents on the 0.35 s miss cadence (a hit's 0.40 is unknowable at predict time), the stab 1.0 s.
const SWING_ROLL = 0.9
const SWING_DIP = -5
const STAB_DIP = -8
const STAB_ROLL = 0.25
// [U] silencer attach/detach (the reference's USP_Attach_Silencer / M4A1 animations are closed
// client art; wpn_usp.cpp:100/107 SendWeaponAnim only proves the animation plays): the gun dips
// down and works the silencer in two screw-like pulses over the toggle window. Durations are the
// sim's toggle times [R]: USP 3.13 s (oracle #512), M4A1 2.0 s (weapons table).
const SIL_DIP = -8
const SIL_ROLL = 0.35

/** Offset for a motion `sinceMs` into its run; zero outside [0, durationMs). */
export function motionOffset(kind: MotionKind, sinceMs: number, durationMs: number): MotionOffset {
  if (sinceMs < 0 || sinceMs >= durationMs) return { dip: 0, roll: 0 }
  const x = sinceMs / durationMs
  // + 0 normalizes -0 so exact-zero endpoints compare equal.
  switch (kind) {
    case 'draw':
      return { dip: DRAW_DIP * (1 - smooth(x)) + 0, roll: 0 }
    case 'reload':
      return {
        dip: RELOAD_DIP * Math.sin(Math.PI * x) + 0,
        roll: RELOAD_ROLL * Math.sin(Math.PI * x) + 0,
      }
    case 'bolt':
      return { dip: 0, roll: BOLT_ROLL * Math.sin(Math.PI * x) + 0 }
    case 'swing':
      // Roll sweeps +A -> -A across the run (a slash across the body); dip rises then settles.
      return {
        dip: SWING_DIP * Math.sin(Math.PI * x) + 0,
        roll: SWING_ROLL * (1 - 2 * smooth(x)) + 0,
      }
    case 'stab':
      // A down-forward thrust that holds briefly then recovers (sin^2 keeps the mid-run weight).
      return {
        dip: STAB_DIP * Math.sin(Math.PI * x) * Math.sin(Math.PI * x) + 0,
        roll: STAB_ROLL * Math.sin(Math.PI * x) + 0,
      }
    case 'attach':
    case 'detach':
      // Two screw-like pulses across the toggle window; attach and detach read alike.
      return {
        dip: SIL_DIP * Math.abs(Math.sin(2 * Math.PI * x)) + 0,
        roll: SIL_ROLL * Math.sin(2 * Math.PI * x) + 0,
      }
  }
}

interface SnapLike {
  weapon: string
  reloading: boolean
  silenced?: boolean
}

/**
 * Tracks the current timed motion from the snapshot: a weapon appearing/changing starts its draw,
 * a reload flag rising starts the reload (and its clearing ends it), and own shots bolt the AWP.
 * Latest event wins.
 */
export class ViewMotionTracker {
  private motion: Motion | null = null
  private weapon = ''
  private reloading = false
  private silenced = false

  onSnapshot(me: SnapLike | undefined, nowMs: number): void {
    if (!me) {
      // Dead, spectating, or the round reset: drop all state so the next alive snapshot draws
      // fresh, even when it carries the same weapon.
      this.weapon = ''
      this.reloading = false
      this.silenced = false
      this.motion = null
      return
    }
    if (me.weapon !== this.weapon) {
      this.weapon = me.weapon
      this.reloading = me.reloading
      // A weapon appearing already silenced draws; the attach motion belongs to the toggle alone.
      this.silenced = !!me.silenced
      this.motion =
        this.weapon === 'knife'
          ? null
          : { kind: 'draw', startMs: nowMs, durationMs: deployMs(this.weapon) }
      return
    }
    if (!!me.silenced !== this.silenced) {
      this.silenced = !!me.silenced
      this.reloading = me.reloading // carried even on the toggle edge so no reload edge is lost
      const secs = weapon(this.weapon).silencer?.toggleSeconds ?? 0
      this.motion =
        secs > 0
          ? { kind: me.silenced ? 'attach' : 'detach', startMs: nowMs, durationMs: secs * 1000 }
          : this.motion
      return
    }
    if (me.reloading && !this.reloading) {
      const secs = weapon(this.weapon).reload
      this.motion = secs > 0 ? { kind: 'reload', startMs: nowMs, durationMs: secs * 1000 } : null
    } else if (!me.reloading && this.reloading && this.motion?.kind === 'reload') {
      this.motion = null
    }
    this.reloading = me.reloading
  }

  /** Own knife attack (predicted, like shots): the swing/stab motion, on the sim's refire cadence. */
  startSwing(stab: boolean, nowMs: number): void {
    this.motion = stab
      ? { kind: 'stab', startMs: nowMs, durationMs: 1000 }
      : { kind: 'swing', startMs: nowMs, durationMs: 350 }
  }

  /** Own shot left the barrel: only the AWP works its bolt (through the whole 146-tick cycle). */
  startShot(weaponId: string, nowMs: number): void {
    if (weaponId !== 'awp') return
    this.motion = {
      kind: 'bolt',
      startMs: nowMs,
      durationMs: (weapon('awp').cycleTicks ?? 146) * 10,
    }
  }

  current(nowMs?: number): Motion | null {
    if (!this.motion) return null
    if (nowMs !== undefined && nowMs >= this.motion.startMs + this.motion.durationMs) return null
    return this.motion
  }

  offset(nowMs: number): MotionOffset {
    const m = this.current()
    return m ? motionOffset(m.kind, nowMs - m.startMs, m.durationMs) : { dip: 0, roll: 0 }
  }
}
