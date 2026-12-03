import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import {
  AMBIENT_GROUND,
  AMBIENT_SKY,
  ARENA_BOUNDS,
  makeAmbient,
  makeSun,
  SHADOW_MAP_SIZE,
  SUN_COLOR,
  SUN_DIR,
  SUN_INTENSITY,
} from '../src/lighting'

// Issue #81, docs/lighting-spec.md: ONE directional sun (the reference map has exactly one light
// entity, a light_environment), hard-edged shadow map over the arena bounds, neutral untinted
// ambient with a bounce term so undersides read brighter than shadowed floors, no point/spot
// lights ever. Column A values are measured from the reference BSP; column B is our styling.

describe('lighting model (#81, docs/lighting-spec.md)', () => {
  it('the sun travels +x (from the west) with the spec tilt, unit length', () => {
    expect(SUN_DIR.length()).toBeCloseTo(1, 6)
    expect(SUN_DIR.x).toBeGreaterThan(0.95) // dominantly +x
    expect(SUN_DIR.y).toBeCloseTo(0, 6)
    expect(SUN_DIR.z).toBeLessThan(0) // downward
    // Spec: entity pitch 0, lightmaps consistent with 0-30 degrees; our pick ~15 degrees.
    const elevation = Math.asin(-SUN_DIR.z)
    expect(elevation).toBeGreaterThan(0)
    expect(elevation).toBeLessThan((30 * Math.PI) / 180)
  })

  it('the sun color is the measured lit-wall tint (255, 255, 181)', () => {
    expect(SUN_COLOR.r).toBeCloseTo(1, 3)
    expect(SUN_COLOR.g).toBeCloseTo(1, 3)
    expect(SUN_COLOR.b).toBeCloseTo(181 / 255, 3)
  })

  it('sun intensity honors the measured lit:unlit ratio (~1.8x)', () => {
    expect(SUN_INTENSITY).toBeGreaterThanOrEqual(1.5)
    expect(SUN_INTENSITY).toBeLessThanOrEqual(2.1)
  })

  it('makeSun returns a directional light (never point/spot) aimed along SUN_DIR from outside the arena', () => {
    const sun = makeSun('high')
    expect(sun).toBeInstanceOf(THREE.DirectionalLight)
    const dir = sun.target.position.clone().sub(sun.position).normalize()
    expect(dir.x).toBeCloseTo(SUN_DIR.x, 3)
    expect(dir.y).toBeCloseTo(SUN_DIR.y, 3)
    expect(dir.z).toBeCloseTo(SUN_DIR.z, 3)
    // The light sits outside the arena bounds so the whole map is upstream of it.
    expect(sun.position.x).toBeLessThan(ARENA_BOUNDS.x[0])
  })

  it('shadow quality maps to the spec range (2048-4096) or off; the frustum beats 16u/luxel', () => {
    expect(SHADOW_MAP_SIZE.low).toBe(2048)
    expect(SHADOW_MAP_SIZE.high).toBe(4096)
    expect(makeSun('off').castShadow).toBe(false)
    for (const q of ['low', 'high'] as const) {
      const sun = makeSun(q)
      expect(sun.castShadow).toBe(true)
      expect(sun.shadow.mapSize.x).toBe(SHADOW_MAP_SIZE[q])
      const cam = sun.shadow.camera as THREE.OrthographicCamera
      const worldPerTexel = (cam.right - cam.left) / sun.shadow.mapSize.x
      expect(worldPerTexel).toBeLessThanOrEqual(16) // at least reference lightmap density
      // The frustum must be deep enough to span the arena diagonal from the sun side.
      const diag = Math.hypot(
        ARENA_BOUNDS.x[1] - ARENA_BOUNDS.x[0],
        ARENA_BOUNDS.y[1] - ARENA_BOUNDS.y[0],
        ARENA_BOUNDS.z[1] - ARENA_BOUNDS.z[0],
      )
      expect(cam.far - cam.near).toBeGreaterThanOrEqual(diag)
    }
  })

  it('ambient is untinted (neutral gray shadow floor) with undersides brighter than the sky term', () => {
    const amb = makeAmbient()
    expect(amb).toBeInstanceOf(THREE.HemisphereLight)
    for (const c of [AMBIENT_SKY, AMBIENT_GROUND]) {
      expect(c.r).toBeCloseTo(c.g, 6) // no tint (measured shadow luxels are (7,7,7))
      expect(c.g).toBeCloseTo(c.b, 6)
    }
    // Measured: down-facing surfaces 95 vs shadowed floors 7 - strong bounce from below.
    expect(AMBIENT_GROUND.r).toBeGreaterThan(AMBIENT_SKY.r)
  })
})
