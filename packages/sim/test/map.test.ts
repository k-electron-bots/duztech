import { describe, expect, it } from 'vitest'
import { loadArena } from '../src/maps/arena'

describe('arena map seam', () => {
  const map = loadArena()
  it('has the decompiled entity counts and verified pickup identities', () => {
    // reference layout: Red (T) = 20 info_player_deathmatch (east), Blue (CT) = 18 info_player_start (west)
    expect(map.spawns.T).toHaveLength(20)
    expect(map.spawns.CT).toHaveLength(18)
    expect(map.pickups).toHaveLength(32)
    expect(map.pickups.filter((p) => p.weapon === 'm4a1')).toHaveLength(20)
    expect(map.pickups.filter((p) => p.weapon === 'awp')).toHaveLength(12)
  })
  it('every spawn stands on solid ground inside free space', () => {
    const h = map.bsp.hulls[1] as (typeof map.bsp.hulls)[number]
    for (const p of [...map.spawns.T, ...map.spawns.CT]) {
      const c: [number, number, number] = [p[0], p[1], p[2] + h.offsetZ]
      expect(map.bsp.trace(h, c, c).startSolid).toBe(false)
      const down = map.bsp.trace(h, c, [c[0], c[1], c[2] - 2])
      expect(down.fraction).toBeLessThan(1)
    }
  })
  it('pit floor is at z=-64 and the plateau top at z=224 (decompile measurements)', () => {
    const pit = map.spawns.CT[0] as [number, number, number]
    expect(pit[2]).toBeCloseTo(-64, 0)
    expect(
      map.pickups.filter((p) => p.weapon === 'awp').every((p) => Math.abs(p.pos[2] - 224) < 1),
    ).toBe(true)
  })
})
