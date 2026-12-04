import { describe, expect, it } from 'vitest'
import { botThink } from '../src/bot'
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
    g.step()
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
  it('jam windows stay under the measured ceiling, on the push metric and the standstill metric', () => {
    // All 12 measured seeds, not a picked five. Push metric with the fix: 0 to 0.014 (main 0 to 0.009). The
    // forward-agnostic standstill metric counts deliberate holds too, so it sits higher: 0 to 0.064 with the
    // fix, 0 to 0.020 on main. The excess is NOT knots: seed 11's 0.064 is a 12 s double ambush (both bots
    // rolled loseEnemy's wait, a source behavior) and seed 6's 0.040 is in-band fighters and anti-pile holds
    // standing near teammates. The 0.07 ceiling guards the knot regression, not ordinary combat spacing.
    for (const s of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 13]) {
      const r = jams(s, 3)
      expect(r.jamEvents / (r.botSeconds / 2)).toBeLessThan(0.03)
      expect(r.standEvents / (r.botSeconds / 2)).toBeLessThan(0.07)
    }
  })
})
