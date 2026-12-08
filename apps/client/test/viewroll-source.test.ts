import { describe, expect, it } from 'vitest'
import { cameraRollRadians, updateViewCamera } from '../src/punch'
import { strafeRollDegrees } from '../src/viewroll'

// Row 1.162, source-derived. The reference source tree, pm_shared.cpp:2978-3002 PM_CalcRoll, recomputed here:
//   side = velocity . right; sign = side < 0 ? -1 : 1; |side| < rollspeed ? |side|*rollangle/rollspeed : rollangle
// and the caller multiplies by 4 (pm_shared.cpp:3059). rollangle 0.65 / rollspeed 200 are [U] defaults.
const RA = 0.65
const RS = 200
const calc = (side: number) => {
  const sign = side < 0 ? -1 : 1
  const a = Math.abs(side)
  return (a < RS ? (a * RA) / RS : RA) * sign * 4
}
// yaw 0: right = (0,-1,0) in the Quake basis (forward +x), so velocity y = -side.
describe('PM_CalcRoll (row 1.162, source)', () => {
  for (const side of [0, 1, 50, 100, 199.99, 200, 250, -1, -50, -199, -200, -250]) {
    it(`side ${side}`, () => {
      expect(strafeRollDegrees(0, 0, [0, -side, 0])).toBeCloseTo(calc(side), 9)
    })
  }
  it('forward speed alone gives no roll, at any yaw', () => {
    for (const yaw of [0, 33, 90, 200]) {
      const r = (yaw * Math.PI) / 180
      expect(
        Math.abs(strafeRollDegrees(yaw, 0, [250 * Math.cos(r), 250 * Math.sin(r), 0])),
      ).toBeLessThan(1e-9)
    }
  })
  // Source: v_angle = cmd viewangles + punchangle, and side = velocity . right(v_angle), so punch yaw
  // rotates the right vector. Pitch does not enter the horizontal right vector. Recomputed independently
  // here from the yaw sum, with a nonzero view pitch and a nonzero punch yaw.
  it('punch yaw and view pitch: roll uses right(view yaw + punch yaw), pitch is ignored', () => {
    const viewYaw = 30
    const punchYaw = 5
    const pitch = 20
    const vel: [number, number, number] = [200, 100, 0]
    const deg = ((viewYaw + punchYaw) * Math.PI) / 180
    const side = vel[0] * Math.sin(deg) + vel[1] * -Math.cos(deg)
    const withPunch = strafeRollDegrees(viewYaw + punchYaw, pitch, vel)
    expect(withPunch).toBeCloseTo(calc(side), 9)
    // pitch alone changes nothing
    expect(strafeRollDegrees(viewYaw + punchYaw, 0, vel)).toBeCloseTo(withPunch, 12)
    expect(strafeRollDegrees(viewYaw + punchYaw, -45, vel)).toBeCloseTo(withPunch, 12)
    // dropping the punch yaw gives a different roll, so the punch is what moved the result
    const noPunch = strafeRollDegrees(viewYaw, pitch, vel)
    const sideNo =
      vel[0] * Math.sin((viewYaw * Math.PI) / 180) - vel[1] * Math.cos((viewYaw * Math.PI) / 180)
    expect(noPunch).toBeCloseTo(calc(sideNo), 9)
    expect(Math.abs(withPunch - noPunch)).toBeGreaterThan(0.05)
  })
  // Wiring: updateViewCamera must feed the PUNCHED yaw (view yaw + punch yaw) to the roll, as the source
  // reads v_angle + punchangle (pm_shared.cpp:2978-3002 caller). Nonzero pitch, punch pitch and punch yaw.
  it('updateViewCamera rolls from the punched yaw with nonzero pitch and punch', () => {
    const rolls: number[] = []
    const cam = {
      position: { x: 0, y: 0, z: 0 },
      lookAt: () => undefined,
      rotateZ: (r: number) => rolls.push(r),
    }
    const vel: [number, number, number] = [200, 100, 0]
    updateViewCamera(cam, { punchPitch: 3, punchYaw: 5, punchRoll: 0 }, 30, 20, 0, vel)
    const deg = (35 * Math.PI) / 180
    const side = vel[0] * Math.sin(deg) - vel[1] * Math.cos(deg)
    const want = cameraRollRadians({ pitch: 0, yaw: 0, roll: calc(side) })
    expect(rolls).toHaveLength(1)
    expect(rolls[0]).toBeCloseTo(want, 9)
    const sideNoPunch =
      vel[0] * Math.sin((30 * Math.PI) / 180) - vel[1] * Math.cos((30 * Math.PI) / 180)
    expect(
      Math.abs(
        (rolls[0] as number) - cameraRollRadians({ pitch: 0, yaw: 0, roll: calc(sideNoPunch) }),
      ),
    ).toBeGreaterThan(1e-3)
  })
})
