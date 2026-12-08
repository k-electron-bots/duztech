// The local differential loop: replay every stored rig fixture through the sim harness, run the compare tool, and print
// the divergence table plus the diff against the last run. Fully local, no rig needed: the rig captures are stored once
// in fixtures/oracle (re-capture only when the rig build md5 in the manifest changes).
import { existsSync, readFileSync } from 'node:fs'
import { type Csv, compare, conditionMismatch, parseCsv, type Report, textLine } from './divergence'
import { type ClientSpec, checkPinned, parseIn, parseRigEvents, runDuel } from './duel'

const ORACLE = new URL('../fixtures/oracle/', import.meta.url)
const rd = (f: string) => readFileSync(new URL(f, ORACLE), 'utf8')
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
    seeds: number[]
    env: Record<string, string>
    inputs: string[]
    outputs: string[]
  }[]
}

const weaponOf = (v: string | undefined): string =>
  (v ?? '').replace(/^weapon_/, '').split(',')[0] as string
const nums = (v: string | undefined, n: number): number[] =>
  (v ?? '').split(',').slice(0, n).map(Number)

function duelScenario(cap: Manifest['captures'][number], seed: number): Scenario {
  const dir = `duel/${cap.id}/`
  const name = `${cap.id} seed ${seed}`
  return {
    name,
    validation: false,
    run() {
      const rig: [Csv, Csv] = [
        parseCsv(rd(`${dir}seed${seed}.out1.csv`)),
        parseCsv(rd(`${dir}seed${seed}.out2.csv`)),
      ]
      const in1 = parseIn(rd(`${dir}seed${seed}.in1.csv`))
      const in2 = parseIn(rd(`${dir}target.in2.csv`))
      const e = cap.env
      const client = (n: 1 | 2, team: 'T' | 'CT'): ClientSpec => ({
        team,
        weapon: weaponOf(e[`DUZ_GIVE${n}`]),
        origin: nums(e[`DUZ_POS${n}`], 3) as [number, number, number],
        yaw: Number(e[`DUZ_YAW${n}`] ?? 0),
        health: Number(e[`DUZ_HP${n}`] ?? 100),
        armor: Number(e[`DUZ_ARMOR${n}`] ?? 0),
        ...startFromRow0(rig[n - 1] as Csv),
      })
      const t1 = (e.DUZ_FIRST ?? 't').startsWith('ct') ? 'CT' : 'T'
      const sim = runDuel(
        { scenario: name, clients: [client(1, t1), client(2, t1 === 'T' ? 'CT' : 'T')] },
        in1,
        in2,
      )
      const cond = checkPinned(rig, sim.out)
      if (cond.length) return [conditionMismatch(name, cond)]
      const rigEv = parseRigEvents(rd(`${dir}seed${seed}.events.txt`), in1)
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

export function scenarios(): Scenario[] {
  const out: Scenario[] = []
  for (const n of ['accel', 'decel', 'duckwalk', 'airstrafe', 'jumpduck', 'stepup', 'wallslide'])
    for (const ms of [40, 50]) if (has(`cadence/${n}-${ms}.in.csv`)) out.push(moveScenario(n, ms))
  if (has('duel/manifest.json')) {
    const mf = JSON.parse(rd('duel/manifest.json')) as Manifest
    for (const cap of mf.captures) for (const s of cap.seeds) out.push(duelScenario(cap, s))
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
