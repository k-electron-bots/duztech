/**
 * Frozen a-priori exceedance checks (spec 011, Metrics). The comparator is code, not judgment: thresholds below move
 * only on new evidence with judge sign-off. Side A is the replica, side B the reference game; differences are relative
 * to B. A metric is only checked when its cell has enough samples; below that it is reported as `insufficient`.
 */
export const WIN_RATE_POINTS = 2
export const WIN_RATE_MIN_ROUNDS = 5000
export const SHAPE_REL = 0.1
export const SHAPE_MIN_SAMPLES = 1000
export const HITGROUP_POINTS = 2

export interface RoundSample {
  winner: 'T' | 'CT' | 'draw'
  lengthTicks: number
  /** Ticks from live to the first sight-line or damage between opposing players; null if none happened. */
  firstContactTicks: number | null
}
export interface KillSample {
  dist2d: number
  /** Shots the killer fired since their previous kill (or the round start) up to this kill. */
  shotsToKill: number
  hitgroup: string
  /** The kill event's authoritative weapon id (sim WEAPONS id, or world cause for non-firearm kills). */
  weapon: string
}
export interface PolicyScore {
  kills: number
  deaths: number
  /** Deaths with killer == victim (fall, water, world). Included in deaths, never in kills. */
  selfDeaths?: number
}
export interface CellSample {
  rounds: RoundSample[]
  kills: KillSample[]
  policies: Record<string, PolicyScore>
  /** Mean horizontal speed while alive, one value per agent-round. */
  speeds: number[]
}

export type Status = 'ok' | 'exceeds' | 'insufficient'
export interface Finding {
  metric: string
  status: Status
  a: number | null
  b: number | null
  /** Absolute points for rate metrics, relative fraction for the rest. */
  diff: number | null
  threshold: number
  n: { a: number; b: number }
}

/** Strip float noise so an exact-threshold difference (2.0 points) is not flagged by 1e-15. */
const clean = (x: number) => Math.round(x * 1e9) / 1e9

export const median = (xs: number[]): number | null => {
  if (!xs.length) return null
  const s = [...xs].sort((p, q) => p - q)
  const m = s.length >> 1
  return s.length % 2 ? (s[m] as number) : ((s[m - 1] as number) + (s[m] as number)) / 2
}
export const mean = (xs: number[]): number | null =>
  xs.length ? xs.reduce((p, q) => p + q, 0) / xs.length : null

function rel(
  metric: string,
  a: number[],
  b: number[],
  f: (xs: number[]) => number | null,
): Finding {
  const fa = f(a)
  const fb = f(b)
  const n = { a: a.length, b: b.length }
  if (Math.min(n.a, n.b) < SHAPE_MIN_SAMPLES || fa === null || fb === null || fb === 0)
    return { metric, status: 'insufficient', a: fa, b: fb, diff: null, threshold: SHAPE_REL, n }
  const diff = clean(Math.abs(fa - fb) / Math.abs(fb))
  return {
    metric,
    status: diff > SHAPE_REL ? 'exceeds' : 'ok',
    a: fa,
    b: fb,
    diff,
    threshold: SHAPE_REL,
    n,
  }
}

function rate(
  metric: string,
  ra: number,
  na: number,
  rb: number,
  nb: number,
  points: number,
  minN: number,
): Finding {
  const n = { a: na, b: nb }
  if (Math.min(na, nb) < minN)
    return { metric, status: 'insufficient', a: ra, b: rb, diff: null, threshold: points, n }
  const diff = clean(Math.abs(ra - rb) * 100)
  return {
    metric,
    status: diff > points ? 'exceeds' : 'ok',
    a: ra,
    b: rb,
    diff,
    threshold: points,
    n,
  }
}

const share = (xs: string[], g: string) =>
  xs.length ? xs.filter((x) => x === g).length / xs.length : 0
const kd = (p: PolicyScore) => (p.deaths === 0 ? null : p.kills / p.deaths)

export function compare(a: CellSample, b: CellSample): Finding[] {
  const out: Finding[] = []
  const decided = (c: CellSample) => c.rounds.filter((r) => r.winner !== 'draw')
  const da = decided(a)
  const db = decided(b)
  const tRate = (xs: RoundSample[]) =>
    xs.length ? xs.filter((r) => r.winner === 'T').length / xs.length : 0
  out.push(
    rate(
      'round win rate, T side',
      tRate(da),
      da.length,
      tRate(db),
      db.length,
      WIN_RATE_POINTS,
      WIN_RATE_MIN_ROUNDS,
    ),
  )
  const fc = (c: CellSample) =>
    c.rounds.flatMap((r) => (r.firstContactTicks === null ? [] : [r.firstContactTicks]))
  out.push(rel('time to first contact, median', fc(a), fc(b), median))
  out.push(
    rel(
      'engagement distance at kill (2D), median',
      a.kills.map((k) => k.dist2d),
      b.kills.map((k) => k.dist2d),
      median,
    ),
  )
  out.push(
    rel(
      'shots to kill, mean',
      a.kills.map((k) => k.shotsToKill),
      b.kills.map((k) => k.shotsToKill),
      mean,
    ),
  )
  out.push(
    rel(
      'round length, median',
      a.rounds.map((r) => r.lengthTicks),
      b.rounds.map((r) => r.lengthTicks),
      median,
    ),
  )
  out.push(rel('movement speed while alive, mean', a.speeds, b.speeds, mean))
  for (const name of new Set([...Object.keys(a.policies), ...Object.keys(b.policies)])) {
    const pa = a.policies[name]
    const pb = b.policies[name]
    const ka = pa ? kd(pa) : null
    const kb = pb ? kd(pb) : null
    const na = pa ? pa.kills + pa.deaths : 0
    const nb = pb ? pb.kills + pb.deaths : 0
    if (ka === null || kb === null || kb === 0 || Math.min(na, nb) < SHAPE_MIN_SAMPLES) {
      out.push({
        metric: `K/D, policy ${name}`,
        status: 'insufficient',
        a: ka,
        b: kb,
        diff: null,
        threshold: SHAPE_REL,
        n: { a: na, b: nb },
      })
    } else {
      const diff = clean(Math.abs(ka - kb) / kb)
      out.push({
        metric: `K/D, policy ${name}`,
        status: diff > SHAPE_REL ? 'exceeds' : 'ok',
        a: ka,
        b: kb,
        diff,
        threshold: SHAPE_REL,
        n: { a: na, b: nb },
      })
    }
  }
  const ga = a.kills.map((k) => k.hitgroup)
  const gb = b.kills.map((k) => k.hitgroup)
  for (const g of new Set([...ga, ...gb]))
    out.push(
      rate(
        `hitgroup share, ${g}`,
        share(ga, g),
        ga.length,
        share(gb, g),
        gb.length,
        HITGROUP_POINTS,
        SHAPE_MIN_SAMPLES,
      ),
    )
  return out
}

/** Findings that go to the judge as fidelity findings, with both distributions attached by the caller. */
export const exceedances = (fs: Finding[]): Finding[] => fs.filter((f) => f.status === 'exceeds')
