import { describe, expect, it } from 'vitest'
import { botMemOf, botThink } from '../src/bot'
import { Game, type Player } from '../src/game'
import { newGun } from '../src/gun'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'

// Spec 010 B4 as botThink supplies it: the delay after a shot and the safe-time knife.
const prof = (skill: number) => ({
  skill,
  aggression: 1,
  reactionTime: 0.2,
  attackDelay: 0,
  legacy: false,
})
function duel(weapon: string, range: number) {
  const g = new Game(loadArena(), 5)
  g.awaitingStart = false
  g.addPlayer(1, 'a', 'T', true)
  g.addPlayer(2, 'b', 'CT', false)
  g.step()
  g.freezeUntilTick = 0
  g.phase = 'live'
  const a = g.players.get(1) as Player
  a.move.pos = [-1544, -1030, 224]
  a.move.onGround = true
  a.move.yaw = 90
  a.input.cmd = { ...a.input.cmd, yaw: 90 }
  const foe = g.players.get(2) as Player
  foe.move.pos = [a.move.pos[0], a.move.pos[1] + range, a.move.pos[2]]
  foe.move.yaw = -90
  const gun = newGun(weapon)
  gun.reserve = 90
  a.guns[1] = gun
  a.slot = 1
  return { g, a, foe }
}

/** Ticks between the first shot and the next allowed one, over seeds. */
function delays(weapon: string, range: number, skill: number): number[] {
  const out: number[] = []
  for (let seed = 1; seed <= 8; seed++) {
    const { g, a } = duel(weapon, range)
    const rng = new Rng(seed)
    for (let i = 0; i < 150; i++) {
      botThink(g, a, rng, prof(skill))
      if (a.input.fire) {
        out.push((botMemOf(a)?.fireAt ?? 0) - g.tick)
        break
      }
      g.step()
    }
  }
  return out
}

describe('the wait after a shot (cs_bot_weapon.cpp:119-171)', () => {
  it('a pistol at skill 0.76 rapid fires: no wait', () => {
    const d = delays('usp', 600, 0.76)
    expect(d.length).toBe(8)
    for (const x of d) expect(x).toBe(0)
  })
  it('a pistol at skill 0.75 waits 5 to 30 ticks', () => {
    const d = delays('usp', 600, 0.75)
    expect(d.length).toBe(8)
    for (const x of d) {
      expect(x).toBeGreaterThanOrEqual(5)
      expect(x).toBeLessThanOrEqual(30)
    }
    expect(Math.max(...d)).toBeGreaterThan(Math.min(...d))
  })
  it('a rifle at skill 0.6 waits 20 to 60 ticks beyond 800u, none inside 400u', () => {
    const far = delays('m4a1', 900, 0.6)
    expect(far.length).toBe(8)
    for (const x of far) {
      expect(x).toBeGreaterThanOrEqual(20)
      expect(x).toBeLessThanOrEqual(60)
    }
    for (const x of delays('m4a1', 300, 0.6)) expect(x).toBe(0)
  })
  it('an AWP bot beyond 800u waits 5 to 40 ticks, not the slow-class 20 to 60', () => {
    const d = delays('awp', 900, 0.6)
    expect(d.length).toBeGreaterThan(0)
    for (const x of d) {
      expect(x).toBeGreaterThanOrEqual(5)
      expect(x).toBeLessThanOrEqual(40)
    }
  })
})

describe('the safe-time knife', () => {
  const slotAt = (skill: number) => {
    const g = new Game(loadArena(), 5)
    g.awaitingStart = false
    g.addPlayer(1, 'a', 'T', true)
    g.step()
    g.freezeUntilTick = 1000
    g.phase = 'live'
    g.tick = 1010
    const a = g.players.get(1) as Player
    a.guns[1] = newGun('m4a1')
    a.slot = 1
    botThink(g, a, new Rng(1), prof(skill))
    return a.input.slot
  }
  it('skill 0.34 takes the knife (slot 3) in safe time, skill 0.33 keeps its weapon', () => {
    expect(slotAt(0.34)).toBe(3)
    expect(slotAt(0.33)).not.toBe(3)
  })
})

describe('the wait is enforced', () => {
  it('no shot before fireAt, a shot within two ticks of it (the trigger alternates every tick)', () => {
    const { g, a } = duel('m4a1', 900)
    const rng = new Rng(2)
    let first = -1
    for (let i = 0; i < 150 && first < 0; i++) {
      botThink(g, a, rng, prof(0.6))
      if (a.input.fire) first = g.tick
      else g.step()
    }
    expect(first).toBeGreaterThan(0)
    const m = botMemOf(a)
    if (!m) throw new Error('no mem')
    m.fireAt = g.tick + 25
    const fired: number[] = []
    for (let i = 0; i < 30; i++) {
      g.step()
      botThink(g, a, rng, prof(0.6))
      if (a.input.fire) fired.push(g.tick - (first + 25))
    }
    expect(fired.length).toBeGreaterThan(0)
    expect(Math.min(...fired)).toBeGreaterThanOrEqual(0)
    expect(Math.min(...fired)).toBeLessThanOrEqual(1)
  })
})
