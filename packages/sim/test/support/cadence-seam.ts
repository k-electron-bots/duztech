import { cadenceSwitches } from '../../src/botcadence'

/**
 * TEST SEAM [U]: decision-logic suites that do not assert latency or rate opt in with cadenceEveryFrame() so every tick is a full Update
 * frame (the pre-cadence model). Default OFF; every opted-in file resets it in afterEach with cadenceReset(). No src file may import this
 * module or reference cadenceSwitches outside botcadence.ts (test/cadence-seam-guard.test.ts).
 */
export function cadenceEveryFrame(): void {
  cadenceSwitches.everyFrame = true
}
/**
 * The narrow one: a bot first seen on a tick gets stamps that are already due, so that first think is a full Update frame. Later frames
 * run the real cadence. For single-call fixtures that assert stamp compares at an absolute tick (equip 499/500 and the like).
 */
export function cadenceFirstFrameDue(): void {
  cadenceSwitches.firstDue = true
}
/** The sim-only ledge edge brake [U] (bot.ts) off, for fixtures that measure something the brake's heading write would mask. Default ON as shipped. */
export function edgeBrakeOff(): void {
  cadenceSwitches.edgeBrakeOff = true
}
export function cadenceReset(): void {
  cadenceSwitches.edgeBrakeOff = false
  cadenceSwitches.everyFrame = false
  cadenceSwitches.firstDue = false
}
