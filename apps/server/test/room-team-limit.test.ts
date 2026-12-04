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

  it("the 'full' reason: 6 T vs 5 CT passes the limit but the team is full", () => {
    const room = new Room('LIM8', 1)
    for (let i = 0; i < 5; i++) {
      humans(room, 'T', 1)
      humans(room, 'CT', 1)
    }
    humans(room, 'T', 1)
    const x = room.join('x', conn) as number
    expect(room.teamRefusal(x, 'T')).toBe('full')
    expect(room.setTeam(x, 'T')).toBe(false)
    expect(room.teamRefusalMessage(x, 'T')).toBe('That team is full (6 players)')
  })

  it('leaving frees room: refused, then accepted after a teammate leaves', () => {
    const room = new Room('LIM9', 1)
    const t = humans(room, 'T', 2)
    const c = room.join('c', conn) as number
    expect(room.setTeam(c, 'T')).toBe(false)
    room.leave(t[0] as number)
    expect(room.setTeam(c, 'T')).toBe(true) // 1+1 <= 0+2
  })

  it('bots count toward the limit', () => {
    const room = new Room('LIMB', 1)
    for (let i = 0; i < 3; i++) room.game.addPlayer(1000 + i, `bot${i}`, 'T', true)
    const x = room.join('x', conn) as number
    expect(room.teamRefusal(x, 'T')).toBe('unbalanced') // 3 bots: 3+1 > 0+2
    expect(room.teamRefusal(x, 'CT')).toBe(null)
    room.game.removePlayer(1000)
    expect(room.teamRefusal(x, 'T')).toBe('unbalanced') // 2 bots: 2+1 > 0+2
    room.game.removePlayer(1001)
    expect(room.teamRefusal(x, 'T')).toBe(null) // 1 bot: 1+1 <= 0+2
  })

  it('refusal text: switcher vs new player', () => {
    const room = new Room('LIMM', 1)
    humans(room, 'T', 2)
    const ct = humans(room, 'CT', 1)
    expect(room.teamRefusalMessage(ct[0] as number, 'T')).toBe(
      "You can't switch teams: they would be uneven (max difference 2).",
    )
    const room2 = new Room('LIMN', 1)
    humans(room2, 'T', 2)
    const n = room2.join('n', conn) as number
    expect(room2.teamRefusalMessage(n, 'T')).toBe(
      "You can't join that team: teams would be uneven (max difference 2).",
    )
    expect(room2.teamRefusalMessage(n, 'CT')).toBe(null)
  })
})

// Row 1.101, client.cpp:2018-2053 (HandleMenu_ChooseTeam): TeamFull is checked FIRST, and a human
// facing a full team makes room by kicking a bot (cv_bot_auto_vacate, default 1) BEFORE
// TeamStacked is evaluated, so the stacked test sees the count without that bot.
describe('team full vs stacked order (1.101)', () => {
  const addTeam = (room: Room, team: TeamId, humansN: number, botsN: number) => {
    for (let i = 0; i < humansN; i++)
      room.game.addPlayer(100 + i + (team === 'T' ? 0 : 50), 'h', team)
    for (let i = 0; i < botsN; i++)
      room.game.addPlayer(2000 + i + (team === 'T' ? 0 : 50), 'b', team, true)
  }
  it('full team with a bot: the bot makes room, then the stacked test uses the smaller count', () => {
    const room = new Room('ORD1', 1)
    addTeam(room, 'T', 1, 5) // 6, one human
    addTeam(room, 'CT', 0, 4)
    const x = room.join('x', conn) as number
    // source: full -> kick a bot -> T 5; stacked: 5 + 1 > 4 + 2 is false -> allowed
    expect(room.teamRefusal(x, 'T')).toBe(null)
    expect(room.setTeam(x, 'T')).toBe(true)
    expect(room.game.teamCounts()).toEqual({ T: 6, CT: 4 })
  })
  it('full team with a bot but still stacked after the kick: refused as unbalanced', () => {
    const room = new Room('ORD2', 1)
    addTeam(room, 'T', 3, 3)
    addTeam(room, 'CT', 0, 3)
    const x = room.join('x', conn) as number
    expect(room.teamRefusal(x, 'T')).toBe('unbalanced') // 5 + 1 > 3 + 2
  })
  it('full team of humans that is also stacked reports full first', () => {
    const room = new Room('ORD3', 1)
    addTeam(room, 'T', 6, 0)
    addTeam(room, 'CT', 0, 3)
    const x = room.join('x', conn) as number
    expect(room.teamRefusal(x, 'T')).toBe('full')
  })
})
