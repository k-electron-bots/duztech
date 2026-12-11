import { duelEnv, replayCell } from './diffloop'
import { type Csv, compare, FL_DUCKING, FL_ONGROUND } from './divergence'
import {
  isPoseDependent,
  isQuarantined,
  ledgerLine,
  POSE_UNINJECTED_TAG,
  RESYNC_MATCH_TAG,
  type ResyncEvent,
} from './resync'

// Stage 1 cell runner/report (docs/temperature-streams-spec.md sections 5, 6, 9D; judge 12-08 rulings).
// Consumes one cell's rig capture (out.csv files + events.txt) after the sim replays the same committed
// streams, and produces the section-6 per-cell table row. Stage 1 rig captures are not committed here -
// path 2 generates them - so the report test below runs against the committed scripted-duel cell as a
// stand-in with the same shape.

export interface CellReport {
  cell: string
  seed: number
  level: number
  msec: number
  rows: number
  shots: number
  hits: number
  hitGroups: number[]
  resyncs: number
  quarantined: boolean
  /** 'none' or '<row>:<quantity>' */
  firstDivergence: string
  classesCovered: string[]
  quiet: boolean
  tags: string[]
  /** One ledgerLine per resync event, for the run's ledger. */
  resyncLines: string[]
}

/** Section-6 cell table header. The not-built channels are named in it (judge 12-08 ruling 2) so a clean
 * Stage 1 result never reads as covering them. */
export const STAGE1_TABLE_HEADER =
  'cell | seed | level | msec | rows | shots | hits | hit groups | resyncs | first divergence or none | classes covered | not built: engagement order, weapon switch, reload, m4a1 auto-fire'

// DUZFB is only used with .match() (counts). Never .test() a /g regex: lastIndex persists across
// calls and a second cell's text can start mid-string and miss the class (judge 12-08 read of #959).
const DUZFB = /DUZFB /g
const HITGROUP = /DUZDMG .*hitgroup=(\d+)/g

/** Section-5 coverage classes, counted from the rig events and out.csv. Channels not built for Stage 1
 * (engagement order, weapon switch, reload, m4a1 auto-fire) never appear here. Flinch is INFERRED from the dmg hit groups
 * (head/stomach classes), the flinch-pose DUZPOSE log is a separate capture mode. */
export function classesCovered(evText: string): string[] {
  const classes: string[] = []
  const hits = [...evText.matchAll(HITGROUP)].map((m) => Number(m[1]))
  if (evText.includes('DUZFB ')) classes.push('fire cycle')
  if (hits.length > 0) classes.push('hit groups')
  if (hits.some((g) => g === 1)) classes.push('flinch (head)')
  if (hits.some((g) => g === 3)) classes.push('flinch (gut)')
  return classes
}

export function countPunchDuckJumpArmor(rigOut1: Csv): string[] {
  const classes: string[] = []
  const header = rigOut1.header
  const col = (name: string) => header.indexOf(name)
  const punchX = col('punchx')
  const punchY = col('punchy')
  const flags = col('flags')
  const vz = col('vz')
  const armor = col('armor')
  let punch = false
  let duck = false
  let jump = false
  let armorChanged = false
  let armor0: number | null = null
  for (const f of rigOut1.rows) {
    if (!punch && ((punchX >= 0 && f[punchX] !== 0) || (punchY >= 0 && f[punchY] !== 0)))
      punch = true
    if (flags >= 0) {
      const fl = f[flags]
      if (!duck && (fl & FL_DUCKING) !== 0) duck = true
      // Jump, not falling: Onground cleared while moving up. MEASURED vz 260 at the stand-in's jump
      // (row 1645); the 100 gate keeps the settle drop (falling, vz < 0) from counting.
      if (!jump && vz >= 0 && (fl & FL_ONGROUND) === 0 && f[vz] > 100) jump = true
    }
    if (armor >= 0) {
      if (armor0 === null) armor0 = f[armor]
      else if (!armorChanged && f[armor] !== armor0) armorChanged = true
    }
    if (punch && duck && jump && armorChanged) break
  }
  if (punch) classes.push('punch')
  if (duck) classes.push('duck')
  if (jump) classes.push('jump')
  if (armorChanged) classes.push('armor')
  return classes
}

/** Run one cell end to end and produce its section-6 table row. `capDir` is the rig capture directory
 * (duel-relative, e.g. 'streams/stage1/p1-glock-v2-s3-l2-m10'), `stem` the capture file stem. Resync
 * events are injected in order as they appear in the rig events (spec 4); the returned tags carry the
 * judge 12-08 tags. */
export function cellReport(
  cellId: string,
  seed: number,
  level: number,
  msec: number,
  capDir: string,
  stem: string,
  streams?: { in1?: number[][]; in2?: number[][] },
): CellReport {
  const events: ResyncEvent[] = []
  // stage1-capture has no committed in1.csv (the v2 streams are generated): the batch runner passes
  // them in, so a clean checkout runs with no untracked files (judge 12-08 clean-worktree rule).
  const cell = replayCell(
    'stage1-report',
    capDir,
    stem,
    msec,
    duelEnv(),
    streams?.in2,
    { events },
    streams?.in1,
  )
  const d1 = compare(cell.rig[0], cell.sim.out[0], { scenario: `${cellId} ent1` })
  const d2 = compare(cell.rig[1], cell.sim.out[1], { scenario: `${cellId} ent2` })
  const reps = [
    { d: d1.first, ent: 1 },
    { d: d2.first, ent: 2 },
  ].filter((r) => r.d !== null) as { d: { row: number; quantity: string }; ent: number }[]
  reps.sort((a, b) => a.d.row - b.d.row)
  const firstDivergence = reps.length
    ? `${reps[0].d.row}:${reps[0].d.quantity} (ent${reps[0].ent})`
    : 'none'

  const shots = (cell.evText.match(DUZFB) ?? []).length
  const hitLines = [...cell.evText.matchAll(HITGROUP)].map((m) => Number(m[1]))
  const hits = hitLines.length // bullet hits only: damage lines carrying a hit group
  const hitGroups = [...new Set(hitLines)].sort((a, b) => a - b)
  const quiet = hits < 10 || hitGroups.length < 3 // 9D quiet bar

  const quarantined = isQuarantined(events, cell.resyncSpec?.overflow)
  const tags: string[] = []
  if (events.length > 0 && !quarantined && !quiet) tags.push(RESYNC_MATCH_TAG)
  if (reps.length > 0 && events.length > 0 && isPoseDependent(reps[0].d.quantity)) {
    tags.push(POSE_UNINJECTED_TAG)
  }

  const classes = [...classesCovered(cell.evText), ...countPunchDuckJumpArmor(cell.rig[0])]

  return {
    cell: cellId,
    seed,
    level,
    msec,
    rows: cell.rig[0].rows.length,
    shots,
    hits,
    hitGroups,
    resyncs: events.length,
    quarantined,
    firstDivergence,
    classesCovered: classes,
    quiet,
    tags,
    resyncLines: events.map((e) => ledgerLine(cellId, e)),
  }
}

/** Format the section-6 per-cell table: counted cells, then quarantined, then quiet (both reported
 * separately, never pooled). */
export function formatStage1Table(reports: CellReport[]): string {
  // Judge 12-09 gate: resync-continued cells are never counted as a pass, same as quarantined and
  // quiet. They get their own section; only clean cells sit in the counted table.
  const counted = reports.filter((r) => !r.quarantined && !r.quiet && r.resyncs === 0)
  const resyncContinued = reports.filter((r) => !r.quarantined && !r.quiet && r.resyncs > 0)
  const quarantined = reports.filter((r) => r.quarantined)
  const quiet = reports.filter((r) => !r.quarantined && r.quiet)
  const row = (r: CellReport) =>
    `${r.cell} | ${r.seed} | ${r.level} | ${r.msec} | ${r.rows} | ${r.shots} | ${r.hits} | ${r.hitGroups.join('/') || '-'} | ${r.resyncs} | ${r.firstDivergence} | ${r.classesCovered.join(', ') || '-'}${r.tags.length ? ` | tags: ${r.tags.join(', ')}` : ''}`
  const section = (name: string, rs: CellReport[]) =>
    rs.length ? `\n${name}:\n${rs.map(row).join('\n')}` : ''
  return `${STAGE1_TABLE_HEADER}\n${counted.map(row).join('\n')}${section('resync-continued (never a pass, diagnostic only)', resyncContinued)}${section('quarantined', quarantined)}${section('quiet', quiet)}`
}
