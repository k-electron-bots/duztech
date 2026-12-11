// The local differential loop: replay every stored rig fixture through the sim harness, run the compare tool, and print
// the divergence table plus the diff against the last run. Fully local, no rig needed: the rig captures are stored once
// in fixtures/oracle (re-capture only when the rig build md5 in the manifest changes).
import { existsSync, readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { DT } from '../../src/constants'
import { type Csv, compare, conditionMismatch, parseCsv, type Report, textLine } from './divergence'
import {
  type ClientSpec,
  type DuelSpec,
  checkPinned,
  parseIn,
  parseKickBackDraws,
  parseKickDraws,
  parseRigEvents,
  runDuel,
} from './duel'
import type { ResyncEvent, ResyncSpec } from './resync'

const ORACLE = new URL('../fixtures/oracle/', import.meta.url)
// Capture CSVs commit gzipped (the size exception): read <name>.csv.gz when <name>.csv is absent, so a
// clean checkout needs no manual decompression step (reviewer #964, judge 12-08).
const rd = (f: string) => {
  const u = new URL(f, ORACLE)
  if (existsSync(u)) return readFileSync(u, 'utf8')
  return gunzipSync(readFileSync(new URL(`${f}.gz`, ORACLE))).toString('utf8')
}
const has = (f: string) => existsSync(new URL(f, ORACLE))

export interface Scenario {
  name: string
  /** Movement scenarios validate the tool and harness: they must report no divergence. */
  validation: boolean
  run(): Report[]
}

const MOVE_COLS = ['ox', 'oy', 'oz', 'vx', 'vy', 'vz', 'flags', 'health', 'armor']
const START_ORIGIN: Record<string, [number, number, number]> = {
  stepup: [-2240, -700, -27.9688],
  wallslide: [-2240, -416, -27.9688],
}
const DEFAULT_ORIGIN: [number, number, number] = [-2499.99, -987.99, -27.9688]

/** Rig row 0 start-state values that the capture environment does not state (deploy gate left, reserve ammo). */
function startFromRow0(rig: Csv): { reserve: number; deployRemaining: number } {
  const r = rig.rows[0] as number[]
  const at = (c: string) => r[rig.header.indexOf(c)] as number
  const na = rig.header.includes('nextatk_plr') ? 'nextatk_plr' : 'nextattack'
  return { reserve: at('ammo'), deployRemaining: Math.max(0, at(na)) }
}

function moveScenario(name: string, msec: number): Scenario {
  return {
    name: `${name}-${msec}`,
    validation: true,
    run() {
      const rig = parseCsv(rd(`cadence/${name}-${msec}.out.csv`))
      const in1 = parseIn(rd(`cadence/${name}-${msec}.in.csv`))
      const st = startFromRow0(rig)
      const sim = runDuel(
        {
          scenario: name,
          clients: [
            {
              team: 'T',
              weapon: 'glock18',
              origin: START_ORIGIN[name] ?? DEFAULT_ORIGIN,
              yaw: 0,
              health: 100,
              armor: 0,
              ...st,
            },
          ],
        },
        in1,
        [],
      )
      return [
        compare(rig, sim.out[0], { scenario: `${name}-${msec}`, only: MOVE_COLS, noTime: true }),
      ]
    },
  }
}

interface Manifest {
  captures: {
    id: string
    seeds?: number[]
    env?: Record<string, string>
    cells?: { files: string; msec?: number; primary?: boolean }[]
  }[]
}

/** Rig pre-teleport origins (DUZPOSE0 preteleport_org, MEASURED by path 2 on cs.so d78076de, Dec 7). The committed events files do not carry DUZPOSE0 yet; replace with a parse once they do. */
const PRE_TELEPORT: Record<number, [number, number, number]> = {
  1: [-1088, -832, -27.9688],
  2: [-2368, -416, -27.9688],
}

const weaponOf = (v: string | undefined): string =>
  (v ?? '').replace(/^weapon_/, '').split(',')[0] as string
const nums = (v: string | undefined, n: number): number[] =>
  (v ?? '').split(',').slice(0, n).map(Number)

/** "m40-s{0,1,12345}-r{1,2}" -> every file stem. */
function expand(pat: string): string[] {
  const m = /\{([^}]*)\}/.exec(pat)
  if (!m) return [pat]
  return (m[1] as string).split(',').flatMap((v) => expand(pat.replace(m[0], v)))
}

/** Replay one stored duel cell through the sim harness (shared by the compare scenario and the hit-end tests). */
export function replayCell(
  capId: string,
  dir: string,
  stem: string,
  msec: number,
  env: Record<string, string>,
  in2Override?: number[][],
  resync?: {
    events: ResyncEvent[]
    mutate?: (rig: [Csv, Csv]) => void
    onTick?: DuelSpec['onTick']
    pose?: ResyncSpec['pose']
  },
  in1Override?: number[][],
): {
  rig: [Csv, Csv]
  sim: ReturnType<typeof runDuel>
  in1: number[][]
  evText: string
  resyncSpec?: ResyncSpec
} {
  const name = `${capId} ${stem}`
  const rig: [Csv, Csv] = [
    parseCsv(rd(`${dir}${stem}.out1.csv`)),
    parseCsv(rd(`${dir}${stem}.out2.csv`)),
  ]
  // Resync tool tests only: mutate perturbs the parsed rig BEFORE the replay (never the committed file).
  if (resync?.mutate) resync.mutate(rig)
  const in1 = in1Override ?? parseIn(rd(`${dir}${stem}.in1.csv`))
  const in2File = `duel/p1-glock-v2/target.m${msec}.in2.csv`
  // The 20 and 25 ms cells use an idle target: the same row as the committed 10/40/50 ms files, at that msec, as long as the shooter stream.
  const in2 = in2Override
    ? in2Override
    : has(in2File)
      ? parseIn(rd(in2File))
      : parseIn(
          Array.from({ length: in1.length + 300 }, () => `0,0,0,0,0,180,${msec},0,-1`).join('\n'),
        )
  const e = env
  const client = (n: 1 | 2, team: 'T' | 'CT'): ClientSpec => ({
    team,
    weapon: weaponOf(e[`DUZ_GIVE${n}`]),
    origin: nums(e[`DUZ_POS${n}`], 3) as [number, number, number],
    yaw: Number(e[`DUZ_YAW${n}`] ?? 0),
    health: Number(e[`DUZ_HP${n}`] ?? 100),
    armor: Number(e[`DUZ_ARMOR${n}`] ?? 0),
    ...startFromRow0(rig[n - 1] as Csv),
    preTeleport: PRE_TELEPORT[n],
  })
  const t1 = (e.DUZ_FIRST ?? 't').startsWith('ct') ? 'CT' : 'T'
  const evText = rd(`${dir}${stem}.events.txt`)
  const kb = parseKickBackDraws(evText)
  // The rig's timebase for the float32 idle-decay comparisons (judge ruling 2026-12-07): the DUZ_TIMEBASE env
  // when the capture sets it, else the out1 row-0 time minus one frame (the printed row times are post-frame).
  const timeCol = rig[0].header.indexOf('time')
  const time0 =
    e.DUZ_TIMEBASE !== undefined
      ? Number(e.DUZ_TIMEBASE)
      : timeCol >= 0
        ? ((rig[0].rows[0] as number[])[timeCol] as number) - DT
        : 0
  // One spec object shared with the seam: the overflow flag it sets must be visible to the caller.
  const rsSpec = resync ? { rig, events: resync.events, pose: resync.pose } : undefined
  const sim = runDuel(
    {
      scenario: name,
      clients: [client(1, t1), client(2, t1 === 'T' ? 'CT' : 'T')],
      kickDraws: parseKickDraws(evText),
      kickBackDraws: kb.length ? kb : undefined,
      rows: [rig[0].rows.length, rig[1].rows.length],
      time0,
      resync: rsSpec,
      onTick: resync?.onTick,
    },
    in1,
    in2,
  )
  return { rig, sim, in1, evText, resyncSpec: rsSpec }
}

function duelScenario(
  capId: string,
  dir: string,
  stem: string,
  msec: number,
  env: Record<string, string>,
): Scenario {
  const name = `${capId} ${stem}`
  return {
    name,
    validation: false,
    run() {
      const { rig, sim, in1, evText } = replayCell(capId, dir, stem, msec, env)
      const cond = checkPinned(rig, sim.out)
      if (cond.length) return [conditionMismatch(name, cond)]
      const rigEv = parseRigEvents(evText, in1)
      return [1, 2].map((ent) =>
        compare(rig[ent - 1] as Csv, sim.out[ent - 1] as Csv, {
          scenario: `${name} ent${ent}`,
          rigEvents: rigEv.filter((x) => x.ent === ent),
          simEvents: sim.events.filter((x) => x.ent === ent),
        }),
      )
    },
  }
}

/** The setup env of the first duel capture (the v2 cells carry none of their own). */
export function duelEnv(): Record<string, string> {
  const mf = JSON.parse(rd('duel/manifest.json')) as Manifest
  return (mf.captures.find((c) => c.env)?.env ?? {}) as Record<string, string>
}

export function scenarios(): Scenario[] {
  const out: Scenario[] = []
  for (const n of ['accel', 'decel', 'duckwalk', 'airstrafe', 'jumpduck', 'stepup', 'wallslide'])
    for (const ms of [40, 50]) if (has(`cadence/${n}-${ms}.in.csv`)) out.push(moveScenario(n, ms))
  if (has('duel/manifest.json')) {
    const mf = JSON.parse(rd('duel/manifest.json')) as Manifest
    // A capture without its own env (the v2 cells) uses the setup of the first capture; the first run of each cell (r1) is replayed.
    const env = (mf.captures.find((c) => c.env)?.env ?? {}) as Record<string, string>
    for (const cap of mf.captures)
      for (const cell of cap.cells ?? [])
        for (const stem of expand(cell.files).filter((f) => /-r1$/.test(f))) {
          const ms = cell.msec ?? Number(/^[a-z]+(\d+)-/.exec(stem)?.[1])
          if (has(`duel/${cap.id}/${stem}.out1.csv`))
            out.push(duelScenario(cap.id, `duel/${cap.id}/`, stem, ms, cap.env ?? env))
        }
  }
  return out
}

export interface Row {
  scenario: string
  status: Report['status']
  row: number | null
  quantity: string
  delta: number | null
  classes: string
}
const rowOf = (r: Report): Row => ({
  scenario: r.scenario,
  status: r.status,
  row: r.first?.row ?? null,
  quantity: r.first?.quantity ?? '',
  delta: r.first?.delta ?? null,
  classes: Object.entries(r.byClass)
    .map(([c, d]) => `${c}@${d?.row}`)
    .join(' '),
})

export function runAll(only?: RegExp): { rows: Row[]; reports: Report[] } {
  const reports = scenarios()
    .filter((s) => !only || only.test(s.name))
    .flatMap((s) => s.run())
  return { rows: reports.map(rowOf), reports }
}

const num = (v: number | null): string => (v === null ? '' : String(Math.round(v * 1e4) / 1e4))
/** The divergence table: scenario, first divergence, quantity, delta, status. */
export function table(rows: Row[]): string {
  const head = ['scenario', 'first divergence', 'quantity', 'delta', 'status', 'first per class']
  const body = rows.map((r) => [
    r.scenario,
    r.row === null ? '-' : `row ${r.row}`,
    r.quantity || '-',
    num(r.delta) || '-',
    r.status,
    r.classes || '-',
  ])
  const all = [head, ...body]
  const w = head.map((_, i) => Math.max(...all.map((r) => (r[i] as string).length)))
  return all.map((r) => r.map((c, i) => c.padEnd(w[i] as number)).join('  ')).join('\n')
}

/** What a change did, against the last run: rows closed, new divergences, moved first rows, regressions. */
export function diffRuns(prev: Row[], cur: Row[]): string[] {
  const p = new Map(prev.map((r) => [r.scenario, r]))
  const lines: string[] = []
  for (const c of cur) {
    const o = p.get(c.scenario)
    if (!o) {
      lines.push(
        `NEW      ${c.scenario}: ${c.status}${c.row === null ? '' : ` at row ${c.row} ${c.quantity}`}`,
      )
      continue
    }
    if (o.status === c.status && o.row === c.row && o.quantity === c.quantity) continue
    if (o.status !== 'NO_DIVERGENCE' && c.status === 'NO_DIVERGENCE')
      lines.push(`CLOSED   ${c.scenario}: was row ${o.row} ${o.quantity}`)
    else if (o.status === 'NO_DIVERGENCE')
      lines.push(`REGRESS  ${c.scenario}: now row ${c.row} ${c.quantity}`)
    else if ((c.row ?? 1e9) > (o.row ?? 0))
      lines.push(
        `LATER    ${c.scenario}: first row ${o.row} ${o.quantity} -> ${c.row} ${c.quantity} (earlier rows closed)`,
      )
    else
      lines.push(
        `EARLIER  ${c.scenario}: first row ${o.row} ${o.quantity} -> ${c.row} ${c.quantity}`,
      )
  }
  for (const o of prev)
    if (!cur.some((c) => c.scenario === o.scenario)) lines.push(`GONE     ${o.scenario}`)
  return lines.length ? lines : ['no change since the last run']
}

export { textLine }
