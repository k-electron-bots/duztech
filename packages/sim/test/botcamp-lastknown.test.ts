import { describe, expect, it } from 'vitest'
import { botMemOf, botThink, campStateOf } from '../src/bot'
import { safeTimeTicks } from '../src/botcamp'
import { TICK_RATE } from '../src/constants'
import { Game, type Player } from '../src/game'
import { newGun } from '../src/gun'
import { loadArena } from '../src/maps/arena'
import { navFor } from '../src/nav'
import { Rng } from '../src/rng'

// Every draw is 0.05: below CAMP_CHANCE, so the camp roll succeeds whenever it is made.
class ForcedRng extends Rng {
  override next(): number {
    return 0.05
  }
}

const map = loadArena()
const nav = navFor(map)

// Source: the camp is Hide(GetLastKnownArea(), RANDOM(10, 30), sniperHideRange 2000) in the deathmatch case of
// cs_bot_idle.cpp (:864-877); IdleState::OnUpdate (:54-56) does nothing only when there is no last known area. A bot
// in the channel is off the .nav graph but keeps its last known area (cs_bot_update.cpp:296), so it still camps.
function campers(lastKnown: boolean, forced: boolean): { camped: number; from: number } {
  let camped = 0
  const spawnNode = nav.nearest(map.spawns.T[0] as [number, number, number], 96)
  for (let seed = 1; seed <= 60; seed++) {
    const g = new Game(map, seed)
    g.awaitingStart = false
    g.addPlayer(1, 'a', 'T', true)
    g.addPlayer(2, 'f', 'T', false)
    g.step()
    const a = g.players.get(1) as Player
    a.guns[1] = newGun('awp')
    ;(g.players.get(2) as Player).move.pos = [-2900, 900, 224]
    const rng = forced ? new ForcedRng(seed) : new Rng(seed)
    const roll = g.freezeUntilTick + safeTimeTicks()
    let went = false
    while (g.tick < roll + 20 * TICK_RATE && !went) {
      if (g.tick === roll - 2) {
        a.move.pos = [-1790, -700, -120]
        a.move.vel = [0, 0, 0]
        const mem = botMemOf(a)
        if (mem) mem.roam.lastFrom = lastKnown ? spawnNode : -1
      }
      botThink(g, a, rng, 0.6)
      g.step()
      if (campStateOf(a) !== 'none') went = true
    }
    if (went) camped++
  }
  return { camped, from: spawnNode }
}

describe('sniper camp starts from the last known area (row 1.241)', () => {
  it('a sniper carrier in the water with a last known area camps', () => {
    expect(campers(true, true).camped).toBe(60) // a forced roll camps with probability 1
  }, 120000)
  it('a sniper carrier in the water with no last known area never camps', () => {
    expect(campers(false, true).camped).toBe(0) // even a forced roll
    expect(campers(false, false).camped).toBe(0)
  }, 120000)
})
