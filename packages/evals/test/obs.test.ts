import type { RayWorld } from '@duztech/sim'
import { describe, expect, it } from 'vitest'
import {
  type ViewPlayer,
  type ViewSound,
  type WorldView,
  observe as observeWith,
  rayVisibility,
} from '../src/obs'

// Seam: observe() is the only thing a policy sees. These tests pin what must NOT reach it.

/** A wall on the plane x = 500 spanning all y, z: any ray crossing it is blocked. */
const wallWorld: RayWorld = {
  raycast(o, d, max) {
    if (d[0] === 0) return max
    const t = (500 - o[0]) / d[0]
    return t > 0 && t < max ? t : max
  },
}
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
  msSinceFired: Number.POSITIVE_INFINITY,
  ...o,
})
const V = (players: ViewPlayer[], sounds: ViewSound[] = [], radar: number[] = []): WorldView => ({
  selfId: 1,
  players,
  sounds,
  radar,
  round: { frozen: false, liveTicks: 10 },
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
