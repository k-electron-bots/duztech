/**
 * Terrain fixture (obs.ts TERRAIN), run by the replica test against the sim. The reference-side adapter must
 * reproduce the same scalars from the engine's own waterlevel and floor trace at the same feet position, yaw and
 * duck state; a mismatch is a map geometry finding, not something to tune away. The arithmetic itself (yaw probe,
 * pitch ignored, clamp, void, wall) is pinned in obs.test.ts against a stub Terrain, which any adapter's Terrain
 * must satisfy.
 *
 * Arena facts used (sim values, y = -500): the dry ledge floor is z -63.97 up to x = -1920, then the trench floor
 * is z -255.97. Water fills the trench with its surface at z -72, so every dry floor is above the water and a
 * floor-standing agent never has dry feet with water ahead. Hence the "probe only" case, whose feet sit inside the
 * ledge solid (not a reachable pose) purely to pin the water probe. Heights below are feet z.
 *
 * The four drop scalars (dropF/R/B/L) are probes at view yaw +0, -90, +180, +90. Any mutation that drops or
 * mis-rotates a probe (wrong offset, wrong sign, swapped sides, forward-only) turns a rim case red. Side values
 * other than the rim cases (dropB -0.18 and dropR 0.64) are measured sim map geometry, pinned as found.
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
    name: 'ledge, 35u short of the edge (x -1920): the 40u probe is past it, drop saturates at 1 (a 30u probe would read 0)',
    feet: [-1955, -500, -63.96875],
    yaw: 0,
    expect: { selfWater: 0, aheadWater: 0, dropF: 1, dropR: 0, dropB: 0, dropL: 0 },
  },
  {
    name: 'ledge, 45u short of the edge: the 40u probe is still on the ledge, level (a 50u probe would read 1)',
    feet: [-1965, -500, -63.96875],
    yaw: 0,
    expect: { selfWater: 0, aheadWater: 0, dropF: 0, dropR: 0, dropB: -0.18, dropL: 0 },
  },
  {
    name: 'ledge, 20u short of the edge, facing it',
    feet: [-1940, -500, -63.96875],
    yaw: 0,
    expect: { selfWater: 0, aheadWater: 0, dropF: 1, dropR: 0, dropB: 0, dropL: 0 },
  },
  {
    name: 'same ledge facing away: level',
    feet: [-1940, -500, -63.96875],
    yaw: 180,
    expect: { selfWater: 0, aheadWater: 0, dropF: 0, dropR: 0, dropB: 1, dropL: 0 },
  },
  {
    name: 'probe only: feet in the ledge solid at z -80 (dry), the 40u probe is in the water at feet level only',
    feet: [-1930, -500, -80],
    yaw: 0,
    expect: { selfWater: 0, aheadWater: 1 / 3, dropF: 1, dropR: 0, dropB: 0, dropL: 0 },
  },
  {
    name: 'feet-only water (level 1)',
    feet: [-1880, -500, -76],
    yaw: 0,
    expect: { selfWater: 1 / 3, aheadWater: 1 / 3, dropF: 0, dropR: 0, dropB: 0, dropL: 0 },
  },
  {
    name: 'waist-deep standing (level 2)',
    feet: [-1880, -500, -112],
    yaw: 0,
    expect: { selfWater: 2 / 3, aheadWater: 2 / 3, dropF: 0, dropR: 0, dropB: 0, dropL: 0 },
  },
  {
    name: 'ducked at z -100: duck centre and eyes (18, +12) are wet, level 3 (standing reads 1)',
    feet: [-1880, -500, -100],
    yaw: 0,
    ducked: true,
    expect: { selfWater: 1, aheadWater: 1, dropF: 0, dropR: 0, dropB: 0, dropL: 0 },
  },
  {
    name: 'standing at the same z -100: level 1',
    feet: [-1880, -500, -100],
    yaw: 0,
    expect: { selfWater: 1 / 3, aheadWater: 1 / 3, dropF: 0, dropR: 0, dropB: 0, dropL: 0 },
  },
  {
    name: 'ducked at z -88: level 2 (standing reads 1)',
    feet: [-1880, -500, -88],
    yaw: 0,
    ducked: true,
    expect: { selfWater: 2 / 3, aheadWater: 2 / 3, dropF: 0, dropR: 0, dropB: 0, dropL: 0 },
  },
  {
    name: 'trench floor: eyes under water here and one probe ahead',
    feet: [-1880, -500, -255.96875],
    yaw: 0,
    expect: { selfWater: 1, aheadWater: 1, dropF: 0, dropR: 0, dropB: 0, dropL: 0 },
  },
  {
    name: 'dry flat ground',
    feet: [-2040, -500, 0.03125],
    yaw: 90,
    expect: { selfWater: 0, aheadWater: 0, dropF: 0, dropR: 0.64, dropB: 0, dropL: 0 },
  },
  // Rim cases (bisected ledge edge x -1920 at y -500; 5u west of it, so exactly one probe direction crosses the
  // edge per yaw). Each yaw pins all four drop scalars: a mutation that drops or mis-rotates a probe goes red here.
  {
    name: 'rim yaw 0: only forward drops',
    feet: [-1925, -500, -63.96875],
    yaw: 0,
    expect: { selfWater: 0, aheadWater: 0, dropF: 1, dropR: 0, dropB: 0, dropL: 0 },
  },
  {
    name: 'rim yaw 90 (facing +y): the edge is on the right',
    feet: [-1925, -500, -63.96875],
    yaw: 90,
    expect: { selfWater: 0, aheadWater: 0, dropF: 0, dropR: 1, dropB: 0, dropL: 0 },
  },
  {
    name: 'rim yaw 180 (facing away from the trench): the edge is behind',
    feet: [-1925, -500, -63.96875],
    yaw: 180,
    expect: { selfWater: 0, aheadWater: 0, dropF: 0, dropR: 0, dropB: 1, dropL: 0 },
  },
  {
    name: 'rim yaw 270 (facing -y): the edge is on the left',
    feet: [-1925, -500, -63.96875],
    yaw: 270,
    expect: { selfWater: 0, aheadWater: 0, dropF: 0, dropR: 0, dropB: 0, dropL: 1 },
  },
  {
    name: 'rim diagonal yaw 45: forward and right cross the edge, back and left do not',
    feet: [-1925, -500, -63.96875],
    yaw: 45,
    expect: { selfWater: 0, aheadWater: 0, dropF: 1, dropR: 1, dropB: 0, dropL: 0 },
  },
]

/**
 * OBS_VERSION 4 aim fixture (spec 011 v4): the nearest enemy's angular-error scalars, from its eye-frame
 * components (fwd, right, up). Both adapters compute these from the same components they already build for
 * the enemy block; a mismatch is a builder bug, not tunable. Pinned values are the spec's conformance vectors.
 */
export interface AimCase {
  name: string
  fwd: number
  right: number
  up: number
  expect: [number, number] // [aimYaw, aimPitch]
}

export const AIM_CASES: AimCase[] = [
  {
    name: '45 deg right, above',
    fwd: 100,
    right: 100,
    up: 50,
    expect: [0.25, 0.21634689593878545],
  },
  {
    name: 'behind-left, below',
    fwd: -50,
    right: 25,
    up: -25,
    expect: [0.8524163823495667, -0.26772047280123],
  },
  { name: 'left, level', fwd: 300, right: -400, up: 0, expect: [-0.2951672353008665, 0] },
]
