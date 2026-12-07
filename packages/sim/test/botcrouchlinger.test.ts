import { describe, expect, it } from 'vitest'
import { botMemOf, botThink } from '../src/bot'
import { crouchLingerTicks } from '../src/botattack'
import { noticeAlways } from '../src/botnoticable'
import { Game, type Player } from '../src/game'
import { newGun } from '../src/gun'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'

noticeAlways()

// Row 1.214: a crouch-and-hold fight outlasts a lost sighting (cs_bot_attack.cpp:431-445; the crouch only ends in OnExit :565-572 / StandUp :407).
const map = loadArena()
const prof = (aggression: number, skill = 0.5) => ({
  skill,
  aggression,
  reactionTime: 0.2,
  attackDelay: 0,
  legacy: false,
})

const DIST = 900 // beyond 750u every bot rolls the 50 percent crouch-hold chance, any aggression
function fight(seed: number, aggression: number, weapon?: string, skill = 0.5) {
  const g = new Game(map, 5)
  g.awaitingStart = false
  g.addPlayer(1, 'a', 'T', true)
  g.addPlayer(2, 'b', 'CT', false)
  g.step()
  g.freezeUntilTick = -100000 // well past the round-start safe time (the safe-time knife is not under test)
  g.phase = 'live'
  const a = g.players.get(1) as Player
  const foe = g.players.get(2) as Player
  a.move.pos = [-1544, -1030, 224]
  a.move.onGround = true
  a.move.yaw = 90
  a.input.cmd = { ...a.input.cmd, yaw: 90 }
  if (weapon) {
    const gun = newGun(weapon)
    gun.reserve = 90
    a.guns[1] = gun
    a.slot = 1
  }
  const home: [number, number, number] = [a.move.pos[0], a.move.pos[1] + DIST, a.move.pos[2]]
  foe.move.pos = [...home]
  foe.move.yaw = -90
  const rng = new Rng(seed)
  const tick = (away: boolean) => {
    if (foe.alive) foe.health = 100000
    // away: behind arena geometry, no line of sight
    foe.move.pos = away ? [a.move.pos[0] - 2800, a.move.pos[1] + 2800, a.move.pos[2]] : [...home]
    botThink(g, a, rng, prof(aggression, skill))
    const cmd = { ...a.input.cmd }
    g.step()
    return cmd
  }
  return { g, a, foe, tick, m: () => botMemOf(a) }
}

// Real cadence (judge 12-07, no seam): the bot decides at its Update frames, 12 ticks apart (bot.cpp:65-80), so every release is observed
// at Update-frame resolution (12-13 ticks), derived from the m.lastEngaged stamp, not pinned to one tick.
const UPDATE = 12
/** Run lost-sight ticks until `done` or 2 Updates + 1 pass; returns the last command. */
function lostFor(f: ReturnType<typeof fight>, ticks = 2 * UPDATE + 1) {
  let c = f.tick(true)
  for (let i = 1; i < ticks; i++) c = f.tick(true)
  return c
}

/** A seed whose engagement rolls crouch-and-hold and whose lost sighting rolls no ambush-hide. */
function holdSeed(aggression: number, weapon?: string): number {
  for (let seed = 1; seed < 400; seed++) {
    const f = fight(seed, aggression, weapon)
    for (let i = 0; i < 30; i++) f.tick(false)
    if (!f.m()?.attack.crouchHold) continue
    lostFor(f, UPDATE + 1)
    if ((f.m()?.attack.ambushUntil ?? 0) > 0) continue
    return seed
  }
  throw new Error('no seed')
}

/** An engaged crouch-holding bot, 30 ticks into the fight, ready to lose sight. */
function engaged(aggression = 0, weapon?: string) {
  const f = fight(holdSeed(aggression, weapon), aggression, weapon)
  for (let i = 0; i < 30; i++) f.tick(false)
  expect(f.m()?.attack.crouchHold).toBe(true)
  return f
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
    for (const lost of [1, 2, 3]) {
      const f = engaged()
      for (let i = 0; i < lost; i++) {
        const c = f.tick(true)
        expect(c.duck).toBe(true)
        expect(c.forward).toBe(0)
        expect(c.side).toBe(0)
      }
    }
  })
  // The window is measured from the last tick the enemy was in sight (m.lastEngaged), the source's GetLastSawEnemyTimestamp.
  const window = (aggression: number, weapon: string | undefined, ticks: number) => {
    const f = engaged(aggression, weapon)
    let heldChecked = 0
    let releasedChecked = 0
    for (let i = 0; i < ticks + 3 * UPDATE; i++) {
      const c = f.tick(true)
      const since = f.g.tick - (f.m()?.lastEngaged ?? 0)
      // Held at every tick a full Update before the window (the last decision was made inside it), released a full Update (+1) after it.
      if (since <= ticks - UPDATE) {
        expect(c.duck).toBe(true)
        heldChecked++
      }
      if (since >= ticks + UPDATE + 1) {
        expect(c.duck).toBe(false)
        releasedChecked++
      }
    }
    expect(heldChecked).toBeGreaterThan(ticks - 2 * UPDATE)
    expect(releasedChecked).toBeGreaterThan(0)
  }
  it('aggression 0 pistol-class: crouched through 5 s of lost sight, released after', () =>
    window(0, undefined, 500))
  it('aggression 1: the window is 3 s (2 + 0 + 1), not 5', () => window(1, undefined, 300))
  it('a sniper rifle adds 3 s, not 1: aggression 0.5 awp holds through 6 s (2 + 1 + 3)', () =>
    window(0.5, 'awp', 600))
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
      const c = lostFor(f, UPDATE + 1)
      if ((f.m()?.attack.ambushUntil ?? 0) === 0) continue
      expect(c.duck).toBe(false)
      expect(c.forward).toBe(0)
      return
    }
    throw new Error('no seed')
  })
  it('a retreat in progress ends it (duck = crouchHold and not retreating)', () => {
    const f = engaged()
    f.tick(true)
    const mem = f.m()
    if (mem) mem.attack.retreatUntil = f.g.tick + 1000
    expect(lostFor(f, UPDATE + 1).duck).toBe(false)
  })
  it('the previous round does not carry over: a new round start ends it', () => {
    const f = engaged()
    f.tick(true)
    expect(f.tick(true).duck).toBe(true)
    f.g.freezeUntilTick = f.g.tick + 10
    expect(lostFor(f, UPDATE + 1).duck).toBe(false)
  })
  it('a stuck-hop in the window does not break the hold: the unstick is suppressed while lingering', () => {
    const f = engaged()
    f.tick(true)
    const mem = f.m()
    if (mem) mem.unstickUntil = f.g.tick + 50
    const c = f.tick(true)
    expect(c.duck).toBe(true)
    expect(c.forward).toBe(0)
  })
  it('a dead enemy ends it once the bot is aware of the death (:172-184): held while unaware, released after 1 - skill s', () => {
    const f = engaged()
    f.foe.alive = false
    f.tick(true) // stamps the death
    for (let i = 0; i < 20; i++) expect(f.tick(true).duck).toBe(true)
    let c = f.tick(true)
    for (let i = 0; i < 150; i++) c = f.tick(true)
    expect(c.duck).toBe(false)
  })
})
