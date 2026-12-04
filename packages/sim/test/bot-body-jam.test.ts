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
      if (!prev || p.input.cmd.forward <= 0) continue
      const moved = Math.hypot(p.move.pos[0] - prev.x, p.move.pos[1] - prev.y)
      if (moved >= 4) continue
      for (const o of g.players.values()) {
        if (o.id === p.id || !o.alive) continue
        const d = Math.hypot(o.move.pos[0] - p.move.pos[0], o.move.pos[1] - p.move.pos[1])
        if (d < 40 && Math.abs(o.move.pos[2] - p.move.pos[2]) < 72) {
          jamEvents++
          break
        }
      }
    }
  }
  return { jamEvents, botSeconds }
}

describe('bots body-blocking each other', () => {
  // Measured 12-04 with solid players (3 simulated minutes of 6v6 each): seed 3: 4 jam windows in
  // 946 bot-seconds, seed 11: 37 in 982. The same seeds with players non-solid: 1 and 0. So the
  // collision slice introduces bot-on-bot jams; the bot owner should add an unstick. Tripwire:
  // the ceiling is 2x the measured worst share so a later regression shows, a fix can lower it.
  it('jam windows stay under the measured ceiling (bots need an unstick, tracked in spec 006)', () => {
    for (const s of [3, 11]) {
      const r = jams(s, 3)
      expect(r.jamEvents / (r.botSeconds / 2)).toBeLessThan(0.16)
    }
  })
})
