import { loadArena } from '../src/maps/arena'
import { navFor, type NavNode } from '../src/nav'
import { matchArea } from '../src/navcomp'

const map = loadArena()
const g = navFor(map)
const h0 = map.bsp.hulls[0] as any
const floorZ = (x: number, y: number, zFrom: number): number => {
  const tr = map.bsp.trace(h0, [x, y, zFrom], [x, y, zFrom - 2048])
  return tr.fraction >= 1 ? -Infinity : zFrom - tr.fraction * 2048
}
// Nearest drop >100 u within 40 u, split: void (no floor in 2048) vs solid (pit/trench floor).
const lipScan = (p: number[]): { d: number; void: boolean } => {
  let best = Infinity
  let isVoid = false
  for (const d of [8, 16, 24, 32, 40])
    for (let k = 0; k < 8; k++) {
      const c = Math.cos((k * Math.PI) / 4)
      const s = Math.sin((k * Math.PI) / 4)
      const fz = floorZ(p[0]! + c * d, p[1]! + s * d, p[2]! + 24)
      if (fz < p[2]! - 100 && d < best) {
        best = d
        isVoid = fz === -Infinity
      }
    }
  return { d: best, void: isVoid }
}
let voidLip = 0, solidLip = 0
const voidRows: string[] = []
for (const n of g.nodes as NavNode[]) {
  const m = matchArea(n.pos as unknown as [number, number, number])
  if (m.dist <= 20) continue
  const s = lipScan(n.pos as unknown as number[])
  if (s.d === Infinity) continue
  if (s.void) {
    voidLip++
    voidRows.push(`${n.id} ${n.pos.map(Math.round)}`)
  } else solidLip++
}
console.log('unmapped nodes within 40 of a >100u drop: solid-floor', solidLip, ', VOID', voidLip)
console.log(voidRows.join('\n') || '(no void-lip nodes)')
