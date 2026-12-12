import { once } from 'node:events'
import { loadArena } from '@duztech/sim'
import { expect, it, vi } from 'vitest'
import { startServer } from '../../../apps/server/src/server'
import { AgentClient, emptyAction } from '../src/client'
import { simTerrain } from '../src/duztech-adapter'

it('the real WebSocket eval client references post-step snapshot coordinates', async () => {
  vi.stubEnv('DUZ_TEST_LOCKSTEP', '1')
  const server = startServer(0, { lockstep: true })
  const agents: AgentClient[] = []
  try {
    await once(server.http, 'listening')
    const address = server.http.address()
    if (!address || typeof address === 'string') throw new Error('missing test address')
    const map = loadArena()
    const opts = {
      url: `ws://127.0.0.1:${address.port}/ws`,
      world: map.world,
      terrain: simTerrain(map),
    }
    let fire = false
    const a = new AgentClient({
      ...opts,
      name: 'A',
      team: 'T',
      policy: () => ({ ...emptyAction(), fire }),
    })
    agents.push(a)
    await a.connect()
    await a.welcomed
    const b = new AgentClient({
      ...opts,
      name: 'B',
      team: 'CT',
      code: a.code,
      policy: () => ({ ...emptyAction(), side: -1 }),
    })
    agents.push(b)
    await b.connect()
    await b.welcomed
    const room = server.rooms.get(a.code)
    if (!room) throw new Error('missing room')
    room.setTeamMax(1)
    room.setFillBots(false)
    await vi.waitFor(() => expect(room.game.players.size).toBe(2), { interval: 1 })
    const g = room.game
    const shooter = g.players.get(a.id)
    const target = g.players.get(b.id)
    if (!shooter || !target) throw new Error('missing seats')
    const step = async () => {
      server.step(5)
      await vi.waitFor(() => expect(agents.every((agent) => agent.settled(g.tick))).toBe(true), {
        interval: 1,
      })
    }
    for (let i = 0; i < 135 && g.phase !== 'live'; i++) await step()
    expect(g.phase).toBe('live')
    shooter.move.pos = [-2499.99, -987.99, -63.96875]
    target.move.pos = [-1929.99, -1080, -63.96875]
    target.move.vel = [0, 0, 0]
    target.move.onGround = true
    await step()
    const prior = [...target.move.pos]
    fire = true
    await step()
    const snap = a.lastSnap
    const shown = snap?.players.find((p) => p.id === b.id)?.pos
    expect(snap?.tick).toBe(g.tick)
    expect(shown).toEqual(target.move.pos)
    expect(shown).not.toEqual(prior)
    expect(a.lastDecisionSnapTick).toBe(g.tick)
    const sim = g as unknown as {
      bodies(tick: number, fromSnapshot?: boolean): { id: number; pos: number[] }[]
    }
    const bodies = sim.bodies
    const seen: { tick: number; corrected?: boolean; pos?: number[] }[] = []
    sim.bodies = function (tick, fromSnapshot) {
      const result = bodies.call(this, tick, fromSnapshot)
      seen.push({ tick, corrected: fromSnapshot, pos: result.find((p) => p.id === b.id)?.pos })
      return result
    }
    const gun = shooter.guns[shooter.slot]
    if (!gun) throw new Error('shooter has no weapon')
    const clip = gun.ammo
    server.step(1)
    sim.bodies = bodies
    expect(gun.ammo).toBe(clip - 1)
    expect(seen).toEqual([{ tick: snap?.tick, corrected: true, pos: shown }])
  } finally {
    for (const agent of agents) agent.close()
    server.stop()
    vi.unstubAllEnvs()
  }
}, 15000)
