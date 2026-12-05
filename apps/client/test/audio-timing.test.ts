import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { audioLatencyInfo, Sfx, SOUND_SPECS, type AudioCtxLike } from '../src/sfx'

// Row E13 (docs/fidelity-coverage.md List 4), replica side: sound event timing and Web Audio
// output latency. The event-to-schedule half is pinned here against the real Sfx class: a sound
// must start at ctx.currentTime with zero added scheduling delay, so the whole event-to-ear
// budget is snapshot arrival plus the browser-reported output latency fields (measured in the
// browser and recorded in the ledger). Bound, justified a priori: the judge's audio guide is
// <~50 ms output latency; scheduling must add 0 ms on top of it.

interface Call {
  name: string
  t?: number
  v?: number
}

function fakeCtx(now: number): { ctx: AudioCtxLike; calls: Call[] } {
  const calls: Call[] = []
  const param = (label: string) => ({
    setValueAtTime: (v: number, t: number) => {
      calls.push({ name: `${label}.setValueAtTime`, t, v })
    },
    exponentialRampToValueAtTime: (v: number, t: number) => {
      calls.push({ name: `${label}.exponentialRamp`, t, v })
    },
  })
  const node = (label: string) => ({
    connect: () => node(label),
    start: (t?: number) => calls.push({ name: `${label}.start`, t }),
    stop: (t?: number) => calls.push({ name: `${label}.stop`, t }),
    frequency: param(`${label}.frequency`),
    gain: param(`${label}.gain`),
    type: '',
    buffer: null as unknown,
  })
  const ctx: AudioCtxLike = {
    currentTime: now,
    sampleRate: 48000,
    destination: {},
    createOscillator: () => node('osc'),
    createGain: () => node('gain'),
    createBufferSource: () => node('buf'),
    createBuffer: () => ({ getChannelData: () => new Float32Array(100) }),
  }
  return { ctx, calls }
}

describe('E13 event-to-schedule timing (replica side)', () => {
  it('a tone sound starts at ctx.currentTime exactly, and its envelope ends at currentTime + dur', () => {
    const now = 12.345
    const { ctx, calls } = fakeCtx(now)
    new Sfx(() => ctx).play('hit', 1)
    const dur = SOUND_SPECS.hit.durMs / 1000
    const oscStart = calls.find((c) => c.name === 'osc.start')
    const oscStop = calls.find((c) => c.name === 'osc.stop')
    expect(oscStart?.t, 'start time = ctx.currentTime, zero added delay').toBe(now)
    expect(oscStop?.t).toBeCloseTo(now + dur, 9)
    // No part of the envelope may be scheduled before the event or after a one-tick grace.
    for (const c of calls) {
      if (c.t === undefined) continue
      expect(c.t).toBeGreaterThanOrEqual(now)
      expect(c.t).toBeLessThanOrEqual(now + dur + 1e-9)
    }
  })

  it('a noise sound starts at ctx.currentTime exactly and stops at currentTime + dur', () => {
    const now = 3.21
    const { ctx, calls } = fakeCtx(now)
    new Sfx(() => ctx).play('fire_m4a1', 1)
    const dur = SOUND_SPECS.fire_m4a1.durMs / 1000
    expect(calls.find((c) => c.name === 'buf.start')?.t).toBe(now)
    expect(calls.find((c) => c.name === 'buf.stop')?.t).toBeCloseTo(now + dur, 9)
  })

  it('back-to-back sounds at the same currentTime get the same start time (no serialization drift)', () => {
    const now = 7.77
    const { ctx, calls } = fakeCtx(now)
    const s = new Sfx(() => ctx)
    s.play('fire_glock18', 1)
    s.play('dry', 1)
    const starts = calls.filter((c) => c.name.endsWith('.start'))
    expect(starts.length).toBe(2)
    for (const c of starts) expect(c.t).toBe(now)
  })
})

describe('E13 audioLatencyInfo (browser-reported output latency)', () => {
  it('is null without a context (pre-gesture, no WebAudio)', () => {
    expect(audioLatencyInfo(null)).toBeNull()
  })

  it('sums the reported fields in ms and passes state and sampleRate through', () => {
    const { ctx } = fakeCtx(0)
    ctx.state = 'running'
    ctx.baseLatency = 0.01
    ctx.outputLatency = 0.02
    const info = audioLatencyInfo(ctx)
    expect(info?.baseLatencyMs).toBeCloseTo(10, 9)
    expect(info?.outputLatencyMs).toBeCloseTo(20, 9)
    expect(info?.totalMs).toBeCloseTo(30, 9)
    expect(info?.state).toBe('running')
    expect(info?.sampleRate).toBe(48000)
  })

  it('reports unreported fields as null, never as a zero claim', () => {
    const { ctx } = fakeCtx(0)
    const info = audioLatencyInfo(ctx)
    expect(info?.baseLatencyMs).toBeNull()
    expect(info?.outputLatencyMs).toBeNull()
    expect(info?.totalMs).toBeNull()
  })

  it('treats one missing field as zero in the sum, with the field itself still null', () => {
    const { ctx } = fakeCtx(0)
    ctx.baseLatency = 0.005333
    const info = audioLatencyInfo(ctx)
    expect(info?.outputLatencyMs).toBeNull()
    expect(info?.totalMs).toBeCloseTo(5.333, 3)
  })
})

describe('E13 event routing (source-text pin)', () => {
  // handleEvent drives every event sound (fire feedback, steps, hits, dry). It must be called
  // from the snapshot-message handler (sounds on receipt), never from the interpolation path
  // (which would add INTERP_MS of presentation delay to event audio). If someone reroutes
  // event sounds through the interp timeline, this test fails.
  const mainSrc = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8')
  const interpSrc = readFileSync(new URL('../src/interp.ts', import.meta.url), 'utf8')

  it('handleEvent is driven from the snapshot handler on receipt', () => {
    const snapBlock = mainSrc.match(
      /m\.t === 'snap'[\s\S]{0,2000}?for \(const e of m\.events\) handleEvent\(e, m\)/,
    )
    expect(
      snapBlock,
      'for (const e of m.events) handleEvent(e, m) inside the snap branch',
    ).not.toBeNull()
  })

  it('the interpolation module knows nothing about events or sounds', () => {
    expect(interpSrc.includes('handleEvent')).toBe(false)
    expect(interpSrc.includes('sfx')).toBe(false)
    expect(interpSrc.includes('.events')).toBe(false)
  })
})
