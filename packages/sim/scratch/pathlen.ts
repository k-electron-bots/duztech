/**
 * Path-length parity (row 1.228, judge item 4): sim node-graph route cost vs oracle .nav
 * area-graph path length, T spawn <-> CT spawn routes. Oracle length = shortest path over the
 * area adjacency, edges weighted by 3D center-to-center distance [U mapping: the .nav carries
 * no path-length data, so area-center distance is the parity ruler]. Sim cost = graph path
 * cost (walk edges ~ distance, jump edges direct*1.6+40).
 */
import { loadArena } from '../src/maps/arena'
import { navFor } from '../src/nav'
import { parseOracleNav, type OracleNavArea } from '../src/oraclenav'
import { readFileSync } from 'node:fs'

const map = loadArena()
const nav = navFor(map)
const buf = readFileSync('test/fixtures/oracle/nav-hiding-spots/aim_duztec.nav')
const areas: OracleNavArea[] = parseOracleNav(buf)
const center = (a: OracleNavArea): [number, number, number] => [
  (a.lo[0] + a.hi[0]) / 2,
  (a.lo[1] + a.hi[1]) / 2,
  (a.lo[2] + a.hi[2]) / 2,
]
const byId = new Map(areas.map((a) => [a.id, a]))
const areaOf = (p: [number, number, number]): number => {
  let best = -1
  let bd = Infinity
  for (const a of areas) {
    if (p[0] >= a.lo[0] && p[0] <= a.hi[0] && p[1] >= a.lo[1] && p[1] <= a.hi[1] && Math.abs(p[2] - a.lo[2]) <= 64)
      return a.id
    const c = center(a)
    const d = Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2])
    if (d < bd) { bd = d; best = a.id }
  }
  return best
}
// Dijkstra over the area graph, undirected, center-to-center weights.
function areaPathLen(from: number, to: number): number {
  const dist = new Map<number, number>([[from, 0]])
  const done = new Set<number>()
  for (;;) {
    let u = -1, du = Infinity
    for (const [id, d] of dist) if (!done.has(id) && d < du) { u = id; du = d }
    if (u < 0) return Infinity
    if (u === to) return du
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
const routes: [string, [number, number, number], [number, number, number]][] = []
for (const t of map.spawns.T) for (const c of map.spawns.CT) routes.push(['T-CT', t as [number, number, number], c as [number, number, number]])
const rows: string[] = []
for (const [name, a, b] of routes) {
  const na = nav.nearest(a, 96), nb = nav.nearest(b, 96)
  const sim = na >= 0 && nb >= 0 ? (() => { const p = nav.path(na, nb); if (!p) return null; let c = 0; for (let i = 0; i < p.length - 1; i++) { const e = (nav.nodes[p[i] as number] as any).edges.find((e: any) => e.to === p[i + 1]); c += e.cost } return c })() : null
  const oa = areaOf(a), ob = areaOf(b)
  const oracle = areaPathLen(oa, ob)
  rows.push(`${name} sim=${sim === null ? 'none' : Math.round(sim)} oracle=${Number.isFinite(oracle) ? Math.round(oracle) : 'none'} ratio=${sim !== null && Number.isFinite(oracle) ? (sim / oracle).toFixed(2) : '-'}`)
}
console.log(`routes: ${routes.length} (${map.spawns.T.length}T x ${map.spawns.CT.length}CT)`)
console.log(rows.join('\n'))
