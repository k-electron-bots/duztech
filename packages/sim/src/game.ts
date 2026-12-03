import { DT, MAX_HEALTH, TICK_RATE } from './constants'
import { type Body, computeDamage, traceShot } from './damage'
import { AMMO, type PenSpec } from './penetration'
import {
  type GunState,
  currentDamage,
  currentRangeMod,
  newGun,
  secondaryAttack,
  startReload,
  tickGun,
  tryFire,
} from './gun'
import type { GameMap } from './maps/arena'
import { type PlayerMove, type UserCmd, eyeHeight, newPlayerMove, stepPlayer } from './movement'
import { Rng } from './rng'
import type { Vec3 } from './vec'
import { DEFAULT_ZOOM_SPEED, weapon } from './weapons'

export type TeamId = 'T' | 'CT'

export interface PlayerInput {
  cmd: UserCmd
  fire: boolean
  reload: boolean
  scope: boolean // toggled on edge
  slot: number // 0 = no change, 1 primary, 2 pistol, 3 knife
  viewTick: number // tick the shooter was seeing (lag compensation)
  hold?: boolean // no fresh command this tick: the player does not move (keeps server and prediction in step)
}

export const emptyInput = (): PlayerInput => ({
  cmd: { forward: 0, side: 0, jump: false, duck: false, walk: false, yaw: 0, pitch: 0 },
  fire: false,
  reload: false,
  scope: false,
  slot: 0,
  viewTick: 0,
})

export interface Player {
  id: number
  name: string
  team: TeamId
  bot: boolean
  move: PlayerMove
  guns: Partial<Record<1 | 2 | 3, GunState>>
  slot: 1 | 2 | 3
  health: number
  armor: number
  helmet: boolean
  alive: boolean
  respawnTick: number
  kills: number
  deaths: number
  input: PlayerInput
  prevFire: boolean
  prevScope: boolean
  prevReload: boolean
}

export type GameEvent =
  | { t: 'shot'; id: number; from: Vec3; dirs: Vec3[]; ends: Vec3[]; silenced: boolean }
  | { t: 'hit'; id: number; target: number; group: string; dmg: number; killed: boolean }
  | { t: 'kill'; killer: number; victim: number; weapon: string; headshot: boolean }
  | { t: 'spawn'; id: number }
  | { t: 'pickup'; id: number; weapon: string }
  | { t: 'matchOver'; winner: TeamId | 'draw' }

export interface MatchRules {
  fragLimit: number
  respawnSeconds: number
  timeLimitSeconds: number
  pickupRespawnSeconds: number
}
export const DEFAULT_RULES: MatchRules = {
  fragLimit: 30,
  respawnSeconds: 3,
  timeLimitSeconds: 600,
  pickupRespawnSeconds: 20,
}

const HISTORY = 16 // ticks of position history for lag compensation (~266 ms)

export class Game {
  tick = 0
  readonly players = new Map<number, Player>()
  readonly score: Record<TeamId, number> = { T: 0, CT: 0 }
  over = false
  /** Tick until which alive players are frozen (pre-match). Look still updates. */
  freezeUntilTick = 0
  /** Waiting for both teams to have at least one player before the match starts. */
  awaitingStart = true
  private pickupReadyAt: number[]
  private history: Map<number, Vec3>[] = []
  private rng: Rng
  private spawnCursor: Record<TeamId, number> = { T: 0, CT: 0 }

  constructor(
    readonly map: GameMap,
    seed = 1,
    readonly rules: MatchRules = DEFAULT_RULES,
  ) {
    this.rng = new Rng(seed)
    this.pickupReadyAt = map.pickups.map(() => 0)
  }

  addPlayer(id: number, name: string, team: TeamId, bot = false): Player {
    const p: Player = {
      id,
      name,
      team,
      bot,
      move: newPlayerMove([0, 0, 0]),
      guns: {},
      slot: 2,
      health: 0,
      armor: 0,
      helmet: false,
      alive: false,
      respawnTick: this.tick,
      kills: 0,
      deaths: 0,
      input: emptyInput(),
      prevFire: false,
      prevScope: false,
      prevReload: false,
    }
    this.players.set(id, p)
    return p
  }

  removePlayer(id: number): void {
    this.players.delete(id)
  }

  teamCounts(): Record<TeamId, number> {
    const c = { T: 0, CT: 0 }
    for (const p of this.players.values()) c[p.team]++
    return c
  }

  eyePos(p: Player): Vec3 {
    return [p.move.pos[0], p.move.pos[1], p.move.pos[2] + eyeHeight(p.move)]
  }

  gun(p: Player): GunState | undefined {
    return p.guns[p.slot]
  }

  spawn(p: Player): void {
    const list = this.map.spawns[p.team]
    // Prefer the spawn farthest from living enemies, rotating to avoid stacking.
    let best = list[this.spawnCursor[p.team] % list.length] as Vec3
    let bestScore = -1
    for (let k = 0; k < list.length; k++) {
      const s = list[(this.spawnCursor[p.team] + k) % list.length] as Vec3
      let d = 1e9
      for (const o of this.players.values()) {
        if (!o.alive || o.id === p.id) continue
        d = Math.min(d, Math.hypot(o.move.pos[0] - s[0], o.move.pos[1] - s[1]))
      }
      if (d > 48 && d > bestScore) {
        bestScore = d
        best = s
        if (d > 600) break
      }
    }
    this.spawnCursor[p.team]++
    const yaw = p.team === 'T' ? 180 : 0 // Red (T) east faces west, Blue (CT) west faces east
    p.move = newPlayerMove(best, yaw)
    p.move.yaw = yaw
    p.health = MAX_HEALTH
    p.armor = 100
    p.helmet = true
    p.alive = true
    p.guns = { 3: newGun('knife'), 2: newGun(p.team === 'T' ? 'glock18' : 'usp') }
    p.slot = 2
    p.input = { ...emptyInput(), cmd: { ...emptyInput().cmd, yaw } }
  }

  private weaponSpeed(p: Player): number {
    const g = this.gun(p)
    return g ? weapon(g.weaponId).speed : 250
  }

  private zoomSpeed(p: Player): number {
    const g = this.gun(p)
    return (g && weapon(g.weaponId).zoomSpeed) || DEFAULT_ZOOM_SPEED
  }

  private bodies(atTick: number): Body[] {
    const snap = this.history[this.tick - atTick]
    const out: Body[] = []
    for (const p of this.players.values()) {
      const rewound = snap?.get(p.id)
      out.push({
        id: p.id,
        pos: rewound ?? p.move.pos,
        ducked: p.move.ducked,
        health: p.health,
        armor: p.armor,
        helmet: p.helmet,
        alive: p.alive,
      })
    }
    return out
  }

  /** Advance one tick. Returns events produced. */
  step(): GameEvent[] {
    const ev: GameEvent[] = []
    if (this.over || this.awaitingStart) return ev
    this.tick++
    const rules = this.rules

    // Record history first so rewinds see the start-of-tick state.
    const snap = new Map<number, Vec3>()
    for (const p of this.players.values()) if (p.alive) snap.set(p.id, [...p.move.pos] as Vec3)
    this.history.unshift(snap)
    if (this.history.length > HISTORY + 1) this.history.pop()

    for (const p of this.players.values()) {
      if (!p.alive) {
        if (this.tick >= p.respawnTick) {
          this.spawn(p)
          ev.push({ t: 'spawn', id: p.id })
        }
        continue
      }
      const inp = p.input
      if (this.tick < this.freezeUntilTick) {
        // Frozen before the match starts: aim updates, nothing else does.
        p.move.yaw = inp.cmd.yaw
        p.move.pitch = inp.cmd.pitch
        continue
      }
      if (inp.slot >= 1 && inp.slot <= 3 && p.guns[inp.slot as 1 | 2 | 3] && p.slot !== inp.slot) {
        p.slot = inp.slot as 1 | 2 | 3
        const g = this.gun(p)
        if (g) {
          g.scoped = 0
          g.resumeScope = 0
          g.reloadDoneTick = 0
          g.nextFireTick = Math.max(g.nextFireTick, this.tick + Math.round(0.75 * TICK_RATE * 0.5))
        }
      }
      const g = this.gun(p)
      if (!inp.hold)
        stepPlayer(
          this.map.bsp,
          p.move,
          inp.cmd,
          g?.scoped ? Math.min(this.weaponSpeed(p), this.zoomSpeed(p)) : this.weaponSpeed(p),
        )
      if (g) {
        tickGun(g, this.tick)
        if (inp.reload && !p.prevReload) startReload(g, this.tick)
        if (inp.scope && !p.prevScope) secondaryAttack(g, this.tick)
        const speed2d = Math.hypot(p.move.vel[0], p.move.vel[1])
        const w = weapon(g.weaponId)
        if (w.cls === 'knife') {
          if (inp.fire && this.tick >= g.nextFireTick) {
            g.nextFireTick = this.tick + Math.round(TICK_RATE * 0.5)
            this.melee(p, ev)
          }
        } else {
          const rays = tryFire(g, {
            tick: this.tick,
            speed2d,
            onGround: p.move.onGround,
            ducked: p.move.ducked,
            yaw: inp.cmd.yaw,
            pitch: inp.cmd.pitch,
            trigger: inp.fire,
            triggerEdge: inp.fire && !p.prevFire,
            seed: inp.cmd.seed ?? 0,
            rng: this.rng,
          })
          if (rays) this.resolveShot(p, rays, ev)
        }
      }
      p.prevFire = inp.fire
      p.prevScope = inp.scope
      p.prevReload = inp.reload
      this.touchPickups(p, ev)
    }

    if (
      !this.over &&
      (this.score.T >= rules.fragLimit ||
        this.score.CT >= rules.fragLimit ||
        this.tick >= rules.timeLimitSeconds * TICK_RATE)
    ) {
      this.over = true
      ev.push({
        t: 'matchOver',
        winner: this.score.T === this.score.CT ? 'draw' : this.score.T > this.score.CT ? 'T' : 'CT',
      })
    }
    return ev
  }

  private resolveShot(p: Player, rays: Vec3[], ev: GameEvent[]): void {
    const g = this.gun(p) as GunState
    const w = weapon(g.weaponId)
    const from = this.eyePos(p)
    const viewTick = Math.max(
      this.tick - HISTORY,
      Math.min(this.tick, p.input.viewTick || this.tick),
    )
    const bodies = this.bodies(viewTick)
    const ends: Vec3[] = []
    const ammo = w.fire ? AMMO[w.fire.bullet] : undefined
    const pen: PenSpec | undefined =
      w.fire && ammo ? { count: w.fire.penetration, ...ammo } : undefined
    for (const d of rays) {
      const hit = traceShot(this.map.world, from, d, bodies, p.id, w.fire?.range, pen)
      ends.push([from[0] + d[0] * hit.dist, from[1] + d[1] * hit.dist, from[2] + d[2] * hit.dist])
      if (hit.kind === 'player' && hit.target !== undefined && hit.group) {
        const victim = this.players.get(hit.target)
        if (!victim?.alive || victim.team === p.team) continue
        // VERIFIED (harness, glock): range falloff uses origin-to-origin distance, not muzzle-to-hit
        const od = Math.hypot(
          victim.move.pos[0] - p.move.pos[0],
          victim.move.pos[1] - p.move.pos[1],
          victim.move.pos[2] - p.move.pos[2],
        )
        const r = computeDamage(
          w,
          hit.group,
          od,
          victim,
          currentDamage(w, g),
          currentRangeMod(w, g),
          hit.path,
        )
        this.damage(p, victim, r.health, r.armorLoss, hit.group, w.id, ev)
      }
    }
    ev.push({ t: 'shot', id: p.id, from, dirs: rays, ends, silenced: g.silenced })
  }

  private melee(p: Player, ev: GameEvent[]): void {
    const from = this.eyePos(p)
    const yaw = (p.input.cmd.yaw * Math.PI) / 180
    const dir: Vec3 = [Math.cos(yaw), Math.sin(yaw), 0]
    const hit = traceShot(this.map.world, from, dir, this.bodies(this.tick), p.id, 64)
    if (hit.kind === 'player' && hit.target !== undefined) {
      const victim = this.players.get(hit.target)
      if (victim?.alive && victim.team !== p.team)
        this.damage(p, victim, 65, 0, 'chest', 'knife', ev)
    }
  }

  private damage(
    att: Player,
    victim: Player,
    health: number,
    armorLoss: number,
    group: string,
    weaponId: string,
    ev: GameEvent[],
  ): void {
    victim.armor = Math.max(0, victim.armor - armorLoss)
    victim.health -= health
    const killed = victim.health <= 0
    ev.push({ t: 'hit', id: att.id, target: victim.id, group, dmg: Math.round(health), killed })
    if (killed) {
      victim.health = 0
      victim.alive = false
      victim.deaths++
      victim.respawnTick = this.tick + Math.round(this.rules.respawnSeconds * TICK_RATE)
      att.kills++
      this.score[att.team]++
      ev.push({
        t: 'kill',
        killer: att.id,
        victim: victim.id,
        weapon: weaponId,
        headshot: group === 'head',
      })
    }
  }

  private touchPickups(p: Player, ev: GameEvent[]): void {
    this.map.pickups.forEach((pk, i) => {
      if (this.tick < (this.pickupReadyAt[i] as number)) return
      if (Math.abs(p.move.pos[0] - pk.pos[0]) > 28 || Math.abs(p.move.pos[1] - pk.pos[1]) > 28)
        return
      if (p.move.pos[2] > pk.pos[2] + 48 || p.move.pos[2] < pk.pos[2] - 24) return
      const w = weapon(pk.weapon)
      if (p.guns[1]?.weaponId === w.id) return
      p.guns[1] = newGun(w.id)
      p.slot = 1
      this.pickupReadyAt[i] = this.tick + this.rules.pickupRespawnSeconds * TICK_RATE
      ev.push({ t: 'pickup', id: p.id, weapon: w.id })
    })
  }

  pickupAvailable(i: number): boolean {
    return this.tick >= (this.pickupReadyAt[i] as number)
  }
  get dt(): number {
    return DT
  }
}
