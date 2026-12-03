import {
  DEFAULT_SPARE_MAGS,
  DT,
  MAX_HEALTH,
  ROUND_END_DWELL_SECONDS,
  TICK_RATE,
  FREEZE_SECONDS,
} from './constants'
import { type Body, computeDamage, fallDamage, traceShot, victimFlinch } from './damage'
import { AMMO, type PenSpec } from './penetration'
import {
  type GunState,
  currentDamage,
  currentRangeMod,
  landingPunch,
  deployGun,
  newGun,
  secondaryAttack,
  startReload,
  tickGun,
  tryBurstFollowUp,
  tryFire,
  autoReload,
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
  firePresses?: number // press edges since the previous cmd; any > 0 is a fresh trigger edge even if fire was already true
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
  | { t: 'fall'; id: number; dmg: number; velocity: number; killed: boolean }
  | { t: 'spawn'; id: number }
  | { t: 'pickup'; id: number; weapon: string }
  | { t: 'dry'; id: number }
  | { t: 'roundEnd'; winner: RoundWinner }

export type RoundWinner = TeamId | 'draw'
/** freeze (movement and fire blocked) -> live -> dwell (round decided, play continues) -> freeze. */
export type RoundPhase = 'freeze' | 'live' | 'dwell'

/**
 * Reserve ammo a survivor brings into the next round. UNVERIFIED: the rig measured 250 -> 0 but its
 * setup is suspect (artificial reserve, bots outside the round flow); the source path (survivors skip
 * the default-items reset) says it carries. Least surprising: keep it. This is the single place to change.
 */
export const carriedReserve = (kept: GunState): number => kept.reserve

const HISTORY = 16 // ticks of position history for lag compensation (~266 ms)

export class Game {
  tick = 0
  readonly players = new Map<number, Player>()
  readonly score: Record<TeamId, number> = { T: 0, CT: 0 }
  phase: RoundPhase = 'freeze'
  /** Set while phase is 'dwell'; null otherwise. */
  roundWinner: RoundWinner | null = null
  dwellUntilTick = 0
  /** Tick until which alive players are frozen (round start). Look and weapon switching still work. */
  freezeUntilTick = 0
  /** Waiting for both teams to have at least one player before the match starts. */
  awaitingStart = true
  private pickupTaken: boolean[]
  private history: Map<number, Vec3>[] = []
  private rng: Rng
  /** Separate stream for the head-flinch roll so victim flinch never shifts the spread draws. */
  private flinchRng: Rng
  private spawnCursor: Record<TeamId, number> = { T: 0, CT: 0 }

  constructor(
    readonly map: GameMap,
    seed = 1,
  ) {
    this.rng = new Rng(seed)
    this.flinchRng = new Rng(seed ^ 0x5f3759df)
    this.pickupTaken = map.pickups.map(() => false)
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
    // Default loadout (melee + team sidearm, spare mags per DEFAULT_SPARE_MAGS). [R] source-derived.
    const side = newGun(p.team === 'T' ? 'glock18' : 'usp')
    side.reserve = DEFAULT_SPARE_MAGS * side.ammo
    p.guns = { 3: newGun('knife'), 2: side }
    p.slot = 2
    deployGun(side, this.tick)
    p.input = { ...emptyInput(), cmd: { ...emptyInput().cmd, yaw } }
  }

  /**
   * New round: every player teleports to a team spawn (VERIFIED, survivors too) and goes into freeze.
   * Survivors keep their weapons with the current clip (VERIFIED for the held M4A1 clip); the rest of
   * their inventory is INTERPRETATION (source: survivors skip the default-items reset). Dead players
   * and new joiners get the default loadout. Reserve carry-over: see carriedReserve (UNVERIFIED).
   */
  startRound(): GameEvent[] {
    const kept = new Map<number, Pick<Player, 'guns' | 'slot'>>()
    for (const p of this.players.values())
      if (p.alive) kept.set(p.id, { guns: p.guns, slot: p.slot })
    for (const p of this.players.values()) p.alive = false
    const ev: GameEvent[] = []
    for (const p of this.players.values()) {
      this.spawn(p)
      const k = kept.get(p.id)
      if (k) {
        p.guns = {}
        for (const slot of [1, 2, 3] as const) {
          const old = k.guns[slot]
          if (!old) continue
          const g = newGun(old.weaponId) // fresh timers: reload, scope and recoil do not carry
          g.ammo = old.ammo
          g.reserve = carriedReserve(old)
          g.silenced = old.silenced
          g.burstMode = old.burstMode // an HOLSTERED Glock keeps its mode until its next deploy clears it; a pending burst never carries
          p.guns[slot] = g
        }
        p.slot = k.slot
        const held = p.guns[p.slot]
        if (held) deployGun(held, this.tick) // the round restart redeploys the held weapon (clears a Glock's burst mode)
      }
      ev.push({ t: 'spawn', id: p.id })
    }
    this.phase = 'freeze'
    this.roundWinner = null
    this.freezeUntilTick = this.tick + Math.round(FREEZE_SECONDS * TICK_RATE)
    this.pickupTaken.fill(false) // [R] ground pickups return each round
    this.history = []
    return ev
  }

  /** Elimination is the only win path (VERIFIED: time expiry is inert on this map). Mutual wipe = draw. [R] */
  private checkElimination(ev: GameEvent[]): void {
    const total = this.teamCounts()
    if (!total.T || !total.CT) return
    const alive = { T: 0, CT: 0 }
    for (const p of this.players.values()) if (p.alive) alive[p.team]++
    if (alive.T && alive.CT) return
    const winner: RoundWinner = !alive.T && !alive.CT ? 'draw' : alive.T ? 'T' : 'CT'
    if (winner !== 'draw') this.score[winner]++
    this.phase = 'dwell'
    this.roundWinner = winner
    this.dwellUntilTick = this.tick + Math.round(ROUND_END_DWELL_SECONDS * TICK_RATE)
    ev.push({ t: 'roundEnd', winner })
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
    if (this.awaitingStart) return ev
    this.tick++

    // Record history first so rewinds see the start-of-tick state.
    const snap = new Map<number, Vec3>()
    for (const p of this.players.values()) if (p.alive) snap.set(p.id, [...p.move.pos] as Vec3)
    this.history.unshift(snap)
    if (this.history.length > HISTORY + 1) this.history.pop()

    for (const p of this.players.values()) {
      if (!p.alive) {
        // No mid-round respawn. Only a player who joins or switches team during freeze enters now;
        // everyone else waits for the next round (spectating on the client).
        if (this.phase === 'freeze') {
          this.spawn(p)
          ev.push({ t: 'spawn', id: p.id })
        }
        continue
      }
      const inp = p.input
      const frozen = this.tick < this.freezeUntilTick
      if (inp.slot >= 1 && inp.slot <= 3 && p.guns[inp.slot as 1 | 2 | 3] && p.slot !== inp.slot) {
        // punchangle is the player's view, not the gun's (1.6): it survives a weapon switch and keeps decaying.
        const leaving = this.gun(p)
        const carried = {
          pitch: leaving?.punchPitch ?? 0,
          yaw: leaving?.punchYaw ?? 0,
          roll: leaving?.punchRoll ?? 0,
        }
        if (leaving) {
          leaving.punchPitch = 0
          leaving.punchYaw = 0
          leaving.punchRoll = 0
          leaving.burstLeft = 0 // a burst in progress is dropped with the weapon
        }
        p.slot = inp.slot as 1 | 2 | 3
        const g = this.gun(p)
        if (g) {
          g.scoped = 0
          g.resumeScope = 0
          g.reloadDoneTick = 0
          g.punchPitch = carried.pitch
          g.punchYaw = carried.yaw
          g.punchRoll = carried.roll
          g.burstLeft = 0
          deployGun(g, this.tick)
        }
      }
      if (frozen) {
        // Freeze [R]: aim and weapon switching work; movement, firing and reloading do not.
        p.move.yaw = inp.cmd.yaw
        p.move.pitch = inp.cmd.pitch
        continue
      }
      const g = this.gun(p)
      if (!inp.hold)
        stepPlayer(
          this.map.bsp,
          p.move,
          inp.cmd,
          g?.scoped ? Math.min(this.weaponSpeed(p), this.zoomSpeed(p)) : this.weaponSpeed(p),
        )
      // A hold tick runs no movement step: a landing flagged by the previous step must not apply twice.
      if (!inp.hold && p.move.landed > 0) this.land(p, p.move.landed, ev)
      if (g) {
        tickGun(g, this.tick)
        // After the decay step, so the landing tick reads the full punch (rig: exactly fv x 0.013).
        if (!inp.hold && p.move.landed > 0) landingPunch(g, p.move.landed)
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
          const fireIn = {
            tick: this.tick,
            speed2d,
            onGround: p.move.onGround,
            ducked: p.move.ducked,
            yaw: inp.cmd.yaw,
            pitch: inp.cmd.pitch,
            trigger: inp.fire,
            triggerEdge: inp.fire && (!p.prevFire || (inp.firePresses ?? 0) > 0),
            seed: inp.cmd.seed ?? 0,
            rng: this.rng,
          }
          const follow = tryBurstFollowUp(g, fireIn)
          if (follow) this.resolveShot(p, follow, ev)
          const rays = follow ? null : tryFire(g, fireIn)
          if (rays) this.resolveShot(p, rays, ev)
          if (g.dryClickTick === this.tick) ev.push({ t: 'dry', id: p.id })
          autoReload(g, this.tick, inp.fire)
        }
      }
      // Not updated while frozen (the freeze branch `continue`s above): a button held through the
      // freeze reads as a fresh press on the first live tick. Matches a held key at unfreeze. INTERPRETATION.
      p.prevFire = inp.fire
      p.prevScope = inp.scope
      p.prevReload = inp.reload
      this.touchPickups(p, ev)
    }

    if (this.phase === 'freeze' && this.tick >= this.freezeUntilTick) this.phase = 'live'
    if (this.phase === 'live') this.checkElimination(ev)
    else if (this.phase === 'dwell' && this.tick >= this.dwellUntilTick)
      ev.push(...this.startRound())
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
        // Kevlar and helmet state is read BEFORE this shot's armor loss (the pool-zeroing shot does not flinch).
        const flinch = victimFlinch(hit.group, r.flinchDamage, victim, () =>
          this.flinchRng.range(-1, 1),
        )
        this.damage(p, victim, r.health, r.armorLoss, hit.group, w.id, ev)
        const vg = this.gun(victim)
        if (flinch && victim.alive && vg) {
          // Assigned, not added (reference: punchangle.x, and .z for the head). Reference punch.x < 0 is up; sim punchPitch > 0 is up.
          vg.punchPitch = -flinch.x
          if (flinch.z !== undefined) vg.punchRoll = flinch.z
        }
      }
    }
    ev.push({ t: 'shot', id: p.id, from, dirs: rays, ends, silenced: g.silenced })
  }

  /**
   * Landing at p.move.landed u/s: fall damage (issue #21, VERIFIED). Self-inflicted: no attacker, no kill credit,
   * and armor does not absorb it (DMG_FALL bypasses armor, [R] source). Landing only counts for a living player.
   */
  private land(p: Player, velocity: number, ev: GameEvent[]): void {
    const dmg = fallDamage(velocity)
    if (dmg <= 0 || !p.alive) return
    p.health -= dmg
    const killed = p.health <= 0
    ev.push({ t: 'fall', id: p.id, dmg, velocity, killed })
    if (killed) {
      p.health = 0
      p.alive = false
      p.deaths++
      ev.push({ t: 'kill', killer: p.id, victim: p.id, weapon: 'fall', headshot: false })
    }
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
      att.kills++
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
      if (this.pickupTaken[i]) return
      if (Math.abs(p.move.pos[0] - pk.pos[0]) > 28 || Math.abs(p.move.pos[1] - pk.pos[1]) > 28)
        return
      if (p.move.pos[2] > pk.pos[2] + 48 || p.move.pos[2] < pk.pos[2] - 24) return
      const w = weapon(pk.weapon)
      if (p.guns[1]?.weaponId === w.id) return
      const picked = newGun(w.id)
      deployGun(picked, this.tick)
      p.guns[1] = picked
      p.slot = 1
      this.pickupTaken[i] = true // back at the next round start, not before [R]
      ev.push({ t: 'pickup', id: p.id, weapon: w.id })
    })
  }

  pickupAvailable(i: number): boolean {
    return !this.pickupTaken[i]
  }
  get dt(): number {
    return DT
  }
}
