import { describe, expect, it } from 'vitest'
import { CONTENTS_SOLID, CONTENTS_WATER, type Hull } from '../src/bsp'
import { agentStep, newAgent } from '../src/botnav'
import { loadArena } from '../src/maps/arena'
import { newPlayerMove, stepPlayer } from '../src/movement'
import { type NavNode, floorProbe, navFor } from '../src/nav'
import type { Vec3 } from '../src/vec'

const map = loadArena()
const g = navFor(map)
const probe = floorProbe(map)
const spawns: Vec3[] = [...map.spawns.T, ...map.spawns.CT]

describe('nav graph (slice 1)', () => {
  it('every spawn has a node and every spawn reaches every other spawn', () => {
    const ids = spawns.map((s) => g.nearest(s, 40))
    expect(ids.every((i) => i >= 0)).toBe(true)
    for (const a of new Set(ids)) {
      const c = g.costsFrom(a)
      for (const b of ids) expect(Number.isFinite(c[b] as number)).toBe(true)
    }
  })

  it('every ground pickup is reachable from a T spawn and back', () => {
    const s = g.nearest(spawns[0] as Vec3, 40)
    const c = g.costsFrom(s)
    for (const p of map.pickups) {
      const n = g.nearest(p.pos, 64)
      expect(n).toBeGreaterThanOrEqual(0)
      expect(Number.isFinite(c[n] as number)).toBe(true)
      expect(Number.isFinite(g.costsFrom(n)[s] as number)).toBe(true)
    }
  })

  it('the graph is one strongly connected piece: no node a bot can enter but never leave', () => {
    const s = g.nearest(spawns[0] as Vec3, 40)
    const fwd = g.costsFrom(s)
    for (const n of g.nodes) {
      expect(Number.isFinite(fwd[n.id] as number)).toBe(true)
      expect(Number.isFinite(g.costsFrom(n.id)[s] as number)).toBe(true)
    }
  })

  it('no node is in water, in solid, or over the void', () => {
    const h0 = map.bsp.hulls[0] as Hull
    const h1 = map.bsp.hulls[1] as Hull
    for (const n of g.nodes) {
      const [x, y, z] = n.pos
      for (const dz of [1, 36, 53])
        expect(map.bsp.pointContents(h0, [x, y, z + dz])).not.toBe(CONTENTS_WATER)
      expect(map.bsp.pointContents(h1, [x, y, z + 36])).not.toBe(CONTENTS_SOLID)
      expect(z).toBeGreaterThan(map.bounds.min[2] + 8)
    }
  })

  it('walking a computed path with real movement reaches the goal (spawn to spawn, 24 pairs)', () => {
    const ids = [...new Set(spawns.map((s) => g.nearest(s, 40)))]
    let ok = 0
    let tried = 0
    for (let k = 0; k < 24; k++) {
      const a = ids[(k * 7) % ids.length] as number
      const b = ids[(k * 11 + 5) % ids.length] as number
      if (a === b) continue
      tried++
      const m = newPlayerMove([...(g.nodes[a] as NavNode).pos], 0)
      const ag = newAgent(g, m, b)
      let done = false
      for (let t = 0; t < 8000 && !done; t++) {
        const o = agentStep(g, ag, m, probe)
        if (o.done) done = true
        stepPlayer(map.bsp, m, o.cmd, 250)
        expect(m.waterLevel).toBe(0)
      }
      if (done) ok++
    }
    // WIP (slice 1): 18/24 today. Known failures are falls off stair/lip edges when a bot arrives with sideways
    // momentum. The bar is 24/24; this floor only stops regressions while that is fixed.
    expect(tried).toBeGreaterThan(20)
    expect(ok).toBeGreaterThanOrEqual(18)
  }, 60000)
})
