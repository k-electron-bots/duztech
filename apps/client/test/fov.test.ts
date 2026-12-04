import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { DEFAULT_FOV } from '../src/look'

/**
 * Row 1.57: base FOV and aspect handling. Accept-as-unknown row (no renderer source, no
 * client-pixel oracle): the recorded choice is default_fov 90 with HORIZONTAL-PLUS aspect -
 * the vertical FOV stays fixed and the horizontal FOV widens with the viewport aspect.
 * THREE.PerspectiveCamera.fov is the vertical FOV and its projection derives the horizontal
 * one from it, so constructing the camera with DEFAULT_FOV (main.ts) IS horizontal-plus.
 * These pins keep the recorded choice deliberate: a later renderer change must update the row.
 */
const horizontalFovDeg = (cam: THREE.PerspectiveCamera): number => {
  cam.updateProjectionMatrix()
  // Perspective projection: m[0] = 1 / (aspect * tan(vFov/2)), so hFov = 2 * atan(1 / m[0]).
  return (2 * Math.atan(1 / cam.projectionMatrix.elements[0]) * 180) / Math.PI
}

describe('1.57 base FOV and aspect (accept-as-unknown recorded choice)', () => {
  it('the main camera starts at the default 90 vertical FOV', () => {
    expect(DEFAULT_FOV).toBe(90)
    const cam = new THREE.PerspectiveCamera(DEFAULT_FOV, 16 / 9, 2, 8000)
    expect(cam.fov).toBe(90)
  })
  it('horizontal-plus: the vertical FOV is aspect-independent and horizontal widens', () => {
    const aspects = [4 / 3, 16 / 9, 21 / 9]
    const cams = aspects.map((a) => new THREE.PerspectiveCamera(DEFAULT_FOV, a, 2, 8000))
    // vertical fixed at 90 regardless of aspect
    for (const cam of cams) expect(cam.fov).toBe(90)
    // horizontal: 2 * atan(tan(45) * aspect)
    expect(horizontalFovDeg(cams[0])).toBeCloseTo(2 * Math.atan(4 / 3) * (180 / Math.PI), 5) // 106.26
    expect(horizontalFovDeg(cams[1])).toBeCloseTo(2 * Math.atan(16 / 9) * (180 / Math.PI), 5) // 121.29
    expect(horizontalFovDeg(cams[2])).toBeCloseTo(2 * Math.atan(21 / 9) * (180 / Math.PI), 5) // 133.61
    // and monotonically wider with aspect
    expect(horizontalFovDeg(cams[1])).toBeGreaterThan(horizontalFovDeg(cams[0]))
    expect(horizontalFovDeg(cams[2])).toBeGreaterThan(horizontalFovDeg(cams[1]))
  })
})
