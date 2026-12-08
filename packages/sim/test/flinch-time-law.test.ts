import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { flinchFrame, flinchHoldTicks } from '../src/game'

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

// Frame progression through re-hits: in the fl-* cells the later burst shots (+10, +20 ms) land on the running sequence and the rig frames keep
// going 0, 0, 76.8, 153.6, ... (no restart: a same-sequence SetAnimation does not reset the frame, player.cpp:3170). The model frame is
// flinchFrame(command index since the FIRST hit of the run); a re-arming model restarts the index at every hit and must fail.
describe('flinch frames keep running through same-sequence re-hits (10 ms, fl-* cells)', () => {
  const cells = ['s1-a0', 's1-a100', 's0-a0', 's0-a100', 's12345-a0', 's12345-a100']
  function check(rearm: boolean): { runs: number; rehit: number; bad: string[] } {
    let runs = 0
    let rehit = 0
    const bad: string[] = []
    for (const c of cells) {
      const lines = F(`fl-${c}.events-raw.txt`).split('\n')
      const hits = new Set<string>()
      for (const l of lines) {
        const m = /^DUZHITF t=(\S+) .* hg=([12]) /.exec(l)
        if (m) hits.add(Number(m[1]).toFixed(2))
      }
      let start = -1
      let idx = 0
      for (const l of lines) {
        const m = /^DUZVF .* grid=(\S+) seq=(\d+) frame=(\S+)/.exec(l)
        if (!m) continue
        const t = Number(m[1])
        if (m[2] === '19') {
          start = -1
          continue
        }
        if (start < 0) {
          start = t
          idx = 0
          runs++
        } else idx++
        if (rearm && hits.has(t.toFixed(2)) && idx > 0)
          idx = 0 // the mutant restarts at each later hit
        else if (hits.has(t.toFixed(2)) && idx > 0) rehit++
        const model = flinchFrame(idx, 10)
        if (Math.abs(model - Number(m[3])) > 1.5) bad.push(`${c} t=${t} model ${model} rig ${m[3]}`)
      }
    }
    return { runs, rehit, bad }
  }
  it('the no-restart model matches every rig frame within 1.5 and covers re-hits', () => {
    const r = check(false)
    expect(r.runs).toBeGreaterThan(10)
    expect(r.rehit).toBeGreaterThan(5)
    expect(r.bad).toEqual([])
  })
  it('mutant: restarting the frame at each re-hit fails', () => {
    expect(check(true).bad.length).toBeGreaterThan(5)
  })
})
