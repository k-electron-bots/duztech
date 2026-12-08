import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { flinchHoldTicks } from '../src/game'

// The flinch hold against the rig's per-tick sequence log (DUZVF, PR #827 / #818 oracle cells, MEASURED): runs of consecutive victim ticks in a
// flinch sequence (not 19) before it is back to seq 19. The law is INFERRED (not source): frame 0 at the hit tick and the next, then
// +min(255, 255*30*dt) per tick, idle the tick after 255. Rig run lengths: 6 commands at 10 ms, 3 at 40 ms, 3 at 50 ms.
// The 50 ms prediction (3 commands) was derived from the rule before v50-s0 was read as a log, but the commit of the prediction note failed
// and v50-s0 had been opened first: treat the 50 ms row as a check, not a clean a priori.
const F = (name: string) =>
  readFileSync(new URL(`./fixtures/oracle/duel/flinch-pose/${name}`, import.meta.url), 'utf8')
function runs(text: string): number[] {
  const out: number[] = []
  let n = 0
  for (const l of text.split('\n')) {
    const m = /^DUZVF .* seq=(\d+)/.exec(l)
    if (!m) continue
    if (m[1] !== '19') n++
    else if (n) {
      out.push(n)
      n = 0
    }
  }
  return out
}
const cmds = (ms: number) => (flinchHoldTicks(ms) - 1) / Math.max(1, Math.round(ms / 10)) + 1
describe('flinch hold vs the rig DUZVF runs', () => {
  for (const [file, ms] of [
    ['v40-s1.events-raw.txt', 40],
    ['v50-s0.events-raw.txt', 50],
    ['fl-s1-a0.events-raw.txt', 10],
  ] as const)
    it(`${file}: every flinch run is ${cmds(ms)} commands`, () => {
      const r = runs(F(file))
      expect(r.length).toBeGreaterThan(2)
      // A later hit during the run does not restart it, so every run has the model length
      expect(new Set(r)).toEqual(new Set([cmds(ms)]))
    })
})
