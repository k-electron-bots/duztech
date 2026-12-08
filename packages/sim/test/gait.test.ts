import { describe, expect, it } from 'vitest'
import { newGaitState, pitchBlend, stepGait, type GaitState } from '../src/gait'
import { DT } from '../src/constants'

// Red-first pins from the reference dll source formulas (player.cpp:9004-9179), written independently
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

// Judge-requested boundary pins (#509): one per surviving mutation class. Expected values are hand-derived
// from player.cpp:9004-9179.
const moveTo = (
  s: GaitState,
  from: [number, number, number],
  to: [number, number, number],
  view: number,
) => {
  stepGait(s, from, view, 0, DT)
  stepGait(s, to, view, 0, DT)
}
describe('gait: boundary pins', () => {
  it('speed gate: exactly 5.0 u/s is moving (not < 5), 4.9 is stationary, 5.5 is moving', () => {
    for (const [speed, moving] of [
      [5.0, true],
      [4.9, false],
      [5.5, true],
    ] as const) {
      const s = newGaitState()
      moveTo(s, [0, 0, 0], [0, (speed * DT * 1e6) / 1e6, 0], 90)
      expect(s.yaw, `speed ${speed}`).toBe(moving ? 90 : 0)
    }
  })
  it('initial yawModifier 0 freeze: offset 60 over 250 ticks leaves yaw 0 AND the modifier unlatched', () => {
    const s = newGaitState()
    still(s, 60, 250)
    expect(s.yaw).toBe(0)
    expect(s.yawModifier).toBe(0)
  })
  it('+-5 latch boundary: 4.99 latches 0.05, exactly 5 does not (strict)', () => {
    const a = newGaitState()
    still(a, 4.99, 1)
    expect(a.yawModifier).toBe(0.05)
    const b = newGaitState()
    still(b, 5, 1)
    expect(b.yawModifier).toBe(0)
    const c = newGaitState()
    still(c, -5, 1)
    expect(c.yawModifier).toBe(0)
  })
  it('+-90 latch boundary: 89 and 90 stay unlatched (yaw 0), 91 latches 3.5 and steps 91*0.035', () => {
    for (const v of [89, 90, -89, -90]) {
      const s = newGaitState()
      still(s, v, 1)
      expect(s.yawModifier, `view ${v}`).toBe(0)
      expect(s.yaw).toBe(0)
    }
    const p = newGaitState()
    still(p, 91, 1)
    expect(p.yawModifier).toBe(3.5)
    expect(p.yaw).toBeCloseTo(3.185, 9)
    const n = newGaitState()
    still(n, -91, 1)
    expect(n.yawModifier).toBe(3.5)
    expect(n.yaw).toBeCloseTo(-3.185, 9)
  })
  it('flip boundary, moving +x (heading 0): view 119/120 no flip, 121 flips yaw -180 and negates movement', () => {
    for (const [view, flips] of [
      [119, false],
      [120, false],
      [121, true],
    ] as const) {
      const s = newGaitState()
      moveTo(s, [0, 0, 0], [0.25, 0, 0], view)
      expect(s.yaw, `view ${view}`).toBe(flips ? -180 : 0)
      expect(s.movement).toBeCloseTo(flips ? -0.25 : 0.25, 12)
    }
  })
  it('flip boundary, other side: view -119/-120 no flip, -121 flips yaw +180 and negates movement', () => {
    for (const [view, flips] of [
      [-119, false],
      [-120, false],
      [-121, true],
    ] as const) {
      const s = newGaitState()
      moveTo(s, [0, 0, 0], [0.25, 0, 0], view)
      expect(s.yaw, `view ${view}`).toBe(flips ? 180 : 0)
      expect(s.movement).toBeCloseTo(flips ? -0.25 : 0.25, 12)
    }
  })
  it('after a flip blend0 uses the shifted offset: view 121 -> offset -59 -> blend0 = trunc(255-clamp(-59/90*128+127))', () => {
    const s = newGaitState()
    moveTo(s, [0, 0, 0], [0.25, 0, 0], 121)
    expect(s.blend0).toBe(211) // 255 - 43.089
  })
  it('pitchBlend boundaries: -46/-45 clamp 255, -44 -> 252; 44 -> 2, 45/46 clamp 0', () => {
    expect(pitchBlend(-46 / 3 - 0.01)).toBe(255)
    expect(pitchBlend(-15)).toBe(255)
    expect(pitchBlend(-14.9)).toBe(252)
    expect(pitchBlend(14.9)).toBe(2)
    expect(pitchBlend(15)).toBe(0)
    expect(pitchBlend(15.1)).toBe(0)
  })
  it('360 seam, diff > 180 shift: yaw 10 view 350 (modifier 3.5) steps -20*0.035 -> 9.3; yaw 350 view 10 -> 350.7', () => {
    const a = newGaitState()
    a.yaw = 10
    a.yawModifier = 3.5
    still(a, 350, 1)
    expect(a.yaw).toBeCloseTo(9.3, 9)
    const b = newGaitState()
    b.yaw = 350
    b.yawModifier = 3.5
    still(b, 10, 1)
    expect(b.yaw).toBeCloseTo(350.7, 9)
  })
  it('360 seam, trailing yaw wrap: 359.9 + 0.1785 wraps to 0.0785; -359.9 - 0.1785 wraps to -0.0785', () => {
    const a = newGaitState()
    a.yaw = 359.9
    a.yawModifier = 3.5
    still(a, 5, 1)
    expect(a.yaw).toBeCloseTo(0.0785, 9)
    const b = newGaitState()
    b.yaw = -359.9
    b.yawModifier = 3.5
    still(b, -5, 1)
    expect(b.yaw).toBeCloseTo(-0.0785, 9)
  })
  it('diff just past 180 takes the short way: view 180.5 from yaw 0 steps -179.5*0.035 = -6.2825', () => {
    const s = newGaitState()
    still(s, 180.5, 1)
    expect(s.yaw).toBeCloseTo(-6.2825, 9)
  })
})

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
    const diff = ((((replay([0, 0, 0], 0) - 37.875 + 180) % 360) + 360) % 360) - 180
    expect(Math.abs(diff)).toBeLessThan(0.001)
  })
})

import { gaitSequence } from '../src/gait'
describe('gait: gaitsequence selection (SetAnimation tail, player.cpp:3133-3170)', () => {
  it('standing: idle 1 at 0, walk 3 above 0, run 4 above 135 (135 itself is walk)', () => {
    expect(gaitSequence(0, false)).toBe(1)
    expect(gaitSequence(0.1, false)).toBe(3)
    expect(gaitSequence(135, false)).toBe(3)
    expect(gaitSequence(135.01, false)).toBe(4)
  })
  it('ducking: crouchidle 2 at 0, crouchrun 5 otherwise', () => {
    expect(gaitSequence(0, true)).toBe(2)
    expect(gaitSequence(1, true)).toBe(5)
  })
})
