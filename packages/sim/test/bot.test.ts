import { describe, expect, it } from 'vitest'
import { botThink, visibleEnemy } from '../src/bot'
import { Game, type Player } from '../src/game'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'

describe('bots seam', () => {
  it('6v6 bots fight for 60 simulated seconds: kills happen, nobody goes NaN or out of the map', () => {
    const map = loadArena()
    const g = new Game(map, 11)
    g.awaitingStart = false
    const rng = new Rng(3)
    for (let i = 0; i < 6; i++) {
      g.addPlayer(i + 1, `t${i}`, 'T', true)
      g.addPlayer(i + 101, `ct${i}`, 'CT', true)
    }
    let kills = 0
    for (let t = 0; t < 60 * 60; t++) {
      for (const p of g.players.values()) botThink(g, p, rng, 0.6)
      for (const e of g.step()) if (e.t === 'kill') kills++
    }
    expect(kills).toBeGreaterThan(3)
    for (const p of g.players.values()) {
      expect(p.move.pos.every(Number.isFinite)).toBe(true)
      expect(p.move.pos[2]).toBeGreaterThan(-400)
      expect(p.move.pos[0]).toBeGreaterThan(-3100)
      expect(p.move.pos[0]).toBeLessThan(-480)
    }
  })

  it('a hidden enemy gives no goal and no aim lock; a visible one does', () => {
    const g = new Game(loadArena(), 2)
    g.addPlayer(1, 'a', 'T', true)
    g.step()
    const a = g.players.get(1) as Player
    expect(visibleEnemy(a, false)).toBeNull()
    expect(visibleEnemy(null, true)).toBeNull()
    expect(visibleEnemy(a, true)).toBe(a)
  })
})
