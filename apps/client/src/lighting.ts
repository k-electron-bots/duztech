// Issue #81, docs/lighting-spec.md. Column A = measured from the reference BSP (entity census +
// lightmap analysis, 2026-12-03); column B = our styling choice. The reference arena has exactly
// ONE light entity (a light_environment) and no point/spot lights, so this module creates a sun,
// an ambient term, and nothing else.
import * as THREE from 'three'

/** [B] Direction of travel: +x (from the west, [A] entity yaw 0 and west walls ~1.8x brighter
 * than east) with a slight downward tilt (~15 degrees) so shadow lengths stay readable. The
 * entity's pitch is 0 and the lightmaps are consistent with 0-30 degrees; the exact elevation is
 * the spec's one unmeasured value. */
export const SUN_DIR = new THREE.Vector3(1, 0, -0.25).normalize()

/** [A] Average luxel RGB on directly lit west walls: (255, 255, 181). */
export const SUN_COLOR = new THREE.Color(1, 1, 181 / 255)

/** [B] Tuned so directly lit surfaces read ~1.8x ambient-lit ones, the measured ratio
 * (west walls 128 vs floors 72, east walls 69). */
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
export const AMBIENT_SKY = new THREE.Color(0.25, 0.25, 0.25)
export const AMBIENT_GROUND = new THREE.Color(0.85, 0.85, 0.85)

/** [B] Shadow-map resolution per quality setting; 'off' disables shadows. The reference lightmap
 * runs 1 luxel per 16 units; 2048-4096 texels over the arena diagonal beats that density. */
export const SHADOW_MAP_SIZE = { off: 0, low: 2048, high: 4096 } as const
export type ShadowQuality = keyof typeof SHADOW_MAP_SIZE

/** [B] Quality toggle (Karim, #81): localStorage 'duzShadowQuality' = off|low|high, default high. */
export function shadowQuality(storage?: { getItem(k: string): string | null }): ShadowQuality {
  const v = (storage ?? globalThis.localStorage)?.getItem('duzShadowQuality')
  return v === 'off' || v === 'low' || v === 'high' ? v : 'high'
}

/** The arena's center and bounding-sphere radius, for the shadow frustum. */
const CENTER = new THREE.Vector3(
  (ARENA_BOUNDS.x[0] + ARENA_BOUNDS.x[1]) / 2,
  (ARENA_BOUNDS.y[0] + ARENA_BOUNDS.y[1]) / 2,
  (ARENA_BOUNDS.z[0] + ARENA_BOUNDS.z[1]) / 2,
)
const RADIUS =
  Math.hypot(
    ARENA_BOUNDS.x[1] - ARENA_BOUNDS.x[0],
    ARENA_BOUNDS.y[1] - ARENA_BOUNDS.y[0],
    ARENA_BOUNDS.z[1] - ARENA_BOUNDS.z[0],
  ) / 2

/** The one sun, upstream of the arena along -SUN_DIR, with an orthographic shadow frustum that
 * covers the whole arena. Quality 'off' still returns the light, just without casting. */
export function makeSun(quality: ShadowQuality = 'high'): THREE.DirectionalLight {
  const sun = new THREE.DirectionalLight(SUN_COLOR, SUN_INTENSITY)
  sun.position.copy(CENTER).addScaledVector(SUN_DIR, -RADIUS * 2)
  sun.target.position.copy(CENTER)
  sun.castShadow = quality !== 'off'
  const size = SHADOW_MAP_SIZE[quality]
  if (size > 0) {
    sun.shadow.mapSize.set(size, size)
    const cam = sun.shadow.camera
    cam.left = -RADIUS
    cam.right = RADIUS
    cam.top = RADIUS
    cam.bottom = -RADIUS
    cam.near = RADIUS / 2
    cam.far = RADIUS * 4
    cam.updateProjectionMatrix()
    sun.shadow.bias = -0.0005 // tame surface acne on the hard-edged look
  }
  return sun
}

/** Neutral hemisphere ambient: brighter from below (bounce) than above, both untinted. */
export function makeAmbient(): THREE.HemisphereLight {
  return new THREE.HemisphereLight(AMBIENT_SKY, AMBIENT_GROUND, 1)
}
