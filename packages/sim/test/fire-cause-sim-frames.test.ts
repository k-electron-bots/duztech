import { describe, expect, it } from 'vitest'
import type { FireSite } from '../src/botfireprobe'
import { scoreRuns } from './support/f10-taxonomy'
import { exitCode, type SimCounters, simRun } from './support/fire-cause-sim-frames'

const base: FireSite = {
  tick: 100,
  bot: 1,
  engaging: true,
  recogOk: true,
  attackDelayOk: true,
  foe: 1,
  acquireAt: 0,
  surpriseOk: true,
  fireTimeOk: true,
  reloading: false,
  clipEmpty: false,
  scopeWait: false,
  sniper: false,
  sniperMoving: false,
  knife: false,
  knifeAct: null,
  aimYawErr: 0,
  aimRange2d: 500,
  onAim: true,
  viewYaw: 0,
  aimYaw: 0,
  spot: [500, 0, 0],
  lead: [0, 0, 0],
  aiming: true,
  fired: true,
}
// Exit-code order = the source gate order (cs_bot_weapon.cpp FireWeaponAtEnemy): the first failing gate names the cause.
describe('sim exit-code order', () => {
  it('follows the source gate order', () => {
    const c = (o: Partial<FireSite>) => exitCode({ ...base, ...o }).code
    expect(c({})).toBe(13)
    expect(c({ engaging: false })).toBe(1)
    expect(c({ sniper: true, sniperMoving: true, fireTimeOk: false })).toBe(2) // 2 before 3
    expect(c({ fireTimeOk: false, attackDelayOk: false, surpriseOk: false, reloading: true })).toBe(
      3,
    )
    expect(c({ attackDelayOk: false, surpriseOk: false, reloading: true })).toBe(4)
    expect(c({ surpriseOk: false, reloading: true })).toBe(5)
    expect(c({ reloading: true, clipEmpty: true, onAim: false })).toBe(7)
    expect(c({ clipEmpty: true, onAim: false })).toBe(8)
    expect(c({ onAim: false, fired: false })).toBe(10)
    expect(c({ onAim: true, fired: false })).toBe(10)
    expect(c({ knife: true, knifeAct: null, fired: false })).toBe(12)
    expect(c({ knife: true, knifeAct: 'primary' })).toBe(13)
    expect(c({ knife: true, knifeAct: 'secondary' })).toBe(14)
  })
})

// Structure smoke only (short run, no score is read from it): the builder produces rows the reference scorer accepts, and the gate
// recomputed from onT/tol agrees with the sim's own onAim on every call that reached the gate.
describe('sim frame builder', () => {
  it('builds scorable rows with zero gate mismatches', () => {
    const c: SimCounters = {
      evaluations: 0,
      gateMismatch: 0,
      scopeWaitAsF2: 0,
      noSpot: 0,
      frames: 0,
    }
    const log = simRun(5, 0, 3000, c)
    expect(c.evaluations).toBeGreaterThan(0)
    expect(c.gateMismatch).toBe(0)
    const out = scoreRuns([log])
    expect(out.pooled.visible_s).toBeGreaterThanOrEqual(0)
  })
})
