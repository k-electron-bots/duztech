import { loadArena } from '@duztech/sim'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { startServer } from '../../../apps/server/src/server'
import { simTerrain } from '../src/duztech-adapter'
import type { MatchMeta } from '../src/logger'
import type { Observation } from '../src/obs'
import { runMatch } from '../src/orchestrator'
import { AIM_CASES } from './terrain-fixture'
import {
  agentSeed,
  decode,
  FEATURES,
  features,
  forward,
  mlpPolicy,
  OUTPUTS,
  randomWeights,
  rng,
  type Weights,
} from '../src/policy'

const obs = (o: Partial<Observation> = {}): Observation => ({
  v: 4,
  self: {
    pos: [100, 200, 0],
    vel: [250, 0, 0],
    yaw: 0,
    pitch: 0,
    health: 100,
    armor: 100,
    weapon: 'usp',
    ammo: 12,
    reserve: 24,
    reloading: false,
    onGround: true,
    ducked: false,
    alive: true,
  },
  enemies: [],
  mates: [],
  sounds: [],
  terrain: { selfWater: 0, aheadWater: 0, dropF: 0, dropR: 0, dropB: 0, dropL: 0 },
  frozen: false,
  liveTicks: 5,
  ...o,
})

describe('mlp policy', () => {
  it('forward pass matches a hand-computed tiny net', () => {
    const w: Weights = {
      version: 1,
      obsVersion: 4,
      layers: [
        {
          w: [
            [1, 2],
            [-1, 0],
          ],
          b: [0.5, 0],
          act: 'relu',
        },
        { w: [[1, 1]], b: [0], act: 'none' },
      ],
    }
    // hidden = relu([1*1+2*2+0.5, -1]) = [5.5, 0]; out = 5.5
    expect(forward(w, [1, 2])).toEqual([5.5])
  })
  it('refuses weights from another observation contract (v2-shaped weights throw)', () => {
    const ok = randomWeights(1)
    expect(() => mlpPolicy(ok, 1)).not.toThrow()
    expect(() => mlpPolicy({ ...ok, obsVersion: 2 }, 1)).toThrow(/OBS_VERSION 2/)
    const narrow = {
      ...ok,
      layers: ok.layers.map((l, i) => (i === 0 ? { ...l, w: l.w.map((r) => r.slice(0, 51)) } : l)),
    }
    expect(() => mlpPolicy(narrow, 1)).toThrow(/51 wide/)
  })
  it('features have a fixed length with and without enemies, and carry no hidden-player data', () => {
    expect(features(obs())).toHaveLength(FEATURES)
    expect(FEATURES).toBe(56)
    expect(
      features(
        obs({
          terrain: {
            selfWater: 1,
            aheadWater: 1 / 3,
            dropF: -0.5,
            dropR: 0.25,
            dropB: 0.5,
            dropL: 1,
          },
        }),
      ).slice(-8, -2),
    ).toEqual([1, 1 / 3, -0.5, 0.25, 0.5, 1])
    const e = {
      fwd: 400,
      right: 0,
      up: 0,
      dist2d: 400,
      parts: [true, true, false] as [boolean, boolean, boolean],
      vel: [0, 0, 0] as [number, number, number],
      relYaw: 0,
      weapon: 'usp',
      ducked: false,
    }
    const f = features(obs({ enemies: [e, e, e] }))
    expect(f).toHaveLength(FEATURES)
    expect(f[12]).toBe(1)
  })
  it('same weights and seed give identical actions; a different seed differs; sizes are small', () => {
    const w = randomWeights(7)
    const run = (seed: number) => {
      const p = mlpPolicy(w, seed)
      return Array.from({ length: 50 }, (_, i) => JSON.stringify(p(obs(), i)))
    }
    expect(run(1)).toEqual(run(1))
    expect(run(1)).not.toEqual(run(2))
    expect(JSON.stringify(w).length).toBeLessThan(60_000)
  })
  it('decode bounds the continuous outputs and picks only slot values the protocol has for the default loadout (0 keep, 2 pistol, 3 knife)', () => {
    const a = decode(Array(OUTPUTS).fill(50), rng(1))
    expect(a.forward).toBe(1)
    expect(Math.abs(a.dyaw)).toBeLessThanOrEqual(30)
    expect([0, 2, 3]).toContain(a.slot)
    expect(decode([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 5, 0], rng(1)).slot).toBe(2)
    expect(decode([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 5], rng(1)).slot).toBe(3)
  })
  it('temperature: T=1 is byte-compatible with the legacy decode; lower T sharpens, higher T flattens (spec 012)', () => {
    const out = Array(OUTPUTS).fill(0)
    // Legacy call and explicit T=1 consume the rng identically and produce identical actions.
    expect(JSON.stringify(decode(out, rng(5)))).toBe(JSON.stringify(decode(out, rng(5), 1)))
    // Sharpness: at T=0.25 a +1 logit fires with p > 0.98 (always over a long draw), at T=8 p ~ 0.53.
    const fireRate = (logit: number, T: number) => {
      const o = Array(OUTPUTS).fill(-9)
      o[4] = logit
      let n = 0
      const r = rng(9)
      for (let i = 0; i < 2000; i++) if (decode(o, r, T).fire) n++
      return n / 2000
    }
    expect(fireRate(1, 0.25)).toBeGreaterThan(0.95)
    expect(fireRate(1, 1)).toBeGreaterThan(0.7)
    expect(fireRate(1, 1)).toBeLessThan(0.78)
    expect(fireRate(1, 8)).toBeGreaterThan(0.45)
    expect(fireRate(1, 8)).toBeLessThan(0.6)
    // Draw order stays five fixed draws per decision at any temperature: the slot argmax is unaffected.
    expect(decode(Array(OUTPUTS).fill(50), rng(1), 2).slot).toBe(
      decode(Array(OUTPUTS).fill(50), rng(1)).slot,
    )
  })
  it('OBS_VERSION 4: aimYaw/aimPitch append after the terrain block and match the shared fixture vectors', () => {
    for (const c of AIM_CASES) {
      const e = {
        fwd: c.fwd,
        right: c.right,
        up: c.up,
        dist2d: Math.hypot(c.fwd, c.right),
        parts: [true, true, true] as [boolean, boolean, boolean],
        vel: [0, 0, 0] as [number, number, number],
        relYaw: 0,
        weapon: 'usp',
        ducked: false,
      }
      const f = features(obs({ enemies: [e] }))
      expect(f).toHaveLength(FEATURES)
      expect(f[FEATURES - 2]).toBeCloseTo(c.expect[0], 12)
      expect(f[FEATURES - 1]).toBeCloseTo(c.expect[1], 12)
    }
    const none = features(obs())
    expect([none[FEATURES - 2], none[FEATURES - 1]]).toEqual([0, 0])
  })
  it('agent seeds are stable and distinct', () => {
    expect(agentSeed(1, 2, 3)).toBe(agentSeed(1, 2, 3))
    expect(new Set(Array.from({ length: 12 }, (_, i) => agentSeed(1, 0, i))).size).toBe(12)
  })
})

describe('end to end: mlp agents, lockstep, logged aggregate', () => {
  beforeAll(() => {
    process.env.DUZ_TEST_LOCKSTEP = '1'
  })
  let stop: (() => void) | undefined
  afterEach(() => stop?.())
  it('12 MLP agents play 4000 ticks and produce a small aggregate with the zero-latency metadata', async () => {
    const srv = startServer(18230, { lockstep: true })
    stop = srv.stop
    const w = randomWeights(3)
    const meta: MatchMeta = {
      game: 'duztech',
      obsVersion: 4,
      tickHz: 100,
      decisionHz: 20,
      cmdsPerMessage: 5,
      latency: 'zero',
      clock: 'virtual 10 ms/tick',
      floodGuard: 'off',
      loadout: 'default',
      seed: 1,
      policies: Array.from({ length: 12 }, (_, i) => (i % 2 ? 'mlp-b' : 'mlp-a')),
    }
    const res = await runMatch({
      url: 'ws://localhost:18230/ws',
      world: loadArena().world,
      terrain: simTerrain(loadArena()),
      policies: Array.from({ length: 12 }, (_, i) => mlpPolicy(w, agentSeed(1, 0, i))),
      rounds: 99,
      maxTicks: 4000,
      timeoutMs: 100_000,
      meta,
      lockstep: { step: srv.step, tick: () => [...srv.rooms.values()][0]?.game.tick ?? 0 },
    })
    for (const a of res.agents) expect(a.errors).toEqual([])
    expect(res.aggregate.meta.latency).toBe('zero')
    expect(res.aggregate.ticks).toBeGreaterThanOrEqual(3995)
    expect(JSON.stringify(res.aggregate).length).toBeLessThan(10_000)
  }, 90_000)
})
