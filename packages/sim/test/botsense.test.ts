import { describe, expect, it } from 'vitest'
import { botThink } from '../src/bot'
import { CLUE_TTL, botHear, freshestClue, senseOf } from '../src/botsense'
import { Game, type GameEvent, type Player } from '../src/game'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'
import type { Vec3 } from '../src/vec'

const map = loadArena()
function duel(seed = 1) {
  const g = new Game(map, seed)
  g.awaitingStart = false
  g.addPlayer(1, 't', 'T', true)
  g.addPlayer(2, 'ct', 'CT', true)
  g.addPlayer(3, 't2', 'T', true)
  g.step() // spawns everyone
  return {
    g,
    t: g.players.get(1) as Player,
    ct: g.players.get(2) as Player,
    mate: g.players.get(3) as Player,
  }
}
const step = (id: number, volume = 0.65): GameEvent =>
  ({ t: 'step', id, volume, surface: 'concrete' }) as GameEvent
const at = (p: Player, d: number): Vec3 => [p.move.pos[0] + d, p.move.pos[1], p.move.pos[2]]

describe('bot hearing (slice 3)', () => {
  it('hears an enemy footstep in range and places it roughly', () => {
    const { g, t, ct } = duel()
    ct.move.pos = at(t, 500)
    botHear(g, [step(2)], new Rng(1))
    const c = senseOf(t).heard
    expect(c).not.toBeNull()
    expect(
      Math.hypot(
        (c as { pos: Vec3 }).pos[0] - ct.move.pos[0],
        (c as { pos: Vec3 }).pos[1] - ct.move.pos[1],
      ),
    ).toBeLessThan(500 * 0.12 * 1.5)
  })

  it('does not hear a footstep out of range, a quiet one, a teammate, or a dead enemy', () => {
    const { g, t, ct, mate } = duel()
    ct.move.pos = at(t, 1500)
    botHear(g, [step(2)], new Rng(1))
    expect(senseOf(t).heard).toBeNull()
    ct.move.pos = at(t, 500)
    botHear(g, [step(2, 0.2)], new Rng(1)) // 0.2 x 1200 = 240u
    expect(senseOf(t).heard).toBeNull()
    mate.move.pos = at(t, 100)
    botHear(g, [step(3)], new Rng(1))
    expect(senseOf(t).heard).toBeNull()
    ct.alive = false
    botHear(g, [step(2)], new Rng(1))
    expect(senseOf(t).heard).toBeNull()
  })

  it('hears shots further than steps, and a silenced shot much less', () => {
    const { g, t, ct } = duel()
    ct.move.pos = at(t, 1800)
    const shot = (silenced: boolean): GameEvent =>
      ({
        t: 'shot',
        id: 2,
        from: ct.move.pos,
        dirs: [],
        ends: [],
        worldHits: [],
        silenced,
      }) as GameEvent
    botHear(g, [shot(true)], new Rng(1))
    expect(senseOf(t).heard).toBeNull()
    botHear(g, [shot(false)], new Rng(1))
    expect(senseOf(t).heard).not.toBeNull()
  })

  it('a clue goes stale', () => {
    const { g, t, ct } = duel()
    ct.move.pos = at(t, 300)
    botHear(g, [step(2)], new Rng(1))
    expect(freshestClue(t, g.tick)).not.toBeNull()
    expect(freshestClue(t, g.tick + CLUE_TTL + 1)).toBeNull()
  })
})

/** First tick a bot sees the enemy (-1 if never). The enemy stands still out of sight; a noisy one fires a shot every 40 ticks (heard from 2200u). */
function huntRun(seed: number, noisy: boolean): number {
  const g = new Game(map, seed)
  g.awaitingStart = false
  const rng = new Rng(seed)
  g.addPlayer(1, 't', 'T', true)
  g.addPlayer(2, 'ct', 'CT', false)
  const t = g.players.get(1) as Player
  const ct = g.players.get(2) as Player
  const spot: Vec3 = [-2594, 4, -64] // a pocket in the CT half: in line of sight of only 5 of 167 waypoints
  for (let k = 0; k < 60 * 60; k++) {
    ct.move.pos = [...spot] as Vec3
    ct.move.vel = [0, 0, 0]
    ct.health = 100
    botThink(g, t, rng, 0.6)
    const ev = g.step()
    if (noisy && k % 40 === 0)
      ev.push({
        t: 'shot',
        id: 2,
        from: spot,
        dirs: [],
        ends: [],
        worldHits: [],
        silenced: false,
      } as GameEvent)
    botHear(g, ev, rng)
    if (senseOf(t).seen) return k
  }
  return -1
}

describe('bot hunting (slice 3)', () => {
  it('a noisy enemy out of sight is found sooner and more often than a silent one', () => {
    const seeds = [1, 2, 3, 4, 5, 6]
    const noisy = seeds.map((s) => huntRun(s, true))
    const silent = seeds.map((s) => huntRun(s, false))
    console.log('HUNT', noisy.join(','), '|', silent.join(','))
    expect(noisy.every((k) => k >= 0)).toBe(true)
    const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length
    // A bot that hears the shots goes straight there: well ahead of one that has to wander into the enemy.
    expect(mean(noisy)).toBeLessThan(mean(silent.map((k) => (k < 0 ? 3600 : k))) * 0.8)
  }, 120000)
})
