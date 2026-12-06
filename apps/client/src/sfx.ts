// Placeholder sounds (issue #53 slice 3). The reference sample set is [U] (closed client): these are synthesized
// stand-ins, NOT the reference samples. Each has a spec so a real sample can replace it. Presentation only.

export const SOUND_IDS = [
  'fire_m4a1',
  'fire_usp',
  'fire_glock18',
  'fire_awp',
  'fire_silenced',
  'silencer_on',
  'silencer_off',
  'dry',
  'knife_swing',
  'knife_hit',
  'knife_stab',
  'knife_hitwall',
  'reload_start',
  'reload_clip',
  'deploy',
  'hit',
  'hit_head',
  'scope',
  'step_concrete',
  'step_metal',
  'step_grate',
  'step_tile',
  'step_slosh',
  'step_dirt',
  'step_vent',
  'step_water',
] as const
export type SoundId = (typeof SOUND_IDS)[number]

export interface SoundSpec {
  /** 'noise' = filtered noise burst (shots, clicks), 'tone' = falling sine (hit markers). */
  kind: 'noise' | 'tone'
  freq: number
  endFreq: number
  durMs: number
  gain: number
}

export const SOUND_SPECS: Record<SoundId, SoundSpec> = {
  fire_m4a1: { kind: 'noise', freq: 1800, endFreq: 300, durMs: 110, gain: 0.5 },
  // [U] placeholders (reference samples are closed client art). Reference sounds, all server
  // EMIT_SOUND: knife_slash1/2 only on a miss (wpn_knife.cpp:342 swing, :527 stab), knife_hit1-4
  // on a player-hit swing (:414-417), knife_stab.wav on a player-hit stab (:601), knife_hitwall1
  // on a world hit (:458, :641). The client-event path (EV_Knife -> knife_miss1) never fires in
  // the real game: CKnife::WeaponAnimation (wpn_knife.cpp:103-117) is NOXREF and uncalled.
  knife_swing: { kind: 'noise', freq: 900, endFreq: 2200, durMs: 180, gain: 0.35 },
  knife_hit: { kind: 'noise', freq: 400, endFreq: 120, durMs: 90, gain: 0.5 },
  knife_stab: { kind: 'noise', freq: 300, endFreq: 80, durMs: 140, gain: 0.55 },
  knife_hitwall: { kind: 'noise', freq: 1400, endFreq: 700, durMs: 50, gain: 0.4 },
  fire_usp: { kind: 'noise', freq: 1500, endFreq: 250, durMs: 90, gain: 0.4 },
  fire_glock18: { kind: 'noise', freq: 2000, endFreq: 350, durMs: 80, gain: 0.4 },
  fire_awp: { kind: 'noise', freq: 900, endFreq: 100, durMs: 280, gain: 0.8 },
  fire_silenced: { kind: 'noise', freq: 1200, endFreq: 400, durMs: 60, gain: 0.2 },
  // Silencer attach/detach (rows 1.18/1.20): the reference wires per-weapon samples to the toggle
  // animation (usp_silencer_on/off, m4a1_silencer_on/off, server-precached in wpn_usp.cpp:39-40 /
  // wpn_m4a1.cpp:41-42); those samples are closed client art [U], so these are one shared
  // placeholder pair - a slow zip up for attach, down for detach. Split per weapon if the real
  // samples ever land.
  silencer_on: { kind: 'noise', freq: 600, endFreq: 2400, durMs: 220, gain: 0.3 },
  silencer_off: { kind: 'noise', freq: 2400, endFreq: 600, durMs: 220, gain: 0.3 },
  dry: { kind: 'noise', freq: 4000, endFreq: 3000, durMs: 25, gain: 0.25 },
  reload_start: { kind: 'noise', freq: 2500, endFreq: 1500, durMs: 60, gain: 0.3 },
  reload_clip: { kind: 'noise', freq: 3000, endFreq: 1800, durMs: 70, gain: 0.3 },
  deploy: { kind: 'noise', freq: 2200, endFreq: 1200, durMs: 80, gain: 0.25 },
  hit: { kind: 'tone', freq: 1200, endFreq: 800, durMs: 70, gain: 0.3 },
  // Scope zoom in/out [U placeholder]: a short mechanical click-whirr, not the reference sample.
  scope: { kind: 'noise', freq: 2600, endFreq: 900, durMs: 120, gain: 0.3 },
  hit_head: { kind: 'tone', freq: 1900, endFreq: 1300, durMs: 110, gain: 0.4 },
  // Footstep placeholders (row 1.51): one stand-in per surface class, event volume scales at play time.
  step_concrete: { kind: 'noise', freq: 900, endFreq: 200, durMs: 60, gain: 0.35 },
  step_metal: { kind: 'noise', freq: 1600, endFreq: 500, durMs: 80, gain: 0.35 },
  step_grate: { kind: 'noise', freq: 1400, endFreq: 400, durMs: 75, gain: 0.35 },
  step_tile: { kind: 'noise', freq: 1200, endFreq: 300, durMs: 60, gain: 0.35 },
  step_slosh: { kind: 'noise', freq: 700, endFreq: 150, durMs: 90, gain: 0.35 },
  step_dirt: { kind: 'noise', freq: 600, endFreq: 120, durMs: 70, gain: 0.35 },
  step_vent: { kind: 'noise', freq: 1800, endFreq: 600, durMs: 90, gain: 0.35 },
  step_water: { kind: 'noise', freq: 800, endFreq: 200, durMs: 100, gain: 0.35 },
}

const FIRE_BY_WEAPON: Record<string, SoundId> = {
  m4a1: 'fire_m4a1',
  usp: 'fire_usp',
  glock18: 'fire_glock18',
  awp: 'fire_awp',
}

export function fireSoundId(weaponId: string, silenced: boolean): SoundId | null {
  if (weaponId === 'knife') return null
  if (silenced) return 'fire_silenced'
  return FIRE_BY_WEAPON[weaponId] ?? 'fire_m4a1'
}

/** Footstep sample per surface class [U placeholder]; unknown classes fall to concrete. */
export function stepSoundId(surface: string): SoundId {
  const id = `step_${surface}`
  return (SOUND_IDS as readonly string[]).includes(id) ? (id as SoundId) : 'step_concrete'
}

/** Dry-fire click volume for an event: full for me, the distance curve for everyone else
 * (reference PlayEmptySound is server-emitted, audible in earshot; the sim's bots already hear
 * it - botsense.ts). null = inaudible (another player whose position is unknown). */
export function dryEventVol(id: number, myId: number, dist: number | null): number | null {
  if (id === myId) return 1
  return dist === null ? null : distanceGain(dist)
}

export function hitSoundId(group: string): SoundId {
  return group === 'head' ? 'hit_head' : 'hit'
}

export interface GunView {
  weapon: string
  reloading: boolean
  ammo: number
  /** Optional in the snapshot type (FireState); an absent flag reads as unsilenced. */
  silenced?: boolean
}

/** Sounds for a change in MY held-gun state between two snapshots: reload start, reload finished (clip in), deploy on a weapon change, silencer attach/detach on the mode flip. No previous state = a spawn or join: deploy. */
export function stateSounds(prev: GunView | undefined, cur: GunView): SoundId[] {
  if (!prev) return ['deploy']
  if (prev.weapon !== cur.weapon) return ['deploy'] // the knife slot draws with a sound too
  const out: SoundId[] = []
  if (!prev.reloading && cur.reloading) out.push('reload_start')
  if (prev.reloading && !cur.reloading && cur.ammo > prev.ammo) out.push('reload_clip')
  // The sim flips the flag at toggle start (gun.ts toggleSilencer) and emits no event; the
  // snapshot edge is the only signal. The reference plays the sample over the whole toggle
  // animation (2.0 s M4A1 / 3.13 s USP) - one placeholder at the edge is the experiential match.
  if (!prev.silenced && cur.silenced) out.push('silencer_on')
  if (prev.silenced && !cur.silenced) out.push('silencer_off')
  return out
}

/** Sound attenuation constants (common/const.h:661-665). */
export const ATTN_NONE = 0
export const ATTN_NORM = 0.8
export const ATTN_IDLE = 2.0
export const ATTN_STATIC = 1.25
/** Engine nominal clip distance in the Quake-family rule (recalled, closed engine). */
const SOUND_CLIP_DISTANCE = 1000

/**
 * Other players' sounds fall off linearly with distance (world units): gain = 1 - dist * attn /
 * 1000, clamped to [0, 1] (rows 1.96/1.97). Weapons and footsteps use normal attenuation, so
 * they go silent at 1250 units. No geometry occlusion. The curve is the recalled Quake-family
 * rule; the engine itself is closed, so it is an interpretation with no source oracle.
 */
export function distanceGain(dist: number, attn: number = ATTN_NORM): number {
  if (Number.isNaN(dist)) return 0
  if (dist <= 0) return 1
  return Math.min(1, Math.max(0, 1 - (dist * attn) / SOUND_CLIP_DISTANCE))
}

interface ParamLike {
  setValueAtTime(v: number, t: number): unknown
  exponentialRampToValueAtTime(v: number, t: number): unknown
}
interface NodeLike {
  connect(n: unknown): unknown
  start?(t?: number): void
  stop?(t?: number): void
  frequency?: ParamLike
  gain?: ParamLike
  type?: string
  buffer?: unknown
}
export interface AudioCtxLike {
  currentTime: number
  sampleRate: number
  destination: unknown
  state?: string
  /** Seconds from a scheduled start to the device output (Chrome: render quantum + platform). */
  baseLatency?: number
  /** Seconds of additional output path latency (some platforms; 0 or absent elsewhere). */
  outputLatency?: number
  resume?: () => Promise<void>
  createOscillator(): NodeLike
  createGain(): NodeLike
  createBufferSource(): NodeLike
  createBuffer(ch: number, len: number, rate: number): { getChannelData(c: number): Float32Array }
}

export class Sfx {
  constructor(private readonly getCtx: () => AudioCtxLike | null) {}

  /** vol: 0..1 distance gain; a zero request plays nothing. */
  play(id: SoundId, vol: number): void {
    const ctx = this.getCtx()
    if (!ctx || !(vol > 0)) return
    const s = SOUND_SPECS[id]
    const t = ctx.currentTime
    const dur = s.durMs / 1000
    const g = ctx.createGain()
    const peak = Math.min(1, s.gain * Math.min(1, vol))
    g.gain?.setValueAtTime(peak, t)
    g.gain?.exponentialRampToValueAtTime(0.0001, t + dur)
    g.connect(ctx.destination)
    if (s.kind === 'tone') {
      const o = ctx.createOscillator()
      o.type = 'sine'
      o.frequency?.setValueAtTime(s.freq, t)
      o.frequency?.exponentialRampToValueAtTime(s.endFreq, t + dur)
      o.connect(g)
      o.start?.(t)
      o.stop?.(t + dur)
      return
    }
    const n = Math.max(1, Math.floor(ctx.sampleRate * dur))
    const buf = ctx.createBuffer(1, n, ctx.sampleRate)
    const d = buf.getChannelData(0)
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1
    const src = ctx.createBufferSource()
    src.buffer = buf
    src.connect(g)
    src.start?.(t)
    src.stop?.(t + dur)
  }
}

/**
 * Real browser context, created lazily so autoplay rules are met. Construction can throw (context limits):
 * that failure is not cached, so the next call retries. While the context is suspended every call resumes
 * it again, so the first user gesture after a blocked start unlocks the sound; callers invoke this per play.
 */
let shared: AudioCtxLike | null | undefined
export function browserCtx(): AudioCtxLike | null {
  if (shared === undefined) {
    const g = globalThis as {
      AudioContext?: new () => AudioCtxLike
      webkitAudioContext?: new () => AudioCtxLike
    }
    const AC = g.AudioContext ?? g.webkitAudioContext // older WebKit only has the prefixed one
    if (!AC) {
      shared = null // no WebAudio at all: never worth retrying
      return null
    }
    try {
      shared = new AC()
    } catch {
      return null
    }
  }
  if (shared && shared.state === 'suspended') shared.resume?.()?.catch(() => {})
  return shared
}

export interface AudioLatencyInfo {
  state: string | null
  sampleRate: number | null
  /** Milliseconds, null when the browser does not report the field. */
  baseLatencyMs: number | null
  outputLatencyMs: number | null
  /** Sum of the reported fields; null when neither is reported. */
  totalMs: number | null
}

/**
 * Row E13: the output-latency half of the audio budget (judge guide <~50 ms). Scheduling adds
 * nothing on top (sounds start at ctx.currentTime, pinned in audio-timing.test.ts), so the
 * event-to-ear latency is snapshot arrival plus these reported fields. null fields are
 * unreported by the browser, never a zero claim.
 */
export function audioLatencyInfo(ctx: AudioCtxLike | null): AudioLatencyInfo | null {
  if (!ctx) return null
  const base = typeof ctx.baseLatency === 'number' ? ctx.baseLatency * 1000 : null
  const out = typeof ctx.outputLatency === 'number' ? ctx.outputLatency * 1000 : null
  return {
    state: ctx.state ?? null,
    sampleRate: typeof ctx.sampleRate === 'number' ? ctx.sampleRate : null,
    baseLatencyMs: base,
    outputLatencyMs: out,
    totalMs: base === null && out === null ? null : (base ?? 0) + (out ?? 0),
  }
}
