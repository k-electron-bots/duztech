import { describe, expect, it } from 'vitest'
import {
  STEP_UNITS,
  floorGridFactor,
  inStairRegion,
  isRiserFace,
  proceduralFragmentChunk,
  proceduralVertexChunk,
  stepBandFactor,
} from '../src/texfx'

// #81 PR B (docs/lighting-spec.md section C, Karim ruling): our own procedural
// textures/gradients make stairs, ledges, floors and walls readable under the sun
// model. No bundled textures (ADR 0004): everything is computed from world position.
// Step faces facing north/south get no direct sun, so the stair cue is a gradient
// band per 16u riser - from the texture, not the lighting.

describe('step band (16u risers, spec section C)', () => {
  it('ramps dark to bright across each 16u cell and resets crisply at the break', () => {
    expect(STEP_UNITS).toBe(16)
    const bottom = stepBandFactor(0.5)
    const top = stepBandFactor(15.5)
    expect(bottom).toBeLessThan(1)
    expect(top).toBeGreaterThan(bottom)
    expect(top).toBeGreaterThan(1 - 1e-9) // bright end of the band
    // crisp reset at the next riser break: z=16 starts a fresh dark band
    expect(stepBandFactor(16.5)).toBeCloseTo(bottom, 6)
    expect(stepBandFactor(32.5)).toBeCloseTo(bottom, 6)
  })

  it('bands align to the measured riser levels (north flight z=48..208, south z=-48..32)', () => {
    // every measured riser base is a multiple of 16 -> a band break lands exactly there
    for (const z of [-48, -32, -16, 0, 16, 32, 48, 208]) {
      expect(stepBandFactor(z + 0.5)).toBeCloseTo(stepBandFactor(0.5), 6)
    }
  })
})

describe('stair region predicate (spec section C coordinates)', () => {
  it('covers the north flight x[-2560,-1024] y[-128,48] z[48,208]', () => {
    expect(inStairRegion(-1500, -40, 100)).toBe(true)
    expect(inStairRegion(-1500, -200, 100)).toBe(false) // y outside the flight
    expect(inStairRegion(-1500, -40, 300)).toBe(false) // above the flight
    expect(inStairRegion(-900, -40, 100)).toBe(false) // x outside
  })

  it('covers the south flight x[-2560,-1024] y[-960,-128] z[-48,32]', () => {
    expect(inStairRegion(-1500, -500, 0)).toBe(true)
    expect(inStairRegion(-1500, -500, -60)).toBe(false)
    expect(inStairRegion(-1500, -1000, 0)).toBe(false)
  })
})

describe('floor grid (subtle large-tile variation for ground readability)', () => {
  it('is symmetric, bounded, and differs between adjacent 64u tiles', () => {
    const a = floorGridFactor(32, 32)
    const b = floorGridFactor(96, 32)
    expect(a).not.toBeCloseTo(b, 6)
    for (const [x, y] of [
      [32, 32],
      [96, 32],
      [32, 96],
      [160, 224],
    ]) {
      const f = floorGridFactor(x, y)
      expect(f).toBeGreaterThan(0.9)
      expect(f).toBeLessThan(1.1)
    }
    expect(floorGridFactor(32, 32)).toBeCloseTo(floorGridFactor(32 + 128, 32), 6) // 2-tile period
  })
})

describe('shader chunks', () => {
  it('vertex chunk computes a world-position varying; fragment chunk applies both factors', () => {
    expect(proceduralVertexChunk).toContain('vDuzWorld')
    expect(proceduralFragmentChunk).toContain('vDuzWorld')
    expect(proceduralFragmentChunk).toContain('16.0') // the 16u riser band in GLSL
  })
})

// Screenshot QA on the first cut showed 16u banding moire on the tall wall beside the
// north flight: the stair region is a box and the wall stands inside it. The band must
// tag real riser faces (vertical, y-facing, <=17u tall, inside a flight box), not the box.
describe('isRiserFace (per-triangle riser tag)', () => {
  it('tags a vertical y-facing 16u-tall triangle inside the north flight', () => {
    // riser at y=-100, spanning z 64..80, x -2000..-1984
    expect(
      isRiserFace([
        [-2000, -100, 64],
        [-1984, -100, 64],
        [-2000, -100, 80],
      ]),
    ).toBe(true)
  })

  it('rejects tall walls, treads and out-of-region faces', () => {
    // tall wall: same orientation, z extent 200
    expect(
      isRiserFace([
        [-2000, -100, 48],
        [-1984, -100, 48],
        [-2000, -100, 248],
      ]),
    ).toBe(false)
    // tread: horizontal
    expect(
      isRiserFace([
        [-2000, -100, 64],
        [-1984, -100, 64],
        [-2000, -84, 64],
      ]),
    ).toBe(false)
    // sloped ramp face: z extent 16 but not vertical (y varies) - kills the
    // "no y-facing check" mutant
    expect(
      isRiserFace([
        [-2000, -100, 64],
        [-1984, -100, 64],
        [-2000, -84, 80],
      ]),
    ).toBe(false)
    // riser-shaped but outside both flights
    expect(
      isRiserFace([
        [-2000, -500, 100],
        [-1984, -500, 100],
        [-2000, -500, 116],
      ]),
    ).toBe(false)
  })
})
