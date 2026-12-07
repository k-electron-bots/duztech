// Line-for-line TypeScript port of path 2's scorer f10_taxonomy.py (stock rerun, DUZE 44 fields + DUZON at the onTarget site), the
// log-order-join version (DUZON joined to the DUZE row with calls>0 that follows it for that bot, plus carry-to-parent within 0.1501 s).
// Sim side: there is no StartFrame lag, so the log-order join degenerates to the same frame; the rule is kept structurally identical.
// Test and measurement only. Same episode rule as fire-cause.py (#673), THINK 0.15 s, noON rule (an F10off frame with no DUZON row at
// the same t string and bot is class noON), judge taxonomy A/B/C/D/E/U at DUZON frames, cluster unit (run, bot).
// The sim side builds the same row types (DuzeRow, DuzonRow) and calls scoreRuns(): one scorer for both sides.
export interface DuzeRow {
  ts: string
  t: number
  bot: number
  disp: number
  vis: number
  att: number
  calls: number
  code: number
  onT: number
  tol: number
  rng: number
  age: number
  reacq: number
  vyaw: number
  aiming: number
  lookYaw: number
  spotYaw: number
  /** The DUZON joined by log order (the one this bot printed since its previous DUZE row); set only on rows with calls > 0. */
  on: DuzonRow | null
}
/** DUZON: v_angle.y, spotYaw, onTarget, aimTolerance, range at the onTarget site. */
export interface DuzonRow {
  vy: number
  sy: number
  onT: number
  tol: number
  rng: number
}
export interface RunLog {
  duze: DuzeRow[]
}
export const THINK = 0.15
const CODE: Record<number, string> = {
  1: 'F1',
  2: 'F2',
  3: 'F3',
  4: 'F4',
  5: 'F5',
  6: 'F6',
  7: 'F7',
  8: 'F8',
  9: 'F9',
  11: 'F11',
  12: 'F12',
  13: 'F13',
  14: 'F14',
}
export const wrap = (a: number) => ((((a + 180) % 360) + 360) % 360) - 180
// Python's % is floored; JS wrap above matches (a+180)%360-180 for the python floored modulo.

export function cause(
  f: Pick<DuzeRow, 'calls' | 'age' | 'code' | 'onT' | 'tol' | 'att' | 'disp' | 'reacq'>,
): string {
  if (f.calls > 0 || (f.age <= THINK && f.code !== 0)) {
    if (f.code === 10) return f.onT <= f.tol ? 'F10off' : 'F10on'
    if (f.code === 0) return 'F0'
    return CODE[f.code] ?? `F${f.code}`
  }
  if (f.att === 0 && f.disp !== 3) return 'N1'
  if (f.att === 1 && f.reacq > 0) return 'N2'
  if (f.att === 1) return 'N3'
  return 'N4'
}

/** Parse the DUZE/DUZON lines of one log. Window T0..T1 applies to DUZE rows only (as the python). */
export function parseLog(lines: Iterable<string>, T0: number, T1: number): RunLog {
  const duze: DuzeRow[] = []
  const lastON = new Map<number, DuzonRow>()
  for (const l of lines) {
    if (l.startsWith('DUZON ')) {
      const x = l.trim().split(/\s+/)
      lastON.set(Number.parseInt(x[2] as string, 10), {
        vy: Number.parseFloat(x[3] as string),
        sy: Number.parseFloat(x[5] as string),
        onT: Number.parseFloat(x[7] as string),
        tol: Number.parseFloat(x[11] as string),
        rng: Number.parseFloat(x[12] as string),
      })
    } else if (l.startsWith('DUZE ')) {
      const x = l.trim().split(/\s+/)
      if (x.length < 44) continue
      const t = Number.parseFloat(x[1] as string)
      const n = (i: number) => Number.parseFloat(x[i] as string)
      const k = (i: number) => Number.parseInt(x[i] as string, 10)
      // JOIN BY LOG ORDER: the DUZON printed since this bot's previous DUZE row; popped before the window test, as the python does.
      let on: DuzonRow | null = null
      if (k(20) > 0) {
        on = lastON.get(k(2)) ?? null
        lastON.delete(k(2))
      }
      if (!(t >= T0 && t <= T1)) continue
      duze.push({
        ts: x[1] as string,
        t,
        bot: k(2),
        disp: k(4),
        vis: k(15),
        att: k(19),
        calls: k(20),
        code: k(22),
        onT: n(23),
        tol: n(24),
        rng: n(25),
        age: n(31),
        reacq: n(12),
        vyaw: n(17),
        aiming: k(32),
        lookYaw: n(33),
        spotYaw: n(35),
        on,
      })
    }
  }
  return { duze }
}

export interface FrameRow {
  run: number
  bot: number
  cause: string
  dt: number
  cls?: string
  err?: number
  rng?: number
  tolDeg?: number
  elook?: number
  eview?: number
  carried?: number
}

export function frameRows(runIdx: number, log: RunLog): FrameRow[] {
  const rows: FrameRow[] = []
  const F = new Map<number, DuzeRow[]>()
  for (const r of log.duze) {
    const a = F.get(r.bot) ?? []
    a.push(r)
    F.set(r.bot, a)
  }
  for (const [b, fr0] of F) {
    const fr = [...fr0].sort((a, c) => a.t - c.t)
    const n = fr.length
    let i = 0
    let last: [string, number] | null = null
    while (i < n) {
      const f = fr[i] as DuzeRow
      if (f.vis !== 1) {
        i++
        continue
      }
      const edge =
        i === 0 || (fr[i - 1] as DuzeRow).t < f.t - 0.1 || (fr[i - 1] as DuzeRow).vis === 0
      let j = i
      while (
        j + 1 < n &&
        (fr[j + 1] as DuzeRow).vis === 1 &&
        (fr[j + 1] as DuzeRow).t - (fr[j] as DuzeRow).t < 0.1
      )
        j++
      if (edge) {
        for (let k = i; k <= j; k++) {
          const g = fr[k] as DuzeRow
          const dt = k + 1 <= j ? (fr[k + 1] as DuzeRow).t - g.t : 0.01
          const c = cause(g)
          const r: FrameRow = { run: runIdx, bot: b, cause: c, dt }
          if (c === 'F10off') {
            const on = g.on
            if (!on) {
              if (last !== null && g.t - last[1] <= 0.1501) {
                r.cls = last[0]
                r.carried = 1
              } else r.cls = 'noON'
            } else {
              const tolDeg = (Math.acos(Math.max(-1, Math.min(1, on.tol))) * 180) / Math.PI
              const eviewSite = Math.abs(wrap(on.vy - g.lookYaw))
              const elook = Math.abs(wrap(g.lookYaw - on.sy))
              const err = Math.abs(wrap(on.vy - on.sy))
              const prev = k > i ? (fr[k - 1] as DuzeRow) : null
              let cls: string
              if (Math.abs(Math.cos((err * Math.PI) / 180) - on.onT) > 0.02) cls = 'E'
              else if (g.aiming === 0) cls = 'A'
              else if (elook > tolDeg) cls = 'B'
              else if (eviewSite > tolDeg) {
                if (prev) {
                  const ev0 = Math.abs(wrap(prev.vyaw - prev.lookYaw))
                  const dv = Math.abs(wrap(on.vy - prev.vyaw))
                  cls = dv > 0.01 && eviewSite < ev0 - 0.01 ? 'C' : 'D'
                } else cls = 'D'
              } else cls = 'U'
              last = [cls, g.t]
              Object.assign(r, { cls, err, rng: on.rng, tolDeg, elook, eview: eviewSite })
            }
          }
          rows.push(r)
        }
      }
      i = j + 1
    }
  }
  return rows
}

const r1 = (v: number) => Math.round(v * 10) / 10
const r2 = (v: number) => Math.round(v * 100) / 100
const med = (a: number[]) =>
  a.length ? r1([...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] as number) : null
function se(vals: number[]): { mean_pct: number; se_pct: number } {
  const m = vals.reduce((a, v) => a + v, 0) / vals.length
  const sd =
    vals.length > 1 ? Math.sqrt(vals.reduce((a, v) => a + (v - m) ** 2, 0) / (vals.length - 1)) : 0
  return { mean_pct: r1(100 * m), se_pct: r1((100 * sd) / Math.sqrt(vals.length)) }
}

export interface Block {
  visible_s: number
  causes: Record<string, { s: number; pct: number }>
  per_botrun_se: Record<string, { mean_pct: number; se_pct: number }>
  f10off_s: number
  f10off_frames: number
  split_pct_of_f10: Record<string, number>
  evaluated_frames_by_class: Record<string, number>
  carried_frames_by_class: Record<string, number>
  median_view_err_deg_by_range: Record<string, { median: number | null; n: number }>
  median_tol_deg: number | null
}

export function block(rs: FrameRow[]): Block {
  const tot = new Map<string, number>()
  for (const r of rs) tot.set(r.cause, (tot.get(r.cause) ?? 0) + r.dt)
  const V = [...tot.values()].reduce((a, v) => a + v, 0)
  const causes: Block['causes'] = {}
  for (const [k, v] of [...tot].sort((a, b) => b[1] - a[1]))
    causes[k] = { s: r1(v), pct: r1((100 * v) / V) }
  const bb = new Map<string, Map<string, number>>()
  for (const r of rs) {
    const key = `${r.run}:${r.bot}`
    const d = bb.get(key) ?? new Map<string, number>()
    d.set(r.cause, (d.get(r.cause) ?? 0) + r.dt)
    bb.set(key, d)
  }
  const per_botrun_se: Block['per_botrun_se'] = {}
  for (const c of ['F3', 'F13', 'F10off', 'F6', 'N1', 'N2']) {
    const sh: number[] = []
    for (const d of bb.values()) {
      const s = [...d.values()].reduce((a, v) => a + v, 0)
      if (s > 0) sh.push((d.get(c) ?? 0) / s)
    }
    per_botrun_se[c] = se(sh)
  }
  const f10 = rs.filter((r) => r.cause === 'F10off')
  const F = f10.reduce((a, r) => a + r.dt, 0)
  const cl = new Map<string, number>()
  for (const r of f10) cl.set(r.cls as string, (cl.get(r.cls as string) ?? 0) + r.dt)
  const split: Record<string, number> = {}
  for (const c of ['A', 'B', 'C', 'D', 'E', 'U', 'noON'])
    split[c] = F ? r2((100 * (cl.get(c) ?? 0)) / F) : 0
  const evalC: Record<string, number> = {}
  const carC: Record<string, number> = {}
  for (const r of f10) {
    const c = r.cls as string
    if (r.carried) carC[c] = (carC[c] ?? 0) + 1
    else if (c !== 'noON') evalC[c] = (evalC[c] ?? 0) + 1
  }
  const errs: Record<string, number[]> = {}
  for (const r of f10)
    if (r.err !== undefined) {
      const k = (r.rng as number) < 400 ? '<400' : (r.rng as number) < 800 ? '400-799' : '800+'
      const arr = errs[k] ?? []
      arr.push(r.err)
      errs[k] = arr
    }
  const mv: Block['median_view_err_deg_by_range'] = {}
  for (const [k, v] of Object.entries(errs)) mv[k] = { median: med(v), n: v.length }
  return {
    visible_s: r1(V),
    causes,
    per_botrun_se,
    f10off_s: r1(F),
    f10off_frames: f10.length,
    split_pct_of_f10: split,
    evaluated_frames_by_class: evalC,
    carried_frames_by_class: carC,
    median_view_err_deg_by_range: mv,
    median_tol_deg: med(f10.filter((r) => r.tolDeg !== undefined).map((r) => r.tolDeg as number)),
  }
}

export function scoreRuns(logs: RunLog[]): {
  noON_F10off_frames_by_run: Record<string, number>
  noON_carried_to_parent_class_by_run: Record<string, number>
  pooled: Block
  runs: Block[]
} {
  const all: FrameRow[] = []
  const noON: Record<string, number> = {}
  const carried: Record<string, number> = {}
  logs.forEach((log, i) => {
    const rows = frameRows(i + 1, log)
    all.push(...rows)
    // python noON counter: F10off frames with no joined DUZON (carried or unassigned)
    const n = rows.filter((r) => r.cause === 'F10off' && (r.cls === 'noON' || r.carried)).length
    const c = rows.filter((r) => r.carried).length
    if (n) noON[String(i + 1)] = n
    if (c) carried[String(i + 1)] = c
  })
  return {
    noON_F10off_frames_by_run: noON,
    noON_carried_to_parent_class_by_run: carried,
    pooled: block(all),
    runs: logs.map((_, i) => block(all.filter((r) => r.run === i + 1))),
  }
}
