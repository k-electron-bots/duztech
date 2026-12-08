import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { bulletSpread } from '../src/rng'

// Judge ruling, Dec 7 10:24 PM: the engine spread takes the per-command seed through seed_table[seed & 0xFF]. The sim's U_Srand port (rng.ts) masks with
// & 0xff, so two seeds that differ only above the low byte give the identical spread. The rig side is for path 2 to confirm.
describe('spread seed masks to the low byte', () => {
  it('seed s, s + 256, s + 65536 and s + 3 * 2^24 give identical draws for every low byte', () => {
    for (let s = 0; s < 256; s++) {
      const a = bulletSpread(s)
      for (const hi of [256, 65536, 3 * 2 ** 24, 12345 * 256])
        expect(bulletSpread(s + hi), `seed ${s} + ${hi}`).toEqual(a)
    }
  })
  it('seeds that differ in the low byte differ (the mask is not a constant)', () => {
    const seen = new Set<string>()
    for (let s = 0; s < 256; s++) seen.add(bulletSpread(s).join(','))
    expect(seen.size).toBeGreaterThan(250)
  })
  it('the stock stream seeds 0, 1 and 12345 are 0, 1 and 57 after the mask', () => {
    expect(bulletSpread(12345)).toEqual(bulletSpread(57))
  })
})

// Rig side of the mask (judge ruling point 2, confirmed by path 2): the rng-pin cells sm-s1 (seed 1) and sm-s257 (seed 257, same low
// byte) log per-shot DUZFB lines. The spread unit draws x,y are identical shot for shot, while the logged seed differs (1 vs 257).
// The DUZKB kick draws differ between the two cells (the rig derives them from the full cell seed with a rig-local splitmix64):
// that recipe stays rig-local and is never ported into the sim (spec 12.3). n=1 per cell, so repeatability is not measured here.
describe('rng-pin cells: rig masks the per-command spread seed to the low byte', () => {
  const rd = (f: string) => readFileSync(`${__dirname}/fixtures/oracle/duel/rng-pin/${f}`, 'utf8')
  const fb = (t: string) =>
    t
      .split('\n')
      .filter((l) => l.startsWith('DUZFB '))
      .map((l) => {
        const m = /seed=(\d+).*x=([-+\d.]+) y=([-+\d.]+)/.exec(l)
        return { seed: Number(m?.[1]), x: m?.[2], y: m?.[3] }
      })
  const kb = (t: string) =>
    t
      .split('\n')
      .filter((l) => l.startsWith('DUZKB '))
      .map((l) => Number(/draw=(\d+)/.exec(l)?.[1]))
  it('seeds 1 and 257 give identical spread draws on the common shots', () => {
    const a = fb(rd('sm-s1.events-raw.txt'))
    const b = fb(rd('sm-s257.events-raw.txt'))
    expect(a.length).toBeGreaterThanOrEqual(b.length)
    expect(b.length).toBeGreaterThan(0)
    expect(a[0]?.seed).toBe(1)
    expect(b[0]?.seed).toBe(257)
    for (let i = 0; i < b.length; i++) {
      expect(a[i]?.x).toBe(b[i]?.x)
      expect(a[i]?.y).toBe(b[i]?.y)
    }
  })
  it('the kick draws differ: they are derived from the full cell seed, not the low byte', () => {
    const a = kb(rd('sm-s1.events.txt'))
    const b = kb(rd('sm-s257.events.txt'))
    expect(b.length).toBeGreaterThan(0)
    expect(a.slice(0, b.length)).not.toEqual(b)
  })
})
