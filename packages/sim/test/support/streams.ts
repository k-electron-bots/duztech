import { createHash } from 'node:crypto'

/**
 * Temperature stream generator (docs/temperature-streams-spec.md, v1 pipeline). Output is the duel input CSV (no header):
 * fwd,side,up,btn,pitch,yaw,msec,sel,seed. Integer PRNG only (splitmix64 on BigInt, one sub-stream per channel seeded from an FNV-1a hash of
 * scenario, seed and channel name), angles are multiples of 2^-8 degree written as the exact shortest decimal, so the text is reproducible
 * on any machine and parses to the same value in float32 and double. Level 0 is the committed scripted duel byte for byte.
 *
 * Client pair (spec section 1: one file per client per cell; section 3: match length identical for both clients):
 * client 'a' plays the scripted duel base, client 'b' idles (yaw 180, facing the shooter) with its own keyed
 * overlays. v2 channels insert rows, so the two clients' files can come out with DIFFERENT row counts; the
 * shorter file is PADDED with idle rows holding its last view angles up to the longer one (judge 12-08, #955:
 * insertion-only, never truncated - truncation would silently drop actions at high levels). The pad rule is
 * stated in the manifest pair (manifestPair's `padded` field). Pad rows carry no per-command spread seed
 * (idle rows never fire, so the seed column falls back to the cell seed and is never drawn).
 */
const M64 = (1n << 64n) - 1n

function fnv1a(s: string): bigint {
  let h = 0xcbf29ce484222325n
  for (const c of Buffer.from(s, 'utf8')) h = ((h ^ BigInt(c)) * 0x100000001b3n) & M64
  return h
}

/** splitmix64: all state is a 64-bit integer. */
export class Rng {
  private s: bigint
  constructor(key: string) {
    this.s = fnv1a(key)
  }
  next(): bigint {
    this.s = (this.s + 0x9e3779b97f4a7c15n) & M64
    let z = this.s
    z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & M64
    z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & M64
    return z ^ (z >> 31n)
  }
  /** Integer in [0, n). */
  int(n: number): number {
    return Number(this.next() % BigInt(n))
  }
  /** Integer in [-n, n], the sum of two uniforms (triangular), all integer. */
  tri(n: number): number {
    return this.int(n + 1) - this.int(n + 1)
  }
}

export interface Row {
  f: number
  s: number
  u: number
  b: number
  /** Angles in units of 2^-8 degree (integers). */
  p: number
  y: number
  /** Per-command spread seed, 0..255 (levels 1-4 only; level 0 keeps the scripted file's stream seed). */
  sd?: number
}

const UNIT = 256
/** Exact decimal of k / 256, shortest form (no trailing zeros): 37 -> "37", 1 -> "0.00390625". */
export function fmtAngle(k: number): string {
  const neg = k < 0
  const a = Math.abs(k)
  const whole = Math.floor(a / UNIT)
  let frac = a % UNIT
  let out = String(whole)
  if (frac) {
    let digits = ''
    // k / 256 has at most 8 decimals: multiply the remainder by 10 and split off the 256ths exactly
    let rem = frac
    for (let i = 0; i < 8 && rem; i++) {
      rem *= 10
      digits += String(Math.floor(rem / UNIT))
      rem %= UNIT
    }
    frac = 0
    out += `.${digits}`
  }
  return neg && (whole || digits0(out)) ? `-${out}` : out
}
const digits0 = (s: string) => /[1-9]/.test(s)

/** The scripted duel shooter (glock18 P1 v2, oracle/duel/p1-glock-v2/gen.py.txt): rows authored as 40 ms steps, repeated 40 / msec times for msec < 40. */
function scriptedRows(): Row[] {
  const R: Row[] = []
  let P = 0
  let Y = 0
  const row = (f = 0, s = 0, u = 0, b = 0) => R.push({ f, s, u, b, p: P * UNIT, y: Y * UNIT })
  const rep = (n: number, f = 0, s = 0, u = 0, b = 0) => {
    for (let i = 0; i < n; i++) row(f, s, u, b)
  }
  rep(25)
  rep(40, 0, 0, 0, 1)
  rep(30)
  for (let i = 0; i < 10; i++) {
    row(0, 0, 0, 1)
    rep(4)
  }
  for (let i = 0; i < 20; i++) {
    row(0, 0, 0, 1)
    row()
  }
  rep(30)
  for (let i = 0; i < 3; i++) {
    row(0, 0, 0, 2048)
    rep(3)
    row(0, 0, 0, 1)
    rep(20)
  }
  row(0, 0, 0, 2048)
  rep(10)
  rep(10, 0, 0, 0, 4)
  for (let i = 0; i < 6; i++) {
    row(0, 0, 0, 5)
    rep(3, 0, 0, 0, 4)
  }
  rep(20)
  for (let i = 0; i < 6; i++) {
    row(0, 250, 0, 1)
    rep(2, 0, 250)
  }
  for (let i = 0; i < 6; i++) {
    row(0, -250, 0, 1)
    rep(2, 0, -250)
  }
  rep(20)
  row(0, 0, 0, 2)
  rep(2)
  for (let i = 0; i < 10; i++) {
    row(0, 0, 0, 1)
    row()
  }
  rep(40)
  for (let i = 0; i < 6; i++) {
    row(400, 0, 0, 1)
    rep(2, 400)
  }
  rep(20)
  row(0, 0, 0, 6)
  rep(2, 0, 0, 0, 4)
  for (let i = 0; i < 8; i++) {
    row(0, 0, 0, 1)
    row(0, 0, 0, 4)
  }
  rep(30)
  Y = 37
  P = -12
  rep(5)
  for (let i = 0; i < 10; i++) {
    row(0, 0, 0, 1)
    rep(3)
  }
  Y = 0
  P = 25
  rep(5)
  for (let i = 0; i < 10; i++) {
    row(0, 0, 0, 1)
    rep(3)
  }
  Y = 0
  P = 0
  rep(20)
  return R
}

/** Temperature ladder (spec section 3; level index 0..4 = T 0, 0.25, 0.5, 0.75, 1). Amounts are fixed before any result and not changed after. */
export const LADDER = {
  /** Aim jitter sigma-like bound, in 2^-8 degree units: yaw, pitch. */
  yawJit: [0, 0.25, 0.5, 1.0, 1.5].map((d) => Math.round(d * UNIT)),
  pitchJit: [0, 0.15, 0.35, 0.7, 1.0].map((d) => Math.round(d * UNIT)),
  /** Movement overlay events per second (strafe, jump, duck). */
  moveRate: [0, 0.3, 0.7, 1.2, 2.0],
  /** Reaction delay spread before an action (ms; multiples of msec only). */
  reactMs: [0, 50, 120, 200, 300],
  /** Fire pattern: burst length is drawn 1..burstK, trigger gap uniform on 0..gapMs (ms). */
  burstK: [1, 1, 2, 3, 4],
  gapMs: [0, 100, 200, 300, 400],
}

export interface StreamSpec {
  scenario: 'p1-glock-v2'
  seed: number
  /** 0..4. */
  level: number
  /** Command length in ms, 10 or 40 (the scripted rows are authored at 40 ms steps). */
  msec: number
  /** Client within the cell: 'a' plays the scripted duel base, 'b' idles with its own overlays. Absent = 'a'. */
  client?: 'a' | 'b'
}

/** Reaction-delay channel in isolation (spec section 3): before each action start (a non-idle row whose
 * previous row was idle), insert 0..maxD idle rows holding the view angles. The per-start delays are
 * returned so the channel bar asserts every insertion within the level's bound (judge 12-08, #955 FIX 2). */
export function applyReaction(
  rows: Row[],
  rng: Rng,
  maxD: number,
): { rows: Row[]; delays: number[] } {
  const out: Row[] = []
  const delays: number[] = []
  let prevIdle = true
  for (const r of rows) {
    const idle = !r.b && !r.f && !r.s && !r.u
    if (!idle && prevIdle) {
      const last = out[out.length - 1]
      const d = rng.int(maxD + 1)
      delays.push(d)
      for (let i = 0; i < d; i++)
        out.push({ f: 0, s: 0, u: 0, b: 0, p: last ? last.p : r.p, y: last ? last.y : r.y })
    }
    out.push(r)
    prevIdle = idle
  }
  return { rows: out, delays }
}

export function genRows(spec: StreamSpec): Row[] {
  // Client 'b' idles (no buttons, no motion, facing the shooter); its base length equals client a's scripted
  // base so the level-0 pair is equal-length before any channel runs.
  const base =
    spec.client === 'b'
      ? scriptedRows().map(() => ({ f: 0, s: 0, u: 0, b: 0, p: 0, y: 180 * UNIT }))
      : scriptedRows()
  const k = spec.msec < 40 ? Math.floor(40 / spec.msec) : 1
  let rows: Row[] = []
  for (const r of base) for (let i = 0; i < k; i++) rows.push({ ...r })
  if (spec.level === 0) return rows
  const L = spec.level
  // Client 'b' draws from its own key namespace; client 'a' (absent or explicit) keeps the v2 keys byte-stable.
  const key = (ch: string) =>
    spec.client === 'b'
      ? `${spec.scenario}|${spec.seed}|${L}|${spec.msec}|b|${ch}`
      : `${spec.scenario}|${spec.seed}|${L}|${spec.msec}|${ch}`
  // aim: first-order smoothed integer noise on top of the base view angle (time constant about 50 ms), clamped to pitch +-89 degrees
  const ra = new Rng(key('aim'))
  const tau = Math.max(1, Math.round(50 / spec.msec))
  let ny = 0
  let np = 0
  rows = rows.map((r) => {
    ny += Math.trunc((ra.tri(LADDER.yawJit[L] as number) - ny) / tau)
    np += Math.trunc((ra.tri(LADDER.pitchJit[L] as number) - np) / tau)
    return { ...r, y: r.y + ny, p: Math.max(-89 * UNIT, Math.min(89 * UNIT, r.p + np)) }
  })
  // movement overlay: on idle rows (no buttons, no motion), events at moveRate per second: strafe hold, one-row jump, duck hold
  const rm = new Rng(key('move'))
  const perRow = Math.round((LADDER.moveRate[L] as number) * 1000 * (spec.msec / 1000)) // per-mille per row, integer
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i] as Row
    if (r.b || r.f || r.s || r.u) continue
    if (rm.int(1000) >= perRow) continue
    const kind = rm.int(3)
    const hold = Math.max(1, Math.round((100 + rm.int(500)) / spec.msec))
    for (let j = 0; j < hold && i + j < rows.length; j++) {
      const q = rows[i + j] as Row
      if (q.b || q.f || q.s || q.u) break
      if (kind === 0) q.s = rm.int(2) ? 250 : -250
      else if (kind === 2) q.b |= 4
      else if (j === 0) q.b |= 2
    }
    i += hold
  }
  // reaction delay (spec section 3): before each action start (a non-idle row whose previous row was idle), insert
  // 0..reactMs/msec idle rows holding the view angles. [D] inserted rows lengthen the match; L0 is untouched.
  rows = applyReaction(
    rows,
    new Rng(key('reaction')),
    Math.floor((LADDER.reactMs[L] as number) / spec.msec),
  ).rows
  // fire pattern (spec section 3): each trigger event (a maximal run of attack rows - one press, 40/msec rows
  // long) becomes a burst of 1..burstK copies of the press, one release row between presses (the semi-auto
  // cadence), then a 0..gapMs trigger gap of idle rows holding the view angles. Insertion only: the base
  // stream's rows keep their order, bursts add shots, gaps delay later actions. [D] the attack-row count
  // grows with the level (average burst (1 + burstK) / 2); at burstK 1 the count is preserved exactly.
  {
    const rf = new Rng(key('fire'))
    const kMax = LADDER.burstK[L] as number
    const gapMax = Math.floor((LADDER.gapMs[L] as number) / spec.msec)
    const out: Row[] = []
    let i = 0
    while (i < rows.length) {
      const r = rows[i] as Row
      if (!((r.b as number) & 1)) {
        out.push(r)
        i++
        continue
      }
      let j = i
      while (j < rows.length && ((rows[j] as Row).b as number) & 1) j++
      const run = rows.slice(i, j)
      const tail = run[run.length - 1] as Row
      const b = 1 + rf.int(kMax)
      for (let c = 0; c < b; c++) {
        out.push(...run)
        if (c < b - 1) out.push({ ...tail, b: (tail.b as number) & ~1 })
      }
      for (let q = 0, g = rf.int(gapMax + 1); q < g; q++)
        out.push({ f: 0, s: 0, u: 0, b: 0, p: tail.p, y: tail.y })
      i = j
    }
    rows = out
  }
  // spread seed: the engine takes the per-command seed through seed_table[seed & 0xFF] (judge ruling Dec 7 10:24 PM), so only 0..255 are distinct
  // and the generator writes exactly that range, drawn per command from its own sub-stream (drawn last, over the final row set: the aim,
  // move, reaction and fire sub-streams are each keyed separately, so no channel's draws change another's).
  const rs = new Rng(key('spread'))
  for (const r of rows) r.sd = rs.int(256)
  return rows
}

/** One cell's client pair (spec section 1). Both files carry the SAME row count (spec section 3, judge
 * 12-08): the shorter is padded with idle rows holding its last view angles (insertion-only, never truncated). */
export function streamPairRows(spec: Omit<StreamSpec, 'client'>): {
  a: Row[]
  b: Row[]
  padded: 'a' | 'b' | null
} {
  const a = genRows({ ...spec, client: 'a' })
  const b = genRows({ ...spec, client: 'b' })
  let padded: 'a' | 'b' | null = null
  const padTo = Math.max(a.length, b.length)
  const pad = (rows: Row[]) => {
    const last = rows[rows.length - 1] as Row
    while (rows.length < padTo) rows.push({ f: 0, s: 0, u: 0, b: 0, p: last.p, y: last.y })
  }
  if (a.length < b.length) {
    padded = 'a'
    pad(a)
  } else if (b.length < a.length) {
    padded = 'b'
    pad(b)
  }
  return { a, b, padded }
}

export function streamCsv(spec: StreamSpec, rows?: Row[]): string {
  return `${(rows ?? genRows(spec))
    .map(
      (r) =>
        `${r.f},${r.s},${r.u},${r.b},${fmtAngle(r.p)},${fmtAngle(r.y)},${spec.msec},0,${r.sd ?? spec.seed}`,
    )
    .join('\n')}\n`
}

export const sha256 = (s: string): string => createHash('sha256').update(s).digest('hex')

/** Manifest rows for one cell's client pair, plus the pad record (judge 12-08: the equal-length rule and the
 * pad side are manifest facts). */
export function manifestPair(spec: Omit<StreamSpec, 'client'>): {
  a: { id: string; generator: string; sha256: string; rows: number }
  b: { id: string; generator: string; sha256: string; rows: number }
  padded: 'a' | 'b' | null
} {
  const { a, b, padded } = streamPairRows(spec)
  const row = (client: 'a' | 'b', rows: Row[]) => ({
    id: `${spec.scenario}-s${spec.seed}-l${spec.level}-m${spec.msec}-${client}`,
    generator: 'streams.ts v2',
    sha256: sha256(streamCsv({ ...spec, client }, rows)),
    rows: rows.length,
  })
  return { a: row('a', a), b: row('b', b), padded }
}

/** Manifest row for one stream file. */
export function manifestRow(spec: StreamSpec): {
  id: string
  generator: string
  sha256: string
  rows: number
} {
  const csv = streamCsv(spec)
  return {
    id: `${spec.scenario}-s${spec.seed}-l${spec.level}-m${spec.msec}`,
    generator: 'streams.ts v2',
    sha256: sha256(csv),
    rows: csv.split('\n').length - 1,
  }
}
