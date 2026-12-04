import { describe, expect, it } from 'vitest'
import bspJson from '../src/maps/arena-bsp.json'

// Row 1.76 slope census (verification batch 12-04): the earlier slope GAP was retracted (the
// edge-run slowdown was the water trench, rows 1.10-1.12). This pins the census of the compiled
// arena collision planes against future map re-imports: every plane is axis-aligned or a vertical
// bevel (nz exactly 0); no walkable slope (|nz| >= 0.7 non-axial) and no tilted plane at all
// exists in the BSP.
describe('slope census (row 1.76)', () => {
  const planes = bspJson.planes as number[][]
  it('census: 978 planes, axial plus vertical bevels only', () => {
    expect(planes.length).toBe(978)
    const byType = new Map<number, number>()
    for (const p of planes) byType.set(p[4] as number, (byType.get(p[4] as number) ?? 0) + 1)
    expect(byType.get(0)).toBe(296) // axial X
    expect(byType.get(1)).toBe(248) // axial Y
    expect(byType.get(2)).toBe(298) // axial Z (floors, ceilings, stair steps)
    expect(byType.get(3)).toBe(76) // near-axial X bevels
    expect(byType.get(4)).toBe(60) // near-axial Y bevels
  })
  it('no plane has any z tilt: every non-axial plane is a vertical bevel (nz = 0)', () => {
    expect(
      planes.filter((p) => Math.abs(p[2] as number) > 1e-9 && (p[4] as number) >= 3).length,
    ).toBe(0)
  })
  it('no walkable slope: no non-axial plane with |nz| >= 0.7 (the engine walkability threshold)', () => {
    expect(
      planes.filter((p) => (p[4] as number) >= 3 && Math.abs(p[2] as number) >= 0.7).length,
    ).toBe(0)
  })
})
