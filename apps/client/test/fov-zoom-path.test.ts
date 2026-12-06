import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { weapon } from '@duztech/sim'
import { DEFAULT_FOV } from '../src/look'
import { cameraFovDeg, cameraZoomFovDeg, layoutViewport } from '../src/viewport'

// Row E7 (docs/fidelity-coverage.md List 4), replica side: FOV and zoom AS RENDERED. The FOV
// math is unit-pinned (fov.test.ts: 90 horizontal at 4:3 -> 73.7398 vertical, per-ratio
// horizontal-plus; viewport.test.ts: layout, per-ratio numbers, zoom seams; scope.test.ts:
// zoom cycling, levels, sounds, overlay gating). This file pins the PER-FRAME WIRING: the
// camera's FOV and aspect are re-derived from the latest snapshot every rendered frame
// (main.ts:141, 1141-1146), so a zoom change lands on the next rendered frame with no lerp,
// and the vertical extent stays the 4:3 one at every aspect (V_AdjustFov [R] Xash3D FWGS
// cl_view.c, spec 008).
//
// Zoom LEVELS and their engagement are rig-VERIFIED (row 1.83); the absolute zoom FOV numbers
// stay [R] from the source (the rig fov gate is blocked, row 1.107) - the AWP def list [40,
// 10] is asserted here so these pins track it. Scope overlay and transitions are C-capture,
// derived reference. Classification: replica-side wiring pins + real-path measurement; E7
// stays UNCHECKED.
//
// Expected values below are recomputed by hand from the [R] formula (vertical =
// 2*atan(tan(f/2)*0.75)), not echoed from the implementation:
//   90 -> 73.7398, 40 -> 30.5369, 10 -> 7.5083 (degrees, vertical)
//   horizontal at 16:10: 100.3889 / 47.1880 / 11.9866; at 16:9: 106.2602 / 51.7740 / 13.3071
//
// Mutations this file is known to go red under (demonstrated locally, not committed):
//  - verticalFov 0.75 factor -> 1.0: the vertical-kept pins die at every level.
//  - cameraZoomFovDeg ignoring the level (always 90): the zoom-cycle pins die.
//  - main.ts setting camera.fov without reading the snap level: the wiring source pin dies.

const RAD = Math.PI / 180

const horizontalFovDeg = (cam: THREE.PerspectiveCamera): number => {
  cam.updateProjectionMatrix()
  return (2 * Math.atan(1 / cam.projectionMatrix.elements[0]) * 180) / Math.PI
}

interface Snap {
  weapon: string
  scoped: number
}

// One rendered frame of the main.ts FOV wiring (main.ts:1138-1146): the camera's vertical FOV
// is the zoom FOV of the snapshot's scoped level, or the default when unscoped/dead; the
// aspect is the viewport ratio, re-set every frame.
function applyFrameFov(cam: THREE.PerspectiveCamera, snap: Snap | undefined, aspect: number) {
  if (snap && snap.scoped > 0) {
    cam.fov = cameraZoomFovDeg(weapon(snap.weapon).scope, snap.scoped)
  } else {
    cam.fov = cameraFovDeg(DEFAULT_FOV)
  }
  cam.aspect = aspect
  cam.updateProjectionMatrix()
}

describe('E7 FOV/zoom wiring (source-text pins)', () => {
  const src = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8')
  it('sets the camera FOV from the snapshot zoom level every rendered frame', () => {
    expect(src).toMatch(/camera\.fov = cameraZoomFovDeg\(weapon\(me\.weapon\)\.scope, me\.scoped\)/)
    expect(src).toMatch(/camera\.fov = cameraFovDeg\(DEFAULT_FOV\)/)
  })
  it('sets the camera aspect from the viewport ratio every frame and rebuilds the projection', () => {
    expect(src).toMatch(/camera\.aspect = view\.ratio/)
    expect(src.match(/camera\.updateProjectionMatrix\(\)/g)?.length).toBeGreaterThanOrEqual(3)
  })
  it('the camera starts at the 4:3 default (cameraFovDeg(90), aspect 4/3)', () => {
    expect(src).toMatch(/new THREE\.PerspectiveCamera\(cameraFovDeg\(DEFAULT_FOV\), 4 \/ 3/)
  })
})

describe('E7 FOV and zoom as rendered', () => {
  it('camera vertical FOV per zoom level, from the VERIFIED AWP def [40, 10]', () => {
    expect(weapon('awp').scope).toEqual([40, 10]) // VERIFIED: FOV 90 -> 40 -> 10 -> 90
    const cam = new THREE.PerspectiveCamera(cameraFovDeg(DEFAULT_FOV), 4 / 3, 2, 8000)
    applyFrameFov(cam, { weapon: 'awp', scoped: 0 }, 4 / 3)
    expect(cam.fov).toBeCloseTo(73.7398, 3)
    applyFrameFov(cam, { weapon: 'awp', scoped: 1 }, 4 / 3)
    expect(cam.fov).toBeCloseTo(30.5369, 3)
    applyFrameFov(cam, { weapon: 'awp', scoped: 2 }, 4 / 3)
    expect(cam.fov).toBeCloseTo(7.5083, 3)
  })

  it('vertical extent is kept at every aspect: horizontal-plus at 16:9 and 16:10', () => {
    const cam = new THREE.PerspectiveCamera(cameraFovDeg(DEFAULT_FOV), 4 / 3, 2, 8000)
    for (const [aspect, h90, h40, h10] of [
      [4 / 3, 90, 40, 10],
      [16 / 10, 100.3889, 47.188, 11.9866],
      [16 / 9, 106.2602, 51.774, 13.3071],
    ] as const) {
      applyFrameFov(cam, { weapon: 'awp', scoped: 0 }, aspect)
      expect(cam.fov).toBeCloseTo(73.7398, 3) // vertical unchanged
      expect(horizontalFovDeg(cam)).toBeCloseTo(h90, 3)
      applyFrameFov(cam, { weapon: 'awp', scoped: 1 }, aspect)
      expect(cam.fov).toBeCloseTo(30.5369, 3)
      expect(horizontalFovDeg(cam)).toBeCloseTo(h40, 3)
      applyFrameFov(cam, { weapon: 'awp', scoped: 2 }, aspect)
      expect(cam.fov).toBeCloseTo(7.5083, 3)
      expect(horizontalFovDeg(cam)).toBeCloseTo(h10, 3)
    }
  })

  it('a zoom change lands on the next rendered frame, no lerp; scope-out restores 90 the same frame', () => {
    const cam = new THREE.PerspectiveCamera(cameraFovDeg(DEFAULT_FOV), 4 / 3, 2, 8000)
    const snaps: Snap[] = [
      { weapon: 'awp', scoped: 0 },
      { weapon: 'awp', scoped: 1 },
      { weapon: 'awp', scoped: 2 },
      { weapon: 'awp', scoped: 0 }, // scope out (or death: undefined below)
    ]
    const expected = [73.7398, 30.5369, 7.5083, 73.7398]
    snaps.forEach((snap, i) => {
      applyFrameFov(cam, snap, 4 / 3)
      expect(cam.fov).toBeCloseTo(expected[i] as number, 3) // the full change on this frame
    })
    applyFrameFov(cam, undefined, 4 / 3) // dead / no player: back to the default
    expect(cam.fov).toBeCloseTo(73.7398, 3)
  })

  it('the aspect follows the real viewport layout each frame', () => {
    const cam = new THREE.PerspectiveCamera(cameraFovDeg(DEFAULT_FOV), 4 / 3, 2, 8000)
    // Two real windows through the real layoutViewport: a 4:3-ish and a 16:9 window.
    const a = layoutViewport(1024, 768)
    const b = layoutViewport(1920, 1080)
    applyFrameFov(cam, { weapon: 'awp', scoped: 0 }, a.ratio)
    expect(cam.aspect).toBeCloseTo(4 / 3, 10)
    applyFrameFov(cam, { weapon: 'awp', scoped: 0 }, b.ratio)
    expect(cam.aspect).toBeCloseTo(16 / 9, 10)
    // Vertical FOV unchanged by the aspect switch.
    expect(cam.fov).toBeCloseTo(73.7398, 3)
  })

  it('the unscoped FOV constant is 90 (4:3 horizontal) and RAD conversion is degrees-based', () => {
    expect(DEFAULT_FOV).toBe(90)
    expect(cameraFovDeg(90) * RAD).toBeCloseTo(2 * Math.atan(Math.tan(Math.PI / 4) * 0.75), 10)
  })
})
