import { loadArena } from '../src/maps/arena'
import { navFor, type NavNode } from '../src/nav'
import { matchArea, nodeComponents } from '../src/navcomp'
import { roamPlan } from '../src/botroam'
const g = navFor(loadArena())
const comp = nodeComponents(g)
const per = [0, 0]
for (const n of g.nodes) per[comp[n.id] as number]!++
let unmapped = 0, ambiguous = 0, maxd = 0
for (const n of g.nodes as NavNode[]) {
  const m = matchArea(n.pos as unknown as [number, number, number])
  if (m.dist > 20) {
    unmapped++
    maxd = Math.max(maxd, m.dist)
    if (m.otherDist < m.dist * 1.25) ambiguous++
  }
}
const w = roamPlan(g).waypoints
const wper = [0, 0]
for (const id of w) wper[comp[id] as number]!++
let cross = 0
for (const a of w) for (const b of w) if (comp[a] !== comp[b]) cross++
console.log(JSON.stringify({ nodes: g.nodes.length, per, unmapped, ambiguous, maxd: maxd.toFixed(1), waypoints: w.length, wper, crossRatio: (cross / (w.length * w.length)).toFixed(4) }))
