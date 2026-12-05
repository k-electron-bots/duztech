import { describe, expect, it } from 'vitest'
import { InputSampler } from '../src/input'

describe('InputSampler', () => {
  it('a key tap between ticks still produces exactly one tick with the action held', () => {
    const i = new InputSampler()
    // Simulates a slow frame: keydown and keyup both arrive before the next tick.
    i.keyDown('Space')
    i.keyUp('Space')
    expect(i.sample().jump).toBe(true)
    expect(i.sample().jump).toBe(false)
    expect(i.sample().jump).toBe(false)
  })

  it('a held key stays held on every tick', () => {
    const i = new InputSampler()
    i.keyDown('Space')
    expect(i.sample().jump).toBe(true)
    expect(i.sample().jump).toBe(true)
    i.keyUp('Space')
    expect(i.sample().jump).toBe(false)
  })

  it('a mouse click between ticks fires on exactly one tick', () => {
    const i = new InputSampler()
    i.setFire(true)
    i.setFire(false)
    expect(i.sample().fire).toBe(true)
    expect(i.sample().fire).toBe(false)
  })

  it('a held mouse button fires on every tick', () => {
    const i = new InputSampler()
    i.setFire(true)
    expect(i.sample().fire).toBe(true)
    expect(i.sample().fire).toBe(true)
    i.setFire(false)
    expect(i.sample().fire).toBe(false)
  })

  it('drop (G) is a consume-once latch', () => {
    const i = new InputSampler()
    expect(i.sample().drop).toBe(false)
    i.setDrop()
    expect(i.sample().drop).toBe(true)
    expect(i.sample().drop).toBe(false)
  })

  it('flashlight (F) is a consume-once latch', () => {
    const i = new InputSampler()
    i.setFlashlight()
    expect(i.sample().flashlight).toBe(true)
    expect(i.sample().flashlight).toBe(false)
  })

  it('reload, scope and slot are consume-once latches', () => {
    const i = new InputSampler()
    i.setReload()
    i.setScope()
    i.setSlot(2)
    const s1 = i.sample()
    expect(s1.reload).toBe(true)
    expect(s1.scope).toBe(true)
    expect(s1.slot).toBe(2)
    const s2 = i.sample()
    expect(s2.reload).toBe(false)
    expect(s2.scope).toBe(false)
    expect(s2.slot).toBe(0)
  })

  it('lastinv is a consume-once latch and autoSwitch rides every sample (default 1)', () => {
    const i = new InputSampler()
    i.setLastInv()
    const s1 = i.sample()
    expect(s1.lastinv).toBe(true)
    expect(s1.autoSwitch).toBe(1)
    expect(i.sample().lastinv).toBe(false)
    i.setAutoSwitch(0)
    expect(i.sample().autoSwitch).toBe(0)
    expect(i.sample().autoSwitch).toBe(0)
  })

  it('a movement tap between ticks still registers one tick of movement', () => {
    const i = new InputSampler()
    i.keyDown('KeyW')
    i.keyUp('KeyW')
    expect(i.sample().forward).toBe(1)
    expect(i.sample().forward).toBe(0)
  })

  it('opposing directions cancel', () => {
    const i = new InputSampler()
    i.keyDown('KeyW')
    i.keyDown('KeyS')
    expect(i.sample().forward).toBe(0)
  })
})

describe('InputSampler suicide latch (row 1.163)', () => {
  it('setSuicide is a one-sample pulse: set for the next sample, cleared after it', () => {
    const i = new InputSampler()
    expect(i.sample().suicide).toBe(false)
    i.setSuicide()
    expect(i.sample().suicide).toBe(true)
    expect(i.sample().suicide).toBe(false)
  })
})

describe('InputSampler press counter (issue #37)', () => {
  it('counts each press edge, clears on sample, and a hold adds none', () => {
    const i = new InputSampler()
    i.setFire(true)
    expect(i.sample()).toMatchObject({ fire: true, firePresses: 1 })
    expect(i.sample()).toMatchObject({ fire: true, firePresses: 0 })
    i.setFire(false)
    i.setFire(true) // release and re-press between ticks while the last tick sent fire=true
    expect(i.sample()).toMatchObject({ fire: true, firePresses: 1 })
    i.setFire(false)
    expect(i.sample()).toMatchObject({ fire: false, firePresses: 0 })
  })

  it('two presses inside one tick count as two', () => {
    const i = new InputSampler()
    i.setFire(true)
    i.setFire(false)
    i.setFire(true)
    i.setFire(false)
    expect(i.sample()).toMatchObject({ fire: true, firePresses: 2 })
  })
})

describe('captureFrame (apply-forward sampling, row E2)', () => {
  it('a key pressed mid-window applies to the NEXT window, not the current one', () => {
    const live = new InputSampler()
    const frame = new InputSampler()
    live.captureFrame(frame) // frame boundary: state at window start
    live.keyDown('KeyW') // arrives mid-window
    expect(frame.sample().forward).toBe(0) // current window still uses the boundary state
    live.captureFrame(frame) // next boundary
    expect(frame.sample().forward).toBe(1) // next window applies it
  })

  it('a key released mid-window stays held for the current window', () => {
    const live = new InputSampler()
    const frame = new InputSampler()
    live.keyDown('KeyW')
    live.captureFrame(frame)
    live.keyUp('KeyW') // released mid-window
    expect(frame.sample().forward).toBe(1) // boundary state still held
    expect(frame.sample().forward).toBe(1) // held keys persist across the window's ticks
    live.captureFrame(frame)
    expect(frame.sample().forward).toBe(0)
  })

  it('a tap between boundaries yields exactly one held tick in the next window', () => {
    const live = new InputSampler()
    const frame = new InputSampler()
    live.captureFrame(frame)
    live.keyDown('Space')
    live.keyUp('Space') // tap shorter than a frame
    live.captureFrame(frame)
    expect(frame.sample().jump).toBe(true)
    expect(frame.sample().jump).toBe(false)
    expect(frame.sample().jump).toBe(false)
  })

  it('a frame that runs no tick does not drop edge latches', () => {
    const live = new InputSampler()
    const frame = new InputSampler()
    live.setFire(true)
    live.setFire(false)
    live.captureFrame(frame) // boundary 1; suppose the window runs no tick (sub-10 ms frame)
    live.setFire(true)
    live.setFire(false)
    live.captureFrame(frame) // boundary 2: presses must accumulate, not be overwritten
    expect(frame.sample()).toMatchObject({ fire: true, firePresses: 2 })
    expect(frame.sample()).toMatchObject({ fire: false, firePresses: 0 })
  })

  it('capture moves latches out of the live sampler', () => {
    const live = new InputSampler()
    const frame = new InputSampler()
    live.setFire(true)
    live.setFire(false)
    live.keyDown('Space')
    live.keyUp('Space')
    live.captureFrame(frame)
    expect(live.sample()).toMatchObject({ fire: false, firePresses: 0, jump: false })
    expect(frame.sample()).toMatchObject({ fire: true, firePresses: 1, jump: true })
  })

  it('a tap in a tickless window still yields its one held tick later (matches the old loop)', () => {
    const live = new InputSampler()
    const frame = new InputSampler()
    live.keyDown('KeyW')
    live.captureFrame(frame) // boundary 1: W genuinely held
    live.keyUp('KeyW')
    live.captureFrame(frame) // boundary 2: no tick ran in between; the tap must not be dropped
    expect(frame.sample().forward).toBe(1) // exactly one held tick, same as the old live-sampler tap rule
    expect(frame.sample().forward).toBe(0)
  })
})
