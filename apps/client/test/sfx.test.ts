import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  dryEventVol,
  SOUND_IDS,
  SOUND_SPECS,
  Sfx,
  ATTN_IDLE,
  ATTN_NONE,
  ATTN_STATIC,
  distanceGain,
  fireSoundId,
  hitSoundId,
  stateSounds,
} from '../src/sfx'

// Issue #53 slice 3: sounds. The reference sample set is [U] (closed client). These are synthesized PLACEHOLDERS,
// not the reference samples; each has a spec so a real sample can replace it later.
describe('sound table (placeholders, [U])', () => {
  it('every id has a spec with a positive duration and a gain in (0, 1]', () => {
    for (const id of SOUND_IDS) {
      const s = SOUND_SPECS[id]
      expect(s.durMs).toBeGreaterThan(0)
      expect(s.gain).toBeGreaterThan(0)
      expect(s.gain).toBeLessThanOrEqual(1)
    }
  })
  it('fire sounds are per weapon, silenced differs, knife has none', () => {
    expect(fireSoundId('m4a1', false)).toBe('fire_m4a1')
    expect(fireSoundId('m4a1', true)).toBe('fire_silenced')
    expect(fireSoundId('usp', true)).toBe('fire_silenced')
    expect(fireSoundId('usp', false)).toBe('fire_usp')
    expect(fireSoundId('glock18', false)).toBe('fire_glock18')
    expect(fireSoundId('awp', false)).toBe('fire_awp')
    expect(fireSoundId('knife', false)).toBeNull()
  })
  it('a headshot hit sound is distinct from a body hit', () => {
    expect(hitSoundId('head')).toBe('hit_head')
    expect(hitSoundId('chest')).toBe('hit')
    expect(hitSoundId('legs')).toBe('hit')
  })
})

describe('distance attenuation (rows 1.96/1.97)', () => {
  // Quake-family engine rule (recalled, the engine is closed): gain = 1 - dist * attn / 1000,
  // clamped at 0; normal attenuation 0.8 (common/const.h:661-665). No geometry occlusion.
  it('is linear: 1 at the listener, 1 - 0.8 * d / 1000 inside range, silent from 1250 units', () => {
    expect(distanceGain(0)).toBe(1)
    expect(distanceGain(-5)).toBe(1)
    expect(distanceGain(500)).toBeCloseTo(0.6, 10)
    expect(distanceGain(1000)).toBeCloseTo(0.2, 10)
    expect(distanceGain(1250)).toBe(0)
    expect(distanceGain(100000)).toBe(0)
  })
  it('scales with the attenuation constant (static 1.25, idle 2.0, none 0)', () => {
    expect(distanceGain(400, ATTN_STATIC)).toBeCloseTo(0.5, 10)
    expect(distanceGain(400, ATTN_IDLE)).toBeCloseTo(0.2, 10)
    expect(distanceGain(100000, ATTN_NONE)).toBe(1)
  })
  it('an unknown position plays nothing', () => {
    expect(distanceGain(Number.NaN)).toBe(0)
  })
})

describe('Sfx player', () => {
  it('does nothing without an audio context (server, tests, blocked autoplay)', () => {
    const s = new Sfx(() => null)
    expect(() => s.play('dry', 1)).not.toThrow()
  })
  it('plays through the context with the gain scaled by distance gain, and ignores a zero-gain request', () => {
    const calls: string[] = []
    const gains: number[] = []
    const node = () => ({
      connect: () => node(),
      start: () => calls.push('start'),
      stop: () => {},
      frequency: { setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} },
      gain: {
        setValueAtTime: (v: number) => gains.push(v),
        exponentialRampToValueAtTime: () => {},
      },
      type: '',
      buffer: null,
    })
    const ctx = {
      currentTime: 0,
      sampleRate: 8000,
      destination: {},
      createOscillator: node,
      createGain: node,
      createBufferSource: node,
      createBuffer: () => ({ getChannelData: () => new Float32Array(100) }),
    }
    const s = new Sfx(() => ctx as never)
    s.play('fire_m4a1', 1)
    expect(calls.length).toBeGreaterThan(0)
    const n = calls.length
    s.play('fire_m4a1', 0)
    expect(calls.length).toBe(n)
    expect(gains[0]).toBeCloseTo(SOUND_SPECS.fire_m4a1.gain, 9)
    s.play('fire_m4a1', 0.5)
    expect(gains[gains.length - 1]).toBeCloseTo(SOUND_SPECS.fire_m4a1.gain * 0.5, 9)
    s.play('fire_m4a1', 7) // distance gain above 1 is clamped
    expect(gains[gains.length - 1]).toBeCloseTo(SOUND_SPECS.fire_m4a1.gain, 9)
  })
})

describe('state change sounds (own gun)', () => {
  const g = (
    o: Partial<{ weapon: string; reloading: boolean; ammo: number; silenced: boolean }> = {},
  ) => ({
    weapon: 'm4a1',
    reloading: false,
    ammo: 10,
    silenced: false,
    ...o,
  })
  it('deploy on the first snapshot (spawn or join); nothing when nothing changed', () => {
    expect(stateSounds(undefined, g())).toEqual(['deploy'])
    expect(stateSounds(g(), g())).toEqual([])
  })
  it('reload start on the rising edge only', () => {
    expect(stateSounds(g(), g({ reloading: true }))).toEqual(['reload_start'])
    expect(stateSounds(g({ reloading: true }), g({ reloading: true }))).toEqual([])
  })
  it('clip-in when a reload finishes with more ammo, not when it is cancelled', () => {
    expect(stateSounds(g({ reloading: true }), g({ ammo: 30 }))).toEqual(['reload_clip'])
    expect(stateSounds(g({ reloading: true }), g())).toEqual([])
  })
  it('deploy on every weapon change, the knife slot included', () => {
    expect(stateSounds(g(), g({ weapon: 'usp' }))).toEqual(['deploy'])
    expect(stateSounds(g(), g({ weapon: 'knife' }))).toEqual(['deploy'])
  })
})

describe('silencer toggle sounds (detector net: every toggle must be audible)', () => {
  // One directed case per silencer weapon in the map scope (USP 3.13 s / M4A1 2.0 s toggles).
  // Mutation anchor: dropping `silenced` from the GunView compare turns both red.
  for (const weapon of ['usp', 'm4a1'] as const) {
    it(`${weapon}: attach plays silencer_on, detach plays silencer_off`, () => {
      const g = (silenced: boolean) => ({ weapon, reloading: false, ammo: 10, silenced })
      expect(stateSounds(g(false), g(true))).toEqual(['silencer_on'])
      expect(stateSounds(g(true), g(false))).toEqual(['silencer_off'])
    })
  }
  it('no toggle sound on a weapon change, a spawn, or a steady state', () => {
    const g = (weapon: string, silenced: boolean) => ({
      weapon,
      reloading: false,
      ammo: 10,
      silenced,
    })
    expect(stateSounds(g('m4a1', false), g('usp', true))).toEqual(['deploy'])
    expect(stateSounds(undefined, g('usp', true))).toEqual(['deploy'])
    expect(stateSounds(g('usp', true), g('usp', true))).toEqual([])
  })
  it('a toggle landing on the reload-finish snapshot keeps both sounds', () => {
    const prev = { weapon: 'usp', reloading: true, ammo: 3, silenced: false }
    const cur = { weapon: 'usp', reloading: false, ammo: 12, silenced: true }
    expect(stateSounds(prev, cur)).toEqual(['reload_clip', 'silencer_on'])
  })
})

describe('browser audio context (autoplay policy)', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.resetModules()
  })
  it('survives a throwing AudioContext constructor and retries construction on the next call', async () => {
    let constructs = 0
    vi.stubGlobal(
      'AudioContext',
      class {
        constructor() {
          constructs++
          if (constructs === 1) throw new Error('AudioContext limit reached')
        }
      },
    )
    const { browserCtx } = await import('../src/sfx')
    expect(browserCtx()).toBeNull() // constructor threw: caught, null, no crash
    expect(constructs).toBe(1)
    expect(browserCtx()).not.toBeNull() // the failure is not cached: this call retries construction
    expect(constructs).toBe(2)
  })
  it('retries resume() on every call while suspended (a later user gesture unlocks it), then stops', async () => {
    let resumes = 0
    const ctx = {
      state: 'suspended',
      resume() {
        resumes++
        return Promise.resolve()
      },
    }
    vi.stubGlobal('AudioContext', function () {
      return ctx // a constructor returning an object yields that object: the stub context
    })
    const { browserCtx } = await import('../src/sfx')
    browserCtx()
    browserCtx()
    expect(resumes).toBe(2)
    ctx.state = 'running'
    browserCtx()
    expect(resumes).toBe(2) // running: no more resume attempts
  })
  it('falls back to webkitAudioContext when AudioContext is absent (older WebKit)', async () => {
    const ctx = { state: 'running', resume: () => Promise.resolve() }
    vi.stubGlobal('webkitAudioContext', function () {
      return ctx
    })
    const { browserCtx } = await import('../src/sfx')
    expect(browserCtx()).toBe(ctx)
  })
})

describe('dry-fire event volume (detector net: an empty click is audible in earshot)', () => {
  it('own click plays at full volume', () => {
    expect(dryEventVol(7, 7, null)).toBe(1)
  })
  it('another player plays on the distance curve, quieter farther out', () => {
    const near = dryEventVol(8, 7, 100)
    const far = dryEventVol(8, 7, 800)
    expect(near).not.toBeNull()
    expect(far).not.toBeNull()
    expect(near as number).toBeGreaterThan(far as number)
    expect(far as number).toBeGreaterThan(0)
  })
  it('another player with an unknown position is inaudible', () => {
    expect(dryEventVol(8, 7, null)).toBeNull()
  })
})
