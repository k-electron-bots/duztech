import { describe, expect, it } from 'vitest'
import { crosshairGapPx, MIN_GAP_PX } from '../src/crosshair'
import { MUZZLE_FLASH_MS, flashFor, kickOffset, kickDurationMs } from '../src/shot-fx'

// Issue #53 slice 1: crosshair gap follows the sim's real shot cone; muzzle flash and viewmodel kick per shot.
describe('crosshair gap (#53, [U] pixel curve; the cone itself is the sim state)', () => {
  const H = 1080
  const FOV = 90
  it('has a 4 px floor', () => {
    expect(MIN_GAP_PX).toBe(4)
    expect(crosshairGapPx(0, H, FOV)).toBe(4)
    expect(crosshairGapPx(0.001, H, FOV)).toBe(4)
  })
  it('grows monotonically with the cone', () => {
    let prev = 0
    for (const s of [0.01, 0.02, 0.05, 0.1, 0.2, 0.4]) {
      const g = crosshairGapPx(s, H, FOV)
      expect(g).toBeGreaterThanOrEqual(prev)
      prev = g
    }
    expect(crosshairGapPx(0.4, H, FOV)).toBeGreaterThan(crosshairGapPx(0.02, H, FOV))
  })
  it('is cone radians x screen height per radian of vertical fov', () => {
    const spread = 0.1
    const expected = (Math.atan(spread) * H) / ((FOV * Math.PI) / 180)
    expect(crosshairGapPx(spread, H, FOV)).toBeCloseTo(expected, 6)
  })
  it('scales with screen height', () => {
    expect(crosshairGapPx(0.2, 2160, FOV)).toBeCloseTo(2 * crosshairGapPx(0.2, 1080, FOV), 6)
  })
})

describe('muzzle flash (#53, [R] intensities, duration [U])', () => {
  it('M4A1 BRIGHT 512, USP DIM 128, Glock NORMAL 256, AWP NORMAL 256', () => {
    expect(flashFor('m4a1', false)?.intensity).toBe(512)
    expect(flashFor('usp', false)?.intensity).toBe(128)
    expect(flashFor('glock18', false)?.intensity).toBe(256)
    expect(flashFor('awp', false)?.intensity).toBe(256)
  })
  it('bigger for BRIGHT than NORMAL than DIM', () => {
    const s = (id: string) => flashFor(id, false)?.size ?? 0
    expect(s('m4a1')).toBeGreaterThan(s('glock18'))
    expect(s('glock18')).toBeGreaterThan(s('usp'))
  })
  it('a silenced gun has no flash; the knife has none', () => {
    expect(flashFor('m4a1', true)).toBeNull()
    expect(flashFor('usp', true)).toBeNull()
    expect(flashFor('knife', false)).toBeNull()
  })
  it('lasts about 40 ms', () => {
    expect(MUZZLE_FLASH_MS).toBe(40)
  })
})

describe('viewmodel kick (#53, procedural, [U])', () => {
  it('is zero before the shot and after the kick ends', () => {
    expect(kickOffset(-5, 100)).toEqual({ back: 0, up: 0 })
    expect(kickOffset(100, 100)).toEqual({ back: 0, up: 0 })
    expect(kickOffset(5000, 100)).toEqual({ back: 0, up: 0 })
  })
  it('peaks early and eases back within the cycle', () => {
    const early = kickOffset(15, 100)
    const mid = kickOffset(60, 100)
    expect(early.back).toBeGreaterThan(0)
    expect(early.back).toBeGreaterThan(mid.back)
    expect(mid.back).toBeGreaterThan(0)
    expect(early.up).toBeGreaterThan(0)
  })
  it('completes before the next shot is allowed: duration = min(cycle, 300 ms)', () => {
    expect(kickDurationMs('m4a1')).toBe(90) // 9-tick cycle
    expect(kickDurationMs('awp')).toBe(300) // 1.45 s cycle capped
    expect(kickDurationMs('usp')).toBeLessThanOrEqual(150)
  })

  it('peak is at 15% of the duration, and the last millisecond before the end is still inside', () => {
    const peak = kickOffset(15, 100)
    expect(peak.back).toBeCloseTo(3, 6)
    expect(kickOffset(14, 100).back).toBeLessThan(peak.back)
    expect(kickOffset(16, 100).back).toBeLessThan(peak.back)
    const k = 0.7 / 0.85
    expect(kickOffset(30, 100).back).toBeCloseTo(3 * k * k * (3 - 2 * k), 6)
    expect(kickOffset(99.9, 100).back).toBeGreaterThan(0)
    expect(kickOffset(100, 100).back).toBe(0)
  })
})
