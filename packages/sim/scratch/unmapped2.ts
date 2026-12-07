import { loadArena } from '../src/maps/arena'
import { navFor, type NavNode } from '../src/nav'
import { matchArea } from '../src/navcomp'

const map = loadArena()
const g = navFor(map)
const h0 = map.bsp.hulls[0] as any
const floorZ = (x: number, y: number, zFrom: number): number => {
  const tr = map.bsp.trace(h0, [x, y, zFrom], [x, y, zFrom - 600])
  return tr.fraction >= 1 ? -Infinity : zFrom - tr.fraction * 600
}
// Lip distance: march 8 directions; the first step (8/16/24/32/40 u) where the floor is >100 u
// below the node (or absent: void) is a lip at that distance.
const lipDist = (p: number[]): number => {
  for (const d of [8, 16, 24, 32, 40])
    for (let k = 0; k < 8; k++) {
      const c = Math.cos((k * Math.PI) / 4)
      const s = Math.sin((k * Math.PI) / 4)
      const fz = floorZ(p[0]! + c * d, p[1]! + s * d, p[2]! + 24)
      if (fz < p[2]! - 100) return d
    }
  return Infinity
}
interface Row { id: number; pos: string; area: number; dist: string; xy: string; z: string; lip: number | string; comp: number }
const rows: Row[] = []
for (const n of g.nodes as NavNode[]) {
  const m = matchArea(n.pos as unknown as [number, number, number])
  if (m.dist <= 20) continue
  const lip = lipDist(n.pos as unknown as number[])
  rows.push({
    id: n.id, pos: n.pos.map(Math.round).join(', '), area: m.area,
    dist: m.dist.toFixed(1), xy: m.xyDist.toFixed(1), z: m.zDiff.toFixed(1),
    lip: lip === Infinity ? '-' : lip, comp: m.component,
  })
}
console.log('unmapped', rows.length)
let maxXY = 0, maxD = 0, overXY: Row[] = [], z32: Row[] = [], lip40: Row[] = []
for (const r of rows) {
  maxXY = Math.max(maxXY, Number(r.xy))
  maxD = Math.max(maxD, Number(r.dist))
  if (Number(r.xy) > 25) overXY.push(r)
  if (Number(r.xy) < 0.5 && Math.abs(Number(r.z) - 32) < 1) z32.push(r)
  if (r.lip !== '-' && Number(r.lip) <= 40) lip40.push(r)
}
console.log('max xy-only', maxXY.toFixed(1), 'max combined', maxD.toFixed(1))
console.log('pure z-32 terrace rows:', z32.length)
console.log('over 25 xy:', JSON.stringify(overXY, null, 1))
console.log('within 40 of a lip:', JSON.stringify(lip40, null, 1))
