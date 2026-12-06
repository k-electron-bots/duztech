import { AgentClient, type AgentOpts, type Policy } from './client'
import type { RayWorld } from '@duztech/sim'

export interface MatchOpts {
  url: string
  world: RayWorld
  /** One policy per seat, six per team; even seats are T, odd seats CT (alternating keeps the join limit happy). */
  policies: Policy[]
  rounds: number
  /** Stop early after this many wall-clock ms of play and return what happened (rounds may be fewer). */
  playMs?: number
  /** Give up after this many wall-clock ms. */
  timeoutMs: number
}

export interface MatchResult {
  rounds: number
  agents: { id: number; team: 'T' | 'CT'; snaps: number; errors: string[] }[]
  finalScore: { T: number; CT: number }
}

/** Seat 12 agents over real sockets (host creates, the rest join by code) and run until `rounds` rounds have ended. */
export async function runMatch(o: MatchOpts): Promise<MatchResult> {
  const mk = (i: number, code?: string): AgentClient => {
    const opts: AgentOpts = {
      url: o.url,
      name: `agent${i}`,
      team: i % 2 === 0 ? 'T' : 'CT',
      policy: o.policies[i] as Policy,
      world: o.world,
      code,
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
  const t0 = Date.now()
  try {
    while (host.roundsSeen < o.rounds) {
      if (o.playMs !== undefined && Date.now() - t0 > o.playMs) break
      if (Date.now() - t0 > o.timeoutMs) throw new Error(`timeout after ${host.roundsSeen} rounds`)
      await new Promise((r) => setTimeout(r, 50))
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
    }
  } finally {
    for (const a of agents) a.close()
  }
}
