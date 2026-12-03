import { describe, expect, it } from 'vitest'
import {
  DECAL_CAP,
  DECAL_OFFSET,
  ImpactDecals,
  PUFF_MS,
  decalPosition,
  puffAlpha,
  type WorldImpact,
} from '../src/impact-decals'

// Issue #53 slice 6: a small bullet-hole decal plus a short puff where a bullet stops in the
// world. The look is [U] (closed client art); only the event data (impact point + ray dir) is real.
const hit = (x: number): WorldImpact => ({ at: [x, 10, 20], dir: [1, 0, 0] })

describe('ImpactDecals', () => {
  it('spawns one decal and one puff per world impact, none for an empty list', () => {
    const d = new ImpactDecals()
    d.spawn([], 1000)
    expect(d.decals).toEqual([])
    expect(d.puffs).toEqual([])
    d.spawn([hit(5), hit(9)], 1000)
    expect(d.decals.length).toBe(2)
    expect(d.puffs.length).toBe(2)
    expect(d.decals[0].bornMs).toBe(1000)
    // The puff floats off the surface along the reverse ray, same as the decal.
    expect(d.puffs[0].at[0]).toBeCloseTo(5 - DECAL_OFFSET, 6)
  })

  it('floats the decal OFF the surface along the reverse ray (against z-fighting)', () => {
    const pos = decalPosition({ at: [100, 10, 20], dir: [1, 0, 0] })
    expect(pos[0]).toBeCloseTo(100 - DECAL_OFFSET, 6)
    expect(pos[1]).toBe(10)
    expect(pos[2]).toBe(20)
    expect(DECAL_OFFSET).toBeGreaterThan(0)
  })

  it('caps the decals FIFO at DECAL_CAP (puffs are not kept past their fade)', () => {
    const d = new ImpactDecals()
    for (let i = 0; i < DECAL_CAP + 10; i++) d.spawn([hit(i)], i)
    expect(d.decals.length).toBe(DECAL_CAP)
    expect(d.decals[0].at[0]).toBe(10) // the oldest 10 fell off
  })

  it('the puff fades out over PUFF_MS and is pruned afterwards', () => {
    expect(PUFF_MS).toBeGreaterThan(0)
    expect(puffAlpha(0)).toBe(1)
    expect(puffAlpha(PUFF_MS / 2)).toBeCloseTo(0.5, 5)
    expect(puffAlpha(PUFF_MS)).toBe(0)
    expect(puffAlpha(PUFF_MS + 1)).toBe(0)
    const d = new ImpactDecals()
    d.spawn([hit(1)], 1000)
    d.prune(1000 + PUFF_MS)
    expect(d.puffs).toEqual([])
    expect(d.decals.length).toBe(1) // the decal stays
  })

  it('clear() drops every decal and puff (round restart, as the reference clears decals)', () => {
    const d = new ImpactDecals()
    d.spawn([hit(1), hit(2)], 1000)
    d.clear()
    expect(d.decals).toEqual([])
    expect(d.puffs).toEqual([])
  })
})
