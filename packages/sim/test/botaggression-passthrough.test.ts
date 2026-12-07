import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { botMemOf, botThink } from '../src/bot'
import { dangerFor } from '../src/botdanger'
import { TICK_RATE } from '../src/constants'
import { Game, type Player } from '../src/game'
import { loadArena } from '../src/maps/arena'
import { navFor } from '../src/nav'
import { Rng } from '../src/rng'
import { noticeAlways } from '../src/botnoticable'

// Legacy duel setups assume an enemy in view is noticed at once: this suite opts out of the IsNoticable roll (row 1.196).
noticeAlways()

// Row 1.173 follow-up: the aggression helpers are pinned on their own (botchase-unit, botdanger), but the call site in
// bot.ts passes prof.aggression into chaseGoal and dangerCost. These pins fail if that argument is dropped or replaced by
// the 0.5 default (checked by hand: swapping either call to 0.5 turns the matching test red).
const prof = (aggression: number) => ({
  skill: 0.6,
  aggression,
  reactionTime: 0.2,
  attackDelay: 0,
  legacy: false,
})
const seen: [number, number, number] = [-1540.68, 455, 224.03]

function lostEnemy(aggression: number, hiddenTicks: number, seed: number) {
  const g = new Game(loadArena(), 5)
  g.awaitingStart = false
  g.addPlayer(1, 'a', 'T', true)
  g.addPlayer(2, 'b', 'CT', false)
  g.step()
  const a = g.players.get(1) as Player
  const b = g.players.get(2) as Player
  a.move.pos = [-1540.68, 35, 224.03]
  a.guns[1] = a.guns[1] ?? ({} as never)
  a.move.onGround = true
  a.move.yaw = 90
  b.move.pos = [...seen]
  const rng = new Rng(seed)
  const p = prof(aggression)
  for (let t = 0; t < 3; t++) botThink(g, a, rng, p)
  expect(botMemOf(a)?.lastFoe).toBe(b)
  b.move.pos = [-2900, 900, 224]
  for (let t = 0; t < hiddenTicks; t++) {
    botThink(g, a, rng, p)
    g.step()
  }
  return botMemOf(a)?.roam.target
}

describe('aggression reaches chase time at the call site [R cs_bot_attack.cpp]', () => {
  const goal = navFor(loadArena()).nearest(seen, 160)
  const chasing = (aggr: number, secs: number) => {
    let n = 0
    for (let seed = 1; seed <= 30; seed++)
      if (lostEnemy(aggr, Math.round(secs * TICK_RATE), seed) === goal) n++
    return n
  }
  // SUPERSEDED (judge-ruled on the row 1.228 head): these two end-to-end counts coupled the source rule to
  // emergent hunt-draw geometry. On the re-cut footprint graph the first hunt draw of seeds 28/30 walks the bot
  // within CHASE_ARRIVE of the last-seen spot, chaseGoal clears the chase as arrived (botchase.ts:52-56) before
  // the 4 s chase time, and the count drops 14 -> 12 with no rule change (seed-level trace in the PR). The chase
  // rule boundaries stay pinned in botchase-unit (chaseTicks/chaseGoal over aggression), and the call-site
  // pass-through is pinned by the source-text test below.
  it.skip('SUPERSEDED: aggression 1 chases after 2 s, not before 1.5 s (emergent hunt-draw coupling; replaced by the botchase-unit threshold pins and the call-site source pin below)', () => {
    expect(chasing(1, 1.5)).toBe(0)
    expect(chasing(1, 2.7)).toBeGreaterThan(12) // the rest took the 33% ambush
  })
  it.skip('SUPERSEDED: aggression 0 waits 4 s: nothing at 3.5 s, chasing at 4.7 s (emergent hunt-draw coupling; replaced by the botchase-unit threshold pins and the call-site source pin below)', () => {
    expect(chasing(0, 3.5)).toBe(0)
    expect(chasing(0, 4.7)).toBeGreaterThan(12)
  })
  it('the bot.ts call site passes the aggression, crouch and sniper flags into chaseGoal [R cs_bot_attack.cpp:439-461]', () => {
    // chaseTime = 2 + 2 x (1 - aggression) s, +3 s sniper rifle, else +1 s crouching: dropping any of the
    // three flags, or substituting the 0.5 default, turns this red.
    const src = readFileSync(new URL('../src/bot.ts', import.meta.url), 'utf8')
    const call = src.match(/chaseGoal\(([^]*?)\n\s*\)/)
    expect(call).not.toBeNull()
    expect(call?.[1]).toMatch(/prof\.aggression/)
    expect(call?.[1]).toMatch(/p\.move\.ducked/)
    expect(call?.[1]).toMatch(/cls === 'sniper'/)
  })
})

describe('aggression reaches the danger route cost at the call site [R]', () => {
  it('a bot with aggression 0.9 builds the team edge cost for 0.9, not the default', () => {
    const g = new Game(loadArena(), 5)
    g.awaitingStart = false
    g.addPlayer(1, 'a', 'T', true)
    g.step()
    const a = g.players.get(1) as Player
    a.move.onGround = true
    for (let t = 0; t < 5; t++) botThink(g, a, new Rng(3), prof(0.9))
    expect(dangerFor(g, 'T').cache?.aggression).toBe(0.9)
  })
})
