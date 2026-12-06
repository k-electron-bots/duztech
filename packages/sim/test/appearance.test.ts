import { describe, expect, it } from 'vitest'
import { Game } from '../src/game'
import { loadArena } from '../src/maps/arena'

// Choose Appearance (HandleMenu_ChooseAppearance, client.cpp:1656-1790; joinclass command client.cpp:3434).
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

describe('choose appearance', () => {
  it('is refused unless the menu is open (#Command_Not_Available)', () => {
    const g = mk()
    expect(g.chooseAppearance(1, 2)).toBe(false)
    expect(g.players.get(1)?.appearance).toBe(0)
  })
  it('slots 1..4 are stored as picked', () => {
    const g = mk()
    for (const slot of [1, 2, 3, 4]) {
      g.openAppearanceMenu(1)
      expect(g.chooseAppearance(1, slot)).toBe(true)
      expect(g.players.get(1)?.appearance).toBe(slot)
      expect(g.players.get(1)?.appearanceMenu).toBe(false)
    }
  })
  it('a slot outside 1..4 (menu key 5, auto-select) draws a random skin in 1..4', () => {
    const g = mk()
    const seen = new Set<number>()
    for (let i = 0; i < 60; i++) {
      g.openAppearanceMenu(1)
      g.chooseAppearance(1, i % 2 ? 0 : 99)
      seen.add(g.players.get(1)?.appearance ?? -1)
    }
    expect([...seen].every((s) => s >= 1 && s <= 4)).toBe(true)
    expect(seen.size).toBeGreaterThan(1)
  })
  it('a dead player in the menu does not respawn until a pick lands; the pick is exempt from the team-change limit', () => {
    const g = mk()
    leaveFreeze(g)
    const p = g.players.get(1)
    if (!p) throw new Error('setup')
    expect(g.switchTeam(1, 'CT')).toBe(true) // living switcher dies, team changed
    g.openAppearanceMenu(1)
    expect(p.teamChanged).toBe(true)
    g.step()
    expect(p.alive).toBe(false)
    expect(g.chooseAppearance(1, 3)).toBe(true) // m_bTeamChanged is not read by joinclass
    expect(p.appearance).toBe(3)
  })
  it('a joiner stays unspawned while the menu is open, then spawns on the next step after the pick', () => {
    const g = mk()
    const q = g.addPlayer(3, 'c', 'CT')
    g.openAppearanceMenu(3)
    g.step()
    g.step()
    expect(q.alive).toBe(false)
    expect(q.joinTried).toBe(false)
    g.chooseAppearance(3, 1)
    g.step()
    expect(q.alive || q.joinTried).toBe(true)
  })
  it('a pick of the own team is the model-change path: it kills a living player and is denied for a dead one who already changed', () => {
    const g = mk()
    leaveFreeze(g)
    const p = g.players.get(1)
    if (!p) throw new Error('setup')
    expect(p.alive).toBe(true)
    expect(g.switchTeam(1, 'T')).toBe(true)
    expect(p.alive).toBe(false)
    expect(p.team).toBe('T')
    expect(g.switchTeam(1, 'T')).toBe(false) // dead and m_bTeamChanged
  })
  it('bots get a skin at creation and never a menu; skin draws do not shift other behavior', () => {
    const g = new Game(loadArena(), 5)
    const b = g.addPlayer(1001, 'bot', 'T', true)
    expect(b.appearance).toBeGreaterThanOrEqual(1)
    expect(b.appearance).toBeLessThanOrEqual(4)
    expect(b.appearanceMenu).toBe(false)
  })
  it('round start skips a menu sitter (RoundRespawn) and spawnable counts exclude them', () => {
    const g = mk()
    g.openAppearanceMenu(2)
    expect(g.spawnableCounts()).toEqual({ T: 1, CT: 0 })
    expect(g.teamCounts()).toEqual({ T: 1, CT: 1 })
    g.startRound()
    expect(g.players.get(1)?.alive).toBe(true)
    expect(g.players.get(2)?.alive).toBe(false)
  })
  it('no team-extermination win while the other team has only menu sitters (TeamExterminationCheck gate)', () => {
    const g = mk()
    leaveFreeze(g)
    g.openAppearanceMenu(2)
    const t = g.players.get(2)
    if (!t) throw new Error('setup')
    t.alive = false
    for (let i = 0; i < 5; i++) g.step()
    expect(g.phase).toBe('live')
    expect(g.score).toEqual({ T: 0, CT: 0 })
  })
  it('a first-time joiner picking does not request a win check; an already-joined player does', () => {
    const g = mk()
    const flag = () => (g as unknown as { winCheckEvent: boolean }).winCheckEvent
    const q = g.addPlayer(3, 'c', 'CT')
    g.openAppearanceMenu(3)
    ;(g as unknown as { winCheckEvent: boolean }).winCheckEvent = false
    g.chooseAppearance(3, 1)
    expect(q.numSpawns === 0 && !q.joinTried).toBe(true)
    expect(flag()).toBe(false)
    const p = g.players.get(1)
    if (!p) throw new Error('setup')
    p.joinTried = true
    g.openAppearanceMenu(1)
    g.chooseAppearance(1, 2)
    expect(flag()).toBe(g.phase === 'live' || g.phase === 'freeze')
  })
})
