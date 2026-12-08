// Observer (spectator) state machine. Rows 1.89/1.15.
// Source: reference dll observer.cpp (Observer_HandleButtons, Observer_CheckTarget, Observer_SetMode,
// Observer_FindNextPlayer, Observer_IsValidTarget) and pm_shared.cpp PM_SpectatorMove.
// Target validity is Observer_IsValidTarget: a corpse stays valid for mp_dying_time after death.
// Deviations: the two map-overview modes need a client overview that does not exist here, so the jump
// cycle skips them (roam -> chase). mp_forcecamera is 0, so any team is watchable. The movevars below are
// shared with the player movement constants (friction 4, stopspeed 75, accelerate 5); spectatormaxspeed 500
// is the engine default, recalled, not read from a source file.

import { ACCELERATE, FRICTION, STOP_SPEED } from '@duztech/sim'

export type ObserverMode = 'roam' | 'chase' | 'ineye'
export type Vec3 = [number, number, number]
export interface ObsPlayer {
  id: number
  alive: boolean
  team: 'T' | 'CT'
  pos: Vec3
}
export interface ObserverInput {
  jump: boolean
  attack: boolean
  attack2: boolean
  forward: number
  side: number
  yaw: number
  pitch: number
}

export const DYING_TIME_S = 3 // mp_dying_time
export const DEAD_TARGET_DROP_S = 2 // HasTimePassedSinceDeath(2.0f) in Observer_CheckTarget
export const INPUT_COOLDOWN_S = 0.2 // m_flNextObserverInput
export const FOLLOW_COOLDOWN_S = 0.25 // m_flNextFollowTime
export const SPEC_MAX_SPEED = 500 // movevars spectatormaxspeed (recalled)
export const SPEC_STOP_SPEED = STOP_SPEED
export const SPEC_ACCELERATE = ACCELERATE
const SPEC_FRICTION_SCALE = 1.5
const CMD_SPEED = 400 // cl_forwardspeed / cl_sidespeed (recalled)

export class Observer {
  mode: ObserverMode = 'roam'
  target: number | null = null
  pos: Vec3 = [0, 0, 0]
  vel: Vec3 = [0, 0, 0]
  private lastMode: ObserverMode = 'roam'
  private wasFollowing = false
  private nextInput = 0
  private nextFollow = 0
  private now = 0
  private myId = 0
  private players: ObsPlayer[] = []
  private deadSince = new Map<number, number>()
  private prev = { jump: false, attack: false, attack2: false }

  /** Enter observer state at death (StartObserver): restore the remembered mode. */
  start(
    t: number,
    pos: Vec3,
    held: { jump: boolean; attack: boolean; attack2: boolean } = {
      jump: false,
      attack: false,
      attack2: false,
    },
  ): void {
    this.now = t
    this.target = null
    this.prev = { ...held } // buttons already down at death give no press edge
    this.pos = [...pos]
    this.vel = [0, 0, 0]
    this.nextInput = 0
    this.nextFollow = 0
    this.wasFollowing = false
    this.mode = 'roam'
    this.setMode(this.lastMode, true)
  }

  private byId(id: number): ObsPlayer | undefined {
    return this.players.find((p) => p.id === id)
  }

  /** Record who is dead since when. Call every frame, alive or not, so a player that died before
   * this observer did is already known to be an observer when the spectating starts. */
  track(t: number, players: ObsPlayer[]): void {
    for (const p of players) {
      if (p.alive) this.deadSince.delete(p.id)
      else if (!this.deadSince.has(p.id)) this.deadSince.set(p.id, t)
    }
  }

  /** Observer_IsValidTarget: not self, not an observer, not hidden. A player who died less than
   * mp_dying_time ago has not run StartObserver yet, so the corpse is still a valid target. */
  private isValidTarget(p: ObsPlayer | undefined): p is ObsPlayer {
    if (!p || p.id === this.myId) return false
    if (p.alive) return true
    const ds = this.deadSince.get(p.id)
    return ds !== undefined && this.now - ds < DYING_TIME_S
  }

  private targetStillValid(): boolean {
    return this.target !== null && this.isValidTarget(this.byId(this.target))
  }

  private findNext(reverse: boolean): void {
    if (this.nextFollow && this.nextFollow > this.now) return
    this.nextFollow = this.now + FOLLOW_COOLDOWN_S
    const maxId = Math.max(this.myId, ...this.players.map((p) => p.id))
    const start = this.target ?? this.myId
    this.target = null
    const dir = reverse ? -1 : 1
    let cur = start
    do {
      cur += dir
      if (cur > maxId) cur = 1
      else if (cur < 1) cur = maxId
      const p = this.byId(cur)
      if (this.isValidTarget(p)) {
        this.target = p.id
        break
      }
    } while (cur !== start)
    if (this.target !== null) this.moveToTarget()
  }

  private moveToTarget(): void {
    const p = this.target === null ? undefined : this.byId(this.target)
    if (p) this.pos = [...p.pos]
  }

  private setMode(m: ObserverMode, force = false): void {
    if (m === this.mode && !force) return
    if (!this.targetStillValid()) this.target = null
    this.mode = m
    if (m !== 'roam' && this.target === null) {
      this.findNext(false)
      if (this.target === null) this.mode = 'roam' // Spec_NoTarget
    }
    if (this.target !== null) this.moveToTarget()
    this.lastMode = m
    this.wasFollowing = false
  }

  private handleButtons(inp: ObserverInput): void {
    const edge = {
      jump: inp.jump && !this.prev.jump,
      attack: inp.attack && !this.prev.attack,
      attack2: inp.attack2 && !this.prev.attack2,
    }
    this.prev = { jump: inp.jump, attack: inp.attack, attack2: inp.attack2 }
    if (this.nextInput > this.now) return // a press inside the cooldown is lost
    if (edge.jump) {
      // chase -> in-eye -> roam -> (map modes skipped) -> chase
      if (this.mode === 'chase') this.setMode('ineye')
      else if (this.mode === 'ineye') this.setMode('roam')
      else this.setMode('chase')
      this.nextInput = this.now + INPUT_COOLDOWN_S
    }
    if (edge.attack) {
      this.findNext(false)
      this.nextInput = this.now + INPUT_COOLDOWN_S
    }
    if (edge.attack2) {
      this.findNext(true)
      this.nextInput = this.now + INPUT_COOLDOWN_S
    }
  }

  private checkTarget(): void {
    if (this.mode === 'roam' && !this.wasFollowing) return
    if (this.wasFollowing) {
      this.findNext(false)
      if (this.target !== null) this.setMode(this.lastMode)
      return
    }
    if (this.target === null) this.findNext(false)
    if (this.target !== null) {
      const p = this.byId(this.target)
      if (!p) {
        this.findNext(false)
      } else if (!p.alive) {
        const ds = this.deadSince.get(p.id)
        if (ds !== undefined && this.now - ds >= DEAD_TARGET_DROP_S) {
          this.findNext(false)
          if (this.target === null) {
            const last = this.mode
            this.setMode('roam')
            this.lastMode = last
            this.wasFollowing = true
          }
        }
      }
    } else {
      const last = this.mode
      this.setMode('roam')
      this.lastMode = last
    }
  }

  private roamMove(inp: ObserverInput, dt: number): void {
    const v = this.vel
    const speed = Math.hypot(v[0], v[1], v[2])
    if (speed >= 1) {
      const control = speed < SPEC_STOP_SPEED ? SPEC_STOP_SPEED : speed
      const drop = FRICTION * SPEC_FRICTION_SCALE * control * dt
      const ns = Math.max(speed - drop, 0) / speed
      this.vel = [v[0] * ns, v[1] * ns, v[2] * ns]
    } else this.vel = [0, 0, 0]
    const y = (inp.yaw * Math.PI) / 180
    const pt = (inp.pitch * Math.PI) / 180
    const fwd: Vec3 = [Math.cos(pt) * Math.cos(y), Math.cos(pt) * Math.sin(y), -Math.sin(pt)]
    const right: Vec3 = [Math.sin(y), -Math.cos(y), 0]
    const fm = inp.forward * CMD_SPEED
    const sm = inp.side * CMD_SPEED
    const wish: Vec3 = [
      fwd[0] * fm + right[0] * sm,
      fwd[1] * fm + right[1] * sm,
      fwd[2] * fm + right[2] * sm,
    ]
    let wishspeed = Math.hypot(...wish)
    const dir: Vec3 =
      wishspeed > 0 ? [wish[0] / wishspeed, wish[1] / wishspeed, wish[2] / wishspeed] : [0, 0, 0]
    if (wishspeed > SPEC_MAX_SPEED) wishspeed = SPEC_MAX_SPEED
    const cur = this.vel[0] * dir[0] + this.vel[1] * dir[1] + this.vel[2] * dir[2]
    const add = wishspeed - cur
    if (add <= 0) return // the original returns here: the origin does not advance
    const acc = Math.min(SPEC_ACCELERATE * dt * wishspeed, add)
    this.vel = [this.vel[0] + acc * dir[0], this.vel[1] + acc * dir[1], this.vel[2] + acc * dir[2]]
    this.pos = [
      this.pos[0] + dt * this.vel[0],
      this.pos[1] + dt * this.vel[1],
      this.pos[2] + dt * this.vel[2],
    ]
  }

  think(t: number, dt: number, inp: ObserverInput, players: ObsPlayer[], myId: number): void {
    this.now = t
    this.myId = myId
    this.players = players
    this.track(t, players)
    this.handleButtons(inp)
    this.checkTarget()
    if (this.mode === 'roam') this.roamMove(inp, dt)
    else if (this.target !== null) {
      // PM_SpectatorMove, every non-roaming mode: origin = target origin, velocity = 0 (row 1.15).
      this.moveToTarget()
      this.vel = [0, 0, 0]
    }
  }
}
