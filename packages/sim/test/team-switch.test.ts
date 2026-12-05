import { describe, expect, it } from 'vitest'
import { Game, type GameEvent, type Player } from '../src/game'
import { loadArena } from '../src/maps/arena'

// Judge ruling 12-05 (chooseteam, client.cpp:2084-2174 HandleMenu_ChooseTeam, :3208 chooseteam command):
// - a LIVING player who switches team is Kill()ed first: deaths +1, frags -1, no refund (unlike spectate), the
//   round-end win check runs on that death with the OLD team, then the team moves at once;
// - m_bTeamChanged (set on every switch, cleared at round restart): a DEAD player who already changed is denied;
// - a player who switches during freeze sits out the round (no respawn until the next round).
const mk = () => {
  const g = new Game(loadArena(), 5)
  g.awaitingStart = false
  const ps: Player[] = []
  for (const [id, team] of [
    [1, 'T'],
    [2, 'T'],
    [3, 'CT'],
    [4, 'CT'],
  ] as const)
    ps.push(g.addPlayer(id, `p${id}`, team))
  g.startRound()
  while (g.phase === 'freeze') g.step()
  return { g, ps: ps as [Player, Player, Player, Player] }
}
const kills = (ev: GameEvent[]) => ev.filter((e) => e.t === 'kill')

describe('team switch (chooseteam)', () => {
  it('a living switcher dies: deaths +1, frags -1, one suicide kill event, team moves at once', () => {
    const { g, ps } = mk()
    const [a] = ps
    expect(g.switchTeam(1, 'CT')).toBe(true)
    expect(a.alive).toBe(false)
    expect(a.deaths).toBe(1)
    expect(a.kills).toBe(-1)
    expect(a.team).toBe('CT')
    const ev = g.step()
    expect(kills(ev)).toHaveLength(1)
  })
  it('the death runs the round-end check with the OLD team: the last living T switching loses the round', () => {
    const { g, ps } = mk()
    ps[1].alive = false // T2 already dead; T1 is the last living T
    g.switchTeam(1, 'CT')
    expect(g.phase).toBe('dwell')
    expect(g.roundWinner).toBe('CT')
  })
  it('a dead player may change once per round; a second change while dead is denied', () => {
    const { g, ps } = mk()
    ps[0].alive = false
    expect(g.switchTeam(1, 'CT')).toBe(true)
    expect(g.switchTeam(1, 'T')).toBe(false)
    expect(ps[0].team).toBe('CT')
  })
  it('a living player who already switched this round and respawned may switch again (cleared at round restart)', () => {
    const { g, ps } = mk()
    g.switchTeam(1, 'CT')
    expect(g.switchTeam(1, 'T')).toBe(false) // dead, already changed
    g.startRound()
    expect(g.switchTeam(1, 'T')).toBe(true) // new round: flag cleared (alive again, so it is a living switch)
    expect(ps[0].deaths).toBe(2)
  })
  it('a freeze-time switcher sits out the round instead of respawning at once', () => {
    const { g, ps } = mk()
    g.startRound() // freeze again
    g.switchTeam(1, 'CT')
    g.step()
    g.step()
    expect(ps[0].alive).toBe(false)
    while (g.phase === 'freeze') g.step()
    expect(ps[0].alive).toBe(false)
  })
  it('before the game starts teams can be picked freely (nobody has spawned)', () => {
    const g = new Game(loadArena(), 5)
    g.addPlayer(1, 'a', 'T')
    expect(g.switchTeam(1, 'CT')).toBe(true)
    expect(g.switchTeam(1, 'T')).toBe(true)
  })
})

describe('team switch: joiners and the denial message', () => {
  it('a joiner whose spawn was refused (already stepped) cannot flip teams while waiting', () => {
    const { g } = mk()
    const j = g.addPlayer(9, 'late', 'T')
    for (let i = 0; i < 3; i++) g.step() // joinTried set; window may or may not spawn them
    j.alive = false
    j.numSpawns = 0
    expect(g.teamChangeDenied(j)).toBe(true)
    expect(g.switchTeam(9, 'CT')).toBe(false)
  })
  it('teamChangeDenied is false for a living player and for a dead player who has not changed', () => {
    const { g, ps } = mk()
    expect(g.teamChangeDenied(ps[0])).toBe(false)
    ps[0].alive = false
    expect(g.teamChangeDenied(ps[0])).toBe(false)
  })
})
