import { describe, expect, it } from 'vitest'
import { loadArena, newPlayerMove } from '@duztech/sim'
import { predictStep, solidOthers } from '../src/solid-others'

// Rows 1.133/1.134, client slice: prediction treats every other LIVING player as a solid box at
// the last snapshot position, the same PlayerBox the server sim uses, so the predicted walk stops
// where the server stops instead of overshooting and snapping back.
const p = (id: number, over = {}) => ({
  id,
  team: 'CT' as const,
  alive: true,
  ducked: false,
  pos: [id * 100, 0, 0] as [number, number, number],
  ...over,
})
describe('solidOthers', () => {
  it('lists living others at their snapshot position, teammates and enemies alike', () => {
    const boxes = solidOthers([p(1), p(2), p(3, { team: 'T' })], 1)
    expect(boxes.map((b) => b.id)).toEqual([2, 3])
    expect(boxes[0]?.pos).toEqual([200, 0, 0])
  })
  it('never includes self or the dead', () => {
    expect(solidOthers([p(1), p(2, { alive: false })], 1)).toEqual([])
  })
  it('carries the ducked state for the box height', () => {
    expect(solidOthers([p(2, { ducked: true })], 1)[0]?.ducked).toBe(true)
  })
  it('no snapshot, no boxes', () => {
    expect(solidOthers(undefined, 1)).toEqual([])
  })
})

describe('predictStep: the one wrapper both prediction paths use', () => {
  const bsp = loadArena().bsp
  const cmd = { forward: 1, side: 0, jump: false, duck: false, walk: false, yaw: 0, pitch: 0 }
  it('walking into a living player stops at the server gap (32.03), dropping the others would not', () => {
    const m = newPlayerMove([-2300, -416, -64], 0)
    const players = [p(1), p(2, { pos: [-2200, -416, -64] as [number, number, number] })]
    for (let i = 0; i < 200; i++) predictStep(bsp, m, cmd, 250, players, 1)
    expect(-2200 - m.pos[0]).toBeGreaterThan(32.0)
    expect(-2200 - m.pos[0]).toBeLessThan(32.05)
  })
  it('a dead player does not block and the snapshot position array is not mutated', () => {
    const m = newPlayerMove([-2300, -416, -64], 0)
    const mate = p(2, { alive: false, pos: [-2200, -416, -64] as [number, number, number] })
    for (let i = 0; i < 200; i++) predictStep(bsp, m, cmd, 250, [mate], 1)
    expect(m.pos[0]).toBeGreaterThan(-2200)
    expect(mate.pos).toEqual([-2200, -416, -64])
  })
})
