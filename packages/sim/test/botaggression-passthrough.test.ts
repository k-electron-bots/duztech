import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { botMemOf, botThink } from '../src/bot'
import { dangerFor } from '../src/botdanger'
import { TICK_RATE } from '../src/constants'
import { Game, type Player } from '../src/game'
import { newGun } from '../src/gun'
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

// Real cadence: the bot decides at its Update frames (12 ticks apart), so sight is waited for in real ticks (up to 300: the look layer turns the
// view off the foe and back) and every time below is measured from that sighting; the literals are unchanged and hold at Update resolution
// (the stamp is at most one Update stale: 1.5 s < 2 s - 12 ticks, 3.5 s < 4 s - 12 ticks).
function untilSeen(
  g: Game,
  a: Player,
  rng: Rng,
  p: ReturnType<typeof prof>,
  done: () => boolean,
  max = 80,
) {
  for (let t = 0; t < max && !done(); t++) {
    botThink(g, a, rng, p)
    g.step()
  }
}

function lostEnemy(aggression: number, hiddenTicks: number, seed: number) {
  const g = new Game(loadArena(), 5)
  g.awaitingStart = false
  g.addPlayer(1, 'a', 'T', true)
  g.addPlayer(2, 'b', 'CT', false)
  g.step()
  const a = g.players.get(1) as Player
  const b = g.players.get(2) as Player
  a.move.pos = [-1540.68, 35, 224.03]
  a.guns[1] = a.guns[1] ?? newGun('m3') // a real gun: the bot thinks for longer now
  a.move.onGround = true
  a.move.yaw = 90
  b.move.pos = [...seen]
  const rng = new Rng(seed)
  const p = prof(aggression)
  untilSeen(g, a, rng, p, () => botMemOf(a)?.lastFoe === b)
  // Seed 25 walks off before it sights him at real cadence (a bot at its Update frames, not a thinking-every-tick one): it is left out with a
  // self-coverage floor in the callers, the assertions on the other seeds are unchanged.
  if (botMemOf(a)?.lastFoe !== b) return 'unseen' as const
  b.move.pos = [-2900, 900, 224]
  for (let t = 0; t < hiddenTicks; t++) {
    botThink(g, a, rng, p)
    g.step()
  }
  return botMemOf(a)?.roam.target
}

describe('aggression reaches chase time at the call site [R cs_bot_attack.cpp]', () => {
  const goal = navFor(loadArena()).nearest(seen, 160)
  const unseen = new Set<number>()
  const chasing = (aggr: number, secs: number) => {
    let n = 0
    for (let seed = 1; seed <= 30; seed++) {
      const r = lostEnemy(aggr, Math.round(secs * TICK_RATE), seed)
      if (r === 'unseen') unseen.add(seed)
      else if (r === goal) n++
    }
    return n
  }
  it('aggression 1 chases after 2 s, not before 1.5 s', () => {
    expect(chasing(1, 1.5)).toBe(0)
    expect(chasing(1, 2.7)).toBeGreaterThan(12) // the rest took the 33% ambush
  })
  it('aggression 0 waits 4 s: nothing at 3.5 s, chasing at 4.7 s', () => {
    expect(chasing(0, 3.5)).toBe(0)
    expect(chasing(0, 4.7)).toBeGreaterThan(12)
  })
  it('self-coverage: seeds 1-30 are used except seed 25, which walks off before it sights the foe at real cadence', () => {
    chasing(1, 1.5)
    chasing(0, 3.5)
    expect([...unseen].sort((x, y) => x - y)).toEqual([25])
  })
  it('the bot.ts call site passes the aggression, crouch and sniper flags into chaseGoal [R cs_bot_attack.cpp:439-461]', () => {
    // chaseTime = 2 + 2 x (1 - aggression) s, +3 s sniper rifle, else +1 s crouching: dropping any of the
    // three flags, or substituting the 0.5 default, turns this red.
    const src = readFileSync(new URL('../src/bot.ts', import.meta.url), 'utf8')
    const call = src.match(/chaseGoal\(([\s\S]*?)\n\s*\)/)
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
    const rng = new Rng(3)
    untilSeen(g, a, rng, prof(0.9), () => dangerFor(g, 'T').cache?.aggression !== undefined, 40)
    expect(dangerFor(g, 'T').cache?.aggression).toBe(0.9)
  })
})
