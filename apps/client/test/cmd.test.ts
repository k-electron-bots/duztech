import { describe, expect, it } from 'vitest'
import { buildCmd } from '../src/cmd'
import { InputSampler } from '../src/input'

describe('buildCmd (client wiring, issue #37)', () => {
  const ctx = { seq: 7, yaw: 12, pitch: -3, seed: 9, viewTick: 100 }

  it('carries firePresses from the sampler to the wire cmd', () => {
    const i = new InputSampler()
    i.setFire(true)
    i.sample() // tick with fire held
    i.setFire(false)
    i.setFire(true) // re-press between ticks
    const c = buildCmd(i.sample(), ctx)
    expect(c.fire).toBe(true)
    expect(c.firePresses).toBe(1)
  })

  it('maps every other field through', () => {
    const c = buildCmd(
      {
        forward: 1,
        side: -1,
        up: -1,
        jump: true,
        duck: true,
        walk: true,
        fire: false,
        firePresses: 0,
        reload: true,
        scope: true,
        drop: true,
        suicide: true,
        flashlight: true,
        slot: 2,
        lastinv: true,
        autoSwitch: 0,
      },
      ctx,
    )
    expect(c).toEqual({
      ...ctx,
      forward: 1,
      side: -1,
      up: -1,
      jump: true,
      duck: true,
      walk: true,
      fire: false,
      firePresses: 0,
      reload: true,
      scope: true,
      drop: true,
      suicide: true,
      flashlight: true,
      slot: 2,
      lastinv: true,
      autoSwitch: 0,
    })
  })
})

describe('swim keys', () => {
  it("' is +moveup, / is +movedown, both cancel", () => {
    const i = new InputSampler()
    i.keyDown('Quote')
    expect(i.sample().up).toBe(1)
    i.keyUp('Quote')
    i.keyDown('Slash')
    expect(i.sample().up).toBe(-1)
    i.keyDown('Quote')
    expect(i.sample().up).toBe(0)
  })
})
