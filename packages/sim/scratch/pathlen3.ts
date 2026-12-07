/**
 * Path-length parity (row 1.228, judge item 4), take 3. Per representative spawn: sim route cost
 * to every node (32 u lattice, walk ~ distance, jump direct*1.6+40) vs the oracle area-graph
 * length to that node's area (undirected adjacency, 3D center-to-center weights [U mapping]).
 * Same-team spawns share one oracle area and cross-team routes are disconnected in both graphs,
 * so the comparison set is: origin spawn -> each area reachable in BOTH graphs.
 */
import { loadArena } from '../src/maps/arena'
import { navFor } from '../src/nav'
import { parseOracleNav, navFootprint, type OracleNavArea } from '../src/oraclenav'
import { readFileSync } from 'node:fs'

const map = loadArena()
const nav = navFor(map)
const areas = parseOracleNav(readFileSync('test/fixtures/oracle/nav-hiding-spots/aim_duztec.nav'))
const fp = navFootprint(areas)
const center = (a: OracleNavArea): [number, number, number] => [
  (a.lo[0] + a.hi[0]) / 2, (a.lo[1] + a.hi[1]) / 2, (a.lo[2] + a.hi[2]) / 2,
]
const byId = new Map(areas.map((a) => [a.id, a]))
const areaOf = (p: number[]): number => {
  for (const a of areas)
    if (p[0] >= a.lo[0] && p[0] <= a.hi[0] && p[1] >= a.lo[1] && p[1] <= a.hi[1] && p[2] >= a.lo[2] - 40 && p[2] <= a.hi[2] + 80)
      return a.id
  return -1
}
function areaLens(from: number): Map<number, number> {
  const dist = new Map<number, number>([[from, 0]])
  const done = new Set<number>()
  for (;;) {
    let u = -1, du = Infinity
    for (const [id, d] of dist) if (!done.has(id) && d < du) { u = id; du = d }
    if (u < 0) return dist
    done.add(u)
    const ua = byId.get(u)!
    const nbrs = new Set<number>(ua.connections)
    for (const a of areas) if (a.connections.includes(u)) nbrs.add(a.id)
    for (const v of nbrs) {
      const va = byId.get(v)
      if (!va) continue
      const cc = center(ua), vc = center(va)
      const w = Math.hypot(cc[0] - vc[0], cc[1] - vc[1], cc[2] - vc[2])
      if ((dist.get(v) ?? Infinity) > du + w) dist.set(v, du + w)
    }
  }
}
const picks: [string, number][] = [
  ['T0', 0],
  ['T10', 10],
  ['CT0', map.spawns.T.length],
  ['CT9', map.spawns.T.length + 9],
]
const spawns = [...map.spawns.T, ...map.spawns.CT] as number[][]
for (const [label, idx] of picks) {
  const s = spawns[idx]!
  const na = nav.nearest(s as [number, number, number], 96)
  const aa = areaOf(s)
  if (na < 0 || aa < 0) { console.log(label, 'unmapped', na, aa); continue }
  const simCosts = nav.costsFrom(na)
  const oLens = areaLens(aa)
  // Per reachable area: min sim cost over nodes claiming it.
  const perArea = new Map<number, number>()
  for (const n of nav.nodes as any[]) {
    const c = simCosts[n.id] as number
    if (!Number.isFinite(c)) continue
    for (const A of fp.candidatesOf(n.pos)) {
      const ol = oLens.get(A)
      if (ol === undefined || !Number.isFinite(ol) || ol <= 0) continue
      if ((perArea.get(A) ?? Infinity) > c) perArea.set(A, c)
    }
  }
  const ratios = [...perArea.entries()].map(([A, c]) => c / (oLens.get(A) as number)).sort((a, b) => a - b)
  const q = (f: number) => ratios.length ? ratios[Math.min(ratios.length - 1, Math.floor(f * ratios.length))]!.toFixed(2) : '-'
  // Longest route in both:
  let farA = -1, farL = 0
  for (const [A, ol] of oLens) if (ol > farL && perArea.has(A)) { farL = ol; farA = A }
  console.log(
    `${label} spawnArea=${aa} areasCompared=${ratios.length} ratio p10=${q(0.1)} p50=${q(0.5)} p90=${q(0.9)} | longest: area ${farA} sim=${Math.round(perArea.get(farA) ?? 0)} oracle=${Math.round(farL)}`,
  )
}
