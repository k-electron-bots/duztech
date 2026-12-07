import { describe, expect, it } from 'vitest'
import { CONTENTS_SOLID, CONTENTS_WATER, type Hull } from '../src/bsp'
import { agentStep, newAgent } from '../src/botnav'
import { nodeComponents } from '../src/navcomp'
import { loadArena } from '../src/maps/arena'
import { newPlayerMove, stepPlayer } from '../src/movement'
import { floorProbe, type NavNode, navFor } from '../src/nav'
import { Rng } from '../src/rng'
import type { Vec3 } from '../src/vec'

const map = loadArena()
const g = navFor(map)
const probe = floorProbe(map)
// Row 1.223: a goal in the other .nav component has no route; the bot ends at the closest area and drives straight at the goal through the
// channel (cs_bot_pathfind.cpp:1648-1652), so these walks cover same-component pairs only. The cross pairs are pinned in botnav-crossing.test.ts.
const comp = nodeComponents(g)
const spawns: Vec3[] = [...map.spawns.T, ...map.spawns.CT]

describe('nav graph (slice 1)', () => {
  // Row 1.228 (judge-ruled): the graph follows the oracle .nav's two-component split (64/67
  // areas), so reachability is per component. A T spawn (west) and a CT spawn (east) anchor the
  // two sides; there is no route between them, exactly as the oracle has none.
  const anchorT = g.nearest(spawns[0] as Vec3, 40)
  const anchorCT = g.nearest(spawns[map.spawns.T.length] as Vec3, 40)
  const fromT = g.costsFrom(anchorT)
  const fromCT = g.costsFrom(anchorCT)
  const compOf = (id: number): number =>
    Number.isFinite(fromT[id] as number) || Number.isFinite(g.costsFrom(id)[anchorT] as number)
      ? 0
      : 1

  it('every spawn has a node; spawns reach each other within their component, never across', () => {
    const ids = spawns.map((s) => g.nearest(s, 40))
    expect(ids.every((i) => i >= 0)).toBe(true)
    expect(compOf(anchorT)).toBe(0)
    expect(compOf(anchorCT)).toBe(1)
    expect(Number.isFinite(fromT[anchorCT] as number)).toBe(false)
    expect(Number.isFinite(fromCT[anchorT] as number)).toBe(false)
    for (const a of new Set(ids)) {
      const c = g.costsFrom(a)
      for (const b of ids) {
        if (compOf(a) === compOf(b)) expect(Number.isFinite(c[b] as number)).toBe(true)
        else expect(Number.isFinite(c[b] as number)).toBe(false)
      }
    }
  })

  it('every ground pickup is reachable from a spawn of its component and back', () => {
    for (const p of map.pickups) {
      const n = g.nearest(p.pos, 64)
      expect(n).toBeGreaterThanOrEqual(0)
      const anchor = compOf(n) === 0 ? anchorT : anchorCT
      const c = g.costsFrom(anchor)
      expect(Number.isFinite(c[n] as number)).toBe(true)
      expect(Number.isFinite(g.costsFrom(n)[anchor] as number)).toBe(true)
    }
  })

  it('each component is one strongly connected piece: no node a bot can enter but never leave', () => {
    const backT = g.nodes.map((_, i) => Number.isFinite(g.costsFrom(i)[anchorT] as number))
    const backCT = g.nodes.map((_, i) => Number.isFinite(g.costsFrom(i)[anchorCT] as number))
    for (const n of g.nodes) {
      const inT = Number.isFinite(fromT[n.id] as number)
      const inCT = Number.isFinite(fromCT[n.id] as number)
      expect(inT !== inCT).toBe(true) // exactly one component claims every node
      expect(inT ? backT[n.id] : backCT[n.id]).toBe(true)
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

  it.each([210, 250])(
    'walking a computed path with real movement reaches the goal (same-component spawn pairs out of 60, run speed %i)',
    (speed) => {
      const ids = [...new Set(spawns.map((s) => g.nearest(s, 40)))]
      let ok = 0
      let tried = 0
      for (let k = 0; k < 60; k++) {
        const a = ids[(k * 7) % ids.length] as number
        const b = ids[(k * 11 + 5) % ids.length] as number
        if (a === b || comp[a] !== comp[b]) continue
        tried++
        const m = newPlayerMove([...(g.nodes[a] as NavNode).pos], 0)
        const ag = newAgent(g, m, b)
        let done = false
        for (let t = 0; t < 8000 && !done; t++) {
          const o = agentStep(g, ag, m, probe)
          if (o.done) done = true
          stepPlayer(map.bsp, m, o.cmd, speed)
          expect(m.waterLevel).toBe(0)
        }
        if (done) ok++
      }
      // Bots arrive with momentum at both ends of the weapon run-speed range; every pair must complete.
      expect(tried).toBeGreaterThan(20)
      expect(ok).toBe(tried)
    },
    60000,
  )

  // The review found livelocks only on interior jump edges, which spawn pairs never touch: walk random node pairs.
  it.each([210, 230, 250])(
    'random node pairs all arrive (run speed %i)',
    (speed) => {
      const rng = new Rng(Number(process.env.NAV_SEED ?? 77))
      const failed: string[] = []
      const N = Number(process.env.NAV_PAIRS ?? 150)
      let tried = 0
      for (let k = 0; k < N; k++) {
        const a = Math.floor(rng.next() * g.nodes.length)
        const b = Math.floor(rng.next() * g.nodes.length)
        if (a === b || comp[a] !== comp[b] || !g.path(a, b)) continue
        tried++
        const m = newPlayerMove([...(g.nodes[a] as NavNode).pos], 0)
        const ag = newAgent(g, m, b)
        let done = false
        for (let t = 0; t < 9000 && !done; t++) {
          const o = agentStep(g, ag, m, probe)
          if (o.done) done = true
          stepPlayer(map.bsp, m, o.cmd, speed)
          if (m.waterLevel > 0) break
        }
        if (!done) failed.push(`${a}->${b}`)
      }
      // A-priori floor (judge): at least 40% of the drawn pairs are walked, so the same-component skip cannot make this vacuous.
      expect(tried).toBeGreaterThanOrEqual(Math.ceil(N * 0.4))
      expect(failed).toEqual([])
    },
    120000,
  )
})
