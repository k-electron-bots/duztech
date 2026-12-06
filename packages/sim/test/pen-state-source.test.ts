import { describe, expect, it } from 'vitest'
import { type Body, traceShotMulti } from '../src/damage'
import { AMMO, type Material, type PenSpec } from '../src/penetration'
import type { RayWorld } from '../src/world'

// Row 1.168 (cbase.cpp FireBullets3 loop): flDamageModifier starts 0.5 and only metal (0.2),
// grate (0.4), vent (0.45), tile (0.3), computer (0.45) and wood (0.6) assign it; concrete, dirt
// and the default case keep the last value. A hit on a non-BSP entity (a player) sets
// iPenetrationPower = 42 and flDamageModifier = 0.75, and both persist into later walls.
const awp: PenSpec = { count: 3, ...(AMMO['338mag'] as { power: number; distance: number }) }
const ORG: [number, number, number] = [0, 0, -11] // feet at -64: chest height
const DIR: [number, number, number] = [1, 0, 0]

// Planes across +x: each `{ x, material }` is a thin wall met going +x.
const planes = (ws: { x: number; material: Material }[]): RayWorld => ({
  raycast: () => Number.POSITIVE_INFINITY,
  surface: (o, _d, m) => {
    const w = ws.find((q) => q.x >= o[0])
    if (!w || w.x - o[0] > m) return null
    return { dist: w.x - o[0], material: w.material, inset: 0 }
  },
})
const body = (x: number, id = 2): Body => ({
  id,
  pos: [x, 0, -64],
  ducked: false,
  health: 100,
  armor: 0,
  helmet: false,
  alive: true,
})

describe('FireBullets3 penetration state (row 1.168)', () => {
  it('the wall after a player pass jumps with power 42 (floor(42 x 0.25) = 10, not 11) and uses modifier 0.75, not 0.5', () => {
    const r = traceShotMulti(
      planes([{ x: 300, material: 'concrete' }]),
      // Calf height, not ORG's chest height: a chest ray now crosses the arm AND the chest of
      // the same body (two traces, two pass counts), which would spend the AWP's count 3 before
      // the far body. One bone per body keeps this test on its row-1.168 question.
      [0, 0, -49], // feet at -64: mid-calf (z 15), one legs bone per body
      DIR,
      [body(100), body(400, 3)],
      1,
      8192,
      awp,
    )
    const h2 = r.hits[1]
    expect(h2?.path?.walls[0]?.exitDist).toBe(310)
    expect(h2?.path?.walls[0]?.dmgMod).toBe(0.75)
  })
  it('a concrete wall after a metal wall keeps flDamageModifier 0.2', () => {
    const r = traceShotMulti(
      planes([
        { x: 100, material: 'metal' },
        { x: 200, material: 'concrete' },
      ]),
      ORG,
      DIR,
      [body(400)],
      1,
      8192,
      awp,
    )
    const walls = r.hits[0]?.path?.walls
    expect(walls?.map((w) => w.dmgMod)).toEqual([0.2, 0.2])
  })
  it('the first concrete wall and a dirt wall use the initial 0.5', () => {
    const r = traceShotMulti(
      planes([
        { x: 100, material: 'concrete' },
        { x: 200, material: 'dirt' },
      ]),
      ORG,
      DIR,
      [body(400)],
      1,
      8192,
      awp,
    )
    expect(r.hits[0]?.path?.walls.map((w) => w.dmgMod)).toEqual([0.5, 0.5])
  })
  it('a grate wall sets 0.4 and a later tile wall 0.3', () => {
    const r = traceShotMulti(
      planes([
        { x: 100, material: 'grate' },
        { x: 200, material: 'tile' },
      ]),
      ORG,
      DIR,
      [body(400)],
      1,
      8192,
      awp,
    )
    expect(r.hits[0]?.path?.walls.map((w) => w.dmgMod)).toEqual([0.4, 0.3])
  })
})
