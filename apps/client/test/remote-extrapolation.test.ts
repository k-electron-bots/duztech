import { describe, expect, it } from 'vitest'
import { sampleRemoteAt } from '../src/remote-interp'

const snap = (tick: number, z: number, vz: number, spawn = false, x = tick * 2.5) => ({
  tick,
  players: [{ id: 7, yaw: 0, pos: [x, 0, z], vel: [250, 0, vz], onGround: vz === 0 }],
  events: spawn ? [{ t: 'spawn', id: 7 }] : [],
})

const sample = (history: ReturnType<typeof snap>[], tick: number) =>
  sampleRemoteAt(history, 7, tick)?.pos

describe('vertical remote extrapolation', () => {
  it('does not keep rising from the position change of a grounded stair step', () => {
    const history = [snap(10, 0, 0), snap(15, 16, 0)]
    expect(sample(history, 12.5)).toEqual([31.25, 0, 8])
    expect(sample(history, 25)).toEqual([62.5, 0, 16])
  })

  it('retains airborne position-slope extrapolation and the existing cap', () => {
    const falling = [snap(10, 30, -100), snap(15, 24, -140)]
    expect(sample(falling, 20)?.[2]).toBe(18)
    expect(sample(falling, 100)?.[2]).toBe(-6)
    expect(sample(falling, 40)?.[2]).toBe(-6)
    const rising = [snap(10, 5, 140), snap(15, 10, 100)]
    expect(sample(rising, 17)?.[2]).toBe(12)
  })

  it('does not continue falling after the server reports a landing', () => {
    const history = [snap(10, 12, -250), snap(15, 0, 0)]
    expect(sample(history, 20)?.[2]).toBe(0)
  })

  it('does not extrapolate from across spawn or teleport boundaries', () => {
    expect(sample([snap(10, 0, 0), snap(15, 20, -50, true)], 20)?.[2]).toBe(20)
    expect(sample([snap(10, 0, 0), snap(15, 20, -50, false, 400)], 20)?.[2]).toBe(20)
  })
})
