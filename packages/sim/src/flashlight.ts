import { TICK_RATE } from './constants'

/**
 * Flashlight battery (row 1.129, [R] source-read: player.cpp FlashlightTurnOn/TurnOff and the
 * UpdateClientData flashlight update (runs for living players only); player.h FLASH_DRAIN_TIME 1.2 s per unit, FLASH_CHARGE_TIME 0.2 s per unit).
 * The toggle is gated by mp_flashlight (game.cpp default "0", FAllowFlashlight = cvar != 0), so
 * with the stock default the command does nothing; the state machine is kept faithful for a
 * future ruling. Sound, HUD message and the light cone are not modeled.
 */
export const FLASH_DRAIN_TICKS = Math.round(1.2 * TICK_RATE)
export const FLASH_CHARGE_TICKS = Math.round(0.2 * TICK_RATE)

export interface FlashlightState {
  on: boolean
  /** m_iFlashBattery: 0..100. */
  battery: number
  /** m_flFlashLightTime in ticks: the update runs once this tick is reached; null = 0 (idle). */
  nextTick: number | null
}

/** CBasePlayer::Spawn: battery 99 and m_flFlashLightTime = 1 (due at once). */
export const newFlashlight = (): FlashlightState => ({ on: false, battery: 99, nextTick: 0 })

export function turnOnFlashlight(f: FlashlightState, tick: number, allowed: boolean): boolean {
  if (!allowed) return false
  f.on = true
  f.nextTick = tick + FLASH_DRAIN_TICKS
  return true
}

export function turnOffFlashlight(f: FlashlightState, tick: number): void {
  f.on = false
  f.nextTick = tick + FLASH_CHARGE_TICKS
}

/** UpdateClientData "Update Flashlight" (player.cpp; dead players are skipped by the caller). */
export function updateFlashlight(f: FlashlightState, tick: number): void {
  if (f.nextTick === null || f.nextTick > tick) return
  if (f.on) {
    if (f.battery) {
      f.nextTick = tick + FLASH_DRAIN_TICKS
      f.battery--
      if (f.battery <= 0) turnOffFlashlight(f, tick)
    }
  } else if (f.battery < 100) {
    f.nextTick = tick + FLASH_CHARGE_TICKS
    f.battery++
  } else {
    f.nextTick = null
  }
}
