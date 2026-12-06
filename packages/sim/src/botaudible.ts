/**
 * Which game events a bot can hear, how far, and how much they matter. [R] source-read:
 * game_shared/bot/bot_util.cpp:639-760 IsGameEventAudible (ShortRange 1000, NormalRange 2000), the events the
 * replica emits: EVENT_WEAPON_FIRED (high priority) and the 1100 low priority group (footstep, reload start, zoom, fired on
 * empty, landed from height). None of those are hostile, so only enemies react (OnAudibleEvent IsEnemy gate).
 * The source has TODOs for real volume and silencers; it uses these fixed ranges, so footstep volume does not matter.
 */
export const PRIORITY_LOW = 0
export const PRIORITY_HIGH = 2

export type AudibleEvent =
  | { t: 'step' }
  | { t: 'reload' | 'dry' | 'zoom' | 'land' }
  | { t: 'shot'; weaponId: string; silenced: boolean }

export interface Audible {
  range: number
  priority: number
}

/** Range and priority of an event, or null when bots cannot hear it. */
export function audible(e: AudibleEvent): Audible | null {
  // Row 1.193 [R] (bot_util.cpp:746-752): footstep, reload, zoom, dry fire and landing from height share one entry.
  if (e.t !== 'shot') return { range: 1100, priority: PRIORITY_LOW }
  let range = 2000
  switch (e.weaponId) {
    case 'knife':
    case 'tmp':
      range = 1000
      break
    case 'm4a1':
    case 'usp':
      range = e.silenced ? 1000 : 2000
      break
    case 'awp':
      range = 99999
      break
  }
  return { range, priority: PRIORITY_HIGH }
}
