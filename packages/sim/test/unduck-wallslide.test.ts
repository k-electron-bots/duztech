// Pin tests: coverage rows 1.131 (blocked unduck under a ceiling) and 1.132
// (PM_ClipVelocity wall-slide). Both pin already-ported pm_shared behavior against
// real arena geometry (BSP mirror per 1.105); no replica change is expected.
import { describe, expect, it } from 'vitest'
import { loadArena } from '../src/maps/arena'
import { type UserCmd, newPlayerMove, stepPlayer } from '../src/movement'

const bsp = loadArena().bsp

const run: UserCmd = {
  forward: 1,
  side: 0,
  jump: false,
  duck: false,
  walk: false,
  yaw: 0,
  pitch: 0,
}
const idle: UserCmd = { ...run, forward: 0 }
const duckCmd: UserCmd = { ...idle, duck: true }

// 1.131: the east-ledge header beam (1.105: solid y~537..549 band, top z=264.03) sits
// ~40u under the ledge roof (bottom z=304). Resting ducked on the beam the duck hull
// (36u) fits; a standing hull (72u) would not, so the unduck headroom trace must refuse.
// The spawn starts ALREADY ducked: a standing spawn is startSolid against the roof and
// would pin stuck-in-solid (row 1.133), not a blocked unduck.
const BEAM: [number, number, number] = [-1135, 543, 265] // just over the beam top z=264.03

describe('1.131 blocked unduck under a ceiling', () => {
  it('unduck on the header beam stays ducked: the roof blocks the stand hull', () => {
    const m = newPlayerMove(BEAM)
    m.ducking = true
    m.ducked = true
    for (let i = 0; i < 60; i++) stepPlayer(bsp, m, duckCmd, 250)
    // Resting ducked on the beam: grounded, duck hull 264..300 clear of the 304 roof.
    expect(m.onGround).toBe(true)
    expect(m.ducked).toBe(true)
    const restZ = m.pos[2]
    for (let i = 0; i < 60; i++) stepPlayer(bsp, m, idle, 250)
    // Blocked: the player never stands back up and never moves.
    expect(m.ducked).toBe(true)
    expect(m.ducking).toBe(true)
    expect(m.pos[2]).toBeCloseTo(restZ, 6)
    expect(Math.hypot(m.vel[0], m.vel[1])).toBeCloseTo(0, 1)
  })

  it('control: unduck in the open pit succeeds', () => {
    const m = newPlayerMove([-2300, -416, -64])
    for (let i = 0; i < 30; i++) stepPlayer(bsp, m, idle, 250)
    for (let i = 0; i < 50; i++) stepPlayer(bsp, m, duckCmd, 250)
    expect(m.ducked).toBe(true)
    for (let i = 0; i < 60; i++) stepPlayer(bsp, m, idle, 250)
    expect(m.ducked).toBe(false)
    expect(m.ducking).toBe(false)
  })
})

// 1.132: the arena's west boundary wall face sits at x ≈ -2656 (hull stop
// x = -2655.97). Running at 45° into it, clip velocity must remove the into-wall
// component and preserve the tangential one: |vy| ≈ 250·sin(45°) ≈ 176.78.
const WALL_X = -2655.97
const SLIDE = Math.round(250 * Math.SQRT1_2 * 100) / 100 // 176.78

describe('1.132 PM_ClipVelocity wall-slide', () => {
  it('45° run into the west wall slides along it at 250·sin45', () => {
    const m = newPlayerMove([-2300, -416, -64])
    const cmd: UserCmd = { ...run, yaw: 225 } // 45° into the west wall, sliding south
    let contact = -1
    let contactVy = 0
    let minX = 0
    for (let i = 0; i < 400; i++) {
      stepPlayer(bsp, m, cmd, 250)
      minX = Math.min(minX, m.pos[0])
      if (contact < 0 && m.pos[0] <= WALL_X + 0.06) {
        contact = i
        contactVy = m.vel[1]
      }
      if (contact >= 0) expect(Math.abs(m.vel[0])).toBeLessThan(0.01) // no into-wall speed
    }
    expect(contact).toBeGreaterThan(0)
    expect(minX).toBeGreaterThanOrEqual(WALL_X - 0.05) // never penetrates the wall
    expect(Math.abs(contactVy)).toBeCloseTo(SLIDE, 0) // tangential component preserved at contact
    // Still sliding 100 ticks later (not stuck, not bounced off): moving south, wall-pinned.
    const after = newPlayerMove([-2300, -416, -64])
    for (let i = 0; i < contact + 100; i++) stepPlayer(bsp, after, cmd, 250)
    expect(after.pos[0]).toBeCloseTo(WALL_X, 1)
    expect(after.vel[1]).toBeLessThan(-150) // still sliding at at least the preserved component
    expect(Math.abs(after.vel[0])).toBeLessThan(0.01)
  })

  it('control: head-on run into the same wall stops dead at the same face', () => {
    const m = newPlayerMove([-2300, -416, -64])
    const cmd: UserCmd = { ...run, yaw: 180 }
    for (let i = 0; i < 400; i++) stepPlayer(bsp, m, cmd, 250)
    expect(m.pos[0]).toBeCloseTo(WALL_X, 1)
    expect(m.pos[1]).toBeCloseTo(-416, 1) // no tangential drift without a slide angle
    expect(Math.hypot(m.vel[0], m.vel[1])).toBeCloseTo(0, 1)
  })
})
