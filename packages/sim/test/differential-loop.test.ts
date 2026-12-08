import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { diffRuns, type Row, runAll, table } from './support/diffloop'
import { textLine } from './support/divergence'

// Differential loop (sim vs the stored rig captures). Two modes:
//  - DUZ_DIFF_LOOP=1: print the divergence table and the diff against the last run (stored in .diff-loop/last.json, not committed).
//    Run it with scripts/diff-loop.sh. DUZ_DIFF_ONLY=<regex> limits the scenarios. Porting PRs paste the before/after output.
//  - default (CI): the movement scenarios that must be exact at 40 and 50 ms are asserted exact, and every stored scenario must run
//    with its pinned conditions holding. A real divergence is a report, not a CI failure, until its failing-first test exists.
const LOOP = process.env.DUZ_DIFF_LOOP === '1'
const STORE = new URL('../.diff-loop/last.json', import.meta.url)

describe('differential loop', () => {
  if (LOOP) {
    it('prints the divergence table and the diff against the last run', () => {
      const only = process.env.DUZ_DIFF_ONLY ? new RegExp(process.env.DUZ_DIFF_ONLY) : undefined
      const { rows, reports } = runAll(only)
      let prev: Row[] = []
      try {
        prev = JSON.parse(readFileSync(STORE, 'utf8')) as Row[]
      } catch {}
      const lines = [
        '',
        table(rows),
        '',
        ...reports.map(textLine),
        '',
        'DIFF vs last run:',
        ...diffRuns(
          only ? prev.filter((r) => only.test(r.scenario.replace(/ ent\d$/, ''))) : prev,
          rows,
        ).map((l) => `  ${l}`),
        '',
      ]
      process.stdout.write(lines.join('\n'))
      mkdirSync(new URL('../.diff-loop/', import.meta.url), { recursive: true })
      // A filtered run updates only its own scenarios in the stored last run.
      const keep = only ? prev.filter((r) => !rows.some((c) => c.scenario === r.scenario)) : []
      writeFileSync(STORE, JSON.stringify([...keep, ...rows], null, 1))
      expect(rows.length).toBeGreaterThan(0)
    })
    return
  }
  const { rows } = runAll(/^(accel|decel|airstrafe)-(40|50)$|f10-s0/)
  it.each(rows.map((r) => [r.scenario, r] as const))(
    '%s: sim equals the rig at every row (tool and harness validation)',
    (_n, r) => {
      expect(r.status).toBe('NO_DIVERGENCE')
    },
  )
  it('every stored duel capture runs with its pinned conditions holding', () => {
    const { rows: all } = runAll(/f10|f40|m4|m5/)
    expect(all.length).toBeGreaterThan(0)
    for (const r of all) expect(r.status).not.toBe('CONDITION_MISMATCH')
  })
})
