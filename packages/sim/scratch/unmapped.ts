import { loadArena } from '../src/maps/arena'
import { navFor, type NavNode } from '../src/nav'
import { matchArea } from '../src/navcomp'

const map = loadArena()
const g = navFor(map)
const h0 = map.bsp.hulls[0] as any
const floorBelow = (p: number[]): number => {
  const tr = map.bsp.trace(h0, [p[0], p[1], p[2] + 1], [p[0], p[1], p[2] - 2048])
  return tr.fraction >= 1 ? Infinity : (1 - tr.fraction) * 2049
}
// Drop edges: walk edge dropping > 40 u; lip point = the higher endpoint.
const lips: number[][] = []
for (const n of g.nodes as NavNode[])
  for (const e of n.edges) {
    if (e.jump) continue
    const b = g.nodes[e.to] as NavNode
    if (n.pos[2] - b.pos[2] > 40) lips.push(n.pos as unknown as number[])
  }
console.log('nodes', g.nodes.length, 'drop-edge lips', lips.length)
interface Row { id: number; pos: number[]; area: number; dist: number; xy: number; z: number; lip: number; voidDepth: number }
const rows: Row[] = []
for (const n of g.nodes as NavNode[]) {
  const m = matchArea(n.pos as unknown as [number, number, number])
  if (m.dist <= 20) continue
  const a = (m as any)
  // recompute split from matchArea internals
  let lip = Infinity
  for (const l of lips) {
    const d = Math.hypot(l[0]! - n.pos[0], l[1]! - n.pos[1])
    if (d < lip) lip = d
  }
  rows.push({ id: n.id, pos: n.pos.map(Math.round) as number[], area: m.area, dist: m.dist, xy: 0, z: 0, lip, voidDepth: floorBelow(n.pos as unknown as number[]) })
}
console.log('unmapped', rows.length)
console.log(rows.slice(0, 5))
