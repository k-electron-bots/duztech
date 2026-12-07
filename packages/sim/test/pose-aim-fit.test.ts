import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { type LivePoseClass, poseBoneOrigins, slerp } from '../src/pose'

// Fit of the animated aim classes (knife seq 75, elite seq 26) against the rig's per-bone world dumps
// (DUZBONEHDR/DUZBONE in oracle/live-pose-classes/cls-*.trace.txt). Same method as tools/mdl/live_pose_classfit.py:
// per dump, search the gait yaw (0.125 deg) for the least rms over the 53 bone origins, pev->frame taken from the header.
// Measured over 40 dumps per class (mean / worst rms, units): knife 0.0710 / 0.0840, elite 0.0858 / 0.0996. The 0.1 bound
// is the reference class (reference fit: knife 0.005/0.080, elite 0.011/0.098), not a tuned margin; it is never raised.
// The pev->frame RATE is not confirmed here: consecutive dumps differ by a constant 188.416 (knife) / 114.347 (elite) frame
// units whatever their logged t jitter (0.202-0.207 s), so the dumps alias the loop; rate stays [R] (aimframe.ts).
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), 'fixtures/oracle/live-pose-classes')
interface Dump {
  seq: number
  gait: number
  b0: number
  b1: number
  frame: number
  org: number[]
  ax: number
  bones: number[][]
}
function parse(name: string): Dump[] {
  const out: Dump[] = []
  let cur: Dump | null = null
  for (const l of readFileSync(resolve(DIR, `${name}.trace.txt`), 'utf8').split('\n')) {
    if (l.startsWith('DUZBONEHDR')) {
      const m = l.match(
        / seq=(\d+) gaitseq=(\d+) frame=([\d.]+).*blend0=(\d+) blend1=(\d+).*org=\(([-\d.]+),([-\d.]+),([-\d.]+)\) ang=\(([-\d.]+)/,
      )
      if (!m) continue
      cur = {
        seq: Number(m[1]),
        gait: Number(m[2]),
        frame: Number(m[3]),
        b0: Number(m[4]),
        b1: Number(m[5]),
        org: [Number(m[6]), Number(m[7]), Number(m[8])],
        ax: Number(m[9]),
        bones: [],
      }
      out.push(cur)
    } else if (l.startsWith('DUZBONE ') && cur) {
      const q = l.split(' ')
      cur.bones[Number(q[2])] = [Number(q[3]), Number(q[4]), Number(q[5])]
    }
  }
  return out
}
function rmsAt(d: Dump, cls: LivePoseClass, aimFrame: number, yaw: number, want: number[][]) {
  const got = poseBoneOrigins(d.b0, d.b1, yaw, d.ax, d.gait, cls, aimFrame)
  let s = 0
  let mx = 0
  for (let i = 0; i < want.length; i++) {
    const w = want[i] as number[]
    const g = got[i] as number[]
    const e = (w[0] - g[0]) ** 2 + (w[1] - g[1]) ** 2 + (w[2] - g[2]) ** 2
    s += e
    mx = Math.max(mx, Math.sqrt(e))
  }
  return { rms: Math.sqrt(s / want.length), max: mx }
}
// least rms over the gait yaw: 2 deg coarse, then 0.125 deg around the best
function fit(d: Dump, cls: LivePoseClass, aimFrame: number) {
  const want = d.bones.map((b) => [b[0] - d.org[0], b[1] - d.org[1], b[2] - d.org[2] + 36])
  let best = { rms: Number.POSITIVE_INFINITY, max: 0, yaw: 0 }
  const scan = (from: number, to: number, step: number) => {
    for (let yaw = from; yaw <= to; yaw += step) {
      const r = rmsAt(d, cls, aimFrame, yaw, want)
      if (r.rms < best.rms) best = { ...r, yaw }
    }
  }
  scan(-180, 180, 2)
  scan(best.yaw - 2, best.yaw + 2, 0.125)
  return best
}

describe.each([
  ['knife', 'cls-knife', 75],
  ['elite', 'cls-elite', 26],
] as const)('%s aim frame fit vs the rig bone dumps', (cls, file, seq) => {
  const all = parse(file).filter((d) => d.seq === seq && d.bones.filter(Boolean).length === 53)
  // 12 dumps spread over the run, covering the 31-frame loop
  const step = Math.max(1, Math.floor(all.length / 12))
  const sel = all.filter((_, i) => i % step === 0).slice(0, 12)
  const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length
  it('dumps span the loop (many distinct pev->frame)', () => {
    expect(sel.length).toBe(12)
    expect(new Set(sel.map((d) => Math.round(d.frame / 8))).size).toBeGreaterThan(6)
  })
  it('fits with pev->frame in the 0.03-0.1 unit class (reference fit: knife 0.005/0.080, elite 0.011/0.098)', () => {
    const fits = sel.map((d) => fit(d, cls, d.frame))
    expect(Math.max(...fits.map((f) => f.rms))).toBeLessThan(0.1)
    expect(Math.max(...fits.map((f) => f.max))).toBeLessThan(0.25)
  })
  it('frame 0 only is much worse, so the sample rule f = frame * 30 / 256 with lerp is what fits', () => {
    const w = sel.map((d) => fit(d, cls, 0).rms)
    const g = sel.map((d) => fit(d, cls, d.frame).rms)
    expect(mean(w)).toBeGreaterThan(2.5 * mean(g))
  })
  it('sample rule: pev->frame 128 is exactly integer frame 15 (no lerp), 192 is frame 22.5 (midway)', () => {
    const d = sel[0] as Dump
    const at = (fr: number) => poseBoneOrigins(d.b0, d.b1, 0, 0, d.gait, cls, fr)
    const dist = (a: number[][], b: number[][]) =>
      Math.max(
        ...a.map((p, i) =>
          Math.hypot(
            p[0] - (b[i] as number[])[0],
            p[1] - (b[i] as number[])[1],
            p[2] - (b[i] as number[])[2],
          ),
        ),
      )
    const f15 = (15 * 256) / 30
    expect(f15).toBe(128)
    expect(dist(at(128), at(128 + 1e-9))).toBeLessThan(1e-6)
    expect(dist(at(128), at(128 + 8.5))).toBeGreaterThan(0.01) // one frame later is a different pose
    // lerp: halfway between integer frames 15 (128) and 16 (136.533) is closer to both neighbours than they are to each other
    const mid = at(128 + 256 / 30 / 2)
    expect(dist(mid, at(128))).toBeLessThan(dist(at(128), at(128 + 256 / 30)))
    expect(dist(mid, at(128 + 256 / 30))).toBeLessThan(dist(at(128), at(128 + 256 / 30)))
  })
})

describe('slerp takes the short way (shortest-path flip)', () => {
  it('slerp(p, q) equals slerp(p, -q): the opposite-sign quaternion is the same rotation', () => {
    const p: [number, number, number, number] = [0.5, 0.5, 0.5, 0.5]
    const q: [number, number, number, number] = [0.1, 0.2, 0.3, Math.sqrt(1 - 0.14)]
    const nq: [number, number, number, number] = [-q[0], -q[1], -q[2], -q[3]]
    const a = slerp(p, q, 0.37)
    const b = slerp(p, nq, 0.37)
    for (let i = 0; i < 4; i++) expect(b[i]).toBeCloseTo(a[i] as number, 12)
  })
})

describe('the aim sequences loop (STUDIO_LOOPING 0x0001, engine/studio.h:349; seq 75 and seq 26 flagged, grid headers)', () => {
  it.each([
    ['cls-knife', 75],
    ['cls-elite', 26],
  ] as const)('%s: dumps after 20 s are not clamped at 255 and the frame wraps', (file, seq) => {
    const all = parse(file).filter((d) => d.seq === seq)
    const late = all.filter((d) => d.frame > 0 && d.bones.length > 0)
    expect(late.length).toBeGreaterThan(50)
    expect(Math.max(...late.map((d) => d.frame))).toBeLessThan(255.5)
    expect(late.filter((d) => d.frame >= 254.9).length).toBe(0)
    // a wrap shows as a frame smaller than its predecessor
    let drops = 0
    for (let i = 1; i < late.length; i++)
      if ((late[i] as Dump).frame < (late[i - 1] as Dump).frame) drops++
    expect(drops).toBeGreaterThan(5)
  })
})
