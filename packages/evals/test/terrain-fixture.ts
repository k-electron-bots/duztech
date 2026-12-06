/**
 * Terrain fixture (obs.ts TERRAIN), shared by every game adapter.
 *
 * STUB_CASES pin the arithmetic against a stub Terrain: any adapter's Terrain type must satisfy the same contract.
 * ARENA_CASES pin the native answers on the arena at fixed coordinates (the water trench and its ledges). The
 * replica test runs them against the sim. The reference-side adapter must reproduce the same scalars from the
 * engine's own waterlevel and floor trace at the same feet position, yaw and duck state; a mismatch is a map
 * geometry finding, not something to tune away. Feet z values are the sim floor heights at those points.
 */
import type { TerrainObs, V3 } from '../src/obs'

export interface TerrainCase {
  name: string
  feet: V3
  yaw: number
  pitch?: number
  ducked?: boolean
  expect: TerrainObs
}

export const ARENA_CASES: TerrainCase[] = [
  {
    name: 'ledge facing the trench: floor falls away, saturates at 1',
    feet: [-1940, -500, -63.96875],
    yaw: 0,
    expect: { selfWater: 0, aheadWater: 0, aheadDrop: 1 },
  },
  {
    name: 'same ledge facing away: level',
    feet: [-1940, -500, -63.96875],
    yaw: 180,
    expect: { selfWater: 0, aheadWater: 0, aheadDrop: 0 },
  },
  {
    name: 'trench floor: eyes under water here and one probe ahead',
    feet: [-1880, -500, -255.96875],
    yaw: 0,
    expect: { selfWater: 1, aheadWater: 1, aheadDrop: 0 },
  },
  {
    name: 'dry flat ground',
    feet: [-2040, -500, 0.03125],
    yaw: 90,
    expect: { selfWater: 0, aheadWater: 0, aheadDrop: 0 },
  },
]
