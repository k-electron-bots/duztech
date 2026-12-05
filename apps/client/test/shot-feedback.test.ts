import { describe, expect, it } from 'vitest'
import { MIN_GAP_PX, crosshairGapPx, crosshairVisible } from '../src/crosshair'
import {
  deployMs,
  FirePredictor,
  MUZZLE_FLASH_MS,
  flashFor,
  kickDurationMs,
  kickOffset,
} from '../src/shot-fx'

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

describe('crosshair visibility and bad input (#53)', () => {
  it('visible only when alive and not scoped', () => {
    expect(crosshairVisible({ alive: true, scoped: 0 })).toBe(true)
    expect(crosshairVisible({ alive: true, scoped: 1 })).toBe(false)
    expect(crosshairVisible({ alive: true, scoped: 2 })).toBe(false)
    expect(crosshairVisible({ alive: false, scoped: 0 })).toBe(false)
    expect(crosshairVisible(undefined)).toBe(false)
  })
  it('a non-finite or negative spread falls back to the minimum gap', () => {
    expect(crosshairGapPx(Number.NaN, 1080, 90)).toBe(MIN_GAP_PX)
    expect(crosshairGapPx(Number.POSITIVE_INFINITY, 1080, 90)).toBe(MIN_GAP_PX)
    expect(crosshairGapPx(-1, 1080, 90)).toBe(MIN_GAP_PX)
  })
})

describe('own-shot feedback is predicted on local fire, deduped against the server event (#53)', () => {
  const me = (
    o: Partial<{
      alive: boolean
      weapon: string
      ammo: number
      reloading: boolean
      burst: boolean
    }> = {},
  ) => ({
    alive: true,
    weapon: 'm4a1',
    ammo: 30,
    reloading: false,
    ...o,
  })
  const ready = (p: FirePredictor, t = 0) => p.predict(t, false, false, me()) // registers the weapon, starts the deploy gate
  it('fires on the local click, with no server round trip', () => {
    const p = new FirePredictor()
    ready(p)
    expect(p.predict(deployMs('m4a1') + 1, true, true, me())).toBe(true)
  })
  it('the server shot event that follows does not play it a second time', () => {
    const p = new FirePredictor()
    ready(p)
    expect(p.predict(1000, true, true, me())).toBe(true)
    expect(p.confirm(1090)).toBe(false)
    expect(p.confirm(1200)).toBe(true) // a shot we did not predict is still shown
  })
  it('never on a dry gun, while reloading, dead, or during the deploy gate', () => {
    const p = new FirePredictor()
    ready(p)
    expect(p.predict(100, true, true, me())).toBe(false) // deploying
    expect(p.predict(1000, true, true, me({ ammo: 0 }))).toBe(false)
    expect(p.predict(1000, true, true, me({ reloading: true }))).toBe(false)
    expect(p.predict(1000, true, true, me({ alive: false }))).toBe(false)
    expect(p.predict(1000, false, false, me())).toBe(false) // not firing
    expect(p.predict(1000, true, true, undefined)).toBe(false)
  })
  it('respects the fire cycle: M4A1 9 ticks, not faster', () => {
    const p = new FirePredictor()
    ready(p)
    expect(p.predict(1000, true, true, me())).toBe(true)
    expect(p.predict(1050, true, false, me())).toBe(false)
    expect(p.predict(1090, true, false, me())).toBe(true)
  })
  it('predicted shots not yet confirmed count against the magazine', () => {
    const p = new FirePredictor()
    ready(p)
    expect(p.predict(1000, true, true, me({ ammo: 1 }))).toBe(true)
    expect(p.predict(1100, true, false, me({ ammo: 1 }))).toBe(false)
  })
  it('a semi gun needs a fresh press, an auto gun fires while held', () => {
    const p = new FirePredictor()
    ready(p)
    expect(p.predict(1000, true, true, me({ weapon: 'usp' }))).toBe(false) // weapon switch restarts the deploy gate
    const q = new FirePredictor()
    ready(q)
    q.predict(1000, false, false, me({ weapon: 'usp' }))
    expect(q.predict(1000 + deployMs('m4a1') + 10, true, false, me({ weapon: 'usp' }))).toBe(false)
    expect(q.predict(1000 + deployMs('m4a1') + 10, true, true, me({ weapon: 'usp' }))).toBe(true)
  })
  it('an unconfirmed prediction expires instead of swallowing a later real shot', () => {
    const p = new FirePredictor()
    ready(p)
    expect(p.predict(1000, true, true, me())).toBe(true)
    expect(p.confirm(3000)).toBe(true)
  })
})

describe('predictor gates (#55 review)', () => {
  const me = (
    o: Partial<{
      alive: boolean
      weapon: string
      ammo: number
      reloading: boolean
      silenced: boolean
    }> = {},
  ) => ({
    alive: true,
    weapon: 'm4a1',
    ammo: 30,
    reloading: false,
    silenced: false,
    ...o,
  })
  it('no feedback during the round freeze', () => {
    const p = new FirePredictor()
    p.predict(0, false, false, me())
    expect(p.predict(5000, true, true, me(), true)).toBe(false)
    expect(p.predict(5001, true, true, me(), false)).toBe(true)
  })
  it('deploy gate is per weapon: AWP 1.45 s, default 0.75 s', () => {
    expect(deployMs('awp')).toBe(1450)
    expect(deployMs('m4a1')).toBe(750)
    const p = new FirePredictor()
    p.predict(0, false, false, me({ weapon: 'awp' }))
    expect(p.predict(1400, true, true, me({ weapon: 'awp' }))).toBe(false)
    expect(p.predict(1460, true, true, me({ weapon: 'awp' }))).toBe(true)
  })
  it('a silencer toggle blocks firing for the toggle time (M4A1 2.0 s, USP 3.0 s)', () => {
    const p = new FirePredictor()
    p.predict(0, false, false, me())
    expect(p.predict(1000, false, false, me({ silenced: true }))).toBe(false) // toggle seen
    expect(p.predict(2900, true, true, me({ silenced: true }))).toBe(false)
    expect(p.predict(3100, true, true, me({ silenced: true }))).toBe(true)
    const q = new FirePredictor()
    q.predict(0, false, false, me({ weapon: 'usp' }))
    q.predict(1000, false, false, me({ weapon: 'usp', silenced: true }))
    expect(q.predict(3900, true, true, me({ weapon: 'usp', silenced: true }))).toBe(false)
    expect(q.predict(4100, true, true, me({ weapon: 'usp', silenced: true }))).toBe(true)
  })
})

describe('Glock burst prediction (#58 review)', () => {
  const glock = (ammo = 30) => ({
    alive: true,
    weapon: 'glock18',
    ammo,
    reloading: false,
    burst: true,
  })
  const readyGlock = (p: FirePredictor, t = 0) => p.predict(t, false, false, glock())
  it('one burst press predicts all three rounds locally, follow-ups 10 ms apart', () => {
    const p = new FirePredictor()
    readyGlock(p)
    const t = deployMs('glock18') + 1
    expect(p.predict(t, true, true, glock())).toBe(true)
    expect(p.takeFollowUps()).toEqual([10, 20])
    expect(p.takeFollowUps()).toEqual([]) // drained
    // all three rounds were predicted, so the three server events confirm silently
    expect(p.confirm(t + 400)).toBe(false)
    expect(p.confirm(t + 410)).toBe(false)
    expect(p.confirm(t + 420)).toBe(false)
    expect(p.confirm(t + 430)).toBe(true) // a fourth, unpredicted shot still shows
  })
  it('a low magazine caps the predicted rounds, like the server', () => {
    const p = new FirePredictor()
    readyGlock(p)
    const t = deployMs('glock18') + 1
    expect(p.predict(t, true, true, glock(2))).toBe(true)
    expect(p.takeFollowUps()).toEqual([10]) // only one follow-up fits the magazine
  })
  it('the burst gate blocks a re-press for 0.51 s, then allows the next burst', () => {
    const p = new FirePredictor()
    readyGlock(p)
    const t = deployMs('glock18') + 1
    expect(p.predict(t, true, true, glock())).toBe(true)
    p.takeFollowUps()
    expect(p.predict(t + 100, true, true, glock())).toBe(false) // mid-gate
    expect(p.predict(t + 509, true, true, glock())).toBe(false) // still inside the 0.51 s burst gate
    expect(p.predict(t + 510, true, true, glock())).toBe(true)
    expect(p.takeFollowUps()).toEqual([10, 20])
  })
  it('a Famas burst predicts follow-ups at cumulative 50 and 150 ms and a 0.56 s gate', () => {
    const famas = (ammo = 30) => ({
      alive: true,
      weapon: 'famas',
      ammo,
      reloading: false,
      burst: true,
    })
    const p = new FirePredictor()
    p.predict(0, false, false, famas())
    const t = deployMs('famas') + 1
    expect(p.predict(t, true, true, famas())).toBe(true)
    expect(p.takeFollowUps()).toEqual([50, 150]) // P+5 and P+15 on the 100 Hz tick clock
    expect(p.predict(t + 559, true, true, famas())).toBe(false) // inside the burst gate
    expect(p.predict(t + 560, true, true, famas())).toBe(true)
    expect(p.takeFollowUps()).toEqual([50, 150])
  })
  it('a Glock not in burst mode predicts a single round with no follow-ups', () => {
    const p = new FirePredictor()
    const semi = { ...glock(), burst: false }
    p.predict(0, false, false, semi)
    const t = deployMs('glock18') + 1
    expect(p.predict(t, true, true, semi)).toBe(true)
    expect(p.takeFollowUps()).toEqual([])
  })
})
