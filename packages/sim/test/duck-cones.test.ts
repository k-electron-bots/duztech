import { describe, expect, it } from 'vitest'
import { type FireInput, currentSpread, newGun } from '../src/gun'
import { Rng } from '../src/rng'
import { weapon } from '../src/weapons'

/**
 * Row 1.107, duck spread cones for M4A1 / USP / glock / AWP. Stand/move/air cones for these
 * four are rig-VERIFIED (acc-* runs 2026-12-03); the duck cones were never rig-reachable and
 * stay [R] source-reads, pinned here against wpn_m4a1/usp/glock18/awp.cpp (rig stopped 12-04):
 * - M4A1: NO duck branch in the source - the else covers stand and duck alike
 *   (unsilenced 0.02 x acc, silenced 0.025 x acc);
 * - USP: duck k 0.08, silenced 0.125 (k x (1 - acc); branch order air -> move > 0 -> duck -> stand);
 * - glock: semi duck k 0.075, burst 0.095;
 * - AWP: duck 0.0 scoped; the +0.08 unscoped penalty still applies on top.
 */
const input = (o: Partial<FireInput>): FireInput => ({
  tick: 0,
  seed: 0,
  speed2d: 0,
  onGround: true,
  ducked: false,
  yaw: 0,
  pitch: 0,
  trigger: true,
  triggerEdge: true,
  rng: new Rng(1),
  ...o,
})
const spread = (
  id: string,
  o: Partial<FireInput> & { acc?: number; silenced?: boolean; burst?: boolean; scoped?: boolean } = {},
): number => {
  const { acc, silenced, burst, scoped, ...rest } = o
  const g = newGun(id)
  if (acc !== undefined) g.acc = acc
  if (silenced) g.silenced = true
  if (burst) g.burstMode = true
  g.scoped = scoped === false ? 0 : 1
  return currentSpread(weapon(id), g, input(rest))
}

describe('1.107 duck cones', () => {
  it('M4A1: duck reads the stand cone in both silencer states (source else-branch)', () => {
    expect(spread('m4a1', { ducked: true, acc: 0.5 })).toBeCloseTo(0.02 * 0.5, 10)
    expect(spread('m4a1', { ducked: true, acc: 0.5 })).toBeCloseTo(
      spread('m4a1', { acc: 0.5 }),
      10,
    )
    expect(spread('m4a1', { ducked: true, acc: 0.5, silenced: true })).toBeCloseTo(0.025 * 0.5, 10)
    expect(spread('m4a1', { ducked: true, acc: 0.5, silenced: true })).toBeCloseTo(
      spread('m4a1', { acc: 0.5, silenced: true }),
      10,
    )
    // Moving ducked is the MOVE cone (source checks velocity > 140 before the else).
    expect(spread('m4a1', { ducked: true, acc: 0.5, speed2d: 200 })).toBeCloseTo(
      0.035 + 0.07 * 0.5,
      10,
    )
  })
  it('USP: duck k 0.08, silenced 0.125; ducked movement still reads the move branch (> 0)', () => {
    expect(spread('usp', { ducked: true, acc: 0.92 })).toBeCloseTo(0.08 * 0.08, 10)
    expect(spread('usp', { ducked: true, acc: 0.92, silenced: true })).toBeCloseTo(0.125 * 0.08, 10)
    expect(spread('usp', { ducked: true, acc: 0.92, speed2d: 100 })).toBeCloseTo(0.225 * 0.08, 10)
  })
  it('glock: semi duck k 0.075, burst duck k 0.095', () => {
    expect(spread('glock18', { ducked: true, acc: 0.9 })).toBeCloseTo(0.075 * 0.1, 10)
    expect(spread('glock18', { ducked: true, acc: 0.9, burst: true })).toBeCloseTo(0.095 * 0.1, 10)
  })
  it('AWP: duck is a perfect 0 scoped; the unscoped penalty adds 0.08 on top', () => {
    expect(spread('awp', { ducked: true })).toBe(0)
    expect(spread('awp', { ducked: true, scoped: false })).toBeCloseTo(0.08, 10)
    // Source branch order: the >140 and >10 move cones come before duck.
    expect(spread('awp', { ducked: true, speed2d: 200 })).toBeCloseTo(0.25, 10)
    expect(spread('awp', { ducked: true, speed2d: 50 })).toBeCloseTo(0.1, 10)
  })
})
