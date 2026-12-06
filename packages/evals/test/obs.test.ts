import { loadArena, type RayWorld } from '@duztech/sim'
import { describe, expect, it } from 'vitest'
import { simTerrain } from '../src/duztech-adapter'
import {
  observe as observeWith,
  rayVisibility,
  type Terrain,
  terrainObs,
  type ViewPlayer,
  type ViewSound,
  type WorldView,
} from '../src/obs'
import { ARENA_CASES } from './terrain-fixture'

// Seam: observe() is the only thing a policy sees. These tests pin what must NOT reach it.

/** A wall on the plane x = 500 spanning all y, z: any ray crossing it is blocked. */
const wallWorld: RayWorld = {
  raycast(o, d, max) {
    if (d[0] === 0) return max
    const t = (500 - o[0]) / d[0]
    return t > 0 && t < max ? t : max
  },
}
/** Dry level ground at z = 0. */
const flatTerrain: Terrain = { waterLevel: () => 0, floorZ: (_x, _y, from) => Math.min(0, from) }
const openWorld: RayWorld = { raycast: (_o, _d, max) => max }
const observe = (world: RayWorld, view: WorldView) =>
  observeWith(rayVisibility(world, view.players), view)

const P = (
  id: number,
  team: 'T' | 'CT',
  pos: [number, number, number],
  o: Partial<ViewPlayer> = {},
): ViewPlayer => ({
  id,
  team,
  alive: true,
  pos,
  vel: [0, 0, 0],
  yaw: 0,
  pitch: 0,
  ducked: false,
  health: 100,
  armor: 100,
  weapon: 'usp',
  ammo: 12,
  reserve: 24,
  reloading: false,
  onGround: true,
  ...o,
})
const V = (players: ViewPlayer[], sounds: ViewSound[] = [], radar: number[] = []): WorldView => ({
  selfId: 1,
  players,
  sounds,
  radar,
  round: { frozen: false, liveTicks: 10 },
  terrain: flatTerrain,
})

describe('sight gating', () => {
  it('lists an enemy in front with a clear ray', () => {
    const o = observe(openWorld, V([P(1, 'T', [0, 0, 0]), P(2, 'CT', [300, 0, 0])]))
    expect(o.enemies).toHaveLength(1)
    expect(o.enemies[0]?.parts).toEqual([true, true, true])
    expect(o.enemies[0]?.dist2d).toBeCloseTo(300)
  })
  it('hides an enemy behind a wall and leaves no trace of him', () => {
    const o = observe(wallWorld, V([P(1, 'T', [0, 0, 0]), P(2, 'CT', [777.25, 31.5, 0])]))
    expect(o.enemies).toHaveLength(0)
    const json = JSON.stringify(o)
    expect(json).not.toContain('777.25')
    expect(json).not.toContain('31.5')
  })
  it('hides an enemy behind the viewer and one outside the vertical frustum', () => {
    const behind = observe(openWorld, V([P(1, 'T', [0, 0, 0]), P(2, 'CT', [-300, 0, 0])]))
    expect(behind.enemies).toHaveLength(0)
    const above = observe(openWorld, V([P(1, 'T', [0, 0, 0]), P(2, 'CT', [100, 0, 400])]))
    expect(above.enemies).toHaveLength(0)
  })
  it('turning toward an enemy reveals him', () => {
    const w = [P(1, 'T', [0, 0, 0], { yaw: 90 }), P(2, 'CT', [300, 0, 0])]
    expect(observe(openWorld, V(w)).enemies).toHaveLength(0)
    w[0] = P(1, 'T', [0, 0, 0], { yaw: 0 })
    expect(observe(openWorld, V(w)).enemies).toHaveLength(1)
  })
  it('never lists a dead enemy; a dead viewer sees nothing', () => {
    expect(
      observe(openWorld, V([P(1, 'T', [0, 0, 0]), P(2, 'CT', [300, 0, 0], { alive: false })]))
        .enemies,
    ).toHaveLength(0)
    const dead = observe(
      openWorld,
      V([P(1, 'T', [0, 0, 0], { alive: false }), P(2, 'CT', [300, 0, 0])]),
    )
    expect(dead.enemies).toHaveLength(0)
    expect(dead.sounds).toHaveLength(0)
  })
  it('teammates: seen when visible, listed by radar when hidden, absent otherwise', () => {
    const w = [P(1, 'T', [0, 0, 0]), P(3, 'T', [700, 0, 0])]
    expect(observe(wallWorld, V(w)).mates).toHaveLength(0)
    const r = observe(wallWorld, V(w, [], [3]))
    expect(r.mates).toHaveLength(1)
    expect(r.mates[0]?.seen).toBe(false)
  })
})

describe('sound gating (judge table)', () => {
  const shot = (id: number, silenced = false): ViewSound => ({
    kind: 'shot',
    sourceId: id,
    weapon: 'm4a1',
    silenced,
  })
  const at = (x: number, sounds: ViewSound[]) =>
    observe(
      wallWorld,
      V([P(1, 'T', [0, 0, 0]), P(2, 'CT', [x, 0, 0]), P(3, 'T', [x, 50, 0])], sounds),
    ).sounds
  it('unsilenced shots are heard map-wide through walls, at the true position', () => {
    const s = at(4000, [shot(2)])
    expect(s).toHaveLength(1)
    expect(s[0]?.dist).toBeCloseTo(4000)
    expect(s[0]?.fwd).toBeCloseTo(4000)
    expect(s[0]?.right).toBeCloseTo(0)
  })
  it('never hears own team', () => {
    expect(at(300, [shot(3)])).toHaveLength(0)
  })
  it('silenced shots reach 500, footsteps 1250, quiet group 1100', () => {
    expect(at(450, [shot(2, true)])).toHaveLength(1)
    expect(at(550, [shot(2, true)])).toHaveLength(0)
    expect(at(1200, [{ kind: 'step', sourceId: 2 }])).toHaveLength(1)
    expect(at(1300, [{ kind: 'step', sourceId: 2 }])).toHaveLength(0)
    expect(at(1050, [{ kind: 'reload', sourceId: 2 }])).toHaveLength(1)
    expect(at(1150, [{ kind: 'reload', sourceId: 2 }])).toHaveLength(0)
  })
})

describe('body points and boundaries', () => {
  it('a ducked mate is sampled at the duck chest height (feet + 18), not the standing one', () => {
    const mk = (ducked: boolean) =>
      observe(openWorld, V([P(1, 'T', [0, 0, 0]), P(3, 'T', [300, 0, 0], { ducked })], [], [3]))
        .mates[0]
    const stand = mk(false)
    const duck = mk(true)
    expect(stand?.up).toBeCloseTo(36 - 53)
    expect(duck?.up).toBeCloseTo(18 - 53)
  })
  it('only the head is clear when a low wall hides the body of a standing enemy', () => {
    const lowWall: RayWorld = {
      raycast(o, d, max) {
        // blocks any ray that crosses x = 150 below z = 45
        const t = (150 - o[0]) / d[0]
        return t > 0 && t < max && o[2] + d[2] * t < 45 ? t : max
      },
    }
    const o = observe(lowWall, V([P(1, 'T', [0, 0, 0]), P(2, 'CT', [300, 0, 0])]))
    expect(o.enemies[0]?.parts).toEqual([true, false, false])
  })
  it('range boundary is inclusive, like the room step range', () => {
    const at = (x: number) =>
      observe(
        openWorld,
        V([P(1, 'T', [0, 0, 0]), P(2, 'CT', [x, 0, 0])], [{ kind: 'step', sourceId: 2 }]),
      ).sounds.length
    expect(at(1250)).toBe(1)
    expect(at(1250.5)).toBe(0)
  })
})

describe('terrain scalars (OBS v3)', () => {
  const me = (o: Partial<ViewPlayer> = {}) => P(1, 'T', [0, 0, 0], o)
  /** Water below z = -100 for x >= 100; floor at 0 for x < 100, -60 for 100 <= x < 300, nothing beyond; a wall at y >= 200. */
  const stub = (calls: { duck: boolean[] } = { duck: [] }): Terrain => ({
    waterLevel: (f, d) => {
      calls.duck.push(d)
      return f[0] >= 100 && f[2] < -100 ? 3 : f[0] >= 100 ? 1 : 0
    },
    floorZ: (x, y, from) => (y >= 200 ? from : x < 100 ? 0 : x < 300 ? -60 : null),
  })

  it('probes 40u along the view yaw, ignores pitch, and normalizes water by 3', () => {
    const t = stub()
    expect(terrainObs(t, me())).toEqual({
      selfWater: 0,
      aheadWater: 0,
      dropF: 0,
      dropR: 0,
      dropB: 0,
      dropL: 0,
    })
    const near = terrainObs(t, me({ pos: [70, 0, 0] }))
    expect(near.aheadWater).toBeCloseTo(1 / 3) // probe at x = 110: water level 1
    expect(near.dropF).toBeCloseTo(0.6)
    const pitched = terrainObs(t, me({ pos: [70, 0, 0], pitch: 80 }))
    expect(pitched).toEqual(near)
    const sideways = terrainObs(t, me({ pos: [70, 0, 0], yaw: 90 }))
    expect(sideways.aheadWater).toBe(0)
    expect(sideways.dropF).toBe(0)
    expect(sideways.dropR).toBeCloseTo(0.6) // facing +y: right is +x, probe at x = 110 is 60 lower
  })

  it('rotates the four drop probes with the view yaw: F +0, R -90, B +180, L +90', () => {
    // Floor 0 inside 30u of the origin; beyond it east falls 50, north 30, west 20, south 10.
    const t: Terrain = {
      waterLevel: () => 0,
      floorZ: (x, y) => (x >= 30 ? -50 : y >= 30 ? -30 : x <= -30 ? -20 : y <= -30 ? -10 : 0),
    }
    const d = (yaw: number) => {
      const o = terrainObs(t, me({ yaw }))
      return [o.dropF, o.dropR, o.dropB, o.dropL].map((v) => Math.round(v * 10) / 10)
    }
    expect(d(0)).toEqual([0.5, 0.1, 0.2, 0.3]) // F east, R south, B west, L north
    expect(d(90)).toEqual([0.3, 0.5, 0.1, 0.2])
    expect(d(180)).toEqual([0.2, 0.3, 0.5, 0.1])
    expect(d(270)).toEqual([0.1, 0.2, 0.3, 0.5])
    expect(terrainObs(t, me({ yaw: 0, pitch: 80 }))).toEqual(terrainObs(t, me({ yaw: 0 })))
  })

  it('saturates a void at 1, reads a wall as a small rise, and passes the duck state', () => {
    const calls = { duck: [] as boolean[] }
    const t = stub(calls)
    expect(terrainObs(t, me({ pos: [280, 0, -60] })).dropF).toBe(1) // probe at x = 320: no floor
    expect(terrainObs(t, me({ pos: [0, 170, 0], yaw: 90 })).dropF).toBeCloseTo(-0.18)
    terrainObs(t, me({ ducked: true }))
    expect(calls.duck.at(-1)).toBe(true)
    expect(terrainObs(t, me({ pos: [0, 0, 0] })).selfWater).toBe(0)
    expect(terrainObs(t, me({ pos: [100, 0, -150] })).selfWater).toBe(1)
  })

  it('observe() carries the scalars', () => {
    const o = observe(openWorld, V([P(1, 'T', [70, 0, 0])]))
    expect(Object.keys(o.terrain).sort()).toEqual([
      'aheadWater',
      'dropB',
      'dropF',
      'dropL',
      'dropR',
      'selfWater',
    ])
  })

  describe('native sim terrain on the arena (fixture for the reference adapter)', () => {
    const t = simTerrain(loadArena())
    for (const c of ARENA_CASES) {
      it(c.name, () => {
        const got = terrainObs(t, me({ pos: c.feet, yaw: c.yaw, ducked: c.ducked ?? false }))
        expect(got.selfWater).toBeCloseTo(c.expect.selfWater)
        expect(got.aheadWater).toBeCloseTo(c.expect.aheadWater)
        expect(got.dropF).toBeCloseTo(c.expect.dropF)
        expect(got.dropR).toBeCloseTo(c.expect.dropR)
        expect(got.dropB).toBeCloseTo(c.expect.dropB)
        expect(got.dropL).toBeCloseTo(c.expect.dropL)
      })
    }
  })
})
