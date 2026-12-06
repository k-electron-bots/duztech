import { Room } from '@duztech/room'
import { describe, expect, it } from 'vitest'

const conn = { send: () => {} } as never

describe('room: disconnect and reconnect around rounds', () => {
  it('a reconnecting player who picks a team inside the 20 s window after freeze spawns alive (row 1.187)', () => {
    const room = new Room('TESTW', 1)
    const a = room.join('a', conn) as number
    room.setTeam(a, 'T')
    const c = room.join('c', conn) as number
    room.setTeam(c, 'CT')
    room.tick()
    const g = room.game
    const b = room.join('b', conn) as number
    room.setTeam(b, 'CT')
    room.tick()
    room.leave(b)
    const b2 = room.join('b', conn) as number
    g.freezeUntilTick = 0
    for (let i = 0; i < 1500; i++) room.tick() // 15 s into the live round
    expect(g.phase).toBe('live')
    room.setTeam(b2, 'CT')
    room.tick()
    expect(g.players.get(b2)?.alive).toBe(true)
  })

  it('a reconnecting player gets a new id, sits unteamed, spawns at once in freeze, waits as dead in a live round past the respawn window', () => {
    const room = new Room('TESTZ', 1)
    room.setFillBots(false)
    const a = room.join('a', conn) as number
    room.setTeam(a, 'T')
    const c = room.join('c', conn) as number
    room.setTeam(c, 'CT')
    room.tick() // gate opens: round 1 starts in freeze (humans only, no bots, nobody fights)
    const g = room.game
    expect(g.phase).toBe('freeze')

    const b = room.join('b', conn) as number
    expect(g.players.has(b)).toBe(false) // unteamed until they pick
    room.setTeam(b, 'CT')
    room.tick()
    expect(g.players.get(b)?.alive).toBe(true) // joined during freeze: in at once

    room.leave(b) // disconnect during freeze
    expect(g.players.has(b)).toBe(false)
    const b2 = room.join('b', conn) as number
    expect(b2).not.toBe(b)
    expect(g.players.has(b2)).toBe(false)

    g.freezeUntilTick = 0
    room.tick()
    expect(g.phase).toBe('live')
    for (let i = 0; i < 2001; i++) room.tick() // past mp_roundrespawn_time: strictly more than 20 s (row 1.187)
    room.setTeam(b2, 'CT')
    for (let i = 0; i < 400; i++) room.tick()
    expect(g.players.get(b2)?.alive).toBe(false) // no mid-round respawn for a late join
    expect(g.phase).toBe('live')

    // The round is decided (the only T dies); the dwell passes; b2 enters the next round.
    const human = g.players.get(a)
    if (!human) throw new Error('no human')
    human.alive = false
    room.tick()
    expect(g.phase).toBe('dwell')
    expect(g.roundWinner).toBe('CT')
    room.leave(a) // disconnect during the dwell
    for (let i = 0; i < 500; i++) room.tick() // the 5.0 s round-end dwell (row 1.102)
    expect(g.phase).toBe('freeze')
    expect(g.players.get(b2)?.alive).toBe(true)
    expect(g.players.has(a)).toBe(false)
  })
})
