import { describe, expect, it } from 'vitest'
import { type FootstepInput, type StepSurface, newStepState, stepTick } from '../src/footsteps'

/**
 * Group A verification, batch 2b: row 1.51 footstep rules. Label: reviewed (source-derived) pending.
 * Source: the reference source tree, pm_shared.cpp PM_UpdateStepSound (376-495), PM_ReduceTimers (3089):
 * timer gate, FL_FROZEN gate, speed <= 150 parks the timer at 400, ground-or-ladder gate; ladder
 * 0.35 / 350 ms (+100); knee in water 0.65 / 600; feet in water 0.5 / 300; surface volumes
 * concrete 0.5, metal 0.5, dirt 0.55, vent 0.7, grate 0.5, tile 0.5, slosh 0.5, interval 300;
 * ducking adds 100 ms and volume x0.35 once flDuckTime < 950.
 */
const base = (o: Partial<FootstepInput> = {}): FootstepInput => ({
  dtMs: 10,
  speed: 250,
  onGround: true,
  onLadder: false,
  ducked: false,
  duckTime: 0,
  kneeWater: () => false,
  feetWater: false,
  frozen: false,
  surface: () => 'concrete',
  ...o,
})
const intervalOf = (o: Partial<FootstepInput>): number => {
  const s = newStepState()
  const first = stepTick(s, base(o))
  expect(first).not.toBeNull()
  let n = 0
  for (let i = 0; i < 1000; i++) {
    n++
    if (stepTick(s, base(o))) return n * 10
  }
  return -1
}
const SURF: [StepSurface, number][] = [
  ['concrete', 0.5],
  ['metal', 0.5],
  ['dirt', 0.55],
  ['vent', 0.7],
  ['grate', 0.5],
  ['tile', 0.5],
  ['slosh', 0.5],
]
describe('1.51 footsteps per PM_UpdateStepSound', () => {
  it.each(SURF)('%s: volume %d, interval 300 ms', (surface, vol) => {
    const s = newStepState()
    expect(stepTick(s, base({ surface: () => surface }))?.volume).toBeCloseTo(vol, 10)
    expect(intervalOf({ surface: () => surface })).toBe(300)
  })
  it('speed <= 150 is silent and parks the timer at 400 ms', () => {
    const s = newStepState()
    expect(stepTick(s, base({ speed: 150 }))).toBeNull()
    expect(s.timer).toBe(400)
    expect(stepTick(newStepState(), base({ speed: 150.01 }))).not.toBeNull()
  })
  it('walking (130 u/s) never steps', () => {
    const s = newStepState()
    for (let i = 0; i < 300; i++) expect(stepTick(s, base({ speed: 130 }))).toBeNull()
  })
  it('airborne off a ladder: no step', () => {
    expect(stepTick(newStepState(), base({ onGround: false }))).toBeNull()
  })
  it('frozen: no step', () => {
    expect(stepTick(newStepState(), base({ frozen: true }))).toBeNull()
  })
  it('ladder: 0.35 volume, 350 + 100 ms', () => {
    const o = { onLadder: true, onGround: false }
    expect(stepTick(newStepState(), base(o))?.volume).toBeCloseTo(0.35, 10)
    expect(intervalOf(o)).toBe(450)
  })
  it('knee in water: 0.65 volume, 600 ms; feet in water: 0.5 volume, 300 ms', () => {
    expect(stepTick(newStepState(), base({ kneeWater: () => true }))?.volume).toBeCloseTo(0.65, 10)
    expect(intervalOf({ kneeWater: () => true })).toBe(600)
    expect(stepTick(newStepState(), base({ feetWater: true }))?.volume).toBeCloseTo(0.5, 10)
    expect(intervalOf({ feetWater: true })).toBe(300)
  })
  it('knee water wins over feet water', () => {
    expect(
      stepTick(newStepState(), base({ kneeWater: () => true, feetWater: true }))?.volume,
    ).toBeCloseTo(0.65, 10)
  })
  it('ducking: +100 ms; volume x0.35 only once duckTime < 950', () => {
    expect(intervalOf({ ducked: true, duckTime: 0 })).toBe(400)
    expect(stepTick(newStepState(), base({ ducked: true, duckTime: 949 }))?.volume).toBeCloseTo(
      0.5 * 0.35,
      10,
    )
    expect(stepTick(newStepState(), base({ ducked: true, duckTime: 950 }))?.volume).toBeCloseTo(
      0.5,
      10,
    )
  })
  it('ducking on dirt: 0.55 x 0.35', () => {
    expect(
      stepTick(newStepState(), base({ ducked: true, duckTime: 0, surface: () => 'dirt' }))?.volume,
    ).toBeCloseTo(0.55 * 0.35, 10)
  })
  it('the timer counts down with frame time even on a frozen or slow tick, then a slow tick parks it', () => {
    const s = newStepState()
    stepTick(s, base()) // step, timer 300
    for (let i = 0; i < 29; i++) expect(stepTick(s, base({ speed: 0 }))).toBeNull()
    expect(s.timer).toBe(10)
    stepTick(s, base({ speed: 0 })) // drains to 0 and parks
    expect(s.timer).toBe(400)
  })
})
