import { describe, expect, it } from 'vitest'
import {
  ADAPTIVE_TUNING,
  AdaptiveQuality,
  QUALITY_LEVELS,
  pinnedQualityLevel,
  qualityLabel,
} from '../src/adaptive-quality'

/** Feed `frames` active intervals of `ms` each, advancing `now`; returns the end time. */
function feed(q: AdaptiveQuality, now: number, frames: number, ms: number): number {
  for (let i = 0; i < frames; i++) {
    now += ms
    q.record(now, true)
  }
  return now
}

describe('adaptive quality ladder', () => {
  it('runs from full quality to a 50% floor, dropping MSAA before scale', () => {
    expect(QUALITY_LEVELS[0]).toEqual({ scale: 1, msaa: 4 })
    expect(QUALITY_LEVELS.at(-1)).toEqual({ scale: 0.5, msaa: 2 })
    // Never above 100%, never below 50%, monotonically non-increasing scale.
    for (const level of QUALITY_LEVELS) {
      expect(level.scale).toBeLessThanOrEqual(1)
      expect(level.scale).toBeGreaterThanOrEqual(0.5)
    }
    for (let i = 1; i < QUALITY_LEVELS.length; i++)
      expect(QUALITY_LEVELS[i].scale).toBeLessThanOrEqual(QUALITY_LEVELS[i - 1].scale)
    // MSAA 4x exists only at full quality; it is the first thing shed and the last restored.
    expect(QUALITY_LEVELS.filter((l) => l.msaa === 4)).toHaveLength(1)
  })

  it('adapts by default; ?quality=off|N pins a deterministic level for QA captures', () => {
    for (const search of ['', '?perf=1', '?other=off', '?quality=fast'])
      expect(pinnedQualityLevel(search)).toBeUndefined()
    expect(pinnedQualityLevel('?quality=off')).toBe(0)
    expect(pinnedQualityLevel('?quality=0')).toBe(0)
    expect(pinnedQualityLevel('?quality=4')).toBe(4)
    expect(pinnedQualityLevel(`?quality=${QUALITY_LEVELS.length - 1}`)).toBe(
      QUALITY_LEVELS.length - 1,
    )
    // Out-of-range pins clamp into the ladder.
    expect(pinnedQualityLevel('?quality=99')).toBe(QUALITY_LEVELS.length - 1)
    expect(pinnedQualityLevel('?quality=-2')).toBe(0)
  })
})

describe('adaptive quality controller', () => {
  it('starts at full quality and holds it on a healthy 60 fps feed', () => {
    const q = new AdaptiveQuality()
    expect(q.level).toBe(0)
    feed(q, 0, 600, 16.7)
    expect(q.level).toBe(0)
    expect(q.changes).toBe(0)
  })

  it('makes no decision on the first few frames after a gap', () => {
    const q = new AdaptiveQuality()
    let now = feed(q, 0, ADAPTIVE_TUNING.minSamples - 1, 40)
    expect(q.level).toBe(0)
    // Inactive frames reset evidence; the next burst also cannot decide immediately.
    q.record(now + 1, false)
    now = feed(q, now, ADAPTIVE_TUNING.minSamples - 1, 40)
    expect(q.level).toBe(0)
  })

  it('steps down exactly one level after sustained over-budget frames', () => {
    const q = new AdaptiveQuality()
    let now = feed(q, 0, ADAPTIVE_TUNING.minSamples, 33)
    expect(q.level).toBe(0) // no dwell yet
    now = feed(q, now, Math.ceil(ADAPTIVE_TUNING.downDwellMs / 33) + 1, 33)
    expect(q.level).toBe(1)
    expect(q.changes).toBe(1)
    expect(q.current).toEqual({ scale: 1, msaa: 2 })
  })

  it('resets the down dwell when frames recover mid-dwell (hysteresis)', () => {
    const q = new AdaptiveQuality()
    let now = feed(q, 0, ADAPTIVE_TUNING.minSamples + 5, 33)
    // Recover before the dwell completes, then go slow again: dwell starts over.
    now = feed(q, now, 30, 16.7)
    now = feed(q, now, ADAPTIVE_TUNING.minSamples + 2, 33)
    expect(q.level).toBe(0)
  })

  it('ignores frames inside the settle window after a step', () => {
    const q = new AdaptiveQuality()
    let now = feed(q, 0, ADAPTIVE_TUNING.minSamples, 40)
    now = feed(q, now, Math.ceil(ADAPTIVE_TUNING.downDwellMs / 40) + 1, 40)
    expect(q.level).toBe(1)
    // Keep feeding slow frames well past another dwell, all inside the settle window.
    now = feed(q, now, Math.ceil(ADAPTIVE_TUNING.settleMs / 40), 40)
    expect(q.level).toBe(1)
    // Once settled, sustained load steps down again.
    now = feed(
      q,
      now,
      ADAPTIVE_TUNING.minSamples + Math.ceil(ADAPTIVE_TUNING.downDwellMs / 40) + 1,
      40,
    )
    expect(q.level).toBe(2)
  })

  it('recovers one level at a time: scale first, MSAA last', () => {
    const q = new AdaptiveQuality()
    // Drive to the floor.
    let now = feed(q, 0, ADAPTIVE_TUNING.minSamples, 50)
    for (let i = 0; i < QUALITY_LEVELS.length + 2; i++)
      now = feed(
        q,
        now,
        Math.ceil((ADAPTIVE_TUNING.settleMs + ADAPTIVE_TUNING.downDwellMs) / 50) +
          ADAPTIVE_TUNING.minSamples,
        50,
      )
    expect(q.level).toBe(QUALITY_LEVELS.length - 1)
    // Sustained headroom climbs back, one level per up dwell + settle.
    for (let i = 0; i < QUALITY_LEVELS.length + 2; i++)
      now = feed(
        q,
        now,
        Math.ceil((ADAPTIVE_TUNING.settleMs + ADAPTIVE_TUNING.upDwellMs) / 16.7) +
          ADAPTIVE_TUNING.minSamples,
        16.7,
      )
    expect(q.level).toBe(0)
    expect(q.current).toEqual({ scale: 1, msaa: 4 })
  })

  it('never oscillates inside the hysteresis band', () => {
    const q = new AdaptiveQuality()
    // 17.5 ms sits between upMs and downMs: no direction is ever satisfied.
    feed(q, 0, 5000, 17.5)
    expect(q.level).toBe(0)
    expect(q.changes).toBe(0)
  })

  it('clamps at the floor and at the ceiling', () => {
    const q = new AdaptiveQuality()
    let now = feed(q, 0, ADAPTIVE_TUNING.minSamples, 100)
    for (let i = 0; i < 30; i++)
      now = feed(
        q,
        now,
        Math.ceil(ADAPTIVE_TUNING.settleMs / 100) + ADAPTIVE_TUNING.minSamples + 8,
        100,
      )
    expect(q.level).toBe(QUALITY_LEVELS.length - 1)
    const changesAtFloor = q.changes
    now = feed(q, now, 60, 100)
    expect(q.level).toBe(QUALITY_LEVELS.length - 1)
    expect(q.changes).toBe(changesAtFloor)
  })

  it('keeps the level through inactivity instead of resetting quality', () => {
    const q = new AdaptiveQuality()
    let now = feed(q, 0, ADAPTIVE_TUNING.minSamples, 40)
    now = feed(q, now, Math.ceil(ADAPTIVE_TUNING.downDwellMs / 40) + 1, 40)
    expect(q.level).toBe(1)
    // A long menu / death / hidden-tab stretch: level persists, evidence is gone.
    q.record(now + 60_000, false)
    now = feed(q, now, ADAPTIVE_TUNING.minSamples - 1, 16.7)
    expect(q.level).toBe(1)
  })

  it('labels levels for the perf meter', () => {
    expect(qualityLabel(0)).toBe(`100% scale, MSAA 4x (level 0/${QUALITY_LEVELS.length - 1})`)
    expect(qualityLabel(QUALITY_LEVELS.length - 1)).toBe(
      `50% scale, MSAA 2x (level ${QUALITY_LEVELS.length - 1}/${QUALITY_LEVELS.length - 1})`,
    )
  })
})
