import { describe, expect, it } from 'vitest'
import { loadArena } from '../src/maps/arena'

describe('arena map seam', () => {
  const map = loadArena()
  it('has the decompiled entity counts and verified pickup identities', () => {
    expect(map.spawns.T).toHaveLength(18)
    expect(map.spawns.CT).toHaveLength(20)
    expect(map.pickups).toHaveLength(32)
    expect(map.pickups.filter((p) => p.weapon === 'm4a1')).toHaveLength(20)
    expect(map.pickups.filter((p) => p.weapon === 'awp')).toHaveLength(12)
  })
  it('every spawn stands on solid ground inside free space', () => {
    for (const p of [...map.spawns.T, ...map.spawns.CT]) {
      expect(
        map.world.overlaps([p[0] - 16, p[1] - 16, p[2] + 0.01], [p[0] + 16, p[1] + 16, p[2] + 72]),
      ).toBe(false)
      const { hit } = map.world.sweepAxis(
        [p[0] - 16, p[1] - 16, p[2]],
        [p[0] + 16, p[1] + 16, p[2] + 72],
        2,
        -2,
      )
      expect(hit).toBe(true)
    }
  })
  it('pit floor is at z=-64 and the plateau top at z=224 (decompile measurements)', () => {
    const pit = map.spawns.T[0] as [number, number, number]
    expect(pit[2]).toBeCloseTo(-64, 0)
    expect(
      map.pickups.filter((p) => p.weapon === 'awp').every((p) => Math.abs(p.pos[2] - 224) < 1),
    ).toBe(true)
  })
})
