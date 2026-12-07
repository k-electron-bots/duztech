import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { loadArena } from '../src/maps/arena'
import { navFor } from '../src/nav'
import {
  insideNavFootprint,
  NAV_FOOTPRINT_XY,
  navFootprint,
  oracleNavComponents,
  parseOracleNav,
} from '../src/oraclenav'

// Row 1.228/1.237 family (judge-ruled data parity): the sim's generated nav graph is valid only
// where the oracle's own .nav has area footprints. The .nav is the committed fixture; every number
// here is derived from it by code (src/oraclenav.ts), no hand-set inset. Red-first: this file fails
// against the pre-fix graph (lip, rim and terrace nodes outside every area box) and passes once the
// generator filters by the footprint.
const NAV_URL = new URL('./fixtures/oracle/nav-hiding-spots/aim_duztec.nav', import.meta.url)
const areas = parseOracleNav(readFileSync(NAV_URL))
const g = navFor(loadArena())

// Walk-off and fall origins named by the sims lane and the boundary probe (tools/map/boundary_probe.py,
// docs/plateau-lip-oracle.md). The footprint filter must remove every node near a named point that is
// itself outside the .nav footprint; a point inside the footprint (( -2657, 37 ), 14.8 u from area 16's
// box) is the oracle's own coverage and stays.
const NAMED_POINTS: [number, number][] = [
  [-891, -243], // east lip, judge pin, sims 2011
  [-881, -63], // east, 2017/1001
  [-913, -61], // east, 2012/1000
  [-891, -103], // east, 2011/1001
  [-2852, -45], // west, a bot fell here (docs/evals/bug-ledger L4)
  [-2700, -44], // west, 2008/1002
  [-2657, 37], // west, 2008/1103 — inside the footprint, see above
  [-2517, -1040], // south rim, 2011/1101
  [-2040, -1036], // south rim, 2008/1004
]

describe('oracle nav footprint (row 1.228)', () => {
  it('parses the committed .nav exactly: 131 areas, md5 pinned', () => {
    const md5 = createHash('md5').update(readFileSync(NAV_URL)).digest('hex')
    expect(md5).toBe('5d6f3432565b025fc53b5d118be31708')
    expect(areas.length).toBe(131)
  })

  it('component membership is unchanged: two weak components of 64 and 67 areas', () => {
    const { sizes } = oracleNavComponents(areas)
    expect(sizes).toEqual([64, 67])
  })

  it('every committed sim node lies inside a .nav area box (small stated tolerance)', () => {
    const outside = g.nodes.filter((n) => !insideNavFootprint(areas, n.pos))
    expect(outside.map((n) => [n.id, ...n.pos.map((v) => Math.round(v))])).toEqual([])
  })

  it('no committed node within half a grid step of a named fall point outside the footprint', () => {
    const R = Math.min(NAV_FOOTPRINT_XY, 16) // half the 32 u lattice step
    for (const [x, y] of NAMED_POINTS) {
      if (insideNavFootprint(areas, [x, y, 224])) continue // oracle's own coverage: no claim
      const near = g.nodes.filter(
        (n) => Math.abs(n.pos[2] - 224) < 20 && Math.hypot(n.pos[0] - x, n.pos[1] - y) <= R,
      )
      expect(
        near.map((n) => [n.id, ...n.pos.map((v) => Math.round(v))]),
        `point (${x},${y})`,
      ).toEqual([])
    }
  })

  // Reachability pins below use the gate's area attribution (NAV_GATE_Z: one lattice step of
  // z slack, because the .nav slices stair flights thinner than the 32 u lattice). The committed
  // graph is the multi-spawn pruned core, so every node in it both reaches and is reached from
  // a spawn of its component — a claimed area is a spawn route to that area.
  const fp = navFootprint(areas)
  const map = loadArena()
  const weakComponents = (): { compOf: Int32Array; sizes: number[] } => {
    const adj = g.nodes.map(() => new Set<number>())
    for (const n of g.nodes)
      for (const e of n.edges) {
        ;(adj[n.id] as Set<number>).add(e.to)
        ;(adj[e.to] as Set<number>).add(n.id)
      }
    const compOf = new Int32Array(g.nodes.length).fill(-1)
    const sizes: number[] = []
    for (const n of g.nodes) {
      if (compOf[n.id] !== -1) continue
      const c = sizes.length
      let size = 0
      const stack = [n.id]
      compOf[n.id] = c
      while (stack.length) {
        const u = stack.pop() as number
        size++
        for (const v of adj[u] as Set<number>)
          if (compOf[v] === -1) {
            compOf[v] = c
            stack.push(v)
          }
      }
      sizes.push(size)
    }
    return { compOf, sizes }
  }

  it('every oracle area is claimed by a committed node in a spawn component', () => {
    const { compOf } = weakComponents()
    const spawnComps = new Set<number>()
    for (const team of [map.spawns.T, map.spawns.CT])
      for (const s of team) {
        const id = g.nearest(s, 40)
        expect(id).toBeGreaterThanOrEqual(0)
        spawnComps.add(compOf[id] as number)
      }
    const missing: number[] = []
    for (const a of areas)
      if (
        !g.nodes.some(
          (n) =>
            (spawnComps.has(compOf[n.id] as number) as boolean) &&
            fp.candidatesOf(n.pos).includes(a.id),
        )
      )
        missing.push(a.id)
    expect(missing).toEqual([])
  })

  it('sim weak components claim exactly the oracle component area sets (64/67)', () => {
    const { compOf, sizes } = weakComponents()
    expect(sizes.length).toBe(2)
    const { componentOf, sizes: oracleSizes } = oracleNavComponents(areas)
    const claimedByComp = sizes.map(() => new Set<number>())
    for (const n of g.nodes)
      for (const a of fp.candidatesOf(n.pos))
        (claimedByComp[compOf[n.id] as number] as Set<number>).add(a)
    const matched = new Set<number>()
    for (const claimed of claimedByComp) {
      const oracleComp = [...claimed].map((a) => componentOf.get(a) as number)
      expect(new Set(oracleComp).size).toBe(1) // no sim component claims areas across the split
      matched.add(oracleComp[0] as number)
      const oracleSet = new Set(
        areas.filter((a) => componentOf.get(a.id) === oracleComp[0]).map((a) => a.id),
      )
      expect([...claimed].sort((x, y) => x - y)).toEqual([...oracleSet].sort((x, y) => x - y))
    }
    expect(matched.size).toBe(oracleSizes.length)
  })
})
