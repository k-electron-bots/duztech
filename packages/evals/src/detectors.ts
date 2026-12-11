/**
 * Invariant detectors over full-match sims. Each one watches the same per-decision stream a policy sees (the gated
 * Observation plus the action it chose), so a hit is reproducible from a seed, an agent and a tick. A detector never
 * changes the match. Hits go into the aggregate; every distinct kind found should become a failing regression test.
 *
 * Kinds:
 *  - weapon-stuck: the agent asked for a weapon slot for STUCK_SWITCH_DECISIONS decisions in a row and the held
 *    weapon class never changed to it (the "stuck with the knife after shooting" family).
 *  - action-stuck: forward or side input held with essentially no horizontal movement while grounded and not frozen,
 *    for STUCK_MOVE_DECISIONS decisions (wedged on geometry).
 *  - fire-dead: fire held for FIRE_DEAD_DECISIONS decisions with ammo left, no reload, not frozen, and the ammo count
 *    never dropped (a weapon that can't shoot).
 *  - drowned: the agent's water level reached 1 (eyes under) while alive (the unrecoverable state that ends in a death).
 *  - scope-no-overlay: needs the client's rendered state; reported through `noteRender` once a headless export exists.
 */

import type { ServerMsg } from '@duztech/protocol'
import { DEFAULT_DEPLOY_TICKS, weapon } from '@duztech/sim'
import type { Action } from './client'
import type { Observation } from './obs'

type Snap = Extract<ServerMsg, { t: 'snap' }>

export const STUCK_SWITCH_DECISIONS = 20 // 1 s at 20 Hz
export const STUCK_MOVE_DECISIONS = 60 // 3 s
export const FIRE_DEAD_DECISIONS = 20
const DECISION_TICKS = 5
/** Decisions a healthy weapon can stay silent under held presses: its refire cycle or deploy, whichever is longer, plus 10 decisions of margin (AWP ~146 ticks). */
export const fireDeadWindow = (id: string): number => {
  const w = weapon(id)
  const ticks = Math.max(w.cycleTicks ?? 0, w.deployTicks ?? DEFAULT_DEPLOY_TICKS)
  return Math.max(FIRE_DEAD_DECISIONS, Math.ceil(ticks / DECISION_TICKS) + 10)
}
export const FIRE_DEAD_PRESSES = 5
export const STUCK_MOVE_SPEED = 5

export type HitKind =
  | 'weapon-stuck'
  | 'action-stuck'
  | 'fire-dead'
  | 'drowned'
  | 'scope-no-overlay'
  | 'bad-number'
  | 'out-of-range'
  | 'out-of-map'
  | 'velocity-spike'
  | 'dead-moving'
  | 'duplicate-id'
export interface Hit {
  kind: HitKind
  agent: number
  tick: number
  detail: string
}

interface AgentState {
  switchWant: number | null
  switchRun: number
  moveRun: number
  fireRun: number
  fireAmmo: number
  fireWeapon: string
  fireEdges: number
  lastFire: boolean
  fired: Set<HitKind>
  wet: boolean
}

const classOfSlot = (slot: number, held: string): boolean => {
  const c = weapon(held).cls
  if (slot === 3) return c === 'knife'
  if (slot === 2) return c === 'pistol'
  if (slot === 1) return c !== 'knife' && c !== 'pistol'
  return true
}

export class Detectors {
  hits: Hit[] = []
  private st = new Map<number, AgentState>()

  private state(agent: number): AgentState {
    let s = this.st.get(agent)
    if (!s) {
      s = {
        switchWant: null,
        switchRun: 0,
        moveRun: 0,
        fireRun: 0,
        fireAmmo: -1,
        fireWeapon: '',
        fireEdges: 0,
        lastFire: false,
        fired: new Set(),
        wet: false,
      }
      this.st.set(agent, s)
    }
    return s
  }

  private hit(s: AgentState, kind: HitKind, agent: number, tick: number, detail: string): void {
    // One hit per kind per agent per life keeps the report readable; `reset` clears it on death or a new round.
    if (s.fired.has(kind)) return
    s.fired.add(kind)
    this.hits.push({ kind, agent, tick, detail })
  }

  /** Forget an agent's runs (wired to the dead-to-alive edge in `snap`). */
  reset(agent: number): void {
    this.st.delete(agent)
  }

  /** One decision of one agent: the observation it saw at `tick` and the action it chose. */
  decision(agent: number, tick: number, obs: Observation, a: Action): void {
    const me = obs.self
    const s = this.state(agent)
    if (!me.alive || obs.frozen) {
      s.switchRun = s.moveRun = s.fireRun = 0
      s.wet = false
      return
    }
    // weapon-stuck
    if (a.slot !== 0 && !classOfSlot(a.slot, me.weapon)) {
      s.switchRun = s.switchWant === a.slot ? s.switchRun + 1 : 1
      s.switchWant = a.slot
      if (s.switchRun >= STUCK_SWITCH_DECISIONS)
        this.hit(
          s,
          'weapon-stuck',
          agent,
          tick,
          `asked slot ${a.slot}, still holding ${me.weapon} for ${s.switchRun} decisions`,
        )
    } else {
      s.switchRun = 0
      s.switchWant = null
    }
    // action-stuck
    const speed = Math.hypot(me.vel[0], me.vel[1])
    if (
      (Math.abs(a.forward) > 0.5 || Math.abs(a.side) > 0.5) &&
      me.onGround &&
      speed < STUCK_MOVE_SPEED
    ) {
      s.moveRun++
      if (s.moveRun >= STUCK_MOVE_DECISIONS)
        this.hit(
          s,
          'action-stuck',
          agent,
          tick,
          `forward ${a.forward.toFixed(1)} side ${a.side.toFixed(1)} but speed ${speed.toFixed(1)} for ${s.moveRun} decisions at ${me.pos.map(Math.round)}`,
        )
    } else s.moveRun = 0
    // fire-dead: several fresh trigger presses (a release between them, so semi-auto weapons are covered) and the
    // ammo never dropped, with ammo left, no reload, not in water.
    const canShoot =
      me.ammo > 0 &&
      !me.reloading &&
      obs.terrain.selfWater === 0 &&
      weapon(me.weapon).cls !== 'knife'
    // The reference locks the trigger while a silencer is fitted or removed (secondary press on a silenced-capable gun).
    const sil = weapon(me.weapon).silencer
    if (a.scope && sil) {
      s.fireRun = -Math.ceil((sil.toggleSeconds * 100) / DECISION_TICKS) - 10
      s.fireEdges = 0
    }
    if (me.weapon !== s.fireWeapon) {
      s.fireWeapon = me.weapon
      s.fireAmmo = -1
    }
    if (!canShoot || me.ammo < s.fireAmmo || s.fireAmmo < 0) {
      s.fireAmmo = canShoot ? me.ammo : -1
      s.fireRun = Math.min(0, s.fireRun)
      s.fireEdges = 0
    } else {
      s.fireRun++
      // Only presses made once every known lock has lapsed (fireRun > 0: the silencer grace and any
      // reset put it at or below 0) count as evidence. Presses during a legitimate lock (e.g. the
      // silencer attach) are blocked in the reference too; counting them let a burst of in-lock
      // presses trip the threshold after the grace ended, with no post-lock press (false positive
      // found on the bc-v2 probes 2026-12-10: usp/m4a1 silencer attach, ammo static, all presses
      // inside the lock).
      if (a.fire && !s.lastFire && s.fireRun > 0) s.fireEdges++
      if (s.fireRun >= fireDeadWindow(me.weapon) && s.fireEdges >= FIRE_DEAD_PRESSES)
        this.hit(
          s,
          'fire-dead',
          agent,
          tick,
          `${s.fireEdges} fresh trigger presses over ${s.fireRun} decisions, ammo stuck at ${me.ammo} with ${me.weapon}`,
        )
    }
    s.lastFire = a.fire
    // drowned
    const wet = obs.terrain.selfWater >= 1
    if (wet && !s.wet)
      this.hit(s, 'drowned', agent, tick, `eyes under water at ${me.pos.map(Math.round)}`)
    s.wet = wet
  }

  /** Snapshot-level invariants (the host's view of every player): impossible values and dead players that move. */
  snap(s: Snap): void {
    const seen = new Set<number>()
    for (const p of s.players) {
      // A respawn or new round starts a new life: clear its runs and its once-per-life dedupe.
      if (p.alive && this.wasAlive.get(p.id) === false) this.reset(p.id)
      this.wasAlive.set(p.id, p.alive)
      const st = this.state(p.id)
      const nums = [...p.pos, ...p.vel, p.yaw, p.pitch, p.health, p.armor, p.ammo, p.reserve]
      if (nums.some((v) => !Number.isFinite(v)))
        this.hit(
          st,
          'bad-number',
          p.id,
          s.tick,
          `non-finite value in pos/vel/view/health/ammo: ${JSON.stringify(nums)}`,
        )
      if (
        p.health < 0 ||
        p.health > 100 ||
        p.armor < 0 ||
        p.armor > 100 ||
        (p.weapon !== 'knife' && (p.ammo < 0 || p.reserve < 0))
      )
        this.hit(
          st,
          'out-of-range',
          p.id,
          s.tick,
          `health ${p.health} armor ${p.armor} ammo ${p.ammo}/${p.reserve}`,
        )
      if (
        Math.abs(p.pos[0]) > 8192 ||
        Math.abs(p.pos[1]) > 8192 ||
        p.pos[2] < -2048 ||
        p.pos[2] > 4096
      )
        this.hit(st, 'out-of-map', p.id, s.tick, `pos ${p.pos.map(Math.round)}`)
      if (Math.hypot(p.vel[0], p.vel[1]) > 2000 || Math.abs(p.vel[2]) > 4000)
        this.hit(st, 'velocity-spike', p.id, s.tick, `vel ${p.vel.map(Math.round)}`)
      if (!p.alive) {
        const d0 = this.deadFrom.get(p.id) ?? { pos: p.pos, n: 0 }
        d0.n++
        this.deadFrom.set(p.id, d0)
        const moved = Math.hypot(p.pos[0] - d0.pos[0], p.pos[1] - d0.pos[1])
        if (moved > 150)
          this.hit(
            st,
            'dead-moving',
            p.id,
            s.tick,
            `dead body moved ${Math.round(moved)}u horizontally over ${d0.n} snapshots`,
          )
      } else this.deadFrom.delete(p.id)
      if (seen.has(p.id))
        this.hit(st, 'duplicate-id', p.id, s.tick, 'player id listed twice in one snapshot')
      seen.add(p.id)
    }
  }

  private wasAlive = new Map<number, boolean>()
  private deadFrom = new Map<number, { pos: [number, number, number]; n: number }>()

  /** Rendered client state per frame, once a headless export exists. A scoped sniper with no overlay is a hit. */
  noteRender(
    agent: number,
    tick: number,
    r: { scoped: boolean; weaponClass: string; overlayVisible: boolean },
  ): void {
    if (r.scoped && r.weaponClass === 'sniper' && !r.overlayVisible)
      this.hit(
        this.state(agent),
        'scope-no-overlay',
        agent,
        tick,
        'scoped sniper with no scope overlay or crosshair rendered',
      )
  }
}
