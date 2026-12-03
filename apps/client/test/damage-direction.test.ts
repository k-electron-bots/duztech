import { describe, expect, it } from 'vitest'
import { PAIN_FADE_MS, PainCompass, showsPainDirection } from '../src/damage-direction'

// Row 1.41: pain compass. angleDeg is CSS-clockwise: 0 = attacker dead ahead on screen,
// +90 = screen right, -90 = screen left, 180 = behind. viewYaw uses the sim convention
// (degrees, forward = [cos(yaw), sin(yaw)]).
describe('pain compass angles', () => {
  const c = () => new PainCompass()
  it('attacker dead ahead reads 0 under a rotated view', () => {
    const yaw = 37
    const m = c()
    m.addHit(
      1000,
      100 + Math.cos((yaw * Math.PI) / 180) * 50,
      200 + Math.sin((yaw * Math.PI) / 180) * 50,
      100,
      200,
    )
    expect(m.active(1000, yaw)[0].angleDeg).toBeCloseTo(0, 5)
  })
  it('attacker dead behind reads 180 under a rotated view', () => {
    const yaw = 37
    const m = c()
    m.addHit(
      1000,
      100 - Math.cos((yaw * Math.PI) / 180) * 50,
      200 - Math.sin((yaw * Math.PI) / 180) * 50,
      100,
      200,
    )
    expect(Math.abs(m.active(1000, yaw)[0].angleDeg)).toBeCloseTo(180, 5)
  })
  it('attacker on the screen left reads -90, screen right +90', () => {
    const yaw = 37
    const left = c()
    left.addHit(
      1000,
      100 + Math.cos(((yaw + 90) * Math.PI) / 180) * 50,
      200 + Math.sin(((yaw + 90) * Math.PI) / 180) * 50,
      100,
      200,
    )
    expect(left.active(1000, yaw)[0].angleDeg).toBeCloseTo(-90, 5)
    const right = c()
    right.addHit(
      1000,
      100 + Math.cos(((yaw - 90) * Math.PI) / 180) * 50,
      200 + Math.sin(((yaw - 90) * Math.PI) / 180) * 50,
      100,
      200,
    )
    expect(right.active(1000, yaw)[0].angleDeg).toBeCloseTo(90, 5)
  })
  it('the same world hit rotates with the view yaw', () => {
    const m = c()
    m.addHit(1000, 150, 200, 100, 200) // attacker due +x of the victim
    expect(m.active(1000, 0)[0].angleDeg).toBeCloseTo(0, 5) // facing +x: ahead
    expect(m.active(1000, 90)[0].angleDeg).toBeCloseTo(90, 5) // facing +y: attacker is screen right
  })
  it('fades linearly over the window and expires', () => {
    const m = c()
    m.addHit(1000, 150, 200, 100, 200)
    expect(m.active(1000, 0)[0].opacity).toBeCloseTo(1, 5)
    expect(m.active(1000 + PAIN_FADE_MS / 2, 0)[0].opacity).toBeCloseTo(0.5, 5)
    expect(m.active(1000 + PAIN_FADE_MS, 0)).toEqual([])
  })
  it('several hits within the window stack by direction', () => {
    const m = c()
    m.addHit(1000, 150, 200, 100, 200)
    m.addHit(1100, 100, 150, 100, 200)
    const a = m.active(1100, 0)
    expect(a).toHaveLength(2)
    expect(a[0].angleDeg).toBeCloseTo(0, 5)
    expect(a[1].angleDeg).toBeCloseTo(90, 5)
  })
})

describe('showsPainDirection (event filter)', () => {
  it('a hit on me from another player shows', () => {
    expect(showsPainDirection({ t: 'hit', id: 2, target: 1 }, 1)).toBe(true)
  })
  it('a hit on someone else does not', () => {
    expect(showsPainDirection({ t: 'hit', id: 2, target: 3 }, 1)).toBe(false)
  })
  it('self damage does not', () => {
    expect(showsPainDirection({ t: 'hit', id: 1, target: 1 }, 1)).toBe(false)
  })
  it('fall damage has no hit event at all, so it never shows', () => {
    expect(showsPainDirection({ t: 'fall', id: 1 }, 1)).toBe(false)
  })
})
