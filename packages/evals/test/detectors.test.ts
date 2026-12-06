import { describe, expect, it } from 'vitest'
import { emptyAction } from '../src/client'
import { Detectors, STUCK_MOVE_DECISIONS, STUCK_SWITCH_DECISIONS } from '../src/detectors'
import type { Observation } from '../src/obs'

const obs = (o: Partial<Observation['self']> = {}, t: Partial<Observation> = {}): Observation => ({
  v: 2,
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
  terrain: { selfWater: 0, aheadWater: 0, aheadDrop: 0 },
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
    for (let i = 0; i < 200; i++)
      e.decision(1, i, obs(), a), e.decision(1, i, obs({}, { frozen: true }), a)
    expect(e.hits).toEqual([])
  })

  it('flags a weapon that cannot fire and a drowning', () => {
    const d = new Detectors()
    for (let i = 0; i < 50; i++) d.decision(0, i, obs(), { ...emptyAction(), fire: i % 2 === 0 })
    d.decision(
      1,
      1,
      obs({}, { terrain: { selfWater: 1, aheadWater: 1, aheadDrop: 0 } }),
      emptyAction(),
    )
    expect(d.hits.map((h) => h.kind).sort()).toEqual(['drowned', 'fire-dead'])
  })

  it('flags impossible snapshot values and a scoped sniper with no overlay', () => {
    const d = new Detectors()
    const p = {
      id: 3,
      pos: [0, 0, 0],
      vel: [0, 0, 0],
      yaw: 0,
      pitch: 0,
      health: 140,
      armor: 0,
      ammo: -1,
      reserve: 0,
      alive: true,
    }
    const q = { ...p, id: 4, pos: [Number.NaN, 0, 0] }
    d.snap({ tick: 5, players: [p, q] } as never)
    d.noteRender(3, 5, { scoped: true, weaponClass: 'sniper', overlayVisible: false })
    expect(d.hits.map((h) => h.kind).sort()).toEqual([
      'bad-number',
      'out-of-range',
      'out-of-range',
      'scope-no-overlay',
    ])
  })
})
