import { describe, expect, it } from 'vitest'
import { Game, emptyInput } from '../src/game'
import {
  FLASH_CHARGE_TICKS,
  FLASH_DRAIN_TICKS,
  newFlashlight,
  turnOffFlashlight,
  turnOnFlashlight,
  updateFlashlight,
} from '../src/flashlight'
import { loadArena } from '../src/maps/arena'

// Row 1.129 [R] source-read (player.cpp FlashlightTurnOn/Off, PreThink update; player.h constants;
// game.cpp mp_flashlight default "0", multiplay_gamerules.cpp FAllowFlashlight = cvar != 0).
describe('flashlight battery state machine (row 1.129) [R] source-read', () => {
  it('constants: drain 1.2 s and charge 0.2 s per unit at 100 ticks/s', () => {
    expect(FLASH_DRAIN_TICKS).toBe(120)
    expect(FLASH_CHARGE_TICKS).toBe(20)
  })

  it('a fresh player starts at battery 99 with an update due at once; the first update charges to 100, then the timer idles', () => {
    const f = newFlashlight()
    expect(f.battery).toBe(99)
    expect(f.on).toBe(false)
    updateFlashlight(f, 0)
    expect(f.battery).toBe(100)
    expect(f.nextTick).toBe(FLASH_CHARGE_TICKS)
    updateFlashlight(f, FLASH_CHARGE_TICKS)
    expect(f.battery).toBe(100)
    expect(f.nextTick).toBeNull()
  })

  it('turning on is refused unless allowed (mp_flashlight default 0)', () => {
    const f = newFlashlight()
    expect(turnOnFlashlight(f, 5, false)).toBe(false)
    expect(f.on).toBe(false)
    expect(turnOnFlashlight(f, 5, true)).toBe(true)
    expect(f.on).toBe(true)
    expect(f.nextTick).toBe(5 + FLASH_DRAIN_TICKS)
  })

  it('on: one unit drains every 120 ticks, and the light goes out when the battery hits 0', () => {
    const f = newFlashlight()
    f.battery = 3
    turnOnFlashlight(f, 0, true)
    for (let t = 0; t < 119; t++) updateFlashlight(f, t)
    expect(f.battery).toBe(3)
    updateFlashlight(f, 120)
    expect(f.battery).toBe(2)
    updateFlashlight(f, 240)
    expect(f.battery).toBe(1)
    expect(f.on).toBe(true)
    updateFlashlight(f, 360)
    expect(f.battery).toBe(0)
    expect(f.on).toBe(false) // --battery <= 0 -> FlashlightTurnOff
    expect(f.nextTick).toBe(360 + FLASH_CHARGE_TICKS) // turn-off re-arms the charge timer
  })

  it('off: one unit charges every 20 ticks up to 100, then the timer idles', () => {
    const f = newFlashlight()
    f.battery = 97
    f.nextTick = 0
    let t = 0
    updateFlashlight(f, t)
    expect(f.battery).toBe(98)
    t += FLASH_CHARGE_TICKS - 1
    updateFlashlight(f, t)
    expect(f.battery).toBe(98) // not due yet
    t += 1
    updateFlashlight(f, t)
    expect(f.battery).toBe(99)
    t += FLASH_CHARGE_TICKS
    updateFlashlight(f, t)
    expect(f.battery).toBe(100)
    t += FLASH_CHARGE_TICKS
    updateFlashlight(f, t)
    expect(f.nextTick).toBeNull()
  })

  it('turning off re-arms the charge timer from now', () => {
    const f = newFlashlight()
    f.battery = 50
    turnOnFlashlight(f, 0, true)
    turnOffFlashlight(f, 40)
    expect(f.on).toBe(false)
    expect(f.nextTick).toBe(40 + FLASH_CHARGE_TICKS)
  })
})

describe('flashlight in the game (row 1.129)', () => {
  const setup = () => {
    const g = new Game(loadArena(), 3)
    g.awaitingStart = false
    const a = g.addPlayer(1, 'a', 'T')
    g.startRound()
    while (g.phase === 'freeze') g.step()
    return { g, a }
  }
  const press = (g: Game, a: ReturnType<typeof setup>['a'], on: boolean) => {
    a.input = { ...emptyInput(), flashlight: on }
    g.step()
  }

  it('the toggle command does nothing while mp_flashlight is 0 (the reference default)', () => {
    const { g, a } = setup()
    expect(g.mpFlashlight).toBe(false)
    press(g, a, true)
    expect(a.flashlight.on).toBe(false)
  })

  it('with mp_flashlight 1 a press edge toggles it, a held key toggles once', () => {
    const { g, a } = setup()
    g.mpFlashlight = true
    press(g, a, true)
    expect(a.flashlight.on).toBe(true)
    press(g, a, true) // still held
    expect(a.flashlight.on).toBe(true)
    press(g, a, false)
    press(g, a, true)
    expect(a.flashlight.on).toBe(false)
  })

  it('respawn resets the battery to 99 with the light off', () => {
    const { g, a } = setup()
    g.mpFlashlight = true
    press(g, a, true)
    a.flashlight.battery = 10
    g.startRound()
    expect(a.flashlight.on).toBe(false)
    expect(a.flashlight.battery).toBe(99)
  })
})
