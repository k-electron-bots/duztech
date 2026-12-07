import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { parseLog, scoreRuns } from './support/f10-taxonomy'

// Cross-check: the TS port of path 2's f10_taxonomy.py against its committed output on the stock slice (bot 5, t 200-220, T0=200 T1=220).
// The ONE copy of the stock slice and expected output ships with the stock-rerun fixtures (#721).
const dir = new URL('./fixtures/oracle/stock-rerun/slice/', import.meta.url)
describe('f10 taxonomy scorer port', () => {
  it('matches the reference analyzer on the stock slice', () => {
    const text = gunzipSync(readFileSync(new URL('r1-bot5-t200-220.log.gz', dir))).toString('utf8')
    const got = scoreRuns([parseLog(text.split('\n'), 200, 220)])
    const exp = JSON.parse(
      readFileSync(new URL('expected-f10_taxonomy-T0_200-T1_220.json', dir), 'utf8'),
    )
    expect(got.noON_F10off_frames_by_run).toEqual(exp.noON_F10off_frames_by_run)
    expect(got.noON_carried_to_parent_class_by_run).toEqual(exp.noON_carried_to_parent_class_by_run)
    const strip = (o: unknown): unknown => JSON.parse(JSON.stringify(o))
    const g = strip(got.pooled) as Record<string, unknown>
    const e = exp.pooled as Record<string, unknown>
    // exact structure and values (the python rounds to 1 or 2 places, the port uses the same rounding)
    expect(g).toEqual(e)
    expect(strip(got.runs[0])).toEqual(exp.run1)
  })

  // Full check: all eight committed stock logs (window t 30..150) must reproduce the committed f10-taxonomy-r1-r8.json from #744 exactly: pooled, per run, noON maps.
  it('matches the committed stock output on r1-r8 exactly (pooled and per run)', () => {
    const stock = new URL('./fixtures/oracle/stock-rerun/', import.meta.url)
    const logs = [1, 2, 3, 4, 5, 6, 7, 8].map((r) =>
      parseLog(
        gunzipSync(readFileSync(new URL(`r${r}.duze-duzon.txt.gz`, stock)))
          .toString('utf8')
          .split('\n'),
        30,
        150,
      ),
    )
    const got = JSON.parse(JSON.stringify(scoreRuns(logs)))
    const exp = JSON.parse(readFileSync(new URL('f10-taxonomy-r1-r8.json', stock), 'utf8'))
    expect(got.noON_F10off_frames_by_run).toEqual(exp.noON_F10off_frames_by_run)
    expect(got.noON_carried_to_parent_class_by_run).toEqual(exp.noON_carried_to_parent_class_by_run)
    expect(got.pooled).toEqual(exp.pooled)
    for (let r = 1; r <= 8; r++) expect(got.runs[r - 1], `run ${r}`).toEqual(exp[`run${r}`])
  })

  // Mutation proof for the full check: drop every DUZON row of run 1 (log-order join loses its onTarget site) and the pooled result must move.
  it('mutant: a log without its DUZON rows no longer reproduces the committed output', () => {
    const stock = new URL('./fixtures/oracle/stock-rerun/', import.meta.url)
    const lines = gunzipSync(readFileSync(new URL('r1.duze-duzon.txt.gz', stock)))
      .toString('utf8')
      .split('\n')
    const exp = JSON.parse(readFileSync(new URL('f10-taxonomy-r1-r8.json', stock), 'utf8'))
    const got = JSON.parse(
      JSON.stringify(
        scoreRuns([
          parseLog(
            lines.filter((l) => !l.startsWith('DUZON ')),
            30,
            150,
          ),
        ]),
      ),
    )
    expect(got.runs[0]).not.toEqual(exp.run1)
  })
})
