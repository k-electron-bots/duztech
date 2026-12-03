import { describe, expect, it } from 'vitest'
import {
  DEFAULT_FOV,
  MOUSE_SENS_BASE,
  MOUSE_SENS_MULT,
  ZOOM_SENSITIVITY_RATIO,
  applyMouseLook,
  scopedFov,
  zoomSensitivityMultiplier,
} from '../src/look'

// Issue #48, row 1.63 [R] (public client SDK hud.cpp): zoomed sensitivity = base x (fov / 90) x 1.2.
describe('zoom sensitivity (#48)', () => {
  it('constants', () => {
    expect(DEFAULT_FOV).toBe(90)
    expect(ZOOM_SENSITIVITY_RATIO).toBe(1.2)
  })

  it('multiplier is 1 at the default FOV, 0.5333 at 40, 0.1333 at 10', () => {
    expect(zoomSensitivityMultiplier(90)).toBe(1)
    expect(zoomSensitivityMultiplier(40)).toBeCloseTo(0.5333, 4)
    expect(zoomSensitivityMultiplier(10)).toBeCloseTo(0.1333, 4)
  })

  it('scopedFov maps the snapshot zoom level to the weapon FOV list', () => {
    expect(scopedFov([40, 10], 0)).toBe(90)
    expect(scopedFov([40, 10], 1)).toBe(40)
    expect(scopedFov([40, 10], 2)).toBe(10)
    expect(scopedFov(undefined, 1)).toBe(90) // unscopable weapon
    expect(scopedFov([40, 10], 3)).toBe(90) // out of range falls back
  })

  it('mouse delta scales by the multiplier', () => {
    const base = MOUSE_SENS_BASE * MOUSE_SENS_MULT
    expect(applyMouseLook(0, 0, -100, 0, zoomSensitivityMultiplier(40)).yaw).toBeCloseTo(
      100 * base * 0.5333333,
      4,
    )
    expect(applyMouseLook(0, 0, -100, 0, zoomSensitivityMultiplier(10)).yaw).toBeCloseTo(
      100 * base * 0.1333333,
      4,
    )
    expect(applyMouseLook(0, 0, -100, 0, zoomSensitivityMultiplier(90)).yaw).toBeCloseTo(
      100 * base,
      6,
    )
  })

  it('pitch scales the same way at FOV 90, 40 and 10 (derived from the weapon scope list)', () => {
    const base = MOUSE_SENS_BASE * MOUSE_SENS_MULT
    const scope = [40, 10]
    for (const [level, mult] of [
      [0, 1],
      [1, 0.5333333],
      [2, 0.1333333],
    ] as const) {
      const z = zoomSensitivityMultiplier(scopedFov(scope, level))
      expect(z).toBeCloseTo(mult, 6)
      expect(applyMouseLook(0, 0, 0, 100, z).pitch).toBeCloseTo(100 * base * mult, 4)
      expect(applyMouseLook(0, 10, 0, -50, z).pitch).toBeCloseTo(10 - 50 * base * mult, 4)
    }
  })
})
