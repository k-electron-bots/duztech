import { describe, expect, it } from 'vitest'
import { botMemOf, botThink } from '../src/bot'
import { Game, type Player } from '../src/game'
import { newGun } from '../src/gun'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'

// Spec 010 B1: the attack state's inputs as botThink supplies them (watch counts, sniper flag, range decision).
const map = loadArena()
const prof = (skill: number, aggression: number) => ({
  skill,
  aggression,
  reactionTime: 0.2,
  attackDelay: 0,
  legacy: false,
})

function setup(opts: { foes: number; friend: boolean; weapon?: string }) {
  const g = new Game(map, 5)
  g.awaitingStart = false
  g.addPlayer(1, 'a', 'T', true)
  g.addPlayer(2, 'b', 'CT', false)
  if (opts.foes >= 2) g.addPlayer(3, 'c', 'CT', false)
  if (opts.friend) g.addPlayer(4, 'd', 'T', false)
  g.step()
  g.freezeUntilTick = 0
  g.phase = 'live'
  const a = g.players.get(1) as Player
  a.move.pos = [-1544, -1030, 224]
  a.move.onGround = true
  a.move.yaw = 90
  a.input.cmd = { ...a.input.cmd, yaw: 90 }
  const place = (id: number, dx: number, dy: number) => {
    const o = g.players.get(id) as Player
    o.move.pos = [a.move.pos[0] + dx, a.move.pos[1] + dy, a.move.pos[2]]
    o.move.yaw = -90
  }
  place(2, 0, 600)
  if (opts.foes >= 2) place(3, 60, 600)
  if (opts.friend) place(4, -60, 100)
  if (opts.weapon) {
    const gun = newGun(opts.weapon)
    gun.reserve = 30
    a.guns[1] = gun
    a.slot = 1
  }
  return { g, a }
}

describe('outnumbered comes from what the bot has seen (cs_bot.cpp:659-673, cs_bot_vision.cpp:735-897)', () => {
  const firstForward = (foes: number, friend: boolean, seed: number) => {
    const { g, a } = setup({ foes, friend })
    botThink(g, a, new Rng(seed), prof(0.5, 0))
    return { fwd: a.input.cmd.forward, m: botMemOf(a) }
  }
  it('two enemies in view and no friend: an aggression 0 bot is a coward and starts the retreat timer at once', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const r = firstForward(2, false, seed)
      expect(r.m?.attack.coward).toBe(true)
      // 3 to 15 s from tick 1, at 100 ticks a second.
      expect(r.m?.attack.retreatUntil).toBeGreaterThanOrEqual(1 + 300)
      expect(r.m?.attack.retreatUntil).toBeLessThanOrEqual(1 + 1500)
    }
  })
  it('one enemy: not outnumbered, no fall back', () => {
    for (let seed = 1; seed <= 20; seed++)
      expect(firstForward(1, false, seed).m?.attack.retreatUntil).toBe(0)
  })
  it('two enemies and one friend in line of sight: friends 1 is not below enemies 2 minus 1, so no fall back', () => {
    for (let seed = 1; seed <= 20; seed++)
      expect(firstForward(2, true, seed).m?.attack.retreatUntil).toBe(0)
  })
})

describe('a bot holding a sniper rifle never dodges; a pistol bot of the same skill does', () => {
  const sideways = (weapon: string) => {
    let n = 0
    for (let seed = 1; seed <= 24; seed++) {
      const { g, a } = setup({ foes: 1, friend: false, weapon })
      g.players.get(2)!.move.pos = [a.move.pos[0], a.move.pos[1] + 900, a.move.pos[2]]
      const rng = new Rng(seed)
      for (let i = 0; i < 120; i++) {
        botThink(g, a, rng, prof(1, 1))
        if (a.input.cmd.side !== 0) n++
        g.step()
      }
    }
    return n
  }
  it('awp: no sideways input at all', () => expect(sideways('awp')).toBe(0))
  it('usp at skill 1: it strafes', () => expect(sideways('usp')).toBeGreaterThan(50))
})

describe('the watch record resets at a new round', () => {
  it('kept within a round, replaced when the round start tick changes', () => {
    const { g, a } = setup({ foes: 2, friend: false })
    const rng = new Rng(3)
    botThink(g, a, rng, prof(0.5, 0))
    const w1 = botMemOf(a)?.watch
    expect(w1).toBeDefined()
    g.step()
    botThink(g, a, rng, prof(0.5, 0))
    expect(botMemOf(a)?.watch).toBe(w1)
    g.freezeUntilTick = 999
    botThink(g, a, rng, prof(0.5, 0))
    expect(botMemOf(a)?.watch).not.toBe(w1)
  })
})
