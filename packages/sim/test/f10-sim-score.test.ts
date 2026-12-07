import { writeFileSync } from 'node:fs'
import { describe, it } from 'vitest'
import { noticeLive } from '../src/botnoticable'
import { cadenceReset } from './support/cadence-seam'
import { scoreRuns } from './support/f10-taxonomy'
import { type SimCounters, simRun } from './support/fire-cause-sim-frames'

// MEASURED, test-only, no tuning. Run: F10=1 OUT=<file> npx vitest run test/f10-sim-score.test.ts (about 50 s, one process).
// Default profile, 12 bots, seeds 1-20, ticks 3000-15000, live notice and real cadence set explicitly. Output at the head it was taken on:
// fixtures/measured/f10-sim-score-4c49075.json. Result against the a-priori bar (F10off share 8.0-12.0%, stock renormalised 10.0%): FAIL, sim 3.2%.
describe.skipIf(!process.env.F10)('sim f10 score', () => {
  it('scores', () => {
    noticeLive()
    cadenceReset()
    const logs = []
    const counters: SimCounters[] = []
    for (let seed = 1; seed <= 20; seed++) {
      const c: SimCounters = {
        evaluations: 0,
        gateMismatch: 0,
        scopeWaitAsF2: 0,
        noSpot: 0,
        frames: 0,
      }
      logs.push(simRun(seed, 3000, 15000, c))
      counters.push(c)
    }
    const res = scoreRuns(logs)
    writeFileSync(process.env.OUT ?? '/tmp/f10sim.json', JSON.stringify({ counters, res }))
  })
})
