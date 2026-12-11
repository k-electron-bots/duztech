/**
 * Learned policy: a small MLP over a fixed-length feature vector, plus seeded sampling of the discrete inputs.
 * Weights are plain JSON (tens of KB). The same weights and the same seed give the same inputs on either game,
 * because features come only from the shared Observation.
 */
import { type Action, emptyAction, type Policy } from './client'
import { OBS_VERSION, type Observation } from './obs'

export const MAX_TURN_DEG = 30
export const N_ENEMIES = 2
export const N_MATES = 2
export const N_SOUNDS = 2
// +6 terrain scalars, +2 nearest-enemy angular-error scalars (OBS_VERSION 4, spec 011)
export const FEATURES = 12 + N_ENEMIES * 9 + N_MATES * 4 + N_SOUNDS * 5 + 6 + 2
export const OUTPUTS = 12

export interface Layer {
  /** out x in. */
  w: number[][]
  b: number[]
  act: 'tanh' | 'relu' | 'none'
}
export interface Weights {
  version: 1
  obsVersion: number
  layers: Layer[]
}

/** mulberry32: tiny, fast, deterministic. One stream per agent. */
export function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
/** Seed for one agent in one cell of a batch; the reference side must derive it the same way. */
export function agentSeed(run: number, cell: number, agent: number): number {
  let h = 2166136261
  for (const v of [run, cell, agent]) {
    h ^= v + 0x9e3779b9
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

export function forward(w: Weights, x: number[]): number[] {
  let v = x
  for (const l of w.layers) {
    const out = l.b.map((bias, o) => {
      let s = bias
      const row = l.w[o] as number[]
      for (let i = 0; i < v.length; i++) s += (row[i] as number) * (v[i] as number)
      return l.act === 'tanh' ? Math.tanh(s) : l.act === 'relu' ? Math.max(0, s) : s
    })
    v = out
  }
  return v
}

const byDist = <T extends { fwd: number; right: number; up: number }>(xs: T[]) =>
  [...xs].sort((p, q) => Math.hypot(p.fwd, p.right, p.up) - Math.hypot(q.fwd, q.right, q.up))
const clamp = (x: number, lo = -1, hi = 1) => Math.max(lo, Math.min(hi, x))

/** Observation -> fixed-length features. Everything is in the agent's own view frame or normalized; no absolute yaw. */
export function features(o: Observation): number[] {
  const s = o.self
  const yaw = (s.yaw * Math.PI) / 180
  const vf = (s.vel[0] * Math.cos(yaw) + s.vel[1] * Math.sin(yaw)) / 250
  const vr = (s.vel[0] * Math.sin(yaw) - s.vel[1] * Math.cos(yaw)) / 250
  const f: number[] = [
    clamp(vf, -2, 2),
    clamp(vr, -2, 2),
    s.vel[2] / 500,
    s.pos[0] / 3000,
    s.pos[1] / 3000,
    s.pos[2] / 500,
    s.health / 100,
    s.armor / 100,
    Math.min(s.ammo, 40) / 40,
    (s.onGround ? 1 : 0) + (s.ducked ? 2 : 0) * 0.5,
    s.reloading ? 1 : 0,
    o.frozen ? 1 : 0,
  ]
  const enemies = byDist(o.enemies)
  for (let i = 0; i < N_ENEMIES; i++) {
    const e = enemies[i]
    if (!e) f.push(0, 0, 0, 0, 0, 0, 0, 0, 0)
    else
      f.push(
        1,
        e.fwd / 1000,
        e.right / 1000,
        e.up / 500,
        e.dist2d / 1000,
        e.parts[0] ? 1 : 0,
        e.parts[1] ? 1 : 0,
        e.parts[2] ? 1 : 0,
        e.relYaw / 180,
      )
  }
  const mates = byDist(o.mates)
  for (let i = 0; i < N_MATES; i++) {
    const m = mates[i]
    if (!m) f.push(0, 0, 0, 0)
    else f.push(1, m.fwd / 1000, m.right / 1000, m.seen ? 1 : 0)
  }
  const sounds = byDist(o.sounds)
  for (let i = 0; i < N_SOUNDS; i++) {
    const n = sounds[i]
    if (!n) f.push(0, 0, 0, 0, 0)
    else f.push(1, n.fwd / 2000, n.right / 2000, n.up / 500, n.kind === 'shot' ? 1 : 0)
  }
  const t = o.terrain
  f.push(t.selfWater, t.aheadWater, t.dropF, t.dropR, t.dropB, t.dropL)
  // OBS_VERSION 4 (spec 011): nearest-enemy angular error, from the same eye-frame components as its block.
  const e0 = enemies[0]
  f.push(
    e0 ? Math.atan2(e0.right, e0.fwd) / Math.PI : 0,
    e0 ? Math.atan2(e0.up, Math.hypot(e0.fwd, e0.right)) / (Math.PI / 2) : 0,
  )
  return f
}

const sig = (x: number) => 1 / (1 + Math.exp(-x))

/** Network outputs -> an Action. Continuous: forward, side, dyaw, dpitch. Bernoulli (seeded): fire, jump, duck, reload, scope. Slot: argmax of 3 logits over the protocol values 0 (no change), 2 (pistol), 3 (knife); the default loadout has no primary.
 * Temperature (spec 012, judge 12-10): each Bernoulli logit is divided by the declared match temperature T > 0
 * before the sigmoid; T = 1 is the frozen default and byte-compatible with pre-temperature weights, lower T
 * sharpens toward deterministic, higher T flattens toward coin flips. The draw order is fixed (fire, jump,
 * duck, reload, scope - five draws per decision, always) so both games consume the seeded stream identically. */
export function decode(out: number[], r: () => number, temperature = 1): Action {
  const a = emptyAction()
  a.forward = clamp(out[0] ?? 0)
  a.side = clamp(out[1] ?? 0)
  a.dyaw = clamp(out[2] ?? 0) * MAX_TURN_DEG
  a.dpitch = clamp(out[3] ?? 0) * MAX_TURN_DEG
  a.fire = r() < sig((out[4] ?? -9) / temperature)
  a.jump = r() < sig((out[5] ?? -9) / temperature)
  a.duck = r() < sig((out[6] ?? -9) / temperature)
  a.reload = r() < sig((out[7] ?? -9) / temperature)
  a.scope = r() < sig((out[8] ?? -9) / temperature)
  const sl = [out[9] ?? 0, out[10] ?? 0, out[11] ?? 0]
  const best = sl.indexOf(Math.max(...sl))
  a.slot = ([0, 2, 3] as const)[best] as 0 | 2 | 3
  return a
}

/** Refuse weights from another observation contract: a stale first layer would silently read the wrong features. */
export function assertWeights(w: Weights): void {
  if (w.obsVersion !== OBS_VERSION)
    throw new Error(`weights are for OBS_VERSION ${w.obsVersion}, this build is ${OBS_VERSION}`)
  const width = w.layers[0]?.w[0]?.length
  if (width !== FEATURES)
    throw new Error(`weights first layer is ${width} wide, this build has ${FEATURES} features`)
}

export function mlpPolicy(w: Weights, seed: number, temperature = 1): Policy {
  assertWeights(w)
  const r = rng(seed)
  return (obs) => decode(forward(w, features(obs)), r, temperature)
}

/** Random-init weights, for pipeline tests only (no learning here). */
export function randomWeights(seed: number, hidden = 32): Weights {
  const r = rng(seed)
  const mat = (o: number, i: number) =>
    Array.from({ length: o }, () => Array.from({ length: i }, () => (r() - 0.5) * 0.4))
  return {
    version: 1,
    obsVersion: OBS_VERSION,
    layers: [
      { w: mat(hidden, FEATURES), b: Array(hidden).fill(0), act: 'tanh' },
      { w: mat(OUTPUTS, hidden), b: Array(OUTPUTS).fill(0), act: 'none' },
    ],
  }
}
