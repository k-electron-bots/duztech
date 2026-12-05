import { describe, expect, it } from 'vitest'
import {
  LOOK_PRI_LOW,
  LOOK_TOLERANCE,
  inViewCone,
  keepWalk,
  lookYaw,
  newLook,
  setLook,
  wrapDeg,
} from '../src/botlook'

describe('look-at pieces', () => {
  const eye: [number, number, number] = [0, 0, 0]
  it('wraps angles to -180..180', () => {
    expect(wrapDeg(190)).toBeCloseTo(-170)
    expect(wrapDeg(-190)).toBeCloseTo(170)
    expect(wrapDeg(360)).toBeCloseTo(0)
  })
  it('no look set, no yaw', () => {
    expect(lookYaw(newLook(), eye, 0, 2, 0)).toBeNull()
  })
  it('turns toward the spot by at most the turn step, the short way round', () => {
    const l = newLook()
    setLook(l, [0, 100, 0], 100) // straight along +y: yaw 90
    expect(lookYaw(l, eye, 0, 2, 0)).toBeCloseTo(2)
    expect(lookYaw(l, eye, 80, 20, 0)).toBeCloseTo(90) // 10 degrees away: no overshoot
    const m = newLook()
    setLook(m, [0, -100, 0], 100) // yaw -90, from 170 the short way is through 180
    expect(lookYaw(m, eye, 170, 5, 0)).toBeCloseTo(175)
  })
  it('lets go within the tolerance and forgets the spot [R]', () => {
    const l = newLook()
    setLook(l, [100, 0, 0], 100)
    expect(lookYaw(l, eye, LOOK_TOLERANCE - 0.1, 2, 0)).toBeNull()
    expect(l.spot).toBeNull()
    const k = newLook()
    setLook(k, [100, 0, 0], 100)
    expect(lookYaw(k, eye, LOOK_TOLERANCE + 0.1, 20, 0)).not.toBeNull()
  })
  it('drops the look at its deadline [U]', () => {
    const l = newLook()
    setLook(l, [0, 100, 0], 50)
    expect(lookYaw(l, eye, 0, 2, 49)).not.toBeNull()
    expect(lookYaw(l, eye, 0, 2, 50)).toBeNull()
    expect(l.spot).toBeNull()
  })
  it('keeps a copy of the spot', () => {
    const l = newLook()
    const s: [number, number, number] = [1, 2, 3]
    setLook(l, s, 10)
    s[0] = 9
    expect(l.spot).toEqual([1, 2, 3])
    expect(l.until).toBe(10)
  })
  it('keepWalk keeps the world direction for any heading, forward and side', () => {
    const world = (c: { yaw: number; forward: number; side: number }) => {
      const r = (c.yaw * Math.PI) / 180
      return [
        Math.cos(r) * c.forward + Math.sin(r) * c.side,
        Math.sin(r) * c.forward - Math.cos(r) * c.side,
      ]
    }
    for (const c of [
      { yaw: 0, forward: 1, side: 0 },
      { yaw: 70, forward: 0, side: 1 },
      { yaw: -120, forward: -1, side: 0.5 },
      { yaw: 200, forward: 0.3, side: -1 },
    ]) {
      for (const ny of [-90, 0, 33, 180]) {
        const a = world(c)
        const b = world(keepWalk(c, ny))
        expect(b[0]).toBeCloseTo(a[0] as number, 9)
        expect(b[1]).toBeCloseTo(a[1] as number, 9)
        expect(keepWalk(c, ny).yaw).toBe(ny)
      }
    }
  })
  it('holds the view on the spot after arriving, for the hold time, then lets go [R]', () => {
    const l = newLook()
    setLook(l, [100, 0, 0], 1000, 30)
    // arrives at tick 10: facing it within tolerance
    expect(lookYaw(l, eye, 0, 2, 10)).toBe(0)
    expect(l.spot).not.toBeNull()
    expect(lookYaw(l, eye, 0, 2, 39)).toBe(0) // still held
    expect(lookYaw(l, eye, 0, 2, 40)).toBeNull() // hold over
    expect(l.spot).toBeNull()
  })
  it('a hold ends on time even when the spot drifted out of tolerance', () => {
    const l = newLook()
    setLook(l, [100, 0, 0], 1000, 30)
    lookYaw(l, eye, 0, 2, 10)
    expect(lookYaw(l, eye, 40, 2, 40)).toBeNull()
  })
  it('no hold: drops on arrival', () => {
    const l = newLook()
    setLook(l, [100, 0, 0], 1000)
    expect(lookYaw(l, eye, 0, 2, 10)).toBeNull()
  })
  it('after a look the view turns back to the walk at the turn rate, never snapping [U]', () => {
    const l = newLook()
    setLook(l, [0, 100, 0], 5)
    expect(lookYaw(l, eye, 90, 2, 5, 0)).toBe(88) // expired: head home from 90 toward 0
    expect(l.ret).toBe(true)
    expect(lookYaw(l, eye, 88, 2, 6, 0)).toBe(86)
    expect(lookYaw(l, eye, 2, 2, 7, 0)).toBeNull() // within tolerance of home
    expect(l.ret).toBe(false)
    expect(lookYaw(l, eye, 50, 2, 8, 0)).toBeNull() // no look, no return
  })
  it('view cone: 2D, dot > 0.5, so 60 degrees either side [R]', () => {
    const at = (deg: number): [number, number, number] => [
      Math.cos((deg * Math.PI) / 180) * 100,
      Math.sin((deg * Math.PI) / 180) * 100,
      500,
    ]
    expect(inViewCone(0, eye, at(0))).toBe(true)
    expect(inViewCone(0, eye, at(59))).toBe(true)
    expect(inViewCone(0, eye, at(-59))).toBe(true)
    expect(inViewCone(0, eye, at(61))).toBe(false)
    expect(inViewCone(0, eye, at(-61))).toBe(false)
    expect(inViewCone(0, eye, at(180))).toBe(false)
    expect(inViewCone(90, eye, at(100))).toBe(true) // relative to the view yaw
    expect(inViewCone(0, eye, [0, 0, 99])).toBe(false) // straight above: no 2D direction, dot is 0
  })

  describe('per-look angle tolerance (SetLookAt angleTolerance, cs_bot.h:603)', () => {
    it('a look carries the tolerance it was set with: a 10 degree look lets go 7 degrees off', () => {
      const l = newLook()
      setLook(l, [100, 0, 0], 100, 0, LOOK_PRI_LOW, 10)
      expect(l.tolerance).toBe(10)
      expect(lookYaw(l, eye, 7, 20, 0)).toBeNull() // within 10: arrived, nothing to hold
      const k = newLook()
      setLook(k, [100, 0, 0], 100, 0, LOOK_PRI_LOW, 10)
      expect(lookYaw(k, eye, 12, 20, 0)).not.toBeNull() // outside 10: still turning
    })
    it('the default tolerance is 5 degrees (cs_bot.h:603)', () => {
      const l = newLook()
      setLook(l, [100, 0, 0], 100)
      expect(l.tolerance).toBe(LOOK_TOLERANCE)
      expect(lookYaw(l, eye, 7, 20, 0)).not.toBeNull() // 7 is outside 5
      const k = newLook()
      setLook(k, [100, 0, 0], 100)
      expect(lookYaw(k, eye, 3, 20, 0)).toBeNull()
    })
  })
})
