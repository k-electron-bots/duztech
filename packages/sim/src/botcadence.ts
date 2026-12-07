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
/**
 * CBot::ThrottledMsec (bot.cpp:351-363) [R]: the msec of a bot's command is int((time - m_flPreviousCommandTime) * 1000), clamped at 255. The
 * engine holds both stamps as float32 and the product in float, so the sum goes through Math.fround before the truncation.
 */
export const throttledMsec = (time: number, prev: number): number =>
  Math.min(255, Math.trunc(Math.fround(Math.fround(time - prev) * 1000)))
/** Spawn stamps at `time` (bot.cpp:42-43). */
export const spawnCadence = (time: number): Cadence =>
  cadenceSwitches.firstDue
    ? { next: Math.fround(time), nextFull: Math.fround(time) }
    : {
        next: Math.fround(time + COMMAND_INTERVAL),
        nextFull: Math.fround(time + FULL_THINK_INTERVAL),
      }
/** One frame at `time`: whether Upkeep runs and whether the full Update runs (only inside an Upkeep frame). Mutates the stamps. */
export function stepCadence(c: Cadence, time: number): { upkeep: boolean; full: boolean } {
  if (cadenceSwitches.everyFrame) return { upkeep: true, full: true }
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
 * Test-controlled timing switches [U]. Production never writes them: the only writer is test/support/cadence-seam.ts, which no src file
 * imports (test/cadence-seam-guard.test.ts checks every src file). Both default OFF, i.e. the real cadence.
 */
export const cadenceSwitches = { everyFrame: false, firstDue: false, edgeBrakeOff: false }
/** The command length of a bot frame in seconds: ThrottledMsec, or undefined (one sim tick) under the every-frame test seam. */
export const commandDt = (time: number, prev: number): number | undefined =>
  cadenceSwitches.everyFrame ? undefined : throttledMsec(time, prev) / 1000
/** Whether the sim-only ledge edge brake [U] runs; only the test seam turns it off. */
export const edgeBrakeOn = (): boolean => !cadenceSwitches.edgeBrakeOff
