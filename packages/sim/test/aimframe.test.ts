import { describe, expect, it } from 'vitest'
import {
  AIM_ANIMS,
  type AimFrameState,
  advanceAimFrame,
  aimFrameRate,
  aimFrameSampler,
  aimSampleAt,
  newAimFrame,
} from '../src/aimframe'

// Pure phase state, not wired to hit boxes (docs/hitbox-live-pose.md "Aim-frame phase"): source-derived pins, no behaviour change.
const DT = 0.01
const run = (s: AimFrameState, seq: 'knife' | 'elite', from: number, ticks: number) => {
  for (let i = 1; i <= ticks; i++) advanceAimFrame(s, seq, from + i * DT)
}

describe('aim-frame phase (animating.cpp:14-42)', () => {
  it('rate = fps x 256 / (numframes - 1): knife 102.4, elite 85.333 units per second', () => {
    expect(aimFrameRate(AIM_ANIMS.knife)).toBeCloseTo(102.4, 9)
    expect(aimFrameRate(AIM_ANIMS.elite)).toBeCloseTo(256 / 3, 9)
  })
  it('the first advance only stamps animtime (dt is 0 when animtime was 0); then 1.024 units per 10 ms tick for the knife', () => {
    const s = newAimFrame()
    advanceAimFrame(s, 'knife', 5)
    expect(s.frame).toBe(0)
    advanceAimFrame(s, 'knife', 5.01)
    expect(s.frame).toBeCloseTo(1.024, 9)
    advanceAimFrame(s, 'knife', 5.02)
    expect(s.frame).toBeCloseTo(2.048, 9)
  })
  it('elite advances at 0.8533 per tick', () => {
    const s = newAimFrame()
    run(s, 'elite', 1, 1) // stamp
    run(s, 'elite', 1.01, 10)
    expect(s.frame).toBeCloseTo(8.5333, 3)
  })
  it('wraps mod 256: the knife loops in 2.5 s, the elite in 3.0 s', () => {
    const k = newAimFrame()
    advanceAimFrame(k, 'knife', 1)
    run(k, 'knife', 1, 250)
    expect(k.frame < 0.01 || k.frame > 255.99).toBe(true)
    const k2 = newAimFrame()
    advanceAimFrame(k2, 'knife', 1)
    run(k2, 'knife', 1, 260)
    expect(k2.frame).toBeCloseTo(10.24, 6)
    const e = newAimFrame()
    advanceAimFrame(e, 'elite', 1)
    run(e, 'elite', 1, 310)
    expect(e.frame).toBeCloseTo(256 * (310 / 300) - 256, 6)
  })
  it('after 20 s the frame has wrapped, not clamped at 255 (the sequences loop: STUDIO_LOOPING)', () => {
    const k = newAimFrame()
    advanceAimFrame(k, 'knife', 1)
    run(k, 'knife', 1, 2001)
    expect(k.frame).toBeCloseTo(2001 * 1.024 - 8 * 256, 5)
    expect(k.frame).toBeLessThan(255)
    const e = newAimFrame()
    advanceAimFrame(e, 'elite', 1)
    run(e, 'elite', 1, 2001)
    expect(e.frame).toBeCloseTo(2001 * (256 / 300) - 6 * 256, 5)
  })
  it('a different aim sequence resets the frame to 0 (SetAnimation)', () => {
    const s = newAimFrame()
    advanceAimFrame(s, 'knife', 1)
    run(s, 'knife', 1, 100)
    expect(s.frame).toBeGreaterThan(100)
    advanceAimFrame(s, 'elite', 2.01)
    expect(s.seq).toBe('elite')
    expect(s.frame).toBeLessThan(1)
  })
  it('a step of 1 ms or less does not advance (dt <= 0.001)', () => {
    const s = newAimFrame()
    advanceAimFrame(s, 'knife', 1)
    advanceAimFrame(s, 'knife', 1.001)
    expect(s.frame).toBe(0)
    advanceAimFrame(s, 'knife', 1.0021)
    // animtime is stamped even when the step is skipped, so the next dt is measured from 1.001
    expect(s.frame).toBeCloseTo(0.0011 * 102.4, 6)
  })
})

describe('hit box sampling index (f = frame x (numframes - 1) / 256)', () => {
  it('frame 128 of 31 frames samples exactly frame 15', () => {
    expect(aimSampleAt(128, AIM_ANIMS.knife)).toEqual({ i0: 15, i1: 16, frac: 0 })
  })
  it('frame 64.5 lerps between 7 and 8', () => {
    const r = aimSampleAt(64.5, AIM_ANIMS.knife)
    expect(r.i0).toBe(7)
    expect(r.i1).toBe(8)
    expect(r.frac).toBeCloseTo((64.5 * 30) / 256 - 7, 9)
  })
  it('the top of the loop stays inside the sequence (index 29 to 30, never 31)', () => {
    const r = aimSampleAt(255.99, AIM_ANIMS.elite)
    expect(r.i0).toBe(29)
    expect(r.i1).toBe(30)
  })
  it('the sampler seam is null before any advance and follows the state after', () => {
    const s = newAimFrame()
    expect(aimFrameSampler(s)).toBeNull()
    advanceAimFrame(s, 'knife', 1)
    advanceAimFrame(s, 'knife', 1.5)
    expect(aimFrameSampler(s)).toEqual(aimSampleAt(s.frame, AIM_ANIMS.knife))
  })
})
