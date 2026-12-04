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
    r.tick()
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
})
