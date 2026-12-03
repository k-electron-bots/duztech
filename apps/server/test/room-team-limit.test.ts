import { Room } from '@duztech/room'
import type { TeamId } from '@duztech/sim'
import { describe, expect, it } from 'vitest'

const conn = { send: () => {} } as never

// Rule (mp_limitteams 2, multiplay_gamerules.cpp:2165-2188, [R] source-read):
//   new player:       refused if dest + 1 > other + 2
//   switching player: refused if dest + 1 > other + 2 - 1 (the mover leaves their old team)
//   same team: always allowed.
// Forced autobalance is deliberately NOT ported (private friends' room).
const humans = (room: Room, team: TeamId, n: number): number[] => {
  const ids: number[] = []
  for (let i = 0; i < n; i++) {
    const id = room.join(`${team}${i}`, conn) as number
    expect(room.setTeam(id, team)).toBe(true)
    ids.push(id)
  }
  return ids
}

describe('team join / switch limit', () => {
  it('new player: T 2 vs CT 0 is allowed, T 3 vs CT 0 is refused', () => {
    const room = new Room('LIM1', 1)
    humans(room, 'T', 2)
    const c = room.join('c', conn) as number
    expect(room.setTeam(c, 'T')).toBe(false) // 2+1 > 0+2
    expect(room.game.players.has(c)).toBe(false)
    expect(room.setTeam(c, 'CT')).toBe(true)
  })

  it('new player accepted exactly at the boundary (dest+1 == other+2)', () => {
    const room = new Room('LIM2', 1)
    humans(room, 'T', 2)
    humans(room, 'CT', 1)
    const x = room.join('x', conn) as number
    expect(room.setTeam(x, 'T')).toBe(true) // 2+1 == 1+2
    const y = room.join('y', conn) as number
    expect(room.setTeam(y, 'T')).toBe(false) // 3+1 > 1+2
  })

  it('switching player: the mover counts as leaving, so the limit is one tighter', () => {
    const room = new Room('LIM3', 1)
    const t = humans(room, 'T', 2)
    const ct = humans(room, 'CT', 1)
    // CT 1 -> T would make T 3 vs CT 0: 2+1 > 1+2-1 -> refused
    expect(room.setTeam(ct[0] as number, 'T')).toBe(false)
    expect(room.game.players.get(ct[0] as number)?.team).toBe('CT')
    // T 2 -> CT makes T 1 vs CT 2: 1+1 > 2+2-1 no -> allowed
    expect(room.setTeam(t[0] as number, 'CT')).toBe(true)
    expect(room.game.players.get(t[0] as number)?.team).toBe('CT')
  })

  it('switch accepted exactly at the boundary (dest+1 == other+limit-1)', () => {
    const room = new Room('LIM4', 1)
    const t = humans(room, 'T', 2)
    humans(room, 'CT', 2)
    // T 2 -> CT: 2+1 > 2+2-1 ? 3 > 3 no -> allowed (leaves T 1 vs CT 3)
    expect(room.setTeam(t[0] as number, 'CT')).toBe(true)
    // T 1 -> CT: 3+1 > 1+2-1 ? 4 > 2 -> refused
    expect(room.setTeam(t[1] as number, 'CT')).toBe(false)
  })

  it('joining the team you are already on is always allowed, even when lopsided', () => {
    const room = new Room('LIM5', 1)
    const t = humans(room, 'T', 2)
    expect(room.setTeam(t[0] as number, 'T')).toBe(true)
    expect(room.teamRefusal(t[0] as number, 'T')).toBe(null)
  })

  it('explains the refusal: unbalanced vs full', () => {
    const room = new Room('LIM6', 1)
    humans(room, 'T', 2)
    const c = room.join('c', conn) as number
    expect(room.teamRefusal(c, 'T')).toBe('unbalanced')
    expect(room.teamRefusal(c, 'CT')).toBe(null)
  })

  it('the 6-per-team room capacity is still enforced', () => {
    const room = new Room('LIM7', 1)
    humans(room, 'T', 2)
    humans(room, 'CT', 2)
    // grow evenly to 6v6 (never more than 1 apart)
    for (let i = 0; i < 4; i++) {
      humans(room, 'T', 1)
      humans(room, 'CT', 1)
    }
    expect(room.game.teamCounts()).toEqual({ T: 6, CT: 6 })
    // Room.join caps seats at 12, so no 13th seat exists
    expect(room.join('over', conn)).toBe(null)
  })
})
