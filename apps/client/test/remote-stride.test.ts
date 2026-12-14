import { describe, expect, it } from 'vitest'
import { RemoteStride } from '../src/remote-stride'

const ground = { alive: true, grounded: true, wet: false }
const at = (x: number, z = 0): [number, number, number] => [x, 0, z]

describe('remote stride presentation', () => {
  it('starts neutral and swings opposite legs with drawn horizontal distance, independent of frame subdivision', () => {
    const one = new RemoteStride()
    const two = new RemoteStride()
    expect(one.sample(at(0), ground)).toEqual([0, 0])
    two.sample(at(0), ground)
    two.sample(at(11), ground)
    const swing = one.sample(at(27.5), ground)
    expect(swing[0]).toBeCloseTo(0.55, 9)
    expect(swing[1]).toBeCloseTo(-0.55, 9)
    expect(two.sample(at(27.5), ground)).toEqual(swing)
  })

  it.each([
    ground,
    { ...ground, alive: false },
    { ...ground, grounded: false },
    { ...ground, wet: true },
  ])('holds neutral for no XY motion or an ineligible pose (%j)', (pose) => {
    const stride = new RemoteStride()
    stride.sample(at(0), ground)
    stride.sample(at(20), ground)
    expect(stride.sample(at(pose === ground ? 20 : 40, 16), pose)).toEqual([0, 0])
  })

  it('does not count teleport or spawn displacement as a step', () => {
    const stride = new RemoteStride()
    stride.sample(at(0), ground)
    stride.sample(at(18), ground)
    expect(stride.sample(at(400), ground)).toEqual([0, 0])
    expect(stride.sample(at(427.5), ground)[0]).toBeCloseTo(0.55, 9)
    stride.reset()
    expect(stride.sample(at(430), ground)).toEqual([0, 0])
    expect(stride.sample(at(457.5), ground)[0]).toBeCloseTo(0.55, 9)
  })
})
