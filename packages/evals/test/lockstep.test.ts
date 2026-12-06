import { loadArena } from '@duztech/sim'
import { simTerrain } from '../src/duztech-adapter'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { startServer } from '../../../apps/server/src/server'
import { type Policy, emptyAction } from '../src/client'
import { runMatch } from '../src/orchestrator'

// Seam: lockstep drives the same real-socket path faster than real time, and is deterministic: the same seeds and
// the same policies give the same end state. Lockstep must change pacing only.

beforeAll(() => {
  process.env.DUZ_TEST_LOCKSTEP = '1'
})

const charger: Policy = (obs, step) => {
  const a = { ...emptyAction(), forward: 1 }
  const e = obs.enemies[0]
  if (e) {
    const err = (-Math.atan2(e.right, e.fwd) * 180) / Math.PI
    a.dyaw = Math.max(-30, Math.min(30, err))
    a.fire = Math.abs(err) < 4
  } else {
    a.dyaw = step % 40 < 20 ? 6 : -6
    a.jump = step % 25 === 0
  }
  return a
}

let port = 18210
let stop: (() => void) | undefined
afterEach(() => stop?.())

async function run(maxTicks: number) {
  const p = port++
  const srv = startServer(p, { lockstep: true })
  stop = srv.stop
  const t0 = Date.now()
  const res = await runMatch({
    url: `ws://localhost:${p}/ws`,
    world: loadArena().world,
    terrain: simTerrain(loadArena()),
    policies: Array.from({ length: 12 }, () => charger),
    rounds: 99,
    meta: {
      game: 'duztech',
      obsVersion: 2,
      tickHz: 100,
      decisionHz: 20,
      cmdsPerMessage: 5,
      latency: 'zero',
      clock: 'test',
      floodGuard: 'off',
      loadout: 'default',
      seed: 1,
      policies: [],
    },
    maxTicks,
    timeoutMs: 100_000,
    lockstep: {
      step: srv.step,
      tick: () => [...srv.rooms.values()][0]?.game.tick ?? 0,
    },
  })
  srv.stop()
  return { res, ms: Date.now() - t0 }
}

describe('lockstep 12-agent match', () => {
  it('runs faster than real time over real sockets with no errors, and is deterministic', async () => {
    const a = await run(3000) // 30 s of game time
    const b = await run(3000)
    for (const ag of a.res.agents) expect(ag.errors).toEqual([])
    expect(a.res.ticks).toBe(3000)
    expect(a.res.endState).toBe(b.res.endState)
    console.log(
      `lockstep: 3000 ticks in ${a.ms} ms (${((3000 * 10) / a.ms).toFixed(1)}x real time)`,
    )
    expect(a.ms).toBeLessThan(30_000)
  }, 90_000)
})
