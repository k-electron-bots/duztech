import { describe, expect, it } from 'vitest'
import { newGaitState, pitchBlend, stepGait, type GaitState } from '../src/gait'
import { DT } from '../src/constants'

// Red-first pins from the ReGameDLL source formulas (player.cpp:9004-9179), written independently
// of src/gait.ts: expected values are hand-derived from the source, not copied from the port.
const still = (s: GaitState, yaw: number, ticks: number, pitch = 0) => {
  for (let i = 0; i < ticks; i++) stepGait(s, [0, 0, 0], yaw, pitch, DT)
}

describe('gait: spawn state', () => {
  it('starts at gaitYaw 0, zero movement, previous origin (0,0,0)', () => {
    const s = newGaitState()
    expect(s.yaw).toBe(0)
    expect(s.movement).toBe(0)
    expect(s.prevOrigin).toEqual([0, 0, 0])
  })
})

describe('gait: stationary branch', () => {
  it('modifier starts 0: a 30 deg offset (inside +-90, outside +-5) does not move gaitYaw', () => {
    const s = newGaitState()
    still(s, 30, 200)
    expect(s.yaw).toBe(0)
  })
  it('within +-5 the modifier latches 0.05: diff 4 -> step 4*0.01*0.05 = 0.002 < 0.1, zeroed, frozen', () => {
    const s = newGaitState()
    still(s, 4, 10)
    expect(s.yaw).toBe(0)
    expect(s.yawModifier).toBe(0.05)
  })
  it('beyond +-90 the modifier latches 3.5: diff 120 steps 120*0.01*3.5 = 4.2 on the first tick', () => {
    const s = newGaitState()
    still(s, 120, 1)
    expect(s.yawModifier).toBe(3.5)
    expect(s.yaw).toBeCloseTo(4.2, 9)
  })
  it('then converges toward the view yaw and freezes where the step falls under 0.1', () => {
    const s = newGaitState()
    still(s, 120, 400)
    // latch stays 3.5 until flYaw is inside (-5,5), then 0.05 freezes it: the final offset is history dependent
    expect(Math.abs(120 - s.yaw)).toBeLessThan(5)
    const before = s.yaw
    still(s, 120, 50)
    expect(s.yaw).toBe(before)
  })
  it('wraps: diff across the 180 seam takes the short way', () => {
    const s = newGaitState()
    s.yaw = 170
    s.yawModifier = 3.5
    still(s, -170, 1) // diff = -340 -> +20 -> *0.035 = 0.7
    expect(s.yaw).toBeCloseTo(170.7, 9)
  })
})

describe('gait: moving branch', () => {
  it('speed >= 5 u/s sets gaitYaw to the movement heading (atan2 deg)', () => {
    const s = newGaitState()
    stepGait(s, [0, 0, 0], 0, 0, DT)
    stepGait(s, [0, 2.5 * DT * 100 * 0.1, 0], 0, 0, DT) // 0.25u in 0.01s = 25 u/s, +y
    expect(s.yaw).toBeCloseTo(90, 9)
    expect(s.movement).toBeCloseTo(0.25, 9)
  })
  it('speed under 5 u/s counts as stationary', () => {
    const s = newGaitState()
    stepGait(s, [0, 0, 0], 0, 0, DT)
    stepGait(s, [0.04, 0, 0], 0, 0, DT) // 4 u/s
    expect(s.movement).toBe(0)
    expect(s.yaw).toBe(0)
  })
  it('z-only motion is stationary for the yaw (xy zeroed) even at speed', () => {
    const s = newGaitState()
    s.yaw = 33
    stepGait(s, [0, 0, 0], 33, 0, DT)
    stepGait(s, [0, 0, 1], 33, 0, DT)
    expect(s.movement).toBe(0)
  })
  it('walking backward (view 180 off heading) flips gaitYaw by 180 and blend0 centres', () => {
    const s = newGaitState()
    stepGait(s, [0, 0, 0], 180, 0, DT)
    stepGait(s, [0.5, 0, 0], 180, 0, DT) // heading 0, view 180: flYaw 180 > 120
    expect(s.yaw).toBeCloseTo(-180, 9)
    expect(s.blend0).toBe(Math.trunc(255 - 127)) // flYaw 0 -> 127
  })
})

describe('gait: blends', () => {
  it('blend0 = 255 - clamp((aimYaw - gaitYaw)/90*128 + 127): aligned 128, +90 -> 0, -90 -> 255', () => {
    const a = newGaitState()
    still(a, 0, 1)
    expect(a.blend0).toBe(128)
    const b = newGaitState()
    b.yaw = 0
    b.yawModifier = 0
    still(b, 90, 1)
    expect(b.blend0).toBe(0) // 90/90*128+127 = 255 -> 0
    const c = newGaitState()
    still(c, -90, 1)
    expect(c.blend0).toBe(255) // -128+127 = -1 -> 0 -> 255
  })
  it('blend1 = (45 - int(angles.x*3)) * 255/90, clamped 0..255, angles.x = -pitch/3', () => {
    expect(pitchBlend(0)).toBe(127) // 45*255/90 = 127.5 -> 127
    expect(pitchBlend(-10 / 3)).toBe(Math.trunc((45 + 10) * (255 / 90)))
    expect(pitchBlend(-20)).toBe(255)
    expect(pitchBlend(20)).toBe(0)
    const s = newGaitState()
    still(s, 0, 1, 30) // pitch +30 down -> angles.x -10 -> range -30 -> 75*255/90 = 212
    expect(s.blend1).toBe(212)
  })
  it('dt 0 leaves movement 0 and does not touch yaw', () => {
    const s = newGaitState()
    s.yaw = 12
    stepGait(s, [50, 0, 0], 90, 0, 0)
    expect(s.yaw).toBe(12)
    expect(s.movement).toBe(0)
  })
})

// Rig victim pin (measurement lane, gait-y180-d28.trace.txt): the harness teleports the origin in one
// frame, so StudioEstimateGait takes the MOVING branch once (gaityaw = atan2 of the jump), the yaw blend
// flips by 180 when the view is more than 120 off, then the origin is static and the stationary branch freezes it.
describe('gait: rig pin-teleport replay', () => {
  const replay = (from: [number, number, number], view: number) => {
    const s = newGaitState()
    s.prevOrigin = [...from]
    const pin: [number, number, number] = [-1152, -896, -27.9688]
    for (let i = 0; i < 300; i++) stepGait(s, pin, view, 0, DT)
    return s.yaw
  }
  const spawnPre: [number, number, number] = [-1152 - 1216, -896 + 224, -27.9688]
  it('pre-restart heading atan2(-224, 1216) = -10.437: view 0 keeps it, view 180 flips to 169.563', () => {
    expect(replay(spawnPre, 0)).toBeCloseTo(-10.437, 3)
    expect(replay(spawnPre, 180)).toBeCloseTo(169.563, 3)
  })
  it('post-restart prev (0,0,0) -> pin heading -142.125: view 180 keeps it, view 0 flips to 37.875', () => {
    expect(replay([0, 0, 0], 180)).toBeCloseTo(-142.125, 3)
    // the source leaves -322.125 (the stationary wrap only trims |yaw| >= 360): the same angle as 37.875
    const diff = (((replay([0, 0, 0], 0) - 37.875 + 180) % 360) + 360) % 360 - 180
    expect(Math.abs(diff)).toBeLessThan(0.001)
  })
})
