import { describe, expect, it } from 'vitest'
import { HAZARD_WEIGHT, isHazard, recordBotMatch } from '../src/bcrecord'
import { FEATURES, OUTPUTS, rng } from '../src/policy'
import { lossAndGrad, trainBC } from '../src/train'

describe('BC trainer', () => {
  it('gradient of the loss matches finite differences', () => {
    const out = [0.3, -0.2, 0.1, 0.5, 0.2, -1, 0.4, 0, 1, 0.1, 0.5, -0.3]
    const y = [0.2, 0, 0.1, 0.4, 1, 0, 0, 1, 0, 0, 1, 0]
    const { g } = lossAndGrad(out, y)
    for (let k = 0; k < OUTPUTS; k++) {
      const h = 1e-6
      const up = [...out]
      up[k] = (up[k] as number) + h
      const dn = [...out]
      dn[k] = (dn[k] as number) - h
      const num = (lossAndGrad(up, y).loss - lossAndGrad(dn, y).loss) / (2 * h)
      expect(g[k]).toBeCloseTo(num, 4)
    }
  })
  it('learns a simple synthetic mapping and is deterministic', () => {
    const r = rng(5)
    const data = Array.from({ length: 400 }, () => {
      const x = Array.from({ length: FEATURES }, () => r() * 2 - 1)
      const y = new Array<number>(OUTPUTS).fill(0)
      y[0] = Math.tanh(x[0] as number)
      y[4] = (x[1] as number) > 0 ? 1 : 0
      y[10] = 1
      return { x, y }
    })
    const a = trainBC(data, { seed: 1, epochs: 12, hidden: [16] })
    const b = trainBC(data, { seed: 1, epochs: 12, hidden: [16] })
    expect(a.losses[a.losses.length - 1]).toBeLessThan((a.losses[0] as number) * 0.7)
    expect(JSON.stringify(a.weights)).toBe(JSON.stringify(b.weights))
  })
})

describe('bot recorder', () => {
  it('records gated (features, action) pairs from in-process bot matches, deterministically', () => {
    const a = recordBotMatch({ seed: 4, ticks: 2500 })
    const b = recordBotMatch({ seed: 4, ticks: 2500 })
    expect(a.length).toBeGreaterThan(200)
    expect(a[0]?.x).toHaveLength(FEATURES)
    expect(a[0]?.y).toHaveLength(OUTPUTS)
    expect(JSON.stringify(a)).toBe(JSON.stringify(b))
    // The bots move and shoot: the targets are not all zero.
    expect(a.some((s) => (s.y[0] as number) > 0.5)).toBe(true)
    expect(a.some((s) => s.y[4] === 1)).toBe(true)
    // Slot targets are a one-hot over 3 classes.
    expect(a.every((s) => s.y.slice(9).reduce((x, z) => x + z, 0) === 1)).toBe(true)
  }, 60_000)
  it('DART noise is deterministic, reaches water, labels with the clean command and weights hazard samples', () => {
    const a = recordBotMatch({ seed: 101, ticks: 6000, difficulty: 2, noise: 0.02 })
    const b = recordBotMatch({ seed: 101, ticks: 6000, difficulty: 2, noise: 0.02 })
    expect(JSON.stringify(a)).toBe(JSON.stringify(b))
    const clean = recordBotMatch({ seed: 101, ticks: 6000, difficulty: 2 })
    const wet = (d: typeof a) => d.filter((s) => (s.x.at(-3) as number) > 0).length
    expect(wet(a)).toBeGreaterThan(wet(clean))
    for (const s of a) expect(s.w ?? 1).toBe(isHazard(s.x) ? HAZARD_WEIGHT : 1)
    for (const s of a) for (const v of s.y) expect(Number.isFinite(v)).toBe(true)
  })
})
