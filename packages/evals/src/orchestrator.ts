import { SNAP_EVERY } from '@duztech/room'
import type { RayWorld } from '@duztech/sim'
import { AgentClient, type AgentOpts, type Policy } from './client'
import { type MatchAggregate, MatchLogger, type MatchMeta } from './logger'
import type { Terrain } from './obs'

const SNAP_EVERY_TICKS = SNAP_EVERY

export interface MatchOpts {
  url: string
  world: RayWorld
  /** The game's native water and floor traces (obs.ts TERRAIN). */
  terrain: Terrain
  /** One policy per seat, six per team; even seats are T, odd seats CT (alternating keeps the join limit happy). */
  policies: Policy[]
  rounds: number
  /** Stop early after this many wall-clock ms of play and return what happened (rounds may be fewer). */
  playMs?: number
  /** Test-only lockstep: advance the server ourselves, one snapshot interval at a time, and wait for every agent. */
  lockstep?: { step: (n: number) => void; tick: () => number }
  /** Match conditions to log. `policies` names are used for per-policy K/D; seat i plays `meta.policies[i]`. */
  meta: MatchMeta
  /** Lockstep only: stop once the server has run this many ticks. */
  maxTicks?: number
  /** Called with every snapshot any agent receives (host and others), before the logger. */
  onSnapAny?: (
    agent: number,
    snap: Extract<import('@duztech/protocol').ServerMsg, { t: 'snap' }>,
  ) => void
  /** Give up after this many wall-clock ms. */
  timeoutMs: number
}

export interface MatchResult {
  rounds: number
  agents: { id: number; team: 'T' | 'CT'; snaps: number; errors: string[] }[]
  finalScore: { T: number; CT: number }
  /** Exact end state of the last snapshot the host saw: players' pos/health/kills, for determinism checks. */
  endState: string
  ticks: number
  aggregate: MatchAggregate
}

/** Seat 12 agents over real sockets (host creates, the rest join by code) and run until `rounds` rounds have ended. */
export async function runMatch(o: MatchOpts): Promise<MatchResult> {
  const ids = new Map<number, number>() // seat id -> seat index
  const logger = new MatchLogger(o.meta, (id) => o.meta.policies[ids.get(id) ?? -1] ?? 'unknown')
  const mk = (i: number, code?: string): AgentClient => {
    const opts: AgentOpts = {
      url: o.url,
      name: `agent${i}`,
      team: i % 2 === 0 ? 'T' : 'CT',
      policy: o.policies[i] as Policy,
      world: o.world,
      terrain: o.terrain,
      code,
      onObs: (obs, tick) => {
        if (obs.enemies.length) logger.noteContact(tick)
      },
      onSnap: (sn) => {
        o.onSnapAny?.(i, sn)
        logger.snap(sn)
      },
    }
    return new AgentClient(opts)
  }
  const host = mk(0)
  await host.connect()
  await host.welcomed
  host.send({ t: 'bots', max: 6, fill: false })
  const agents = [host]
  for (let i = 1; i < o.policies.length; i++) {
    const a = mk(i, host.code)
    agents.push(a)
    await a.connect()
    await a.welcomed
  }
  for (const [i, a] of agents.entries()) ids.set(a.id, i)
  const t0 = Date.now()
  if (o.lockstep) await new Promise((r) => setTimeout(r, 50)) // let the team picks land before stepping
  try {
    while (host.roundsSeen < o.rounds) {
      if (o.playMs !== undefined && Date.now() - t0 > o.playMs) break
      if (o.lockstep && o.maxTicks !== undefined && o.lockstep.tick() >= o.maxTicks) break
      if (Date.now() - t0 > o.timeoutMs) throw new Error(`timeout after ${host.roundsSeen} rounds`)
      if (o.lockstep) {
        o.lockstep.step(SNAP_EVERY_TICKS)
        const target = Math.floor(o.lockstep.tick() / SNAP_EVERY_TICKS) * SNAP_EVERY_TICKS
        while (!agents.every((a) => a.settled(target))) {
          if (Date.now() - t0 > o.timeoutMs) throw new Error(`lockstep stall at tick ${target}`)
          await new Promise((r) => setImmediate(r))
        }
      } else await new Promise((r) => setTimeout(r, 50))
    }
    const score = host.lastSnap?.score ?? { T: 0, CT: 0 }
    return {
      rounds: host.roundsSeen,
      agents: agents.map((a, i) => ({
        id: a.id,
        team: i % 2 === 0 ? ('T' as const) : ('CT' as const),
        snaps: a.snaps,
        errors: a.errors,
      })),
      finalScore: score,
      endState: JSON.stringify(
        host.lastSnap?.players.map((p) => [p.id, p.pos, p.health, p.kills, p.ammo]) ?? [],
      ),
      ticks: host.lastSnap?.tick ?? 0,
      aggregate: logger.result(),
    }
  } finally {
    for (const a of agents) a.close()
  }
}
