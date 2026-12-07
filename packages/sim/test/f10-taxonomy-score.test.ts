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
})
