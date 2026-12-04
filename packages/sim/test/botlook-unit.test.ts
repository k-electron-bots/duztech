import { describe, expect, it } from 'vitest'
import { LOOK_TOLERANCE, keepWalk, lookYaw, newLook, setLook, wrapDeg } from '../src/botlook'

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
})
