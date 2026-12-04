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
  it('the sun travels +x (from the west) at the ruled 45-degree elevation, unit length', () => {
    expect(SUN_DIR.length()).toBeCloseTo(1, 6)
    expect(SUN_DIR.x).toBeGreaterThan(0.6) // +x (from the west), 45 degrees keeps x == -z
    expect(SUN_DIR.y).toBeCloseTo(0, 6)
    expect(SUN_DIR.z).toBeLessThan(0) // downward
    // Spec: entity pitch 0, lightmaps consistent with 0-30 degrees; our pick ~15 degrees.
    // #85 re-review ruling: 45 degrees (z -0.85..-1.2 per x=1) so shadows read at a
    // glance; the spec's unmeasured 0-30 degree entity tilt yields to visibility.
    const elevation = Math.asin(-SUN_DIR.z / SUN_DIR.length())
    expect(elevation).toBeGreaterThan((40 * Math.PI) / 180)
    expect(elevation).toBeLessThan((51 * Math.PI) / 180)
  })

  it('the sun color is the measured lit-wall tint (255, 255, 181)', () => {
    expect(SUN_COLOR.r).toBeCloseTo(1, 3)
    expect(SUN_COLOR.g).toBeCloseTo(1, 3)
    expect(SUN_COLOR.b).toBeCloseTo(181 / 255, 3)
  })

  it('sun intensity sits in the ruled band for visible cast shadows at 45 degrees', () => {
    // #85 re-review ruling: up to ~2.4 so lit floors read against the ambient-only
    // shadow floor; the 1.8x wall ratio yields to shadow visibility.
    expect(SUN_INTENSITY).toBeGreaterThanOrEqual(1.9)
    expect(SUN_INTENSITY).toBeLessThanOrEqual(2.5)
  })

  it('makeSun returns a directional light (never point/spot) aimed along SUN_DIR from outside the arena', () => {
    const sun = makeSun('high')
    expect(sun).toBeInstanceOf(THREE.DirectionalLight)
    const dir = sun.target.position.clone().sub(sun.position).normalize()
    expect(dir.x).toBeCloseTo(SUN_DIR.x, 3)
    expect(dir.y).toBeCloseTo(SUN_DIR.y, 3)
    expect(dir.z).toBeCloseTo(SUN_DIR.z, 3)
    // The light sits outside the arena bounds so the whole map is upstream of it.
    expect(sun.position.z).toBeGreaterThan(ARENA_BOUNDS.z[1])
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
      // Depth coverage: pinned by the 8-corner light-space test below (the old
      // bounding-sphere diagonal assertion was replaced when the frustum was fitted).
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
    sun.shadow.updateMatrices(sun) // what the renderer does each frame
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
    sun.shadow.updateMatrices(sun) // positions/orients the shadow camera like the renderer
    const cam = sun.shadow.camera as THREE.OrthographicCamera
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

  it('the ?shadowQuality URL param wins over localStorage and the default', () => {
    const g = globalThis as { location?: Location }
    const prev = g.location
    try {
      g.location = { search: '?shadowQuality=off' } as Location
      expect(shadowQuality({ getItem: () => 'high' })).toBe('off')
      g.location = { search: '' } as Location
      expect(shadowQuality({ getItem: () => 'high' })).toBe('high')
      expect(shadowQuality({ getItem: () => null })).toBe('low')
    } finally {
      if (prev === undefined) delete g.location
      else g.location = prev
    }
  })

  it('normalBias sits in the 1-5 band: enough to kill acne, small enough to avoid peter-panning', () => {
    // #85 re-review SHOULD: pin the range, not just > 0. ~2 texels at 2048 (~3u) is the
    // working point; below 1 the acne returns, above 5 shadows detach from their casters.
    expect(makeSun('low').shadow.normalBias).toBeGreaterThanOrEqual(1)
    expect(makeSun('low').shadow.normalBias).toBeLessThanOrEqual(5)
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
    const sun = scene.children.find(
      (c) => c instanceof THREE.DirectionalLight,
    ) as THREE.DirectionalLight
    expect(sun).toBeDefined()
    expect(scene.children).toContain(sun.target)
  })
})
