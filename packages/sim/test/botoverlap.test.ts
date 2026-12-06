import { describe, expect, it } from 'vitest'
import { botThink } from '../src/bot'
import { botHear } from '../src/botsense'
import { HULL_OVERLAP_H, HULL_OVERLAP_W, hullOverlap } from '../src/botjam'
import { HULL_HALF, HULL_STAND } from '../src/constants'
import { Game } from '../src/game'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'

/**
 * Hull-overlapped teammate pair [U gate]. An overlapped player's ground state is frozen (movement.ts categorize, rig 12-04:
 * overlapping a player resolves nothing), which can leave it with onGround false. The jam sidestep and the pile tiebreak
 * (lower id jumps) ran only for a grounded bot, so such a pair never separated (wedge hunt: seed 263 bots 4 and 5 stuck
 * 51 and 65 s on a branch; on main seed 312 bots 2 and 5 sat frozen-overlapped 46 s, seed 313 7.6 s). A hull-overlapped
 * hull-overlapped mate in reach (the first in map order, as mateBlocker picks it) now counts as routed whatever the ground state; the jam and the tiebreak keep their own rules.
 * Overlap is derived from the hull: |dx| < 32 and |dy| < 32 (two 32u boxes), |dz| < 72 (standing height; a ducked pair
 * overlaps over a shorter span, so 72 is the loose side and matches the tiebreak's old test).
 */
describe('hullOverlap [U]', () => {
  it('uses the hull dimensions', () => {
    expect(HULL_OVERLAP_W).toBe(32)
    expect(HULL_OVERLAP_H).toBe(72)
    expect(HULL_OVERLAP_W).toBe(HULL_HALF * 2)
    expect(HULL_OVERLAP_H).toBe(HULL_STAND)
  })
  it('overlaps strictly inside 32, 32, 72', () => {
    expect(hullOverlap([0, 0, 0], [31.9, 31.9, 71.9])).toBe(true)
    expect(hullOverlap([0, 0, 0], [-31.9, -31.9, -71.9])).toBe(true)
    expect(hullOverlap([0, 0, 0], [32, 0, 0])).toBe(false)
    expect(hullOverlap([0, 0, 0], [0, 32, 0])).toBe(false)
    expect(hullOverlap([0, 0, 0], [0, 0, 72])).toBe(false)
  })
})

/** Longest run of ticks a bot is airborne while hull-overlapped with a living teammate. */
function frozenOverlap(seed: number, ticks: number): { secs: number; who: string } {
  const g = new Game(loadArena(), seed)
  g.awaitingStart = false
  const rng = new Rng(seed)
  for (let i = 0; i < 6; i++) {
    g.addPlayer(i + 1, 't', 'T', true)
    g.addPlayer(i + 101, 'c', 'CT', true)
  }
  const run = new Map<number, number>()
  let best = 0
  let who = ''
  for (let t = 0; t <= ticks; t++) {
    for (const p of g.players.values()) botThink(g, p, rng, 0.6)
    botHear(g, g.step(), rng)
    for (const [id, p] of g.players) {
      let mate = 0
      if (p.alive && !p.move.onGround)
        for (const o of g.players.values())
          if (o !== p && o.alive && o.team === p.team && hullOverlap(p.move.pos, o.move.pos))
            mate = o.id
      const n = mate ? (run.get(id) ?? 0) + 1 : 0
      run.set(id, n)
      if (n > best) {
        best = n
        who = `${id}/${mate}`
      }
    }
  }
  return { secs: best / 100, who }
}

describe('a hull-overlapped airborne pair separates', () => {
  // A-PRIORI BAR, written before the fix: a frozen overlap must clear within 10 s (the jam detects in 0.3 s, a sidestep
  // and back-off take 1 s, the tiebreak jump frees the overlap). Main before the fix: seed 312 46.3 s (bots 2/5), seed
  // 313 7.6 s, seed 310 3.6 s.
  it.each([312, 313, 310])(
    'seed %i never stays frozen-overlapped over 10 s',
    (seed) => {
      const r = frozenOverlap(seed, seed === 312 ? 5400 : 6000)
      expect(r.secs, `${r.who}`).toBeLessThanOrEqual(10)
    },
    60000,
  )
})
