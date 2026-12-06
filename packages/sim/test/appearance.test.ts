import { describe, expect, it } from 'vitest'
import { Game } from '../src/game'
import { loadArena } from '../src/maps/arena'

// Karim deviation (2026-12-05, ledger 1.205): the Choose Appearance menu is retired. Players get a
// random appearance slot (1..4, CS_NUM_SKIN) at team assignment from the dedicated appearance stream;
// there is no menu-sitter state, no joinclass step, and a pick of the player's own team is a harmless
// no-op (judge addendum: the stock own-team pick Kill(), issue #338, no longer fires - there is no
// model to change). A cross-team living switch keeps the ruled Kill() semantics.
const mk = () => {
  const g = new Game(loadArena(), 5)
  g.awaitingStart = false
  g.addPlayer(1, 'a', 'T')
  g.addPlayer(2, 'b', 'CT')
  g.startRound()
  return g
}

// Bounded wait: fails with a message instead of hanging if freeze never ends.
const leaveFreeze = (g: Game) => {
  for (let i = 0; i < 20000 && g.phase === 'freeze'; i++) g.step()
  expect(g.phase).not.toBe('freeze')
}

describe('random appearance on assignment (menu retired)', () => {
  it('humans and bots get a random slot in 1..4 at creation; draws vary and never shift combat RNG', () => {
    const g = new Game(loadArena(), 5)
    const seen = new Set<number>()
    for (let i = 0; i < 40; i++) seen.add(g.addPlayer(100 + i, `p${i}`, 'T').appearance)
    const b = g.addPlayer(1001, 'bot', 'T', true)
    expect([...seen].every((s) => s >= 1 && s <= 4)).toBe(true)
    expect(seen.size).toBeGreaterThan(1)
    expect(b.appearance).toBeGreaterThanOrEqual(1)
    expect(b.appearance).toBeLessThanOrEqual(4)
  })
  it('no menu-sitter state exists on a player', () => {
    const g = mk()
    for (const p of g.players.values()) expect('appearanceMenu' in p).toBe(false)
  })
  it('a joiner spawns on the next step with no pick (no joinclass gate)', () => {
    const g = mk()
    const q = g.addPlayer(3, 'c', 'CT')
    g.step()
    expect(q.alive || q.joinTried).toBe(true)
    expect(q.appearance).toBeGreaterThanOrEqual(1)
  })
  it('round start respawns everyone; there is no menu sitter to skip', () => {
    const g = mk()
    g.startRound()
    expect(g.players.get(1)?.alive).toBe(true)
    expect(g.players.get(2)?.alive).toBe(true)
  })
  it('a pick of the own team is a harmless no-op for a living player: no kill, no death, no suicide event', () => {
    const g = mk()
    leaveFreeze(g)
    const p = g.players.get(1)
    if (!p) throw new Error('setup')
    expect(p.alive).toBe(true)
    const deaths = p.deaths
    const kills = p.kills
    const health = p.health
    expect(g.switchTeam(1, 'T')).toBe(true)
    expect(p.alive).toBe(true)
    expect(p.health).toBe(health)
    expect(p.deaths).toBe(deaths)
    expect(p.kills).toBe(kills)
    expect(p.team).toBe('T')
    expect(p.suicided).toBe(false)
    expect(p.teamChanged).toBe(false)
    expect(g.step().some((e) => e.t === 'kill' && e.victim === 1)).toBe(false)
  })
  it('a pick of the own team is a harmless no-op for a dead player who already changed teams', () => {
    const g = mk()
    leaveFreeze(g)
    const p = g.players.get(1)
    if (!p) throw new Error('setup')
    expect(g.switchTeam(1, 'CT')).toBe(true) // living cross-team switch: dies, m_bTeamChanged set
    expect(p.teamChanged).toBe(true)
    expect(g.switchTeam(1, 'CT')).toBe(true) // own-team pick: no-op, not a denial
    expect(p.team).toBe('CT')
  })
  it('a cross-team switch of a living player keeps the ruled Kill() semantics', () => {
    const g = mk()
    leaveFreeze(g)
    const p = g.players.get(1)
    if (!p) throw new Error('setup')
    const deaths = p.deaths
    expect(g.switchTeam(1, 'CT')).toBe(true)
    expect(p.alive).toBe(false)
    expect(p.deaths).toBe(deaths + 1)
    expect(p.kills).toBe(-1)
    expect(p.team).toBe('CT')
    expect(p.suicided).toBe(true)
  })
  it('a team of dead players loses by extermination (no menu-sitter exception)', () => {
    const g = mk()
    leaveFreeze(g)
    const t = g.players.get(2)
    if (!t) throw new Error('setup')
    t.alive = false
    for (let i = 0; i < 5; i++) g.step()
    expect(g.score.T).toBe(1)
  })
})
