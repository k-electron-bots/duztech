/**
 * Per-match aggregate logger. Feed it every agent's snapshots (events are addressed per seat, so one seat alone
 * misses some; duplicates are dropped by key). It keeps only what the frozen metrics need, so a match is a few KB.
 * Definitions:
 *  - shots to kill: shots the killer fired since their previous kill (or the round start) up to this kill.
 *  - first contact: first tick of a round at which any agent's observation lists an enemy, or any hit lands.
 *  - round length: live ticks from the end of freeze to the round-end event.
 *  - speed: per agent per round, mean horizontal speed over snapshots where the agent was alive and live.
 */
import type { NetEvent, ServerMsg } from '@duztech/protocol'
import type { CellSample, KillSample, RoundSample } from './stats'

type Snap = Extract<ServerMsg, { t: 'snap' }>

/** Conditions that must be identical across the two games for a comparison to mean anything. Logged on every match. */
export interface MatchMeta {
  game: 'duztech' | 'reference'
  obsVersion: number
  tickHz: number
  decisionHz: number
  cmdsPerMessage: number
  /** The parity baseline is zero latency: virtual clock on the replica, loopback on the reference. */
  latency: 'zero'
  clock: string
  floodGuard: 'off' | 'on'
  loadout: string
  seed: number
  /** Label rule the policies were trained with, when any (copied from the weights file). */
  labelRule?: string
  policies: string[]
}

export interface MatchAggregate extends CellSample {
  meta: MatchMeta
  ticks: number
  /** Live ticks of a round still running when the match stopped (0 when none). Not a round sample: the replica has no round timer, so a round only ends when a team is eliminated. */
  openRoundTicks: number
}

export class MatchLogger {
  private seen = new Map<string, number>() // event key -> tick
  private rounds: RoundSample[] = []
  private kills: KillSample[] = []
  private policies: Record<string, { kills: number; deaths: number; selfDeaths: number }> = {}
  private speeds: number[] = []
  private liveStart: number | null = null
  private contact: number | null = null
  private shots = new Map<number, number>()
  private lastHit = new Map<string, string>() // `${killer}>${victim}` -> hitgroup
  private speedSum = new Map<number, { sum: number; n: number }>()
  private lastTick = 0
  private lastLiveTick = -1

  constructor(
    private meta: MatchMeta,
    /** Seat id -> policy name. */
    private policyOf: (id: number) => string,
  ) {}

  /** Call when any agent's observation lists an enemy. */
  noteContact(tick: number): void {
    if (this.liveStart !== null && this.contact === null) this.contact = tick - this.liveStart
  }

  snap(s: Snap): void {
    this.lastTick = Math.max(this.lastTick, s.tick)
    const live = !s.waiting && s.tick >= s.freezeUntil && s.roundWinner === null
    if (live && this.liveStart === null) {
      this.liveStart = s.tick
      this.contact = null
      this.shots.clear()
      this.lastHit.clear()
      this.speedSum.clear()
    }
    if (live && s.tick !== this.lastLiveTick) {
      this.lastLiveTick = s.tick
      for (const p of s.players) {
        if (!p.alive) continue
        const a = this.speedSum.get(p.id) ?? { sum: 0, n: 0 }
        a.sum += Math.hypot(p.vel[0], p.vel[1])
        a.n++
        this.speedSum.set(p.id, a)
      }
    }
    for (const e of s.events) {
      const key = `${s.tick}:${JSON.stringify(e)}`
      // The same event reaches several seats in different snapshots at the same tick; count it once.
      if (this.seen.has(key)) continue
      this.seen.set(key, s.tick)
      this.event(e, s)
    }
    // Duplicates only arrive for the same tick, so keys older than a second can go without any chance of a re-count.
    if (this.seen.size > 20000)
      for (const [k, t] of this.seen) if (t < s.tick - 100) this.seen.delete(k)
  }

  private event(e: NetEvent, s: Snap): void {
    switch (e.t) {
      case 'shot':
        this.shots.set(e.id, (this.shots.get(e.id) ?? 0) + 1)
        return
      case 'hit':
        if (this.liveStart !== null && this.contact === null) this.contact = s.tick - this.liveStart
        if (e.killed) this.lastHit.set(`${e.id}>${e.target}`, e.group)
        return
      case 'kill': {
        const killer = s.players.find((p) => p.id === e.killer)
        const victim = s.players.find((p) => p.id === e.victim)
        const k = this.policyOf(e.killer)
        const v = this.policyOf(e.victim)
        const pk = this.score(k)
        const pv = this.score(v)
        if (e.killer !== e.victim) pk.kills++
        else pv.selfDeaths++ // fall, water or world damage: counted as a death, never as a kill
        pv.deaths++
        if (killer && victim && e.killer !== e.victim) {
          this.kills.push({
            dist2d: Math.hypot(killer.pos[0] - victim.pos[0], killer.pos[1] - victim.pos[1]),
            shotsToKill: Math.max(1, this.shots.get(e.killer) ?? 1),
            hitgroup:
              this.lastHit.get(`${e.killer}>${e.victim}`) ?? (e.headshot ? 'head' : 'unknown'),
          })
        }
        this.shots.set(e.killer, 0)
        return
      }
      case 'roundEnd':
        if (this.liveStart !== null) {
          this.rounds.push({
            winner: e.winner,
            lengthTicks: s.tick - this.liveStart,
            firstContactTicks: this.contact,
          })
          for (const a of this.speedSum.values()) if (a.n) this.speeds.push(a.sum / a.n)
        }
        this.liveStart = null
        return
      default:
    }
  }

  private score(name: string): { kills: number; deaths: number; selfDeaths: number } {
    let p = this.policies[name]
    if (!p) {
      p = { kills: 0, deaths: 0, selfDeaths: 0 }
      this.policies[name] = p
    }
    return p
  }

  result(): MatchAggregate {
    return {
      meta: this.meta,
      ticks: this.lastTick,
      openRoundTicks: this.liveStart === null ? 0 : this.lastTick - this.liveStart,
      rounds: this.rounds,
      kills: this.kills,
      policies: this.policies,
      speeds: this.speeds,
    }
  }
}
