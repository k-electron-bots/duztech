/**
 * CBot::BotThink cadence (game_shared/bot/bot.cpp:65-80) [R]. A bot runs Upkeep (aim, the view spring) only when
 * `time >= m_flNextBotThink`; it then sets next = time + g_flBotCommandInterval (1/30, bot.h:34) BEFORE running Upkeep, so the real
 * period is the first server frame at or after +1/30 s (4 frames at 10 ms, never 3.33). Inside that branch the full Update
 * (ResetCommand + Update) runs when `time >= m_flNextFullBotThink`, which then moves by g_flBotFullThinkInterval (1/10, bot.h:37).
 * ExecuteCommand runs every frame (:80). Spawn stamps (bot.cpp:42-43): next = time + 1/30, full = time + 1/10.
 * The engine keeps time and the stamps as float32, so every sum goes through Math.fround.
 * FRAME_DT is the server frame length [U]: the sim tick (0.01 s) by default; the stock oracle rerun sets the rig's real frame grid.
 */
export const COMMAND_INTERVAL = Math.fround(1 / 30)
export const FULL_THINK_INTERVAL = Math.fround(1 / 10)
export const FRAME_DT = 0.01
export interface Cadence {
  next: number
  nextFull: number
}
/** Server time of a tick as the engine stores it (float32). */
export const frameTime = (tick: number, frameDt: number = FRAME_DT): number =>
  Math.fround(tick * frameDt)
/** Spawn stamps at `time` (bot.cpp:42-43). */
export const spawnCadence = (time: number): Cadence =>
  firstDue
    ? { next: Math.fround(time), nextFull: Math.fround(time) }
    : {
        next: Math.fround(time + COMMAND_INTERVAL),
        nextFull: Math.fround(time + FULL_THINK_INTERVAL),
      }
/** One frame at `time`: whether Upkeep runs and whether the full Update runs (only inside an Upkeep frame). Mutates the stamps. */
export function stepCadence(c: Cadence, time: number): { upkeep: boolean; full: boolean } {
  if (everyFrame) return { upkeep: true, full: true }
  if (time >= c.next) {
    c.next = Math.fround(time + COMMAND_INTERVAL)
    let full = false
    if (time >= c.nextFull) {
      c.nextFull = Math.fround(time + FULL_THINK_INTERVAL)
      full = true
    }
    return { upkeep: true, full }
  }
  return { upkeep: false, full: false }
}

/**
 * TEST SEAM [U]: decision-logic suites that do not assert latency or rate opt in with cadenceEveryFrame() so every tick is a full Update
 * frame (the pre-cadence model). Default OFF; every opted-in file resets it in afterEach with cadenceReset(). Production code outside this
 * file must never import it (test/cadence-seam-guard.test.ts fails if it does).
 */
let everyFrame = false
let firstDue = false
export function cadenceEveryFrame(): void {
  everyFrame = true
}
/**
 * TEST SEAM [U], the narrow one: a bot first seen on a tick gets stamps that are already due, so that first think is a full Update frame.
 * Later frames run the real cadence. For single-call fixtures that assert stamp compares at an absolute tick (equip 499/500 and the like).
 */
export function cadenceFirstFrameDue(): void {
  firstDue = true
}
export function cadenceReset(): void {
  everyFrame = false
  firstDue = false
}
