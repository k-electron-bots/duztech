import { describe, expect, it } from 'vitest'
import { loadArena } from '../src/maps/arena'
import { type UserCmd, newPlayerMove, stepPlayer } from '../src/movement'

// Permanent pin of the duck-jump replay (coverage row 1.74) against the rig capture. Row 1.74 is
// VERIFIED on the rig; a throwaway replay matched, and this test only pins the port to those
// recorded numbers. It is not new verification: every expected value below is the rig record,
// never recomputed from the sim.
//
// Rig script: player at rest on the corridor floor, standing origin z = -28 (feet z = -64; `pos`
// is feet). Duck held for 110 ticks (frames 700-809) so the player is fully ducked; jump pressed
// on frame 800 only; duck released from frame 810. Frame numbers are rig frame numbers; frame 800
// is the first tick with jump pressed. Reference origin = port pos[2] + 18 while `ducking`,
// +36 after unduck.

const bsp = loadArena().bsp
const START: [number, number, number] = [-2499.99, -987.99, -64]
const cmd = (frame: number): UserCmd => ({
  forward: 0,
  side: 0,
  jump: frame === 800,
  duck: frame >= 700 && frame <= 809,
  walk: false,
  yaw: 0,
  pitch: 0,
})

// [frame, origin z, vz, note]
const ROWS: [number, number, number, string][] = [
  [800, -43.35, 260.32, 'takeoff, ducked'],
  [809, -23.16, 188.32, 'last ducked tick'],
  [810, -21.32, 180.32, 'unducked mid-air'],
  [826, -2.71, 52.32, 'near peak'],
  [840, -3.22, -59.67, 'falling'],
  [857, -24.92, -195.67, ''],
  [858, -27.96, 0.0, 'landed standing'],
]

describe('duck-jump replay (rig capture, row 1.74)', () => {
  it('takeoff to landing matches the recorded origin z and vz on every listed frame', () => {
    const m = newPlayerMove([...START])
    const byFrame = new Map(ROWS.map((r) => [r[0], r]))
    let worstOrigin = 0
    let worstVz = 0
    let worst = ''
    for (let f = 0; f <= 858; f++) {
      stepPlayer(bsp, m, cmd(f), 250)
      // The setup pins: fully ducked (ducked flag set) before the jump frame.
      if (f === 799) {
        expect(m.ducking, 'ducking before jump').toBe(true)
        expect(m.ducked, 'ducked flag before jump').toBe(true)
      }
      // Ducking holds through frame 809 and is cleared from frame 810 (mid-air unduck).
      if (f >= 800 && f <= 809) expect(m.ducking, `ducking frame ${f}`).toBe(true)
      if (f >= 810) expect(m.ducking, `ducking frame ${f}`).toBe(false)
      // Airborne through the arc: still off the ground near the peak and while falling.
      if (f === 826 || f === 840) expect(m.onGround, `airborne frame ${f}`).toBe(false)
      const r = byFrame.get(f)
      if (!r) continue
      const origin = m.pos[2] + (f <= 809 ? 18 : 36)
      const dOrigin = Math.abs(origin - r[1])
      const dVz = Math.abs(m.vel[2] - r[2])
      if (dOrigin > worstOrigin) worstOrigin = dOrigin
      if (dVz > worstVz) {
        worstVz = dVz
        worst = String(f)
      }
    }
    // Landing: frame 858 is on the ground, standing (vz 0, standing origin -27.96 in the rows).
    expect(m.onGround, 'landed on frame 858').toBe(true)
    expect(m.ducked, 'standing after landing').toBe(false)
    expect(worstOrigin).toBeLessThanOrEqual(0.05)
    expect(worstVz, `worst vz frame ${worst}`).toBeLessThanOrEqual(0.05)
  })
})
