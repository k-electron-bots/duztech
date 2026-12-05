import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import {
  addLights,
  AMBIENT_GROUND,
  AMBIENT_SKY,
  ARENA_BOUNDS,
  configureShadowMap,
  makeAmbient,
  makeSun,
  markShadowCasters,
  SHADOW_BIAS,
  SHADOW_MAP_SIZE,
  SHADOW_NORMAL_BIAS,
  shadowMapNeedsUpdate,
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
  it('the sun travels +x (from the west) at the ruled 65-degree elevation, unit length', () => {
    expect(SUN_DIR.length()).toBeCloseTo(1, 6)
    expect(SUN_DIR.x).toBeGreaterThan(0.3) // +x (from the west); at 65 degrees x = cos(65)
    expect(SUN_DIR.y).toBeCloseTo(0, 6)
    expect(SUN_DIR.z).toBeLessThan(0) // downward
    // Spec: entity pitch 0, lightmaps consistent with 0-30 degrees; our pick ~15 degrees.
    // #85 r2 ruling: 45 degrees. #85 r3 ruling (Karim's goal: stairs easier to read): ~65
    // degrees. At 45 the boundary walls throw shadows over the stair treads and the flight
    // flattens into one ambient-only block; at 65 a wall shadow is only ~0.47x its height,
    // the treads get direct sun and the risers (y-facing, never sunlit) stay ambient-dark,
    // which restores the tread/riser contrast the shadows-off shot has.
    const elevation = Math.asin(-SUN_DIR.z / SUN_DIR.length())
    expect(elevation).toBeGreaterThan((60 * Math.PI) / 180)
    expect(elevation).toBeLessThan((70 * Math.PI) / 180)
  })

  it('the sun color is the measured lit-wall tint (255, 255, 181)', () => {
    expect(SUN_COLOR.r).toBeCloseTo(1, 3)
    expect(SUN_COLOR.g).toBeCloseTo(1, 3)
    expect(SUN_COLOR.b).toBeCloseTo(181 / 255, 3)
  })

  it('sun intensity sits in the ruled band for readable stairs and floors at 65 degrees', () => {
    // #85 r3 ruling: raise the sun to ~65 degrees, push ambient up, and reduce global
    // wall shading. At 65 degrees floor incidence is sin(65) = 0.91, so a lower sun
    // plus higher ambient keeps lit floors bright while the lit:unlit wall ratio falls
    // back toward the measured 1.8x (less global wall shading).
    expect(SUN_INTENSITY).toBe(1.8) // #85 r4 SHOULD: pin exactly, not a band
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
    // #85 r3 ruling: ambient up so shadowed floors stay readable (~0.3 sky term).
    expect(AMBIENT_SKY.r).toBeGreaterThanOrEqual(0.25)
    expect(AMBIENT_SKY.r).toBeLessThanOrEqual(0.45)
  })

  it('the hemisphere shines down the z axis (the scene is z-up, three defaults to y-up)', () => {
    // A HemisphereLight's sky term comes from its position direction; without this the
    // 'sky' would light the south wall and the 'ground bounce' the north wall.
    const amb = makeAmbient()
    expect(amb.position.x).toBe(0)
    expect(amb.position.y).toBe(0)
    expect(amb.position.z).toBeGreaterThan(0)
  })
})

// #85 r3 SHOULD: pin the wiring the mutation run found unguarded - renderer.shadowMap.enabled,
// avatar castShadow, the half-rate update gate, and the shadow bias values.
describe('shadow wiring pins (#85 r3)', () => {
  it('makeSun pins bias and normalBias to the tuned values', () => {
    const sun = makeSun('low')
    expect(sun.shadow.bias).toBe(SHADOW_BIAS)
    expect(sun.shadow.normalBias).toBe(SHADOW_NORMAL_BIAS)
    // Coplanar buried sheets (e.g. the -2AzDirt polys at exactly z=224 under the plateau
    // deck) tie the deck in the shadow-depth pass and phantom-shadow the whole plateau at the
    // r3 sun angle. -0.002 (about 4 world units over the shadow-camera range) resolves the
    // ties as lit; -0.001 still leaves the plateau dark (measured top-down mean luma 69 vs
    // 125, r3 bias sweep 2026-12-03).
    expect(SHADOW_BIAS).toBe(-0.002)
    // #85 r4 review (measured on the live build): any normalBias > 0 shifts the depth sample
    // along the surface normal enough that every SUN-FACING vertical face fails its own depth
    // test and renders fully shadowed (17.7% of pixels wrongly darkened on the A/E strip and
    // spawn-A pano; 3.3% after the fix). The -0.002 bias alone carries the acne load; no acne,
    // no phantom floor shadow and no peter-panning measured at normalBias 0.
    expect(SHADOW_NORMAL_BIAS).toBe(0)
  })

  it('configureShadowMap always enables the shadow map; low goes manual, high stays auto', () => {
    const renderer = { shadowMap: {} } as unknown as THREE.WebGLRenderer
    configureShadowMap(renderer, 'low')
    expect(renderer.shadowMap.enabled).toBe(true)
    expect(renderer.shadowMap.autoUpdate).toBe(false)
    configureShadowMap(renderer, 'high')
    expect(renderer.shadowMap.enabled).toBe(true)
    expect(renderer.shadowMap.autoUpdate).toBe(true)
    configureShadowMap(renderer, 'off')
    expect(renderer.shadowMap.enabled).toBe(true) // the sun's castShadow=false carries 'off'
  })

  it('shadowMapNeedsUpdate alternates frames on low, always updates on high', () => {
    expect(shadowMapNeedsUpdate(0, 'low')).toBe(true)
    expect(shadowMapNeedsUpdate(1, 'low')).toBe(false)
    expect(shadowMapNeedsUpdate(2, 'low')).toBe(true)
    expect(shadowMapNeedsUpdate(3, 'low')).toBe(false)
    // high: avatars move, every frame updates; off: value ignored by the caller.
    expect(shadowMapNeedsUpdate(0, 'high')).toBe(true)
    expect(shadowMapNeedsUpdate(1, 'high')).toBe(true)
    expect(shadowMapNeedsUpdate(57, 'high')).toBe(true)
  })

  it('markShadowCasters flags every mesh in an avatar subtree', () => {
    const g = new THREE.Group()
    const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial())
    const child = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial())
    m.add(child)
    g.add(m)
    markShadowCasters(g)
    expect(m.castShadow).toBe(true)
    expect(child.castShadow).toBe(true)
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
      expect(shadowQuality({ getItem: () => null })).toBe('off')
    } finally {
      if (prev === undefined) delete g.location
      else g.location = prev
    }
  })

  it('normalBias is exactly 0: the bias term carries acne; normalBias self-shadows sun-facing walls', () => {
    // #85 r4 review: with normalBias 3 every west-facing (sun-facing) wall rendered as ambient
    // though lit with shadows off; 0 fixes it with no measured acne or peter-panning, and the
    // coplanar-tie fix lives in SHADOW_BIAS -0.002 (r3), not in normalBias.
    expect(makeSun('low').shadow.normalBias).toBe(0)
    expect(makeSun('high').shadow.normalBias).toBe(0)
  })

  it('shadowQuality defaults to off (Karim 12-05) and only parses known values', () => {
    const store = (v: string | null) => ({ getItem: () => v })
    expect(shadowQuality(store(null))).toBe('off')
    expect(shadowQuality(store('ULTRA'))).toBe('off')
    expect(shadowQuality(store('off'))).toBe('off')
    expect(shadowQuality(store('low'))).toBe('low')
    expect(shadowQuality(store('high'))).toBe('high')
  })

  it('buildMap meshes receive shadows and the scene holds the sun and its target', () => {
    const scene = new THREE.Scene()
    buildMap(null as never, scene)
    const meshes = scene.children.filter((c) => c instanceof THREE.Mesh)
    expect(meshes.length).toBeGreaterThan(0)
    for (const m of meshes) {
      expect(m.receiveShadow).toBe(true)
    }
    expect(meshes.some((m) => m.castShadow)).toBe(true)
    const sun = scene.children.find(
      (c) => c instanceof THREE.DirectionalLight,
    ) as THREE.DirectionalLight
    expect(sun).toBeDefined()
    expect(scene.children).toContain(sun.target)
  })

  it('#85 r5 S1: water (!) sheets never cast - a casting water surface darkened the pool bed', () => {
    const scene = new THREE.Scene()
    buildMap(null as never, scene)
    const meshes = scene.children.filter((c) => c instanceof THREE.Mesh) as THREE.Mesh[]
    const water = meshes.filter((m) => (m.material as THREE.MeshLambertMaterial).transparent)
    expect(water.length).toBeGreaterThan(0) // the pool sheet exists in the arena
    for (const m of water) {
      expect(m.castShadow).toBe(false)
      expect(m.receiveShadow).toBe(true)
    }
    // non-water geometry still casts
    const solid = meshes.filter((m) => !(m.material as THREE.MeshLambertMaterial).transparent)
    expect(solid.every((m) => m.castShadow)).toBe(true)
  })
})

// #85 r4 SHOULD: main.ts is not importable in tests, so pin the two shadow calls by source
// text - a mutation that drops either line dies here.
describe('main.ts shadow wiring pins (#85 r4)', () => {
  const mainSrc = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8')
  it('main.ts configures the shadow map and gates per-frame updates through lighting.ts', () => {
    expect(mainSrc).toContain('configureShadowMap(renderer')
    expect(mainSrc).toContain('renderer.shadowMap.needsUpdate = shadowMapNeedsUpdate(')
  })
  it('main.ts marks avatar meshes as shadow casters (#85 r5 S3: dropping the call survived 29 mutants)', () => {
    expect(mainSrc).toContain('markShadowCasters(g)')
  })

  it('defaults to shadows off (Karim 12-05): no argument means no casting', () => {
    expect(makeSun().castShadow).toBe(false)
    expect(addLights(new THREE.Scene()).castShadow).toBe(false)
  })
})
