import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { bulletSpread } from '../src/rng'

// The sim's seed column must go through the same seed-to-draw function as the rig. The rig prints the two spread draws of every
// bullet (DUZFB x, y); the first shot of each stored P1 capture is compared with the sim's bulletSpread for that seed. Seed 0 alone
// proves nothing, so seeds 1 and 12345 are checked too. The draws come from different seeds, so a wrong seed mapping cannot pass.
const DIR = new URL('./fixtures/oracle/duel/p1-glock-v2/', import.meta.url)
describe('spread draws match the rig for each stored seed', () => {
  for (const seed of [0, 1, 12345]) {
    it(`seed ${seed}`, () => {
      const first = readFileSync(new URL(`f10-s${seed}-r1.events.txt`, DIR), 'utf8')
        .split('\n')
        .find((l) => l.startsWith('DUZFB '))
      expect(first).toBeDefined()
      const x = Number(/ x=(\S+)/.exec(first as string)?.[1])
      const y = Number(/ y=(\S+)/.exec(first as string)?.[1])
      const [sx, sy] = bulletSpread(seed)
      expect(Math.abs(sx - x)).toBeLessThan(2e-7)
      expect(Math.abs(sy - y)).toBeLessThan(2e-7)
    })
  }
  it('the three seeds give three different draws (the check can fail)', () => {
    const d = [0, 1, 12345].map((s) => bulletSpread(s).join(','))
    expect(new Set(d).size).toBe(3)
  })
})
