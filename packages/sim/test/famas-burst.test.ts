import { describe, expect, it } from 'vitest'
import {
  type FireInput,
  newGun,
  secondaryAttack,
  tickGun,
  tryBurstFollowUp,
  tryFire,
} from '../src/gun'
import { Rng } from '../src/rng'
import { weapon } from '../src/weapons'

// Famas burst mode, oracle tap-pair capture 12-04 (#253, weapons-burst-famas): one press
// fires 3 rounds at P, P+5, P+15 and the primary gate reopens at P+56. Source mechanism
// (wpn_famas.cpp FamasFire + weapons.cpp:813-876 FireRemaining): burst cycletime 0.55f
// (float32 countdown crosses at 56, the ledger 1.201 shift class), round 2 scheduled at
// m_flFamasShoot = time + 0.05, round 3 at +0.1 after round 2 (nexttime 0.1f, strict >).
const rng = new Rng(1)
const input = (tick: number, edge: boolean): FireInput => ({
  tick,
  seed: 0,
  speed2d: 0,
  onGround: true,
  ducked: false,
  yaw: 0,
  pitch: 0,
  trigger: edge,
  triggerEdge: edge,
  rng,
})

/** Shots (tick list) when the famas trigger is pressed on each of `presses` ticks. */
function shotTicks(burst: boolean, presses: number[], until = 400): number[] {
  const g = newGun('famas')
  if (burst) secondaryAttack(g, 0)
  const shots: number[] = []
  for (let t = 1; t <= until; t++) {
    tickGun(g, t)
    const follow = tryBurstFollowUp(g, input(t, false))
    if (follow) shots.push(t)
    else if (tryFire(g, input(t, presses.includes(t)))) shots.push(t)
  }
  return shots
}

describe('famas burst mode (oracle tap-pair weapons-burst-famas)', () => {
  it('pins the numbers: 3 rounds at +0/+5/+15, 0.3 s toggle gate, 56-frame burst gate', () => {
    expect(weapon('famas').burst).toEqual({
      rounds: 3,
      spacingTicks: [5, 10],
      gateTicks: 56,
      toggleTicks: 30, // wpn_famas.cpp SecondaryAttack: m_flNextSecondaryAttack + 0.3
      // Round 1 hits harder (weapons.h FAMAS_DAMAGE_BURST 34 vs FAMAS_DAMAGE 30);
      // FireRemaining follow-ups use the plain 30 with the 0.96 range modifier.
      round1Damage: 34,
      followUpDamage: 30,
      followUpRangeMod: 0.96,
      // Follow-ups fly with m_fBurstSpread, the spread captured at round 1 (the burst
      // branch skips the auto mode's +0.01 cone addition, wpn_famas.cpp:121).
      round1Spread: true,
      spreadAdjust: -0.01,
    })
  })

  it('attack2 toggles burst on and off, with a 0.3 s gate between toggles', () => {
    const g = newGun('famas')
    expect(g.burstMode).toBe(false)
    secondaryAttack(g, 100)
    expect(g.burstMode).toBe(true)
    secondaryAttack(g, 129) // inside the 0.3 s gate: eaten
    expect(g.burstMode).toBe(true)
    secondaryAttack(g, 130) // +0.30 s: toggles off
    expect(g.burstMode).toBe(false)
  })

  it('one press fires exactly 3 rounds at P, P+5, P+15 (literal oracle ticks)', () => {
    expect(shotTicks(true, [100])).toEqual([100, 105, 115])
  })

  it('the primary gate reopens at P+56: a press at +55 is refused, +56 fires a full burst', () => {
    expect(shotTicks(true, [100, 155])).toEqual([100, 105, 115]) // +55 refused
    expect(shotTicks(true, [100, 156])).toEqual([100, 105, 115, 156, 161, 171])
  })

  it('a burst drops the clip by 3 and leaves 22 in the mag', () => {
    const g = newGun('famas')
    secondaryAttack(g, 0)
    tryFire(g, input(100, true))
    for (let t = 101; t <= 120; t++) {
      tickGun(g, t)
      tryBurstFollowUp(g, input(t, false))
    }
    expect(g.ammo).toBe(22)
  })

  it('the burst gate runs from the press and also gates the toggle (both set to the 0.55 cycle)', () => {
    const g = newGun('famas')
    secondaryAttack(g, 0)
    tryFire(g, input(100, true))
    expect(g.nextFireTick).toBe(156)
    for (let t = 101; t <= 120; t++) {
      tickGun(g, t)
      tryBurstFollowUp(g, input(t, false)) // the burst completes at +15, long before the gate
    }
    expect(g.burstLeft).toBe(0)
    // FamasFire sets m_flNextPrimaryAttack = m_flNextSecondaryAttack = GetNextAttackDelay(0.55):
    // a toggle at +55 is eaten, at +56 it goes through.
    secondaryAttack(g, 155)
    expect(g.burstMode).toBe(true)
    secondaryAttack(g, 156)
    expect(g.burstMode).toBe(false)
  })

  it('burst round 1 uses the 34 burst damage; follow-ups use 30 x 0.96', () => {
    const w = weapon('famas')
    expect(w.burst?.round1Damage).toBe(34) // weapons.h FAMAS_DAMAGE_BURST
    expect(w.burst?.followUpDamage).toBe(30) // weapons.h FAMAS_DAMAGE (FireRemaining)
    expect(w.burst?.followUpRangeMod).toBe(0.96) // FAMAS_RANGE_MODIFER
  })

  it('auto mode is untouched: no burst def use without the toggle, cycle stays 9 frames', () => {
    const g = newGun('famas')
    expect(tryFire(g, input(100, true))).not.toBeNull()
    expect(g.burstLeft).toBe(0)
    expect(g.nextFireTick).toBe(109)
  })
})
