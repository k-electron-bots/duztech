import {
  type Game as G,
  Game,
  type GameEvent,
  botThink,
  loadArena,
  Rng,
  type Player,
  type TeamId,
} from '@duztech/sim'
import type { Cmd, NetEvent, PlayerSnap, ServerMsg } from '@duztech/protocol'
import { ROOM_ALPHABET, ROOM_CODE_LEN } from '@duztech/protocol'

export interface Conn {
  send(msg: ServerMsg): void
}

interface Seat {
  id: number
  conn: Conn
  queue: Cmd[]
  lastSeq: number
  last?: Cmd
}

const MAP = loadArena()
const SNAP_EVERY = 5

export function makeCode(rand: () => number): string {
  let s = ''
  for (let i = 0; i < ROOM_CODE_LEN; i++)
    s += ROOM_ALPHABET[Math.floor(rand() * ROOM_ALPHABET.length)]
  return s
}

export class Room {
  readonly game: G
  private seats = new Map<number, Seat>()
  private nextId = 1
  private botRng: Rng
  private pending: NetEvent[] = []
  hostId = 0
  botsPerTeam = 0
  intermissionUntil = 0
  idleSince = 0

  constructor(
    readonly code: string,
    seed: number,
  ) {
    this.game = new Game(MAP, seed)
    this.botRng = new Rng(seed ^ 0x9e3779b9)
  }

  get humans(): number {
    return this.seats.size
  }

  join(name: string, conn: Conn): number | null {
    if (this.seats.size >= 12) return null
    const counts = this.game.teamCounts()
    // Humans take priority over bots: drop a bot on the team if it would overfill.
    const team: TeamId = counts.T <= counts.CT ? 'T' : 'CT'
    if (counts[team] >= 6) this.removeOneBot(team)
    if (this.game.teamCounts()[team] >= 6) return null
    const id = this.nextId++
    this.game.addPlayer(id, name, team)
    this.seats.set(id, { id, conn, queue: [], lastSeq: 0 })
    if (!this.hostId) this.hostId = id
    this.idleSince = 0
    this.fillBots()
    return id
  }

  leave(id: number): void {
    this.seats.delete(id)
    this.game.removePlayer(id)
    if (this.hostId === id) this.hostId = this.seats.keys().next().value ?? 0
    if (this.seats.size === 0) this.idleSince = Date.now()
  }

  setTeam(id: number, team: TeamId): void {
    const p = this.game.players.get(id)
    if (!p || p.team === team) return
    if (this.game.teamCounts()[team] >= 6) this.removeOneBot(team)
    if (this.game.teamCounts()[team] >= 6) return
    p.team = team
    p.alive = false
    p.respawnTick = this.game.tick
    this.fillBots()
  }

  pushInput(id: number, cmds: Cmd[]): void {
    const s = this.seats.get(id)
    if (!s) return
    for (const c of cmds) if (c.seq > s.lastSeq && s.queue.length < 60) s.queue.push(c)
  }

  setBots(perTeam: number): void {
    this.botsPerTeam = perTeam
    this.fillBots()
  }

  private bots(team: TeamId): Player[] {
    return [...this.game.players.values()].filter((p) => p.bot && p.team === team)
  }
  private removeOneBot(team: TeamId): void {
    const b = this.bots(team)[0]
    if (b) this.game.removePlayer(b.id)
  }
  private fillBots(): void {
    for (const team of ['T', 'CT'] as TeamId[]) {
      // Target size: botsPerTeam, but never more than 6 total on a team.
      while (this.game.teamCounts()[team] < Math.min(6, this.botsPerTeam)) {
        const id = 1000 + this.nextId++
        this.game.addPlayer(id, `Bot ${id - 1000}`, team, true)
      }
      while (
        this.game.teamCounts()[team] > Math.max(this.botsPerTeam, 0) &&
        this.bots(team).length > 0 &&
        this.humansOn(team) + this.bots(team).length > this.botsPerTeam
      ) {
        this.removeOneBot(team)
      }
    }
  }
  private humansOn(team: TeamId): number {
    return [...this.game.players.values()].filter((p) => !p.bot && p.team === team).length
  }

  /** One 100 Hz tick. */
  tick(): void {
    const g = this.game
    for (const s of this.seats.values()) {
      const p = g.players.get(s.id)
      if (!p) continue
      const fresh = s.queue.shift()
      const c = fresh ?? s.last
      if (c) {
        if (s.queue.length > 40) {
          // catch up after a long stall without losing one-shot button presses
          const dropped = s.queue.splice(0, s.queue.length - 20)
          const next = s.queue[0] as Cmd
          for (const d of dropped) {
            next.reload = next.reload || d.reload
            next.scope = next.scope || d.scope
            next.slot = next.slot || d.slot
          }
        }
        s.last = c
        s.lastSeq = Math.max(s.lastSeq, c.seq)
        p.input = {
          cmd: {
            forward: c.forward,
            side: c.side,
            jump: c.jump,
            duck: c.duck,
            walk: c.walk,
            yaw: c.yaw,
            pitch: c.pitch,
          },
          fire: c.fire,
          reload: c.reload,
          scope: c.scope,
          slot: c.slot,
          viewTick: c.viewTick,
          hold: fresh === undefined,
        }
      }
    }
    for (const p of g.players.values()) if (p.bot) botThink(g, p, this.botRng, 0.4)
    const events = g.step()
    for (const e of events) this.pending.push(toNet(e))
    if (g.over && !this.intermissionUntil) this.intermissionUntil = Date.now() + 10000
    if (g.over && Date.now() >= this.intermissionUntil) this.restart()
    if (g.tick % SNAP_EVERY === 0) this.broadcast()
  }

  private restart(): void {
    const g = this.game
    g.over = false
    g.score.T = 0
    g.score.CT = 0
    this.intermissionUntil = 0
    for (const p of g.players.values()) {
      p.kills = 0
      p.deaths = 0
      p.alive = false
      p.respawnTick = g.tick + 100
    }
  }

  private snapPlayers(): PlayerSnap[] {
    const out: PlayerSnap[] = []
    for (const p of this.game.players.values()) {
      const gun = p.guns[p.slot]
      out.push({
        id: p.id,
        name: p.name,
        team: p.team,
        bot: p.bot,
        pos: p.move.pos,
        vel: p.move.vel,
        yaw: p.move.yaw,
        pitch: p.move.pitch,
        ducked: p.move.ducked,
        alive: p.alive,
        health: Math.round(p.health),
        armor: Math.round(p.armor),
        weapon: gun?.weaponId ?? 'knife',
        ammo: gun?.ammo ?? 0,
        reserve: gun?.reserve ?? 0,
        reloading: !!gun?.reloadDoneTick,
        scoped: gun?.scoped ?? 0,
        kills: p.kills,
        deaths: p.deaths,
      })
    }
    return out
  }

  private broadcast(): void {
    const players = this.snapPlayers()
    const events = this.pending
    this.pending = []
    const pickups = MAP.pickups.map((_, i) => this.game.pickupAvailable(i))
    for (const s of this.seats.values()) {
      s.conn.send({
        t: 'snap',
        tick: this.game.tick,
        ack: s.lastSeq,
        players,
        pickups,
        score: { ...this.game.score },
        events,
        over: this.game.over,
      })
    }
  }
}

function toNet(e: GameEvent): NetEvent {
  if (e.t === 'shot') return { t: 'shot', id: e.id, from: e.from, ends: e.ends }
  return e
}
