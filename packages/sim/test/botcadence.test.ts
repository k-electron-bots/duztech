import { describe, expect, it } from 'vitest'
import { COMMAND_INTERVAL, frameTime, spawnCadence, stepCadence } from '../src/botcadence'

// CBot::BotThink stamps (game_shared/bot/bot.cpp:42-43, :65-80), frame = 10 ms, spawn at tick 0.
function run(ticks: number, frameDt = 0.01, from = 0) {
  const c = spawnCadence(frameTime(from, frameDt))
  const up: number[] = []
  const full: number[] = []
  for (let t = from; t < from + ticks; t++) {
    const s = stepCadence(c, frameTime(t, frameDt))
    if (s.upkeep) up.push(t - from)
    if (s.full) full.push(t - from)
  }
  return { up, full }
}
describe('bot think cadence', () => {
  it('Upkeep every 4th frame at 10 ms, first one 4 frames after spawn (period is whole frames, not 3.33)', () => {
    expect(run(25).up).toEqual([4, 8, 12, 16, 20, 24])
  })
  it('full Update is nested in Upkeep: first at the Upkeep frame at or after +0.1 s, then every 12 frames', () => {
    // spawn stamp full = 0.1: due at frame 12 (an Upkeep frame), next stamp 0.22 -> frame 24
    expect(run(40).full).toEqual([12, 24, 36])
  })
  it('a frame that is not an Upkeep frame never runs the full Update, even past the full stamp', () => {
    // 30 ms frames: Upkeep at frames 2 (60 ms >= 33.3) ...; full stamp 100 ms is passed at frame 4 which is an Upkeep frame
    const r = run(20, 0.03)
    for (const f of r.full) expect(r.up).toContain(f)
  })
  it('uses `>=`: a frame exactly on the stamp runs, float32 sums are used (not doubles)', () => {
    const c = { next: 0.5, nextFull: 99 }
    expect(stepCadence(c, 0.5).upkeep).toBe(true)
    const d = { next: 0.5, nextFull: 99 }
    expect(stepCadence(d, Math.fround(0.49999)).upkeep).toBe(false)
    // float32 vs double: 0.07 + 1/30 differs at the float32 boundary
    expect(Math.fround(Math.fround(0.07) + COMMAND_INTERVAL)).not.toBe(0.07 + 1 / 30)
  })
  it('float32 time and stamps decide the due frame: at a 60 Hz grid Upkeep is due at 2,4,7,9,11 (unrounded stamps give 12 as the fifth)', () => {
    expect(run(12, 1 / 60).up).toEqual([2, 4, 7, 9, 11])
  })
  it('a rig-like frame grid of 10.3 ms still gives whole-frame periods (4 frames = 41.2 ms)', () => {
    expect(run(21, 0.0103).up).toEqual([4, 8, 12, 16, 20])
  })
  it('the stamp is set before Upkeep runs and from the frame time, so a late frame delays the next one', () => {
    const c = spawnCadence(0)
    stepCadence(c, 0.2) // a 200 ms hitch: due, next = 0.2 + 1/30
    expect(stepCadence(c, 0.21).upkeep).toBe(false)
    expect(stepCadence(c, 0.24).upkeep).toBe(true)
  })
})
