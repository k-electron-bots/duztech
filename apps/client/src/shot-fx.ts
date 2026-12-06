import { weapon } from '@duztech/sim'

// Per-shot presentation: muzzle flash and viewmodel kick (issue #53). Presentation only, never feeds the sim.

/** [R] server flash intensity per weapon (BRIGHT 512, NORMAL 256, DIM 128). A silenced gun has none. */
const FLASH_INTENSITY: Record<string, number> = { m4a1: 512, usp: 128, glock18: 256, awp: 256 }
const DEFAULT_INTENSITY = 256

/** [U] flash lifetime in the closed client; 30-50 ms band, 40 used. */
export const MUZZLE_FLASH_MS = 40

export interface FlashSpec {
  intensity: number
  /** Sprite size in viewmodel units, proportional to intensity. [U] */
  size: number
}

export function flashFor(weaponId: string, silenced: boolean): FlashSpec | null {
  if (silenced || weaponId === 'knife') return null
  const intensity = FLASH_INTENSITY[weaponId] ?? DEFAULT_INTENSITY
  return { intensity, size: (intensity / 256) * 6 }
}

/** Kick duration: the weapon's fire cycle, capped at 300 ms, so it finishes before the next shot is allowed. */
export function kickDurationMs(weaponId: string): number {
  return Math.min(cycleMs(weaponId), 300)
}

const KICK_BACK = 3 // viewmodel units toward the camera. [U]
const KICK_UP = 1.2 // [U]

/** Procedural kick: fast rise to the peak at 15% of the duration, then ease back to 0. */
export function kickOffset(sinceShotMs: number, durationMs: number): { back: number; up: number } {
  if (sinceShotMs < 0 || sinceShotMs >= durationMs) return { back: 0, up: 0 }
  const x = sinceShotMs / durationMs
  const k = x < 0.15 ? x / 0.15 : (1 - x) / 0.85
  const e = k * k * (3 - 2 * k)
  return { back: KICK_BACK * e, up: KICK_UP * e }
}

const DEFAULT_DEPLOY_TICKS = 75 // [R] row 1.25, same default as the sim

/** [R] deploy gate after a weapon change: per-weapon ticks (AWP 145), default 75. No shot can leave before it. */
export function deployMs(weaponId: string): number {
  return (weapon(weaponId).deployTicks ?? DEFAULT_DEPLOY_TICKS) * 10
}
const PREDICT_EXPIRY_MS = 1500

export interface FireState {
  alive: boolean
  weapon: string
  ammo: number
  reloading: boolean
  silenced?: boolean
  /** Burst mode on the held gun (snapshot GunState.burstMode). */
  burst?: boolean
}

/**
 * Own-shot feedback must not wait for ping + snapshot, so it starts on the local click, from the same rules the
 * server gates a shot on (alive, ammo, not reloading, deploy gate, fire cycle, semi needs a fresh press). The
 * server 'shot' event that follows is matched against the prediction (confirm) so a shot never plays twice; a
 * shot the server did not predict still plays when its event arrives. A predicted shot the server rejects (rare
 * mismatch) expires after 1.5 s. Presentation only: the sim never reads this.
 */
export class FirePredictor {
  private pending: number[] = []
  private followUps: number[] = []
  private lastMs = Number.NEGATIVE_INFINITY
  private weaponId = ''
  private readyAt = 0
  private silenced = false
  /** Per-weapon fire locks. Server-side these live on each GunState (nextFireTick holds the bolt,
   * burst gate and silencer-toggle lock) and a weapon switch does NOT reset them (switchSlot), so
   * the USP's 3.13 s toggle lock still bites after a switch away and back. Without this memory the
   * predictor armed a shot the sim refused: phantom flash/kick/sound, never confirmed. */
  private locks = new Map<string, number>()

  predict(
    nowMs: number,
    fire: boolean,
    pressed: boolean,
    me: FireState | undefined,
    frozen = false,
  ): boolean {
    this.expire(nowMs)
    if (!me || !me.alive) {
      this.weaponId = ''
      this.locks.clear() // a fresh life spawns fresh guns: no lock carries over
      return false
    }
    if (me.weapon !== this.weaponId) {
      if (this.weaponId) this.locks.set(this.weaponId, this.readyAt)
      this.weaponId = me.weapon
      // A pending burst belonged to the old gun: its leftovers must not swallow this gun's shot events.
      this.pending.length = 0
      this.readyAt = Math.max(nowMs + deployMs(me.weapon), this.locks.get(me.weapon) ?? 0)
      this.silenced = !!me.silenced
    } else if (!!me.silenced !== this.silenced) {
      // Silencer attach/detach is the secondary attack and blocks firing for its toggle time [R].
      this.silenced = !!me.silenced
      const toggle = weapon(me.weapon).silencer?.toggleSeconds ?? 0
      this.readyAt = Math.max(this.readyAt, nowMs + toggle * 1000)
    }
    // A burst cut short leaves extra pending entries that would swallow a later real shot's event: a reload
    // stops the follow-ups server-side, and a short magazine fires fewer rounds than were predicted.
    if (me.reloading) this.pending.length = 0
    // No-clip weapons report ammo -1 (source WEAPON_NOCLIP m_iClip): no prediction state for them.
    // Clamping pending to ammo for real guns is wrong: pending holds shots the server already counted
    // but whose events are still in flight, and a snapshot refresh can lower ammo below that in-flight
    // count (spray outruns the snapshot). Truncating dropped the NEWEST predictions; their events then
    // arrived to an empty queue and played again (double fx at the end of a spray).
    if (me.ammo < 0) this.pending.length = 0
    // Freeze [R]: weapon switching and aim work, firing does not (no phantom flash, kick or brass).
    if (frozen || !fire || me.reloading || nowMs < this.readyAt || me.weapon === 'knife')
      return false
    if (me.ammo - this.pending.length <= 0) return false
    const w = weapon(me.weapon)
    if (!w.auto && !pressed) return false
    if (nowMs - this.lastMs < cycleMs(me.weapon)) return false
    this.lastMs = nowMs
    if (w.burst && me.burst) {
      // One press = `rounds` rounds [R]. Predict the whole burst now so the follow-ups' flash, brass and
      // sound fire on the server's 10 ms spacing instead of one RTT late; their events confirm silently.
      // Like the server: the magazine caps the rounds, and the next press waits out the burst gate.
      const rounds = Math.min(w.burst.rounds, me.ammo - this.pending.length)
      const sp = w.burst.spacingTicks
      for (let k = 0; k < rounds; k++) this.pending.push(nowMs)
      // Follow-up delays are cumulative from the press: a scalar spacing repeats (glock: 10, 20),
      // a list holds per-follow-up gaps (famas: 5 then 10 -> 50 and 150 ms).
      let acc = 0
      for (let k = 1; k < rounds; k++) {
        acc += typeof sp === 'number' ? sp : sp[k - 1]
        this.followUps.push(acc * 10)
      }
      this.readyAt = Math.max(this.readyAt, nowMs + w.burst.gateTicks * 10)
    } else {
      this.pending.push(nowMs)
    }
    return true
  }

  /** Delays (ms) of the follow-up rounds the last predicted burst scheduled. Drains the list. */
  takeFollowUps(): number[] {
    const out = this.followUps
    this.followUps = []
    return out
  }

  /** A server shot event for me. true = play the feedback now (it was not predicted). */
  confirm(nowMs: number): boolean {
    this.expire(nowMs)
    return this.pending.shift() === undefined
  }

  private expire(nowMs: number): void {
    while (this.pending.length && nowMs - (this.pending[0] as number) > PREDICT_EXPIRY_MS)
      this.pending.shift()
  }
}

/** Fire cycle in ms, the same cycle the sim gates on. */
export function cycleMs(weaponId: string): number {
  const w = weapon(weaponId)
  return (w.cycleTicks ?? Math.max(1, Math.round((60 / w.rpm) * 100))) * 10
}
