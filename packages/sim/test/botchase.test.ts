import { describe, expect, it } from 'vitest'
import { botMemOf, botThink } from '../src/bot'
import { TICK_RATE } from '../src/constants'
import { Game, type Player } from '../src/game'
import { newGun } from '../src/gun'
import { loadArena } from '../src/maps/arena'
import { navFor } from '../src/nav'
import { Rng } from '../src/rng'
import { noticeAlways } from '../src/botnoticable'

// Legacy duel setups assume an enemy in view is noticed at once: this suite opts out of the IsNoticable roll (row 1.196).
noticeAlways()

// Chase the last known enemy position [R]: cs_bot_attack.cpp sends a bot that has not seen its enemy for
// chaseTime = 2 + 2 x (1 - aggression) s (3 s here) to where it last saw him.
// Real cadence: a bot decides on its Update frames (12 ticks apart), so "it saw him" and "it forgot" are observed within one Update period of
// real ticks (with g.step), not after one hand-set think. The assertions are unchanged.
const UPDATE = 12
// The look layer turns the view off the foe at its first Updates and back, so sight is waited for (up to 80 ticks), not assumed.
function think(g: Game, a: Player, rng: Rng, until: () => boolean, max = UPDATE + 1) {
  for (let t = 0; t < max && !until(); t++) {
    botThink(g, a, rng, 0.6)
    g.step()
  }
}

describe('a bot that lost its enemy goes to where it last saw him', () => {
  const nav = navFor(loadArena())
  const seen: [number, number, number] = [-1540.68, 455, 224.03]
  const run = (hiddenTicks: number, seed: number) => {
    const g = new Game(loadArena(), 5)
    g.awaitingStart = false
    g.addPlayer(1, 'a', 'T', true)
    g.addPlayer(2, 'b', 'CT', false)
    g.step()
    const a = g.players.get(1) as Player
    const b = g.players.get(2) as Player
    a.move.pos = [-1540.68, 35, 224.03]
    a.guns[1] = a.guns[1] ?? newGun('m3') // armed (a real gun: the bot thinks for longer now), so it does not go for a pickup
    a.move.onGround = true
    a.move.yaw = 90 // facing him: sight is a view cone
    b.move.pos = [...seen]
    const rng = new Rng(seed)
    think(g, a, rng, () => botMemOf(a)?.lastFoe === b, 80)
    expect(botMemOf(a)?.lastFoe).toBe(b) // it did see him
    b.move.pos = [-2900, 900, 224] // out of sight, still alive, silent
    for (let t = 0; t < hiddenTicks; t++) {
      botThink(g, a, rng, 0.6)
      g.step()
    }
    return botMemOf(a)?.roam.target
  }
  it('heads for the last seen spot once the chase time has passed', () => {
    const goal = nav.nearest(seen, 160)
    expect(goal).toBeGreaterThanOrEqual(0)
    let chasing = 0
    for (let seed = 1; seed <= 30; seed++)
      if (run(Math.round(3.5 * TICK_RATE), seed) === goal) chasing++
    expect(chasing).toBeGreaterThan(12) // the rest took the 33% ambush
  })
  it('does not go before the chase time has passed', () => {
    const goal = nav.nearest(seen, 160)
    let early = 0
    for (let seed = 1; seed <= 30; seed++)
      if (run(Math.round(2 * TICK_RATE), seed) === goal) early++
    expect(early).toBe(0)
  })
  it('forgets the spot when it dies', () => {
    const g = new Game(loadArena(), 5)
    g.awaitingStart = false
    g.addPlayer(1, 'a', 'T', true)
    g.addPlayer(2, 'b', 'CT', false)
    g.step()
    const a = g.players.get(1) as Player
    const b = g.players.get(2) as Player
    a.move.pos = [-1540.68, 35, 224.03]
    a.move.onGround = true
    a.move.yaw = 90 // facing him: sight is a view cone
    b.move.pos = [...seen]
    const r = new Rng(1)
    think(g, a, r, () => botMemOf(a)?.chase.pos != null, 80)
    expect(botMemOf(a)?.chase.pos).not.toBeNull()
    a.alive = false
    think(g, a, r, () => botMemOf(a)?.chase.pos == null)
    expect(botMemOf(a)?.chase.pos).toBeNull()
  })
  it('forgets the spot at a round change, even when the bot survives', () => {
    const g = new Game(loadArena(), 5)
    g.awaitingStart = false
    g.addPlayer(1, 'a', 'T', true)
    g.addPlayer(2, 'b', 'CT', false)
    g.step()
    const a = g.players.get(1) as Player
    const b = g.players.get(2) as Player
    a.move.pos = [-1540.68, 35, 224.03]
    a.move.onGround = true
    a.move.yaw = 90
    a.move.yaw = 90 // facing him: sight is a view cone
    b.move.pos = [...seen]
    const r = new Rng(1)
    think(g, a, r, () => botMemOf(a)?.chase.pos != null, 80)
    expect(botMemOf(a)?.chase.pos).not.toBeNull()
    b.move.pos = [-2900, 900, 224]
    think(g, a, r, () => false) // one Update period of real ticks, out of sight
    expect(botMemOf(a)?.chase.pos).not.toBeNull() // same round: kept
    g.freezeUntilTick += 1000 // a new round
    think(g, a, r, () => botMemOf(a)?.chase.pos == null)
    expect(botMemOf(a)?.chase.pos).toBeNull()
  })
})
