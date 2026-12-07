import { describe, expect, it } from 'vitest'
import { botMemOf, botThink } from '../src/bot'
import { unseenFightTicks } from '../src/botattack'
import { noticeAlways } from '../src/botnoticable'
import { Game, type Player } from '../src/game'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'

noticeAlways()

// Row 1.239: the attack state keeps running while the enemy is out of view, until chaseTime has passed since the last
// sighting (cs_bot_attack.cpp:439-461). The dodge block runs against the enemy's live origin (:492) and the range band
// applies at any skill when the enemy is not visible (:501).
const map = loadArena()
const prof = { skill: 0.9, aggression: 0.5, reactionTime: 0.2, attackDelay: 0, legacy: false }

function scene(flat: number, sinceSeen: number, seed: number, yaw = 90) {
  const g = new Game(map, 5)
  g.awaitingStart = false
  g.addPlayer(1, 'a', 'T', true)
  g.addPlayer(2, 'b', 'CT', false)
  g.step()
  g.freezeUntilTick = 0
  g.phase = 'live'
  g.tick = 5000
  const a = g.players.get(1) as Player
  a.move.pos = [-1544, -1030, 224]
  a.move.onGround = true
  a.move.yaw = yaw
  a.input.cmd = { ...a.input.cmd, yaw }
  const foe = g.players.get(2) as Player
  // The foe is behind a wall or out of the view cone: put it beside the bot (outside the cone), live and unseen.
  foe.move.pos = [a.move.pos[0] + flat, a.move.pos[1], a.move.pos[2]]
  foe.move.yaw = 90
  botThink(g, a, new Rng(seed), prof) // creates the bot's memory
  a.move.pos = [-1544, -1030, 224]
  a.input.cmd = { ...a.input.cmd, yaw }
  const m = botMemOf(a)
  if (!m) throw new Error('no mem')
  m.lastFoe = foe
  m.lastEngaged = g.tick - sinceSeen
  m.attack.dodges = true
  m.attack.lastTick = g.tick - 1
  m.attack.pinnedAt = 1e9
  m.attack.combatRange = 375
  return { g, a }
}

describe('attack state while the enemy is out of view', () => {
  it('a skill .9 bot outside the band advances / backs off along the band', () => {
    // Floor lies along +y from this spot: face +y to advance, face -y to back off along +y.
    const run = (flat: number, yaw: number) => {
      const { g, a } = scene(flat, 50, 1, yaw)
      botThink(g, a, new Rng(1), prof)
      return a.input.cmd.forward
    }
    expect(run(900, 90)).toBe(1) // beyond 375 + 125
    expect(run(160, -90)).toBe(-1) // inside 375 - 125 = 250
    expect(run(375, 90)).toBe(0) // inside the band
  })
  it('after chaseTime it leaves the attack state (no band movement)', () => {
    const late = unseenFightTicks(0.5) + 20
    const { g, a } = scene(900, late, 1)
    botThink(g, a, new Rng(1), prof)
    // Not asserting a direction: roam/chase moves by the nav graph. The band alone would give +1 at 900 and -1 at 100.
    const { g: g2, a: a2 } = scene(160, late, 1, -90)
    botThink(g2, a2, new Rng(1), prof)
    expect(a2.input.cmd.forward).not.toBe(-1)
    expect(a.input.cmd.forward).toBeDefined()
  })
})
