import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { tallyWet, type WetEpisode, type WetTally } from './support/wet-episodes'

/**
 * Drowning parity, row 1.223: wet-episode statistics against the oracle, round-length independent by construction
 * (entries per alive bot-second, entry depth, outcome shares with censoring), same definitions on both sides.
 *
 * Oracle (kills-falls-drowning/wet-episodes.json, tools/oracle-wet/oracle_wet.py.txt): 6 runs x 540 s of 6v6 stock bots on
 * aim_duztec, DUZJ alive samples every 2 s, non-first rounds, 23926 alive bot-s. Wet sample = x in -1925..-1650, z < -80;
 * entry = first wet sample after a dry one in the same round; depth = distance to the nearer bank edge. 466 episodes:
 * 0.01948 entries per alive bot-s; died-drown 158, climbed-out 245, censored round end 34, censored other death 29.
 * Sim (code of #656 + #657: closest-area fallback, water guards removed, area-uniform hunt draw; not the footprint filter or
 * last-known-area): the same definitions on alive-bot samples every 2 s at four phases of each run (the phases are correlated: read
 * rates and shares, not counts), non-first rounds, 6v6 skill 1.
 *
 * ENABLE CONDITION for the two it.fails below: 1.223 parts + footprint filter + 1.236 round length. Until then they must
 * fail; when the parts land they start passing and vitest reports it, which is the signal to turn them into plain tests.
 */
const oracle = JSON.parse(
  readFileSync(
    new URL('./fixtures/oracle/kills-falls-drowning/wet-episodes.json', import.meta.url),
    'utf8',
  ),
) as { alive_s: number; entries: number; depth: number[]; outcome: Record<string, number> }

const q = (a: number[], p: number) =>
  [...a].sort((x, y) => x - y)[Math.floor((a.length - 1) * p)] as number

const SEEDS = [1, 2, 3]
const SECONDS = 300
const PHASES = [0, 50, 100, 150]
let cache: { tallies: WetTally[]; episodes: WetEpisode[]; alive: number } | null = null
function sim() {
  if (cache) return cache
  const tallies = SEEDS.flatMap((s) => tallyWet(s, SECONDS, PHASES))
  cache = {
    tallies,
    episodes: tallies.flatMap((t) => t.episodes),
    alive: tallies.reduce((a, t) => a + t.aliveBotSeconds, 0),
  }
  return cache
}

describe('drowning rate vs oracle (row 1.223, censored basis)', () => {
  it('harness self-coverage: entries, alive bot-seconds and every outcome class are counted and add up', () => {
    const s = sim()
    expect(s.alive).toBeGreaterThan(20000)
    expect(s.episodes.length).toBeGreaterThan(20)
    const by = new Map<string, number>()
    for (const e of s.episodes) by.set(e.outcome, (by.get(e.outcome) ?? 0) + 1)
    expect([...by.values()].reduce((a, b) => a + b, 0)).toBe(s.episodes.length)
    for (const e of s.episodes) {
      expect(e.depth).toBeGreaterThanOrEqual(0)
      expect(e.dwell).toBeGreaterThanOrEqual(2)
    }
    // the oracle side is the committed tally, not a number typed here
    expect(oracle.entries).toBe(466)
    expect(oracle.depth.length).toBe(466)
    expect(Object.values(oracle.outcome).reduce((a, b) => a + b, 0)).toBe(466)
  }, 300000)

  it('entry depth at the first wet sample: sim median inside the oracle IQR, 10th-90th ranges overlap', () => {
    const d = sim().episodes.map((e) => e.depth)
    expect(d.length).toBeGreaterThan(20)
    const med = q(d, 0.5)
    expect(med).toBeGreaterThanOrEqual(q(oracle.depth, 0.25))
    expect(med).toBeLessThanOrEqual(q(oracle.depth, 0.75))
    expect(q(d, 0.1)).toBeLessThanOrEqual(q(oracle.depth, 0.9))
    expect(q(d, 0.9)).toBeGreaterThanOrEqual(q(oracle.depth, 0.1))
  }, 300000)

  // The oracle's own rate 0.01948; within 1.5x either way, a priori (the drowning bar's own band shape).
  it.fails('wet entries per alive bot-second within 1.5x of the oracle (0.01948)', () => {
    const s = sim()
    const rate = s.episodes.length / s.alive
    const o = oracle.entries / oracle.alive_s
    expect(rate).toBeGreaterThanOrEqual(o / 1.5)
    expect(rate).toBeLessThanOrEqual(o * 1.5)
  }, 300000)

  // Oracle shares: climbed-out 245/466 = 53%, died 158/466 = 34%, censored 63/466 = 14%. A priori band: 0.7x-1.4x each.
  it.fails('outcome shares (died-drown, climbed-out, censored-roundend, censored-otherdeath) each within 0.7x-1.4x of the oracle shares', () => {
    const s = sim()
    const n = s.episodes.length
    const share = (o: string) => s.episodes.filter((e) => e.outcome === o).length / n
    const o = oracle.outcome
    // Classes are matched by the oracle's own labels: a renamed or missing class fails here instead of going silent.
    for (const k of ['died-drown', 'climbed-out', 'censored-roundend', 'censored-otherdeath'])
      expect(Object.keys(o)).toContain(k)
    const pairs: [number, number][] = [
      'died-drown',
      'climbed-out',
      'censored-roundend',
      'censored-otherdeath',
    ].map((k) => [share(k), (o[k] ?? 0) / oracle.entries])
    for (const [a, b] of pairs) {
      expect(a).toBeGreaterThanOrEqual(b * 0.7)
      expect(a).toBeLessThanOrEqual(b * 1.4)
    }
  }, 300000)
})
