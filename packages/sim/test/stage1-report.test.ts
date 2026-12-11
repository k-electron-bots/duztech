import { describe, expect, it } from 'vitest'
import { FL_DUCKING } from './support/divergence'
import {
  cellReport,
  classesCovered,
  countPunchDuckJumpArmor,
  formatStage1Table,
  STAGE1_TABLE_HEADER,
} from './support/stage1-report'

// Piece C of the Stage 1 build (spec sections 5, 6, 9D; judge 12-08): the cell runner/report. Stage 1 rig
// captures are not committed - path 2 generates them - so this test runs the report against the committed
// scripted-duel cell f10-s0-r1 as a stand-in with the same shape (out.csv files + events.txt + replay).
describe('stage1 report (spec sections 5, 6, 9D)', () => {
  const report = cellReport(
    'p1-glock-v2-f10-s0-r1 (stand-in)',
    0,
    0,
    10,
    'duel/p1-glock-v2/',
    'f10-s0-r1',
  )

  it('per-cell table row carries the section-6 columns from the real capture', () => {
    expect(report.rows).toBe(2684)
    expect(report.shots).toBe(60) // DUZFB lines in the committed events
    expect(report.hits).toBe(22) // DUZDMG lines
    expect(report.resyncs).toBe(0)
    expect(report.quarantined).toBe(false)
    expect(report.firstDivergence).toBe('none')
    expect(report.tags).toEqual([])
    expect(report.resyncLines).toEqual([])
  })

  it('quiet bar (9D): this cell is NOT quiet (22 hits >= 10, 3 hit groups >= 3)', () => {
    expect(report.hitGroups).toEqual([2, 4, 6]) // MEASURED: the DUZDMG hitgroup= values
    expect(report.quiet).toBe(false)
  })

  it('coverage classes are counted from the events and out.csv; not-built channels never appear', () => {
    // MEASURED on this stand-in: fire cycle and hit groups from the events; duck (FL_DUCKING rows
    // present) and jump (row 1645, vz 260) from out.csv. Its punch columns are all 0.0000 (the committed
    // capture does not record punch), so no punch class here; no armor change, no head/gut hit.
    expect(report.classesCovered).toEqual(['fire cycle', 'hit groups', 'duck', 'jump'])
    for (const notBuilt of ['engagement order', 'weapon switch', 'reload', 'm4a1 auto-fire']) {
      expect(report.classesCovered).not.toContain(notBuilt)
    }
  })

  it('duck class uses FL_DUCKING (16384), not bit 6: a synthetic row with flags 16384 counts (judge #959 bug 1)', () => {
    const csv = {
      header: ['punchx', 'punchy', 'flags', 'vz', 'armor'],
      rows: [[0, 0, FL_DUCKING, 0, 0]],
    }
    expect(FL_DUCKING).toBe(16384) // pinned: divergence.ts FLAGS_MASK comment names the bits
    expect(countPunchDuckJumpArmor(csv)).toContain('duck')
    expect(countPunchDuckJumpArmor(csv)).not.toContain('jump')
    // A godmode bit (64) alone is NOT a duck.
    expect(countPunchDuckJumpArmor({ ...csv, rows: [[0, 0, 64, 0, 0]] })).not.toContain('duck')
  })

  it('classesCovered is stateless: calling it twice on the same text gives the same result (judge #959 bug 2)', () => {
    const ev = 'DUZFB t=1.0 x=1\nDUZDMG t=1.0 hitgroup=4\n'
    const first = classesCovered(ev)
    const second = classesCovered(ev)
    expect(second).toEqual(first)
    expect(second).toContain('fire cycle')
    expect(second).toContain('hit groups')
  })

  it('the table header names the not-built channels; quiet cells are listed separately', () => {
    expect(STAGE1_TABLE_HEADER).toContain(
      'not built: engagement order, weapon switch, reload, m4a1 auto-fire',
    )
    const quietReport = { ...report, quiet: true, cell: 'quiet-cell' }
    const table = formatStage1Table([report, quietReport])
    expect(table.startsWith(STAGE1_TABLE_HEADER)).toBe(true)
    expect(table).toContain('\nquiet:')
    expect(table).toContain('quiet-cell')
    expect(table).toContain('p1-glock-v2-f10-s0-r1 (stand-in)')
  })
})
