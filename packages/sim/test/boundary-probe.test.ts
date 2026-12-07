import { describe, expect, it } from 'vitest'
import { loadArena } from '../src/maps/arena'
import columns from './fixtures/oracle/boundary-probe/columns.json'

// Boundary probe (row: void under the lips). columns.json is made by tools/map/boundary_probe.py from the real
// aim_duztec.bsp (bsp md5 d7acceed15d31d80285eb400c5ebc435, extracted from the zip aim_duztec_bbd06.zip, zip md5
// 82d3367a524a86ff01a9c204650784bf): contents transitions down a vertical column at 169 probe points (the 9 named lip
// points from the fall table plus an edge grid east/west/south/north) for hull 0 (point) and hulls 1-3.
// Asserted: (1) the sim's Bsp gives the same contents as the oracle at every probe z, 3000 down to -3000 at 2u
// (VERIFIED, data identity, for this 169-point sample only; not a whole-boundary claim); (2) at the named lip points, hull 1
// is empty (-1) at every transition below z -430 (nothing under the lips). The BSP entity lump holds no trigger_* or func_*
// and the BSP has 1 model (recorded in the fixture).
type Col = [number, number][]
const at = (col: Col, z: number): number => {
  let c = (col[0] as [number, number])[1]
  for (const [zz, cc] of col) if (zz >= z) c = cc
  return c
}

describe('oracle boundary probe (real BSP columns vs sim collision)', () => {
  const pts = columns.points as unknown as {
    name: string
    x: number
    y: number
    col: Record<string, Col>
  }[]
  const bsp = loadArena().bsp
  it('has the named lip points and the edge grid', () => {
    expect(pts.length).toBe(169)
    expect(pts.filter((p) => p.name !== 'edge-grid').length).toBe(9)
  })
  it('sim contents equal the oracle at every probe z (differing points: 0)', () => {
    let differing = 0
    let checked = 0
    for (const p of pts)
      for (let h = 0; h < 4; h++) {
        const col = p.col[String(h)] as unknown as Col
        let bad = false
        for (let z = 3000; z >= -3000; z -= 2) {
          checked++
          if (bsp.pointContents(bsp.hulls[h] as never, [p.x, p.y, z]) !== at(col, z)) bad = true
        }
        if (bad) differing++
      }
    expect(checked).toBe(pts.length * 4 * 3001)
    expect(differing).toBe(0)
  })
  it('at the named lip points hull 1 is empty (-1) below z -430, down to z -3000', () => {
    for (const p of pts.filter((q) => q.name !== 'edge-grid')) {
      const col = p.col['1'] as unknown as Col
      for (let z = -430; z >= -3000; z -= 2) expect(at(col, z)).toBe(-1)
    }
  })
})
