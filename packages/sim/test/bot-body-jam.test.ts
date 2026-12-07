import { describe, expect, it } from 'vitest'
import { botThink } from '../src/bot'
import { botHear } from '../src/botsense'
import { Game } from '../src/game'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'

// Rows 1.133/1.134 follow-up (spec 006 slice 3): bots body-block each other now. Measure how often
// a bot that is pushing forward makes no progress for 2 s with another living player touching
// range, over simulated 6v6 play. Bots are owned elsewhere: this only measures, no bot change.
function jams(seed: number, minutes: number) {
  const g = new Game(loadArena(), seed)
  g.awaitingStart = false
  const rng = new Rng(seed)
  for (let i = 0; i < 6; i++) {
    g.addPlayer(i + 1, `t${i}`, 'T', true)
    g.addPlayer(i + 101, `ct${i}`, 'CT', true)
  }
  const last = new Map<number, { x: number; y: number; t: number }>()
  let jamEvents = 0
  let standEvents = 0
  let botSeconds = 0
  const total = minutes * 3600
  for (let t = 0; t < total; t++) {
    for (const p of g.players.values()) botThink(g, p, rng, 0.6)
    // As the room runs a tick: bots think, the game steps, then the bots hear that step's events (same rng).
    botHear(g, g.step(), rng)
    if (t % 200 !== 0) continue // every 2 s of 100 Hz sim ticks
    for (const p of g.players.values()) {
      if (!p.alive) continue
      botSeconds += 2
      const prev = last.get(p.id)
      last.set(p.id, { x: p.move.pos[0], y: p.move.pos[1], t })
      if (!prev) continue
      const moved = Math.hypot(p.move.pos[0] - prev.x, p.move.pos[1] - prev.y)
      if (moved >= 4) continue
      let nearMate = false
      let nearAny = false
      for (const o of g.players.values()) {
        if (o.id === p.id || !o.alive) continue
        const d = Math.hypot(o.move.pos[0] - p.move.pos[0], o.move.pos[1] - p.move.pos[1])
        if (d < 40 && Math.abs(o.move.pos[2] - p.move.pos[2]) < 72) {
          nearAny = true
          if (o.team === p.team) nearMate = true
          break
        }
      }
      // The original metric: only windows where the bot still pushes forward.
      if (p.input.cmd.forward > 0 && nearAny) jamEvents++
      // The forward-agnostic standstill metric: a bot frozen next to a teammate counts whether or not the
      // unstick has already zeroed its push, so a fix cannot hide stuck time behind forward 0.
      if (nearMate) standEvents++
    }
  }
  return { jamEvents, standEvents, botSeconds }
}

describe('bots body-blocking each other', () => {
  // Measured 12-04 with solid players, 3 simulated minutes of 6v6, jam windows per 2 s window, on main before the unstick:
  // seed 7: 139 of 498 (28%), seed 11: 38 of 466, seed 5: 29 of 496, seed 1: 28 of 500. With the source stuck monitor and
  // wiggle alone (botstuck.ts [R]) seed 1 got worse (84 of 512). With the wiggle and the body-block sidestep (botjam.ts [U]),
  // 12 seeds (1 to 11 and 13): worst seed 3 with 8 of 521 (1.5%), 27 windows in all. The ceiling is 2x the worst share, so a
  // regression shows. The old 16% ceiling is gone.
  // The B4c aim spot (row 1.200) ended the old +56 aim's incidental headshots, fights ran longer, and engaged
  // teammates piling toward one distant enemy knotted for whole fights (worst 0.178 on seed 13 over 12 seeds).
  // Cause: the sidestep kept cmd.forward, so a stepping bot ground hulls along its pile-mate. Fixed two ways
  // (botjam.ts, bot.ts, both [U]): the sidestep steps purely sideways, and an engaged bot pushing the range band
  // holds while a teammate at its shoulder is nearer the enemy. Re-measured 12 seeds (1 to 11 and 13): 0 to 0.018,
  // worst seed 8. The 0.03 ceiling stands with slack.
  // POOLED STATISTIC (replaces the 12-seed per-seed ceilings). Form fixed before measuring, numbers
  // derived from main's own 60-seed distribution (seeds 1 to 60, 3 sim minutes each, post-B main 8a8f940:
  // jam mean 0.0049, median 0.0038, p90 0.0101, max 0.0515; stand mean 0.0161, p90 0.0304, max 0.1119;
  // one seed over the old 0.03 / 0.07 ceilings). Why: the per-seed ceiling is fragile. Main itself breaches
  // both old ceilings on seed 35 (0.0515 / 0.1119), and any one-frame timing change reshuffles WHICH seeds
  // breach without moving the distribution (pre-B and post-B main are identical on all 60 seeds, so B did not
  // move it; landing-stack and the cadence branch each breach on different seeds with indistinguishable
  // distributions, Mann-Whitney z < 2). The guards below keep what the old ceilings were for (the 0.178-class
  // knot) and stop pinning which seed breaches:
  // CURRENT VALUES are the POOLED constants in the code below (maxJam 0.06, maxStand 0.15, meanJam 0.012, meanStand 0.03, tail 6); the 0.10 / 0.20 / 10
  // figures in this history were the original pins and are stale text, not the guard.
  //   1. catastrophic: no seed at or above jam 0.10 or stand 0.20 (a knot-class regression; 0.20 is 1.79x
  //      main's own max stand 0.1119, the anti-pile-disabled fault class measures 0.305);
  //   2. bulk: mean jam <= 0.012 and mean stand <= 0.030 (main 0.0049 / 0.0161, headroom about 2x);
  //   3. tail: at most 10 of 60 seeds at or above the old 0.03 jam or 0.07 stand ceiling (main has 5, see RE-BASELINE).
  //      Why 5: with main at about 1 of 60 over the line, a binomial false-red rate on a same-distribution
  //      branch is about 1.8% at tail=3 versus about 0.05% at tail=5. That was the reason for the original 5, chosen
  //      from main's rate, not from any branch under test.
  // RE-BASELINE 12-05 (judge ruling, a one-time reset for a named intended physics change, not a precedent).
  // Old baseline, 8a8f940: jam mean 0.0049, stand mean 0.0161, 1 of 60 seeds over the ceilings (seed 35).
  // Cause: a295a66 regenerated the nav graph under the corrected edge-friction probe (d7880c5, session oracle
  // bug B). d7880c5 alone measures 0.0035 / 0.0118 / 0 tail (old graph); a295a66 measures 0.0077 / 0.0226 / 4;
  // main at the time of this reset measures 0.0080 / 0.0209 / 5 (seeds 17, 28, 37, 42, 54; seeds 28 and 37
  // recur across commits). New baseline: jam mean 0.0080, stand mean 0.0209, 5 of 60 over the line.
  // Judge ruling 12-05: measured baseline rate 9/120 = 0.075 (the same 60 seeds measured at two commits, a295a66 with 4
  // and main with 5 over the line, pooled as the baseline dataset; NOT 120 independent seeds); the single run on
  // main alone is 5/60 = 0.0833; the two are consistent under sampling noise. Tail limit pinned at 10 against the
  // HIGHER observed rate (0.0833) so it stays under the ~1/60 design budget across the measurement uncertainty
  // (1.00% at 0.0833, 0.47% at 0.075; limit 9 would be 2.58% / 1.33%). Means bars 0.012 / 0.030 unmoved; re-baseline
  // event, cause a295a66 graph regen under corrected lip friction d7880c5.
  // Follow-up (not blocking): seeds 28 and 37 are a reproducible lane artifact; done when no seed is persistently
  // over its per-seed ceiling across a repeated 60-seed run, fixing the graph generator if the piles come from lane costs.
  // RE-MEASURE 12-05 (#400 calibrated hitboxes, judge-approved; hitboxes are trace targets and #400 touches no hull or
  // motion code, so this is fight-timing reshuffle, not a physics change). 60 seeds, 3 sim minutes: jam mean 0.0061,
  // stand mean 0.0180, 1 of 60 over the tail line (seed 12). On the 59-seed pool without seed 12: jam mean 0.0042, stand
  // mean 0.0150, max jam 0.0230, max stand 0.0669, tail 0 of 59. Distribution is at or better than the 12-05 baseline
  // (0.0080 / 0.0209 / 5 of 60), so the means (0.012 / 0.030), the catastrophic lines (0.10 / 0.20) and the tail limit
  // (10, pinned against the baseline rate 5/60, not against this better run) are UNMOVED: no guard is loosened.
  // Seed 12 (judge ruling 12-05) was quarantined here for a teammate overlap pile (bots 2 and 4 frozen from 18 s). The
  // fix lands in bot.ts (the lower id jumps out of the overlap, botpile-tiebreak.test.ts) and seed 12 is back in the pool.
  // IsNoticable port (row 1.196 [R], #518), seam off. A-PRIORI DIRECTION (stated before measuring): a bot must now also notice a
  // visible enemy (one roll per 10 ticks), so bots stand and wait beside a mate with a visible-but-unnoticed enemy more, and
  // fights have fewer kills. Direction: stand up, kills down, jam about flat. Measured, wired guard (botHear, shared rng, 60 seeds),
  // main -> branch: meanJam .0053 -> .0078, meanStand .0153 -> .0271, maxJam .0270 -> .0370, maxStand .0645 -> .0799, tail 0 -> 2.
  // Fight kills over 30 seeds 141 -> 120 (mean 4.7 -> 4.0). Stand windows 387 -> 776; independent review classed 511 (66%) as a
  // bot waiting beside a mate with a visible-but-unnoticed enemy, 57 as noticed or engaged, 208 as no enemy visible (115 before).
  // The +93 in the no-visible class (seeds 38, 41, 48, 47, 17) is not proven to be non-nav; follow-up: classify seeds 38 and 48
  // by nav state. The pins (meanStand .03, tail 10) are unmoved: the shift is the expected direction and stays inside them.
  // SEED-12 FIX WITH/WITHOUT COMPARISON (judge 12-05 open question, run 12-05 on the per-bone stack): 60 seeds
  // x 3 sim minutes each way. WITH the tiebreak: mean jam 0.0069, stand 0.0232, tail seeds 26/41, max jam
  // 0.0300, max stand 0.0837. WITHOUT: mean jam 0.0078, stand 0.0247, tail seeds 6/26/41, max jam 0.0418,
  // max stand 0.0837. Mann-Whitney z: jam -0.44, stand -0.40 (|z| < 2, indistinguishable). The deltas
  // concentrate in the overlap-escape seeds (6: -0.0356/-0.0534, 16: -0.0201/-0.0361); most seeds are
  // byte-identical and seed 12 measures the same both ways (0.0175/0.0506 - under per-bone geometry its
  // pile never forms, so the tiebreak never fires there). Conclusion: only overlap escapes change.
  // Quarantine question closed.
  // WIRED HARNESS (botHear called as the room does, shared rng): 60 seeds measure meanJam 0.0053, meanStand 0.0184,
  // maxJam 0.0206, maxStand 0.0759, tail 1, no failures. Tripwires re-pinned from that: max and tail tightened (about 3x
  // the observed max, tail 6), the means keep their old values (about 2x). Nothing is loosened.
  const POOLED = { maxJam: 0.06, maxStand: 0.15, meanJam: 0.012, meanStand: 0.03, tail: 6 }
  type Row = { jam: number; stand: number }
  function pooledFailures(rows: Row[]): string[] {
    const out: string[] = []
    const mean = (k: 'jam' | 'stand') => rows.reduce((n, r) => n + r[k], 0) / rows.length
    if (rows.some((r) => r.jam >= POOLED.maxJam)) out.push('catastrophic jam')
    if (rows.some((r) => r.stand >= POOLED.maxStand)) out.push('catastrophic stand')
    if (mean('jam') > POOLED.meanJam) out.push('bulk jam')
    if (mean('stand') > POOLED.meanStand) out.push('bulk stand')
    if (rows.filter((r) => r.jam >= 0.03 || r.stand >= 0.07).length > POOLED.tail) out.push('tail')
    return out
  }

  it('the pooled guards fire on each failure class (synthetic rows shaped like main plus one fault)', () => {
    const base: Row[] = Array.from({ length: 60 }, () => ({ jam: 0.004, stand: 0.015 }))
    expect(pooledFailures(base)).toEqual([])
    // the real main distribution's worst seed (35) alone is fine
    expect(pooledFailures([{ jam: 0.0515, stand: 0.1119 }, ...base.slice(1)])).toEqual([])
    // the 0.178 knot class
    expect(pooledFailures([{ jam: 0.178, stand: 0.305 }, ...base.slice(1)])).toEqual([
      'catastrophic jam',
      'catastrophic stand',
    ])
    // a uniform shift: every seed 2.5x worse, none individually extreme
    expect(pooledFailures(base.map(() => ({ jam: 0.013, stand: 0.032 })))).toEqual([
      'bulk jam',
      'bulk stand',
    ])
    // a fat tail: 7 seeds over the tail line, mean still low
    const tail = base.map((r, k) => (k < 7 ? { jam: 0.04, stand: 0.015 } : r))
    expect(pooledFailures(tail)).toEqual(['tail'])
    expect(pooledFailures(tail.map((r, k) => (k < 6 ? r : (base[0] as Row))))).toEqual([])
  })

  it('60 seeds of 6v6 pass the pooled guards', () => {
    const rows: Row[] = []
    for (let s = 1; s <= 60; s++) {
      const r = jams(s, 3)
      rows.push({
        jam: r.jamEvents / (r.botSeconds / 2),
        stand: r.standEvents / (r.botSeconds / 2),
      })
    }
    expect(pooledFailures(rows)).toEqual([])
  }, 900000)
})
