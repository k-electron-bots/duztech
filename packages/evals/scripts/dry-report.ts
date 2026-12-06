/** Combine per-seed aggregates into two cells (odd seeds vs even seeds) and print the stats findings. Run: tsx dry-report.ts <dir> */
import { readFileSync, readdirSync } from 'node:fs'
import type { MatchAggregate } from '../src/logger'
import { type CellSample, compare, mean, median } from '../src/stats'

const dir = process.argv[2] ?? '/tmp/dry'
const aggs = readdirSync(dir)
  .filter((f) => f.endsWith('.json'))
  .sort()
  .map((f) => ({ f, a: JSON.parse(readFileSync(`${dir}/${f}`, 'utf8')) as MatchAggregate }))
const cellOf = (xs: MatchAggregate[]): CellSample => {
  const c: CellSample = { rounds: [], kills: [], policies: {}, speeds: [] }
  for (const x of xs) {
    c.rounds.push(...x.rounds)
    c.kills.push(...x.kills)
    c.speeds.push(...x.speeds)
    for (const [k, v] of Object.entries(x.policies)) {
      const p = c.policies[k] ?? { kills: 0, deaths: 0, selfDeaths: 0 }
      p.kills += v.kills
      p.deaths += v.deaths
      p.selfDeaths = (p.selfDeaths ?? 0) + (v.selfDeaths ?? 0)
      c.policies[k] = p
    }
  }
  return c
}
const all = cellOf(aggs.map((x) => x.a))
console.log(
  'matches',
  aggs.length,
  'rounds',
  all.rounds.length,
  'kills',
  all.kills.length,
  'agent-round speeds',
  all.speeds.length,
)
console.log(
  'T wins',
  all.rounds.filter((r) => r.winner === 'T').length,
  'CT wins',
  all.rounds.filter((r) => r.winner === 'CT').length,
  'draw',
  all.rounds.filter((r) => r.winner === 'draw').length,
)
console.log(
  'round length median ticks',
  median(all.rounds.map((r) => r.lengthTicks)),
  'first contact median',
  median(all.rounds.flatMap((r) => (r.firstContactTicks === null ? [] : [r.firstContactTicks]))),
)
console.log(
  'kill dist2d median',
  median(all.kills.map((k) => k.dist2d)),
  'shots/kill mean',
  mean(all.kills.map((k) => k.shotsToKill)),
  'speed mean',
  mean(all.speeds),
)
console.log(
  'hitgroups',
  JSON.stringify(
    Object.fromEntries(
      [...new Set(all.kills.map((k) => k.hitgroup))].map((g) => [
        g,
        all.kills.filter((k) => k.hitgroup === g).length,
      ]),
    ),
  ),
)
console.log('policies', JSON.stringify(all.policies))
console.log(
  'open (unfinished) round ticks per match',
  JSON.stringify(aggs.map((x) => x.a.openRoundTicks ?? 0)),
  '(no round timer on the replica: a round ends only when a team is eliminated)',
)
const odd = cellOf(aggs.filter((_, i) => i % 2 === 0).map((x) => x.a))
const even = cellOf(aggs.filter((_, i) => i % 2 === 1).map((x) => x.a))
for (const f of compare(odd, even))
  console.log(
    f.status.padEnd(12),
    f.metric,
    f.a?.toFixed?.(3),
    f.b?.toFixed?.(3),
    'n',
    f.n.a,
    f.n.b,
  )
