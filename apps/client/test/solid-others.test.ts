import { describe, expect, it } from 'vitest'
import { solidOthers } from '../src/solid-others'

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
