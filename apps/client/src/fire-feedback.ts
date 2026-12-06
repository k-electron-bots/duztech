// Own-shot feedback wiring (issue #58 review): the glue that used to live untested in main.ts. Predicted
// shots play view kick, brass and sound at once; burst follow-ups replay on the server's 10 ms spacing;
// server shot events confirm silently; gun-state changes play deploy/reload sounds. Presentation only.

import { type GunView, type SoundId, fireSoundId, stateSounds } from './sfx'
import { FirePredictor, type FireState, deployMs } from './shot-fx'

export interface FireFx {
  viewFire(weapon: string, silenced: boolean, nowMs: number): void
  eject(weapon: string, feetZ: number): void
  play(id: SoundId, vol: number): void
  /** A predicted knife attack: start the viewmodel swing/stab motion. */
  swing(stab: boolean, nowMs: number): void
}

export interface Me extends FireState {
  pos: [number, number, number]
}

export class FireFeedback {
  private readonly predictor = new FirePredictor()
  private timers: ReturnType<typeof setTimeout>[] = []
  private prevGun: GunView | undefined
  private weapon = ''
  private knifePrimaryReadyAt = 0
  private knifeSecondaryReadyAt = 0

  constructor(private readonly fx: FireFx) {}

  /**
   * Every local sim tick while alive: predict the shot from the click and play it now; a predicted burst
   * schedules its follow-ups on the server's spacing. A weapon switch or death cancels leftover follow-up
   * timers, so no ghost flash, brass or sound lands on the new gun or the corpse.
   */
  onTick(
    nowMs: number,
    fire: boolean,
    pressed: boolean,
    me: Me | undefined,
    frozen: boolean,
    /** attack2 press edge: the stab impulse while the knife is out (row 1.166). */
    attack2Pressed = false,
  ): void {
    if (!me || !me.alive || me.weapon !== this.weapon) this.cancelFollowUps()
    // The predictor hears every tick, death included: it drops the weapon on death, so a respawn reads as
    // a weapon change and clears any burst leftovers from the previous life.
    const fired = this.predictor.predict(nowMs, fire, pressed, me, frozen)
    if (!me?.alive) {
      this.weapon = ''
      this.knifePrimaryReadyAt = 0
      this.knifeSecondaryReadyAt = 0
      return
    }
    const weaponChanged = me.weapon !== this.weapon
    this.weapon = me.weapon
    // Knife (row 1.166): no shot prediction - there is no flash, kick or brass. The whoosh and the
    // viewmodel motion present on the press, gated per button like the sim's own gates (game.ts
    // melee): a swing re-arms attack1 at +0.35 s and attack2 at +0.5 s; a stab re-arms both at
    // +1.0 s. Those are the miss timings - a swing that hits re-arms attack1 at +0.4 s in the
    // reference, unknowable at predict time, [U]. Held attack1 re-presents on the primary cadence;
    // the stab is a press impulse, as in the sim. Hit/hitwall sounds wait for the server event
    // (the client does not predict traces).
    if (me.weapon === 'knife') {
      if (weaponChanged) {
        this.knifePrimaryReadyAt = nowMs + deployMs('knife')
        this.knifeSecondaryReadyAt = nowMs + deployMs('knife')
      }
      if (!frozen) {
        if (attack2Pressed && nowMs >= this.knifeSecondaryReadyAt) {
          this.knifePrimaryReadyAt = nowMs + 1000
          this.knifeSecondaryReadyAt = nowMs + 1000
          this.fx.play('knife_swing', 1)
          this.fx.swing(true, nowMs)
        } else if (fire && nowMs >= this.knifePrimaryReadyAt) {
          this.knifePrimaryReadyAt = nowMs + 350
          this.knifeSecondaryReadyAt = nowMs + 500
          this.fx.play('knife_swing', 1)
          this.fx.swing(false, nowMs)
        }
      }
      return
    }
    if (fired) {
      this.fireFx(me, nowMs)
      for (const d of this.predictor.takeFollowUps()) {
        const t = setTimeout(() => {
          this.timers = this.timers.filter((x) => x !== t) // a fired timer leaves the tracking list
          this.fireFx(me, performance.now())
        }, d)
        this.timers.push(t)
      }
    }
  }

  /** My shot's server event: play only when the predictor did not already show it locally. */
  onShotEvent(me: Me, nowMs: number): void {
    if (this.predictor.confirm(nowMs)) this.fireFx(me, nowMs)
  }

  /** Every rendered frame with my snapshot player (undefined while dead): deploy/reload state sounds. */
  onGunState(me: GunView | undefined): void {
    if (!me) {
      this.prevGun = undefined
      return
    }
    for (const id of stateSounds(this.prevGun, me)) this.fx.play(id, 1)
    this.prevGun = {
      weapon: me.weapon,
      reloading: me.reloading,
      ammo: me.ammo,
      silenced: me.silenced,
    }
  }

  private fireFx(me: Me, nowMs: number): void {
    this.fx.viewFire(me.weapon, !!me.silenced, nowMs)
    this.fx.eject(me.weapon, me.pos[2])
    const id = fireSoundId(me.weapon, !!me.silenced)
    if (id) this.fx.play(id, 1)
  }

  private cancelFollowUps(): void {
    for (const t of this.timers) clearTimeout(t)
    this.timers = []
  }
}
