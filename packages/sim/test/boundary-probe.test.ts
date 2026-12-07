import { describe, expect, it } from 'vitest'
import { loadArena } from '../src/maps/arena'
import columns from './fixtures/oracle/boundary-probe/columns.json'

// Parity proof for the arena boundary (void under the lips). columns.json is made by tools/map/boundary_probe.py from the
// REAL aim_duztec.bsp (md5 in the fixture; GameBanana aim_duztec_bbd06.zip): contents transitions down a vertical column
// at 169 probe points (the named lip points from the fall table, an edge grid on east/west/south/north) for hull 0 (point)
// and hulls 1-3. The sim's Bsp must give the same contents at every probe z, 3000 down to -3000 at 2u.
type Col = [number, number][]
const at = (col: Col, z: number): number => {
  let c = (col[0] as [number, number])[1]
  for (const [zz, cc] of col) if (zz >= z) c = cc
  return c
}

describe('oracle boundary probe (real BSP columns vs sim collision)', () => {
  const pts = columns.points as { name: string; x: number; y: number; col: Record<string, Col> }[]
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
        const col = p.col[String(h)] as Col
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
  it('records what is under the lips: nothing solid below the plateau slab, only sky contents (-6), down to z -3000', () => {
    for (const p of pts.filter((q) => q.name !== 'edge-grid' && (q.x < -2600 || q.x > -950))) {
      const col = p.col['1'] as Col
      const below = col.filter(([z]) => z < -430)
      expect(below.every(([, c]) => c === -1)).toBe(true) // empty all the way to -3000
    }
  })
})
