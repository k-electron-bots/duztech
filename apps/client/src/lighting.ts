// Issue #81, docs/lighting-spec.md. Column A = measured from the reference BSP (entity census +
// lightmap analysis, 2026-12-03); column B = our styling choice. The reference arena has exactly
// ONE light entity (a light_environment) and no point/spot lights, so this module creates a sun,
// an ambient term, and nothing else.
import * as THREE from 'three'

/** [B] Direction of travel: +x (from the west, [A] entity yaw 0 and west walls ~1.8x brighter
 * than east) at 65 degrees elevation (#85 r3 ruling, Karim's goal: stairs easier to read).
 * The entity's pitch is 0 and the lightmaps are consistent with 0-30 degrees, but a low sun
 * throws the boundary walls' shadows across most of the floor and at 45 degrees the stair
 * treads sit in wall shadow, flattening each flight into one ambient-only block. At 65
 * degrees a wall shadow is only ~0.47x the wall height, so the treads get direct sun while
 * the y-facing risers stay ambient-dark - the tread/riser contrast reads again. */
export const SUN_DIR = new THREE.Vector3(1, 0, -2.14).normalize()

/** [A] Average luxel RGB on directly lit west walls: (255, 255, 181). */
export const SUN_COLOR = new THREE.Color(1, 1, 181 / 255)

/** [B] 1.8 (#85 r3 ruling: at 65 degrees with the ambient raised, reduce global wall
 * shading). Floor incidence at 65 degrees is sin(65) = 0.91, so 1.8 still lands lit floors
 * well above the ambient-only shadow floor, while the lit:unlit wall ratio falls back
 * toward the measured 1.8x instead of the 2.6x a 2.4 sun would give. */
export const SUN_INTENSITY = 1.8

/** [A] Arena bounds in world units (spec column B shadow coverage box). */
export const ARENA_BOUNDS = {
  x: [-3088, -488],
  y: [-1344, 1152],
  z: [-389, 449],
} as const

/** [A] Shadowed floors read flat neutral (7,7,7): the ambient terms carry no tint. [B] The
 * ground term is much brighter than the sky term so down-facing surfaces read 95-ish against the
 * ~7 shadow floor (strong bounce in the reference). */
export const AMBIENT_SKY = new THREE.Color(0.32, 0.32, 0.32) // #85 r3: up from 0.18 so shadowed floors stay readable
export const AMBIENT_GROUND = new THREE.Color(0.85, 0.85, 0.85)

/** [B] Shadow-map resolution per quality setting; 'off' disables shadows. The reference lightmap
 * runs 1 luxel per 16 units; 2048-4096 texels over the arena diagonal beats that density. */
export const SHADOW_MAP_SIZE = { off: 0, low: 2048, high: 4096 } as const
export type ShadowQuality = keyof typeof SHADOW_MAP_SIZE

/** [B] Depth-slope acne terms, pinned (#85 r3: mutants that changed these survived
 * unguarded). bias shifts the depth compare and carries the whole acne load; normalBias
 * stays 0 - any positive value shifts the depth sample along the surface normal enough to
 * self-shadow every sun-facing vertical face (#85 r4: 17.7% of pixels wrongly darkened on
 * the live build, 3.3% after; no acne, phantom or peter-panning measured at 0). */
export const SHADOW_BIAS = -0.002 // #85 r3: coplanar buried sheets (e.g. -2AzDirt at z=224 under the plateau) tie the deck in the depth pass; -0.002 resolves the ties lit, -0.001 does not
export const SHADOW_NORMAL_BIAS = 0 // #85 r4: >0 self-shadows sun-facing walls; the bias term carries acne

/** [B] Quality toggle (Karim, #81): localStorage 'duzShadowQuality' = off|low|high.
 * Default OFF (Karim, 12-05: in the r4 lighting set the shadows-off shot looked better in every pair; shadow work parked).
 * low and high stay for testing: ?shadowQuality=low|high or localStorage. */
export function shadowQuality(storage?: { getItem(k: string): string | null }): ShadowQuality {
  // #85 re-review SHOULD: ?shadowQuality=off|low|high URL param wins (QA harnesses),
  // then localStorage, then the off default.
  const q =
    typeof globalThis.location === 'undefined'
      ? null
      : new URLSearchParams(globalThis.location.search).get('shadowQuality')
  if (q === 'off' || q === 'low' || q === 'high') return q
  const v = (storage ?? globalThis.localStorage)?.getItem('duzShadowQuality')
  return v === 'off' || v === 'low' || v === 'high' ? v : 'off'
}

/** The arena's center and bounding-sphere radius, for the shadow frustum. */
const CENTER = new THREE.Vector3(
  (ARENA_BOUNDS.x[0] + ARENA_BOUNDS.x[1]) / 2,
  (ARENA_BOUNDS.y[0] + ARENA_BOUNDS.y[1]) / 2,
  (ARENA_BOUNDS.z[0] + ARENA_BOUNDS.z[1]) / 2,
)
/** The one sun, upstream of the arena along -SUN_DIR, with an orthographic shadow frustum that
 * covers the whole arena. Quality 'off' still returns the light, just without casting. */
export function makeSun(quality: ShadowQuality = 'low'): THREE.DirectionalLight {
  const sun = new THREE.DirectionalLight(SUN_COLOR, SUN_INTENSITY)
  // #85 review: fit the ortho frustum to the arena's light-space AABB instead of a
  // bounding sphere (the sphere wasted ~40% of the map on empty diagonal corners).
  // Match the shadow camera's own basis: lookAt(eye, target, up=(0,1,0)) gives
  // z = (eye - target).normalize(), x = cross(up, z), y = cross(z, x).
  const f = SUN_DIR.clone()
  const zAxis = f.clone().negate()
  const r = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), zAxis).normalize()
  const u = new THREE.Vector3().crossVectors(zAxis, r).normalize()
  const corners: THREE.Vector3[] = []
  for (const x of ARENA_BOUNDS.x)
    for (const y of ARENA_BOUNDS.y)
      for (const z of ARENA_BOUNDS.z) corners.push(new THREE.Vector3(x, y, z))
  const proj = (c: THREE.Vector3, axis: THREE.Vector3) => c.clone().sub(CENTER).dot(axis)
  const rs = corners.map((c) => proj(c, r))
  const us = corners.map((c) => proj(c, u))
  const fs = corners.map((c) => proj(c, f))
  const padR = (Math.max(...rs) - Math.min(...rs)) * 0.03
  const padU = (Math.max(...us) - Math.min(...us)) * 0.03
  const dist = Math.max(...fs) + 128 // sun sits upstream of the nearest corner
  sun.position.copy(CENTER).addScaledVector(f, -dist)
  sun.target.position.copy(CENTER)
  sun.castShadow = quality !== 'off'
  const size = SHADOW_MAP_SIZE[quality]
  if (size > 0) {
    sun.shadow.mapSize.set(size, size)
    const cam = sun.shadow.camera
    cam.left = Math.min(...rs) - padR
    cam.right = Math.max(...rs) + padR
    cam.bottom = Math.min(...us) - padU
    cam.top = Math.max(...us) + padU
    cam.near = dist - Math.max(...fs) - 64
    cam.far = dist - Math.min(...fs) + 64
    cam.updateProjectionMatrix()
    sun.shadow.bias = SHADOW_BIAS
    sun.shadow.normalBias = SHADOW_NORMAL_BIAS
  }
  return sun
}

/**
 * #85 review MUST: a DirectionalLight's target lives outside the scene by default, so its
 * matrixWorld never updates and the shadow camera aims at (0,0,0) - outside the arena.
 * Always add the sun, its target and the ambient together.
 */
export function addLights(
  scene: THREE.Scene,
  quality: ShadowQuality = 'low',
): THREE.DirectionalLight {
  const sun = makeSun(quality)
  scene.add(sun, sun.target, makeAmbient())
  return sun
}

/** Neutral hemisphere ambient: brighter from below (bounce) than above, both untinted. */
export function makeAmbient(): THREE.HemisphereLight {
  const amb = new THREE.HemisphereLight(AMBIENT_SKY, AMBIENT_GROUND, 1)
  // #85 r3: a HemisphereLight's sky term comes from its position direction, and three
  // defaults it to +y. The scene is z-up (camera.up is (0,0,1)), so point it at +z or the
  // sky term lights the south wall and the bounce term the north wall.
  amb.position.set(0, 0, 1)
  return amb
}

/** #85 r3 SHOULD: the renderer shadow wiring as a testable function (mutants that flipped
 * shadowMap.enabled or autoUpdate survived unguarded). 'off' is carried by the sun's
 * castShadow, not by disabling the shadow map. */
export function configureShadowMap(renderer: THREE.WebGLRenderer, quality: ShadowQuality): void {
  renderer.shadowMap.enabled = true
  renderer.shadowMap.autoUpdate = quality !== 'low'
}

/** #85 r3: on low the shadow map re-renders every 2nd frame to halve the fill cost. The
 * map itself is static but avatars move, so this is a rate reduction, not a freeze. */
export function shadowMapNeedsUpdate(frame: number, quality: ShadowQuality): boolean {
  return quality !== 'low' || frame % 2 === 0
}

/** #85 r3: avatar castShadow as a testable function (main used to traverse inline). */
export function markShadowCasters(root: THREE.Object3D): void {
  root.traverse((o) => {
    o.castShadow = true // #81: players cast shadows
  })
}
