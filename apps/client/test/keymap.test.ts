import { describe, expect, it } from 'vitest'
import { InputSampler } from '../src/input'
import { CL_ANGLESPEEDKEY, CL_PITCHSPEED, CL_YAWSPEED, keyLook } from '../src/look'

// Keyboard audit vs the stock default config: arrow keys, page keys, Alt strafe, C is not duck.
const held = (...k: string[]) => new Set(k)

describe('keyLook (+left/+right/+lookup/+lookdown/centerview)', () => {
  it('LEFTARROW turns left at cl_yawspeed 210 deg/s, RIGHTARROW right', () => {
    expect(keyLook(0, 0, held('ArrowLeft'), 0.5).yaw).toBeCloseTo(CL_YAWSPEED * 0.5)
    expect(keyLook(0, 0, held('ArrowRight'), 0.5).yaw).toBeCloseTo(-CL_YAWSPEED * 0.5)
    expect(keyLook(10, 0, held('ArrowLeft', 'ArrowRight'), 1).yaw).toBeCloseTo(10)
  })
  it('PGUP looks up and PGDN down at cl_pitchspeed 225 deg/s, clamped to the pitch limit', () => {
    expect(keyLook(0, 0, held('PageUp'), 0.1).pitch).toBeCloseTo(-CL_PITCHSPEED * 0.1)
    expect(keyLook(0, 0, held('PageDown'), 0.1).pitch).toBeCloseTo(CL_PITCHSPEED * 0.1)
    expect(keyLook(0, 80, held('PageDown'), 1).pitch).toBe(89)
    expect(keyLook(0, -80, held('PageUp'), 1).pitch).toBe(-89)
  })
  it('+speed (Shift) scales both by cl_anglespeedkey 0.67', () => {
    expect(keyLook(0, 0, held('ArrowLeft', 'ShiftLeft'), 1).yaw).toBeCloseTo(
      CL_YAWSPEED * CL_ANGLESPEEDKEY,
    )
    expect(keyLook(0, 0, held('PageDown', 'ShiftLeft'), 0.2).pitch).toBeCloseTo(
      CL_PITCHSPEED * CL_ANGLESPEEDKEY * 0.2,
    )
  })
  it('Alt (+strafe) stops the arrows turning', () => {
    expect(keyLook(5, 0, held('ArrowLeft', 'AltLeft'), 1).yaw).toBe(5)
  })
  it('END is force_centerview', () => {
    expect(keyLook(0, 40, held('End'), 0.01).pitch).toBe(0)
  })
})

describe('InputSampler movement keys', () => {
  const sample = (...keys: string[]) => {
    const i = new InputSampler()
    for (const k of keys) i.keyDown(k)
    return i.sample()
  }
  it('UP/DOWN arrows move forward/back like W/S', () => {
    expect(sample('ArrowUp').forward).toBe(1)
    expect(sample('ArrowDown').forward).toBe(-1)
    expect(sample('KeyW', 'ArrowDown').forward).toBe(0)
  })
  it('LEFT/RIGHT arrows only strafe with Alt held', () => {
    expect(sample('ArrowRight').side).toBe(0)
    expect(sample('ArrowRight', 'AltLeft').side).toBe(1)
    expect(sample('ArrowLeft', 'AltRight').side).toBe(-1)
  })
  it('C is not a duck key (stock C is radio3); Ctrl is', () => {
    expect(sample('KeyC').duck).toBe(false)
    expect(sample('ControlLeft').duck).toBe(true)
  })
})

import { bracketKey } from '../src/weaponselect'

describe('[ and ] weapon cycle', () => {
  it('[ is invprev and ] is invnext, wrapping over the held slots like the wheel', () => {
    expect(bracketKey('BracketRight', null, 1, [1, 2, 3])).toBe(2)
    expect(bracketKey('BracketLeft', null, 2, [1, 2, 3])).toBe(1)
    expect(bracketKey('BracketRight', 3, 3, [1, 2, 3])).toBe(1)
    expect(bracketKey('BracketLeft', 1, 1, [1, 2, 3])).toBe(3)
  })
  it('other keys leave the selection alone', () => {
    expect(bracketKey('KeyQ', 2, 1, [1, 2, 3])).toBe(2)
  })
})
