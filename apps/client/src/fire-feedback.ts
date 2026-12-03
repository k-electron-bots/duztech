// Own-shot feedback wiring (issue #58 review): the glue that used to live untested in main.ts. Predicted
// shots play view kick, brass and sound at once; burst follow-ups replay on the server's 10 ms spacing;
// server shot events confirm silently; gun-state changes play deploy/reload sounds. Presentation only.

import { type GunView, type SoundId, fireSoundId, stateSounds } from './sfx'
import { FirePredictor, type FireState } from './shot-fx'

export interface FireFx {
  viewFire(weapon: string, silenced: boolean, nowMs: number): void
  eject(weapon: string, feetZ: number): void
  play(id: SoundId, vol: number): void
}

export interface Me extends FireState {
  pos: [number, number, number]
}

export class FireFeedback {
  private readonly predictor = new FirePredictor()
  private timers: ReturnType<typeof setTimeout>[] = []
  private prevGun: GunView | undefined
  private weapon = ''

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
  ): void {
    if (!me || !me.alive || me.weapon !== this.weapon) this.cancelFollowUps()
    // The predictor hears every tick, death included: it drops the weapon on death, so a respawn reads as
    // a weapon change and clears any burst leftovers from the previous life.
    const fired = this.predictor.predict(nowMs, fire, pressed, me, frozen)
    if (!me?.alive) {
      this.weapon = ''
      return
    }
    this.weapon = me.weapon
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
    this.prevGun = { weapon: me.weapon, reloading: me.reloading, ammo: me.ammo }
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
