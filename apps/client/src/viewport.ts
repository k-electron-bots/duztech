// Reference aspect ratios, bars and FOV (spec 008, rows 1.57 and 1.183). Pure: no DOM.

import { scopedFov } from './look'

export interface RatioDef {
  name: '4:3' | '16:10' | '16:9'
  ratio: number
}
/** The only ratios ever rendered, narrowest first. */
export const REFERENCE_RATIOS: readonly RatioDef[] = [
  { name: '4:3', ratio: 4 / 3 },
  { name: '16:10', ratio: 16 / 10 },
  { name: '16:9', ratio: 16 / 9 },
]

export interface Viewport {
  x: number
  y: number
  width: number
  height: number
  name: RatioDef['name']
  ratio: number
}

/**
 * Largest centered rectangle of the nearest reference ratio (log distance) that fits the window.
 * Wider than 16:9 -> 16:9 pillarbox; taller than 4:3 -> 4:3 letterbox; in between -> nearest
 * ratio with the remainder barred ([U] reading of Karim's wording, spec 008).
 */
export function layoutViewport(winW: number, winH: number): Viewport {
  const w = Math.max(1, Math.floor(winW))
  const h = Math.max(1, Math.floor(winH))
  const r = w / h
  let best = REFERENCE_RATIOS[0] as RatioDef
  let bestD = Number.POSITIVE_INFINITY
  for (const def of REFERENCE_RATIOS) {
    const d = Math.abs(Math.log(r / def.ratio))
    if (d < bestD) {
      bestD = d
      best = def
    }
  }
  let width: number
  let height: number
  if (r > best.ratio) {
    height = h
    width = Math.min(w, Math.round(h * best.ratio))
  } else {
    width = w
    height = Math.min(h, Math.round(w / best.ratio))
  }
  return {
    x: Math.floor((w - width) / 2),
    y: Math.floor((h - height) / 2),
    width,
    height,
    name: best.name,
    ratio: best.ratio,
  }
}

const RAD = Math.PI / 180

/**
 * Vertical FOV (radians) for an engine FOV, which is horizontal at 4:3. [R] Xash3D FWGS
 * cl_view.c V_AdjustFov: the vertical FOV is the one the horizontal FOV has at 640x480 and is
 * kept at every wider ratio (horizontal-plus).
 */
export function verticalFov(fovDeg: number): number {
  return 2 * Math.atan(Math.tan((fovDeg * RAD) / 2) * 0.75)
}

/** Horizontal FOV (radians) at a viewport aspect: 2 * atan(tan(vertical / 2) * aspect). */
export function horizontalFov(fovDeg: number, aspect: number): number {
  return 2 * Math.atan(Math.tan(verticalFov(fovDeg) / 2) * aspect)
}

/** Vertical FOV in degrees, the value three.js PerspectiveCamera.fov takes. */
export function cameraFovDeg(fovDeg: number): number {
  return verticalFov(fovDeg) / RAD
}

/** Camera (vertical) FOV for a snapshot zoom level: the weapon scope list holds 4:3 horizontal FOVs. */
export function cameraZoomFovDeg(scope: number[] | undefined, level: number): number {
  return cameraFovDeg(scopedFov(scope, level))
}
