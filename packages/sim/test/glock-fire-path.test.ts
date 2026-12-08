import { describe, expect, it } from 'vitest'
import { chainBaseDamages } from '../src/damage'
import {
  BURST_FOLLOWUP_DAMAGE,
  BURST_FOLLOWUP_RANGEMOD,
  type FireInput,
  newGun,
  tryFire,
} from '../src/gun'
import { Rng } from '../src/rng'
import { scenarios } from './support/diffloop'

// Glock18 fire path against the reference source (wpn_glock18.cpp GLOCK18Fire) and the committed 10 ms duel fixture.
//  1. Every shot ASSIGNS nextSecondaryAttack = nextPrimaryAttack (line 239), burst or semi.
//  2. Semi branch: `++m_iShotsFired > 1` returns before any timer or clip is touched, so a held button bumps the counter once per
//     frame with the gate open; with no fire button down the counter is 0 (weapons.cpp:1130-1141).
const rng = new Rng(1)
const inp = (tick: number, trigger: boolean, edge: boolean): FireInput => ({
  tick,
  seed: 0,
  speed2d: 0,
  onGround: true,
  ducked: false,
  yaw: 0,
  pitch: 0,
  trigger,
  triggerEdge: edge,
  rng,
})
const ready = () => {
  const g = newGun('glock18')
  g.deployUntilTick = 0
  return g
}

describe('glock18 nextsecondary after a shot', () => {
  it('equals the primary gate after a semi shot', () => {
    const g = ready()
    expect(tryFire(g, inp(100, true, true))).not.toBeNull()
    expect(g.nextFireTick).toBe(116)
    expect(g.nextSecondaryTick).toBe(g.nextFireTick)
  })
  it('is an assignment, not a max: an earlier toggle lock is replaced', () => {
    const g = ready()
    g.nextSecondaryTick = 500
    tryFire(g, inp(100, true, true))
    expect(g.nextSecondaryTick).toBe(116)
  })
})

describe('glock18 m_iShotsFired mirror', () => {
  it('counts a held button every frame once the gate is open, and resets on release', () => {
    const g = ready()
    tryFire(g, inp(100, true, true))
    expect(g.shotsFired).toBe(1)
    for (let t = 101; t < 116; t++) tryFire(g, inp(t, true, false))
    expect(g.shotsFired).toBe(1) // the gate is closed: no ++ yet
    tryFire(g, inp(116, true, false))
    expect(g.shotsFired).toBe(2) // gate open, held: ++ then return, no shot
    tryFire(g, inp(117, true, false))
    expect(g.shotsFired).toBe(3)
    tryFire(g, inp(118, false, false))
    expect(g.shotsFired).toBe(0)
  })
  it('leaves the spread/recoil counter alone', () => {
    const g = ready()
    tryFire(g, inp(100, true, true))
    const before = g.shots
    for (let t = 116; t < 120; t++) tryFire(g, inp(t, true, false))
    expect(g.shots).toBe(before)
  })
})

describe('glock P1 10 ms cells: weapon timers and counters match the rig', () => {
  for (const seed of [0, 1, 12345]) {
    it(`f10 seed ${seed}: nextsecondary and shots are exact on the shooter`, () => {
      const rep = scenarios()
        .find((s) => s.name === `p1-glock-v2 f10-s${seed}-r1`)
        ?.run()[0]
      expect(rep).toBeDefined()
      const ex = (rep?.exceedCounts ?? {}) as Record<string, number>
      expect(ex.nextsecondary ?? 0).toBe(0)
      expect(ex.shots ?? 0).toBe(0)
    })
  }
})

// 3b: falloff distance is the trace distance to the hit point (cbase.cpp:1431-1432), not origin to origin.
describe('glock18 range falloff uses the hit-point distance', () => {
  const run = (seed: number) =>
    scenarios()
      .find((s) => s.name === `p1-glock-v2 f10-s${seed}-r1`)
      ?.run() ?? []
  it('f10 seed 0: every hit damage and the victim health are exact (the 17-vs-18 floor edge)', () => {
    const [shooter, victim] = run(0)
    expect(Object.keys(shooter?.exceedCounts ?? {}).filter((k) => k.startsWith('dmg'))).toEqual([])
    expect(victim?.status).toBe('NO_DIVERGENCE')
  })
  it('f10 seed 1: victim health no longer leaves the bar at row 1292; the next one is a hit-group row (1492)', () => {
    const victim = run(1)[1]
    expect((victim?.byClass.health as { row: number } | undefined)?.row).toBeGreaterThanOrEqual(
      1492,
    )
  })
})

// Raw damage at the rig's logged traveled distances (DUZHITF, path 2, MEASURED: seed 12345 t=210.76-.78, seed 0 chest hits). The int is
// truncated after the falloff, before the hit-group multiplier. These are inputs, not the sim's geometry.
describe('glock18 raw damage at the logged traveled distances', () => {
  const raw = (rm: number, hd: number, base = 25) =>
    chainBaseDamages(base, rm, [{ od: hd, dist: hd, exit: hd + 20 }])[0]
  it('semi / burst round 1 (range modifier 0.75)', () => {
    expect(raw(0.75, 553.6319)).toBe(18)
    expect(raw(0.75, 567.71295)).toBe(18)
    expect(raw(0.75, 569.61987)).toBe(18)
    expect(raw(0.75, 571.53992)).toBe(17) // 17.9939, edge at 570.9498
  })
  it('burst follow-ups fire base 25 with range modifier 0.9 (FireRemaining), not the old base-18 fit', () => {
    expect(BURST_FOLLOWUP_DAMAGE).toBe(25)
    expect(raw(BURST_FOLLOWUP_RANGEMOD, 559.72729, BURST_FOLLOWUP_DAMAGE)).toBe(22)
    expect(raw(BURST_FOLLOWUP_RANGEMOD, 559.72485, BURST_FOLLOWUP_DAMAGE)).toBe(22)
    expect(raw(BURST_FOLLOWUP_RANGEMOD, 119.2, BURST_FOLLOWUP_DAMAGE)).toBe(24) // glock-core ladder-128-burst
  })
})
