import { describe, expect, it } from 'vitest'
import { Game, type GameEvent } from '../src/game'
import { loadArena } from '../src/maps/arena'

/**
 * Row 1.50, source-derived scoring pins (reference revision 1f16a7f).
 * multiplay_gamerules.cpp:3928-4066: every victim gains one death. Console self loses 1 frag;
 * enemy killer gains 1; teammate killer loses 1 and gains one team kill. Drowning passes the
 * world attacker (player.cpp:3253-3256), so only the world loses a frag. Without REGAMEDLL_FIXES,
 * fall also passes world. With FIXES, fall passes self (player.cpp:5420-5426), and the base damage
 * path sets DMG_FALL before death (basemonster.cpp:410,452-459), selecting the no-op at
 * multiplay_gamerules.cpp:3972-3977 before the self penalty. Both builds preserve player frags.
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
  // Both reference build paths preserve player frags for a fall or drowning.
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
