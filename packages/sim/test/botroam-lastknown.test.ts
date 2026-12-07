import { describe, expect, it } from 'vitest'
import { botMemOf, botThink } from '../src/bot'
import { newRoam, roamStep } from '../src/botroam'
import { Game } from '../src/game'
import { loadArena } from '../src/maps/arena'
import { newPlayerMove, stepPlayer } from '../src/movement'
import { navFor } from '../src/nav'
import { Rng } from '../src/rng'

// Row 1.223: an off-graph bot keeps routing from its last known area (cs_bot_update.cpp:296 keeps m_lastKnownArea,
// cs_bot_pathfind.cpp:1619-1621 ComputePath starts from it and fails only when there is none).
const map = loadArena()
const g = navFor(map)
const inChannel = (): [number, number, number] => [-1790, -600, -150]

describe('last known node (row 1.223)', () => {
  it('the test position is off the graph (no node within 96 u)', () => {
    expect(g.nearest(inChannel(), 96)).toBe(-1)
  })

  it('a swimmer with a last known node keeps routing instead of returning null', () => {
    const m = newPlayerMove(inChannel(), 0)
    const mem = newRoam(map)
    mem.lastFrom = g.nearest([-1640, -600, -64], 96)
    expect(mem.lastFrom).toBeGreaterThanOrEqual(0)
    expect(roamStep(map, m, mem, 0, new Rng(1))).not.toBeNull()
  })

  it('a bot with no last known node (spawned off the graph) still returns null', () => {
    const m = newPlayerMove(inChannel(), 0)
    const mem = newRoam(map)
    expect(mem.lastFrom).toBe(-1)
    expect(roamStep(map, m, mem, 0, new Rng(1))).toBeNull()
  })

  it('the last known node follows the bot on the graph and is kept off it', () => {
    const m = newPlayerMove([-1640, -600, -64], 0)
    const mem = newRoam(map)
    roamStep(map, m, mem, 0, new Rng(1))
    const bank = g.nearest(m.pos, 96)
    expect(bank).toBeGreaterThanOrEqual(0)
    expect(mem.lastFrom).toBe(bank)
    m.pos = inChannel()
    roamStep(map, m, mem, 1, new Rng(1))
    expect(mem.lastFrom).toBe(bank)
  })

  it('death clears it (m_lastKnownArea is reset at spawn, cs_bot_init.cpp:197)', () => {
    const game = new Game(map, 3)
    game.awaitingStart = false
    const me = game.addPlayer(1, 'a', 'T', true)
    game.step()
    botThink(game, me, new Rng(1), 0.6)
    const mem = botMemOf(me)
    expect(mem).toBeDefined()
    if (!mem) return
    mem.roam.lastFrom = 5
    me.alive = false
    botThink(game, me, new Rng(1), 0.6)
    expect(mem.roam.lastFrom).toBe(-1)
  })
})
