import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { DEFAULT_FOV } from '../src/look'
import { cameraFovDeg } from '../src/viewport'

/**
 * Row 1.57 (spec 008): default_fov 90 is the HORIZONTAL FOV at 4:3 and the vertical extent stays the
 * 4:3 one at wider ratios (horizontal-plus), per Xash3D FWGS V_AdjustFov [R]. The camera takes the
 * vertical value. Per-ratio numbers are pinned in viewport.test.ts; this pins the built camera.
 */
const horizontalFovDeg = (cam: THREE.PerspectiveCamera): number => {
  cam.updateProjectionMatrix()
  return (2 * Math.atan(1 / cam.projectionMatrix.elements[0]) * 180) / Math.PI
}

describe('1.57 base FOV and aspect', () => {
  it('default 90 horizontal at 4:3 is 73.74 vertical', () => {
    expect(DEFAULT_FOV).toBe(90)
    expect(cameraFovDeg(DEFAULT_FOV)).toBeCloseTo(73.7398, 3)
  })
  it.each([
    [4 / 3, 90],
    [16 / 10, 100.3893],
    [16 / 9, 106.2602],
  ])('camera at aspect %f has horizontal FOV %f and the same vertical FOV', (aspect, h) => {
    const cam = new THREE.PerspectiveCamera(cameraFovDeg(DEFAULT_FOV), aspect, 2, 8000)
    expect(cam.fov).toBeCloseTo(73.7398, 3)
    expect(horizontalFovDeg(cam)).toBeCloseTo(h, 3)
  })
})
