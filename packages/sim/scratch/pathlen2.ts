/**
 * Path-length parity (row 1.228, judge item 4), take 2: T<->CT spawn routes are disconnected in
 * BOTH graphs (the oracle's 64/67 split separates the spawn groups; sim mirrors it). So compare
 * CONNECTED pairs: for every spawn pair (s, t) reachable in both graphs, sim node-path cost vs
 * oracle area-graph length (undirected adjacency, center-to-center 3D weights [U mapping]).
 */
import { loadArena } from '../src/maps/arena'
import { navFor } from '../src/nav'
import { parseOracleNav, type OracleNavArea } from '../src/oraclenav'
import { readFileSync } from 'node:fs'

const map = loadArena()
const nav = navFor(map)
const areas = parseOracleNav(readFileSync('test/fixtures/oracle/nav-hiding-spots/aim_duztec.nav'))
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
const spawns = [...map.spawns.T, ...map.spawns.CT] as number[][]
let compared = 0
const ratios: number[] = []
const rows: string[] = []
for (let i = 0; i < spawns.length; i++) {
  const si = spawns[i]!
  const na = nav.nearest(si as [number, number, number], 96)
  const aa = areaOf(si)
  if (na < 0 || aa < 0) { rows.push(`spawn ${i} ${si.map(Math.round)}: simNode=${na} oracleArea=${aa}`); continue }
  const simCosts = nav.costsFrom(na)
  const oLens = areaLens(aa)
  for (let j = i + 1; j < spawns.length; j++) {
    const sj = spawns[j]!
    const nb = nav.nearest(sj as [number, number, number], 96)
    const ab = areaOf(sj)
    if (nb < 0 || ab < 0) continue
    const sc = simCosts[nb] as number
    const ol = oLens.get(ab) ?? Infinity
    if (!Number.isFinite(sc) && !Number.isFinite(ol)) continue // both disconnected: parity, no length
    if (!Number.isFinite(sc) || !Number.isFinite(ol)) {
      rows.push(`MISMATCH ${i}->${j}: sim=${Number.isFinite(sc) ? Math.round(sc) : 'none'} oracle=${Number.isFinite(ol) ? Math.round(ol) : 'none'}`)
      continue
    }
    compared++
    ratios.push(sc / ol)
    rows.push(`pair ${i}->${j}: sim=${Math.round(sc)} oracle=${Math.round(ol)} ratio=${(sc / ol).toFixed(2)}`)
  }
}
console.log(`spawns: ${spawns.length}, connected pairs compared: ${compared}`)
console.log(rows.slice(0, 40).join('\n'))
if (ratios.length) {
  ratios.sort((a, b) => a - b)
  console.log(`ratio min=${ratios[0]!.toFixed(2)} med=${ratios[Math.floor(ratios.length / 2)]!.toFixed(2)} max=${ratios[ratios.length - 1]!.toFixed(2)}`)
}
