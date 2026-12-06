import { loadArena } from '@duztech/sim'
import { simTerrain } from '../src/duztech-adapter'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startServer } from '../../../apps/server/src/server'
import { type Action, type Policy, emptyAction } from '../src/client'
import { runMatch } from '../src/orchestrator'

// Seam: 12 headless agents on the REAL websocket path, human slots, no bots, through the shared contract.
// Pass bar: every agent seated 6v6, no protocol errors (the flood guard drops silently, so also check snaps keep
// flowing). Round completion is not asserted here: a real-time round can take up to 300 s, so
// round end is covered by the lockstep test.

let srv: ReturnType<typeof startServer>
const PORT = 18190
beforeAll(() => {
  srv = startServer(PORT)
})
afterAll(() => srv.stop())

/** Scripted charger: turn to the nearest visible enemy and shoot, else sweep and push forward. */
let seen = 0
let fired = 0
const charger: Policy = (obs, step) => {
  const a: Action = { ...emptyAction(), forward: 1 }
  const e = obs.enemies[0]
  if (e) {
    const err = (-Math.atan2(e.right, e.fwd) * 180) / Math.PI
    a.dyaw = Math.max(-30, Math.min(30, err))
    a.fire = Math.abs(err) < 4
    seen++
    if (a.fire) fired++
  } else {
    a.dyaw = step % 40 < 20 ? 6 : -6
    a.jump = step % 25 === 0
  }
  return a
}

describe('headless 12-agent match over the real protocol', () => {
  it('seats 6v6 human slots and plays 15 s of live rounds with no protocol errors', async () => {
    const world = loadArena().world
    const res = await runMatch({
      url: `ws://localhost:${PORT}/ws`,
      world,
      terrain: simTerrain(loadArena()),
      policies: Array.from({ length: 12 }, () => charger),
      rounds: 1,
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
      playMs: 15_000,
      timeoutMs: 100_000,
    })
    expect(res.agents).toHaveLength(12)
    expect(res.agents.filter((a) => a.team === 'T')).toHaveLength(6)
    for (const a of res.agents) {
      expect(a.errors).toEqual([])
      expect(a.snaps).toBeGreaterThan(100)
    }
    expect(seen).toBeGreaterThan(0)
    expect(fired).toBeGreaterThan(0)
    const room = [...srv.rooms.values()][0]
    expect(room?.humans).toBe(12)
  }, 120_000)
})
