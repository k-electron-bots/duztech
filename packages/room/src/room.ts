import {
  INTERP_TICKS,
  LAG_COMP_WINDOW_TICKS,
  TICK_RATE,
  type Game as G,
  Game,
  type GameEvent,
  botHear,
  botThink,
  currentSpread,
  isReloading,
  weapon,
  loadArena,
  Rng,
  type Player,
  type TeamId,
  type BotDifficulty,
  type BotProfile,
  pickProfile,
} from '@duztech/sim'
import type { Cmd, NetEvent, PlayerSnap, ServerMsg } from '@duztech/protocol'
import { ROOM_ALPHABET, ROOM_CODE_LEN } from '@duztech/protocol'
import type { ReplayEvidenceRow } from './replay-evidence'

/** Rewind allowance before the first RTT measurement (the old fixed window). */
const UNMEASURED_REWIND_TICKS = 16
/** Jitter allowance on top of RTT + interp. */
const REWIND_SLACK_TICKS = 3
const PING_EVERY_TICKS = 50

export interface Conn {
  send(msg: ServerMsg): void
}

interface Seat {
  id: number
  name: string
  conn: Conn
  queue: Cmd[]
  lastSeq: number
  last?: Cmd
  /** Wall time the last cmd arrived (client-timeout row E34): 30 s without a cmd drops the seat. */
  lastCmdAt: number
  pingNonce?: number
  pingSentAt?: number
  rttMs?: number
}

const MAP = loadArena()
export const SNAP_EVERY = 5
/** Row E34: a seat with no cmd arriving for this long is dropped (value [U], closed engine, rig stopped). */
export const SILENCE_TIMEOUT_MS = 30_000

export function makeCode(rand: () => number): string {
  let s = ''
  for (let i = 0; i < ROOM_CODE_LEN; i++)
    s += ROOM_ALPHABET[Math.floor(rand() * ROOM_ALPHABET.length)]
  return s
}

export class Room {
  readonly game: G
  private seats = new Map<number, Seat>()
  private replayEvidence?: (row: ReplayEvidenceRow) => void

  /** Only the dedicated server lockstep path installs an observer. */
  attachReplayEvidence(ids: readonly number[], sink: (row: ReplayEvidenceRow) => void): void {
    if (this.replayEvidence) throw Error('replay evidence observer already attached')
    if (ids.length !== this.seats.size || new Set(ids).size !== this.seats.size)
      throw Error('replay seats must map every room connection once')
    const seats = ids.map((id, i) => {
      const seat = this.seats.get(id)
      if (!seat) throw Error('unknown replay room seat')
      return { seat: i + 1, playerId: id, lastSeq: seat.lastSeq, queued: seat.queue.length }
    })
    sink({ kind: 'baseline', value: { tick: this.game.tick, seats } })
    this.replayEvidence = sink
  }

  private nextId = 1
  private botRng: Rng
  private pending: NetEvent[] = []
  hostId = 0
  /** One team max size for both teams (Karim 2026-12-06, spec 007 reshape): 1..6, default 6. */
  teamMax = 6
  /** Fill empty slots with bots: each side is topped up to teamMax minus its humans, pruned as humans join. */
  fillBotsOn = true
  /** 0..3 = EASY, NORMAL, HARD, EXPERT [R bot_difficulty]. */
  botDifficulty: BotDifficulty = 1
  private botProfiles = new Map<number, BotProfile>()
  private profileRng: Rng
  idleSince = 0

  constructor(
    readonly code: string,
    seed: number,
    private readonly now: () => number = Date.now,
  ) {
    this.game = new Game(MAP, seed)
    this.game.beforeRound = () => this.balanceTeams()
    this.botRng = new Rng(seed ^ 0x9e3779b9)
    this.profileRng = new Rng(seed ^ 0x51ed270b)
  }

  get humans(): number {
    return this.seats.size
  }

  join(name: string, conn: Conn): number | null {
    if (this.seats.size >= 12) return null
    const id = this.nextId++
    // No auto-balance: the player sits unteamed until they pick T or CT (setTeam).
    this.seats.set(id, { id, name, conn, queue: [], lastSeq: 0, lastCmdAt: this.now() })
    if (!this.hostId) this.hostId = id
    this.idleSince = 0
    return id
  }

  leave(id: number): void {
    this.seats.delete(id)
    this.game.removePlayer(id)
    if (this.hostId === id) this.hostId = this.seats.keys().next().value ?? 0
    if (this.seats.size === 0) this.idleSince = Date.now()
  }

  /**
   * Why a team pick would be refused, or null. mp_limitteams = 2 (multiplay_gamerules.cpp:2165-2188, [R]):
   * a new player is refused if dest + 1 > other + 2; a switching player if dest + 1 > other + 2 - 1
   * (the mover leaves their old team). Same team is always allowed. Counts include bots.
   * Autobalance between rounds is a room setting (setAutoBalance, balanceTeams); on by default [R source default].
   * An own-team pick is a harmless no-op (Karim deviation, menu retired): it is never refused, not even by
   * the once-per-death limit, so it must be checked BEFORE teamChangeDenied.
   */
  teamRefusal(id: number, team: TeamId): 'changed' | 'unbalanced' | 'full' | null {
    const p = this.game.players.get(id)
    if (p && p.team === team) return null
    if (p && this.game.teamChangeDenied(p)) return 'changed'
    const other: TeamId = team === 'T' ? 'CT' : 'T'
    const c = this.game.teamCounts()
    const limit = p ? 1 : 2
    // Source order (client.cpp:2018-2053): TeamFull first; a human facing a full team makes room
    // by kicking a bot, and TeamStacked then sees the count without that bot.
    let dest = c[team]
    if (dest >= 6) {
      if (this.bots(team).length === 0) return 'full'
      dest -= 1
    }
    if (dest + 1 > c[other] + limit) return 'unbalanced'
    return null
  }

  /** Plain refusal text for the client. A switcher is told they cannot switch; a new player cannot join. */
  teamRefusalMessage(id: number, team: TeamId): string | null {
    const why = this.teamRefusal(id, team)
    if (why === 'changed') return 'You can only change teams once per death.'
    if (why === 'unbalanced')
      return this.game.players.has(id)
        ? "You can't switch teams: they would be uneven (max difference 2)."
        : "You can't join that team: teams would be uneven (max difference 2)."
    if (why === 'full') return 'That team is full (6 players)'
    return null
  }

  setTeam(id: number, team: TeamId): boolean {
    const s = this.seats.get(id)
    if (!s) return false
    const p = this.game.players.get(id)
    const why = this.teamRefusal(id, team)
    if (why === 'unbalanced' || why === 'changed') return false
    const same = !!p && p.team === team // own-team pick: model change only, no count change
    // Humans take priority over bots: drop a bot on the team if it would overfill.
    if (!same && this.game.teamCounts()[team] >= 6) this.removeOneBot(team)
    if (!same && this.game.teamCounts()[team] >= 6) return false
    if (!p) {
      this.game.addPlayer(id, s.name, team)
    } else {
      if (!this.game.switchTeam(id, team)) return false
    }
    return true
  }

  private nextNonce = 1
  /** Send a latency probe. The reply (pong) is timed on the server clock, so the client cannot report its own ping. */
  pingSeat(id: number): void {
    const s = this.seats.get(id)
    if (!s) return
    s.pingNonce = this.nextNonce++
    s.pingSentAt = this.now()
    s.conn.send({ t: 'sping', n: s.pingNonce })
  }
  /** Reply to pingSeat: only the outstanding nonce counts, once. RTT is smoothed over replies. */
  pong(id: number, n: number): void {
    const s = this.seats.get(id)
    if (!s || s.pingNonce === undefined || s.pingNonce !== n || s.pingSentAt === undefined) return
    const rtt = Math.max(0, this.now() - s.pingSentAt)
    s.rttMs = s.rttMs === undefined ? rtt : s.rttMs * 0.5 + rtt * 0.5
    s.pingNonce = undefined
    s.pingSentAt = undefined
  }
  /** Rewind allowance in ticks: measured RTT + 100 ms interp + slack, never above the window; 16 until measured. */
  rewindCap(id: number): number {
    const s = this.seats.get(id)
    if (!s || s.rttMs === undefined) return UNMEASURED_REWIND_TICKS
    return Math.min(
      LAG_COMP_WINDOW_TICKS,
      Math.ceil(s.rttMs / 10) + INTERP_TICKS + REWIND_SLACK_TICKS,
    )
  }

  pushInput(id: number, cmds: Cmd[]): void {
    const s = this.seats.get(id)
    if (!s) return
    let accepted = false
    for (const c of cmds) {
      const reason = !(c.seq > s.lastSeq) ? 'stale' : s.queue.length >= 60 ? 'queue-full' : null
      if (reason === null) {
        s.queue.push(c)
        accepted = true
      }
      this.replayEvidence?.({
        kind: 'admission',
        tick: this.game.tick,
        playerId: id,
        command: structuredClone(c),
        accepted: reason === null,
        reason,
      })
    }
    if (accepted) s.lastCmdAt = this.now()
  }

  /** Team max size M, clamp 1..6 (invalid keeps the current value). Humans are never pruned: M below a
   * side's human count just zeroes its bot target. */
  setTeamMax(m: number): void {
    if (!Number.isFinite(m)) return
    this.teamMax = Math.max(1, Math.min(6, Math.trunc(m)))
  }

  /** Fill-empty-slots-with-bots toggle. Off: the quota prunes every bot (one per tick) and adds none. */
  setFillBots(on: boolean): void {
    this.fillBotsOn = on === true
  }

  // [R mp_autoteambalance: the source default is on; Karim 2026-12-06 matched it]
  autoBalance = true
  private unbalancedRounds = 0

  /** mp_autoteambalance, chosen at room creation. Only acts in a room that has bots. On by default [R: the source default is on; Karim 2026-12-06 matched it]. */
  setAutoBalance(on: boolean): void {
    this.autoBalance = on
    this.unbalancedRounds = 0
  }

  /**
   * Round restart (multiplay_gamerules.cpp RestartRound ~1735-1770, BalanceTeams 1543-1640) [R]: if a previous round
   * ended unbalanced, the bigger team gives diff/2 players (at most 4), newest first (highest id, the source's
   * highest userid); then |CT-T| >= 2, counted at restart before balancing, counts the round as unbalanced. Counts include bots. [U] only humans move
   * (the fill then tops the sides back up to the team max), and the setting does nothing without bots.
   */
  private balanceTeams(): void {
    const hasBots = [...this.game.players.values()].some((p) => p.bot)
    if (!this.autoBalance || !hasBots) {
      this.unbalancedRounds = 0
      return
    }
    const diffOf = () => {
      const c = this.game.teamCounts()
      return { big: (c.T > c.CT ? 'T' : 'CT') as TeamId, diff: Math.abs(c.T - c.CT) }
    }
    // [R] the source counts CT/T once at restart; balancing moves players without recounting, so the
    // unbalanced check below uses these pre-balance counts.
    const before = diffOf()
    if (this.unbalancedRounds >= 1) {
      const { big, diff } = before
      const small: TeamId = big === 'T' ? 'CT' : 'T'
      let n = Math.min(4, Math.trunc(diff / 2))
      const movers = [...this.game.players.values()]
        .filter((p) => !p.bot && p.team === big)
        .sort((a, b) => b.id - a.id)
      for (const p of movers) {
        if (n-- <= 0) break
        p.team = small
      }
    }
    this.unbalancedRounds = before.diff >= 2 ? this.unbalancedRounds + 1 : 0
  }

  /** The level for every bot; bots already in the room are redrawn at once [U] (the reference reads it when a bot is added). */
  setBotDifficulty(d: number): void {
    if (d !== 0 && d !== 1 && d !== 2 && d !== 3) return
    this.botDifficulty = d
    for (const id of this.botProfiles.keys())
      this.botProfiles.set(id, pickProfile(d, this.profileRng))
  }

  botProfileOf(id: number): BotProfile | undefined {
    return this.botProfiles.get(id)
  }

  private bots(team: TeamId): Player[] {
    return [...this.game.players.values()].filter((p) => p.bot && p.team === team)
  }
  private removeOneBot(team: TeamId): void {
    const b = this.bots(team)[0]
    if (!b) return
    this.game.removePlayer(b.id)
    this.botProfiles.delete(b.id)
  }
  /**
   * Fill each side with bots to the team max minus its humans (spec 007, Karim 2026-12-06 reshape): bots are pruned as
   * humans join and topped up as they leave, a side tops up only while it has fewer than 6 players
   * [R cs_bot_manager.cpp:1017-1031]. With no human in the game the wanted number is 0 [R bot_join_after_player = 1,
   * :954-962]. Surplus bots are kicked [R :1033-1075]; humans are never pruned.
   */
  private fillBots(): void {
    const humanInGame = [...this.game.players.values()].some((p) => !p.bot)
    const humans = (team: TeamId) =>
      [...this.game.players.values()].filter((p) => !p.bot && p.team === team).length
    // Fill to teamMax minus the side's humans (never below zero); off, or no human in the game
    // [R bot_join_after_player], prunes everything. Humans are never pruned.
    const want = (team: TeamId) =>
      this.fillBotsOn && humanInGame ? Math.max(0, this.teamMax - humans(team)) : 0
    // One action per call, as the source MaintainBotQuota: a kick returns, an add ends the call [R :1017-1075]. The
    // call rate is one per Room tick; the reference interval is not measured and not claimed.
    for (const team of ['T', 'CT'] as TeamId[])
      if (this.bots(team).length > want(team)) {
        this.removeOneBot(team)
        return
      }
    for (const team of ['T', 'CT'] as TeamId[])
      if (this.bots(team).length < want(team) && this.game.teamCounts()[team] < 6) {
        const id = 1000 + this.nextId++
        this.game.addPlayer(id, `Bot ${id - 1000}`, team, true)
        this.botProfiles.set(id, pickProfile(this.botDifficulty, this.profileRng))
        return
      }
  }

  /** One 100 Hz tick. */
  tick(): void {
    const g = this.game
    // Client-timeout parity (row E34, judge ruling 2026-12-05, ADR 0004): the reference times
    // out unresponsive clients; silence = no cmds arriving (a healthy dead/lobby client streams
    // neutral keepalive cmds). SILENCE_TIMEOUT_MS of silence drops and frees the seat;
    // leave() runs the room rules (bot backfill, empty-room idle, host migration).
    const now = this.now()
    const drops: number[] = []
    for (const s of this.seats.values())
      if (now - s.lastCmdAt > SILENCE_TIMEOUT_MS) drops.push(s.id)
    for (const id of drops) this.leave(id)
    const waiting = g.awaitingStart
    if (g.awaitingStart) {
      // Bots fill in only once at least one human has picked a team, so a match never
      // starts bots-only. The gate: both teams need at least one player (bots count).
      if ([...g.players.values()].some((p) => !p.bot)) {
        this.fillBots()
        const c = g.teamCounts() // NeededPlayersCheck: the source counted spawnable (non-menu) members; the menu is retired
        if (c.T >= 1 && c.CT >= 1) {
          g.awaitingStart = false
          this.pending.push(...g.startRound().filter(quiet).map(toNet))
        }
      }
    }
    for (const s of this.seats.values()) {
      const p = g.players.get(s.id)
      if (!p) continue
      const fresh = s.queue.shift()
      const c = fresh ?? s.last
      this.replayEvidence?.({
        kind: 'consumption',
        tick: g.tick,
        playerId: s.id,
        mode: fresh ? 'fresh' : c ? 'fallback' : 'idle',
        command: fresh ? structuredClone(fresh) : null,
        droppedSeqs:
          fresh && s.queue.length > 40
            ? s.queue.slice(0, s.queue.length - 20).map((x) => x.seq)
            : [],
      })
      if (c && !fresh) {
        // Starved: stand still and stay killable (row E34, judge ruling 2026-12-05). The sim
        // runs no movement step on a hold tick (game.ts:697), so the position was already
        // frozen; what this fixes is the repeated BUTTON state (a held trigger kept firing
        // into the silence). No movement, no buttons, no one-shots; the view keeps the last
        // real cmd's angles. The entity is untouched: only the silence drop above removes it.
        p.input = {
          cmd: {
            forward: 0,
            side: 0,
            jump: false,
            duck: false,
            walk: false,
            yaw: c.yaw,
            pitch: c.pitch,
            seed: c.seed,
          },
          fire: false,
          firePresses: 0,
          reload: false,
          scope: false,
          drop: false,
          suicide: false,
          flashlight: false,
          slot: 0,
          lastinv: false,
          autoSwitch: c.autoSwitch,
          viewTick: c.viewTick,
          hold: true,
        }
      } else if (c) {
        if (s.queue.length > 40) {
          // catch up after a long stall without losing one-shot button presses: reload/scope/slot are OR-ed and
          // firePresses are SUMMED into the first kept cmd, so a click inside the dropped span still fires once
          // (the cooldown decides; a press is never remembered past that cmd).
          const dropped = s.queue.splice(0, s.queue.length - 20)
          const next = s.queue[0] as Cmd
          for (const d of dropped) {
            next.reload = next.reload || d.reload
            next.scope = next.scope || d.scope
            next.drop = next.drop || d.drop
            next.suicide = next.suicide || d.suicide
            next.flashlight = next.flashlight || d.flashlight
            next.slot = next.slot || d.slot
            next.lastinv = next.lastinv || d.lastinv
            next.firePresses = Math.min(255, (next.firePresses ?? 0) + (d.firePresses ?? 0))
          }
        }
        s.last = c
        s.lastSeq = Math.max(s.lastSeq, c.seq)
        p.input = {
          cmd: {
            forward: c.forward,
            side: c.side,
            up: c.up,
            jump: c.jump,
            duck: c.duck,
            walk: c.walk,
            yaw: c.yaw,
            pitch: c.pitch,
            seed: c.seed,
          },
          fire: c.fire,
          firePresses: c.firePresses ?? 0,
          reload: c.reload,
          scope: c.scope,
          drop: c.drop,
          suicide: c.suicide,
          flashlight: c.flashlight,
          slot: c.slot,
          lastinv: c.lastinv,
          autoSwitch: c.autoSwitch,
          viewTick: c.viewTick,
          hold: false,
        }
      }
    }
    if (!waiting) this.fillBots() // one call per tick, whichever branch ran it
    for (const p of g.players.values())
      if (p.bot) botThink(g, p, this.botRng, this.botProfiles.get(p.id) ?? 0.4)
    for (const seat of this.seats.values()) {
      const pl = g.players.get(seat.id)
      if (pl) pl.maxRewindTicks = this.rewindCap(seat.id)
      // Not while the game waits to start: the tick counter may not move, which would ping every call.
      if (!g.awaitingStart && (g.tick + seat.id) % PING_EVERY_TICKS === 0) this.pingSeat(seat.id)
    }
    if (this.replayEvidence)
      for (const playerId of this.seats.keys()) {
        const player = g.players.get(playerId)
        if (player)
          this.replayEvidence({
            kind: 'applied',
            tick: g.tick,
            playerId,
            input: structuredClone(player.input),
          })
      }
    const fromTick = g.tick
    const events = g.step()
    this.replayEvidence?.({
      kind: 'step',
      fromTick,
      toTick: g.tick,
      events: structuredClone(events),
    })
    botHear(g, events, this.botRng)
    // reload and zoom are bot-hearing inputs only (row 1.193); the wire protocol does not carry them.
    for (const e of events) if (e.t !== 'reload' && e.t !== 'zoom') this.pending.push(toNet(e))
    if (g.tick % SNAP_EVERY === 0) this.broadcast()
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
        ducking: p.move.ducking,
        duckTime: p.move.duckTime,
        duckRise: p.move.duckRise,
        onGround: p.move.onGround,
        jumpHeld: p.move.jumpHeld,
        jumpSlow: p.move.jumpSlow,
        alive: p.alive,
        appearance: p.appearance,
        health: Math.round(p.health),
        armor: Math.floor(p.armor + 1e-6),
        weapon: gun?.weaponId ?? 'knife',
        inv: [
          p.guns[1]?.weaponId ?? null,
          p.guns[2]?.weaponId ?? null,
          p.guns[3]?.weaponId ?? null,
        ],
        ammo: gun?.ammo ?? 0,
        reserve: gun?.reserve ?? 0,
        reloading: gun ? isReloading(gun) : false,
        scoped: gun?.scoped ?? 0,
        spread:
          gun && weapon(gun.weaponId).mag > 0
            ? currentSpread(weapon(gun.weaponId), gun, {
                speed2d: Math.hypot(p.move.vel[0], p.move.vel[1]),
                onGround: p.move.onGround,
                ducked: p.move.ducked,
              })
            : 0,
        silenced: gun?.silenced ?? false,
        burst: gun?.burstMode ?? false,
        punchPitch: gun?.punchPitch ?? 0,
        punchYaw: gun?.punchYaw ?? 0,
        punchRoll: gun?.punchRoll ?? 0,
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
      // Row 1.41: the pain-compass origin is victim-addressed (reference damage message); every
      // other seat gets the same hit without `from`.
      const stripped = events.some((e) => e.t === 'hit' && e.target !== s.id)
        ? events.map((e) =>
            e.t === 'hit' && e.target !== s.id
              ? {
                  t: 'hit' as const,
                  id: e.id,
                  target: e.target,
                  group: e.group,
                  dmg: e.dmg,
                  killed: e.killed,
                }
              : e,
          )
        : events
      // Row 1.51: steps carry only to seats inside the normal attenuation range (sound locality).
      const hearerP = this.game.players.get(s.id)
      const hearer = hearerP?.move.pos
      // Row 1.92 [R]: a radar message goes only to OTHER LIVING players on the SAME team.
      const radarOk = (e: Extract<NetEvent, { t: 'radar' }>): boolean =>
        !!hearerP && hearerP.alive && hearerP.team === e.team && e.id !== s.id
      const seatEvents = hearer
        ? stripped.filter((e) => {
            if (e.t === 'radar') return radarOk(e)
            if (e.t !== 'step') return true
            const from = this.game.players.get(e.id)?.move.pos
            if (!from) return false
            return (
              Math.hypot(from[0] - hearer[0], from[1] - hearer[1], from[2] - hearer[2]) <=
              STEP_HEAR_RANGE
            )
          })
        : stripped.filter((e) => e.t !== 'radar')
      s.conn.send({
        t: 'snap',
        tick: this.game.tick,
        ack: s.lastSeq,
        players,
        pickups,
        boxes: this.game.boxes.map((b) => ({
          id: b.id,
          weapon: b.weapon,
          pos: b.pos,
          resting: b.resting,
        })),
        score: { ...this.game.score },
        events: seatEvents,
        roundWinner: this.game.roundWinner,
        freezeUntil: this.game.freezeUntilTick,
        waiting: this.game.awaitingStart,
      })
    }
  }
}

const quiet = (e: GameEvent): e is Exclude<GameEvent, { t: 'reload' | 'zoom' }> =>
  e.t !== 'reload' && e.t !== 'zoom'

/** [R] ATTN_NORM (0.8) over the engine's 1000 u nominal clip distance: how far a step carries. */
const STEP_HEAR_RANGE = 1250

function toNet(e: Exclude<GameEvent, { t: 'reload' | 'zoom' }>): NetEvent {
  if (e.t === 'shot')
    return {
      t: 'shot',
      id: e.id,
      from: e.from,
      ends: e.ends,
      worldHits: e.worldHits,
      silenced: e.silenced,
    }
  return e
}
