import { describe, expect, it } from 'vitest'
import { Room } from '../src/room'

// Spec 007 follow-up: mp_autoteambalance, a creation-time room setting, only meaningful with bots.
// [R] multiplay_gamerules.cpp RestartRound/BalanceTeams: after a round that ended unbalanced (|CT-T| >= 2),
// the next restart moves (diff / 2, at most 4) of the newest players from the bigger team.
const mk = () => new Room('BCDFG', 3, () => 0)
const join = (r: Room, team: 'T' | 'CT') => {
  const id = r.join('h', { send() {} }) as number
  r.setTeam(id, 'CT')
  const p = r.game.players.get(id)
  if (p) p.team = team // direct: the limitteams refusal would block a 3v0 human split
  return id
}
const count = (r: Room, team: 'T' | 'CT', humanOnly = true) =>
  [...r.game.players.values()].filter((p) => p.team === team && (!humanOnly || !p.bot)).length
const restart = (r: Room) => {
  r.game.startRound()
}

describe('autobalance', () => {
  it('is off by default: an uneven human split stays uneven across restarts', () => {
    const r = mk()
    r.setBots({ T: 1, CT: 1 })
    for (let i = 0; i < 3; i++) join(r, 'T')
    r.tick()
    restart(r)
    restart(r)
    expect(count(r, 'T')).toBe(3)
  })

  it('moves the newest humans from the bigger team after one unbalanced round', () => {
    const r = mk()
    r.setAutoBalance(true)
    const ids = [join(r, 'T'), join(r, 'T'), join(r, 'T')]
    r.setBots({ T: 1, CT: 1 })
    for (let i = 0; i < 3; i++) r.tick() // the quota trickles in one bot per tick (row 1.174a)
    // the match-start round was 4v1 on teams: counted unbalanced
    expect(count(r, 'T', false)).toBe(4)
    restart(r) // balance: diff 3 -> 1 player moves, the newest
    expect(r.game.players.get(ids[2] as number)?.team).toBe('CT')
    expect(r.game.players.get(ids[0] as number)?.team).toBe('T')
  })

  it('does nothing without bots in the room', () => {
    const r = mk()
    r.setAutoBalance(true)
    for (let i = 0; i < 3; i++) join(r, 'T')
    r.tick()
    restart(r)
    restart(r)
    expect(count(r, 'T')).toBe(3)
  })

  // [R] the unbalanced counter is fed by the diff counted at restart, before BalanceTeams moves anyone
  // (multiplay_gamerules.cpp RestartRound ~1735-1770), so a round that was balanced by moving still counts.
  it('counts the round at restart before balancing: round 3 balances again after leavers', () => {
    const r = mk()
    r.setAutoBalance(true)
    const ids = [1, 2, 3, 4, 5].map(() => join(r, 'T'))
    r.setBots({ T: 0, CT: 1 })
    r.tick()
    expect(count(r, 'T', false)).toBe(5)
    restart(r) // round 2: 5v1 counted at start; balances 5v1 -> 3v3
    expect(count(r, 'T', false)).toBe(3)
    expect(count(r, 'CT', false)).toBe(3)
    r.leave(ids[0] as number)
    r.leave(ids[1] as number)
    expect(count(r, 'T', false)).toBe(1)
    expect(count(r, 'CT', false)).toBe(3)
    restart(r) // round 3 starts 1v3: the counter from round 2 is still set, so it balances to 2v2
    expect(count(r, 'T', false)).toBe(2)
    expect(count(r, 'CT', false)).toBe(2)
  })

  it('diff 2 moves exactly 1', () => {
    const r = mk()
    r.setAutoBalance(true)
    for (let i = 0; i < 3; i++) join(r, 'T')
    r.setBots({ T: 0, CT: 1 })
    r.tick() // 3v1: diff 2, counted
    restart(r)
    expect(count(r, 'T', false)).toBe(2)
    expect(count(r, 'CT', false)).toBe(2)
  })

  it('diff 1 never counts and never moves', () => {
    const r = mk()
    r.setAutoBalance(true)
    for (let i = 0; i < 2; i++) join(r, 'T')
    r.setBots({ T: 0, CT: 1 })
    r.tick() // 2v1
    for (let i = 0; i < 4; i++) restart(r)
    expect(count(r, 'T', false)).toBe(2)
    expect(count(r, 'CT', false)).toBe(1)
  })

  // Cap 4 (BalanceTeams) cannot bite here: max 6 per side means the largest diff is 6, giving 3 moves at most.
  it('5v1 moves 2, newest first', () => {
    const r = mk()
    r.setAutoBalance(true)
    const ids = [1, 2, 3, 4, 5].map(() => join(r, 'T'))
    r.setBots({ T: 0, CT: 1 })
    r.tick()
    restart(r)
    const team = (i: number) => r.game.players.get(ids[i] as number)?.team
    expect([team(0), team(1), team(2), team(3), team(4)]).toEqual(['T', 'T', 'T', 'CT', 'CT'])
  })
})
