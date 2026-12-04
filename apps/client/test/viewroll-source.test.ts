import { describe, expect, it } from 'vitest'
import { strafeRollDegrees } from '../src/viewroll'

// Row 1.162, source-derived. ReGameDLL_CS pm_shared.cpp:2978-3002 PM_CalcRoll, recomputed here:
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
})
