import renderData from '@duztech/sim/src/maps/arena-render.json'
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import {
  applyProcedural,
  BAND_DARK,
  BAND_RANGE,
  STEP_UNITS,
  floorGridFactor,
  inStairRegion,
  isRiserFace,
  proceduralApplyChunk,
  proceduralFragmentChunk,
  proceduralVertexChunk,
  stepBandFactor,
} from '../src/texfx'
import { buildMap } from '../src/world3d'

// #81 PR B (docs/lighting-spec.md section C, Karim ruling): our own procedural
// textures/gradients make stairs, ledges, floors and walls readable under the sun
// model. No bundled textures (ADR 0004): everything is computed from world position.
// Step faces facing north/south get no direct sun, so the stair cue is a gradient
// band per 16u riser - from the texture, not the lighting.

describe('step band (16u risers, spec section C)', () => {
  it('ramps dark to bright across each 16u cell and resets crisply at the break', () => {
    expect(STEP_UNITS).toBe(16)
    expect(BAND_DARK).toBe(0.8)
    expect(BAND_RANGE).toBe(0.24)
    expect(stepBandFactor(0)).toBe(BAND_DARK)
    expect(stepBandFactor(15.999)).toBeCloseTo(BAND_DARK + BAND_RANGE * (15.999 / 16), 9)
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

  it('covers the south flight x[-2560,-1024] y[-960,-128] z[-48,48]', () => {
    expect(inStairRegion(-1500, -500, 0)).toBe(true)
    expect(inStairRegion(-1500, -500, -60)).toBe(false)
    expect(inStairRegion(-1500, -1000, 0)).toBe(false)
  })

  it('pins the exact region bounds', () => {
    // x bounds
    expect(inStairRegion(-2560, -500, 0)).toBe(true)
    expect(inStairRegion(-2560.5, -500, 0)).toBe(false)
    expect(inStairRegion(-1024, -500, 0)).toBe(true)
    expect(inStairRegion(-1023.5, -500, 0)).toBe(false)
    // south flight: y[-960,-128], z[-48,48] - the z upper bound is 48 (not 32) so the
    // top riser at y=-128 spanning z32..48 (centroid z=40) is inside, r1 SHOULD 2
    expect(inStairRegion(-1500, -960, 0)).toBe(true)
    expect(inStairRegion(-1500, -960.5, 0)).toBe(false)
    expect(inStairRegion(-1500, -128, 0)).toBe(true) // shared flight boundary y=-128
    expect(inStairRegion(-1500, -127.5, 0)).toBe(false) // between the flights at z=0
    expect(inStairRegion(-1500, -500, -48)).toBe(true)
    expect(inStairRegion(-1500, -500, -48.5)).toBe(false)
    expect(inStairRegion(-1500, -500, 48)).toBe(true)
    expect(inStairRegion(-1500, -500, 48.5)).toBe(false)
    // north flight: y[-128,48], z[48,208]
    expect(inStairRegion(-1500, 48, 100)).toBe(true)
    expect(inStairRegion(-1500, 48.5, 100)).toBe(false)
    expect(inStairRegion(-1500, 0, 208)).toBe(true)
    expect(inStairRegion(-1500, 0, 208.5)).toBe(false)
    expect(inStairRegion(-1500, 0, 47.5)).toBe(false) // north z lower bound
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

  it('tags the south flight top riser at y=-128 spanning z32..48 (r1 SHOULD 2)', () => {
    // centroid z=40 sits between the old south box (z<=32) and the north box (z>=48);
    // leaving it untagged broke the band visibly at the flight top (flightE_zoom.png)
    for (const x of [-1120, -2560]) {
      expect(
        isRiserFace([
          [x, -128, 32],
          [x + 96, -128, 32],
          [x, -128, 48],
        ]),
      ).toBe(true)
    }
  })

  it('pins the riser-height tolerance at exactly STEP_UNITS + 1', () => {
    const at = (dz: number) =>
      isRiserFace([
        [-2000, -100, 64],
        [-1984, -100, 64],
        [-2000, -100, 64 + dz],
      ])
    expect(at(17)).toBe(true) // 16u riser + 1u seam tolerance
    expect(at(17.5)).toBe(false)
    expect(at(0)).toBe(false) // tread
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

// r1 MUST 1: the floor-grid shader test ran vDuzNormal.z > 0.7 on raw BSP winding with
// DoubleSide materials, so down-wound floor tris (AzGrass 250 of 403) never took the
// grid and the floor was pixel-identical to main (top_cmp.png). abs() makes the test
// winding-independent (top_absfix_v.png). These pins run the real arena data.
describe('arena data (real map triangles)', () => {
  const tris: { tex: string; tri: [number, number, number][] }[] = []
  for (const poly of (renderData as { polys: { t: string; v: number[][] }[] }).polys) {
    const v = poly.v
    for (let i = 1; i < v.length - 1; i++) {
      tris.push({ tex: poly.t, tri: [v[0], v[i], v[i + 1]] as [number, number, number][] })
    }
  }
  const geomNz = (tri: [number, number, number][]) => {
    const a = tri[1].map((c, k) => c - tri[0][k])
    const b = tri[2].map((c, k) => c - tri[0][k])
    const n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
    const len = Math.hypot(n[0], n[1], n[2]) || 1
    return n[2] / len
  }

  it('floor predicate is winding independent over every map triangle', () => {
    expect(proceduralApplyChunk).toContain('abs(vDuzNormal.z)')
    let floors = 0
    for (const { tri } of tris) {
      const up = Math.abs(geomNz(tri)) > 0.7
      const down = Math.abs(geomNz([tri[0], tri[2], tri[1]])) > 0.7 // reversed winding
      expect(down).toBe(up)
      if (up) floors++
    }
    expect(floors).toBe(1897) // 719 up-wound + 1178 down-wound, all now classified alike
  })

  it('the pre-fix signed predicate really did split the floor (bug documentation)', () => {
    let up = 0
    let down = 0
    for (const { tri } of tris) {
      const nz = geomNz(tri)
      if (nz > 0.7) up++
      if (nz < -0.7) down++
    }
    expect(up).toBe(719)
    expect(down).toBe(1178) // AzGrass alone: 153 up vs 250 down (reviewer, top_cmp.png)
  })

  it('riser tag counts match the reviewer measurement plus the r1 gap riser', () => {
    const byTex = new Map<string, number>()
    const levels = new Set<number>()
    let tagged = 0
    for (const { tex, tri } of tris) {
      if (isRiserFace(tri)) {
        tagged++
        byTex.set(tex, (byTex.get(tex) ?? 0) + 1)
        levels.add(Math.min(...tri.map((v) => v[2])))
      }
    }
    // reviewer measured 70 (68 AzGrnd + 2 AzTrim, 15 levels); r1 SHOULD 2 adds the 4 tris
    // of the y=-128 z32..48 riser (a 16th level at z=32 in the south flight)
    expect(tagged).toBe(74)
    expect(byTex.get('AzGrnd')).toBe(72)
    expect(byTex.get('AzTrim')).toBe(2)
    expect(levels.size).toBe(16)
  })
})

// r1 SHOULD 4: 30/47 mutants survived, including all GLSL and world3d wiring (a build
// with no texture effect passed every test). These pins cover the wiring and the
// TS/GLSL twins.
describe('world3d wiring', () => {
  it('applyProcedural is on every solid world material, never on water; aStep is set', () => {
    const scene = new THREE.Scene()
    buildMap(null as never, scene)
    let solid = 0
    let water = 0
    let taggedVerts = 0
    for (const obj of scene.children) {
      if (!(obj instanceof THREE.Mesh)) continue
      const mat = obj.material as THREE.MeshLambertMaterial
      const isWater = mat.transparent === true
      if (isWater) {
        water++
        expect(mat.onBeforeCompile).toBe(THREE.Material.prototype.onBeforeCompile)
      } else {
        solid++
        expect(mat.onBeforeCompile).not.toBe(THREE.Material.prototype.onBeforeCompile)
      }
      const aStep = obj.geometry.getAttribute('aStep')
      expect(aStep).toBeDefined()
      for (let i = 0; i < aStep.count; i++) taggedVerts += aStep.getX(i)
    }
    expect(solid).toBeGreaterThan(0)
    expect(water).toBeGreaterThan(0)
    expect(taggedVerts % 3).toBe(0)
    expect(taggedVerts).toBeGreaterThanOrEqual(74 * 3) // #336: luxel cutting only subdivides riser tris, never drops them
  })

  it('applyProcedural injects the world position, normal, aStep and both factors', () => {
    const mat = new THREE.MeshLambertMaterial()
    applyProcedural(mat)
    const shader = {
      vertexShader: '#include <common>\n#include <beginnormal_vertex>\n#include <begin_vertex>',
      fragmentShader: '#include <common>\n#include <color_fragment>',
    }
    mat.onBeforeCompile(shader as never, null as never)
    expect(shader.vertexShader).toContain('vDuzWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;')
    expect(shader.vertexShader).toContain('vDuzStep = aStep;')
    expect(shader.vertexShader).toContain('attribute float aStep;')
    expect(shader.fragmentShader).toContain('abs(vDuzNormal.z) > 0.7')
    expect(shader.fragmentShader).toContain('duzFloorGrid(vDuzWorld.xy)')
    expect(shader.fragmentShader).toContain('duzStepBand(vDuzWorld.z)')
  })

  it('GLSL twins carry the pinned constants (16u band, 0.80 + 0.24, 64u grid)', () => {
    expect(proceduralFragmentChunk).toContain('0.80 + 0.24 * fract(z / 16.0)')
    expect(proceduralFragmentChunk).toContain('64.0')
    expect(floorGridFactor(0, 0)).toBe(0.96)
    expect(floorGridFactor(64, 0)).toBe(1.04)
  })
})
