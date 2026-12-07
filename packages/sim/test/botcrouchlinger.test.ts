import { describe, expect, it } from 'vitest'
import { botMemOf, botThink } from '../src/bot'
import { Game, type Player } from '../src/game'
import { crouchLingerTicks } from '../src/botattack'
import { noticeAlways } from '../src/botnoticable'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'

noticeAlways()

// Row 1.214: a crouch-and-hold fight outlasts a lost sighting (cs_bot_attack.cpp:431-445; the crouch only ends in OnExit :565-572 / StandUp :407).
const map = loadArena()
const prof = (aggression: number) => ({
  skill: 0.5,
  aggression,
  reactionTime: 0.2,
  attackDelay: 0,
  legacy: false,
})

function fight(seed: number, aggression: number) {
  const g = new Game(map, 5)
  g.awaitingStart = false
  g.addPlayer(1, 'a', 'T', true)
  g.addPlayer(2, 'b', 'CT', false)
  g.step()
  g.freezeUntilTick = 0
  g.phase = 'live'
  const a = g.players.get(1) as Player
  const foe = g.players.get(2) as Player
  a.move.pos = [-1544, -1030, 224]
  a.move.onGround = true
  a.move.yaw = 90
  a.input.cmd = { ...a.input.cmd, yaw: 90 }
  const home: [number, number, number] = [a.move.pos[0], a.move.pos[1] + 600, a.move.pos[2]]
  foe.move.pos = [...home]
  foe.move.yaw = -90
  const rng = new Rng(seed)
  const tick = (away: boolean) => {
    foe.health = 100000
    // away: behind arena geometry, no line of sight
    foe.move.pos = away ? [a.move.pos[0] - 2800, a.move.pos[1] + 2800, a.move.pos[2]] : [...home]
    botThink(g, a, rng, prof(aggression))
    const cmd = { ...a.input.cmd }
    g.step()
    if (process.env.DBG)
      console.log(g.tick, foe.alive, cmd.duck, cmd.forward, a.move.pos.map(Math.round).join())
    return cmd
  }
  return { g, a, foe, tick, m: () => botMemOf(a) }
}

/** A seed whose engagement rolls crouch-and-hold and whose lost sighting rolls no ambush-hide. */
function holdSeed(aggression: number): number {
  for (let seed = 1; seed < 400; seed++) {
    const f = fight(seed, aggression)
    for (let i = 0; i < 30; i++) f.tick(false)
    if (!f.m()?.attack.crouchHold) continue
    f.tick(true)
    if ((f.m()?.attack.ambushUntil ?? 0) > 0) continue
    return seed
  }
  throw new Error('no seed')
}

describe('a crouch-and-hold bot keeps its posture through a lost sighting (cs_bot_attack.cpp:431-445)', () => {
  const aggr = 0
  // chaseTime = 2 + 2 x 1 + 1 (crouching) = 5 s
  it('window = 2 + 2(1-aggression) s, +1 crouching, +3 sniper', () => {
    expect(crouchLingerTicks(0, false)).toBe(500)
    expect(crouchLingerTicks(1, false)).toBe(300)
    expect(crouchLingerTicks(0.5, true)).toBe(600)
  })
  it('1-3 ticks without sight: still crouched and standing still', () => {
    const seed = holdSeed(aggr)
    for (const lost of [1, 2, 3]) {
      const f = fight(seed, aggr)
      for (let i = 0; i < 30; i++) f.tick(false)
      expect(f.m()?.attack.crouchHold).toBe(true)
      for (let i = 0; i < lost; i++) {
        const c = f.tick(true)
        expect(c.duck).toBe(true)
        expect(c.forward).toBe(0)
        expect(c.side).toBe(0)
      }
    }
  })
  it('well inside the window it is still crouched, after the window it is released', () => {
    const seed = holdSeed(aggr)
    const f = fight(seed, aggr)
    for (let i = 0; i < 30; i++) f.tick(false)
    let c = f.tick(true)
    for (let i = 1; i < 480; i++) c = f.tick(true)
    expect(c.duck).toBe(true)
    for (let i = 0; i < 60; i++) c = f.tick(true)
    expect(c.duck).toBe(false)
  })
  it('a bot that is not crouch-holding is unchanged: no lingering duck', () => {
    for (let seed = 1; seed < 400; seed++) {
      const f = fight(seed, aggr)
      for (let i = 0; i < 30; i++) f.tick(false)
      if (f.m()?.attack.crouchHold) continue
      expect(f.tick(true).duck).toBe(false)
      return
    }
    throw new Error('no seed')
  })
  it('a lost sighting that rolls the ambush-hide ends the crouch (StandUp :407) and holds standing', () => {
    for (let seed = 1; seed < 400; seed++) {
      const f = fight(seed, aggr)
      for (let i = 0; i < 30; i++) f.tick(false)
      if (!f.m()?.attack.crouchHold) continue
      const c = f.tick(true)
      if ((f.m()?.attack.ambushUntil ?? 0) === 0) continue
      expect(c.duck).toBe(false)
      expect(c.forward).toBe(0)
      return
    }
    throw new Error('no seed')
  })
  it('a dead enemy ends it once the bot is aware of the death (:172-184)', () => {
    const seed = holdSeed(aggr)
    const f = fight(seed, aggr)
    for (let i = 0; i < 30; i++) f.tick(false)
    f.foe.alive = false
    let c = f.tick(true)
    for (let i = 0; i < 150; i++) c = f.tick(true)
    expect(c.duck).toBe(false)
  })
})
