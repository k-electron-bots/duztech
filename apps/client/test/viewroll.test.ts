import { describe, expect, it } from 'vitest'
import { ROLL_ANGLE, ROLL_SPEED, ROLL_VIEW_SCALE, strafeRollDegrees } from '../src/viewroll'

// Row 1.162. Formula is source-read (PM_CalcRoll x 4); the two cvar values are [U] recalled defaults.
describe('strafeRollDegrees (row 1.162)', () => {
  it('constants: rollangle 0.65 and rollspeed 200 [U], view scale 4 [R]', () => {
    expect(ROLL_ANGLE).toBe(0.65)
    expect(ROLL_SPEED).toBe(200)
    expect(ROLL_VIEW_SCALE).toBe(4)
  })

  it('standing still gives no roll', () => {
    expect(strafeRollDegrees(0, 0, [0, 0, 0])).toBe(0)
  })

  it('pure forward motion gives no roll', () => {
    expect(strafeRollDegrees(0, 0, [250, 0, 0])).toBeCloseTo(0, 10)
  })

  it('full-speed right strafe reaches rollangle x 4 = 2.6 degrees (yaw 0: right = -y)', () => {
    expect(strafeRollDegrees(0, 0, [0, -250, 0])).toBeCloseTo(2.6, 10)
  })

  it('left strafe is the mirror (negative)', () => {
    expect(strafeRollDegrees(0, 0, [0, 250, 0])).toBeCloseTo(-2.6, 10)
  })

  it('scales linearly below rollspeed: 100 u/s side = half of 2.6', () => {
    expect(strafeRollDegrees(0, 0, [0, -100, 0])).toBeCloseTo(1.3, 10)
  })

  it('saturates at and above rollspeed (200 and 400 u/s both 2.6)', () => {
    expect(strafeRollDegrees(0, 0, [0, -200, 0])).toBeCloseTo(2.6, 10)
    expect(strafeRollDegrees(0, 0, [0, -400, 0])).toBeCloseTo(2.6, 10)
  })

  it('uses the side component relative to the view yaw', () => {
    // yaw 90 (facing +y): right = +x
    expect(strafeRollDegrees(90, 0, [250, 0, 0])).toBeCloseTo(2.6, 10)
    // diagonal run at 45 deg off the view: side = 250 sin45 = 176.78 -> 176.78/200 x 2.6
    const side = 250 * Math.sin(Math.PI / 4)
    expect(strafeRollDegrees(0, 0, [250 * Math.cos(Math.PI / 4), -side, 0])).toBeCloseTo(
      (side / 200) * 2.6,
      10,
    )
  })

  it('vertical velocity and pitch do not change the side component', () => {
    expect(strafeRollDegrees(0, 45, [0, -100, -500])).toBeCloseTo(1.3, 10)
  })
})
