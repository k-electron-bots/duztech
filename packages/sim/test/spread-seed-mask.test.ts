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
