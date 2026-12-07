import { describe, expect, it } from 'vitest'
import { botThink, campStateOf } from '../src/bot'
import { safeTimeTicks } from '../src/botcamp'
import { TICK_RATE } from '../src/constants'
import { Game, type Player } from '../src/game'
import { newGun } from '../src/gun'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'

const map = loadArena()

// Source: cs_bot_idle.cpp deathmatch branch, `GetFriendsRemaining() && IsSniper() && RANDOM_FLOAT(0, 100) < 10`.
// CBot::GetFriendsRemaining (bot.cpp:429-454) counts living teammates other than the bot itself.
function campers(withFriend: boolean, friendAlive = true): number {
  let camped = 0
  for (let seed = 1; seed <= 40; seed++) {
    const g = new Game(map, seed)
    g.awaitingStart = false
    g.addPlayer(1, 'a', 'T', true)
    if (withFriend) g.addPlayer(2, 'f', 'T', false)
    g.step()
    const a = g.players.get(1) as Player
    a.guns[1] = newGun('awp')
    if (withFriend) {
      const f = g.players.get(2) as Player
      f.alive = friendAlive
      f.move.pos = [-2900, 900, 224]
    }
    const rng = new Rng(seed)
    const end = g.freezeUntilTick + safeTimeTicks() + 20 * TICK_RATE
    let went = false
    while (g.tick < end && !went) {
      botThink(g, a, rng, 0.6)
      g.step()
      if (campStateOf(a) !== 'none') went = true
    }
    if (went) camped++
  }
  return camped
}

describe('sniper camp needs a living friend (cs_bot_idle.cpp deathmatch branch)', () => {
  it('a lone sniper carrier never camps', () => {
    expect(campers(false)).toBe(0)
  }, 120000)

  it('a sniper carrier whose only friend is dead never camps', () => {
    expect(campers(true, false)).toBe(0)
  }, 120000)

  it.skip('SUPERSEDED-pending: camp source area is lastKnownArea; enable with the last-known-area PR, row 1.241', () => {
    expect(campers(true)).toBeGreaterThanOrEqual(1)
  }, 120000)
})
