import { describe, expect, it } from 'vitest'
import { Game } from '../src/game'
import type { GameEvent } from '../src/game'
import { loadArena } from '../src/maps/arena'

// Row 1.50 [R], multiplay_gamerules.cpp:3928-4066: all victims gain one death. Enemy killer +1 frag,
// team killer -1 frag and +1 team kill, console self -1 frag. Drown/telefrag debit the world only;
// a lethal fall leaves player frags unchanged with or without REGAMEDLL_FIXES.
type Dmg = (
  att: unknown,
  victim: unknown,
  health: number,
  armor: number,
  group: string,
  w: string,
  ev: GameEvent[],
) => void
const setup = () => {
  const g = new Game(loadArena(), 5)
  const a = g.addPlayer(1, 'a', 'T')
  const b = g.addPlayer(2, 'b', 'CT')
  const c = g.addPlayer(3, 'c', 'T')
  const kill = (att: typeof a, v: typeof a) => {
    ;(g as unknown as { damage: Dmg }).damage.call(g, att, v, 1000, 0, 'chest', 'm4a1', [])
  }
  return { g, a, b, c, kill }
}

describe('frags and deaths (#57)', () => {
  it('enemy kill: killer +1, victim deaths +1, no team kill', () => {
    const { a, b, kill } = setup()
    kill(a, b)
    expect(a.kills).toBe(1)
    expect(b.deaths).toBe(1)
    expect(a.teamKills).toBe(0)
  })
  it('team kill: killer -1 (not +1), team-kill count +1, victim deaths +1', () => {
    const { a, c, kill } = setup()
    kill(a, c)
    expect(a.kills).toBe(-1)
    expect(a.teamKills).toBe(1)
    expect(c.deaths).toBe(1)
  })
  it('suicide through the damage path: -1 and deaths +1, not a team kill', () => {
    const { a, kill } = setup()
    kill(a, a)
    expect(a.kills).toBe(-1)
    expect(a.deaths).toBe(1)
    expect(a.teamKills).toBe(0)
  })
  it('frags go negative and accumulate: +1 +1 -1 -1 -1 = -1', () => {
    const { g, a, b, c, kill } = setup()
    void g
    kill(a, b)
    b.alive = true
    b.health = 100
    kill(a, b)
    kill(a, c)
    c.alive = true
    c.health = 100
    kill(a, c)
    kill(a, a)
    expect(a.kills).toBe(-1)
  })
})
