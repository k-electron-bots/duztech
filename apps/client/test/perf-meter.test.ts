import { describe, expect, it } from 'vitest'
import {
  captureWindowLabel,
  FrameCapture,
  formatPerfSummary,
  perfMeterEnabled,
  summarizeFrames,
} from '../src/perf-meter'

describe('opt-in frame meter', () => {
  it('is absent by default and enabled only by the diagnostic flag', () => {
    for (const search of ['', '?perf', '?perf=0', '?perf=true', '?other=1'])
      expect(perfMeterEnabled(search)).toBe(false)
    expect(perfMeterEnabled('?perf=1')).toBe(true)
  })

  it('uses nearest rank, actual elapsed time, and a strict 33 ms threshold', () => {
    const result = summarizeFrames(
      [34, 16, 110, 33].map((interval, i) => ({ interval, sim: i + 1, submit: i + 5 })),
    )
    expect(result).toEqual({
      count: 4,
      elapsed: 193,
      fps: 4000 / 193,
      over33: 2,
      frame: { p50: 33, p95: 110, p99: 110 },
      sim: { p50: 2, p95: 4, p99: 4 },
      submit: { p50: 6, p95: 8, p99: 8 },
    })
  })

  it('captures a contiguous interval, never a hidden/unlocked gap, and keeps results for copying', () => {
    const meter = new FrameCapture()
    meter.record(100, false, 0, 0)
    meter.record(200, true, 1, 2)
    meter.record(216, true, 2, 3)
    meter.record(260, false, 0, 0)
    meter.record(20_000, true, 0, 0)
    expect(meter.state).toBe('done')
    expect(meter.summary()).toMatchObject({ count: 1, elapsed: 16, over33: 0 })
    meter.reset()
    expect(meter.state).toBe('armed')
    expect(meter.summary().count).toBe(0)
  })

  it('retains long in-play stalls and freezes the first window', () => {
    const meter = new FrameCapture()
    meter.record(100, true, 1, 2)
    meter.record(31_100, true, 2, 3)
    meter.record(31_116, true, 5, 5)
    expect(meter.state).toBe('done')
    expect(meter.summary()).toMatchObject({ count: 1, elapsed: 31_000, over33: 1 })
  })

  it('caches one completed summary and labels partial vs full windows', () => {
    const meter = new FrameCapture()
    meter.record(0, true, 1, 2)
    meter.record(2_000, true, 1, 2)
    meter.record(3_000, false, 0, 0)
    const completed = meter.summary()
    expect(meter.summary()).toBe(completed)
    expect(captureWindowLabel(completed.elapsed)).toBe(
      'Partial capture (ended early): 2.0 s of 15 s target.',
    )
    meter.reset()
    meter.record(0, true, 1, 2)
    meter.record(15_000, true, 1, 2)
    expect(meter.summary()).not.toBe(completed)
    expect(captureWindowLabel(meter.summary().elapsed)).toBe(
      'Capture complete: 15.0 s (15 s target).',
    )
  })

  it('marks captured metadata and time attribution honestly', () => {
    const summary = formatPerfSummary(
      {
        build: 'abc',
        viewport: '1920×1080',
        backing: '1920×1080',
        dpr: 1,
        userAgent: 'browser',
        adapter: 'NVIDIA',
      },
      summarizeFrames([{ interval: 16, sim: 1, submit: 2 }]),
    )
    expect(summary).toContain('build abc')
    expect(summary).toContain('1920×1080')
    expect(summary).toContain('Full browser user agent: browser')
    expect(summary).toContain('Partial capture (ended early): 0.0 s of 15 s target.')
    expect(summary).toContain('Callback intervals are not completed or presented GPU frames.')
    expect(summary).toContain('WebGL renderer: NVIDIA')
    expect(summary).not.toContain('Adaptive quality')
    expect(summary).toContain('CPU times are not GPU completion or server tick measurements.')
  })

  it('includes the live adaptive quality level when a provider supplies it', () => {
    const summary = formatPerfSummary(
      {
        build: 'abc',
        viewport: '1920×1080',
        backing: '1920×1080',
        dpr: 1,
        userAgent: 'browser',
        adapter: 'NVIDIA',
        quality: '70% scale, MSAA 2x (level 4/6), 3 changes since load',
      },
      summarizeFrames([{ interval: 16, sim: 1, submit: 2 }]),
    )
    expect(summary).toContain(
      'Adaptive quality: 70% scale, MSAA 2x (level 4/6), 3 changes since load',
    )
  })
})
