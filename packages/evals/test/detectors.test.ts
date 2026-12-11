import { describe, expect, it } from 'vitest'
import { emptyAction } from '../src/client'
import {
  Detectors,
  FIRE_DEAD_DECISIONS,
  fireDeadWindow,
  STUCK_MOVE_DECISIONS,
  STUCK_SWITCH_DECISIONS,
} from '../src/detectors'
import type { Observation } from '../src/obs'

const obs = (o: Partial<Observation['self']> = {}, t: Partial<Observation> = {}): Observation => ({
  v: 4,
  self: {
    pos: [0, 0, 0],
    vel: [0, 0, 0],
    yaw: 0,
    pitch: 0,
    health: 100,
    armor: 0,
    weapon: 'usp',
    ammo: 12,
    reserve: 24,
    reloading: false,
    onGround: true,
    ducked: false,
    alive: true,
    ...o,
  },
  enemies: [],
  mates: [],
  sounds: [],
  terrain: { selfWater: 0, aheadWater: 0, dropF: 0, dropR: 0, dropB: 0, dropL: 0 },
  frozen: false,
  liveTicks: 100,
  ...t,
})

describe('detectors', () => {
  it('flags a slot request that never takes effect (stuck with the knife)', () => {
    const d = new Detectors()
    const a = { ...emptyAction(), slot: 2 as const }
    for (let i = 0; i < STUCK_SWITCH_DECISIONS + 2; i++)
      d.decision(0, i * 5, obs({ weapon: 'knife' }), a)
    expect(d.hits.map((h) => h.kind)).toEqual(['weapon-stuck'])
    const ok = new Detectors()
    for (let i = 0; i < 100; i++) ok.decision(0, i, obs({ weapon: 'usp' }), a)
    expect(ok.hits).toEqual([])
  })

  it('flags movement input with no movement, but not while airborne or frozen', () => {
    const a = { ...emptyAction(), forward: 1 }
    const d = new Detectors()
    for (let i = 0; i < STUCK_MOVE_DECISIONS + 1; i++) d.decision(0, i, obs(), a)
    expect(d.hits.map((h) => h.kind)).toEqual(['action-stuck'])
    const e = new Detectors()
    for (let i = 0; i < 200; i++) e.decision(0, i, obs({ onGround: false }), a)
    for (let i = 0; i < 200; i++) {
      e.decision(1, i, obs(), a)
      e.decision(1, i, obs({}, { frozen: true }), a)
    }
    expect(e.hits).toEqual([])
  })

  it('flags a weapon that cannot fire and a drowning', () => {
    const d = new Detectors()
    for (let i = 0; i < 50; i++) d.decision(0, i, obs(), { ...emptyAction(), fire: i % 2 === 0 })
    d.decision(
      1,
      1,
      obs({}, { terrain: { selfWater: 1, aheadWater: 1, dropF: 0, dropR: 0, dropB: 0, dropL: 0 } }),
      emptyAction(),
    )
    expect(d.hits.map((h) => h.kind).sort()).toEqual(['drowned', 'fire-dead'])
  })

  it('pins the stuck thresholds at literal boundaries (20 and 60 decisions)', () => {
    expect([STUCK_SWITCH_DECISIONS, STUCK_MOVE_DECISIONS]).toEqual([20, 60])
    const sw = { ...emptyAction(), slot: 2 as const }
    const mv = { ...emptyAction(), forward: 1 }
    for (const [n, hit] of [
      [20 - 1, false],
      [20, true],
    ] as const) {
      const d = new Detectors()
      for (let i = 0; i < n; i++) d.decision(0, i, obs({ weapon: 'knife' }), sw)
      expect(d.hits.length).toBe(hit ? 1 : 0)
    }
    for (const [n, hit] of [
      [60 - 1, false],
      [60, true],
    ] as const) {
      const d = new Detectors()
      for (let i = 0; i < n; i++) d.decision(0, i, obs(), mv)
      expect(d.hits.length).toBe(hit ? 1 : 0)
    }
  })

  it('does not call a healthy AWP mid-cooldown fire-dead, but does after its window', () => {
    expect(fireDeadWindow('awp')).toBeGreaterThan(29)
    expect(fireDeadWindow('usp')).toBe(25) // deploy 75 ticks / 5 + 10
    expect(fireDeadWindow('usp')).toBeGreaterThanOrEqual(FIRE_DEAD_DECISIONS)
    const run = (weaponId: string, n: number) => {
      const d = new Detectors()
      for (let i = 0; i < n; i++)
        d.decision(0, i, obs({ weapon: weaponId, ammo: 9 }), {
          ...emptyAction(),
          fire: i % 3 === 0,
        })
      return d.hits.length
    }
    expect(run('awp', 29)).toBe(0)
    expect(run('awp', fireDeadWindow('awp') + 3)).toBe(1)
  })

  it('does not call a usp fire-dead during the reference silencer toggle lock', () => {
    const run = (n: number) => {
      const d = new Detectors()
      d.decision(0, 0, obs({ ammo: 5 }), { ...emptyAction(), scope: true })
      for (let i = 1; i <= n; i++)
        d.decision(0, i, obs({ ammo: 5 }), { ...emptyAction(), fire: i % 2 === 0 })
      return d.hits.length
    }
    expect(run(60)).toBe(0) // 3.0 s lock = 60 decisions
    expect(run(60 + 11 + 30)).toBe(1)
  })

  it('ignores presses made inside the silencer lock when nothing is pressed after it (bc-v2 probe false positive)', () => {
    // The real probe pattern (firewin seed 4, m4a1, 2026-12-10): a scope press attaches the silencer,
    // the policy presses fire five times while the lock is legitimately closed, then never presses
    // again. The lock is ~3.0 s; well after it lapses the gun is live but untouched - no hit allowed.
    const d = new Detectors()
    d.decision(0, 0, obs({ weapon: 'm4a1', ammo: 30 }), { ...emptyAction(), scope: true })
    for (let i = 1; i <= 200; i++)
      d.decision(0, i, obs({ weapon: 'm4a1', ammo: 30 }), {
        ...emptyAction(),
        fire: i >= 10 && i <= 50 && i % 10 === 0, // five presses, all inside the lock
      })
    expect(d.hits.filter((h) => h.kind === 'fire-dead')).toEqual([])
    // Control: the same five presses AFTER the lock (no scope at all) must still trip the detector.
    const d2 = new Detectors()
    for (let i = 0; i <= 200; i++)
      d2.decision(0, i, obs({ weapon: 'm4a1', ammo: 30 }), {
        ...emptyAction(),
        fire: i >= 10 && i <= 50 && i % 10 === 0,
      })
    expect(d2.hits.filter((h) => h.kind === 'fire-dead')).toHaveLength(1)
  })

  it('reports a drowning again in a later life (respawn clears the dedupe)', () => {
    const d = new Detectors()
    const wet = obs(
      {},
      { terrain: { selfWater: 1, aheadWater: 1, dropF: 0, dropR: 0, dropB: 0, dropL: 0 } },
    )
    const dry = obs()
    const pl = (alive: boolean) => ({ ...P, id: 0, alive })
    d.decision(0, 1, wet, emptyAction())
    d.decision(0, 2, dry, emptyAction())
    d.decision(0, 3, wet, emptyAction())
    expect(d.hits.length).toBe(1)
    d.snap({ tick: 4, players: [pl(false)] } as never)
    d.snap({ tick: 5, players: [pl(true)] } as never)
    d.decision(0, 6, dry, emptyAction())
    d.decision(0, 7, wet, emptyAction())
    expect(d.hits.filter((h) => h.kind === 'drowned').length).toBe(2)
  })

  const P = {
    id: 3,
    pos: [0, 0, 0],
    vel: [0, 0, 0],
    yaw: 0,
    pitch: 0,
    health: 100,
    armor: 0,
    ammo: 12,
    reserve: 24,
    weapon: 'usp',
    alive: true,
  }
  const kinds = (p: Record<string, unknown>[], tick = 5) => {
    const d = new Detectors()
    d.snap({ tick, players: p.map((x) => ({ ...P, ...x })) } as never)
    return d.hits.map((h) => h.kind)
  }

  it('isolates each snapshot invariant (field by field, at the boundary)', () => {
    expect(kinds([{}])).toEqual([])
    expect(kinds([{ health: 100.5 }])).toEqual(['out-of-range'])
    expect(kinds([{ health: 101 }])).toEqual(['out-of-range'])
    expect(kinds([{ health: -1 }])).toEqual(['out-of-range'])
    expect(kinds([{ armor: 101 }])).toEqual(['out-of-range'])
    expect(kinds([{ ammo: -1 }])).toEqual(['out-of-range'])
    expect(kinds([{ reserve: -1 }])).toEqual(['out-of-range'])
    expect(kinds([{ weapon: 'knife', ammo: -1, reserve: -1 }])).toEqual([])
    expect(kinds([{ pos: [Number.NaN, 0, 0] }])).toEqual(['bad-number'])
    expect(kinds([{ pos: [8192, 0, 0] }])).toEqual([])
    expect(kinds([{ pos: [8193, 0, 0] }])).toEqual(['out-of-map'])
    expect(kinds([{ pos: [0, -8193, 0] }])).toEqual(['out-of-map'])
    expect(kinds([{ pos: [0, 0, -2049] }])).toEqual(['out-of-map'])
    expect(kinds([{ pos: [0, 0, 4097] }])).toEqual(['out-of-map'])
    expect(kinds([{ vel: [2000, 0, 0] }])).toEqual([])
    expect(kinds([{ vel: [1500, 1500, 0] }])).toEqual(['velocity-spike'])
    expect(kinds([{ vel: [0, 0, -4001] }])).toEqual(['velocity-spike'])
    expect(kinds([{}, {}])).toEqual(['duplicate-id'])
  })

  it('flags a dead body that travels, not one that rests or drifts a little', () => {
    const run = (dx: number) => {
      const d = new Detectors()
      d.snap({ tick: 1, players: [{ ...P, alive: false }] } as never)
      d.snap({ tick: 2, players: [{ ...P, alive: false, pos: [dx, 0, 0] }] } as never)
      return d.hits.map((h) => h.kind)
    }
    expect(run(150)).toEqual([])
    expect(run(151)).toEqual(['dead-moving'])
  })

  it('flags a scoped sniper with no overlay', () => {
    const d = new Detectors()
    d.noteRender(3, 5, { scoped: true, weaponClass: 'sniper', overlayVisible: true })
    expect(d.hits).toEqual([])
    d.noteRender(3, 5, { scoped: true, weaponClass: 'sniper', overlayVisible: false })
    expect(d.hits.map((h) => h.kind)).toEqual(['scope-no-overlay'])
  })
})
