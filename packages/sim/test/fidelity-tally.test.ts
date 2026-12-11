import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

// The tally at the top of docs/fidelity-coverage.md is GENERATED from the `| 1.N |` rows by this test
// (one bucket per row, from the Status cell, first rule that matches). It fails when the doc drifts.
// After editing a row: UPDATE_TALLY=1 pnpm --filter @duztech/sim exec vitest run test/fidelity-tally.test.ts

const DOC = resolve(dirname(fileURLToPath(import.meta.url)), '../../../docs/fidelity-coverage.md')
const START = '<!-- tally:start -->'
const END = '<!-- tally:end -->'

export const BUCKETS = [
  ['product', 'PRODUCT CALL (owner decision)'],
  ['oos', 'OOS or DNP'],
  ['superseded', 'superseded or N/A'],
  ['gap', 'GAP'],
  ['open', 'OPEN, ticketed or deviation/divergence recorded'],
  ['accepted', 'accepted-as-unknown'],
  ['partVerified', 'part-verified'],
  ['ported', 'REPLICA PORTED (independent verification pending or reviewed)'],
  ['sourceRead', '[R]/[E]/[U] source-read, enumerated or unknown, not rig-verified'],
  ['tested', 'TESTED tier 2 (executable pins, not VERIFIED)'],
  ['dataIdentity', 'VERIFIED (data-identity, static data vs reference artifact)'],
  ['verified', 'VERIFIED (incl. constants-verified and rig-verified)'],
  ['checked', 'CHECKED (map data or review)'],
] as const
type Bucket = (typeof BUCKETS)[number][0]

/** First matching rule wins; the order is the policy. */
export function classify(status: string): Bucket | null {
  const s = status.trim()
  if (/PRODUCT CALL/.test(s)) return 'product'
  if (/^(DNP|OOS)\b/.test(s)) return 'oos'
  if (/^SUPERSEDED|^N\/A/.test(s)) return 'superseded'
  if (/^GAP\b/.test(s)) return 'gap'
  if (/^(OPEN|TICKETED|DEVIATION|REPLICA DIVERGENCE)/.test(s)) return 'open'
  if (/part VERIFIED/i.test(s)) return 'partVerified'
  if (/accept(ed)?[- ]as[- ]unknown(?! candidate)/i.test(s)) return 'accepted'
  if (/\bPORTED\b|replica ported/i.test(s)) return 'ported'
  if (/^\[/.test(s)) return 'sourceRead'
  if (/^TESTED/.test(s)) return 'tested'
  if (/^VERIFIED \(data-identity\)/.test(s)) return 'dataIdentity'
  if (/VERIFIED/.test(s)) return 'verified'
  if (/\[[REU]\]/.test(s)) return 'sourceRead'
  if (/^CHECKED/.test(s)) return 'checked'
  return null
}

export function parseRows(md: string): { id: string; status: string }[] {
  const rows: { id: string; status: string }[] = []
  let statusCol = 2
  let hdrLen = 4
  for (const line of md.split('\n')) {
    if (line.startsWith('| # |')) {
      const h = line
        .split('|')
        .slice(1, -1)
        .map((x) => x.trim())
      statusCol = h.indexOf('Status')
      hdrLen = h.length
      continue
    }
    const m = /^\| (1\.\d+[a-z]?) \|/.exec(line)
    if (!m) continue
    const cells = line
      .split('|')
      .slice(1, -1)
      .map((x) => x.trim())
    // Rows are not uniform: some Group-table rows omit the Group cell, some 4-column rows add one. The status
    // cell is the first of the expected column, the next, or the previous one that reads as a status.
    const shift = cells.length === hdrLen - 1 ? -1 : cells.length === hdrLen + 1 ? 1 : 0
    const cands = [statusCol + shift, statusCol, statusCol + 1, statusCol - 1]
    const col = cands.find((c) => classify(cells[c] ?? '')) ?? statusCol
    rows.push({ id: m[1] as string, status: cells[col] ?? '' })
  }
  return rows
}

export function buildTally(md: string): string {
  const rows = parseRows(md)
  const counts = new Map<Bucket, string[]>()
  const unclassified: string[] = []
  for (const r of rows) {
    const b = classify(r.status)
    if (!b) unclassified.push(r.id)
    else counts.set(b, [...(counts.get(b) ?? []), r.id])
  }
  const lines = [
    '> **Tally (generated, do not hand-edit; one bucket per row from the Status cell).** ' +
      `${rows.length} rows \`| 1.N |\`: ` +
      BUCKETS.map(([k, label]) => `${label} ${counts.get(k)?.length ?? 0}`).join(' | ') +
      `${unclassified.length ? ` | UNCLASSIFIED ${unclassified.join(', ')}` : ''}.`,
    '> Regenerate: `UPDATE_TALLY=1 pnpm --filter @duztech/sim exec vitest run test/fidelity-tally.test.ts`.',
    '> Rule order (first match wins): PRODUCT CALL, OOS/DNP, superseded/N/A, GAP, OPEN/ticketed/deviation, part VERIFIED, accepted-as-unknown, PORTED, status starting with [R]/[E]/[U], TESTED, VERIFIED (data-identity), VERIFIED, [R]/[E]/[U] anywhere, CHECKED.',
    '> Stale-tally pitfall (judge-recorded 2026-12-10): a branch based on pre-#992 main shows a stale-tally failure - checked-in OPEN 135 / VERIFIED 49 vs computed OPEN 136 / VERIFIED 48. Resolve by rebasing onto post-#992 main and regenerating; do not hand-patch counts.',
  ]
  return lines.join('\n')
}

describe('fidelity-coverage.md tally', () => {
  const md = readFileSync(DOC, 'utf8')

  it('every row has a unique id and a recognized status', () => {
    const rows = parseRows(md)
    const ids = rows.map((r) => r.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(rows.filter((r) => !classify(r.status)).map((r) => r.id)).toEqual([])
  })

  it('no row has more cells than its table header (a literal "|" in the notes splits the row and misbuckets it)', () => {
    let hdrLen = 4
    const over: string[] = []
    for (const line of md.split('\n')) {
      if (line.startsWith('| # |')) {
        hdrLen = line.split('|').slice(1, -1).length
        continue
      }
      const m = /^\| (1\.\d+[a-z]?) \|/.exec(line)
      if (!m) continue
      const cells = line.split('|').slice(1, -1)
      // Trailing empty cells are harmless; a non-empty cell past the header means a stray pipe.
      while (cells.length > hdrLen && !(cells[cells.length - 1] ?? '').trim()) cells.pop()
      if (cells.length > hdrLen) over.push(`${m[1]} (${cells.length} cells, header ${hdrLen})`)
    }
    expect(over).toEqual([])
  })

  it('the tally block equals the one derived from the rows', () => {
    const want = `${START}\n${buildTally(md)}\n${END}`
    if (process.env.UPDATE_TALLY) {
      const i = md.indexOf(START)
      const j = md.indexOf(END)
      if (i < 0 || j < 0) throw new Error('tally markers missing')
      writeFileSync(DOC, md.slice(0, i) + want + md.slice(j + END.length))
      return
    }
    const i = md.indexOf(START)
    const j = md.indexOf(END)
    expect(i).toBeGreaterThan(-1)
    expect(md.slice(i, j + END.length)).toBe(want)
  })

  it('classifies the representative status wordings', () => {
    expect(classify('VERIFIED (rig)')).toBe('verified')
    expect(classify('CONSTANTS VERIFIED (rig), replica ported (#93)')).toBe('ported')
    expect(classify('part VERIFIED (rig), rest ACCEPTED AS UNKNOWN')).toBe('partVerified')
    expect(classify('[U] ACCEPTED AS UNKNOWN (ruling)')).toBe('accepted')
    expect(classify('[R], accept-as-unknown candidate')).toBe('sourceRead')
    expect(classify('PRODUCT CALL (Karim), REPLICA PORTED')).toBe('product')
    expect(classify('REPLICA DIVERGENCE RECORDED (not fixed)')).toBe('open')
    expect(classify('REPLICA PORTED, DIVERGENCE RECORDED')).toBe('ported')
    expect(classify('OOS / DNP confirmed')).toBe('oos')
    expect(classify('TESTED (tier 2), audit')).toBe('tested')
    expect(classify('VERIFIED (data-identity), spawn coordinates only')).toBe('dataIdentity')
    expect(classify('something new')).toBeNull()
  })
})
