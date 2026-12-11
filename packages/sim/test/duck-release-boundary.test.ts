import { describe, expect, it } from 'vitest'
import { parseIn } from './support/duel'
import { duelEnv, replayCell } from './support/diffloop'
import { firstOutOfBar } from './support/resync'
import { streamCsv, streamPairRows } from './support/streams'

/**
 * Duck-release timer-boundary ordering (row 1.359, judge 12-10). A duck held exactly 40-41 ticks and
 * released on or one-before the finish boundary pops +17.96 oz in the oracle: PM_Duck's finish check
 * (pm_shared.cpp:2164) sits inside the IN_DUCK-held branch, so a release tick takes the else branch
 * (PM_UnDuck, :2212) and never finishes - the undock is always unfinished (+18, feet to -10.0087,
 * vz=-8 freefall). The pre-fix sim finished first (lift 0, no pop). These four cells must stay clean
 * over the whole match with no resync injection (resync=undefined; the seam injects rig state and
 * would mask a regression).
 */
const CELLS = [
  { seed: 3, level: 3, fd: 951, ent: 2 },
  { seed: 3, level: 4, fd: 1813, ent: 2 },
  { seed: 7, level: 3, fd: 1361, ent: 2 },
  { seed: 5, level: 3, fd: 672, ent: 1 },
] as const

describe('duck-release timer-boundary ordering (1.359)', () => {
  for (const c of CELLS) {
    it(
      `s${c.seed}-l${c.level} (fd ${c.fd}:oz, ent${c.ent}) pops like the oracle and stays clean over the whole match`,
      { timeout: 300000 },
      () => {
        const spec = { scenario: 'p1-glock-v2' as const, seed: c.seed, level: c.level, msec: 10 }
        const base = `p1-glock-v2-s${c.seed}-l${c.level}-m10-r1`
        const { a, b } = streamPairRows(spec)
        const cell = replayCell(
          's1t',
          'duel/stage1-capture/',
          base,
          10,
          duelEnv(),
          parseIn(streamCsv({ ...spec, client: 'b' }, b)),
          undefined,
          parseIn(streamCsv({ ...spec, client: 'a' }, a)),
        )
        // Mechanism pin: the rig pops +17.96 oz at the fd row; the sim must match to print precision
        // (rig csv prints 4 decimals), with the same vz=-8 freefall start.
        const entIdx = (c.ent - 1) as 0 | 1
        const rig = cell.rig[entIdx]
        const sim = cell.sim.out[entIdx] as { header: string[]; rows: number[][] }
        const ozR = rig.header.indexOf('oz')
        const vzR = rig.header.indexOf('vz')
        const ozS = sim.header.indexOf('oz')
        const vzS = sim.header.indexOf('vz')
        const pop = (rig.rows[c.fd][ozR] as number) - (rig.rows[c.fd - 1][ozR] as number)
        expect(pop).toBeGreaterThan(17.9) // the oracle's +17.96 unfinished-undock pop is present
        for (let k = c.fd; k <= c.fd + 3; k++) {
          expect(Math.abs((sim.rows[k][ozS] as number) - (rig.rows[k][ozR] as number))).toBeLessThan(1e-4)
          expect(Math.abs((sim.rows[k][vzS] as number) - (rig.rows[k][vzR] as number))).toBeLessThan(1e-4)
        }
        // Whole-match scan, both players, every injectable channel: nothing out of bar.
        for (const i of [0, 1] as const) {
          const r = cell.rig[i]
          const s = cell.sim.out[i] as { header: string[]; rows: number[][] }
          const n = Math.min(r.rows.length, s.rows.length)
          for (let k = 1; k < n; k++) {
            const d = firstOutOfBar(r.header, s.header, r.rows[k] as number[], s.rows[k] as number[])
            expect(d, `ent${i + 1} row ${k}: ${d?.col} sim=${d?.sim} rig=${d?.rig}`).toBeNull()
          }
        }
      },
    )
  }
})
