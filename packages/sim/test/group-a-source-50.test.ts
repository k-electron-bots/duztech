import { describe, expect, it } from 'vitest'
import { Game, type GameEvent } from '../src/game'
import { loadArena } from '../src/maps/arena'

/**
 * Group A verification, batch 2b: row 1.50 scoring. Label: reviewed (source-derived) pending.
 * Source: the reference source tree, multiplay_gamerules.cpp PlayerKilled 3938-4057 and IPointsForKill (1), stock
 * build (no the fixes flag): deaths +1 in every case; killer = victim (kill command) frags -1;
 * killer is an enemy player +1; killer is a teammate -1 and teamKills +1; any other killer (the
 * world: fall damage dealt by VARS(eoNullEntity) at player.cpp:5416-5426, drowning at
 * player.cpp:3253) takes the "killed by the world" branch, which lowers the WORLD entity's frags
 * (`pKiller->frags -= 1`), not the victim's.
 */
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
  g.awaitingStart = false
  const a = g.addPlayer(1, 'a', 'T')
  const b = g.addPlayer(2, 'b', 'CT')
  const c = g.addPlayer(3, 'c', 'T')
  g.step()
  const kill = (att: typeof a, v: typeof a) =>
    (g as unknown as { damage: Dmg }).damage.call(g, att, v, 1000, 0, 'chest', 'm4a1', [])
  return { g, a, b, c, kill }
}

describe('1.50 frags and deaths per source', () => {
  it('enemy kill: killer +1, victim deaths +1', () => {
    const { a, b, kill } = setup()
    kill(a, b)
    expect([a.kills, a.deaths, b.kills, b.deaths]).toEqual([1, 0, 0, 1])
  })
  it('team kill: killer -1 and one team kill, victim deaths +1', () => {
    const { a, c, kill } = setup()
    kill(a, c)
    expect([a.kills, a.teamKills, c.deaths]).toEqual([-1, 1, 1])
  })
  it('self kill: -1 and deaths +1, no team kill', () => {
    const { a, kill } = setup()
    kill(a, a)
    expect([a.kills, a.deaths, a.teamKills]).toEqual([-1, 1, 0])
  })
  it('frag arithmetic is signed and not clamped: +1 +1 -1 -1 -1 = -1', () => {
    const { a, b, c, kill } = setup()
    for (const v of [b, b, c, c, a]) {
      v.alive = true
      v.health = 100
      kill(a, v)
    }
    expect(a.kills).toBe(-1)
  })
  const fall = (g: Game, p: { health: number }) =>
    (g as unknown as { land: (q: unknown, v: number, e: GameEvent[]) => void }).land.call(
      g,
      p,
      1200,
      [],
    )
  // Stock source: the victim of a fall or drowning death keeps its frags (the world is penalized).
  it('fall death: deaths +1, victim frags unchanged', () => {
    const { g, a } = setup()
    a.health = 5
    fall(g, a)
    expect(a.alive).toBe(false)
    expect(a.deaths).toBe(1)
    expect(a.kills).toBe(0)
  })
  it('fall death still counts a death', () => {
    const { g, a } = setup()
    a.health = 5
    fall(g, a)
    expect(a.deaths).toBe(1)
  })
  it('drowning death: deaths +1, victim frags unchanged', () => {
    const { g, a } = setup()
    a.move.pos = [-1800, -600, -250]
    a.health = 1
    a.armor = 0
    for (let i = 0; i < 1500 && a.alive; i++) {
      g.step()
      a.move.pos = [-1800, -600, -250]
      a.move.vel = [0, 0, 0]
    }
    expect(a.alive).toBe(false)
    expect(a.deaths).toBe(1)
    expect(a.kills).toBe(0)
  })
})
