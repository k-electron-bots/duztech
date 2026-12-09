// First-divergence compare tool for the sim-vs-reference differential track (test-only, no src import).
//
// Input: the reference ("rig") per-row output CSV and the sim's per-row output CSV in the same format (one row per
// command, same msec grid; format in fixtures/oracle/duel/README.md). Rows are aligned by INDEX (row k = command k),
// never by time. Output per pair: the first row where ANY quantity leaves its bar, plus a second, independent
// first-exceed per quantity class so one cascade is not read as several defects.
//
// The bars are the judge's a-priori rules (docs/differential-coverage.md): EXACT for integer or deterministic
// quantities, 0.5 u for positions, 0.5 u/s for velocities, 0.01 deg for view and punch, ticks +-1 where noted.
// They are never fitted to data. The tool does not guess causes: `cause` stays null until a person fills it from the
// rule table; `candidateRules` only lists what the table maps the quantity to, and is INFERRED until a test shows it.
//
// Row-sampling convention (INFERRED, shared with test/support/duel.ts): output row k is the state after command k. The rig
// stamps a shot at the start of the frame's clock, then lets the frame's whole msec elapse before it prints; so a shot row
// reads nextprimary = cycle - msec (glock semi: 0.15 - 0.04 = 0.11). The sim runs the command on the first tick of the
// window, samples after the whole window, and reads its tick-based timers against the clock at the window end. Events that
// happen anywhere in a window belong to that row. Weapon timers are per server frame (~10 ms native), so the weapon
// primary cell is msec 10; rows at 40 or 50 ms are secondary until they reproduce at 10 ms (judge, Dec 7).

export type QClass = 'position' | 'velocity' | 'view' | 'health' | 'weapon' | 'flags' | 'events'
export const CLASSES: QClass[] = [
  'position',
  'velocity',
  'view',
  'health',
  'weapon',
  'flags',
  'events',
]

export interface Bar {
  cls: QClass
  /** Allowed absolute difference. 0 = exact. */
  tol: number
  /** Value transform applied to both sides before the difference. */
  xf?: 'flagsMask' | 'clampPos'
  unit?: string
}

// Rig CSV columns (fixtures/oracle/duel/README.md). nextprimary/nextsecondary/nextattack are countdowns that go
// negative once the weapon is ready; the rig lets them run down without bound while the sim has no such value, so
// both sides are clamped at 0 (ready) before the compare (INFERRED convention, README says compare relative to the
// first fire row). acc prints with 5 decimals, so its "exact" bar is the print precision. Time-valued next* columns
// print with 4 decimals. The rig keeps a float32 countdown (glock semi cycle 0.15 s) and the sim a whole-tick gate (16 ticks, ledger 1.201), so the stored value can differ by one 10 ms tick by construction; the bar is +-1 tick (judge list) and the fire/no-fire behavior is compared exactly through clip, shots and the shot events.
const TICK_HALF = 0.0101
export const BARS: Record<string, Bar> = {
  ox: { cls: 'position', tol: 0.5, unit: 'u' },
  oy: { cls: 'position', tol: 0.5, unit: 'u' },
  oz: { cls: 'position', tol: 0.5, unit: 'u' },
  vx: { cls: 'velocity', tol: 0.5, unit: 'u/s' },
  vy: { cls: 'velocity', tol: 0.5, unit: 'u/s' },
  vz: { cls: 'velocity', tol: 0.5, unit: 'u/s' },
  pitch: { cls: 'view', tol: 0.01, unit: 'deg' },
  yaw: { cls: 'view', tol: 0.01, unit: 'deg' },
  punchx: { cls: 'view', tol: 0.01, unit: 'deg' },
  punchy: { cls: 'view', tol: 0.01, unit: 'deg' },
  health: { cls: 'health', tol: 0 },
  armor: { cls: 'health', tol: 0 },
  dead: { cls: 'health', tol: 0 },
  flags: { cls: 'flags', tol: 0, xf: 'flagsMask' },
  acc: { cls: 'weapon', tol: 1e-5 },
  shots: { cls: 'weapon', tol: 0 },
  clip: { cls: 'weapon', tol: 0 },
  ammo: { cls: 'weapon', tol: 0 },
  wid: { cls: 'weapon', tol: 0 },
  wstate: { cls: 'weapon', tol: 0 },
  canshoot: { cls: 'weapon', tol: 0 },
  fov: { cls: 'weapon', tol: 0 },
  maxspeed: { cls: 'weapon', tol: 0 },
  nextprimary: { cls: 'weapon', tol: TICK_HALF, xf: 'clampPos', unit: 's' },
  nextsecondary: { cls: 'weapon', tol: TICK_HALF, xf: 'clampPos', unit: 's' },
  nextattack: { cls: 'weapon', tol: TICK_HALF, xf: 'clampPos', unit: 's' },
}

/** The reference game's FL_ bits this lane compares. */
export const FL_INWATER = 16
export const FL_ONGROUND = 512
export const FL_DUCKING = 16384
/** Flags compared after masking FL_FAKECLIENT (8192). */
export const FLAGS_MASK = FL_INWATER | FL_ONGROUND | FL_DUCKING

/** Columns the tool reads but never compares (identity, grid, command echo, spread seed). */
export const NOT_COMPARED = [
  'row',
  'ent',
  'time',
  'msec',
  'seed',
  'btn',
  'fwd',
  'side',
  'up',
  'cmdbtn',
]

export interface Csv {
  header: string[]
  rows: number[][]
}

export function parseCsv(text: string): Csv {
  const lines = text.split('\n').filter((l) => l.trim().length > 0)
  const header = (lines[0] ?? '').split(',').map((s) => s.trim())
  const rows = lines.slice(1).map((l) => l.split(',').map(Number))
  return { header, rows }
}

// ---- events -----------------------------------------------------------------------------------------------------

/** One logged event, already placed on the row grid (row = index of the command the event happened in). */
export interface Ev {
  kind: 'shot' | 'dmg' | 'kill'
  row: number
  ent: number
  /** shot: dir x,y,z. dmg: [dmg, hitgroup, victim]. kill: [victim, hitgroup]. */
  v: number[]
}
export const DIR_TOL = 1e-4
/** Slack for binary float noise at the bar edge (a delta of exactly the bar passes). */
const EPS = 1e-9

export interface Divergence {
  row: number
  quantity: string
  cls: QClass
  rig: number | string
  sim: number | string
  delta: number | null
  bar: string
  /** sim time minus rig time at that row, seconds (both grids should be equal; null when a time column is missing). */
  timeOffset: number | null
}

export interface Report {
  scenario: string
  rows: { rig: number; sim: number; compared: number }
  /** First row where any quantity leaves its bar (null = no divergence). */
  first: (Divergence & { withinBar: string[] }) | null
  /** Independent first-exceed per class. */
  byClass: Partial<Record<QClass, Divergence>>
  /** Every quantity outside its bar at the last compared row (end-state diff). */
  endState: Divergence[]
  /** Rows out of bar per quantity, over all compared rows. */
  exceedCounts: Record<string, number>
  columns: { compared: string[]; skipped: string[] }
  /** Filled by a person from the rule table, never by the tool. */
  cause: string | null
  /** What the rule table lists for the first quantity. INFERRED until a test proves it. */
  candidateRules: { rule: string; status: 'INFERRED' }[]
  status: 'NO_DIVERGENCE' | 'DIVERGES' | 'CONDITION_MISMATCH'
  conditions?: string[]
}

export interface CompareOptions {
  scenario: string
  /** Column names to leave out (mutant tests, or a known-unrecorded column). */
  ignore?: string[]
  /** The two time columns are not on one pinned grid (an older capture with real engine time): report no time offset. */
  noTime?: boolean
  /** Compare only these columns (a movement scenario whose capture predates the weapon columns). */
  only?: string[]
  /** Shift the sim rows by this many rows before aligning (mutant tests only). */
  simShift?: number
  /** Rule table: quantity -> candidate source rules (hand-written). */
  rules?: Record<string, string[]>
  /** Hand-filled cause for this scenario. */
  cause?: string | null
  /** Events from each side, compared by ordinal within kind. */
  rigEvents?: Ev[]
  simEvents?: Ev[]
  /** Override bars (a scenario that needs a per-quantity bar must say so in the report). */
  bars?: Record<string, Bar>
}

const xform = (b: Bar, name: string, v: number): number => {
  if (b.xf === 'flagsMask') return v & FLAGS_MASK
  if (b.xf === 'clampPos') return Math.max(0, v)
  void name
  return v
}

const barText = (b: Bar): string =>
  b.tol === 0 ? 'EXACT' : `${b.tol}${b.unit ? ` ${b.unit}` : ''}`

export function compare(rig: Csv, sim: Csv, o: CompareOptions): Report {
  const bars = { ...BARS, ...(o.bars ?? {}) }
  const ignore = new Set(o.ignore ?? [])
  const shift = o.simShift ?? 0
  const rIdx = new Map(rig.header.map((h, i) => [h, i]))
  const sIdx = new Map(sim.header.map((h, i) => [h, i]))
  const only = o.only ? new Set(o.only) : null
  const cols = Object.keys(bars).filter(
    (c) => rIdx.has(c) && sIdx.has(c) && !ignore.has(c) && (!only || only.has(c)),
  )
  const skipped = rig.header.filter((h) => !cols.includes(h) && !NOT_COMPARED.includes(h))
  const simRows =
    shift === 0
      ? sim.rows
      : shift > 0
        ? sim.rows.slice(shift)
        : [...Array(-shift).fill(null), ...sim.rows]
  const n = Math.min(rig.rows.length, simRows.length)
  const tR = o.noTime ? undefined : rIdx.get('time')
  const tS = o.noTime ? undefined : sIdx.get('time')

  let firstDiv: Report['first'] = null
  const byClass: Partial<Record<QClass, Divergence>> = {}
  const exceedCounts: Record<string, number> = {}
  let endState: Divergence[] = []

  const diverge = (row: number, q: string, b: Bar, rv: number, sv: number): Divergence => ({
    row,
    quantity: q,
    cls: b.cls,
    rig: rv,
    sim: sv,
    delta: sv - rv,
    bar: barText(b),
    timeOffset:
      tR !== undefined && tS !== undefined && simRows[row]
        ? (simRows[row] as number[])[tS] - (rig.rows[row] as number[])[tR]
        : null,
  })

  for (let k = 0; k < n; k++) {
    const rr = rig.rows[k] as number[]
    const sr = simRows[k] as number[] | null
    if (!sr) continue
    const out: Divergence[] = []
    const within: string[] = []
    for (const c of cols) {
      const b = bars[c] as Bar
      const rv = xform(b, c, rr[rIdx.get(c) as number] as number)
      const sv = xform(b, c, sr[sIdx.get(c) as number] as number)
      const d = Math.abs(sv - rv)
      // NaN on either side is never inside a bar.
      if (!(d <= b.tol + EPS)) {
        out.push(diverge(k, c, b, rv, sv))
        exceedCounts[c] = (exceedCounts[c] ?? 0) + 1
      } else within.push(c)
    }
    for (const d of out) if (!byClass[d.cls]) byClass[d.cls] = d
    if (out.length > 0 && !firstDiv) {
      // The headline quantity is the one in the earliest class of the table order, so the same defect reads the same way every run.
      const head = out[0] as Divergence
      firstDiv = { ...head, withinBar: within }
    }
    if (k === n - 1) endState = out
  }

  // Row-count mismatch is a divergence at the shorter length (a missing row is a missing command result).
  if (rig.rows.length !== simRows.length) {
    const d: Divergence = {
      row: n,
      quantity: 'row-count',
      cls: 'events',
      rig: rig.rows.length,
      sim: simRows.length,
      delta: simRows.length - rig.rows.length,
      bar: 'EXACT',
      timeOffset: null,
    }
    byClass.events = byClass.events ?? d
    if (!firstDiv || n < firstDiv.row) firstDiv = { ...d, withinBar: [] }
  }

  // Events by ordinal within kind: row exact, dir 1e-4, dmg and hitgroup exact.
  if (o.rigEvents || o.simEvents) {
    const re = o.rigEvents ?? []
    const se = o.simEvents ?? []
    for (const kind of ['shot', 'dmg', 'kill'] as const) {
      const a = re.filter((e) => e.kind === kind)
      const b = se.filter((e) => e.kind === kind)
      const m = Math.max(a.length, b.length)
      for (let i = 0; i < m; i++) {
        const x = a[i]
        const y = b[i]
        let d: Divergence | null = null
        if (!x || !y) {
          d = {
            row: (x ?? y)?.row ?? n,
            quantity: `${kind}#${i}`,
            cls: 'events',
            rig: x ? 'present' : 'missing',
            sim: y ? 'present' : 'missing',
            delta: null,
            bar: 'EXACT',
            timeOffset: null,
          }
        } else if (x.row !== y.row) {
          d = {
            row: Math.min(x.row, y.row),
            quantity: `${kind}#${i}.row`,
            cls: 'events',
            rig: x.row,
            sim: y.row,
            delta: y.row - x.row,
            bar: 'EXACT',
            timeOffset: null,
          }
        } else {
          const tol = kind === 'shot' ? DIR_TOL : 0
          for (let j = 0; j < x.v.length && !d; j++) {
            const dd = Math.abs((y.v[j] as number) - (x.v[j] as number))
            if (!(dd <= tol + EPS)) {
              const nm =
                kind === 'shot'
                  ? `shot#${i}.dir${'xyz'[j]}`
                  : `${kind}#${i}.${kind === 'dmg' ? ['dmg', 'hitgroup', 'victim'][j] : ['victim', 'hitgroup'][j]}`
              d = {
                row: x.row,
                quantity: nm,
                cls: 'events',
                rig: x.v[j] as number,
                sim: y.v[j] as number,
                delta: dd,
                bar: tol === 0 ? 'EXACT' : `${tol}`,
                timeOffset: null,
              }
            }
          }
        }
        if (d) {
          exceedCounts[d.quantity.replace(/#\d+/, '#*')] =
            (exceedCounts[d.quantity.replace(/#\d+/, '#*')] ?? 0) + 1
          if (!byClass.events || d.row < byClass.events.row) byClass.events = d
          if (!firstDiv || d.row < firstDiv.row) firstDiv = { ...d, withinBar: [] }
        }
      }
    }
  }

  const q = firstDiv?.quantity.replace(/#\d+/, '') ?? ''
  const candidateRules = (o.rules?.[firstDiv?.quantity ?? ''] ?? o.rules?.[q] ?? []).map(
    (rule) => ({
      rule,
      status: 'INFERRED' as const,
    }),
  )
  return {
    scenario: o.scenario,
    rows: { rig: rig.rows.length, sim: sim.rows.length, compared: n },
    first: firstDiv,
    byClass,
    endState,
    exceedCounts,
    columns: { compared: cols, skipped },
    cause: o.cause ?? null,
    candidateRules,
    status: firstDiv ? 'DIVERGES' : 'NO_DIVERGENCE',
  }
}

/** A pinned condition that differs between the two sides: reported as CONDITION_MISMATCH, never as a divergence. */
export function conditionMismatch(scenario: string, conditions: string[]): Report {
  return {
    scenario,
    rows: { rig: 0, sim: 0, compared: 0 },
    first: null,
    byClass: {},
    endState: [],
    exceedCounts: {},
    columns: { compared: [], skipped: [] },
    cause: null,
    candidateRules: [],
    status: 'CONDITION_MISMATCH',
    conditions,
  }
}

const f = (v: number | string): string =>
  typeof v === 'number' ? String(Math.round(v * 1e6) / 1e6) : v

/** One text line per scenario. */
export function textLine(r: Report): string {
  if (r.status === 'CONDITION_MISMATCH')
    return `${r.scenario}: CONDITION MISMATCH (${(r.conditions ?? []).join('; ')})`
  if (!r.first) return `${r.scenario}: no divergence over ${r.rows.compared} rows`
  const x = r.first
  const cls = CLASSES.filter((c) => r.byClass[c])
    .map((c) => `${c}@${(r.byClass[c] as Divergence).row}`)
    .join(' ')
  const off = x.timeOffset === null ? 'n/a' : f(x.timeOffset)
  return (
    `${r.scenario}: first divergence row ${x.row}, ${x.quantity} rig ${f(x.rig)} sim ${f(x.sim)} ` +
    `delta ${x.delta === null ? 'n/a' : f(x.delta)} (bar ${x.bar}), time offset ${off} s; ` +
    `within bar at that row: ${x.withinBar.length}; first per class: ${cls}`
  )
}
