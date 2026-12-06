import { describe, expect, it } from 'vitest'
import { botThink } from '../src/bot'
import { Game, type Player } from '../src/game'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'

// Seed-12 teammate hold pile (bots lane, judge ruling 2026-12-05): on the calibrated-geometry stack (#400) two T bots
// on the single lane at x about -1249 end up 1u inside each other's boxes (a slope squeeze) from 18 s on. Overlapped
// players cannot move (row 1.133), and in that lane the bots never press jump, so the overlap escape never ran and
// both sat pushing to the end of the round. The fix is a deterministic id tiebreak: the lower id presses jump, no RNG.
//
// The pile needs the whole 6v6 fight to form, so this replays seed 12 and measures the worst stretch in which any
// same-team pair stays overlapped and not moving. On the stack before the calibration (main without #400) seed 12
// never forms the pile, so the test is red only with #400 merged and the fix removed.

const overlapped = (a: Player, b: Player) =>
  Math.abs(a.move.pos[0] - b.move.pos[0]) < 32 &&
  Math.abs(a.move.pos[1] - b.move.pos[1]) < 32 &&
  Math.abs(a.move.pos[2] - b.move.pos[2]) < 72

/** Worst consecutive ticks any same-team pair was overlapped with both bots under 5 u/s. */
function worstPile(seed: number, ticks: number): number {
  const g = new Game(loadArena(), seed)
  g.awaitingStart = false
  const rng = new Rng(seed)
  for (let i = 0; i < 6; i++) {
    g.addPlayer(i + 1, `t${i}`, 'T', true)
    g.addPlayer(i + 101, `ct${i}`, 'CT', true)
  }
  const run = new Map<string, number>()
  let worst = 0
  for (let t = 0; t < ticks; t++) {
    for (const p of g.players.values()) botThink(g, p, rng, 0.6)
    g.step()
    const ps = [...g.players.values()].filter((p) => p.alive)
    for (let i = 0; i < ps.length; i++)
      for (let j = i + 1; j < ps.length; j++) {
        const a = ps[i] as Player
        const b = ps[j] as Player
        const key = `${a.id}-${b.id}`
        const still =
          a.team === b.team &&
          overlapped(a, b) &&
          Math.hypot(a.move.vel[0], a.move.vel[1]) < 5 &&
          Math.hypot(b.move.vel[0], b.move.vel[1]) < 5
        const n = still ? (run.get(key) ?? 0) + 1 : 0
        run.set(key, n)
        if (n > worst) worst = n
      }
  }
  return worst
}

// Bound: a pile is gone once the jam detect (30 ticks, 0.3 s, botjam.ts JAM_DETECT_TICKS) has fired and the lower id has
// jumped, so well under a second. 5 s allows a few detect and back-off cycles (JAM_STRIKE_WINDOW is 4 s) and is still
// nowhere near the 40 s the pile held in the recorded run.
const BOUND_TICKS = 500

describe('teammate hold pile (seed 12)', () => {
  it('no teammate pair stays overlapped and still for more than 5 s over the first 40 s', () => {
    expect(worstPile(12, 4000)).toBeLessThanOrEqual(BOUND_TICKS)
  }, 60000)
})
