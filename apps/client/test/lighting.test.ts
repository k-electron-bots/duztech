import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import {
  addLights,
  AMBIENT_GROUND,
  AMBIENT_SKY,
  ARENA_BOUNDS,
  makeAmbient,
  makeSun,
  SHADOW_MAP_SIZE,
  shadowQuality,
  SUN_COLOR,
  SUN_DIR,
  SUN_INTENSITY,
} from '../src/lighting'
import { buildMap } from '../src/world3d'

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

  it('sun intensity is tuned so the Lambert lit:unlit wall ratio renders ~1.8x (measured)', () => {
    // Analytic pin: a vertical wall gets the hemisphere mid-term (sky+ground)/2; the
    // sun-facing (west) wall adds I * sunColor * dot(normal, toLight). Ratio vs the
    // east wall must land at the measured ~1.8x (west 128 vs floors 72 / east 69).
    const ambientWall = (AMBIENT_SKY.r + AMBIENT_GROUND.r) / 2
    const toLight = SUN_DIR.clone().negate()
    const westDot = Math.max(0, new THREE.Vector3(-1, 0, 0).dot(toLight))
    const sunAvg = (SUN_COLOR.r + SUN_COLOR.g + SUN_COLOR.b) / 3
    const ratio = (ambientWall + SUN_INTENSITY * sunAvg * westDot) / ambientWall
    expect(ratio).toBeGreaterThanOrEqual(1.6)
    expect(ratio).toBeLessThanOrEqual(2.0)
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

// PR #85 review: the sun's target must be IN the scene or the shadow camera aims at (0,0,0);
// the frustum must fit the arena in light space; acne needs normalBias; default quality is low.
describe('sun scene wiring and shadow fit (#85 review)', () => {
  it('addLights adds the sun, its target and the ambient to the scene; the shadow camera looks along SUN_DIR', () => {
    const scene = new THREE.Scene()
    const sun = addLights(scene, 'low')
    expect(scene.children).toContain(sun)
    expect(scene.children).toContain(sun.target) // the review bug: target was never added
    expect(scene.children.some((c) => c instanceof THREE.HemisphereLight)).toBe(true)
    scene.updateMatrixWorld(true)
    const fwd = new THREE.Vector3()
    sun.shadow.camera.getWorldDirection(fwd)
    expect(fwd.x).toBeCloseTo(SUN_DIR.x, 2)
    expect(fwd.y).toBeCloseTo(SUN_DIR.y, 2)
    expect(fwd.z).toBeCloseTo(SUN_DIR.z, 2)
  })

  it('the ortho frustum covers all 8 arena corners in light space', () => {
    const scene = new THREE.Scene()
    const sun = addLights(scene, 'low')
    scene.updateMatrixWorld(true)
    const cam = sun.shadow.camera as THREE.OrthographicCamera
    cam.updateMatrixWorld(true)
    const inv = cam.matrixWorld.clone().invert()
    for (const x of ARENA_BOUNDS.x)
      for (const y of ARENA_BOUNDS.y)
        for (const z of ARENA_BOUNDS.z) {
          const p = new THREE.Vector3(x, y, z).applyMatrix4(inv)
          expect(p.x).toBeGreaterThanOrEqual(cam.left)
          expect(p.x).toBeLessThanOrEqual(cam.right)
          expect(p.y).toBeGreaterThanOrEqual(cam.bottom)
          expect(p.y).toBeLessThanOrEqual(cam.top)
          // ortho shadow camera looks down -z; depth is -z, within [near, far]
          expect(-p.z).toBeGreaterThanOrEqual(cam.near)
          expect(-p.z).toBeLessThanOrEqual(cam.far)
        }
  })

  it('normalBias is set so sun-facing faces do not self-shadow (review: acne)', () => {
    expect(makeSun('low').shadow.normalBias).toBeGreaterThan(0)
  })

  it('shadowQuality defaults to low and only parses known values', () => {
    const store = (v: string | null) => ({ getItem: () => v })
    expect(shadowQuality(store(null))).toBe('low')
    expect(shadowQuality(store('ULTRA'))).toBe('low')
    expect(shadowQuality(store('off'))).toBe('off')
    expect(shadowQuality(store('low'))).toBe('low')
    expect(shadowQuality(store('high'))).toBe('high')
  })

  it('buildMap meshes cast and receive shadows, and the scene holds the sun and its target', () => {
    const scene = new THREE.Scene()
    buildMap(null as never, scene)
    const meshes = scene.children.filter((c) => c instanceof THREE.Mesh)
    expect(meshes.length).toBeGreaterThan(0)
    for (const m of meshes) {
      expect(m.castShadow).toBe(true)
      expect(m.receiveShadow).toBe(true)
    }
    const sun = scene.children.find((c) => c instanceof THREE.DirectionalLight) as THREE.DirectionalLight
    expect(sun).toBeDefined()
    expect(scene.children).toContain(sun.target)
  })
})
