import { describe, expect, it } from 'vitest'
import { type CellSample, compare, median } from '../src/stats'

const cell = (o: Partial<CellSample> = {}): CellSample => ({
  rounds: [],
  kills: [],
  policies: {},
  speeds: [],
  ...o,
})
const rounds = (n: number, tWins: number, len = 3000) =>
  Array.from({ length: n }, (_, i) => ({
    winner: i < tWins ? ('T' as const) : ('CT' as const),
    lengthTicks: len,
    firstContactTicks: 1000,
  }))
const f = (fs: ReturnType<typeof compare>, m: string) => fs.find((x) => x.metric === m)

describe('frozen exceedance thresholds', () => {
  it('win rate: 2.0 points is ok, 2.1 exceeds, a small cell is insufficient', () => {
    const base = rounds(5000, 2500)
    const ok = compare(cell({ rounds: base }), cell({ rounds: rounds(5000, 2600) })) // 2.0 points
    expect(f(ok, 'round win rate, T side')?.status).toBe('ok')
    const bad = compare(cell({ rounds: base }), cell({ rounds: rounds(5000, 2605) })) // 2.1 points
    expect(f(bad, 'round win rate, T side')?.status).toBe('exceeds')
    const small = compare(
      cell({ rounds: rounds(4999, 2500) }),
      cell({ rounds: rounds(5000, 3500) }),
    )
    expect(f(small, 'round win rate, T side')?.status).toBe('insufficient')
  })
  it('round length median: 10% ok, 10.1% exceeds, relative to the reference side', () => {
    const ok = compare(
      cell({ rounds: rounds(1000, 500, 3300) }),
      cell({ rounds: rounds(1000, 500, 3000) }),
    )
    expect(f(ok, 'round length, median')?.status).toBe('ok')
    const bad = compare(
      cell({ rounds: rounds(1000, 500, 3303) }),
      cell({ rounds: rounds(1000, 500, 3000) }),
    )
    expect(f(bad, 'round length, median')?.status).toBe('exceeds')
  })
  it('hitgroup share: any group off by more than 2 points exceeds', () => {
    const mk = (headPct: number) =>
      Array.from({ length: 1000 }, (_, i) => ({
        dist2d: 500,
        shotsToKill: 3,
        hitgroup: i < headPct * 10 ? 'head' : 'chest',
        weapon: 'ak47',
      }))
    const ok = compare(cell({ kills: mk(10) }), cell({ kills: mk(12) }))
    expect(f(ok, 'hitgroup share, head')?.status).toBe('ok')
    const bad = compare(cell({ kills: mk(10) }), cell({ kills: mk(12.2) }))
    expect(f(bad, 'hitgroup share, head')?.status).toBe('exceeds')
  })
  it('K/D per policy and shots to kill flag over 10%', () => {
    const kills = (s: number) =>
      Array.from({ length: 1000 }, () => ({
        dist2d: 500,
        shotsToKill: s,
        hitgroup: 'chest',
        weapon: 'ak47',
      }))
    const r = compare(
      cell({ kills: kills(3), policies: { p0: { kills: 600, deaths: 500 } } }),
      cell({ kills: kills(3.4), policies: { p0: { kills: 500, deaths: 500 } } }),
    )
    expect(f(r, 'shots to kill, mean')?.status).toBe('exceeds')
    expect(f(r, 'K/D, policy p0')?.status).toBe('exceeds')
  })
  it('empty cells never flag', () => {
    expect(compare(cell(), cell()).every((x) => x.status === 'insufficient')).toBe(true)
  })
  it('median handles even and odd', () => {
    expect(median([3, 1, 2])).toBe(2)
    expect(median([4, 1, 2, 3])).toBe(2.5)
    expect(median([])).toBeNull()
  })
})
